// The largest pieces of one settled town's memory, with who holds them. Not part of the suite.
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { snapshotReader } from './heap.mjs';
const map = process.argv[2] ?? 'city';
const server = await preview({ configFile: false, root: '.', build: { outDir: process.argv[3] ?? 'dist-one' }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await launchGpuBrowser('swiftshader');
const page = await browser.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 0.5, hasTouch: true, isMobile: true });
await page.addInitScript(() => {
  const A = (window.__audio = { bytes: 0, n: 0, list: [] });
  const P = BaseAudioContext.prototype, c = P.createBuffer, d = P.decodeAudioData, note = (b) => { A.bytes += b.length * b.numberOfChannels * 4; A.n++; A.list.push(+(b.length * b.numberOfChannels * 4 / 1048576).toFixed(2)); return b; };
  P.createBuffer = function (...a) { return note(c.apply(this, a)); };
  P.decodeAudioData = function (...a) { return d.apply(this, a).then(note); };
});
const cdp = await page.context().newCDPSession(page);
await page.goto(server.resolvedUrls.local[0] + `curbside-city/index.html?map=${map}&play=1&tier=phone&backend=webgl`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction((m) => window.curbsidePage?.map === m && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, map, { timeout: 100000, polling: 200 });
await page.mouse.click(400, 200); await page.waitForTimeout(4000);
console.log('audio', await page.evaluate(() => [window.__audio.n, (window.__audio.bytes / 1048576).toFixed(1) + ' MiB', window.__audio.list.sort((a, b) => b - a).slice(0, 12).join(' ')]));
await page.evaluate(() => { window.curbsideDemo.scene.OLDTOWN = { a: 1 }; void window.curbsidePage.replace('sterling'); });
await page.waitForFunction(() => window.curbsideDemo?.scene, null, { timeout: 60000, polling: 50 }).catch(() => {}); await page.waitForTimeout(+(process.argv[4] ?? 200));
console.log('mid boot', await page.evaluate(() => [window.curbsidePage.map, window.curbsidePage.switching]));
await cdp.send('HeapProfiler.collectGarbage');
const r = snapshotReader(), take = ({ chunk }) => r.push(chunk);
cdp.on('HeapProfiler.addHeapSnapshotChunk', take); await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
await browser.close(); server.httpServer.close();
const { nodes, edges, strings, snapshot: { meta } } = r.finish(), nf = meta.node_fields, ef = meta.edge_fields, ns = nf.length, es = ef.length;
const [nt, nn, sz, ec] = ['type', 'name', 'self_size', 'edge_count'].map((k) => nf.indexOf(k)), [et, en, to] = ['type', 'name_or_index', 'to_node'].map((k) => ef.indexOf(k)), et_ = meta.edge_types[0], nt_ = meta.node_types[0];
const N = nodes.length / ns, from = new Int32Array(N).fill(-1), via = new Int32Array(N), off = new Uint32Array(N + 1), q = new Uint32Array(N); let n = 1; from[0] = 0;
for (let v = 0; v < N; v++) off[v + 1] = off[v] + nodes[v * ns + ec] * es;
for (let h = 0; h < n; h++) for (let e = off[q[h]]; e < off[q[h] + 1]; e += es) { if (et_[edges[e + et]] === 'weak') continue; const t = edges[e + en]; if (et_[edges[e + et]] === 'internal' && strings[t]?.includes('part of key')) continue; const w = edges[e + to] / ns; if (from[w] < 0) (from[w] = q[h]), (via[w] = e), (q[n++] = w); }
const nm = (v) => (nt_[nodes[v * ns + nt]] + ':' + strings[nodes[v * ns + nn]].slice(0, 28));
// Every way in, cut one after another: the shortest path to the largest old shape, then again without its last hop from outside the town.
const cut = new Set();
for (let v = 0; v < N; v++) if (/DevTools console/.test(strings[nodes[v * ns + nn]])) cut.add(v);
const path = (goal) => { from.fill(-1); from[0] = 0; let m = 1; q[0] = 0;
  for (let h = 0; h < m; h++) for (let e = off[q[h]]; e < off[q[h] + 1]; e += es) { if (et_[edges[e + et]] === 'weak') continue; const t = edges[e + en]; if (et_[edges[e + et]] === 'internal' && strings[t]?.includes('part of key')) continue; const w = edges[e + to] / ns; if (from[w] >= 0 || cut.has(w)) continue; from[w] = q[h]; via[w] = e; q[m++] = w; if (goal(w)) return w; } return -1; };
const label = (x) => { const k = et_[edges[via[x] + et]], raw = edges[via[x] + en]; return (k === 'element' || k === 'hidden' ? '[' + raw + ']' : strings[raw]?.slice(0, 40)) + '→' + nm(x); };
const big = []; for (let v = 0; v < N; v++) for (let e = off[v]; e < off[v + 1]; e += es) if (et_[edges[e + et]] === 'property' && strings[edges[e + en]] === 'OLDTOWN') big.push(v);
console.log('old scenes', big.length);
const set = new Set(big);
for (let r = 0; r < 30; r++) { const g = path((w) => set.has(w)); if (g < 0) { console.log('no more ways'); break; } const p = []; for (let x = g; x; x = from[x]) p.push([x, label(x)]); p.reverse(); console.log('\nWAY ' + r + ': ' + p.map((a) => a[1]).join(' | ').slice(-700));
  // Cut at the first thing on the path that is a scene, else the camera or whatever is nearest the root among plain objects.
  const c = p[Math.max(0, p.length - 2)]; console.log('  cut at', nm(c[0])); cut.add(c[0]); }
process.exit(0);
