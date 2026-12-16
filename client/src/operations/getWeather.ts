import type {IResponseWeather} from '../types/sharedContracts';

const getWeather = async (locationId: string, hours: number): Promise<IResponseWeather> => {
  const response = await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/location/${locationId}/weather?hours=${hours}`);
  return await response.json() as IResponseWeather;
};

export default getWeather;
