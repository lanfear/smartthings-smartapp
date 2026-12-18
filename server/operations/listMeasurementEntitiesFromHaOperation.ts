import type {HassEntity} from 'home-assistant-js-websocket';
import type {IHaEntityEntry, IHaState} from 'types/homeAssistant.js';
import type {IMeasurementReading, IMeasurementType, Nullable} from 'types/sharedContracts.js';
import {readHaSnapshot, type IHaSnapshot} from '../provider/haRegistry.js';

// one entity reporting a measurement. SmartThings' device + component maps onto HA's device + entity, so a
// thermostat's temperature sensor and its climate entity (with the setpoints) share a deviceId, as they did
export interface IHaMeasurementEntity {
  deviceId: string; // the HA device, or the entity id for an entity without a device
  componentId: string; // the entity id
  seriesId: string; // the entity's registry id, which survives renaming its entity id - what its history is stored under
  label: string;
  roomId: Nullable<string>;
  value: Nullable<number>; // null when the entity has no number to report (unavailable, unknown)
  unit: Nullable<string>; // 'F' | 'C' for temperatures (SmartThings' spelling), 'W' for power, else HA's unit, eg. '%'
  scale: number; // multiplies the entity's raw state into `unit` (eg. 1000 for a power sensor reporting kW), for history
  reportedAt: Nullable<number>; // epoch ms of the last report, even an unchanged one
  available: boolean;
  changedAt: number; // epoch ms the entity's state (eg. to or from unavailable) last changed
}

// which sensors report each measurement, as their state. power sensors are split by integration, not by name: the
// Powerwall and Enphase report the whole solar/battery system, so they get their own measurements and are kept off the
// plugs' chart. Enphase's system totals aren't recorded: they repeat the Powerwall's solar line (and its daily total is
// broken, equal to the lifetime one)
type ISensorMatcher = (deviceClass: unknown, entry: Nullable<IHaEntityEntry>) => boolean;

const systemPowerPlatforms = ['enphase_envoy', 'powerwall'];
const isPowerwall = (entry: Nullable<IHaEntityEntry>, translationKey: string): boolean => entry?.platform === 'powerwall' && entry.translation_key === translationKey;

// the Powerwall's four power flows, which always balance (home = solar + grid + battery), with the names they're charted
// under. grid and battery are signed as the Powerwall reports them
// (keyed by the Powerwall's translation keys)
const powerFlowLabels = new Map([
  ['solar_instant_power', 'Solar'],
  ['load_instant_power', 'Home'],
  ['site_instant_power', 'Grid (+ import / − export)'],
  ['battery_instant_power', 'Battery (+ discharge / − charge)']
]);

const sensorMatchers: Partial<Record<IMeasurementType, ISensorMatcher>> = {
  temperature: deviceClass => deviceClass === 'temperature',
  humidity: deviceClass => deviceClass === 'humidity',
  // sensor batteries; the Powerwall's charge is its own measurement
  battery: (deviceClass, entry) => deviceClass === 'battery' && !isPowerwall(entry, 'charge'),
  power: (deviceClass, entry) => deviceClass === 'power' && !systemPowerPlatforms.includes(entry?.platform ?? ''),
  powerFlow: (deviceClass, entry) => deviceClass === 'power' && entry?.platform === 'powerwall' && powerFlowLabels.has(entry.translation_key ?? ''),
  // each solar panel's microinverter: Enphase's per-inverter power entity is the one without a translation key
  solarPanels: (deviceClass, entry) => deviceClass === 'power' && entry?.platform === 'enphase_envoy' && !entry.translation_key,
  batteryCharge: (_, entry) => isPowerwall(entry, 'charge'),
  batteryReserve: (_, entry) => isPowerwall(entry, 'backup_reserve')
};

// power is always recorded in W, whatever unit the sensor reports in; null for a unit we don't know
const powerUnitScales: Record<string, number> = {mW: 0.001, W: 1, kW: 1000, MW: 1000000};
const powerMeasurements: IMeasurementType[] = ['power', 'powerFlow', 'solarPanels'];

// measurements whose sensors are often diagnostic entities, which the dashboard otherwise leaves out: battery levels,
// and power readings some devices file as diagnostic (eg. a UPS's real power)
const categorizedMeasurements: IMeasurementType[] = ['battery', 'power'];

/**
 * The label a sensor is charted under, when it isn't HA's name for it: the Powerwall's flows by their role, and solar
 * panels numbered by inverter serial ('Panel 1'...) unless renamed in HA (HA only names them by serial).
 */
