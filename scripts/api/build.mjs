#!/usr/bin/env node
/**
 *   node scripts/api/build.mjs          write api.json from src/
 *   node scripts/api/build.mjs --check  exit 1 if api.json is stale or a promise is broken
 *
 * Refuses to write while a supported name is missing without a deprecation, so running it can't hide a break.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PATH, brokenPromises, readApi, readChanges, readSurface, serializeApi } from './surface.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { api, deprecated } = readSurface(root);
const problems = brokenPromises({
  committed: readApi(),
  fresh: api,
  deprecated,
  changes: readChanges(),
  changelog: readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8'),
  version: JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version,
});
const text = serializeApi(api);
if (problems.length) {
  console.error(problems.join('\n') + '\nSee docs/roadmap/compatibility.md');
  process.exitCode = 1;
} else if (process.argv.includes('--check')) {
  if (readFileSync(API_PATH, 'utf8') !== text) {
    console.error('scripts/api/api.json is stale: run npm run api');
    process.exitCode = 1;
  } else console.log('api.json is up to date');
} else {
  writeFileSync(API_PATH, text);
  for (const [entry, { supported, experimental }] of Object.entries(api.entries))
    console.log(`${entry}: ${Object.keys(supported).length} supported, ${Object.keys(experimental).length} experimental`);
}
