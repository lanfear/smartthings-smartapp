// first, so modules reading process.env as they load see server/.env (see loadEnv.ts)
import './loadEnv.js';
import cors from 'cors';
import express, {type NextFunction, type Request, type Response} from 'express';
import {StatusCodes} from 'http-status-codes';
import type {IDeviceCommand, IResponseLocations, IResponseMeasurements, IRuleComponentType} from 'types/sharedContracts.js';
import {isMeasurementType} from './constants/measurements.js';
import ReturnResultError from './exceptions/returnResultError.js';
import {localOnlyMiddleware} from './middlewares.js';
import {assertDashboardAutomationControllable, assertDashboardControllable} from './operations/assertDashboardControllableOperation.js';
import {executeDeviceCommandOnHa, executeSceneOnHa} from './operations/executeHaCommandOperation.js';
import getWeatherOperation from './operations/getWeatherOperation.js';
import listActivityOperation from './operations/listActivityOperation.js';
import {listMeasurementReadingsFromHaOperation} from './operations/listMeasurementEntitiesFromHaOperation.js';
import listMeasurementHistoryOperation from './operations/listMeasurementHistoryOperation.js';
import readLocationFromHaOperation from './operations/readLocationFromHaOperation.js';
import {startMeasurementRecording} from './operations/recordMeasurementsOperation.js';
import {cancelReEnableRuleTimers, reEnableRuleAfterDelay, restoreReEnableRuleTimers} from './operations/reEnableRuleAfterDelayOperation.js';
import setHaAutomationEnabledOperation from './operations/setHaAutomationEnabledOperation.js';
import {getHaConnection} from './provider/haClient.js';
import {startHaEventForwarding} from './provider/haEvents.js';
import {haStoreLocationId, readHaSnapshot} from './provider/haRegistry.js';
import settings from './provider/settings.js';
import sse from './provider/sse.js';

const server = express();

server.use(cors()); // TODO: this could be improved
server.use(express.json());
// server.use(express.static(path.join(import.meta.dirname, '../public')));

server.use('/', localOnlyMiddleware);
server.get('/locations', async (req, res) => {
  // Home Assistant is one location, named after its own location name
  const {config} = await readHaSnapshot();
  const locations: IResponseLocations = [{locationId: haStoreLocationId, name: config.location_name}];
  res.json(locations);
});

/* The location's rooms, devices, scenes and rule apps - from Home Assistant (see operations/readLocationFromHaOperation.ts) */
server.get('/location/:id', async (req, res) => {
  res.json(await readLocationFromHaOperation(req.params.id));
});

/* Current readings of a measurement (see IMeasurementType) from every device in the location that reports it */
server.get('/location/:id/measurements/:measurement', async (req, res) => {
  const {id, measurement} = req.params;
  if (!isMeasurementType(measurement)) {
    res.status(StatusCodes.BAD_REQUEST).send(`Unknown measurement [${measurement}]`);
    return;
  }
  const response: IResponseMeasurements = {
    locationId: id,
    measurement: measurement,
    readings: await listMeasurementReadingsFromHaOperation(measurement)
  };
  res.json(response);
});

/**
 * Recorded history of a measurement, one series per device component (see operations/recordMeasurementsOperation.ts)
 * query: hours (default 24, max MEASUREMENT_RETENTION_DAYS), deviceIds (optional comma-separated list to restrict to),
 *        bucketMinutes (optional, average points into buckets of this size - keeps long ranges small)
 */
server.get('/location/:id/measurements/:measurement/history', async (req, res) => {
  const {id, measurement} = req.params;
  if (!isMeasurementType(measurement)) {
    res.status(StatusCodes.BAD_REQUEST).send(`Unknown measurement [${measurement}]`);
    return;
  }
  res.json(await listMeasurementHistoryOperation(id, measurement, {
    hours: Number(req.query.hours),
    deviceIds: typeof req.query.deviceIds === 'string' ? req.query.deviceIds.split(',').filter(Boolean) : [],
    bucketMinutes: Number(req.query.bucketMinutes)
  }));
});

/**
 * Outdoor weather from the SmartThings location service (current conditions + hourly forecast) and the outdoor
 * temperature the server has recorded from it (see operations/recordWeatherOperation.ts)
 * query: hours of recorded history (default 24, max MEASUREMENT_RETENTION_DAYS)
 */
server.get('/location/:id/weather', async (req, res) => {
  res.json(await getWeatherOperation(req.params.id, Number(req.query.hours)));
});

/**
 * Motion sensor and switch activity recorded from the control SmartApp's subscriptions, as on/active periods per device
 * query: hours (default 24, max MEASUREMENT_RETENTION_DAYS - activity shares the measurement retention)
 */
server.get('/location/:id/activity', async (req, res) => {
  res.json(await listActivityOperation(req.params.id, Number(req.query.hours)));
});

