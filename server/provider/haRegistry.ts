import type {HassConfig, HassEntity} from 'home-assistant-js-websocket';
import type {IHaArea, IHaDevice, IHaEntityEntry, IHaFloor, IHaLabel} from 'types/homeAssistant.js';
import type {ISseEventType, Nullable} from 'types/sharedContracts.js';
import {callHaWs} from './haClient.js';

// entity domains the dashboard shows as switches, and the binary_sensor device classes it shows as motion sensors
export const switchDomains = ['light', 'switch', 'fan'];
export const motionDeviceClasses = ['motion', 'occupancy', 'presence'];

export const domainOf = (entityId: string): string => entityId.split('.')[0];

// lights that take a brightness: any color mode but plain on/off (switches and fans never do here)
export const isDimmable = (state: HassEntity): boolean => domainOf(state.entity_id) === 'light' && ((state.attributes.supported_color_modes as Nullable<string[]> | undefined) ?? []).some(m => m !== 'onoff');

export const isMotionSensor = (state: HassEntity): boolean => domainOf(state.entity_id) === 'binary_sensor' && motionDeviceClasses.includes(state.attributes.device_class ?? '');

// areas left off the dashboard, with every entity in them (compared case-insensitively)
const hiddenAreaNames = ['invisible'];

// HA labels that change what the dashboard shows, matched by name case-insensitively. On an area, a device or an entity
// they apply to everything beneath it; hidden wins over read-only. No label means shown as usual
const hiddenLabelName = 'dashboardhidden';
const readOnlyLabelName = 'dashboardreadonly';
// marks holiday lights and the like, so the dashboard can make them stand out
const holidayLabelName = 'holiday';

// redis key that history recorded from Home Assistant is stored under, in place of a SmartThings location id. it keeps
// HA series apart from the SmartThings ones the live server still records into the shared redis
/** which dashboard device list (and SSE event) an entity belongs to, if any */
export const deviceTypeOf = (state: HassEntity): Nullable<Exclude<ISseEventType, 'rule'>> => (
  switchDomains.includes(domainOf(state.entity_id)) ? 'switch'
    : domainOf(state.entity_id) === 'lock' ? 'lock'
      : isMotionSensor(state) ? 'motion'
        : null
);

/**
 * An entity's state as the dashboard shows it: switches and locks are already 'on'/'off' and 'locked'/'unlocked' like
 * SmartThings', motion turns 'on'/'off' into 'active'/'inactive'. Anything else (eg. 'unavailable') passes through.
 */
export const deviceValueOf = (state: HassEntity): string => {
  if (!isMotionSensor(state)) {
    return state.state;
  }
  return state.state === 'on' ? 'active' : state.state === 'off' ? 'inactive' : state.state;
};

export const haStoreLocationId = 'homeassistant';

export interface IHaSnapshot {
  config: HassConfig;
  shownAreas: IHaArea[];
  floors: IHaFloor[];
  states: HassEntity[];
  // the entity's HA device, else null (template sensors and the like have none)
  deviceIdOf: (entityId: string) => Nullable<string>;
  // the entity's registry entry, else null (entities outside the registry have none)
  entryOf: (entityId: string) => Nullable<IHaEntityEntry>;
  // the entity's area (its own, else its device's) when that area is shown, else null
  areaOf: (entityId: string) => Nullable<string>;
  // whether the entity belongs on the dashboard: in the registry, not disabled or hidden (in HA, or by the
  // DashboardHidden label on it, its device or its area), not in a hidden area, and not a config/diagnostic entity
  // unless allowCategorized (battery levels are diagnostic entities)
  isListed: (entityId: string, allowCategorized?: boolean) => boolean;
  // whether the DashboardReadOnly label is on the entity, its device or its area: shown, but not controllable
  isReadOnly: (entityId: string) => boolean;
  // whether the Holiday label is on the entity, its device or its area
  isHoliday: (entityId: string) => boolean;
  label: (state: HassEntity) => string;
}

