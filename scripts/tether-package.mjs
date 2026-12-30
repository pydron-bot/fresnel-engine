// Self-contained Node 24 host. Only the built game can be served over HTTP.
import { mkdirSync, cpSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import release from '../examples/tethered/release.json' with { type: 'json' };
import { tetherRoomVersion } from './tether-room-version.ts';

const output = resolve(process.argv[2] || 'dist-tether-host');
const rules = tetherRoomVersion();
const entry = readFileSync('dist-tether/index.html', 'utf8').match(
  /<script[^>]+src="\.\/(assets\/[^"]+\.js)"/,
)?.[1];
if (!entry || !readFileSync(join('dist-tether', entry), 'utf8').includes(rules))
  throw Error('Rebuild the standalone game first');
mkdirSync(output);
for (const file of [
  'dist-tether',
  'node_modules/ws',
  'scripts/tether-room.mjs',
  'scripts/tether-room-version.ts',
  'scripts/tether-pilots.mjs',
  'examples/tethered/release.json',
  'examples/tethered/src/sim',
  ...['doc', 'symmetry', 'geom', 'validate'].map((file) => 'examples/tethered/src/editor/' + file + '.ts'),
  ...['file', 'publish', 'rules', 'stock'].map((file) => 'examples/studio/arenas/' + file + '.ts'),
  'examples/studio/arenas/maps',
  'examples/tethered/src/client/roomProtocol.ts',
]) {
  cpSync(file, join(output, file), { recursive: true });
}
writeFileSync(
  join(output, 'package.json'),
  JSON.stringify({ type: 'module', private: true, version: release.version }),
);
writeFileSync(
  join(output, 'Dockerfile'),
  `FROM node:24-bookworm-slim
WORKDIR /game
COPY . .
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8792
ENTRYPOINT ["node","scripts/tether-room.mjs","--lan","--client","--port","8792","--database","/data/pilots.sqlite"]
`,
);
console.log('TETHER', release.version, rules, output);
