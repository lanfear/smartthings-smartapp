# Home Dashboard (Home Assistant)

# DESCRIPTION

A React web dashboard for a home run by [Home Assistant](https://www.home-assistant.io/), with a small Node/Express server between them. It shows rooms (HA areas) with their lights, switches, locks, motion sensors and scenes; temperature, humidity and battery history; outdoor weather; per-device activity; and the room lighting automations made from our blueprint, which it can pause, optionally for a set time.

This started as a Samsung SmartThings SmartApp example built on the SmartThings Rules API (see `main`). This branch replaces SmartThings with Home Assistant throughout.

# DEVELOPMENT ENVIRONMENT SETUP

## Prerequisites
1. Latest version of [NodeJS](https://nodejs.org) (24+)
2. A Home Assistant instance the server can reach, and a user on it to create a token
3. A Redis server, for recorded measurement history and pending timed re-enables

## One-Time Setup Instructions

1) Clone this app to a local directory

2) *(optional)* [Download NGrok](https://ngrok.com/download) and set up a **FREE** account, then configure it according to the basic setup instructions on the download page.
   - Only needed when a cloud service has to reach the local server (eg. webhooks or OAuth callbacks) and your development machine has no public address
   - `npm run tunnel` runs it as a separate sidecar (`ngrok http` on the server's port); `npm run start` doesn't start it

3) Create a file named `server/.env.local` containing the following text

```
ENV_TYPE=dev|prod
APISERVER_HOST=localhost # (empty for *)
APISERVER_PORT=SETLOCALPORTNUMBER
LOCALIPS=192.168.1.1/24,127.0.0.1,::ffff:127.0.0.1,::1 # (your local nets)
REDIS_SERVER=redis://REDISHOST:6379
HA_URL=http://HAHOST:8123 # Home Assistant base url
HA_TOKEN=SEEHATOKEN # Home Assistant long-lived access token
MEASUREMENT_POLL_MINUTES=5 # optional, how often temperature/humidity readings are recorded for history graphs (0 disables)
MEASUREMENT_RETENTION_DAYS=30 # optional, how many days of recorded readings to keep in redis
```

> Replace in `SETLOCALPORTNUMBER` with a local port of your choosing (suggest anything 5000-64000).

> Replace the `LOCALIPS` value with a comma-separated list of IPV4, IPV6 and CIDR-Range addresses (i.e. `192.168.1.0/28,127.0.0.1,::ffff:127.0.0.1,::1`). Only these may use the server's API.

> Replace `SEEHATOKEN` with a long-lived access token: in Home Assistant open your profile, then the **Security** tab, and create one under **Long-lived access tokens**. The server uses it to read Home Assistant's devices and states and to run commands.

4) Create a file named `client/.env`

```
CLIENTSERVER_PORT=CLIENTPORT # port the dashboard is served on in development
CLIENT_BUILDTIME_APISERVER_URL=http://localhost:SETLOCALPORTNUMBER # the server's address, as the browser reaches it
CLIENT_RUNTIME_BASEURL= # optional, path prefix when the dashboard is served below the site root (eg. /dashboard)
```

5) Continue to the 'Everyday development instructions' below

## What the dashboard shows from Home Assistant

- **Rooms** are HA areas, except one named `Invisible`. A device or scene shows in its entity's area, else its device's area.
- **Energy** charts power use: every plug that meters power on one chart; the Powerwall's solar, home, grid and battery flows on another (grid + import / − export, battery + discharge / − charge); the Powerwall's charge over its backup reserve; and each solar panel.
- **Floors** are HA floors, ordered by their level: the Home tiles, Activity and room cards group by them, and Climate adds a temperature chart per floor after the combined rooms chart.
- **Devices** are `light`, `switch` and `fan` entities (switches), `lock` entities and motion/occupancy/presence binary sensors. Entities that are disabled, hidden, or config/diagnostic entities don't show: marking an entity hidden in HA takes it off the dashboard.
- **Rule apps** are the automations made from our room lighting blueprint, [`homeassistant/blueprints/automation/daylight_nightlight_room.yaml`](homeassistant/blueprints/automation/daylight_nightlight_room.yaml) (its description explains each rule). Pausing one turns the automation off. HA runs its own copy of the blueprint: after changing it here, update that copy and reload automations.
- **Labels** in HA (Settings > Labels) tune what shows, matched by name in any case. With neither, everything above shows as usual. On an area or a device they cover everything in it; hidden wins over read-only.
  - `DashboardHidden`: left off the dashboard everywhere (rooms, Home, Climate, Activity), and its measurements aren't recorded
  - `DashboardReadOnly`: shown with its live state and a 🛡️, but it can't be switched, run or paused from the dashboard; room-wide Off and Dim skip it
  - `Holiday`: shown as usual, with a 🎄 in place of its icon so it stands out (in the corner on lock and motion tiles, whose icon is their state)
- A light an active room rule is controlling, and that rule, both show 🔗.

## Everyday development instructions

