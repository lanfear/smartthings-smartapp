import type {IMeasurementHistoryPoint, IMeasurementType, Nullable} from 'types/sharedContracts';
import {measurementTypes} from '../constants/measurements';
import {callHaRest} from '../provider/haClient';
import {haStoreLocationId, readHaSnapshot, type IHaSnapshot} from '../provider/haRegistry';
import measurementStore from '../provider/measurementStore';
import settings from '../provider/settings';
import listMeasurementEntitiesFromHaOperation from './listMeasurementEntitiesFromHaOperation';
import recordWeatherOperation from './recordWeatherOperation';

/* eslint-disable no-console */

const msPerMinute = 60 * 1000;
const hoursPerDay = 24;
const msPerDay = hoursPerDay * 60 * msPerMinute;

// one entity's states from /api/history/period with minimal_response: only the first carries the entity id
interface IHaHistoryState {
  entity_id?: string;
  state: Nullable<string>; // HA's history has the odd state-less entry
  last_changed: string;
}

/**
 * Store the latest report of every entity reporting a measurement (one read of HA for all of them), plus each device's
 * online/offline state whenever it has changed since the last poll. Everything goes under the HA store key.
 */
export const recordCurrentMeasurements = async (snapshot: IHaSnapshot): Promise<void> => {
  // a device is online while any of its measurement entities is available
  const healthByDevice = new Map<string, {online: boolean; changedAt: number}>();
  for (const measurement of measurementTypes) {
    const entities = await listMeasurementEntitiesFromHaOperation(measurement, snapshot);
    await Promise.all(entities.map(async ({deviceId, componentId, value, reportedAt}) => {
      if (value !== null && reportedAt !== null) {
        await measurementStore.addPoints(haStoreLocationId, measurement, deviceId, componentId, [{epoch: reportedAt, value: value}]);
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

// seed one measurement's sensors from HA's history since `since` (ISO), returning the oldest point's epoch (Infinity if none)
const backfillMeasurement = async (snapshot: IHaSnapshot, measurement: IMeasurementType, since: string): Promise<number> => {
  const entities = (await listMeasurementEntitiesFromHaOperation(measurement, snapshot)).filter(e => e.componentId.startsWith('sensor.'));
  if (entities.length === 0) {
    return Infinity;
  }
  const byEntityId = new Map(entities.map(e => [e.componentId, e]));
  // without end_time HA returns only the day after `since`
  const query = `filter_entity_id=${entities.map(e => e.componentId).join(',')}&end_time=${new Date().toISOString()}&minimal_response&no_attributes`;
  const history = await callHaRest<IHaHistoryState[][]>(`/api/history/period/${since}?${query}`);
  const oldestPerEntity = await Promise.all(history.map(async states => {
    const entity = byEntityId.get(states[0]?.entity_id ?? '');
    if (!entity) {
      return Infinity;
    }
    const points = states.flatMap((s): IMeasurementHistoryPoint[] => {
      const epoch = Date.parse(s.last_changed);
      const value = Number(s.state);
      return s.state?.trim() && Number.isFinite(epoch) && Number.isFinite(value) ? [{epoch, value}] : [];
    });
    await measurementStore.addPoints(haStoreLocationId, measurement, entity.deviceId, entity.componentId, points);
    return Math.min(...points.map(p => p.epoch));
  }));
  return Math.min(...oldestPerEntity);
};

/**
 * One-time seed of recorded history from HA's own recorder, as far back as the retention window (HA only has what its
 * recorder keeps, 10 days by default). Sensor states only: setpoints are climate attributes, which HA's history API
 * would return in full for every change, so they start with live recording. Returns whether it found any history.
 */
export const backfillMeasurements = async (snapshot: IHaSnapshot): Promise<boolean> => {
  const since = new Date(Date.now() - (settings.measurementRetentionDays * msPerDay)).toISOString();
  const oldest = Math.min(...await Promise.all(measurementTypes.map(async m => await backfillMeasurement(snapshot, m, since))));
  console.info('Backfilled measurement history from Home Assistant back to [', Number.isFinite(oldest) ? new Date(oldest).toISOString() : 'no history', ']');
  return Number.isFinite(oldest);
};

let recording = false;

const recordFromHa = async (): Promise<void> => {
  if (recording) {
    return; // previous run (e.g. a slow backfill) is still going
  }
  recording = true;
  try {
    const snapshot = await readHaSnapshot();
    if (!await measurementStore.isBackfilled(haStoreLocationId)) {
      try {
        // HA always has some history for a working sensor - finding none means something went wrong, so try again next run
        if (await backfillMeasurements(snapshot)) {
          await measurementStore.markBackfilled(haStoreLocationId);
        }
      } catch (e) {
        // not fatal - recording still works without it, and we'll try the backfill again next run
        console.warn('Measurement history backfill from Home Assistant failed, will retry', e);
      }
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
    return;
  }
  console.info('Recording measurements every [', settings.measurementPollMinutes, '] minutes, keeping [', settings.measurementRetentionDays, '] days');
  void recordFromHa();
  setInterval(() => {
    void recordFromHa();
  }, settings.measurementPollMinutes * msPerMinute);
};
