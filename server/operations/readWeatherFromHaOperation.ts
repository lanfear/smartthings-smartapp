import type {HassEntity} from 'home-assistant-js-websocket';
import type {IMeasurementHistoryPoint, Nullable} from 'types/sharedContracts.js';
import {callHaWs} from '../provider/haClient.js';
import type {IHaSnapshot} from '../provider/haRegistry.js';

/* eslint-disable no-console */

// weather entity supported_features bits (WeatherEntityFeature)
const forecastDaily = 1;
const forecastHourly = 2;

const msPerHour = 60 * 60 * 1000;
const hoursPerDay = 24;
const msPerDay = hoursPerDay * msPerHour;
const forecastHours = 12;
const fahrenheitFactor = 1.8;
const fahrenheitOffset = 32;
const kmhPerMph = 1.609344;
const kmhPerMs = 3.6;
const kmhPerKnot = 1.852;
const mmPerInch = 25.4;
const roundTo = (value: number, digits: number): number => Math.round(value * (10 ** digits)) / (10 ** digits);

const compassPoints = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const degreesInCircle = 360;
const degreesPerPoint = degreesInCircle / compassPoints.length;

// HA's weather condition values, as the phrases the dashboard shows (and picks its icons from)
const conditionPhrases: Record<string, string> = {
  'clear-night': 'Clear',
  cloudy: 'Cloudy',
  exceptional: 'Exceptional',
  fog: 'Fog',
  hail: 'Hail',
  lightning: 'Lightning',
  'lightning-rainy': 'Thunderstorms',
  partlycloudy: 'Partly Cloudy',
  pouring: 'Heavy Rain',
  rainy: 'Rain',
  snowy: 'Snow',
  'snowy-rainy': 'Sleet',
  sunny: 'Sunny',
  windy: 'Windy',
  'windy-variant': 'Windy and Cloudy'
};

interface IHaForecast {
  datetime: string;
  temperature?: number;
  templow?: number;
  precipitation?: number;
}

// current outdoor conditions, normalised to °C, km/h and mm (how weatherStore keeps them)
export interface IWeatherFromHa {
  temperatureScale: 'F' | 'C'; // the location's scale, from HA's unit system
  phrase: Nullable<string>;
  temperature: Nullable<number>;
  low: Nullable<number>;
  high: Nullable<number>;
  humidity: Nullable<number>;
  windSpeed: Nullable<number>;
  windGust: Nullable<number>;
  windDirection: Nullable<string>;
  uvIndex: Nullable<number>;
  sunrise: Nullable<string>;
  sunset: Nullable<string>;
  forecast: IMeasurementHistoryPoint[]; // hourly °C for the next hours (empty when the entity has no hourly forecast)
  precipNext24h: Nullable<number>;
  updatedAt: number;
}

const readNumber = (value: unknown): Nullable<number> => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const toCelsius = (value: unknown, unit: unknown): Nullable<number> => {
  const n = readNumber(value);
  return n !== null && unit === '°F' ? roundTo((n - fahrenheitOffset) / fahrenheitFactor, 1) : n;
};

const toKmh = (value: unknown, unit: unknown): Nullable<number> => {
  const n = readNumber(value);
  const factor = unit === 'mph' ? kmhPerMph : unit === 'm/s' ? kmhPerMs : unit === 'kn' ? kmhPerKnot : 1;
  return n === null ? null : roundTo(n * factor, 1);
};

const toMm = (value: unknown, unit: unknown): Nullable<number> => {
  const n = readNumber(value);
  return n !== null && unit === 'in' ? roundTo(n * mmPerInch, 1) : n;
};

const toCompass = (bearing: unknown): Nullable<string> => {
  const n = readNumber(bearing);
  return n === null ? null : compassPoints[Math.round((((n % degreesInCircle) + degreesInCircle) % degreesInCircle) / degreesPerPoint) % compassPoints.length];
};