Run all of these from the single top-level `package.json` (there are no per-folder `package.json` files; client scripts are prefixed `client-` and server scripts `server-`)
   1) `npm install` (installs dependencies for both client and server)
   2) `npm run start` will start entire dev environment in a single console session (using concurrently); it first kills anything still listening on the server/client ports (`npm run kill`), so a host left running by a previous session won't block startup
      1) alternatively, you can run individual parts of the `npm run start` command above to control each part individually (`npm run server-start`, `npm run client-start`)
      2) `npm run start` also re-runs lint on every source change (the `all|lint` process) — it only reports problems, it never blocks the build or host; `npm run lint` runs it once by hand, and `npm run lint:fix` applies eslint's auto-fixes

## Runtime Development

Server and client changes are picked up automatically: the watchers rebuild and restart the server host / rebuild the client on file changes.

To force a restart (eg. after a crash), type into the `npm run start` console and press enter:
- `rs` — restart the server host (the default target)
- `<name>:rs` or `<index>:rs` — restart another process, eg. `server|build:rs` or `2:rs` (names and indexes are `0 server|build`, `1 server|host`, `2 client|build`, `3 client|host`, `4 all|lint`)

The optional tunnel runs in its own console (`npm run tunnel`), so restarting `npm run start` leaves it, and its public URL, alone.

# CAVEATS/CONSIDERATIONS/BUGS
1) **The node express website is only protected by local ip detection**  This is not considered adequate protection by web security experts.
2) Very 'perscriptive' ESLint RuleSet
   - I feel that the 'default' ESLint ruleset, while a good start, does not demand enough coding standards and consistent practices, so I leveraged a specific ruleset with which I am familiar that is a lot more explicit.  Relax or tune this as you wish if you do not like the standards that are defined.

# RELEASE/PRODUCTION
1) run `npm run build` (builds into `server/build` and `client/build` directories)
2) check-in or otherwise copy that output to build server hosting directory
3) be sure to configure the `server/.env` (or `server/.env.local`) file on the server checkout directory
4) `npm install --omit=dev` on server to install neccessary runtime libs (client libraries are dev dependencies since they are bundled at build time)
5) `npm run server-host` to run the server environment (or put the code in the script in a .service file; `npm run server-prod` still works as an alias for existing setups)

## Updating a server checkout

`npm run deploy` (`tools/deploy.mts`) updates a git checkout on the server to `origin/main` (discarding local changes), does a clean `npm ci` (dev deps included, since it builds in place), runs `npm run build`, restarts the service and follows its log. It only uses node built-ins and finds the repo from its own location; add these to `server/.env.local` (or `server/.env`) on the server:

```
DEPLOY_SERVICE=YOURSERVICENAME # name passed to `service <name> restart`
DEPLOY_LOG=/path/to/server.log # file to follow after restart
```

Then run `sudo npm run deploy` from the checkout (or as whichever user can restart the service). The restart and log-follow steps use `service` and `tail`, so this part expects a Linux host.

# CREDITS

From the SmartThings version this grew out of:


1) [Rule Helper Sample Project](/jodyalbritton/rule-helper) - this is the basis of this repository with some early commits cherry-picked from this repository.  Full credit to him for some of the fundamental bits here!
2) [SmartThings Community (Forums)](https://community.smartthings.com/) - to all those who take time to talk and support the community here
3) [SmartThings Community (GitHub)](/SmartThingsCommunity) - example projects from Samsung public for the community!  Many thanks and bits taken from the examples here
4) [SmartThings Community TypeScript Example](SmartThingsCommunity/smartapp-example-open-close-nodets) - many TS hints scrounged from here
5) [SmartThings Community All Settings Example](https://github.com/SmartThingsCommunity/smartapp-example-every-setting-nodejs) - useful example of settings options
6) [Rules API reference](https://smartthings.developer.samsung.com/docs/api-ref/st-api.html#operation/createRule) - rules API reference (and other docs)

# CONTRIBUTIONS AND UPDATES

I am essentially contributing this branch, as-is, to the community to extend, develop, use as a start, whatever.  But...

I really don't intend to develop this branch much further or clean/refine it.  I will attempt to back-port major bugs or vulnerabilities, but really this is just branched off at this point-in-time to be used as example code.

I _MAY_ consider fork contributions if contacted or PR(s) if I end up having them configured.  My hesitation is only with regards to my time, of which I don't have much to spare.  I am not trying to discourage community participation.

I really intend to continue to build out the `main` branch of this repository according to my needs and that will also remain public for example(s) although it may become much more complicated.

# MY TODO LIST

- Why doesnt add imports map the proper file (or even always show node-modules available for client?) 
  - https://medium.com/geekculture/avoid-relative-path-hell-in-typescript-backend-41417b0086b7 seems good idea in its own PR
- Autoformatter settings figured out? may need to upgrade eslint and the rules?? (wip: 7c3506f upgrade typescript, separate PR)
- lint on checkin?
- advanced logging and log routings (categories, enable/disable in .env, verbose logging to specific file, some/all captured by syslog?)
- different icons for different light types (fan, fanlight, light, ??)
- show % of dim instead of on/off
- .env for client being baked into production build
