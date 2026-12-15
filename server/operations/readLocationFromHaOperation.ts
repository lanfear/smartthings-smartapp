import type {HassEntity} from 'home-assistant-js-websocket';
import type {IDevice, IResponseLocation, IScene} from 'types/sharedContracts';
import {readHaSnapshot} from '../provider/haRegistry';
import readRuleAppsFromHaOperation from './readRuleAppsFromHaOperation';

const switchDomains = ['light', 'switch', 'fan'];
const motionDeviceClasses = ['motion', 'occupancy', 'presence'];

const domainOf = (entityId: string): string => entityId.split('.')[0];

/**
 * The location's rooms, devices, scenes and rule apps, from Home Assistant. Rooms are HA areas. Devices and scenes are
 * HA entities, keyed by entity id, shown when they're listed (see provider/haRegistry.ts - marking an entity hidden in
 * HA takes it off the dashboard) and in a shown area. There are no SmartThings rules here, so `rules` is always empty.
 */
const readLocationFromHaOperation = async (locationId: string): Promise<IResponseLocation> => {
  const {shownAreas, states, areaOf, isListed, label} = await readHaSnapshot();

  const toDevices = (filter: (s: HassEntity) => boolean, toValue: (state: string) => string): IDevice[] => states.flatMap(s => {
    const roomId = filter(s) && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    return roomId ? [{deviceId: s.entity_id, label: label(s), roomId: roomId, value: toValue(s.state)}] : [];
  });

  const scenes = states.flatMap((s): IScene[] => {
    const roomId = domainOf(s.entity_id) === 'scene' && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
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
