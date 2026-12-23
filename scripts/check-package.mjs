// Exercise exactly what ships to consumers. The fixture has no path aliases,
// build-tree symlinks, ambient test types or access to this repo's node_modules.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const consumer = mkdtempSync(join(tmpdir(), 'fresnel-consumer-'));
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
import { offlineApp } from 'fresnel-engine/vite';

if (ENGINE_VERSION !== ${JSON.stringify(manifest.version)}) throw Error('Stale packaged version');
for (const symbol of [GamePipeline, CrowdImpact, GhostTrack, MobileDetailBudget, createBayWeatherState, createReachLayer, VehicleActor, ShieldDomes, PrintedConstruction, installOffline, offlineApp]) {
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
console.log('Fresnel', ENGINE_VERSION, 'all ten ESM entry points loaded');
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
      outDir: moduleResolution,
    };
    writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['consumer.mts'] }));
    node('node_modules/typescript/bin/tsc', '--project', 'tsconfig.json');
    console.log('Strict type check passed with', moduleResolution);
    node(moduleResolution + '/consumer.mjs');
  }
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
