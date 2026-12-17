// request/response contracts shared by server/ and client/ - the single source for both. each side re-exports this
// file from its own types/sharedContracts.d.ts, so imports there keep working. types only: it's never loaded at
// runtime (every import of it is `import type`, erased by tsc/esbuild), so it must not contain values.
// the shapes are our own, holding only what the dashboard reads - not SmartThings SDK types - so the server can build
// them from any backend (SmartThings today, Home Assistant next)

export type Nullable<T> = T | null;

// same values as the SmartThings rules API's IntervalUnit
export type IIntervalUnit = 'Second' | 'Minute' | 'Hour' | 'Day' | 'Week' | 'Month' | 'Year';

// a device in a rule summary (the shape SmartThings' SmartApp SDK used; the server builds it from HA entities)
export interface DeviceContext {
  deviceId: string;
  name: string;
  label: string;
  componentId: string;
}

export interface ILocation {
  locationId: string;
  name: string;
}

export interface IRoom {
  roomId: string;
  name: string;
  floorId?: string; // its HA floor, unset when the area has none
}

// an HA floor; rooms point at one by floorId
export interface IFloor {
  floorId: string;
  name: string;
  level: Nullable<number>; // HA's floor level: 0 ground, negative below, higher above; null when not set
}

export interface IScene {
  sceneId: string;
  sceneName: string;
  // SmartThings scenes have no rooms - we maintain our own scene-to-room association (see
  // server/provider/sceneRoomStore.ts) and merge it in here
  roomIds: string[];
  readOnly?: boolean; // set (true) when the DashboardReadOnly label applies: shown, but can't be run
  holiday?: boolean; // set (true) when the Holiday label applies
}

// a switch, lock or motion sensor and its current value of that capability
// a switch's HA entity type: light.*, fan.* or switch.* (plugs, relays and the like)
export type ISwitchKind = 'light' | 'fan' | 'switch';

export interface IDevice {
  deviceId: string;
  label: string;
  roomId?: string; // unset when the device isn't in a room
  value: string; // switch: 'on' | 'off', lock: 'locked' | 'unlocked', motion: 'active' | 'inactive'
  dimmable?: boolean; // switches only: whether it takes a level (switchLevel setLevel)
  kind?: ISwitchKind; // switches only: its HA entity type
  haIcon?: string; // switches only: the icon HA gives it (eg. 'mdi:water'), when it sets one
  readOnly?: boolean; // set (true) when the DashboardReadOnly label applies: shown with its state, but not controllable
  holiday?: boolean; // set (true) when the Holiday label applies
}

// one room's set of rules - with Home Assistant, an automation made from our blueprint
export interface IApp {
  installedAppId: string;
  displayName: string;
  ruleSummary: IRuleSummary;
  // epoch ms when each pending timed pause from the dashboard ends, by rule component ('all' = the whole install)
  reEnableAt: Partial<Record<IRuleComponentType | 'all', number>>;
  readOnly?: boolean; // set (true) when the DashboardReadOnly label applies: shown, but can't be paused or resumed
  holiday?: boolean; // set (true) when the Holiday label applies
}

export type IRuleComponentType = 'daylight' | 'nightlight' | 'transition' | 'idle';

export type IResponseLocations = ILocation[];
export type IResponseRooms = IRoom[];
export type IResponseScenes = IScene[];
export type IResponseSwitches = IDevice[];
export type IResponseLocks = IDevice[];
export type IResponseMotion = IDevice[];
export type IResponseApps = IApp[];
export interface IResponseLocation {
  locationId: string;
  rooms: IResponseRooms;
  floors: IFloor[];
  scenes: IResponseScenes;
  switches: IResponseSwitches;
  locks: IResponseLocks;
  motion: IResponseMotion;
  apps: IResponseApps;
}

// power (W): metered plugs and the like. powerFlow (W): the Powerwall's solar, home, grid and battery flows.
// solarPanels (W): each panel's microinverter. batteryCharge / batteryReserve (%): the Powerwall's charge and backup reserve
export type IMeasurementType = 'temperature' | 'humidity' | 'battery' | 'heatingSetpoint' | 'coolingSetpoint'
  | 'power' | 'powerFlow' | 'solarPanels' | 'batteryCharge' | 'batteryReserve';

// one reading per device *component* that reports the measurement (multi-sensors may report on a non-main component)
export interface IMeasurementReading {
  deviceId: string;
  componentId: string;
  label: string;
  componentLabel?: string; // only set for non-main components
  roomId?: string;
  value: Nullable<number>; // null when the device hasn't reported or its status couldn't be read
  unit: Nullable<string>; // 'F' | 'C' for temperature and setpoints, '%' for humidity and battery, 'W' for power
  timestamp: Nullable<string>; // ISO-8601 time of the last reported value
  healthState: Nullable<string>; // 'ONLINE' | 'OFFLINE' | 'UNKNOWN'
}
export interface IResponseMeasurements {
  locationId: string;
  measurement: IMeasurementType;
  readings: IMeasurementReading[];
}

