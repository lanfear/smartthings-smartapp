import {StatusCodes} from 'http-status-codes';
import ReturnResultError from '../exceptions/returnResultError.js';
import {readHaSnapshot, type IHaSnapshot} from '../provider/haRegistry.js';

const assertControllableIn = ({isListed, isReadOnly}: IHaSnapshot, entityId: string): void => {
  if (!isListed(entityId)) {
    throw new ReturnResultError(`[${entityId}] isn't shown on the dashboard`, StatusCodes.FORBIDDEN);
  }
  if (isReadOnly(entityId)) {
    throw new ReturnResultError(`[${entityId}] is read-only on the dashboard`, StatusCodes.FORBIDDEN);
  }
};

/**
 * Refuse (403) a dashboard request to control an entity the dashboard doesn't offer control of: one that's read-only
 * (DashboardReadOnly label) or not shown at all (DashboardHidden, or hidden/disabled in HA). An entity HA doesn't know
 * is NOT_FOUND: HA would accept a service call for it and do nothing.
 */
export const assertDashboardControllable = async (entityId: string): Promise<void> => {
  const snapshot = await readHaSnapshot();
  if (!snapshot.states.some(s => s.entity_id === entityId)) {
    throw new ReturnResultError(`[${entityId}] isn't a Home Assistant entity`, StatusCodes.NOT_FOUND);
  }
  assertControllableIn(snapshot, entityId);
};

/** the same for an automation, by its config id (a rule app's installedAppId) */
export const assertDashboardAutomationControllable = async (automationId: string): Promise<void> => {
  const snapshot = await readHaSnapshot();
  const automation = snapshot.states.find(s => s.entity_id.startsWith('automation.') && s.attributes.id === automationId);
  if (automation) {
    assertControllableIn(snapshot, automation.entity_id);
  }
};