/* Activate a scene (an HA scene entity id) */
server.post('/location/:id/scenes/:sceneId', async (req, res) => {
  await assertDashboardControllable(req.params.sceneId);
  await executeSceneOnHa(req.params.sceneId);
  res.send();
});

/* Execute a device command on the HA entity id `deviceId` */
server.post('/device/:deviceId', async (req, res) => {
  await assertDashboardControllable(req.params.deviceId);
  await executeDeviceCommandOnHa(req.params.deviceId, req.body as IDeviceCommand);
  res.send();
});

/*
 * Enable/Disable a rule app: its HA automation, turned on or off. With Home Assistant only the whole app ('all') can be
 * paused, not a single rule component. A disable may carry `reEnable` (hours, minutes in dev) to turn it back on later
 */
server.put('/location/:locationId/rule/:installedAppId/:ruleComponent/:enabled', async (req: Request<{locationId: string; installedAppId: string; ruleComponent: IRuleComponentType | 'all'; enabled: string}>, res) => {
  const {locationId, installedAppId, ruleComponent} = req.params;
  const enabled = req.params.enabled !== 'false';
  if (ruleComponent !== 'all') {
    res.statusCode = StatusCodes.BAD_REQUEST;
    res.statusMessage = 'Only the whole rule app can be enabled or disabled';
    res.send();
    return;
  }

  // checked first, so a refused request leaves any pending timed re-enable alone (the timer itself isn't checked: it
  // finishes an earlier request)
  await assertDashboardAutomationControllable(installedAppId);

  // any explicit enable/disable supersedes a pending timed re-enable - otherwise an old timer could later re-enable an
  // automation that was since disabled on purpose
  await cancelReEnableRuleTimers(locationId, installedAppId, ruleComponent);

  // saved before the automation changes, so the dashboards reloading on the resulting 'rule' event already see the resume time
  const reEnableDelay = (req.body as {reEnable?: number} | undefined)?.reEnable ?? 0;
  const hasReEnable = !enabled && reEnableDelay > 0;
  if (hasReEnable) {
    // eslint-disable-next-line no-console
    console.info('Starting re-enable timer from delay value of [', reEnableDelay, ']');
    await reEnableRuleAfterDelay(locationId, installedAppId, ruleComponent, reEnableDelay);
  }

  try {
    await setHaAutomationEnabledOperation(installedAppId, enabled);
  } catch (e) {
    if (e instanceof ReturnResultError) {
      // eslint-disable-next-line no-console
      console.info('Early return from setHaAutomationEnabledOperation with status [', e.statusCode, '] message [', e.message, ']');
      if (hasReEnable && e.statusCode === Number(StatusCodes.NOT_MODIFIED)) {
        // already off: keep the new resume time, and tell dashboards since no automation change will
        sse.send(JSON.stringify({appId: installedAppId}), 'rule');
      } else if (hasReEnable) {
        // nothing was turned off, so there's nothing to resume
        await cancelReEnableRuleTimers(locationId, installedAppId, ruleComponent);
      }
      res.statusCode = e.statusCode;
      res.statusMessage = e.message;
      res.send();
      return;
    }
    if (hasReEnable) {
      await cancelReEnableRuleTimers(locationId, installedAppId, ruleComponent);
    }
    throw e;
  }

  res.send();
});

/**
 * Handle SSE connection from the web page
 */
server.get('/events', sse.init);

// a refusal from an operation (bad command, unknown id, ...) is an answer for the caller, not a server fault: send its
// status and message instead of letting express log the stack and answer 500
server.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (!(err instanceof ReturnResultError)) {
    next(err);
    return;
  }
  // eslint-disable-next-line no-console
  console.info('Refused', req.method, req.path, 'with status [', err.statusCode, '] message [', err.message, ']');
  res.status(err.statusCode).send(err.message);
});

/* Start listening at your defined PORT */
// express 5 passes a failed listen (eg. the port is in use) to this callback too: without the check the server would
// log that it's up, keep its HA connection and serve nothing
server.listen(settings.hostPort, settings.hostName, (error?: Error) => {
  if (error) {
    // eslint-disable-next-line no-console
    console.error(`Server could not listen at http://${settings.hostName}:${settings.hostPort}:`, error.message);
    process.exit(1);
  }
  // eslint-disable-next-line no-console
  console.log(`Server is up and running at http://${settings.hostName}:${settings.hostPort}`);
  startMeasurementRecording();
  startHaEventForwarding();
  getHaConnection().then(c => {
    // eslint-disable-next-line no-console
    console.log(`Connected to Home Assistant ${c.haVersion} at ${settings.haUrl}`);
  }).catch((e: unknown) => {
    // eslint-disable-next-line no-console
    console.error('Home Assistant connection failed', e);
  });
  restoreReEnableRuleTimers().catch((e: unknown) => {
    // eslint-disable-next-line no-console
    console.error('Restoring pending timed re-enables failed', e);
  });
});

export default server;
