interface ISettings {
  localIps: string[];
  environment: 'dev' | 'prod' | 'test';
  hostName: string;
  hostPort: number;
  redisServer: string;
  apiToken: string;
  haUrl: string;
  haToken: string;
  measurementPollMinutes: number;
  measurementRetentionDays: number;
}

if (!process.env.API_TOKEN || !process.env.REDIS_SERVER || !process.env.HA_URL || !process.env.HA_TOKEN) {
  throw new Error('One or more required environment variables are not set.');
}

const settings: ISettings = {
  localIps: process.env.LOCALIPS?.split(/,\s*/) ?? [],
  environment: (process.env.ENV_TYPE ?? 'dev') as ISettings['environment'],
  hostName: process.env.STHOST ?? 'localhost',
  hostPort: parseInt(process.env.STPORT ?? '3001', 10) || 3001, // eslint-disable-line @typescript-eslint/no-magic-numbers
  redisServer: process.env.REDIS_SERVER,
  apiToken: process.env.API_TOKEN,
  // Home Assistant base url (eg. http://homeassistant.local:8123), without a trailing slash, and a long-lived access token
  haUrl: process.env.HA_URL.replace(/\/+$/, ''),
  haToken: process.env.HA_TOKEN,
  // how often the server records measurement readings (temperature/humidity/battery) into redis for the history graphs (0 disables recording)
  measurementPollMinutes: Math.max(0, parseFloat(process.env.MEASUREMENT_POLL_MINUTES ?? '5') || 0),
  // how many days of recorded readings to keep
  measurementRetentionDays: Math.max(1, parseFloat(process.env.MEASUREMENT_RETENTION_DAYS ?? '30') || 30) // eslint-disable-line @typescript-eslint/no-magic-numbers
};

export default settings;