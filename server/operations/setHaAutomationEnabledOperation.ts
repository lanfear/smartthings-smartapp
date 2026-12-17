import {StatusCodes} from 'http-status-codes';
import ReturnResultError from '../exceptions/returnResultError.js';
import {callHaRest, callHaWs} from '../provider/haClient.js';
import type {IHaState} from '../types/homeAssistant.js';

/**
 * Turn the HA automation whose config id is `automationId` (a rule app's installedAppId) on or off. HA keeps that state
 * across its own restarts. Throws NOT_FOUND when there's no such automation and NOT_MODIFIED when it's already in that
 * state, like the SmartThings version did, so the route's re-enable handling works the same
 */
const setHaAutomationEnabledOperation = async (automationId: string, enabled: boolean): Promise<void> => {
  const states = await callHaWs<IHaState[]>({type: 'get_states'});
  const automation = states.find(s => s.entity_id.startsWith('automation.') && s.attributes.id === automationId);
  if (!automation) {
    throw new ReturnResultError(`No Home Assistant automation with id [${automationId}]`, StatusCodes.NOT_FOUND);
  }
  if ((automation.state === 'on') === enabled) {
    throw new ReturnResultError(`Automation [${automation.entity_id}] is already ${enabled ? 'enabled' : 'disabled'}`, StatusCodes.NOT_MODIFIED);
  }

  await callHaRest<IHaState[]>(`/api/services/automation/turn_${enabled ? 'on' : 'off'}`, {
    method: 'POST',
    // eslint-disable-next-line camelcase
    body: JSON.stringify({entity_id: automation.entity_id})
  });
};

export default setHaAutomationEnabledOperation;
