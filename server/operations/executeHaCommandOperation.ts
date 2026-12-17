import {StatusCodes} from 'http-status-codes';
import type {IDeviceCommand} from 'types/sharedContracts.js';
import ReturnResultError from '../exceptions/returnResultError.js';
import {callHaRest} from '../provider/haClient.js';
import {domainOf, switchDomains} from '../provider/haRegistry.js';
import type {IHaState} from '../types/homeAssistant.js';

interface IHaService {
  domain: string;
  service: string;
  data?: Record<string, unknown>;
}

// the dashboard sends SmartThings-style commands (switch on/off, switchLevel setLevel [level, rate], lock lock/unlock):
// map one onto the HA service that does the same to the entity
const toHaService = (entityId: string, command: IDeviceCommand): IHaService => {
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

const callService = async (entityId: string, {domain, service, data}: IHaService): Promise<IHaState[]> => await callHaRest<IHaState[]>(
  `/api/services/${domain}/${service}`,
  // eslint-disable-next-line camelcase
  {method: 'POST', body: JSON.stringify({...data, entity_id: entityId})}
);

/** run a dashboard device command (`IDeviceCommand`) on the HA entity `entityId` */
export const executeDeviceCommandOnHa = async (entityId: string, command: IDeviceCommand): Promise<void> => {
  // the resulting state change reaches the dashboards through the HA subscription (provider/haEvents.ts)
  await callService(entityId, toHaService(entityId, command));
};

/** activate the HA scene `entityId` */
export const executeSceneOnHa = async (entityId: string): Promise<void> => {
  if (domainOf(entityId) !== 'scene') {
    throw new ReturnResultError(`[${entityId}] isn't a scene`, StatusCodes.BAD_REQUEST);
  }
  await callService(entityId, {domain: 'scene', service: 'turn_on'});
};
