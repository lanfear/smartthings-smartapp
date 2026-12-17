import type {IMeasurementHistoryPoint, IMeasurementType} from 'types/sharedContracts.js';
import {measurementTypes} from '../constants/measurements.js';
import {readHaHistory} from '../provider/haHistory.js';
import {haStoreLocationId, readHaSnapshot, type IHaSnapshot} from '../provider/haRegistry.js';
import measurementStore from '../provider/measurementStore.js';
import settings from '../provider/settings.js';
import listMeasurementEntitiesFromHaOperation from './listMeasurementEntitiesFromHaOperation.js';
import recordWeatherOperation from './recordWeatherOperation.js';

/* eslint-disable no-console */

const msPerMinute = 60 * 1000;
const hoursPerDay = 24;
const msPerDay = hoursPerDay * 60 * msPerMinute;

export const recordCurrentMeasurements = async (snapshot: IHaSnapshot): Promise<void> => {
  // a device is online while any of its measurement entities is available
  const healthByDevice = new Map<string, {online: boolean; changedAt: number}>();
  for (const measurement of measurementTypes) {
    const entities = await listMeasurementEntitiesFromHaOperation(measurement, snapshot);
    await Promise.all(entities.map(async ({seriesId, value, reportedAt}) => {
      if (value !== null && reportedAt !== null) {
        await measurementStore.addPoints(haStoreLocationId, measurement, seriesId, [{epoch: reportedAt, value: value}]);
      }
    }));
    entities.forEach(({deviceId, available, changedAt}) => {
      const health = healthByDevice.get(deviceId);
      healthByDevice.set(deviceId, {online: available || !!health?.online, changedAt: Math.max(changedAt, health?.changedAt ?? 0)});
    });
  }
  await Promise.all([...healthByDevice].map(async ([deviceId, {online, changedAt}]) => {
    await measurementStore.recordHealth(haStoreLocationId, deviceId, online ? 'ONLINE' : 'OFFLINE', changedAt);
  }));
};

interface IBackfillResult {
  done: boolean; // nothing more to seed: it has no sensors (setpoints), or HA had history for them
  oldest: number; // the oldest point's epoch, Infinity if none
}

// seed one measurement's sensors from HA's history since `since` (ISO)
const backfillMeasurement = async (snapshot: IHaSnapshot, measurement: IMeasurementType, since: string): Promise<IBackfillResult> => {
  const entities = (await listMeasurementEntitiesFromHaOperation(measurement, snapshot)).filter(e => e.componentId.startsWith('sensor.'));
  if (entities.length === 0) {
    return {done: true, oldest: Infinity};
  }
  const history = await readHaHistory(entities.map(e => e.componentId), Date.parse(since), Date.now());
  const oldestPerEntity = await Promise.all(entities.map(async entity => {
    const states = history.get(entity.componentId) ?? [];
    const points = states.flatMap((s): IMeasurementHistoryPoint[] => {
      const epoch = Date.parse(s.last_changed);
      const value = Number(s.state) * entity.scale; // in the unit the live readings use (eg. kW recorded as W)
      return s.state?.trim() && Number.isFinite(epoch) && Number.isFinite(value) ? [{epoch, value}] : [];
    });
    await measurementStore.addPoints(haStoreLocationId, measurement, entity.seriesId, points);
    return Math.min(...points.map(p => p.epoch));
  }));
  const oldest = Math.min(...oldestPerEntity);
  // HA always has some history for a working sensor - finding none means something went wrong, so try again next run
  return {done: Number.isFinite(oldest), oldest: oldest};
};

/**
 * One-time seed of recorded history from HA's own recorder, as far back as the retention window (HA only has what its
 * recorder keeps, 10 days by default). Sensor states only: setpoints are climate attributes, which HA's history API
 * would return in full for every change, so they start with live recording. Runs once per measurement type (a new type
 * gets its own), and marks each one done only when it's finished, so a failed or empty run is tried again next time.
 */
export const backfillMeasurements = async (snapshot: IHaSnapshot): Promise<void> => {
  const pending = (await Promise.all(measurementTypes.map(async m => (await measurementStore.isBackfilled(haStoreLocationId, m) ? [] : [m])))).flat();
  if (!pending.length) {
    return;
  }
  const since = new Date(Date.now() - (settings.measurementRetentionDays * msPerDay)).toISOString();
  const results = await Promise.all(pending.map(async m => ({measurement: m, ...await backfillMeasurement(snapshot, m, since)})));
  await Promise.all(results.filter(r => r.done).map(async r => {
    await measurementStore.markBackfilled(haStoreLocationId, r.measurement);
  }));
  const oldest = Math.min(...results.map(r => r.oldest));
  console.info('Backfilled measurement history [', pending.join(', '), '] from Home Assistant back to [', Number.isFinite(oldest) ? new Date(oldest).toISOString() : 'no history', ']');
};

/**
 * Brings series recorded under their legacy keys (HA device id + entity id) over to their registry id keys. Runs every
 * poll while a server on the older code (sharing this redis) may still write legacy keys; a no-op once they're gone.
 */
export const adoptLegacyMeasurementSeries = async (snapshot: IHaSnapshot): Promise<void> => {
  let copied = 0;
  for (const measurement of measurementTypes) {
    const entities = await listMeasurementEntitiesFromHaOperation(measurement, snapshot);
    for (const {deviceId, componentId, seriesId} of entities) {
      copied += await measurementStore.adoptLegacySeries(haStoreLocationId, measurement, deviceId, componentId, seriesId);
    }
  }
  if (copied) {
    console.info('Copied [', copied, '] recorded measurement points from legacy keys to registry id keys');
  }
};

let recording = false;

const recordFromHa = async (): Promise<void> => {
  if (recording) {
    return; // previous run (e.g. a slow backfill) is still going
  }
  recording = true;
  try {
    const snapshot = await readHaSnapshot();
    try {
      // before the backfill, so history recorded under legacy keys isn't mistaken for missing
      await adoptLegacyMeasurementSeries(snapshot);
    } catch (e) {
      console.warn('Copying measurement history from legacy keys failed, will retry', e);
    }
    try {
      await backfillMeasurements(snapshot);
    } catch (e) {
      // not fatal - recording still works without it, and we'll try the backfill again next run
      console.warn('Measurement history backfill from Home Assistant failed, will retry', e);
    }
    await recordCurrentMeasurements(snapshot);
    try {
      await recordWeatherOperation(snapshot);
    } catch (e) {
      // separate from the sensors so a weather hiccup never costs a round of sensor readings
      console.warn('Recording weather failed, will retry next interval', e);
    }
  } catch (e) {
    console.warn('Recording measurements failed, will retry next interval', e);
  } finally {
    recording = false;
  }
};

/** start recording measurement readings and outdoor weather from Home Assistant every MEASUREMENT_POLL_MINUTES minutes */
export const startMeasurementRecording = (): void => {
  if (settings.measurementPollMinutes <= 0) {
    console.info('Measurement recording disabled (MEASUREMENT_POLL_MINUTES is 0)');
    // still bring recorded history over to the registry id keys once, so it can be read
    void readHaSnapshot().then(adoptLegacyMeasurementSeries).catch((e: unknown) => {
      console.warn('Copying measurement history from legacy keys failed', e);
    });
    return;
  }
  console.info('Recording measurements every [', settings.measurementPollMinutes, '] minutes, keeping [', settings.measurementRetentionDays, '] days');
  void recordFromHa();
  setInterval(() => {
    void recordFromHa();
  }, settings.measurementPollMinutes * msPerMinute);
};
