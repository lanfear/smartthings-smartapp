import type {IResponseLocation} from '../types/sharedContracts';

const getLocation = async (locationId: string): Promise<IResponseLocation> => {
  const response = await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/location/${locationId}`);
  return await response.json() as IResponseLocation;
};

export default getLocation;
