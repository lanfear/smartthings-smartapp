import type {IHaAutomationConfig, IHaBlueprintInput, IHaBlueprintList, IHaDuration} from 'types/homeAssistant.js';
import type {DeviceContext, IApp, IIntervalUnit, IRuleSummary, IRuleSwitchLevelInfo} from 'types/sharedContracts.js';
import {callHaRest, callHaWs} from '../provider/haClient.js';
import {withLabelFlags, type IHaSnapshot} from '../provider/haRegistry.js';
import reEnableStore from '../provider/reEnableStore.js';

// our blueprint, recognised by its source_url, so it's found whatever path it was imported to in HA
const ruleBlueprintFileName = 'daylight_nightlight_room.yaml';

const secondsPerMinute = 60;
const secondsPerHour = 3600;
const secondsPerDay = 86400;

// every input's default, flattening the sections the blueprint groups its inputs into
const collectInputDefaults = (inputs: Record<string, IHaBlueprintInput> = {}): Record<string, unknown> =>
  Object.fromEntries(Object.entries(inputs).flatMap(([key, input]) => (
    input.input ? Object.entries(collectInputDefaults(input.input)) : 'default' in input ? [[key, input.default]] : []
  )));

const durationToSeconds = (duration: IHaDuration | undefined): number => {
  if (!duration) {
    return 0;
  }
  if (typeof duration === 'string') {
    const [hours = 0, minutes = 0, seconds = 0] = duration.split(':').map(Number);
    return (hours * secondsPerHour) + (minutes * secondsPerMinute) + seconds;
  }
  return ((duration.days ?? 0) * secondsPerDay) + ((duration.hours ?? 0) * secondsPerHour) + ((duration.minutes ?? 0) * secondsPerMinute) + (duration.seconds ?? 0);
};

// the rule summary keeps a timeout as a number and unit - whole minutes when it is, else seconds
const toTimeoutAndUnit = (seconds: number): [number, IIntervalUnit] =>
  (seconds > 0 && seconds % secondsPerMinute === 0 ? [seconds / secondsPerMinute, 'Minute'] : [seconds, 'Second']);

// rule summary times are ISO strings whose UTC hour and minute are the local time of day (what the SmartThings rule
// app stored, and what the client reads) - the date doesn't matter
const timeOfDayToSummaryTime = (time: unknown): string => `2000-01-01T${typeof time === 'string' ? time : '00:00:00'}.000Z`;

const asEntityIds = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : typeof value === 'string' && value ? [value] : []);

/**
 * The rooms run by our blueprint, as rule apps: each automation made from it becomes an IApp whose rule summary is
 * built from its blueprint inputs (the stored ones over the blueprint's defaults). An automation that is turned off
 * shows as all of its rules paused.
 */
