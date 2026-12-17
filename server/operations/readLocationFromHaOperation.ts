import type {IDevice, IResponseLocation, IScene, ISwitchKind} from 'types/sharedContracts.js';
import {deviceTypeOf, deviceValueOf, domainOf, isDimmable, readHaSnapshot, withLabelFlags} from '../provider/haRegistry.js';
import readRuleAppsFromHaOperation from './readRuleAppsFromHaOperation.js';

/**
 * The location's rooms, devices, scenes and rule apps, from Home Assistant. Rooms are HA areas. Devices and scenes are
 * HA entities, keyed by entity id, shown when they're listed (see provider/haRegistry.ts - marking an entity hidden in
 * HA takes it off the dashboard) and in a shown area.
 */
const readLocationFromHaOperation = async (locationId: string): Promise<IResponseLocation> => {
  const snapshot = await readHaSnapshot();
  const {shownAreas, floors, states, areaOf, isListed, label} = snapshot;

  const toDevices = (type: ReturnType<typeof deviceTypeOf>): IDevice[] => states.flatMap(s => {
    const roomId = deviceTypeOf(s) === type && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    if (!roomId) {
      return [];
    }
    const device: IDevice = {deviceId: s.entity_id, label: label(s), roomId: roomId, value: deviceValueOf(s)};
    // switches say whether they dim, so the dashboard only sends levels to those
    return [withLabelFlags(snapshot, type === 'switch' ? {...device, dimmable: isDimmable(s), kind: domainOf(s.entity_id) as ISwitchKind, ...(s.attributes.icon ? {haIcon: s.attributes.icon} : {})} : device, s.entity_id)];
  });

  const scenes = states.flatMap((s): IScene[] => {
    const roomId = domainOf(s.entity_id) === 'scene' && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    return roomId ? [withLabelFlags(snapshot, {sceneId: s.entity_id, sceneName: label(s), roomIds: [roomId]}, s.entity_id)] : [];
  });

  return {
    locationId: locationId,
    rooms: shownAreas.map(a => ({roomId: a.area_id, name: a.name, ...(a.floor_id ? {floorId: a.floor_id} : {})})),
    floors: floors.map(f => ({floorId: f.floor_id, name: f.name, level: f.level})),
    scenes: scenes,
    switches: toDevices('switch'),
    locks: toDevices('lock'),
    motion: toDevices('motion'),
    apps: await readRuleAppsFromHaOperation(snapshot)
  };
};

export default readLocationFromHaOperation;
