// src/theme-context.js
import {deepEqual} from 'fast-equals';
import {useCallback, useEffect} from 'react';
import {useParams} from 'react-router-dom';
import useSWR, {mutate as swrMutate, unstable_serialize as swrKeySerializer, type KeyedMutator} from 'swr';
import {create} from 'zustand';
import type {RouteParams} from '../App';
import getLocation from '../operations/getLocation';
import {useEventSource, useEventSourceListener} from '../providers/EventSourceProvider';
import type {IDevice, IResponseLocation, IRoom, IScene, ISseEvent, ISseRuleEvent, Nullable} from '../types/sharedContracts';
import {setLocation, useLocationContextStore} from './LocationContextStore';

export interface IDeviceContextStore {
  setDeviceData: KeyedMutator<IResponseLocation>;
  loadDeviceDataFromServer: () => Promise<void>;
}

// scenes cached in localStorage (see getFallbackData below) from before `roomIds` was added to IScene won't have
// it yet - treat those as untagged rather than crashing, until the next real fetch replaces the stale cache entry
export const getSceneRoomIds = (scene: IScene): string[] => (scene as Partial<IScene>).roomIds ?? [];

const filteredRooms = ['DO NOT USE'];

const initialDeviceData: IResponseLocation = {
  locationId: '',
  rooms: [],
  floors: [],
  scenes: [],
  switches: [],
  locks: [],
  motion: [],
  apps: []
};

const sortRoom = (r: IRoom, l: IRoom): 1 | -1 | 0 => {
  const rName = r.name.toUpperCase(); // ignore upper and lowercase
  const lName = l.name.toUpperCase(); // ignore upper and lowercase
  return rName < lName ? -1 : rName > lName ? 1 : 0;
};

const sortLabel = (r: IDevice, l: IDevice): 1 | -1 | 0 => {
  const rName = r.label.toUpperCase(); // ignore upper and lowercase
  const lName = l.label.toUpperCase(); // ignore upper and lowercase
  return rName < lName ? -1 : rName > lName ? 1 : 0;
};

const sortScene = (r: IScene, l: IScene): 1 | -1 | 0 => {
  const rName = r.sceneName.toUpperCase(); // ignore upper and lowercase
  const lName = l.sceneName.toUpperCase(); // ignore upper and lowercase
  return rName < lName ? -1 : rName > lName ? 1 : 0;
};

// create context
const getDeviceDataFromServer = async (locationId: string): Promise<IResponseLocation> => {
  if (!locationId) {
    return initialDeviceData;
  }

  const locationData = await getLocation(locationId);
  locationData.rooms = locationData.rooms.sort(sortRoom).filter(r => !filteredRooms.includes(r.name));
  locationData.scenes = locationData.scenes.sort(sortScene);
  locationData.switches = locationData.switches.sort(sortLabel);
  locationData.locks = locationData.locks.sort(sortLabel);
  locationData.motion = locationData.motion.sort(sortLabel);
  return locationData;
};

const getFallbackData = (locationId: string): IResponseLocation => {
  const localStorageData = localStorage.getItem(swrKeySerializer(['locationData', locationId]));
  return localStorageData ? JSON.parse(localStorageData) as IResponseLocation : {
    ...initialDeviceData,
    locationId
  };
};

export const useDeviceData = create<IResponseLocation>(() => initialDeviceData);

// pushes an optimistic local update into the shared 'locationData' SWR cache entry without subscribing to it -
// use this from components that just need to write device state (e.g. per-room SSE handlers) instead of calling
// useDeviceStore(), which would spin up another copy of the mount/'rule'-event revalidation logic below per instance
export const setDeviceDataForLocation = async (locationId: string, data: IResponseLocation): Promise<void> => {
  await swrMutate(['locationData', locationId], JSON.parse(JSON.stringify(data)) as IResponseLocation, {revalidate: false});
};

