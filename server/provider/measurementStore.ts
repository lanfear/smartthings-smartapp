import {createClient} from 'redis';
import type {IMeasurementHistoryPoint, IMeasurementType, Nullable} from 'types/sharedContracts.js';
import redisErrorListener from './redisErrorListener.js';
import settings from './settings.js';

// one sorted set per device component + measurement: score = epoch ms, member = `${epoch}:${value}`.
// re-recording the same sensor report produces the same member, so polling more often than a sensor reports is a no-op
const seriesPrefix = 'st-measurement-';
// one sorted set per device of its health state *changes*: score = epoch ms, member = `${epoch}:${state}`
const healthPrefix = 'st-measurement-health-';
const backfilledPrefix = 'st-measurement-backfilled-';
const hoursPerDay = 24;
const msPerDay = hoursPerDay * 60 * 60 * 1000;

export interface IHealthChange {
  epoch: number;
  state: string; // 'ONLINE' | 'OFFLINE' | 'UNKNOWN'
}

export interface IHealthHistory {
  stateAtSince: Nullable<string>; // state in effect at `since` (null when nothing was recorded before it)
  changes: IHealthChange[]; // changes at or after `since`, oldest first
}

const redisMeasurementStore = createClient({
  url: settings.redisServer
});
redisMeasurementStore.on('error', redisErrorListener('measurementStore'));

const getClient = async (): Promise<typeof redisMeasurementStore> => {
  if (!redisMeasurementStore.isOpen) {
    await redisMeasurementStore.connect();
  }
  return redisMeasurementStore;
};

// a series is keyed by its HA entity's registry id (seriesId), which stays the same when the entity id is renamed
const seriesKey = (locationId: string, measurement: IMeasurementType, seriesId: string): string => `${seriesPrefix}${locationId}-${measurement}-entity-${seriesId}`;
// the key series had before: by HA device id + entity id, so renaming the entity id started a new, empty series
const legacySeriesKey = (locationId: string, measurement: IMeasurementType, deviceId: string, entityId: string): string => `${seriesPrefix}${locationId}-${measurement}-${deviceId}-${entityId}`;
// a legacy key nothing has written for this long is deleted once copied. until then a server still running the older
// code (they share this redis) may be writing and reading it, so it's kept and copied again each poll
const legacyQuietMs = 2 * msPerDay;
const healthKey = (locationId: string, deviceId: string): string => `${healthPrefix}${locationId}-${deviceId}`;

const splitMember = (member: string): Nullable<[number, string]> => {
  const separator = member.indexOf(':');
  const epoch = Number(member.substring(0, separator));
  return separator > 0 && Number.isFinite(epoch) ? [epoch, member.substring(separator + 1)] : null;
};

const parsePoint = (member: string): Nullable<IMeasurementHistoryPoint> => {
  const parts = splitMember(member);
  const value = parts ? Number(parts[1]) : NaN;
  return parts && Number.isFinite(value) ? {epoch: parts[0], value: value} : null;
};

const parseHealth = (member: string): Nullable<IHealthChange> => {
  const parts = splitMember(member);
  return parts ? {epoch: parts[0], state: parts[1]} : null;
};

// most recent member strictly before `before` - REV + BY SCORE takes (max, min); '(' makes the bound exclusive
const getLastMemberBefore = async (key: string, before: number): Promise<string | undefined> => {
  const [member] = await (await getClient()).zRange(key, `(${before}`, '-inf', {BY: 'SCORE', REV: true, LIMIT: {offset: 0, count: 1}});
  return member;
};

// drop entries older than the retention window, but keep the newest of them: it's still the value/state in effect at
// the window start (a sensor that reports rarely, or a device that went offline months ago)
const trimToRetention = async (key: string): Promise<void> => {
  const client = await getClient();
  const expiredCount = await client.zCount(key, '-inf', Date.now() - (settings.measurementRetentionDays * msPerDay));
  if (expiredCount > 1) {
    await client.zRemRangeByRank(key, 0, expiredCount - 2);
  }
};

/** store points for one series and trim it to the retention window */
const addPoints = async (locationId: string, measurement: IMeasurementType, seriesId: string, points: IMeasurementHistoryPoint[]): Promise<void> => {
  if (!points.length) {
    return;
  }
  const key = seriesKey(locationId, measurement, seriesId);
  await (await getClient()).zAdd(key, points.map(p => ({score: p.epoch, value: `${p.epoch}:${p.value}`})));
  await trimToRetention(key);
};

