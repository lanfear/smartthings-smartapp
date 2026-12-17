import type {HassEntity} from 'home-assistant-js-websocket';
import type {IActivityDevice, IActivityKind, IActivityPeriod, IResponseActivity, Nullable} from 'types/sharedContracts.js';
import {readHaHistory, type IHaHistoryState} from '../provider/haHistory.js';
import {domainOf, isMotionSensor, readHaSnapshot, switchDomains} from '../provider/haRegistry.js';
import {clampHistoryHours} from './listMeasurementHistoryOperation.js';

const msPerHour = 60 * 60 * 1000;

// on/active stretches from HA's history, whose first state is the one in effect at the window's start. Anything but
// 'on' (off, unavailable, unknown) ends a stretch
const buildPeriods = (states: IHaHistoryState[], until: number): IActivityPeriod[] => {
  const periods: IActivityPeriod[] = [];
  let onSince: Nullable<number> = null;
  for (const {state, last_changed: changed} of states) {
    const epoch = Date.parse(changed);
    if (state === 'on' && onSince === null) {
      onSince = epoch;
    } else if (state !== 'on' && onSince !== null) {
      periods.push([onSince, epoch]);
      onSince = null;
    }
  }
  if (onSince !== null) {
    periods.push([onSince, until]);
  }
  return periods;
};

/**
 * Motion sensor and switch activity over the last `hours`, from HA's recorder history - only as far back as it keeps
 * (10 days by default), which `recordingSince` marks. Devices are the dashboard's (see readLocationFromHaOperation).
 */
const listActivityOperation = async (locationId: string, hours?: number): Promise<IResponseActivity> => {
  const until = Date.now();
  const since = until - (clampHistoryHours(hours) * msPerHour);
  const {states, areaOf, deviceIdOf, isListed, label} = await readHaSnapshot();

  // a device with a motion sensor counts as motion only (some also have a switch, eg. for their status light)
  const shown = (s: HassEntity): boolean => isListed(s.entity_id) && areaOf(s.entity_id) !== null;
  const motion = states.filter(s => isMotionSensor(s) && shown(s));
  const motionDeviceIds = new Set(motion.map(s => deviceIdOf(s.entity_id)).filter(id => id !== null));
  const switches = states.filter(s => switchDomains.includes(domainOf(s.entity_id)) && shown(s) && !motionDeviceIds.has(deviceIdOf(s.entity_id) ?? ''));
  const entities = [
    ...motion.map((s): [HassEntity, IActivityKind] => [s, 'motion']),
    ...switches.map((s): [HassEntity, IActivityKind] => [s, 'light'])
  ];

  const history = await readHaHistory(entities.map(([s]) => s.entity_id), since, until);
  // HA stamps each entity's first state with the window start, unless it has nothing that old
  const firstEpochs = [...history.values()].map(h => Date.parse(h[0].last_changed)).filter(Number.isFinite);
  const recordingSince = firstEpochs.length ? Math.min(...firstEpochs) : null;

  const devices = entities.map(([s, kind]): IActivityDevice => ({
    deviceId: s.entity_id,
    label: label(s),
    roomId: areaOf(s.entity_id) ?? '',
    kind: kind,
    periods: buildPeriods(history.get(s.entity_id) ?? [], until)
  }));

  return {locationId, since, until, recordingSince, devices};
};

export default listActivityOperation;
