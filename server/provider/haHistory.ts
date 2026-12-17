import type {Nullable} from 'types/sharedContracts.js';
import {callHaRest} from './haClient.js';

// one state from /api/history/period with minimal_response. The first per entity is the state in effect at the
// window's start, stamped with the start time
export interface IHaHistoryState {
  entity_id?: string; // only on the first state of each entity
  state: Nullable<string>; // HA's history has the odd state-less entry
  last_changed: string;
}

// entity ids per request, keeping the query string well under HA's request line limit
const entitiesPerRequest = 40;

/** each entity's state changes between `since` and `until` (epoch ms), from HA's recorder, oldest first */
export const readHaHistory = async (entityIds: string[], since: number, until: number): Promise<Map<string, IHaHistoryState[]>> => {
  const chunks = Array.from({length: Math.ceil(entityIds.length / entitiesPerRequest)}, (_, i) => entityIds.slice(i * entitiesPerRequest, (i + 1) * entitiesPerRequest));
  const results = await Promise.all(chunks.map(async ids => await callHaRest<IHaHistoryState[][]>(
    // without end_time HA returns only the day after the start
    `/api/history/period/${new Date(since).toISOString()}?filter_entity_id=${ids.join(',')}&end_time=${new Date(until).toISOString()}&minimal_response&no_attributes`
  )));
  return new Map(results.flat().flatMap((states): [string, IHaHistoryState[]][] => (states[0]?.entity_id ? [[states[0].entity_id, states]] : [])));
};