const relabel = (measurement: IMeasurementType, entities: IHaMeasurementEntity[], entryOf: (entityId: string) => Nullable<IHaEntityEntry>): IHaMeasurementEntity[] => {
  if (measurement === 'powerFlow') {
    return entities.map(e => ({...e, label: powerFlowLabels.get(entryOf(e.componentId)?.translation_key ?? '') ?? e.label}));
  }
  if (measurement === 'solarPanels') {
    const serials = entities.map(e => e.componentId.replace(/^\D+/, '')).sort();
    return entities.map(e => (entryOf(e.componentId)?.name ? e : {...e, label: `Panel ${serials.indexOf(e.componentId.replace(/^\D+/, '')) + 1}`}));
  }
  return entities;
};

// setpoints are climate entity attributes: the low/high target in heat_cool mode, else the single target in that mode
const setpointSources: Partial<Record<IMeasurementType, {rangeAttribute: string; hvacMode: string}>> = {
  heatingSetpoint: {rangeAttribute: 'target_temp_low', hvacMode: 'heat'},
  coolingSetpoint: {rangeAttribute: 'target_temp_high', hvacMode: 'cool'}
};

const toNumber = (value: unknown): Nullable<number> => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

const toUnit = (unit: unknown): Nullable<string> => (typeof unit === 'string' && unit ? unit.replace(/^°/, '') : null);

const toEpoch = (iso: string | undefined): Nullable<number> => {
  const epoch = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(epoch) ? epoch : null;
};

/**
 * Every listed entity reporting the measurement, with its current value (see provider/haRegistry.ts for which entities
 * are listed; diagnostic entities are allowed for the categorizedMeasurements). Pass a snapshot to share one
 * read of HA across several measurements.
 */
const listMeasurementEntitiesFromHaOperation = async (measurement: IMeasurementType, haSnapshot?: IHaSnapshot): Promise<IHaMeasurementEntity[]> => {
  const snapshot = haSnapshot ?? await readHaSnapshot();
  const {config, states, deviceIdOf, entryOf, areaOf, isListed, label} = snapshot;
  const sensorMatcher = sensorMatchers[measurement];
  const setpoint = setpointSources[measurement];

  const toEntity = (s: HassEntity, value: Nullable<number>, unit: Nullable<string>, reportedAt: Nullable<number>, scale = 1): IHaMeasurementEntity => ({
    deviceId: deviceIdOf(s.entity_id) ?? s.entity_id,
    componentId: s.entity_id,
    seriesId: entryOf(s.entity_id)?.id ?? s.entity_id,
    label: label(s),
    roomId: areaOf(s.entity_id),
    value: value,
    unit: unit,
    scale: scale,
    reportedAt: reportedAt,
    available: s.state !== 'unavailable',
    changedAt: toEpoch(s.last_changed) ?? Date.now()
  });

  return relabel(measurement, states.flatMap((s): IHaMeasurementEntity[] => {
    const domain = s.entity_id.split('.')[0];
    if (sensorMatcher && domain === 'sensor' && sensorMatcher(s.attributes.device_class, entryOf(s.entity_id)) && isListed(s.entity_id, categorizedMeasurements.includes(measurement))) {
      const reportedAt = toEpoch((s as IHaState).last_reported ?? s.last_updated);
      const unit = toUnit(s.attributes.unit_of_measurement);
      if (!powerMeasurements.includes(measurement)) {
        return [toEntity(s, toNumber(s.state), unit, reportedAt)];
      }
      const scale = unit && unit in powerUnitScales ? powerUnitScales[unit] : null;
      const value = toNumber(s.state);
      return scale === null ? [] : [toEntity(s, value === null ? null : value * scale, 'W', reportedAt, scale)];
    }
    if (setpoint && domain === 'climate' && isListed(s.entity_id)) {
      const value = toNumber(s.attributes[setpoint.rangeAttribute]) ?? (s.state === setpoint.hvacMode ? toNumber(s.attributes.temperature) : null);
      return [toEntity(s, value, toUnit(config.unit_system.temperature), toEpoch(s.last_updated))];
    }
    return [];
  }), entryOf);
};

/** the measurement's current readings, in the dashboard's shape */
export const listMeasurementReadingsFromHaOperation = async (measurement: IMeasurementType): Promise<IMeasurementReading[]> => (await listMeasurementEntitiesFromHaOperation(measurement))
  .map(e => ({
    deviceId: e.deviceId,
    componentId: e.componentId,
    label: e.label,
    ...(e.roomId ? {roomId: e.roomId} : {}),
    value: e.value,
    unit: e.unit,
    timestamp: e.reportedAt === null ? null : new Date(e.reportedAt).toISOString(),
    healthState: e.available ? 'ONLINE' : 'OFFLINE'
  }));

export default listMeasurementEntitiesFromHaOperation;
