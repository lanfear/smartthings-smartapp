import fs from 'fs';
import path from 'path';
import * as dotenv from 'dotenv';

// loads server/.env.local (else server/.env) into process.env. imported first by server.ts: ES modules run every import
// before the importing file's own code, so loading the env in server.ts itself would come after modules that read
// process.env as they load (eg. provider/settings.ts). .env files live in server/, one level up from server/build/
const serverDir = path.resolve(import.meta.dirname, '..');
const envLocalPath = path.join(serverDir, '.env.local');
dotenv.config({path: fs.existsSync(envLocalPath) ? envLocalPath : path.join(serverDir, '.env'), quiet: true});
