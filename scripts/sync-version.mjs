#!/usr/bin/env node
// Single source of truth for the engine version: package.json -> src/version.ts.
// HTML pages use Vite's `%VITE_APP_VERSION%` (set in vite.config.ts); TS code imports ENGINE_VERSION.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const out = resolve(root, 'src/version.ts');
const body = `/** Engine version. Generated from package.json by \`npm run version:sync\`; do not edit by hand. */\nexport const ENGINE_VERSION = '${version}';\n`;
const prev = (() => { try { return readFileSync(out, 'utf8'); } catch { return ''; } })();
if (prev !== body) writeFileSync(out, body);
console.log(`ENGINE_VERSION = ${version}${prev === body ? ' (unchanged)' : ' (written)'}`);
