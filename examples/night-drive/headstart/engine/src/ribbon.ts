import { Worker } from 'node:worker_threads';
import { RibbonStream } from './ribbonStream';
import { LEVELS, PIECE } from './piece';
import { makeRoad, pose, ROAD_LENGTH } from './road';
import { Garbage, stats, f } from './meter';
const V = 44.704, DT = 1 / 60, now = () => performance.now();
const WORKERS = 2, road = makeRoad();
const workers = Array.from({ length: WORKERS }, () => new Worker(new URL('./worker.mjs', import.meta.url)));
await Promise.all(workers.map((w) => new Promise<void>((ok) => w.once('message', () => ok()))));
const workMs: number[][] = [[], [], []];
let stream!: RibbonStream, turn = 0, tickNo = 0, uploaded = 0, made = 0;
const spare: ArrayBuffer[][] = [[], [], []], askedAt = new Map<number, number>(), waits: number[] = [], levelOf = new Map<number, number>();
for (const w of workers) w.on('message', (m: { ticket: number; data: ArrayBuffer; ms: number }) => { workMs[levelOf.get(m.ticket)!].push(m.ms); levelOf.delete(m.ticket); stream.arrived(m.ticket, m.data); });
let slots: Float32Array[][] = [];
let commitMs: number[] = [];
function make(behind: number, lead: number) {
  stream = new RibbonStream({ length: ROAD_LENGTH, piece: PIECE, levels: LEVELS, behind, lead, concurrency: 4 }, {
    build(piece, level, ticket) { const data = spare[level].pop() ?? (made++, new ArrayBuffer(LEVELS[level].bytes)); askedAt.set(ticket, tickNo); levelOf.set(ticket, level); lastTicket[piece] = ticket; workers[turn++ % WORKERS].postMessage({ ticket, piece, level, data }, [data]); },
    commit(piece, level, slot, data) { const t = now(); slots[level][slot].set(new Float32Array(data)); uploaded += data.byteLength; commitMs.push(now() - t); const a = askedAt.get(lastTicket[piece]); if (a !== undefined) waits.push(tickNo - a); askedAt.delete(lastTicket[piece]); },
    hide() {}, recycle(level, data) { spare[level].push(data); },
  });
  slots = stream.slots.map((n, l) => Array.from({ length: n }, () => new Float32Array(LEVELS[l].bytes / 4)));
}
const lastTicket: number[] = [];
const breathe = () => new Promise<void>((r) => setImmediate(r)), sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The nearest piece with nothing in it, and does every piece near enough have its full detail? */
function look(s: number) { const i = Math.floor(s / PIECE); let hole = Infinity, coarse = Infinity; const k1 = Math.ceil(LEVELS[2].to / PIECE); for (let k = -k1; k <= k1; k++) { const j = i + k; if (j < 0 || j >= stream.count) continue; const from = j * PIECE, d = s < from ? from - s : s > from + PIECE ? s - from - PIECE : 0; const l = stream.shownLevel[j]; if (d < LEVELS[2].to - 1 && l < 0) hole = Math.min(hole, d); if (l > 0 && d < LEVELS[l - 1].to - 1) coarse = Math.min(coarse, d); } return [hole, coarse]; }
async function settle(s: number, way = 1, speed = 0, all = true) { const t = now(); let near = NaN; for (;;) { tickNo++; stream.tick(s, way, speed, 2, now); const [h, c] = look(s); if (!(near >= 0) && h > 500 && c > 250) near = now() - t; if ((!all || (h === Infinity && c === Infinity)) && stream.inFlight === 0) return { nearMs: f(near, 0), allMs: f(now() - t, 0) }; await breathe(); } }

