import type {IFloor, IResponseLocation, IRoom, Nullable} from '../types/sharedContracts';

// where a room sits for grouping: its HA floor, or the room itself when its area has no floor (Garage, Outdoor...)
export interface IFloorGroup {
  key: string; // the floor id, or 'room:<roomId>' for a room without a floor
  name: string; // the HA floor name, or the room's name
  level: Nullable<number>; // HA's floor level; null for a room without a floor (and a floor without a level)
}

/** "1F - Kitchen" -> "Kitchen": rooms may carry a short floor prefix in HA; it's only trimmed for display */
export const getRoomShortName = (roomName: Nullable<string> | undefined): string => {
  if (!roomName) {
    return '—';
  }
  const parts = roomName.split(' - ');
  return parts.length > 1 ? parts.slice(1).join(' - ') : parts[0];
};

/** a short floor tag from HA's level, for tight spots like the room card badge: 'B' below ground ('B2' further down),
 * 'G' at ground level, '1F', '2F'... above; the floor's name when it has no level */
export const getFloorShortName = (floor: IFloor): string => {
  if (floor.level === null) {
    return floor.name;
  }
  if (floor.level < 0) {
    return floor.level === -1 ? 'B' : `B${-floor.level}`;
  }
  return floor.level === 0 ? 'G' : `${floor.level}F`;
};

// location data cached in localStorage from before floors were added won't have them, until the next real fetch
export const getFloors = (location: IResponseLocation): IFloor[] => (location as Partial<IResponseLocation>).floors ?? [];

/** the floor group of a room, from the location's HA floors */
export const getFloorGroup = (room: IRoom, floors: IFloor[]): IFloorGroup => {
  const floor = room.floorId ? floors.find(f => f.floorId === room.floorId) : null;
  return floor
    ? {key: floor.floorId, name: floor.name, level: floor.level}
    : {key: `room:${room.roomId}`, name: getRoomShortName(room.name), level: null};
};

/** floor groups by room id, for looking up a reading's or device's roomId */
export const getFloorGroupsByRoom = (location: IResponseLocation): Map<string, IFloorGroup> => {
  const floors = getFloors(location);
  return new Map(location.rooms.map(r => [r.roomId, getFloorGroup(r, floors)]));
};

/** top floor first (by level), then floors without a level and rooms without a floor, alphabetically */
export const compareFloorGroups = (a: IFloorGroup, b: IFloorGroup): number => {
  if (a.level !== null && b.level !== null) {
    return b.level - a.level;
  }
  if (a.level !== null || b.level !== null) {
    return a.level === null ? 1 : -1;
  }
  return a.name.localeCompare(b.name);
};

/** the location's HA floors as floor groups, top floor first */
export const getFloorGroups = (location: IResponseLocation): IFloorGroup[] => getFloors(location)
  .map(f => ({key: f.floorId, name: f.name, level: f.level}))
  .sort((a, b) => compareFloorGroups(a, b));

// the ecobee thermostat sits in the middle of the 1st floor, but its HA area ('General') has no floor - so its reading
// counts toward this floor
export const thermostatFloorId = '1st_floor';
