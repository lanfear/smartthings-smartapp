import fs from 'fs';
import path from 'path';
// eslint-disable-next-line import/order
import * as dotenv from 'dotenv';
// .env files live in server/, one level up from the compiled server/build/server.js
const serverDir = path.resolve(__dirname, '..');
const envLocalPath = path.join(serverDir, '.env.local');
dotenv.config({path: fs.existsSync(envLocalPath) ? envLocalPath : path.join(serverDir, '.env'), quiet: true});
import type {Command, RuleRequest} from '@smartthings/core-sdk';
import cors from 'cors';
import express, {type Request} from 'express';
import {StatusCodes} from 'http-status-codes';
import type {IResponseLocations, IResponseMeasurements, IRuleComponentType} from 'types/sharedContracts';
import {isMeasurementType} from './constants/measurements';
import ReturnResultError from './exceptions/returnResultError';
import {localOnlyMiddleware} from './middlewares';
import deleteRuleOperation from './operations/deleteRuleOperation';
import {executeDeviceCommandOnHa, executeSceneOnHa} from './operations/executeHaCommandOperation';
import getWeatherOperation from './operations/getWeatherOperation';
import listActivityOperation from './operations/listActivityOperation';
import {listMeasurementReadingsFromHaOperation} from './operations/listMeasurementEntitiesFromHaOperation';
import listMeasurementHistoryOperation from './operations/listMeasurementHistoryOperation';
import readLocationFromHaOperation from './operations/readLocationFromHaOperation';
import {startMeasurementRecording} from './operations/recordMeasurementsOperation';
import {cancelReEnableRuleTimers, reEnableRuleAfterDelay, restoreReEnableRuleTimers} from './operations/reEnableRuleAfterDelayOperation';
import setHaAutomationEnabledOperation from './operations/setHaAutomationEnabledOperation';
import {getHaConnection} from './provider/haClient';
import sceneRoomStore from './provider/sceneRoomStore';
import settings from './provider/settings';
import {listInstalledApps} from './provider/smartAppContextStore';
import smartAppControl from './provider/smartAppControl';
import smartAppRule from './provider/smartAppRule';
import getSmartThingsClient from './provider/smartThingsClient';
import sse from './provider/sse';

const server = express();

server.use(cors()); // TODO: this could be improved
server.use(express.json());
// server.use(express.static(path.join(__dirname, '../public')));

/* Handle lifecycle event calls from SmartThings */
server.post('/smartapp/control', (req, res) => {
  void smartAppControl.handleHttpCallback(req, res);
});

server.post('/smartapp/rule', (req, res) => {
  void smartAppRule.handleHttpCallback(req, res);
});

server.use('/', localOnlyMiddleware);
/**
 * list installed apps registered in the db
 */
server.get('/app', async (_, res) => {
  const installedAppIds = await listInstalledApps();
  res.send(installedAppIds);
});

server.get('/locations', async (req, res) => {
  const locations: IResponseLocations = (await getSmartThingsClient().locations.list()).map(l => ({locationId: l.locationId, name: l.name}));
  res.json(locations);
});

/* The location's rooms, devices, scenes and rule apps - from Home Assistant (see operations/readLocationFromHaOperation.ts) */
server.get('/location/:id', async (req, res) => {
  res.json(await readLocationFromHaOperation(req.params.id));
});

/* Current readings of a measurement (temperature | humidity | battery) from every device in the location that reports it */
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
  await executeSceneOnHa(req.params.sceneId);
  res.send();
});

/* Associate a scene with (zero or more of) our own rooms - SmartThings has no concept of this itself */
server.put('/location/:locationId/scenes/:sceneId/rooms', async (req: Request<{locationId: string; sceneId: string}>, res) => {
  await sceneRoomStore.setRoomsForScene(req.params.locationId, req.params.sceneId, (req.body as {roomIds: string[]}).roomIds);
  res.send();
});

/* Execute a device command: a SmartThings-shaped command, run on the HA entity id `deviceId` */
server.post('/device/:deviceId', async (req, res) => {
  await executeDeviceCommandOnHa(req.params.deviceId, req.body as Command);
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

server.post('/location/:id/rule', async (req, res) => {
  // someday we can do better than this, TS 4.17+ should support generic for Request type
  const result = await getSmartThingsClient().rules.create(req.body as RuleRequest);
  res.send(result);
});

server.delete('/location/:id/rule/:ruleId', async (req, res) => {
  await deleteRuleOperation(req.params.id, req.params.ruleId);
  res.statusCode = StatusCodes.NO_CONTENT;
  res.send();
});

/**
 * Handle SSE connection from the web page
 */
server.get('/events', sse.init);

/* Start listening at your defined PORT */
server.listen(settings.hostPort, settings.hostName, () => {
  // eslint-disable-next-line no-console
  console.log(`Server is up and running at http://${settings.hostName}:${settings.hostPort}`);
  startMeasurementRecording();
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