/** points for one series recorded at or after `since`, oldest first */
const getPoints = async (locationId: string, measurement: IMeasurementType, seriesId: string, since: number): Promise<IMeasurementHistoryPoint[]> => {
  const members = await (await getClient()).zRangeByScore(seriesKey(locationId, measurement, seriesId), since, '+inf');
  return members.map(parsePoint).filter((p): p is IMeasurementHistoryPoint => !!p);
};

/** the most recent point recorded strictly before `before`, or null if there isn't one */
const getLastPointBefore = async (locationId: string, measurement: IMeasurementType, seriesId: string, before: number): Promise<Nullable<IMeasurementHistoryPoint>> => {
  const member = await getLastMemberBefore(seriesKey(locationId, measurement, seriesId), before);
  return member ? parsePoint(member) : null;
};

/**
 * Copies a series recorded under its legacy key (HA device id + entity id) into its registry id key. Points are the
 * same members in both, so copying again is a no-op. The legacy key is deleted once nothing has written it for
 * legacyQuietMs. Returns how many points were copied.
 */
const adoptLegacySeries = async (locationId: string, measurement: IMeasurementType, deviceId: string, entityId: string, seriesId: string): Promise<number> => {
  const client = await getClient();
  const legacyKey = legacySeriesKey(locationId, measurement, deviceId, entityId);
  const points = await client.zRangeWithScores(legacyKey, 0, -1);
  if (!points.length) {
    return 0;
  }
  const key = seriesKey(locationId, measurement, seriesId);
  await client.zAdd(key, points);
  await trimToRetention(key);
  const newest = points[points.length - 1].score;
  if (Date.now() - newest > legacyQuietMs) {
    await client.del(legacyKey);
  }
  return points.length;
};

/**
 * Record a device's current health state, only if it differs from the last recorded one. `changedAt` is when
 * SmartThings says the state last changed - kept after the previous change so the history always stays in order.
 */
const recordHealth = async (locationId: string, deviceId: string, state: string, changedAt: number): Promise<void> => {
  const client = await getClient();
  const key = healthKey(locationId, deviceId);
  const [lastMember] = await client.zRange(key, 0, 0, {REV: true});
  const last = lastMember ? parseHealth(lastMember) : null;
  if (last?.state === state) {
    return;
  }
  const epoch = last ? Math.max(changedAt, last.epoch + 1) : changedAt;
  await client.zAdd(key, {score: epoch, value: `${epoch}:${state}`});
  await trimToRetention(key);
};

/** the health state in effect at `since` plus every change after it */
const getHealthHistory = async (locationId: string, deviceId: string, since: number): Promise<IHealthHistory> => {
  const key = healthKey(locationId, deviceId);
  const before = await getLastMemberBefore(key, since);
  const members = await (await getClient()).zRangeByScore(key, since, '+inf');
  return {
    stateAtSince: before ? parseHealth(before)?.state ?? null : null,
    changes: members.map(parseHealth).filter((c): c is IHealthChange => !!c)
  };
};

// the measurements a location's backfill covered while it was one flag per location (`${backfilledPrefix}${locationId}`),
// before each measurement got its own - so adding a measurement type backfills just that one
const locationWideBackfill: IMeasurementType[] = ['temperature', 'humidity', 'battery', 'heatingSetpoint', 'coolingSetpoint'];

/** whether the measurement's one-time history backfill has run for the location */
const isBackfilled = async (locationId: string, measurement: IMeasurementType): Promise<boolean> => {
  const client = await getClient();
  return !!(await client.get(`${backfilledPrefix}${locationId}-${measurement}`))
    || (locationWideBackfill.includes(measurement) && !!(await client.get(`${backfilledPrefix}${locationId}`)));
};

const markBackfilled = async (locationId: string, measurement: IMeasurementType): Promise<void> => {
  await (await getClient()).set(`${backfilledPrefix}${locationId}-${measurement}`, new Date().toISOString());
};

export default {
  addPoints,
  adoptLegacySeries,
  getPoints,
  getLastPointBefore,
  recordHealth,
  getHealthHistory,
  isBackfilled,
  markBackfilled
};
