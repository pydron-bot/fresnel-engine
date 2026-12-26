import { build } from 'esbuild';
import { chmod } from 'node:fs/promises';
import { brotliCompressSync, constants } from 'node:zlib';
import { player, settings } from './studio-player.mjs';

// The players are nearly the same text. Packed together, the variants hardly take any room.
const players = { forest:await player(true,true,true), player: await player(), mission: await player(true), motion: await player(false, true) };
const text = JSON.stringify(players);
const packed = brotliCompressSync(text, {
  params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(text) },
}).toString('base64');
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
        api.onResolve({ filter: /^virtual:studio-(player|mission|motion|forest|packed)$/ }, ({ path }) => ({ path, namespace: 'studio' }));
        api.onLoad({ filter: /.*/, namespace: 'studio' }, ({ path }) => {
          const name = path.slice('virtual:studio-'.length);
          return {
            resolveDir: process.cwd(),
            contents:
              name === 'packed'
                ? `import { brotliDecompressSync } from 'node:zlib';\nexport default JSON.parse(brotliDecompressSync(Buffer.from('${packed}', 'base64')).toString());`
                : `import players from 'virtual:studio-packed';\nexport default players.${name};`,
          };
        });
      },
    },
  ],
});
await chmod(outfile, 0o755);
