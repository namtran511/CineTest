import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { seedAccounts } from '../lib/server/seed-accounts.js';

const env = process.env;
const keys = ['INITIAL_ADMIN_EMAIL', 'INITIAL_ADMIN_PASSWORD'];
const initialize = keys.some(k => env[k]);
if (initialize && keys.some(k => !env[k])) throw Error('Set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD in deployment secrets.');
const secrets = Object.fromEntries(keys.map(k => [k, env[k]]));
if (initialize) seedAccounts({ ...secrets, APP_ENV: 'production' });
for (const key of keys) delete env[key];
const src = 'cloudflare.production.json';
const built = 'dist/server/wrangler.json';
const configs = [src, built].map(path => JSON.parse(readFileSync(path, 'utf8')));
for (const c of configs) {
  if (c.name !== 'cinetest' || !c.workers_dev || c.routes?.length || c.route || c.vars?.APP_ENV !== 'production' ||
      c.d1_databases?.length !== 1 || c.d1_databases[0].binding !== 'DB' || c.d1_databases[0].database_name !== 'cinetest-db')
    throw Error('Expected a CineTest workers.dev production build with cinetest-db.');
}
const wrangler = (args, capture=false) => execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args],
  { encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
const database = () => JSON.parse(wrangler(['d1','list','--json'], true)).find(db => db.name === 'cinetest-db');
let db = database();
if (!db && !initialize) throw Error("Missing cinetest-db. Initial provisioning requires admin credentials.");
if (!db) {
  wrangler(['d1','create','cinetest-db','--location','apac','--no-update-config']);
  db = database();
}
if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(db?.uuid)) throw Error('Cannot resolve cinetest-db.');
const dir = mkdtempSync(join(tmpdir(), 'cinetest-'));
const credentials = join(dir, 'admin.json');
const migrationConfig = '.cinetest-migrate-' + crypto.randomUUID() + '.json';
const original = readFileSync(built);
try {
  for (const c of configs) c.d1_databases[0].database_id = db.uuid;
  writeFileSync(migrationConfig, JSON.stringify(configs[0]), {flag:'wx'});
  writeFileSync(built, JSON.stringify(configs[1]));
  if (initialize) writeFileSync(credentials, JSON.stringify(secrets), {mode:0o600});
  wrangler(['d1','migrations','apply','DB','--remote','--config',migrationConfig]);
  wrangler(['deploy','--config',built,...(initialize ? ['--secrets-file',credentials] : [])]);
} finally {
  writeFileSync(built, original);
  rmSync(dir, {recursive:true,force:true});
  rmSync(migrationConfig, {force:true});
}