/** an item with the label flags that apply to its entity (readOnly, holiday), each set only when true */
export const withLabelFlags = <T extends object>({isReadOnly, isHoliday}: Pick<IHaSnapshot, 'isReadOnly' | 'isHoliday'>, item: T, entityId: string): T & {readOnly?: boolean; holiday?: boolean} => ({
  ...item,
  ...(isReadOnly(entityId) ? {readOnly: true} : {}),
  ...(isHoliday(entityId) ? {holiday: true} : {})
});

/** the registries and every entity's state, read together, with the dashboard's visibility rules over them */
export const readHaSnapshot = async (): Promise<IHaSnapshot> => {
  const [config, areas, devices, entries, labels, floors, states] = await Promise.all([
    callHaWs<HassConfig>({type: 'get_config'}),
    callHaWs<IHaArea[]>({type: 'config/area_registry/list'}),
    callHaWs<IHaDevice[]>({type: 'config/device_registry/list'}),
    callHaWs<IHaEntityEntry[]>({type: 'config/entity_registry/list'}),
    callHaWs<IHaLabel[]>({type: 'config/label_registry/list'}),
    callHaWs<IHaFloor[]>({type: 'config/floor_registry/list'}),
    callHaWs<HassEntity[]>({type: 'get_states'})
  ]);
  const labelIdsNamed = (name: string): Set<string> => new Set(labels.filter(l => l.name.toLowerCase() === name).map(l => l.label_id));
  const hiddenLabelIds = labelIdsNamed(hiddenLabelName);
  const readOnlyLabelIds = labelIdsNamed(readOnlyLabelName);
  const holidayLabelIds = labelIdsNamed(holidayLabelName);
  const hasLabel = (labelIds: Set<string>, item: Nullable<{labels?: string[]}> | undefined): boolean => !!item?.labels?.some(l => labelIds.has(l));

  const shownAreas = areas.filter(a => !hiddenAreaNames.includes(a.name.toLowerCase()) && !hasLabel(hiddenLabelIds, a));
  const shownAreaIds = new Set(shownAreas.map(a => a.area_id));
  const areaById = new Map(areas.map(a => [a.area_id, a]));
  const deviceById = new Map(devices.map(d => [d.id, d]));
  const entryById = new Map(entries.map(e => [e.entity_id, e]));
  const rawAreaOf = (entry: IHaEntityEntry): Nullable<string> => entry.area_id ?? (entry.device_id ? deviceById.get(entry.device_id)?.area_id ?? null : null);
  // the label on the entity, its device, or its area
  const isLabelled = (labelIds: Set<string>, entry: IHaEntityEntry): boolean => {
    const areaId = rawAreaOf(entry);
    return hasLabel(labelIds, entry)
      || hasLabel(labelIds, entry.device_id ? deviceById.get(entry.device_id) : null)
      || hasLabel(labelIds, areaId ? areaById.get(areaId) : null);
  };

  return {
    config: config,
    shownAreas: shownAreas,
    floors: floors,
    states: states,
    deviceIdOf: entityId => entryById.get(entityId)?.device_id ?? null,
    entryOf: entityId => entryById.get(entityId) ?? null,
    areaOf: entityId => {
      const entry = entryById.get(entityId);
      const areaId = entry ? rawAreaOf(entry) : null;
      return areaId && shownAreaIds.has(areaId) ? areaId : null;
    },
    isListed: (entityId, allowCategorized = false) => {
      const entry = entryById.get(entityId);
      const areaId = entry ? rawAreaOf(entry) : null;
      return !!entry && !entry.disabled_by && !entry.hidden_by && (allowCategorized || !entry.entity_category) && (!areaId || shownAreaIds.has(areaId)) && !isLabelled(hiddenLabelIds, entry);
    },
    isReadOnly: entityId => {
      const entry = entryById.get(entityId);
      return !!entry && isLabelled(readOnlyLabelIds, entry);
    },
    isHoliday: entityId => {
      const entry = entryById.get(entityId);
      return !!entry && isLabelled(holidayLabelIds, entry);
    },
    label: s => {
      const entry = entryById.get(s.entity_id);
      return s.attributes.friendly_name ?? entry?.name ?? entry?.original_name ?? s.entity_id;
    }
  };
};
