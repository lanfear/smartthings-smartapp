# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A React web dashboard for a home run by Home Assistant (HA): rooms with their lights, switches, locks, motion sensors and scenes; measurement history; weather; activity; and the room lighting automations made from our blueprint, which it can pause. It began as a SmartThings SmartApp + Rules API example (still on `main`, which the live server runs); this branch replaces SmartThings with HA and no longer depends on any SmartThings package. Source lives in two folders, `server/` (Node/Express, the HA adapter) and `client/` (React/TypeScript SPA), plus a types-only `shared/` folder for the request/response contracts both use (see Shared contracts below), but there is a single npm project: one root `package.json`, lockfile, `node_modules`, and `eslint.config.mts`. Each folder keeps its own `tsconfig.json` (client is DOM/JSX/ESM, server is Node/CommonJS; both extend the root `tsconfig.json` and restrict `types` to `node` so they don't pick up each other's `@types/*`). Server runtime deps are `dependencies`; client libraries are `devDependencies` since esbuild bundles them.

Local development needs a reachable HA instance (`HA_URL` + a long-lived `HA_TOKEN`) and a Redis instance (recorded measurement history, pending timed re-enables). Dev usually talks to the live HA, so dashboard commands switch real devices. See `README.md` for setup and `server/.env.local` for the environment variables.

## Commands

All scripts run from the repo root. Combined scripts fan out via `concurrently`; per-side scripts are prefixed `client-` / `server-`.

- `npm install` — install all dependencies (client + server)
- `npm run start` — run the full dev environment in one flat `concurrently` (server build/host watchers, client build/host watchers, lint watcher). It handles input: typing `rs` restarts the server host (default target), `<name>:rs` or `<index>:rs` restarts another process (e.g. `client|build:rs`). Each leaf `npm-watch` watches its own triggers (e.g. both client watchers watch `client/.env`), so there's no nesting. A `prestart` hook first runs `npm run kill` (`server-kill` + `client-kill`) to clear any host left running on either port
- `npm run build` — build both server (`server-build`: `tsc -p server`) and client (`client-build`: `node tools/bundle.ts`, esbuild-based)
- `npm run lint` — in parallel: three typechecks (`client-lint:tsc`, `server-lint:tsc`, and `tools-lint:tsc` for root files like `tools/` and `shared/` against the root `tsconfig.json`) plus one repo-wide eslint run (`lint:eslint`, `eslint .` with the single root config; build output and `node_modules` are ignored by the config); `npm run lint:fix` runs that eslint with `--fix`. The typechecks are `--incremental` (build info in `node_modules/.cache/tsc/`) and eslint uses `--cache`, so repeat runs are fast. `start` includes an `all|lint` process (`lint:watch`) that re-runs `lint` on source changes — report-only, its failures never stop the other processes. `build` doesn't lint
  - eslint's cache is keyed on each file's own content, so a type change (eg. in `shared/`) doesn't re-lint the files that use it: after one, run with a cold cache (`rm -rf node_modules/.cache/eslint`) before calling lint clean
- `npm run tunnel` — optional sidecar, run on its own: `ngrok http` on the server's port, for when a cloud service needs to reach the local server (webhooks, OAuth callbacks). Nothing needs it today, and `start` doesn't run it
- `npm run deploy` (`tools/deploy.mts`) — update a server checkout to `origin/main`, `npm ci`, build, restart the service, follow its log (reads `DEPLOY_SERVICE` / `DEPLOY_LOG` from `server/.env.local` or `server/.env`; see README)
- `npm run kill-node-win` / `kill-node-linux` — force-kill stray node processes if a previous run didn't shut down cleanly; `client-kill` / `server-kill` kill just the process on that side's port, and `kill` runs both

Per-side (replace `client` with `server` as applicable). Naming pattern is `<side>-<task>[:<variant>]`, and concurrently process names use `side|task`:
- `npm run client-start` — that side's build + host watchers only
- `npm run client-build` / `client-build:watch` — build once / rebuild on file change (uses `npm-watch`; watch config keys in `package.json` match the script names)
- `npm run client-host` / `client-host:watch` — serve it once / restart on change (client: static `ws` server for `client/build`; server: `node server/build/server.js`)
- `npm run client-lint:tsc` — that side's typecheck
- `server`: `server-prod` is an alias for `server-host`, kept because production `.service` files may call it

There is no test runner — neither side has a test suite.

