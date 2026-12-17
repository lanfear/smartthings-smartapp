import type {HassEntity} from 'home-assistant-js-websocket';
import type {IHaEntityEntry, IHaState} from 'types/homeAssistant';
import type {IMeasurementReading, IMeasurementType, Nullable} from 'types/sharedContracts';
import {readHaSnapshot, type IHaSnapshot} from '../provider/haRegistry';

// one entity reporting a measurement. SmartThings' device + component maps onto HA's device + entity, so a
// thermostat's temperature sensor and its climate entity (with the setpoints) share a deviceId, as they did
export interface IHaMeasurementEntity {
  deviceId: string; // the HA device, or the entity id for an entity without a device
  componentId: string; // the entity id
  label: string;
  roomId: Nullable<string>;
  value: Nullable<number>; // null when the entity has no number to report (unavailable, unknown)
  unit: Nullable<string>; // 'F' | 'C' for temperatures (SmartThings' spelling), 'W' for power, else HA's unit, eg. '%'
  scale: number; // multiplies the entity's raw state into `unit` (eg. 1000 for a power sensor reporting kW), for history
  reportedAt: Nullable<number>; // epoch ms of the last report, even an unchanged one
  available: boolean;
  changedAt: number; // epoch ms the entity's state (eg. to or from unavailable) last changed
}

// measurements reported as a sensor's state, by the sensor's device_class
const sensorDeviceClasses: Partial<Record<IMeasurementType, string>> = {temperature: 'temperature', humidity: 'humidity', battery: 'battery', power: 'power', homePower: 'power'};

// power sensors are split by integration, not by name: solar and battery systems report the whole system (in kW) or
// each solar panel, so they're kept off the plugs' chart. of those, only the Powerwall's load (the whole home's use) is
// recorded for now, as homePower; solar production and the grid/battery flows come later
const systemPowerPlatforms = ['enphase_envoy', 'powerwall'];
const isHomeLoad = (entry: Nullable<IHaEntityEntry>): boolean => entry?.platform === 'powerwall' && entry.translation_key === 'load_instant_power';
const sensorFilters: Partial<Record<IMeasurementType, (entry: Nullable<IHaEntityEntry>) => boolean>> = {
  power: entry => !systemPowerPlatforms.includes(entry?.platform ?? ''),
  homePower: isHomeLoad
};

// power is always recorded in W, whatever unit the sensor reports in; null for a unit we don't know
const powerUnitScales: Record<string, number> = {mW: 0.001, W: 1, kW: 1000, MW: 1000000};
const isPowerMeasurement = (measurement: IMeasurementType): boolean => measurement === 'power' || measurement === 'homePower';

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
 * are listed; battery levels are diagnostic entities, so those are allowed for battery). Pass a snapshot to share one
 * read of HA across several measurements.
 */
const listMeasurementEntitiesFromHaOperation = async (measurement: IMeasurementType, haSnapshot?: IHaSnapshot): Promise<IHaMeasurementEntity[]> => {
  const snapshot = haSnapshot ?? await readHaSnapshot();
  const {config, states, deviceIdOf, entryOf, areaOf, isListed, label} = snapshot;
  const sensorClass = sensorDeviceClasses[measurement];
  const setpoint = setpointSources[measurement];

  const sensorFilter = sensorFilters[measurement] ?? ((): boolean => true);

  const toEntity = (s: HassEntity, value: Nullable<number>, unit: Nullable<string>, reportedAt: Nullable<number>, scale = 1): IHaMeasurementEntity => ({
    deviceId: deviceIdOf(s.entity_id) ?? s.entity_id,
    componentId: s.entity_id,
    label: label(s),
    roomId: areaOf(s.entity_id),
    value: value,
    unit: unit,
    scale: scale,
    reportedAt: reportedAt,
    available: s.state !== 'unavailable',
    changedAt: toEpoch(s.last_changed) ?? Date.now()
  });

  return states.flatMap((s): IHaMeasurementEntity[] => {
    const domain = s.entity_id.split('.')[0];
    if (sensorClass && domain === 'sensor' && s.attributes.device_class === sensorClass && isListed(s.entity_id, measurement === 'battery') && sensorFilter(entryOf(s.entity_id))) {
      const reportedAt = toEpoch((s as IHaState).last_reported ?? s.last_updated);
      const unit = toUnit(s.attributes.unit_of_measurement);
      if (!isPowerMeasurement(measurement)) {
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
  });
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
