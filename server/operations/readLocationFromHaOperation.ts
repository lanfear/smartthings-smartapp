import type {HassEntity} from 'home-assistant-js-websocket';
import type {IDevice, IResponseLocation, IScene} from 'types/sharedContracts';
import {domainOf, isDimmable, isMotionSensor, readHaSnapshot, switchDomains} from '../provider/haRegistry';
import readRuleAppsFromHaOperation from './readRuleAppsFromHaOperation';

/**
 * The location's rooms, devices, scenes and rule apps, from Home Assistant. Rooms are HA areas. Devices and scenes are
 * HA entities, keyed by entity id, shown when they're listed (see provider/haRegistry.ts - marking an entity hidden in
 * HA takes it off the dashboard) and in a shown area.
 */
const readLocationFromHaOperation = async (locationId: string): Promise<IResponseLocation> => {
  const {shownAreas, states, areaOf, isListed, label} = await readHaSnapshot();

  const toDevices = (filter: (s: HassEntity) => boolean, toValue: (state: string) => string): IDevice[] => states.flatMap(s => {
    const roomId = filter(s) && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    if (!roomId) {
      return [];
    }
    const device: IDevice = {deviceId: s.entity_id, label: label(s), roomId: roomId, value: toValue(s.state)};
    // switches say whether they dim, so the dashboard only sends levels to those
    return [switchDomains.includes(domainOf(s.entity_id)) ? {...device, dimmable: isDimmable(s)} : device];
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
    motion: toDevices(isMotionSensor, state => (state === 'on' ? 'active' : 'inactive')),
    apps: await readRuleAppsFromHaOperation(states)
  };
};

export default readLocationFromHaOperation;
