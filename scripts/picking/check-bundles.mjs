// Keep the editor spatial index out of all three players and the Node CLI.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { settings } from '../studio-player.mjs';

for (const variant of ['player', 'mission', 'motion', 'cli']) {
  const cli = variant === 'cli';
  const { metafile } = await build({
    ...settings,
    write: false,
    metafile: true,
    entryPoints: [cli ? 'examples/studio/publish/cli.ts' : 'examples/studio/publish/player.ts'],
    platform: cli ? 'node' : 'browser',
    format: cli ? 'esm' : 'iife',
    target: cli ? 'node22' : 'es2022',
    // The packed virtual players are checked separately, above.
    external: cli ? ['virtual:studio-*'] : [],
    define: {
      'import.meta': '{}',
      __STUDIO_MISSION__: String(variant === 'mission'),
      __STUDIO_MOTION__: String(['motion', 'mission'].includes(variant)),
    },
  });
  const leaks = Object.keys(metafile.inputs).filter(
    (f) => f.includes('three-mesh-bvh') || f.includes('tools/editor/picking'),
  );
  assert.deepEqual(leaks, [], variant);
  console.log(variant, Object.keys(metafile.inputs).length, 'inputs, no picking module or dependency');
}
