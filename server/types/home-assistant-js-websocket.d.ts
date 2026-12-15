// the package only ships typings for its ESM build. this server is CommonJS, so it loads the package's haws.cjs build
// (the same API), and TypeScript finds no typings for that. this maps the bare import onto the ESM typings: all of its
// types, plus the values we use (add one here when you need it)
declare module 'home-assistant-js-websocket' {
  import type * as Haws from 'home-assistant-js-websocket/dist/index.js' with {'resolution-mode': 'import'};
  export type * from 'home-assistant-js-websocket/dist/index.js' with {'resolution-mode': 'import'};
  export const createConnection: typeof Haws.createConnection;
  export const createLongLivedTokenAuth: typeof Haws.createLongLivedTokenAuth;
  export const ERR_CANNOT_CONNECT: typeof Haws.ERR_CANNOT_CONNECT;
  export const ERR_INVALID_AUTH: typeof Haws.ERR_INVALID_AUTH;
}
