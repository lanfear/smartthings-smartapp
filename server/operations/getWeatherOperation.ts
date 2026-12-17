import type {IResponseWeather} from 'types/sharedContracts.js';
import {celsiusToScale, kmhToScale, mmToScale} from '../factories/weatherFactory.js';
import {haStoreLocationId, readHaSnapshot} from '../provider/haRegistry.js';
import weatherStore from '../provider/weatherStore.js';
import {clampHistoryHours} from './listMeasurementHistoryOperation.js';
import readWeatherFromHaOperation from './readWeatherFromHaOperation.js';

const msPerHour = 60 * 60 * 1000;

/**
 * Current outdoor conditions and forecast from Home Assistant's weather entity, and the outdoor temperature recorded
 * from it for the last `hours` hours (default 24, max MEASUREMENT_RETENTION_DAYS), all in the location's temperature
 * scale. locationId only labels the response. Fields the weather entity doesn't report (feels like, AQI, ...) are null.
 */
const getWeatherOperation = async (locationId: string, hours?: number): Promise<IResponseWeather> => {
  const until = Date.now();
  const since = until - (clampHistoryHours(hours) * msPerHour);
  const [weather, history, recordingSince] = await Promise.all([
    readHaSnapshot().then(readWeatherFromHaOperation),
    weatherStore.getPoints(haStoreLocationId, 'temperature', since),
    weatherStore.getRecordingSince(haStoreLocationId)
  ]);
  const scale = weather?.temperatureScale ?? 'F';

  return {
    locationId: locationId,
    temperatureUnit: scale,
    speedUnit: scale === 'F' ? 'mph' : 'km/h',
    precipUnit: scale === 'F' ? 'in' : 'mm',
    current: weather
      ? {
        phrase: weather.phrase,
        temperature: celsiusToScale(weather.temperature, scale),
        feelsLike: null,
        low: celsiusToScale(weather.low, scale),
        high: celsiusToScale(weather.high, scale),
        humidity: weather.humidity,
        windSpeed: kmhToScale(weather.windSpeed, scale),
        windGust: kmhToScale(weather.windGust, scale),
        windDirection: weather.windDirection,
        uvIndex: weather.uvIndex,
        uvDescription: null,
        airQualityIndex: null,
        sunrise: weather.sunrise,
        sunset: weather.sunset,
        updatedAt: Number.isFinite(weather.updatedAt) ? weather.updatedAt : until
      }
      : null,
    forecast: weather?.forecast.flatMap(p => {
      const value = celsiusToScale(p.value, scale);
      return value === null ? [] : [{epoch: p.epoch, value: value}];
    }) ?? [],
    precipNext24h: mmToScale(weather?.precipNext24h ?? null, scale),
    snowNext24h: null,
    since: since,
    until: until,
    history: history.flatMap(p => {
      const value = celsiusToScale(p.value, scale);
      return value === null ? [] : [{epoch: p.epoch, value: value}];
    }),
    recordingSince: recordingSince
  };
};

export default getWeatherOperation;
