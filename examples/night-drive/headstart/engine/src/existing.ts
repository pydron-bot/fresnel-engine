/** The engine's own streaming classes along 320 km at 100 mph, one tick per frame at 60 Hz. */
import { WorldLod } from '/home/user/fresnel-engine/.claude/worktrees/people/src/experimental/worldLod';
import { CellStream } from '/home/user/fresnel-engine/.claude/worktrees/people/src/experimental/streaming';
import { TileStream, type TileRequest } from '/home/user/fresnel-engine/.claude/worktrees/people/src/experimental/tileStream';
import { costs, limits, terrain, size } from '/home/user/fresnel-engine/.claude/worktrees/people/examples/stream-lab/terrain';
import { makeRoad, pose, ROAD_LENGTH } from './road';
import { Garbage, stats, f } from './meter';
const V = 44.704, DT = 1 / 60, DS = V * DT;
const road = makeRoad(), p = new Float64Array(4);
const out: Record<string, unknown> = {};
const which = process.argv[2];

function report(name: string, t: Float32Array, n: number, g: Garbage, extra: object) {
  const s = stats(t, n);
  out[name] = { frames: n, km: f(n * DS / 1000, 1), ms: { mean: f(s.mean, 4), p50: f(s.p50, 4), p95: f(s.p95, 4), p99: f(s.p99, 4), p999: f(s.p999, 3), max: f(s.max, 2) },
    garbagePerFrameKB: f(g.bytes / n / 1024, 3), garbageMBPerMinute: f(g.bytes / n * 3600 / 1e6, 2), gcs: g.count, gcMs: f(g.ms, 0), gcLongestMs: f(g.longest, 1), ...extra };
}

async function worldLod(tier: 'phone' | 'high', real: boolean, km: number) {
  const lim = limits(tier), live = new Set<string>();
  let builds = 0;
  const w = new WorldLod<{ dispose(): void } | null>({ costs, build(tile) { builds++; live.add(tile.id); return real ? terrain(tile) : null; }, release(r, tile) { live.delete(tile.id); r?.dispose(); } }, lim);
  pose(road, 1000, p);
  for (let i = 0; i < 400; i++) w.tick(p[0], p[2]);
  builds = 0;
  const n = Math.floor(km * 1000 / DS), t = new Float32Array(n); let missFrames = 0, longest = 0, run = 0, most = 0, waitFrames = 0;
  const g = new Garbage();
  for (let i = 0; i < n; i++) {
    pose(road, 1000 + i * DS, p);
    const a = performance.now(); const s = w.tick(p[0], p[2]); t[i] = performance.now() - a;
    const missing = s.wanted - live.size; // stale ones only make this smaller
    if (missing > 0) { missFrames++; most = Math.max(most, missing); }
    let wrong = 0; w.visit((_r, _t, _x, _z, visible) => { if (visible) wrong++; });
    const holes = s.wanted - wrong; if (holes > 0) { run++; waitFrames++; longest = Math.max(longest, run); } else run = 0;
    if (i % 60 === 0) g.sample();
  }
  await g.end();
  report('WorldLod ' + tier + (real ? ' with stream-lab terrain' : ' planner only'), t, n, g, { builds, buildsPerKm: f(builds / km, 1), framesWithAHole: waitFrames, longestHoleFrames: longest, resident: w.stats.resident, tiles160m: true });
  w.dispose();
}

/** Loads take `lat` ticks of virtual time. */
class Later { private q: { at: number; go: () => void }[] = []; now = 0; wait(ticks: number, signal: AbortSignal) { return new Promise<Float32Array>((ok, no) => { this.q.push({ at: this.now + ticks, go: () => (signal.aborted ? no(new Error('aborted')) : ok(data)) }); }); } step() { this.now++; while (this.q.length && this.q[0].at <= this.now) this.q.shift()!.go(); } get busy() { return this.q.length; } }
const data = new Float32Array(16);

