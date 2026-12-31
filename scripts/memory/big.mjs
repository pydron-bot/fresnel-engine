// The largest pieces of one settled town's memory, with who holds them. Not part of the suite.
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { snapshotReader } from './heap.mjs';
const map = process.argv[2] ?? 'city';
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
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
await cdp.send('HeapProfiler.collectGarbage');
const r = snapshotReader(), take = ({ chunk }) => r.push(chunk);
cdp.on('HeapProfiler.addHeapSnapshotChunk', take); await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
await browser.close(); server.httpServer.close();
const { nodes, edges, strings, snapshot: { meta } } = r.finish(), nf = meta.node_fields, ef = meta.edge_fields, ns = nf.length, es = ef.length;
const [nt, nn, sz, ec] = ['type', 'name', 'self_size', 'edge_count'].map((k) => nf.indexOf(k)), [et, en, to] = ['type', 'name_or_index', 'to_node'].map((k) => ef.indexOf(k)), et_ = meta.edge_types[0], nt_ = meta.node_types[0];
const N = nodes.length / ns, from = new Int32Array(N).fill(-1), via = new Int32Array(N), off = new Uint32Array(N + 1), q = new Uint32Array(N); let n = 1; from[0] = 0;
for (let v = 0; v < N; v++) off[v + 1] = off[v] + nodes[v * ns + ec] * es;
for (let h = 0; h < n; h++) for (let e = off[q[h]]; e < off[q[h] + 1]; e += es) { if (et_[edges[e + et]] === 'weak') continue; const t = edges[e + en]; if (et_[edges[e + et]] === 'internal' && strings[t]?.includes('part of key')) continue; const w = edges[e + to] / ns; if (from[w] < 0) (from[w] = q[h]), (via[w] = e), (q[n++] = w); }
const name = (v) => strings[nodes[v * ns + nn]].slice(0, 40), byType = {}, groups = {};
for (let v = 0; v < N; v++) {
  const s = nodes[v * ns + sz], k = nt_[nodes[v * ns + nt]] + ' ' + (nt_[nodes[v * ns + nt]] === 'string' ? '' : name(v)); byType[k] = (byType[k] ?? 0) + s;
  if (s < 60000) continue;
  const p = []; for (let x = v; x !== 0 && from[x] >= 0 && p.length < 9; x = from[x]) { const kind = et_[edges[via[x] + et]], raw = edges[via[x] + en]; p.push(kind === 'element' || kind === 'hidden' ? '#' : strings[raw]?.slice(0, 26).replace(/\d+/g, '#')); }
  const g = p.reverse().join('.'); (groups[g] ??= [0, 0])[0] += s; groups[g][1]++;
}
const top = (o, f, c) => Object.entries(o).sort((a, b) => f(b[1]) - f(a[1])).slice(0, c);
for (const [k, v] of top(byType, (x) => x, 16)) console.log((v / 1048576).toFixed(1).padStart(7), k);
for (const [k, [v, c]] of top(groups, (x) => x[0], 45)) console.log((v / 1048576).toFixed(1).padStart(7), '×' + c, k);
process.exit(0);
