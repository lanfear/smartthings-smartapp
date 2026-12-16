import type {IResponseLocations} from '../types/sharedContracts';

const getLocations = async (): Promise<IResponseLocations> => {
  const response = await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/locations`);
  return await response.json() as IResponseLocations;
};

export default getLocations;
