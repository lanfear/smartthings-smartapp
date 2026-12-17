import {haStoreLocationId, type IHaSnapshot} from '../provider/haRegistry.js';
import weatherStore, {type IWeatherField} from '../provider/weatherStore.js';
import readWeatherFromHaOperation from './readWeatherFromHaOperation.js';

/**
 * Store the current outdoor readings from Home Assistant's weather entity, under the HA store key. Called on every
 * measurement poll (see recordMeasurementsOperation.ts); readings are stamped with the entity's last update, so polls
 * between updates don't add duplicate points.
 */
const recordWeatherOperation = async (snapshot: IHaSnapshot): Promise<void> => {
  const weather = await readWeatherFromHaOperation(snapshot);
  if (!weather || !Number.isFinite(weather.updatedAt)) {
    return;
  }
  const values: Partial<Record<IWeatherField, number | null>> = {
    temperature: weather.temperature,
    humidity: weather.humidity,
    windSpeed: weather.windSpeed,
    uvIndex: weather.uvIndex
  };
  await weatherStore.addReadings(haStoreLocationId, weather.updatedAt, Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)));
};

export default recordWeatherOperation;
