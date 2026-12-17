import type {HassEntity, HassEvent} from 'home-assistant-js-websocket';
import type {ISseEvent, ISseRuleEvent, Nullable} from 'types/sharedContracts.js';
import {getHaConnection} from './haClient.js';
import {deviceTypeOf, deviceValueOf, domainOf} from './haRegistry.js';
import sse from './sse.js';

interface IHaStateChangedData {
  entity_id: string;
  old_state: Nullable<HassEntity>;
  new_state: Nullable<HassEntity>;
}

// one HA state change, passed on to the dashboards as the SSE event they already handle. Only a changed state counts:
// attribute-only changes (brightness, a sensor's last_seen, ...) are frequent and the dashboard doesn't show them
const onStateChanged = ({old_state: oldState, new_state: newState}: IHaStateChangedData): void => {
  if (!newState || oldState?.state === newState.state) {
    return;
  }

  // any automation turning on or off: dashboards reload their location data, which picks up its state. The location
  // read decides which automations are rule apps, so this doesn't have to
  if (domainOf(newState.entity_id) === 'automation') {
    const appId = (newState.attributes.id as string | undefined) ?? '';
    const event: Pick<ISseRuleEvent, 'appId'> = {appId};
    sse.send(JSON.stringify(event), 'rule');
    return;
  }

  // every switch, lock and motion sensor, shown or not: dashboards ignore ids they don't list
  const type = deviceTypeOf(newState);
  if (type) {
    const event: ISseEvent = {deviceId: newState.entity_id, value: deviceValueOf(newState)};
    sse.send(JSON.stringify(event), type);
  }
};

/**
 * Subscribe to HA's state changes and pass them on to the dashboards over SSE (provider/sse.ts). The library
 * resubscribes by itself after a reconnect; a failed first connect is retried after a minute.
 */
export const startHaEventForwarding = (): void => {
  getHaConnection()
    .then(async c => await c.subscribeEvents<HassEvent>(e => onStateChanged(e.data as IHaStateChangedData), 'state_changed'))
    // eslint-disable-next-line no-console
    .then(() => console.info('Forwarding Home Assistant state changes to dashboards'))
    .catch((e: unknown) => {
      // eslint-disable-next-line no-console
      console.error('Subscribing to Home Assistant state changes failed, retrying in a minute', e instanceof Error ? e.message : e);
      setTimeout(startHaEventForwarding, 60 * 1000);
    });
};
