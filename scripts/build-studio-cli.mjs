import { build } from 'esbuild';
import { chmod } from 'node:fs/promises';
import { playerModule, settings } from './studio-player.mjs';

const player = await playerModule();
const mission = await playerModule(true);
const motion = await playerModule(false, true);
const outfile = 'dist/cli.mjs';
await build({
  ...settings,
  entryPoints: ['examples/studio/publish/cli.ts'],
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile,
  banner: { js: '#!/usr/bin/env node\nimport {createRequire as studioRequire} from "node:module";const require=studioRequire(import.meta.url), __filename=import.meta.filename, __dirname=import.meta.dirname;' },
  plugins: [
    {
      name: 'studio-runtime',
      setup(api) {
        api.onResolve({ filter: /^virtual:studio-(player|mission|motion)$/ }, ({path}) => ({ path, namespace: 'studio' }));
        api.onLoad({ filter: /.*/, namespace: 'studio' }, ({path}) => ({ contents: path === 'virtual:studio-mission' ? mission : path === 'virtual:studio-motion' ? motion : player }));
      },
    },
  ],
});
await chmod(outfile, 0o755);
