import type {HassEntity} from 'home-assistant-js-websocket';
import type {IHaArea, IHaDevice, IHaEntityEntry} from 'types/homeAssistant';
import type {IDevice, IResponseLocation, IScene, Nullable} from 'types/sharedContracts';
import {callHaWs} from '../provider/haClient';
import readRuleAppsFromHaOperation from './readRuleAppsFromHaOperation';

// areas left off the dashboard, with every entity in them (compared case-insensitively)
const hiddenAreaNames = ['invisible'];

const switchDomains = ['light', 'switch', 'fan'];
const motionDeviceClasses = ['motion', 'occupancy', 'presence'];

const domainOf = (entityId: string): string => entityId.split('.')[0];

/**
 * The location's rooms, devices, scenes and rule apps, from Home Assistant. Rooms are HA areas. Devices and scenes are
 * HA entities, keyed by entity id. An entity only shows if it is in a shown area (its own, else its device's), and isn't
 * disabled, hidden, or a config/diagnostic entity: marking an entity hidden in HA takes it off the dashboard. There are
 * no SmartThings rules here, so `rules` is always empty.
 */
const readLocationFromHaOperation = async (locationId: string): Promise<IResponseLocation> => {
  const [areas, devices, entries, states] = await Promise.all([
    callHaWs<IHaArea[]>({type: 'config/area_registry/list'}),
    callHaWs<IHaDevice[]>({type: 'config/device_registry/list'}),
    callHaWs<IHaEntityEntry[]>({type: 'config/entity_registry/list'}),
    callHaWs<HassEntity[]>({type: 'get_states'})
  ]);

  const shownAreas = areas.filter(a => !hiddenAreaNames.includes(a.name.toLowerCase()));
  const shownAreaIds = new Set(shownAreas.map(a => a.area_id));
  const deviceAreaById = new Map(devices.map(d => [d.id, d.area_id]));
  const entryById = new Map(entries.map(e => [e.entity_id, e]));

  // the entity's area when it should show on the dashboard
  const shownAreaOf = (entityId: string): Nullable<string> => {
    const entry = entryById.get(entityId);
    if (!entry || entry.disabled_by || entry.hidden_by || entry.entity_category) {
      return null;
    }
    const areaId = entry.area_id ?? (entry.device_id ? deviceAreaById.get(entry.device_id) : null);
    return areaId && shownAreaIds.has(areaId) ? areaId : null;
  };
  const label = (s: HassEntity): string => {
    const entry = entryById.get(s.entity_id);
    return s.attributes.friendly_name ?? entry?.name ?? entry?.original_name ?? s.entity_id;
  };
  const toDevices = (filter: (s: HassEntity) => boolean, toValue: (state: string) => string): IDevice[] => states.flatMap(s => {
    const roomId = filter(s) ? shownAreaOf(s.entity_id) : null;
    return roomId ? [{deviceId: s.entity_id, label: label(s), roomId: roomId, value: toValue(s.state)}] : [];
  });

  const scenes = states.flatMap((s): IScene[] => {
    const roomId = domainOf(s.entity_id) === 'scene' ? shownAreaOf(s.entity_id) : null;
    return roomId ? [{sceneId: s.entity_id, sceneName: label(s), roomIds: [roomId]}] : [];
  });

  return {
    locationId: locationId,
    rooms: shownAreas.map(a => ({roomId: a.area_id, name: a.name})),
    scenes: scenes,
    // values are already 'on'/'off' (and 'locked'/'unlocked') like SmartThings', apart from motion's
    switches: toDevices(s => switchDomains.includes(domainOf(s.entity_id)), state => state),
    locks: toDevices(s => domainOf(s.entity_id) === 'lock', state => state),
    motion: toDevices(
      s => domainOf(s.entity_id) === 'binary_sensor' && motionDeviceClasses.includes(s.attributes.device_class ?? ''),
      state => (state === 'on' ? 'active' : 'inactive')
    ),
    rules: [],
    apps: await readRuleAppsFromHaOperation(states)
  };
};

export default readLocationFromHaOperation;