Paths that used to be cwd-relative are now resolved relative to the file: `server/server.ts` loads `server/.env.local` (else `server/.env`) via `__dirname`, and `tools/bundle.ts` loads `client/.env` and writes to `client/build` via its own location.

## Architecture

### One server between the dashboard and Home Assistant

`server/server.ts` is a single Express app serving the client's REST API, all of it guarded by `middlewares.ts#localOnlyMiddleware` (an IP allowlist — the only access control in front of the API; see README caveats). Every route builds the shared contract shapes from HA, so the client doesn't know HA is behind it.

- `provider/haClient.ts` is the HA connection: one shared websocket from `home-assistant-js-websocket` (`callHaWs`, which reconnects by itself) plus a REST helper (`callHaRest`). The package only types its ESM build, so `server/types/home-assistant-js-websocket.d.ts` maps the CommonJS import onto those typings, and each runtime value we use must be listed there. `provider/haRegistry.ts#readHaSnapshot` reads the registries and states together and holds the visibility rules and entity helpers (`switchDomains`, `isMotionSensor`, ...); `provider/haHistory.ts#readHaHistory` reads HA's recorder history.
- **Location.** `/locations` is the one HA location (id `homeassistant`, named after HA's location name). Routes take a location id but ignore it beyond echoing it. `GET /location/:id` (`operations/readLocationFromHaOperation.ts`): rooms are HA areas (except `Invisible`), devices and scenes are entities keyed by entity id, and an entity shows only if it's in a shown area and isn't disabled, hidden or a config/diagnostic entity (hiding it in HA takes it off the dashboard). A scene's room is its HA area. The response also carries HA's floors (`floors`, with each room's `floorId`); the client groups by them through `factories/floorFactory.ts` (Home tiles, Activity, room cards, and a per-floor rooms chart on Climate after the combined one), never by the room name, whose "1F - " prefix is trimmed for display only. The thermostat counts as `thermostatFloorId` (1st floor), hard-coded.
- **Labels** (`haRegistry.ts#readHaSnapshot`): HA labels named `DashboardHidden` / `DashboardReadOnly` (matched by name, case-insensitively) on an entity, its device or its area. Hidden folds into `isListed` (and a hidden area leaves `shownAreas`), so every reader leaves the entity out; read-only (`isReadOnly`) sets `readOnly: true` on the `IDevice` / `IScene` / `IApp`, and the client fades the tile, adds `readOnlyIcon` and turns off dragging. A `Holiday` label (`isHoliday`) sets `holiday: true` and adds `holidayIcon`; `withLabelFlags` sets both flags, and the client's `components/CornerIcons.tsx` draws a tile's corner icons. The device, scene and rule routes call `operations/assertDashboardControllableOperation.ts` first: 403 for read-only or hidden, 404 for an entity HA doesn't know. Timed re-enables aren't checked.
- **Rule apps** are the automations made from our blueprint, recognised by its `source_url`, with an `IRuleSummary` built from their inputs over the blueprint's defaults (`operations/readRuleAppsFromHaOperation.ts`); `installedAppId` is the automation's config id. A rule "component" (`daylight | nightlight | transition | idle`, `IRuleComponentType`) is only displayed: `PUT /location/:locationId/rule/:installedAppId/:ruleComponent/:enabled` turns the whole automation on or off (`operations/setHaAutomationEnabledOperation.ts`; a component other than `all` gets 400), with an optional `reEnable` delay (hours, minutes in dev). Timed re-enables are saved in `provider/reEnableStore.ts` (the `ha-reenable` hash, apart from the live SmartThings server's `st-reenable` in the shared Redis) and restored on startup (`operations/reEnableRuleAfterDelayOperation.ts`); a timer only fires if its stored entry is unchanged.
- **Commands** (`operations/executeHaCommandOperation.ts`): the client sends SmartThings-style `IDeviceCommand`s (`switch on/off`, `switchLevel setLevel` (dimmable lights only: switches carry a `dimmable` flag), `lock lock/unlock`), which the server maps onto HA services; scenes run `scene.turn_on`. An operation that refuses a request throws `ReturnResultError`, which an error handler in `server.ts` answers with its status and message.
- **Live updates** (`provider/haEvents.ts`): the server subscribes to HA's `state_changed` events and sends SSE (`/events`, `provider/sse.ts`) when an entity's state (not just an attribute) changes: `switch` (light/switch/fan), `lock` and `motion` as `{deviceId, value}`, with the same type and value mapping as the location read (`haRegistry.ts#deviceTypeOf`/`deviceValueOf`), and `rule` for any automation turning on or off, on which the client reloads the location. Commands and enable/disable send no events of their own. On the client the device store (`store/DeviceContextStore.tsx`, mounted once in `App`) applies device events to the current SWR cache entry.
- **Measurements** (`operations/listMeasurementEntitiesFromHaOperation.ts`): sensors by device_class plus `climate.*` setpoints, with `deviceId` = the HA device and `componentId` = the entity id, so a thermostat's temperature and setpoints share a device. The poll (`operations/recordMeasurementsOperation.ts`, every `MEASUREMENT_POLL_MINUTES`) records them into Redis (`provider/measurementStore.ts`, kept `MEASUREMENT_RETENTION_DAYS`), seeded once from HA's recorder history. Everything recorded from HA is stored under the `homeassistant` key (`haStoreLocationId`), so it never mixes with what the live SmartThings server records into the shared Redis.
- **Weather.** `GET /location/:id/weather` (`operations/getWeatherOperation.ts`) serves HA's weather entity (`operations/readWeatherFromHaOperation.ts`: one with an hourly forecast if there is one; sunrise/sunset from `sun.sun`; fields it doesn't report, like feels-like and AQI, are null). The measurement poll also records it (`operations/recordWeatherOperation.ts` → `provider/weatherStore.ts`, stored in °C/km/h and converted to the location's scale on read).
- **Activity.** `GET /location/:id/activity` (`operations/listActivityOperation.ts`) builds per-device on/active periods for the dashboard's switches and motion sensors straight from HA's recorder history, so it only reaches back as far as HA keeps (10 days by default); the response's `recordingSince` marks where data starts.

### Shared contracts

`shared/sharedContracts.d.ts` is the single source for the request/response shapes both sides use (`IRuleSummary`, `IResponseLocation`, `ISseEvent`, the measurement/history types, `Nullable`, etc.) — **edit contracts there**. `server/types/sharedContracts.d.ts` and `client/src/types/sharedContracts.d.ts` are one-line `export type *` re-exports of it, so existing imports on each side (`types/sharedContracts` on the server, `../types/sharedContracts` on the client) keep working. Keep it types-only: it's never loaded at runtime (every import is `import type`, erased by tsc/esbuild), and because it's a `.d.ts` it doesn't change the server's `tsc` output layout (still `server/build/server.js`). Don't import server-only packages into it. Its shapes are our own, holding only the fields the dashboard reads; the server builds them from HA explicitly. Some keep SmartThings-era names (`installedAppId`, `IDeviceCommand`'s capability/command shape) so the client didn't have to change.