const result: Record<string, unknown> = { pieces: LEVELS.map((l, i) => ({ level: i, toM: l.to, vertices: l.vertices, triangles: l.triangles, trees: l.trees, KB: f(l.bytes / 1024, 1) })) };
make(1, 4);
const slotBytes = stream.slots.reduce((a, n, l) => a + n * LEVELS[l].bytes, 0);
result.slots = { perLevel: stream.slots, MB: f(slotBytes / 1e6, 2) };
result.firstLoadAt1km = await settle(1000);
const say = (x: unknown) => process.stderr.write(JSON.stringify(x) + '\n');
say(result);
async function drive(name: string, speed: number, from: number, km: number, faster: number, lead = 4) {
  make(1, lead); await settle(from, 1, speed); waits.length = 0; commitMs = []; uploaded = 0; made = 0; for (const w of workMs) w.length = 0;
  const DS = speed * DT, n = Math.floor((km * 1000) / DS), t = new Float32Array(n), g = new Garbage(), a0 = stream.stats.asked, t0 = now(); let holes = 0, coarse = 0, most = 0;
  let nearestCoarse = Infinity, nearestHole = Infinity;
  for (let i = 0; i < n; i++) {
    const s = from + i * DS; tickNo++;
    const a = now(); const c = stream.tick(s, 1, speed, 1, now); t[i] = now() - a; most = Math.max(most, c);
    const [h, l] = look(s); if (h < Infinity) { holes++; nearestHole = Math.min(nearestHole, h); } if (l < Infinity) { coarse++; nearestCoarse = Math.min(nearestCoarse, l); }
    if (i % 60 === 59) { g.sample(); const due = ((i + 1) * DT * 1000) / faster; do await breathe(); while (now() - t0 < due); }
  }
  await g.end(); const s = stats(t, n), w = stats(waits), cm = stats(commitMs);
  result[name] = { km, speedMph: f(speed / 0.44704, 0), playedTimesFaster: f((n * DT * 1000) / (now() - t0), 1), frames: n, framesWithAHole: holes, nearestHoleM: nearestHole, framesWithAPieceTooCoarse: coarse, nearestTooCoarseM: nearestCoarse,
    tickMs: { mean: f(s.mean, 5), p99: f(s.p99, 4), p999: f(s.p999, 3), max: f(s.max, 2) }, garbagePerFrameKB: f(g.bytes / n / 1024, 3), gcs: g.count, gcLongestMs: f(g.longest, 1),
    piecesBuilt: stream.stats.asked - a0, thrownAway: stream.stats.dropped, piecesPerMinuteOfDriving: f((stream.stats.asked - a0) / ((n * DT) / 60), 1), mostInOneFrame: most, waitedFramesOfPlay: { p50: w.p50, p99: w.p99, max: w.max }, commitMs: { mean: f(cm.mean, 3), max: f(cm.max, 2) }, uploadKBPerSecondOfDriving: f(uploaded / 1024 / (n * DT), 1), newBuffersMadeOnTheWay: made, workerMs: workMs.map((x) => (x.length ? { mean: f(stats(x).mean, 2), p99: f(stats(x).p99, 2) } : null)) };
  say({ [name]: result[name] });
}
await drive('100 mph, whole road', V, 2000, 314, 60);
await drive('300 mph', V * 3, 2000, 100, 30);
await drive('100 mph, no lead', V, 2000, 60, 60, 0);
// Turning round over an exit: same window both ways, and one that is short behind.
for (const behind of [1, 0.3]) { make(behind, 4); await settle(100_000, 1, V, false); const a = stream.stats.asked, t = now(); await settle(100_000, -1, 15, false); result['U-turn, behind ' + behind] = { piecesBuilt: stream.stats.asked - a, ms: f(now() - t, 0) }; }
make(1, 4); await settle(1000); const jumps = []; for (const s of [60_000, 150_000, 240_000, 319_000, 5_000]) jumps.push(await settle(s)); result.teleports = jumps;
// Rounding and cracks: the ends of neighbours at every pair of levels, in one float32 origin near the car.
{ const { buildPiece } = await import('./piece'); let gap = 0, naive = 0, O = new Float64Array(4), Q = new Float64Array(4);
  for (const i of [3, 400, 1200]) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { const A = new ArrayBuffer(LEVELS[a].bytes), B = new ArrayBuffer(LEVELS[b].bytes); buildPiece(road, i, a, A); buildPiece(road, i + 1, b, B); pose(road, i * PIECE + PIECE / 2, O); pose(road, (i + 1) * PIECE + PIECE / 2, Q);
    const origin = [Math.round(O[0] / 1024) * 1024, 0, Math.round(O[2] / 1024) * 1024]; const line = (buf: ArrayBuffer, l: number, row: number, m: Float64Array) => { const f = new Float32Array(buf), w = LEVELS[l].across.length; return LEVELS[l].across.map((d, k) => { const v = 4 + (row * w + k) * 5; return { d, p: [0, 1, 2].map((q) => Math.fround(Math.fround(m[q] - origin[q]) + f[v + q])), abs: [0, 1, 2].map((q) => Math.fround(m[q] + f[v + q])), true: [0, 1, 2].map((q) => m[q] + f[v + q]) }; }); };
    const x = line(A, a, LEVELS[a].rows, O), y = line(B, b, 0, Q); for (const p of x) { let k = 1; while (y[k].d < p.d) k++; const u = (p.d - y[k - 1].d) / (y[k].d - y[k - 1].d); let e = 0; for (let q = 0; q < 3; q++) e += (y[k - 1].p[q] + (y[k].p[q] - y[k - 1].p[q]) * u - p.p[q]) ** 2; gap = Math.max(gap, Math.sqrt(e)); for (let q = 0; q < 3; q++) naive = Math.max(naive, Math.abs(p.abs[q] - p.true[q])); } }
  result.seams = { widestCrackMm: f(gap * 1000, 3), errorOfWorldCoordinatesInFloat32Mm: f(naive * 1000, 2) }; }
console.log(JSON.stringify(result, null, 1));
for (const w of workers) await w.terminate();
