import type {Nullable} from '../types/sharedContracts';

// enables or disables a whole rule app ('all'): with Home Assistant a single rule component can't be paused
const executeRuleControl = async (locationId: string, installedAppId: string, ruleEnabled: boolean, reEnableAfter: Nullable<number> = null): Promise<Response> => {
  const response = await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/location/${locationId}/rule/${installedAppId}/all/${ruleEnabled.toString()}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json'
    },
    // eslint-disable-next-line no-undefined
    body: reEnableAfter ? JSON.stringify({reEnable: reEnableAfter}) : undefined
  });

  return response;
};

export default executeRuleControl;