### Client

CRA-style React 17 + TypeScript SPA built with a custom esbuild pipeline (`tools/bundle.ts`, invoked by `npm run client-build`/`client-build:watch`) rather than `react-scripts`. Key structure under `client/src/`:
- `components/` — route/page-level and reusable UI (Dashboard*, Room, Device, Rule, NavMenu, etc.), styled with `styled-components`
- `providers/` — React context providers for global style/theme and styled-components setup
- `store/` — device/location context stores (zustand-based state shared across components)
- `operations/` — thin fetch wrappers calling the server REST API (mirrors server route shapes)
- `factories/` — drag-and-drop (`react-dnd`) setup, style factories
- SSE (`providers/EventSourceProvider.tsx`, one shared `EventSource`) receives device/rule state pushed from the server's `/events` endpoint; `swr` is used for the request/response API calls

### Environment & config

Both `client/` and `server/` load `.env` (server prefers `.env.local` over `.env` if present, see `server.ts`). Server settings are centralized and validated at startup in `server/provider/settings.ts` (throws immediately if `REDIS_SERVER`, `HA_URL` or `HA_TOKEN` is missing). Do not add new required server env vars without updating both `settings.ts` and the `README.md` env var table.

## Linting conventions

Both sides share one root ESLint flat config (`eslint.config.mts`) built on `eslint-config-techsmith`, with 2-space indentation, strict import ordering/alphabetization (`import/order`), and `@typescript-eslint/consistent-type-imports` enforced (`import type {...}` required for type-only imports). Run `npm run lint` before considering a change complete — it's stricter than the TypeScript compiler alone.

Write nullable types as `Nullable<T>`, never `T | null` — including in props, state (`useState<Nullable<T>>`) and return types. It's a shared contract, defined once in `shared/sharedContracts.d.ts` — import it like the other contract types: from `types/sharedContracts` on the server and `../types/sharedContracts` on the client.