const getForecast = async (entityId: string, type: 'hourly' | 'daily'): Promise<IHaForecast[]> => {
  try {
    const result = await callHaWs<{response: Record<string, {forecast?: IHaForecast[]} | undefined>}>({
      // eslint-disable-next-line camelcase
      type: 'call_service', domain: 'weather', service: 'get_forecasts', target: {entity_id: entityId}, service_data: {type}, return_response: true
    });
    return result.response[entityId]?.forecast ?? [];
  } catch (e) {
    console.warn('Reading the', type, 'forecast of [', entityId, '] failed', e);
    return [];
  }
};

// today's sunrise and sunset, so the client can tell day from night: sun.sun only has the *next* ones, so while the
// sun is up the next rising is tomorrow's (take a day off it), and while it's down the next setting is (same)
const getSunTimes = (sun: HassEntity | undefined): [Nullable<string>, Nullable<string>] => {
  const rising = typeof sun?.attributes.next_rising === 'string' ? Date.parse(sun.attributes.next_rising) : NaN;
  const setting = typeof sun?.attributes.next_setting === 'string' ? Date.parse(sun.attributes.next_setting) : NaN;
  if (!Number.isFinite(rising) || !Number.isFinite(setting)) {
    return [null, null];
  }
  const up = sun?.state === 'above_horizon';
  return [new Date(up ? rising - msPerDay : rising).toISOString(), new Date(up ? setting : setting - msPerDay).toISOString()];
};

/**
 * Current outdoor conditions from Home Assistant's weather entity (one with an hourly forecast when there is one, else
 * the first listed), plus sunrise/sunset from sun.sun. Null when HA has no weather entity.
 */
const readWeatherFromHaOperation = async ({config, states, isListed}: IHaSnapshot): Promise<Nullable<IWeatherFromHa>> => {
  const candidates = states.filter(s => s.entity_id.startsWith('weather.') && isListed(s.entity_id) && s.state !== 'unavailable');
  // supported_features is a bit mask
  const supports = (s: HassEntity, feature: number): boolean => Math.floor((readNumber(s.attributes.supported_features) ?? 0) / feature) % 2 === 1;
  const weather = candidates.find(s => supports(s, forecastHourly)) ?? candidates.at(0);
  if (!weather) {
    return null;
  }
  const {attributes: a} = weather;
  const [hourly, daily] = await Promise.all([
    supports(weather, forecastHourly) ? getForecast(weather.entity_id, 'hourly') : [],
    supports(weather, forecastDaily) ? getForecast(weather.entity_id, 'daily') : []
  ]);
  const now = Date.now();
  const upcoming = hourly.filter(f => Date.parse(f.datetime) > now);
  const next24h = upcoming.filter(f => Date.parse(f.datetime) <= now + msPerDay);
  const today = daily.at(0);
  const [sunrise, sunset] = getSunTimes(states.find(s => s.entity_id === 'sun.sun'));

  return {
    temperatureScale: config.unit_system.temperature === '°C' ? 'C' : 'F',
    phrase: conditionPhrases[weather.state] ?? null,
    temperature: toCelsius(a.temperature, a.temperature_unit),
    low: toCelsius(today?.templow, a.temperature_unit),
    high: toCelsius(today?.temperature, a.temperature_unit),
    humidity: readNumber(a.humidity),
    windSpeed: toKmh(a.wind_speed, a.wind_speed_unit),
    windGust: toKmh(a.wind_gust_speed, a.wind_speed_unit),
    windDirection: toCompass(a.wind_bearing),
    uvIndex: readNumber(a.uv_index),
    sunrise: sunrise,
    sunset: sunset,
    forecast: upcoming.slice(0, forecastHours).flatMap(f => {
      const value = toCelsius(f.temperature, a.temperature_unit);
      return value === null ? [] : [{epoch: Date.parse(f.datetime), value: value}];
    }),
    precipNext24h: next24h.length
      ? next24h.reduce((sum, f) => sum + (toMm(f.precipitation, a.precipitation_unit) ?? 0), 0)
      : toMm(today?.precipitation, a.precipitation_unit),
    updatedAt: Date.parse(weather.last_updated)
  };
};

export default readWeatherFromHaOperation;
