mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
cat > scripts/webkit.mjs <<'EOF_FILE'
// The window's own properties as Safari's engine and Firefox's have them: what StandbyPage.twoOf does, and undone.
import { webkit, firefox, chromium } from 'playwright'; import { build } from 'vite';
await build({ logLevel: 'error', configFile: false, build: { outDir: '/tmp/sp', lib: { entry: 'examples/curbside-city/pageScope.ts', formats: ['iife'], name: 'PS', fileName: () => 'ps.js' }, minify: false } });
import { readFileSync } from 'node:fs';
const code = readFileSync('/tmp/sp/ps.js', 'utf8');
import { createServer } from 'node:http'; const srv = createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><body><canvas id=c></canvas><div id=a></div>'); }).listen(4555);
for (const [n, b] of Object.entries({ webkit, firefox, chromium })) {
  try {
    const br = await b.launch(), page = await br.newPage(); page.on('pageerror', (e) => console.log(n, 'pageerror', e.message)); await page.goto('http://127.0.0.1:4555/');
    console.log(n, JSON.stringify(await page.evaluate(async (code) => {
      const out = {}, d = (k, o = window) => { const x = Object.getOwnPropertyDescriptor(o, k); return x ? `${x.get ? 'get' : 'value'}${x.configurable ? ' c' : ''}${x.writable ? ' w' : ''}` : 'none'; };
      const keys = ['curbsideDemo', '__fresnel', 'fetch', 'onerror', 'onunhandledrejection'];
      out.before = keys.map((k) => d(k)).concat(d('log', console));
      const PS = (0, eval)(code + ';PS'), scope = new (PS.PageScope ?? PS)(window), heard = [];
      const realFetch = window.fetch, realLog = console.log;
      window.curbsideDemo = 'first'; scope.open();
      window.onerror = (m) => { heard.push('first ' + m); return true; }; window.onunhandledrejection = (e) => { heard.push('first rej ' + e.reason); e.preventDefault(); };
      const firstErr = window.onerror;
      const wait = () => new Promise((r) => setTimeout(r, 30));
      const mk = () => scope.prepare([], { html: [], body: [] }, { fetch: realFetch, onerror: null, onunhandledrejection: null });
      for (const end of ['drop', 'live']) {
        const p = mk();
        p.run(() => { window.curbsideDemo = 'second'; window.onerror = (m) => { heard.push('second ' + m); return true; }; window.onunhandledrejection = (e) => { heard.push('second rej ' + e.reason); e.preventDefault(); }; window.fetch = function mine() {}; console.log = function mineLog() {}; });
        out[end + ' while'] = [window.curbsideDemo, window.fetch === realFetch, console.log === realLog, window.onerror === firstErr];
        setTimeout(() => { throw new Error('A'); }); Promise.reject('B'); await wait();
        p.run(() => setTimeout(() => { throw new Error('C'); }, 1)); await wait();
        if (end === 'drop') scope.drop(); else scope.goLive(document.getElementById('c'));
        out[end + ' after'] = [window.curbsideDemo, window.fetch === realFetch, window.fetch.name, console.log.name, window.onerror === firstErr, document.body.isConnected, !!document.body.querySelector('canvas'), keys.map((k) => d(k)).concat(d('log', console))];
        setTimeout(() => { throw new Error('D'); }); Promise.reject('E'); await wait();
      }
      scope.close(); setTimeout(() => { throw new Error('F'); }); await wait();
      out.heard = heard; out.end = [window.onerror, console.log === realLog]; return out;
    }, code), null, 1)); await br.close();
  } catch (e) { console.log(n, 'FAILED', e.message.slice(0, 600)); }
}
process.exit(0);
EOF_FILE
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD $(du -sh dist-demo | cut -f1)"; }
main() { git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/ 2>/dev/null; true; }
cat > tests/zz-digest.test.ts <<'EOF_T'
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CollisionWorld } from '../src/physics/collision';
import { WorldLift } from '../src/kits/urban/index';
import { allAtOnce } from '../src/index';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { bakeTerrain } from '../examples/curbside-city/island/terrain';
import { planIslandLandmarks } from '../examples/curbside-city/island/islandModels';
import { placeFor } from '../examples/curbside-city/places/index';
import { coastalSea } from '../examples/curbside-city/seaField';
import { Harbour } from '../examples/curbside-city/harbour';
import { buildResort, buildResortSteps } from '../examples/curbside-city/resort/index';
const sha = (v: unknown) => { const h = createHash('sha256'), add = (x: any): void => { if (ArrayBuffer.isView(x)) h.update(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)); else if (x && typeof x === 'object') for (const [k, y] of x instanceof Map ? x : Object.entries(x)) { h.update(`${k}:`); add(y); } else h.update(`${typeof x === 'function' ? 'f' : x};`); }; add(v); return h.digest('hex').slice(0, 14); };
const out: string[] = [];
const load = (id: string) => JSON.parse(readFileSync(id === 'city' ? 'examples/curbside-city/maps/city.json' : `examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
it('digests', () => {
  vi.stubGlobal('window', { location: { href: 'http://localhost/' } });
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  {
    const map = load('palmera'), graph = graphFromMap(map), field = bakeMapField(map, graph), lift = new WorldLift(bakeTerrain(map, graph, field)!);
    for (const tier of ['phone', 'low', 'medium', 'high', 'ultra']) for (const how of ['once', 'steps']) {
      const parent = new THREE.Group(), collision = new CollisionWorld(), ctx = { parent, map, tier, lift, graph, field, collision, authored: true } as never;
      const kit = how === 'once' ? buildResort(ctx)! : allAtOnce(buildResortSteps(ctx))!;
      for (const [x, z] of [[5000, 5000], [-30, -193], [-88, 144]]) {
        kit.update!(0, 0, x, z);
        for (const v of kit.views!) v.view(null, new THREE.Vector3(x, 5, z));
        parent.traverse((o: any) => { if (o.geometry) out.push(`palmera ${tier} ${x} ${o.name || o.type} ${o.visible} ${o.castShadow} ${o.receiveShadow} ${sha([Object.entries(o.geometry.attributes).map(([k, a]: any) => [k, a.itemSize, a.normalized, a.array]), o.geometry.index?.array, o.geometry.drawRange, o.geometry.boundingSphere, o.instanceMatrix?.array])}`); });
      }
      out.push(`palmera ${tier} solids ${kit.stands!.length} ${sha(kit.stands)} neon ${sha(kit.neon!.sources)}`);
    }
  }
  for (const id of ['city', 'lowkey', 'northridge', 'northpass', 'sterling', 'palmera', 'testlake']) {
    const map = load(id), graph = graphFromMap(map), field = bakeMapField(map, graph), land = bakeTerrain(map, graph, field), lift = land ? new WorldLift(land) : null;
    const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => 0, chop: 0.8 });
    const input = { map, graph, sea, bounds: islandBounds(map, graph), boats: planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_')), spawn: map.places.spawn ?? { x: 0, z: 0 }, ...(lift && { raised: (x: number, z: number) => (coastDistance(field, x, z) < 0 ? lift.height(x, z) - lift.ground(x, z) : 0) }), ...(placeFor(id as never).waterside && { solids: placeFor(id as never).waterside!(map, graph)?.solids }) } as never;
    for (const h of [new Harbour(input), allAtOnce(Harbour.steps(input))]) out.push(`harbour ${id} walls ${sha(h.walls)} water ${sha(h.water)} moorings ${h.moorings.length} ${sha(h.moorings)}`);
  }
  writeFileSync(process.env.OUT!, out.join('\n') + '\n');
}, 900_000);
EOF_T
main; cp tests/zz-digest.test.ts /tmp/main/tests/
OUT=/tmp/r/new.dig npx vitest run tests/zz-digest.test.ts 2>&1 | tail -15
(cd /tmp/main && OUT=/tmp/r/old.dig npx vitest run tests/zz-digest.test.ts 2>&1 | tail -15)
wc -l /tmp/r/*.dig; diff /tmp/r/old.dig /tmp/r/new.dig > /tmp/r/d && echo "SAME MESHES" || { echo DIFFERENT; head -40 /tmp/r/d; }
grep harbour /tmp/r/new.dig | cut -c1-200
rm tests/zz-digest.test.ts
npx vitest run tests/curbsideBuildSteps.test.ts tests/curbsideHarbour.test.ts tests/curbsideHarbourLife.test.ts tests/curbsideNextPlace.test.ts tests/curbsidePalmera.test.ts tests/curbsidePlaceAhead.test.ts tests/curbsideStandbyPage.test.ts tests/curbsideTravel.test.ts tests/framePacer.test.ts tests/instanceCuller6170.test.ts tests/recordFrame.test.ts tests/worldLaps.test.ts 2>&1 | tail -40
npm run -s typecheck 2>&1 | tail -5; echo "typecheck $?"
npx playwright install --with-deps webkit firefox > /tmp/r/pw.out 2>&1 || tail -3 /tmp/r/pw.out
node scripts/webkit.mjs