export interface IMeasurementHistoryPoint {
  epoch: number; // unix epoch milliseconds
  value: number;
}
// a stretch when the sensor's device was offline (recorded from its SmartThings health state)
export interface IMeasurementOfflineInterval {
  from: number; // epoch ms, clamped to the window start
  to: Nullable<number>; // epoch ms it came back online, null if still offline
}
// one series per device component, points sorted oldest first - recorded by the server (see server/operations/recordMeasurementsOperation.ts),
// so a series only goes back as far as recording (plus the one-time startup backfill) does
export interface IMeasurementHistorySeries {
  deviceId: string;
  componentId: string;
  label: string;
  componentLabel?: string;
  roomId?: string;
  unit: Nullable<string>;
  points: IMeasurementHistoryPoint[]; // only real readings inside the window (bucket averages when bucketed)
  // the last real reading before `since` (at its true time, never bucketed) - lets the client start a line/average at
  // the window edge by carrying it forward. kept separate from points so points never contain made-up values, and a
  // long gap between readings stays visible
  leadIn: Nullable<IMeasurementHistoryPoint>; // null when the device was offline at `since`
  // offline stretches within the window - a reading only carries forward ("no change") while the device is online
  offline: IMeasurementOfflineInterval[];
}
export interface IResponseMeasurementHistory {
  locationId: string;
  measurement: IMeasurementType;
  since: number; // epoch ms - start of the requested window
  until: number; // epoch ms - when the history was read
  series: IMeasurementHistorySeries[];
}

// current outdoor conditions from the SmartThings location weather service (The Weather Channel data, for the location's
// geo-coordinates). values are converted to the location's temperature scale (see IResponseWeather's units); null = not reported
export interface IWeatherConditions {
  phrase: Nullable<string>; // e.g. 'Partly Cloudy' - English text from the weather vendor
  temperature: Nullable<number>;
  feelsLike: Nullable<number>;
  low: Nullable<number>; // today's (or the last 24h's) low/high
  high: Nullable<number>;
  humidity: Nullable<number>; // %
  windSpeed: Nullable<number>;
  windGust: Nullable<number>;
  windDirection: Nullable<string>; // cardinal, e.g. 'SSW'
  uvIndex: Nullable<number>;
  uvDescription: Nullable<string>;
  airQualityIndex: Nullable<number>; // EPA AQI
  sunrise: Nullable<string>; // ISO-8601
  sunset: Nullable<string>;
  updatedAt: number; // epoch ms the vendor last updated these values
}
export interface IResponseWeather {
  locationId: string;
  temperatureUnit: 'F' | 'C'; // the location's temperature scale
  speedUnit: 'mph' | 'km/h';
  precipUnit: 'in' | 'mm';
  // null when SmartThings has no weather for the location (eg. no geo-coordinates set) or the service didn't answer
  current: Nullable<IWeatherConditions>;
  forecast: IMeasurementHistoryPoint[]; // hourly temperature for the next ~12 hours, oldest first
  precipNext24h: Nullable<number>;
  snowNext24h: Nullable<number>;
  since: number; // epoch ms - start of the requested history window
  until: number; // epoch ms - when the response was built
  // recorded outdoor temperature at or after `since`, oldest first - the service has no history, so the server records
  // it on every measurement poll (see server/operations/recordWeatherOperation.ts)
  history: IMeasurementHistoryPoint[];
  recordingSince: Nullable<number>; // epoch ms of the first recorded reading (null = nothing recorded yet)
}

// motion = a motion sensor; light = any other switch (lights, plugs, fans - SmartThings doesn't say which)
export type IActivityKind = 'motion' | 'light';

// [start, end) epoch ms of one active/on stretch, clipped to the window - end equals `until` while still active/on
export type IActivityPeriod = [number, number];

export interface IActivityDevice {
  deviceId: string;
  label: string;
  roomId?: string;
  kind: IActivityKind;
  periods: IActivityPeriod[]; // oldest first
}

// motion/switch activity recorded from the control SmartApp's event subscriptions (see server/provider/activityStore.ts)
export interface IResponseActivity {
  locationId: string;
  since: number; // epoch ms - start of the requested window
  until: number; // epoch ms - when the activity was read
  // when recording started for this location (null = nothing recorded yet) - there's no data before it, so a window
  // starting earlier is only partly covered
  recordingSince: Nullable<number>;
  devices: IActivityDevice[];
}

// a dashboard device command, in SmartThings' command shape (capability + command + arguments), which the server maps
// onto a Home Assistant service: switch on/off, switchLevel setLevel [level, rate], lock lock/unlock
export interface IDeviceCommand {
  capability: string;
  command: string;
  component?: string;
  arguments?: (Record<string, unknown> | string | number)[];
}

export type ISseEventType = 'switch' | 'lock' | 'motion' | 'rule';

export interface ISseEvent {
  deviceId: string;
  value: string;
}

export interface ISseRuleEvent {
  appId: string;
  ruleSummary: IRuleSummary;
}

export interface IRuleSwitchLevelInfo {
  deviceId: string;
  switchLevel: number;
}
export interface IRuleSummary {
  dayControlSwitch: DeviceContext;
  daySwitches: DeviceContext[];
  dayDimmableSwitches: DeviceContext[];
  dayNonDimmableSwitches: DeviceContext[];
  dayDimmableSwitchLevels: IRuleSwitchLevelInfo[];
  nightControlSwitch: DeviceContext;
  nightSwitches: DeviceContext[];
  nightDimmableSwitches: DeviceContext[];
  nightNonDimmableSwitches: DeviceContext[];
  nightDimmableSwitchLevels: IRuleSwitchLevelInfo[];
  motionSensors: DeviceContext[];
  motionIdleTimeout: number;
  motionIdleTimeoutUnit: IIntervalUnit;
  motionDurationDelay: number;
  dayStartTime: string;
  dayNightTime: string;
  nightEndTime: string;
  motionMultipleAll: boolean;
  enableAllRules: boolean;
  enableDaylightRule: boolean;
  enableNightlightRule: boolean;
  enableIdleRule: boolean;
  enableTransitionRule: boolean;
  tempDisableAllRules: boolean;
  tempDisableDaylightRule: boolean;
  tempDisableNightlightRule: boolean;
  tempDisableIdleRule: boolean;
  tempDisableTransitionRule: boolean;
  installedAppId: string;
  ruleIds: string[];
}
