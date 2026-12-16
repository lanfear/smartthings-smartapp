import type {IDeviceCommand} from '../types/sharedContracts';

export const executeDeviceCommand = async (deviceId: string, capability: string, command: string, component?: string, commandArgs?: (Record<string, unknown> | string | number)[]): Promise<Response> => {
  const commandBody: IDeviceCommand = {
    capability: capability,
    component: component ?? 'main',
    command: command,
    arguments: commandArgs
  };

  const response = await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/device/${deviceId}`, {
    method: 'POST',
    body: JSON.stringify(commandBody),
    headers: {
      'Content-Type': 'application/json'
    }
  });

  return response;
};

export default executeDeviceCommand;
