import type {Command} from '@smartthings/core-sdk';
import {StatusCodes} from 'http-status-codes';
import type {ISseEvent, ISseEventType, Nullable} from 'types/sharedContracts';
import ReturnResultError from '../exceptions/returnResultError';
import {callHaRest} from '../provider/haClient';
import sse from '../provider/sse';
import type {IHaState} from '../types/homeAssistant';

const switchDomains = ['light', 'switch', 'fan'];

const domainOf = (entityId: string): string => entityId.split('.')[0];

interface IHaService {
  domain: string;
  service: string;
  data?: Record<string, unknown>;
}

// the dashboard still sends SmartThings commands (switch on/off, switchLevel setLevel [level, rate], lock lock/unlock):
// map one onto the HA service that does the same to the entity
const toHaService = (entityId: string, command: Command): IHaService => {
  const domain = domainOf(entityId);
  const unsupported = (): never => {
    throw new ReturnResultError(`[${command.capability}.${command.command}] isn't supported for [${entityId}]`, StatusCodes.BAD_REQUEST);
  };

  if (command.capability === 'switch' && switchDomains.includes(domain) && ['on', 'off'].includes(command.command)) {
    return {domain: domain, service: `turn_${command.command}`};
  }
  if (command.capability === 'switchLevel' && command.command === 'setLevel') {
    // only lights dim; SmartThings' rate argument has no HA equivalent worth matching, so it's ignored
    const level = Number(command.arguments?.[0]);
    if (domain !== 'light' || !Number.isFinite(level)) {
      return unsupported();
    }
    // eslint-disable-next-line camelcase
    return {domain: domain, service: 'turn_on', data: {brightness_pct: level}};
  }
  if (command.capability === 'lock' && domain === 'lock' && ['lock', 'unlock'].includes(command.command)) {
    return {domain: domain, service: command.command};
  }
  return unsupported();
};

// HA's REST service call returns the states that changed while it ran. Until the server subscribes to HA's state
// changes, pass the target's on to the dashboards, so a command they send shows without a reload
const sendChangedStates = (entityId: string, changed: IHaState[]): void => {
  const state = changed.find(s => s.entity_id === entityId);
  const type: Nullable<ISseEventType> = domainOf(entityId) === 'lock' ? 'lock' : switchDomains.includes(domainOf(entityId)) ? 'switch' : null;
  if (state && type) {
    const event: ISseEvent = {deviceId: entityId, value: state.state};
    sse.send(JSON.stringify(event), type);
  }
};

const callService = async (entityId: string, {domain, service, data}: IHaService): Promise<IHaState[]> => await callHaRest<IHaState[]>(
  `/api/services/${domain}/${service}`,
  // eslint-disable-next-line camelcase
  {method: 'POST', body: JSON.stringify({...data, entity_id: entityId})}
);

/** run a dashboard device command (a SmartThings-shaped `Command`) on the HA entity `entityId` */
export const executeDeviceCommandOnHa = async (entityId: string, command: Command): Promise<void> => {
  sendChangedStates(entityId, await callService(entityId, toHaService(entityId, command)));
};

/** activate the HA scene `entityId` */
export const executeSceneOnHa = async (entityId: string): Promise<void> => {
  if (domainOf(entityId) !== 'scene') {
    throw new ReturnResultError(`[${entityId}] isn't a scene`, StatusCodes.BAD_REQUEST);
  }
  await callService(entityId, {domain: 'scene', service: 'turn_on'});
};
