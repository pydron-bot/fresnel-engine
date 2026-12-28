// Exercise exactly what ships to consumers. The fixture has no path aliases,
// build-tree symlinks, ambient test types or access to this repo's node_modules.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { entryPoints, readApi } from './api/surface.mjs';

const root = process.cwd();
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const consumer = mkdtempSync(join(tmpdir(), 'fresnel-consumer-'));
const alone = mkdtempSync(join(tmpdir(), 'fresnel-bundle-'));
function npm(cwd, ...args) {
  const cli = process.env.npm_execpath;
  return execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...args, '--ignore-scripts'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}
function node(...args) {
  execFileSync(process.execPath, args, { cwd: consumer, stdio: 'inherit' });
}

try {
  const [artifact] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', consumer));
  const deps = ['three', '@types/three', 'typescript'].map(
    (name) => name + '@' + lock.packages['node_modules/' + name].version,
  );
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  npm(
    consumer,
    'install',
    '--no-audit',
    '--no-fund',
    '--no-save',
    '--prefer-offline',
    './' + artifact.filename,
    ...deps,
  );
  writeFileSync(
    join(consumer, 'consumer.mts'),
    `
import { ENGINE_VERSION } from 'fresnel-engine';
import { GamePipeline } from 'fresnel-engine/webgpu';
import { GhostTrack, MobileDetailBudget, createBayWeatherState } from 'fresnel-engine/experimental';
import { CrowdImpact, createBalanceTrial, createReachLayer } from 'fresnel-engine/characters';
import { CrowdNavigation } from 'fresnel-engine/urban';
import { VehicleActor } from 'fresnel-engine/vehicles';
import { ShieldDomes } from 'fresnel-engine/combat';
import { PrintedConstruction } from 'fresnel-engine/stylized';
import { installOffline } from 'fresnel-engine/offline';

if (ENGINE_VERSION !== ${JSON.stringify(manifest.version)}) throw Error('Stale packaged version');
for (const symbol of [GamePipeline, CrowdImpact, GhostTrack, MobileDetailBudget, createBayWeatherState, createReachLayer, VehicleActor, ShieldDomes, PrintedConstruction, installOffline]) {
  if (typeof symbol !== 'function') throw Error('Missing public runtime export');
}
const replay=new GhostTrack();
replay.record(0,1,2,0);
replay.record(.2,3,4,0);
const pose={x:0,z:0,yaw:0};
if(!GhostTrack.read(replay.toJSON()).sample(.1,pose)||pose.x!==2)throw Error('Packaged replay failed');
const trial = createBalanceTrial('recover', 32, Math.PI/2);
for (let i = 0; i < 180; i++) trial.update(1/60);
if (trial.report().status !== 'held') throw Error('Packaged balance trial failed');
const crowd = new CrowdNavigation({minX:-4,maxX:4,minZ:-2,maxZ:2});
crowd.add({x:-2,z:0}, {x:2,z:0});
crowd.update(1/60);
if (!(crowd.agents[0].x > -2)) throw Error('Packaged navigation failed');
console.log('Fresnel', ENGINE_VERSION, 'runs from its ESM entry points');
`,
  );
  // Every name in scripts/api/api.json, from every entry point: the runtime has the values and nothing else, and the
  // declarations have them all, also for somebody who only wants the types.
  const entries = Object.entries(readApi().entries).map(([entry, names]) => ({
    entry,
    names: Object.entries({ ...names.supported, ...names.experimental }).sort(([a], [b]) => (a < b ? -1 : 1)),
  }));
  const packaged = Object.keys(entryPoints(manifest)).sort();
  if (packaged.join() !== entries.map((e) => e.entry).sort().join()) throw Error('api.json and package.json name different entry points');
  const total = entries.reduce((n, e) => n + e.names.length, 0);
  const every = (entries) =>
    entries.map((e, i) => `import * as e${i} from '${e.entry}';`).join('\n') +
      `
const entries: [string, object, string[]][] = [
${entries.map((e, i) => `  ['${e.entry}', e${i}, ${JSON.stringify(e.names.filter(([, kind]) => kind !== 'type').map(([name]) => name))}],`).join('\n')}
];
for (const [entry, module, names] of entries) {
  const missing = names.filter((name) => !(name in module));
  const extra = Object.keys(module).filter((name) => !names.includes(name));
  if (missing.length || extra.length) throw Error(entry + ' is missing [' + missing + '] and has unlisted [' + extra + ']');
}
console.log('Every listed value is there, from', entries.length, 'entry points');
`;
  writeFileSync(join(consumer, 'every.mts'), every(entries));
  // The measured body's file ships with its reader and its licence.
  writeFileSync(
    join(consumer, 'body.mjs'),
    `
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BodyModel } from 'fresnel-engine/experimental';
const file = fileURLToPath(import.meta.resolve('fresnel-engine/human.body'));
if (new BodyModel(new Uint8Array(readFileSync(file)).buffer).joints.length !== 127) throw Error('The packaged body is not the body');
if (!existsSync(file.replace('human.body', 'LICENSE-MHR.txt'))) throw Error('The packaged body has no licence');
console.log('The measured body reads from the package');
`,
  );
  node('body.mjs');
  // The Vite plugin runs in a game's build, never in the game.
  writeFileSync(join(consumer, 'browser.mts'), every(entries.filter((e) => e.entry !== 'fresnel-engine/vite')));
  writeFileSync(
    join(consumer, 'types.mts'),
    entries
      .map((e, i) => `export type {\n${e.names.map(([name]) => `  ${name} as E${i}_${name},`).join('\n')}\n} from '${e.entry}';`)
      .join('\n') +
      `
import type { Deprecation, SaveStore } from 'fresnel-engine';
import type { WorldManifest } from 'fresnel-engine/experimental';
import type { GamePipeline } from 'fresnel-engine/webgpu';
export const deprecation: Deprecation = { since: '1.0.0', removal: '2.0.0', use: 'the other one' };
export const best = (store: SaveStore<{ best: number }>): number => store.data.best;
export const tiles = (world: WorldManifest) => world.tiles.length;
export const native = (pipeline: GamePipeline): boolean => pipeline.isWebGPU;
`,
  );
  for (const [module, moduleResolution] of [
    ['NodeNext', 'NodeNext'],
    ['ESNext', 'Bundler'],
  ]) {
    const compilerOptions = {
      target: 'ES2022',
      module,
      moduleResolution,
      types: [],
      strict: true,
      skipLibCheck: false,
      noEmitOnError: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
      outDir: moduleResolution,
    };
    writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['consumer.mts', 'every.mts', 'browser.mts', 'types.mts'] }));
    node('node_modules/typescript/bin/tsc', '--project', 'tsconfig.json');
    console.log('Strict type check passed with', moduleResolution);
    node(moduleResolution + '/consumer.mjs');
    node(moduleResolution + '/every.mjs');
    if (/fresnel-engine/.test(readFileSync(join(consumer, moduleResolution, 'types.mjs'), 'utf8')))
      throw Error('Type-only imports reached the JavaScript');
    console.log('All', total, 'names import as types, and leave nothing in the JavaScript');
  }
  // The command that publishes a Studio project, as a build machine runs it, and an extension's own build.
  copyFileSync('tests/fixtures/formats/studio-mission-v1.fresnel.zip', join(consumer, 'mission.fresnel.zip'));
  execFileSync(join(consumer, 'node_modules/.bin/fresnel'), ['export', 'mission.fresnel.zip', '--preset', 'single', '--out', 'game.html'], { cwd: consumer, stdio: 'inherit' });
  if (!readFileSync(join(consumer, 'game.html'), 'utf8').startsWith('<!doctype html>')) throw Error('The packaged command wrote no game');
  copyFileSync('external/pit-kit/build.mjs', join(consumer, 'build.mjs'));
  node('build.mjs');
  if (readFileSync(join(consumer, 'pit-kit.studio.json'), 'utf8') !== readFileSync('external/pit-kit/pit-kit.studio.json', 'utf8')) throw Error('Pit Kit builds something else than it ships');
  console.log('The packaged command publishes a game, and Pit Kit builds from the package');
  // A game's production build, by a bundler that knows only the package. It has to run too.
  await build({
    root: consumer,
    configFile: false,
    logLevel: 'error',
    build: {
      outDir: alone,
      emptyOutDir: true,
      minify: false,
      modulePreload: false,
      chunkSizeWarningLimit: Infinity,
      rollupOptions: { input: ['consumer', 'browser'].map((name) => join(consumer, 'Bundler', name + '.mjs')), output: { entryFileNames: '[name].mjs' } },
    },
  });
  // Nothing is installed here, so an import the bundler left behind fails.
  node(join(alone, 'consumer.mjs'));
  node(join(alone, 'browser.mjs'));
  console.log('A production bundle of every entry point for the browser runs on its own');
} finally {
  for (const dir of [consumer, alone]) rmSync(dir, { recursive: true, force: true });
}
