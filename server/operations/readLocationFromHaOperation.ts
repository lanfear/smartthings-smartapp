import type {IDevice, IResponseLocation, IScene} from 'types/sharedContracts';
import {deviceTypeOf, deviceValueOf, domainOf, isDimmable, readHaSnapshot} from '../provider/haRegistry';
import readRuleAppsFromHaOperation from './readRuleAppsFromHaOperation';

/**
 * The location's rooms, devices, scenes and rule apps, from Home Assistant. Rooms are HA areas. Devices and scenes are
 * HA entities, keyed by entity id, shown when they're listed (see provider/haRegistry.ts - marking an entity hidden in
 * HA takes it off the dashboard) and in a shown area.
 */
const readLocationFromHaOperation = async (locationId: string): Promise<IResponseLocation> => {
  const snapshot = await readHaSnapshot();
  const {shownAreas, states, areaOf, isListed, isReadOnly, label} = snapshot;
  // readOnly is only set when true, to keep the response small
  const withReadOnly = <T extends object>(item: T, entityId: string): T => (isReadOnly(entityId) ? {...item, readOnly: true} : item);

  const toDevices = (type: ReturnType<typeof deviceTypeOf>): IDevice[] => states.flatMap(s => {
    const roomId = deviceTypeOf(s) === type && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    if (!roomId) {
      return [];
    }
    const device: IDevice = {deviceId: s.entity_id, label: label(s), roomId: roomId, value: deviceValueOf(s)};
    // switches say whether they dim, so the dashboard only sends levels to those
    return [withReadOnly(type === 'switch' ? {...device, dimmable: isDimmable(s)} : device, s.entity_id)];
  });

  const scenes = states.flatMap((s): IScene[] => {
    const roomId = domainOf(s.entity_id) === 'scene' && isListed(s.entity_id) ? areaOf(s.entity_id) : null;
    return roomId ? [withReadOnly({sceneId: s.entity_id, sceneName: label(s), roomIds: [roomId]}, s.entity_id)] : [];
  });

  return {
    locationId: locationId,
    rooms: shownAreas.map(a => ({roomId: a.area_id, name: a.name})),
    scenes: scenes,
    switches: toDevices('switch'),
    locks: toDevices('lock'),
    motion: toDevices('motion'),
    apps: await readRuleAppsFromHaOperation(snapshot)
  };
};

export default readLocationFromHaOperation;
