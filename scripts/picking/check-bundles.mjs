// Keep the editor spatial index out of all four players and the Node CLI.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { playerBuild, settings } from '../studio-player.mjs';

const bundles = {
  player: playerBuild(),
  mission: playerBuild(true),
  motion: playerBuild(false, true),
  forest: playerBuild(true, true, true),
  cli: {
    ...settings,
    write: false,
    entryPoints: ['examples/studio/publish/cli.ts'],
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['virtual:studio-*'], // The packed players are checked above.
    define: { 'import.meta': '{}' },
  },
};
for (const [name, options] of Object.entries(bundles)) {
  const { metafile } = await build({ ...options, metafile: true });
  const inputs = Object.keys(metafile.inputs);
  const leaks = inputs.filter((f) => f.includes('three-mesh-bvh') || f.includes('tools/editor/picking'));
  assert.deepEqual(leaks, [], name);
  console.log(name, inputs.length, 'inputs, no picking module or dependency');
}