const readRuleAppsFromHaOperation = async (snapshot: Pick<IHaSnapshot, 'states' | 'isListed' | 'isReadOnly' | 'isHoliday'>): Promise<IApp[]> => {
  const {states, isListed} = snapshot;
  const blueprints = await callHaWs<IHaBlueprintList>({type: 'blueprint/list', domain: 'automation'});
  const defaultsByPath = new Map(Object.entries(blueprints)
    .filter(([, b]) => b.metadata?.source_url?.endsWith(`/${ruleBlueprintFileName}`))
    .map(([path, b]) => [path, collectInputDefaults(b.metadata?.input)]));
  if (defaultsByPath.size === 0) {
    return [];
  }

  const stateById = new Map(states.map(s => [s.entity_id, s]));
  const label = (entityId: string): string => {
    const name = stateById.get(entityId)?.attributes.friendly_name;
    return typeof name === 'string' ? name : entityId;
  };
  const toDeviceContext = (entityId: string): DeviceContext => ({deviceId: entityId, name: label(entityId), label: label(entityId), componentId: 'main'});
  // dimmable = a light with any color mode besides plain on/off - the same test as the blueprint's
  const isDimmable = (entityId: string): boolean => {
    const modes = stateById.get(entityId)?.attributes.supported_color_modes as unknown;
    return entityId.startsWith('light.') && (Array.isArray(modes) ? modes : ['onoff']).some(m => m !== 'onoff');
  };

  // automations hidden on the dashboard (DashboardHidden, or hidden in HA) aren't rule apps there
  const automations = states.filter(s => s.entity_id.startsWith('automation.') && typeof s.attributes.id === 'string' && isListed(s.entity_id));
  const configs = await Promise.all(automations.map(async a => ({
    entity: a,
    config: await callHaRest<IHaAutomationConfig>(`/api/config/automation/config/${a.attributes.id as string}`)
  })));
  const reEnables = await reEnableStore.list();

  return configs.flatMap(({entity, config}): IApp[] => {
    const defaults = config.use_blueprint ? defaultsByPath.get(config.use_blueprint.path) : null;
    if (!config.use_blueprint || !defaults) {
      return [];
    }
    const input = {...defaults, ...config.use_blueprint.input};
    const bool = (key: string): boolean => input[key] === true;
    const level = (key: string): number => (typeof input[key] === 'number' ? input[key] : 0);

    const dayControl = asEntityIds(input.day_control_switch);
    const nightControl = asEntityIds(input.night_control_switch);
    // the control switch is part of its rule's switches, as in the blueprint
    const daySwitches = [...new Set([...dayControl, ...asEntityIds(input.day_active_switches)])];
    const nightSwitches = [...new Set([...nightControl, ...asEntityIds(input.night_active_switches)])];
    const dayDimmable = daySwitches.filter(isDimmable);
    const nightDimmable = nightSwitches.filter(isDimmable);
    const [motionIdleTimeout, motionIdleTimeoutUnit] = toTimeoutAndUnit(durationToSeconds(input.idle_timeout as IHaDuration));
    const paused = entity.state === 'off';

    const ruleSummary: IRuleSummary = {
      dayControlSwitch: toDeviceContext(dayControl[0] ?? ''),
      daySwitches: daySwitches.map(toDeviceContext),
      dayDimmableSwitches: dayDimmable.map(toDeviceContext),
      dayNonDimmableSwitches: daySwitches.filter(s => !isDimmable(s)).map(toDeviceContext),
      dayDimmableSwitchLevels: dayDimmable.map((s): IRuleSwitchLevelInfo => ({deviceId: s, switchLevel: level('day_level')})),
      nightControlSwitch: toDeviceContext(nightControl[0] ?? ''),
      nightSwitches: nightSwitches.map(toDeviceContext),
      nightDimmableSwitches: nightDimmable.map(toDeviceContext),
      nightNonDimmableSwitches: nightSwitches.filter(s => !isDimmable(s)).map(toDeviceContext),
      nightDimmableSwitchLevels: nightDimmable.map((s): IRuleSwitchLevelInfo => ({deviceId: s, switchLevel: level('night_level')})),
      motionSensors: asEntityIds(input.motion_sensors).map(toDeviceContext),
      motionIdleTimeout: motionIdleTimeout,
      motionIdleTimeoutUnit: motionIdleTimeoutUnit,
      motionDurationDelay: durationToSeconds(input.motion_delay as IHaDuration),
      dayStartTime: timeOfDayToSummaryTime(input.day_start_time),
      dayNightTime: timeOfDayToSummaryTime(input.day_night_time),
      nightEndTime: timeOfDayToSummaryTime(input.night_end_time),
      motionMultipleAll: bool('require_all_motion'),
      enableAllRules: true,
      enableDaylightRule: bool('enable_daylight'),
      enableNightlightRule: bool('enable_nightlight'),
      enableIdleRule: bool('enable_idle'),
      // the blueprint only runs Transition while Daylight and Nightlight are both on
      enableTransitionRule: bool('enable_transition') && bool('enable_daylight') && bool('enable_nightlight'),
      tempDisableAllRules: paused,
      tempDisableDaylightRule: paused,
      tempDisableNightlightRule: paused,
      tempDisableIdleRule: paused,
      tempDisableTransitionRule: paused,
      installedAppId: config.id,
      ruleIds: [entity.entity_id]
    };
    // displayName is the entity's name (falling back to the alias): a name set on the entity in HA overrides the alias
    const reEnableAt = Object.fromEntries(reEnables.filter(r => r.installedAppId === config.id).map(r => [r.ruleComponent, r.reEnableAt]));
    const app: IApp = {installedAppId: config.id, displayName: label(entity.entity_id), ruleSummary: ruleSummary, reEnableAt: reEnableAt};
    return [withLabelFlags(snapshot, app, entity.entity_id)];
  });
};

export default readRuleAppsFromHaOperation;