async function cellStream(lat: number, flat: boolean, km: number, radius: number, cell: number) {
  const later = new Later(), live = new Set<string>();
  const c = new CellStream<Float32Array>({ load: (_id, sig) => later.wait(lat, sig), mount: (id) => { live.add(id); return () => live.delete(id); }, release() {}, has: flat ? (id) => id.endsWith(',0') : undefined }, { size: cell, radius, budget: 2, concurrency: 6, retryTicks: 60 });
  const n = Math.floor(km * 1000 / DS), t = new Float32Array(n);
  const at = (s: number) => { if (flat) { p[0] = s; p[2] = 1; } else pose(road, s, p); };
  at(5000); for (let i = 0; i < 6000; i++) { c.tick(p[0], p[2]); later.step(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
  let hole = 0, near = Infinity; const g = new Garbage();
  for (let i = 0; i < n; i++) {
    at(5000 + i * DS);
    const a = performance.now(); c.tick(p[0], p[2]); t[i] = performance.now() - a;
    later.step(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    const cx = Math.floor(p[0] / cell), cz = Math.floor(p[2] / cell);
    let bad = false;
    for (let k = 1 - radius; k < radius; k++) for (let j = flat ? 0 : 1 - radius; j <= (flat ? 0 : radius - 1); j++) if (!live.has((cx + k) + ',' + (cz + j))) { bad = true; near = Math.min(near, Math.max(Math.abs(k), Math.abs(j)) * cell); }
    if (bad) hole++;
    if (i % 60 === 0) g.sample();
  }
  await g.end();
  report(`CellStream ${flat ? '1-D' : '2-D'} ${cell} m r${radius} load ${(lat * DT * 1000).toFixed(0)} ms`, t, n, g, { cellsLookedAtPerTick: (2 * radius + 3) ** 2, resident: live.size, framesWithAnEmptyCellNearerThanTheEdge: hole, nearestEmptyCellM: near === Infinity ? null : near });
  c.dispose();
}
async function tileStream(lat: number, km: number, reuse: boolean) {
  const later = new Later(), live = new Set<string>(), cell = 256, r = 8;
  const c = new TileStream<Float32Array>({ load: (_id, sig) => later.wait(lat, sig), mount: (id) => void live.add(id), unmount: (id) => void live.delete(id), concurrency: 6, capacity: 40 });
  const names = Array.from({ length: 1300 }, (_, i) => 'p' + i);
  let wanted: TileRequest[] = [], was = NaN;
  const want = (s: number) => { const i = Math.floor(s / cell); if (reuse && i === was) return; was = i; wanted = []; for (let k = 0; k <= r; k++) { if (names[i + k]) wanted.push({ id: names[i + k], lod: k < 2 ? 0 : k < 4 ? 1 : 2 }); if (k && names[i - k]) wanted.push({ id: names[i - k], lod: k < 2 ? 0 : k < 4 ? 1 : 2 }); } };
  const n = Math.floor(km * 1000 / DS), t = new Float32Array(n);
  for (let i = 0; i < 3000; i++) { want(5000); c.update(wanted, 1); later.step(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
  let hole = 0; const g = new Garbage();
  for (let i = 0; i < n; i++) {
    const s = 5000 + i * DS; const a = performance.now(); want(s); c.update(wanted, 1); t[i] = performance.now() - a;
    later.step(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    { const i0 = Math.floor(s / cell); for (let k = 1 - r; k < r; k++) if (!live.has(names[i0 + k])) { hole++; break; } }
    if (i % 60 === 0) g.sample();
  }
  await g.end();
  report(`TileStream 1-D 256 m ±${r} load ${(lat * DT * 1000).toFixed(0)} ms${reuse ? '' : ', list made each frame'}`, t, n, g, { resident: live.size, framesWithAnEmptyPieceNearerThanTheEdge: hole });
  c.dispose();
}
const full = 314;
if (which === 'base') { const later = new Later(), n = 400000; const g = new Garbage(); const t = new Float32Array(n); for (let i = 0; i < n; i++) { const a = performance.now(); t[i] = performance.now() - a; later.step(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); if (i % 60 === 0) g.sample(); } await g.end(); report('nothing (the harness itself)', t, n, g, {}); }
if (which === 'lod') { await worldLod('phone', false, full); await worldLod('high', false, full); await worldLod('phone', true, 40); await worldLod('high', true, 20); }
if (which === 'cell') { await cellStream(12, true, full, 8, 256); await cellStream(60, true, 60, 8, 256); await cellStream(12, false, 60, 8, 256); }
if (which === 'tile') { await tileStream(12, full, true); await tileStream(60, 60, true); await tileStream(12, 60, false); }
console.log(JSON.stringify(out, null, 1));
