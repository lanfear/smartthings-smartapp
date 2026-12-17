import {createConnection, createLongLivedTokenAuth, ERR_CANNOT_CONNECT, ERR_INVALID_AUTH, type Connection, type MessageBase} from 'home-assistant-js-websocket';
import type {Nullable} from 'types/sharedContracts.js';
import settings from './settings.js';

// the library rejects with bare numeric codes - turn the ones we expect into something readable
const describeConnectError = (e: unknown): Error => new Error(
  e === ERR_INVALID_AUTH ? 'Home Assistant rejected HA_TOKEN'
    : e === ERR_CANNOT_CONNECT ? `Cannot connect to Home Assistant at [${settings.haUrl}]`
      : `Connecting to Home Assistant failed [${String(e)}]`
);

let connection: Nullable<Promise<Connection>> = null;

/**
 * The shared websocket connection to Home Assistant, opened on first use. After a drop the library reconnects (and
 * resubscribes) by itself, so callers keep using the same connection. A failed first connect isn't cached: the next
 * call tries again.
 */
export const getHaConnection = async (): Promise<Connection> => {
  connection ??= createConnection({auth: createLongLivedTokenAuth(settings.haUrl, settings.haToken)}).then(c => {
    // eslint-disable-next-line no-console
    c.addEventListener('disconnected', () => console.warn('Home Assistant connection lost, reconnecting'));
    // eslint-disable-next-line no-console
    c.addEventListener('ready', () => console.info('Home Assistant connection restored'));
    return c;
  }, (e: unknown) => {
    connection = null;
    throw describeConnectError(e);
  });
  return await connection;
};

/* One websocket command (eg. {type: 'config/area_registry/list'}) and its result */
export const callHaWs = async <T>(message: MessageBase): Promise<T> => await (await getHaConnection()).sendMessagePromise<T>(message);

/* One REST API call (path from the root, eg. '/api/config'); throws on a non-2xx status */
export const callHaRest = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(`${settings.haUrl}${path}`, {
    ...init,
    headers: {Authorization: `Bearer ${settings.haToken}`, 'Content-Type': 'application/json', ...init.headers}
  });
  if (!response.ok) {
    throw new Error(`Home Assistant ${init.method ?? 'GET'} [${path}] failed with [${response.status}] ${response.statusText}`);
  }
  return await response.json() as T;
};
