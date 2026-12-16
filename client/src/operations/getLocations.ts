import type {IResponseLocations} from '../types/sharedContracts';

const getLocations = async (): Promise<IResponseLocations> => {
  const response = await fetch(`${process.env.SMARTAPP_BUILDTIME_APIHOST}/locations`);
  return await response.json() as IResponseLocations;
};

export default getLocations;