// one device's new value from a live event, applied to the current cache entry (not a component's possibly stale copy,
// so events arriving close together can't undo each other). A device the location doesn't list is ignored
const setDeviceValueForLocation = async (locationId: Nullable<string>, list: 'switches' | 'locks' | 'motion', {deviceId, value}: ISseEvent): Promise<void> => {
  if (!locationId) {
    return;
  }
  await swrMutate<IResponseLocation>(['locationData', locationId], current => {
    if (!current?.[list].some(d => d.deviceId === deviceId && d.value !== value)) {
      return current;
    }
    return {...current, [list]: current[list].map(d => (d.deviceId === deviceId ? {...d, value} : d))};
  }, {revalidate: false});
};

// re-fetches the shared 'locationData' SWR cache entry (e.g. after executing a scene) without subscribing to it -
// same rationale as setDeviceDataForLocation above
export const revalidateDeviceDataForLocation = async (locationId: string): Promise<void> => {
  await swrMutate(['locationData', locationId]);
};

// SWR hook for device data
export const useDeviceStore = (): IDeviceContextStore => {
  const locationId = useLocationContextStore(s => s.locationId);

  const {data: deviceData, mutate: _setDeviceData} = useSWR(
    locationId ? ['locationData', locationId] : null,
    // swr 2 passes the whole key array as a single argument
    ([, l]: [string, string]) => getDeviceDataFromServer(l),
    {
      revalidateOnMount: true,
      dedupingInterval: 5000,
      fallbackData: locationId ? getFallbackData(locationId) : initialDeviceData
    }
  );

  const setDeviceData: typeof _setDeviceData = useCallback(
    async (data, opts) => await _setDeviceData(JSON.parse(JSON.stringify(data)) as IResponseLocation, opts),
    [_setDeviceData]
  );

  // listen to sse events
  const deviceEventSource = useEventSource({
    source: `${process.env.CLIENT_BUILDTIME_APISERVER_URL}/events`,
    enabled: !!locationId
  });

  // when any rules event comes in, just reload data from server
  useEventSourceListener<ISseRuleEvent>({
    source: deviceEventSource,
    event: {
      name: 'rule',
      listener: () => _setDeviceData()
    }
  });

  // switch, lock and motion changes update that one device
  useEventSourceListener<ISseEvent>({
    source: deviceEventSource,
    event: {name: 'switch', listener: ({data}) => setDeviceValueForLocation(locationId, 'switches', data)}
  });
  useEventSourceListener<ISseEvent>({
    source: deviceEventSource,
    event: {name: 'lock', listener: ({data}) => setDeviceValueForLocation(locationId, 'locks', data)}
  });
  useEventSourceListener<ISseEvent>({
    source: deviceEventSource,
    event: {name: 'motion', listener: ({data}) => setDeviceValueForLocation(locationId, 'motion', data)}
  });

  const loadDeviceDataFromServer = useCallback(async (): Promise<void> => {
    await _setDeviceData();
  }, [_setDeviceData]);

  useEffect(() => {
    // we need to do deep compare here to avoid infinate render loop
    useDeviceData.setState(s => deepEqual(s, deviceData) ? s : ({...s, ...deviceData}));
  }, [deviceData]);

  useEffect(() => {
    if (locationId && locationId !== deviceData.locationId) {
      void loadDeviceDataFromServer();
    }
  }, [locationId, deviceData.locationId, loadDeviceDataFromServer]);

  return {
    setDeviceData,
    loadDeviceDataFromServer
  };
};

export const useLocationIdParam = (): void => {
  const {locationId} = useParams<RouteParams>();
  const activeLocationId = useLocationContextStore(s => s.locationId);

  // if you nav directly to location we have to setup location (itd be nice not to do this in each of the 4 components)
  useEffect(() => {
    if (locationId && locationId !== activeLocationId) {
      setLocation(locationId);
    }
  }, [locationId, activeLocationId]);
};
