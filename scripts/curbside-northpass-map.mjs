/**
 * Writes Northpass's map (`examples/public/assets/curbside/maps/northpass.json`): its land, roads, buildings, props and
 * activities. The file is what the game and the Studio read. Run it again only to lay the valley out anew: it replaces
 * what was changed in the Studio since.
 *
 *   node scripts/curbside-northpass-map.mjs [--check]     (--check: say whether the file is what this writes)
 *
 * x runs east, z south, heights are metres above the sea. The valley: Mirror Lake in the west, the village south-east
 * of it, the Silver Fork falling from the north-east through its gorge, the pass and its tunnel to the south.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = new URL('../examples/public/assets/curbside/maps/northpass.json', import.meta.url);
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const mix = (a, b, t) => a + (b - a) * t;
let seed = 20260914;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const hash = (x, z) => { let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Gradient noise, 0..1 about a half. */
const noise = (x, z) => {
  const c = Math.floor(x), r = Math.floor(z), u = x - c, v = z - r;
  const g = (i, k) => { const a = hash(c + i, r + k) * Math.PI * 2; return Math.cos(a) * (u - i) + Math.sin(a) * (v - k); };
  return 0.5 + 0.7 * mix(mix(g(0, 0), g(1, 0), ease(u)), mix(g(0, 1), g(1, 1), ease(u)), ease(v));
};
/** The next octave's place: turned, so no grain runs along the grid. */
const turn = (x, z, k) => [(x * 0.8 - z * 0.6) * k + 17.3, (x * 0.6 + z * 0.8) * k - 5.1];
const fbm = (x, z) => { let s = 0, a = 0.54; for (let i = 0; i < 3; i++) { s += a * noise(x, z); a *= 0.52; [x, z] = turn(x, z, 2.03); } return s; };
/** Ridges, sharp where the noise turns over; the small ones on the backs of the big. */
const ridged = (x, z) => { let s = 0, a = 0.58, w = 1; for (let i = 0; i < 4; i++) { const n = (1 - Math.abs(noise(x, z) * 2 - 1)) ** 2 * w; s += a * n; w = clamp(n * 1.7); a *= 0.5; [x, z] = turn(x, z, 2.07); } return s; };

/** Nearest point on a line of points: distance, how far along (m), and its length. */
function toLine(line, x, z) {
  let best = Infinity, at = 0, run = 0, side = 0, seg = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], l = Math.hypot(bx - ax, bz - az) || 1e-6;
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l));
    const d = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (d < best) { best = d; at = run + t * l; side = Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax)); seg = i + t; }
    run += l;
  }
  return { d: best, s: at, length: run, side, seg };
}
/** A smooth curve through points, a point every `step` m. */
function curve(pts, step = 12) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = (k) => pts[clamp(i + k, 0, pts.length - 1)], n = Math.max(1, Math.round(Math.hypot(p(1)[0] - p(0)[0], p(1)[1] - p(0)[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (j) => p(0)[j] + 0.5 * t * (p(1)[j] - p(-1)[j] + t * (2 * p(-1)[j] - 5 * p(0)[j] + 4 * p(1)[j] - p(2)[j] + t * (3 * (p(0)[j] - p(1)[j]) + p(2)[j] - p(-1)[j])));
      out.push([f(0), f(1)]);
    }
  }
  out.push([...pts[pts.length - 1]]);
  return out;
}
const inside = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ax, az] = poly[i], [bx, bz] = poly[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
/** Metres outside a polygon (negative inside). */
const outOf = (poly, x, z) => { const { d } = toLine([...poly, poly[0]], x, z); return inside(poly, x, z) ? -d : d; };
/** A round outline that wanders: centre, radii, how much, points. */
const blob = (cx, cz, rx, rz, wander, n, salt) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, k = 1 + wander * (0.6 * Math.sin(a * 3 + salt) + 0.4 * Math.sin(a * 5 + salt * 2.3));
  return [round(cx + Math.cos(a) * rx * k), round(cz + Math.sin(a) * rz * k)];
});

// --- Water -----------------------------------------------------------------------------------------------------------

const LAKE = 20;
const lake = curve([
  [-120, 78], [-150, 150], [-205, 196], [-262, 232], [-330, 252], [-402, 240], [-470, 262], [-545, 250], [-612, 214], [-662, 160], [-676, 92], [-640, 26],
  [-590, -30], [-520, -72], [-440, -96], [-372, -84], [-318, -112], [-250, -104], [-200, -62], [-168, -14], [-128, 22], [-120, 78],
], 22).slice(0, -1);
/** The Silver Fork: x, z, the water's height, its half width. */
const fork = [
  [560, -860, 150, 5], [530, -760, 126, 5], [492, -668, 112, 6], [470, -622, 109, 7], [452, -588, 58, 11], [424, -520, 55, 9], [372, -452, 51, 8], [330, -398, 48.5, 8], [286, -338, 45, 8],
  [250, -270, 40.5, 8], [212, -208, 36, 8.5], [150, -150, 31, 9], [98, -100, 27.5, 9], [52, -58, 24.8, 9], [-10, -20, 22.4, 10], [-68, 18, 20.6, 12], [-122, 52, 20, 18], [-190, 70, 20, 26],
];
/** Out of the lake at its south-west corner, under the trestle and away through the west gap. */
const outlet = [[-600, 190, 20, 20], [-662, 218, 20, 14], [-716, 252, 19, 10], [-770, 296, 16.5, 9], [-830, 338, 13, 9], [-900, 372, 9.5, 10], [-985, 398, 6, 11], [-1120, 430, 2, 13], [-1390, 470, -4, 16]];
const water = [fork, outlet].map((r) => ({ line: curve(r, 9), rough: r }));
/** A river's height and half width by where along its rough points one is. */
function riverAt(r, x, z) {
  const n = toLine(r.line, x, z), k = toLine(r.rough.map((p) => [p[0], p[1]]), x, z), i = Math.min(r.rough.length - 2, Math.floor(k.seg)), t = k.seg - i;
  return { d: n.d, y: mix(r.rough[i][2], r.rough[i + 1][2], t), half: mix(r.rough[i][3], r.rough[i + 1][3], t) };
}

// --- Roads -----------------------------------------------------------------------------------------------------------

/** id, x, z, the height the land is asked for there, what is special. */
const N = {
  'south-end': [318, 978, 76, { barrier: true, link: 'northridge' }],
  'pass-top': [300, 868, 76],
  'pass-foot': [262, 640, 56],
  motel: [214, 500, 41, { control: 'stop' }],
  'main-east': [226, 330, 33, { control: 'stop' }],
  'main-mid': [92, 326, 30, { control: 'stop' }],
  'main-west': [-46, 336, 27, { control: 'stop' }],
  'back-east': [90, 424, 34],
  'back-west': [-40, 436, 31],
  lodge: [-300, 372, 27, { control: 'stop' }],
  'lodge-court': [-318, 316, 25],
  mill: [-560, 392, 27, { control: 'stop' }],
  'mill-yard': [-520, 470, 29],
  'west-shore': [-792, 190, 30],
  springs: [-812, -92, 48, { control: 'stop' }],
  'springs-park': [-890, -70, 53],
  'grove-south': [-640, -300, 57],
  'grove-north': [-452, -470, 64],
  birch: [-206, -430, 63, { control: 'stop' }],
  camp: [-310, -260, 43],
  'camp-loop': [-366, -172, 32],
  'gorge-west': [128, -436, 80],
  'gorge-east': [462, -372, 87, { control: 'stop' }],
  'falls-view': [560, -520, 104],
  burn: [650, -300, 98],
  'east-bend': [596, -110, 84],
  'bridge-west': [-40, -112, 32, { control: 'stop' }],
  'bridge-east': [122, -20, 32, { control: 'stop' }],
  'east-foot': [440, 196, 51, { control: 'stop' }],
  lookout: [742, 26, 152],
};
const road = (id, a, b, style, width, via = [], more = {}) => ({ id, a, b, ...(via.length ? { via } : {}), style, width, lanes: [1, 1], ...more });
const E = [
  // On from here the road to Northridge is the link's (`travel/links.ts`), on land laid for it below.
  road('pass-tunnel', 'south-end', 'pass-top', 'highway', 11, [[312, 920]], { speed: 17, major: true }),
  road('pass-road', 'pass-top', 'pass-foot', 'highway', 11, [[290, 800], [272, 716]], { speed: 17, major: true }),
  road('pass-down', 'pass-foot', 'motel', 'highway', 11, [[244, 588], [216, 548]], { speed: 17, major: true }),
  road('village-road', 'motel', 'main-east', 'highway', 11, [[222, 446], [234, 384]], { speed: 14, major: true }),
  road('main-1', 'main-east', 'main-mid', 'street', 14, [], { major: true }),
  road('main-2', 'main-mid', 'main-west', 'street', 14, [], { major: true }),
  road('back-1', 'main-mid', 'back-east', 'street', 10),
  road('back-2', 'back-east', 'back-west', 'street', 10, [[26, 434]]),
  road('back-3', 'back-west', 'main-west', 'street', 10),
  road('back-4', 'back-east', 'motel', 'street', 10, [[146, 452]]),
  road('shore-1', 'main-west', 'lodge', 'highway', 10, [[-112, 330], [-184, 352], [-246, 376]], { speed: 15, major: true }),
  road('lodge-drive', 'lodge', 'lodge-court', 'street', 9, [[-310, 346]]),
  road('shore-2', 'lodge', 'mill', 'highway', 10, [[-370, 356], [-440, 348], [-504, 368]], { speed: 15, major: true }),
  road('mill-drive', 'mill', 'mill-yard', 'dirt', 7, [[-546, 434]]),
  road('shore-3', 'mill', 'west-shore', 'gravel', 8.5, [[-636, 392], [-712, 348], [-770, 268]], { speed: 12 }),
  road('shore-4', 'west-shore', 'springs', 'gravel', 8.5, [[-772, 116], [-752, 40], [-770, -36]], { speed: 12 }),
  road('springs-drive', 'springs', 'springs-park', 'dirt', 7, [[-850, -92]]),
  road('grove-1', 'springs', 'grove-south', 'gravel', 8.5, [[-790, -166], [-730, -232]], { speed: 12 }),
  road('grove-2', 'grove-south', 'grove-north', 'gravel', 7.5, [[-590, -372], [-540, -404], [-516, -452]], { speed: 10 }),
  road('grove-3', 'grove-north', 'birch', 'gravel', 8.5, [[-380, -468], [-300, -426]], { speed: 12 }),
  road('camp-1', 'birch', 'camp', 'dirt', 7, [[-270, -388], [-246, -330], [-296, -306]]),
  road('camp-2', 'camp', 'camp-loop', 'dirt', 6.5, [[-352, -226]]),
  road('camp-3', 'camp', 'bridge-west', 'gravel', 8, [[-240, -214], [-176, -164], [-110, -122]], { speed: 11 }),
  road('birch-1', 'birch', 'gorge-west', 'highway', 10, [[-128, -404], [-46, -424], [40, -456]], { speed: 15 }),
  road('arch', 'gorge-west', 'gorge-east', 'highway', 10, [[214, -424], [300, -414], [386, -404]], { speed: 15, major: true }),
  road('falls-road', 'gorge-east', 'falls-view', 'dirt', 7, [[492, -430], [520, -470]]),
  road('burn-1', 'gorge-east', 'burn', 'highway', 10, [[530, -346], [592, -336]], { speed: 15, major: true }),
  road('burn-2', 'burn', 'east-bend', 'highway', 10, [[676, -244], [650, -176]], { speed: 15, major: true }),
  road('burn-3', 'east-bend', 'east-foot', 'highway', 10, [[548, -56], [476, 12], [438, 104]], { speed: 15, major: true }),
  road('foot-road', 'east-foot', 'main-east', 'highway', 10, [[420, 270], [340, 316]], { speed: 15, major: true }),
  road('covered', 'bridge-west', 'bridge-east', 'gravel', 7.5, [[18, -84], [86, -36]], { speed: 10 }),
  road('fork-lane', 'bridge-east', 'main-mid', 'street', 9, [[138, 60], [128, 160], [98, 246]]),
  // Up the west face of Lookout Ridge: five legs, four hairpins.
  road('switchbacks', 'east-foot', 'lookout', 'highway', 9, [
    [488, 230], [530, 268], [562, 262], [566, 226], [540, 150], [524, 60], [530, 6], [560, -14], [590, 10], [600, 84], [618, 168], [630, 230], [656, 250], [680, 226], [676, 160],
    [662, 84], [656, 20], [664, -38], [692, -56], [716, -34], [722, 0],
  ], { speed: 10 }),
];

// --- The land --------------------------------------------------------------------------------------------------------

/** The valley floor's edge: past it the mountains rise. */
const valley = [
  [180, 640], [120, 560], [-60, 540], [-240, 520], [-420, 560], [-600, 560], [-760, 470], [-900, 430], [-960, 340], [-930, 180], [-940, 0], [-960, -130], [-880, -260],
  [-760, -400], [-600, -540], [-420, -600], [-220, -570], [-60, -560], [120, -560], [280, -600], [420, -640], [560, -640], [680, -560], [780, -420], [812, -260],
  [846, -100], [850, 60], [816, 210], [724, 320], [600, 384], [450, 420], [340, 520], [330, 600], [300, 660],
];
/** Heights the land goes through (x, z, y, how far it holds): the roads', and these. */
const anchors = [
  [-430, -240, 46, 90], [-520, -180, 34, 90], [-100, -280, 54, 90], [60, -300, 66, 80], [20, -200, 46, 80], [250, -120, 46, 90], [330, 40, 47, 90], [240, 180, 40, 90],
  [0, 180, 29, 100], [40, 60, 30, 80], [-60, 240, 25, 60], [420, -220, 74, 80], [540, -230, 84, 70], [-880, 80, 48, 90], [-700, -160, 48, 70], [360, 420, 46, 80], [-150, 470, 36, 90],
  [-430, 460, 34, 100], [-690, 460, 36, 80], [620, -440, 106, 80], [400, -300, 80, 50], [200, -330, 72, 50], [360, -540, 96, 60], [220, -520, 92, 80], [-560, -480, 70, 80], [-300, -520, 74, 80], [0, -520, 82, 80],
  [772, 26, 153, 40], [752, 70, 149, 36], [770, -30, 147, 36], [806, 120, 138, 60], [760, 200, 118, 60], [780, -140, 118, 60], [700, 320, 70, 70],
];
/** Mountains with a shape of their own: x, z, how high above the walls round it, how wide. */
const peaks = [[-120, -1240, 170, 330], [-520, -1130, 90, 260], [340, -1190, 110, 260], [-1240, -420, 110, 300], [-1250, 60, 90, 240], [1210, -520, 120, 320], [1230, 220, 100, 300], [760, 900, 80, 260], [-560, 1100, 100, 320], [-1080, 820, 90, 260], [60, 1180, 70, 220]];

/** The way in from Northridge, straight and level past the map's edge: both maps have the same 300 m (`travel/stretch.ts`). */
const WAY_IN = [[318, 1392], [318, 1010], [318, 960], [312, 914], [300, 868]], WAY_IN_Y = 76;
const roadLines = E.map((e) => ({ e, line: curve([N[e.a], ...(e.via ?? []), N[e.b]].map((p) => [p[0], p[1]]), 10) }));
/** Each road's asked heights: straight between its ends, the switchbacks by the length climbed. */
for (const r of roadLines) {
  r.ends = [N[r.e.a][2], N[r.e.b][2]];
  if (/^(pass|arch)/.test(r.e.id)) continue;
  const reach = r.e.id === 'switchbacks' ? 24 : 55;
  r.line.forEach(([x, z], i) => { if (i % (r.e.id === 'switchbacks' ? 2 : 4) === 0) anchors.push([x, z, mix(...r.ends, ease(i / (r.line.length - 1)) * 0.25 + (i / (r.line.length - 1)) * 0.75), reach]); });
}

function floorAt(x, z) {
  let sum = 0, w = 0;
  for (const [ax, az, y, r] of anchors) { const d2 = ((x - ax) ** 2 + (z - az) ** 2) / (r * r), k = 1 / (0.04 + d2 * d2); sum += y * k; w += k; }
  return sum / w;
}
function landAt(x, z) {
  const out = outOf(valley, x, z);
  let h = floorAt(clamp(x, -960, 800), clamp(z, -640, 700));
  // The floor rolls.
  h += (fbm(x / 120, z / 120) - 0.5) * 16;
  // The walls: steep from the first, broken into ribs and gullies, and high.
  if (out > -30) {
    const d = out + 30, wx = x + (noise(x / 210, z / 210) - 0.5) * 150, wz = z + (noise(x / 210 + 40, z / 210) - 0.5) * 150;
    const rib = ridged(wx / 520 + 3, wz / 520), rise = 84 * ease(d / 280) + 70 * ease((d - 140) / 460);
    h += rise * (0.42 + rib * 1.05) + (fbm(x / 60, z / 60) - 0.5) * 20 * ease(d / 120);
    for (const [px, pz, up, r] of peaks) { const k = Math.hypot(wx - px, wz - pz) / r; if (k < 1.5) h += up * Math.exp(-k * k * 2.4) * (0.55 + 0.75 * rib); }
  }
  // The spur the pass goes under.
  const spur = Math.exp(-(((z - 772) / 56) ** 2)) * 44 + Math.exp(-(((z - 830) / 50) ** 2)) * 10;
  h += spur * ease((420 - Math.abs(x - 285)) / 300);
  // The road down from the pass runs in its own small valley.
  for (const id of ['pass-tunnel', 'pass-down', 'pass-road']) {
    const r = roadLines.find((q) => q.e.id === id), n = toLine(r.line, x, z);
    if (n.d > 150) continue;
    const want = mix(r.ends[0], r.ends[1], n.s / n.length) + Math.max(0, n.d - 16) * 0.42 + (id === 'pass-road' ? spur : 0);
    h = mix(h, Math.min(h, want), 1 - ease((n.d - 60) / 90));
  }
  const way = toLine(WAY_IN, x, z);
  if (way.d < 190) h = mix(h, Math.min(h, WAY_IN_Y + Math.max(0, way.d - 20) * 0.42), 1 - ease((way.d - 80) / 110));
  // The gorge's rims, level where the bridge springs from.
  for (const r of water) {
    const n = riverAt(r, x, z), gorge = r === water[0] ? ease((n.y - 33) / 12) * (1 - ease((n.y - 104) / 8)) : 0;
    const bed = n.y - 1.6;
    // Banks of a hand's height in the valley; in the gorge walls to the rim.
    // Past the trestle the outlet opens gently into a wide mountain valley instead of carving a vertical cliff wall.
    const wideOut = r === water[1] ? ease((-820 - x) / 340) * 210 + (noise(x / 180, z / 180) - 0.5) * 40 * ease((-820 - x) / 260) : 0;
    const reach = mix(46, 26, gorge) + wideOut, off = Math.max(0, n.d - n.half - 1);
    if (off < reach) h = mix(bed + Math.min(1, off / 3) * 2.2, h, gorge ? ease(off / reach) ** mix(1, 0.75, gorge) : ease(off / reach));
    // Never dammed: the land by a river stays over it.
    if (n.d < 80 && n.d > n.half + 4) h = Math.max(h, n.y + 0.9);
  }
  // Mirror Lake lies level in its basin, its shores gentle.
  const shore = outOf(lake, x, z);
  if (shore < 70) h = shore < 6 ? LAKE + Math.max(0, shore) * 0.1 : mix(LAKE + 0.6 + (shore - 6) * 0.05, Math.max(h, LAKE + 1), ease((shore - 6) / 64));
  return h;
}

const cell = 16, half = 1392, cols = (half * 2) / cell + 1;
const heights = [];
for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) heights.push(Math.round(landAt(-half + c * cell, -half + r * cell) * 10));

const spans = [
  { id: 'pass-tunnel', from: [294, 826], to: [274, 724], width: 15, y: [73, 63] },
  { id: 'arch-bridge', from: [262, -418.6], to: [398, -401], width: 21 },
  { id: 'covered-bridge', from: [32.5, -76.5], to: [72.5, -45], width: 18 },
  { id: 'trestle', from: [-836, 288], to: [-764, 372], width: 14 },
];

// --- Surfaces --------------------------------------------------------------------------------------------------------

const ribbon = (r, from = 0, to = 1) => {
  const line = r.line.slice(Math.floor(from * (r.line.length - 1)), Math.ceil(to * (r.line.length - 1)) + 1), left = [], right = [];
  line.forEach(([x, z], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = riverAt(r, x, z).half * (0.9 + 0.2 * noise(i / 3, 7));
    left.push([round(x - ((b[1] - a[1]) / l) * w), round(z + ((b[0] - a[0]) / l) * w)]);
    right.push([round(x + ((b[1] - a[1]) / l) * w), round(z - ((b[0] - a[0]) / l) * w)]);
  });
  return [...left, ...right.reverse()];
};
const grove = blob(-528, -424, 150, 118, 0.08, 28, 1.4), birchWood = blob(-86, -352, 190, 92, 0.1, 30, 2.2), burnt = blob(664, -318, 128, 158, 0.12, 28, 0.7);
/** Footpaths, 2.6 m wide. The ids matter: `trailLines` finds them by it, for the hikers and to keep the trees off. */
const trail = (id, points) => {
  const line = curve(points, 11), left = [], right = [];
  line.forEach(([x, z], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    left.push([round(x + nx * 1.3), round(z + nz * 1.3)]);
    right.push([round(x - nx * 1.3), round(z - nz * 1.3)]);
  });
  return { id: `trail-${id}`, kind: 'dirt', poly: [...left, ...right.reverse()] };
};
const trails = [
  trail('west-shore', [[-352, 268], [-400, 256], [-468, 276], [-545, 266], [-600, 236]]),
  trail('east-shore', [[-262, 254], [-216, 218], [-160, 172], [-134, 128], [-108, 92]]),
  trail('birches', [[-194, -412], [-150, -384], [-96, -352], [-34, -344], [26, -362]]),
  trail('old-grove', [[-618, -304], [-572, -322], [-512, -350], [-474, -396], [-462, -444]]),
  trail('camp', [[-382, -172], [-386, -140], [-376, -108]]),
  trail('meadow', [[24, 290], [18, 244], [44, 190], [74, 132], [108, 84]]),
  trail('falls', [[535, -550], [518, -566], [498, -600]]),
  trail('ridge', [[758, 44], [776, 72], [784, 108]]),
];
const surfaces = [
  { id: 'land', kind: 'land', poly: [[-990, -990], [990, -990], [990, 990], [-990, 990]] },
  { id: 'range-n', kind: 'mountain', poly: [[-1390, -1390], [1390, -1390], [1390, -990], [-1390, -990]] },
  { id: 'range-s', kind: 'mountain', poly: [[-1390, 990], [1390, 990], [1390, 1390], [-1390, 1390]] },
  { id: 'range-w', kind: 'mountain', poly: [[-1390, -990], [-990, -990], [-990, 990], [-1390, 990]] },
  { id: 'range-e', kind: 'mountain', poly: [[990, -990], [1390, -990], [1390, 990], [990, 990]] },
  { id: 'lake', kind: 'water', poly: lake.map(([x, z]) => [round(x), round(z)]) },
  { id: 'silver-fork', kind: 'water', poly: ribbon(water[0]) },
  { id: 'outlet', kind: 'water', poly: ribbon(water[1], 0, 0.62) },
  { id: 'village', kind: 'meadow', poly: blob(90, 370, 190, 120, 0.06, 24, 0.4) },
  { id: 'elk-meadow', kind: 'meadow', poly: blob(40, 170, 96, 82, 0.12, 22, 3.1) },
  { id: 'east-meadow', kind: 'meadow', poly: blob(300, 60, 112, 118, 0.12, 24, 5.2) },
  { id: 'camp-ground', kind: 'meadow', poly: blob(-372, -190, 76, 44, 0.1, 20, 1.1) },
  { id: 'lodge-lawn', kind: 'meadow', poly: blob(-322, 306, 96, 46, 0.08, 20, 2.4) },
  { id: 'springs-ground', kind: 'gravel', poly: blob(-908, -92, 50, 44, 0.14, 18, 0.2) },
  { id: 'mill-ground', kind: 'dirt', poly: blob(-520, 484, 74, 42, 0.1, 18, 4.1) },
  { id: 'falls-ground', kind: 'gravel', poly: blob(556, -532, 27, 24, 0.1, 14, 1.9) },
  { id: 'lookout-ground', kind: 'gravel', poly: blob(750, 18, 30, 26, 0.08, 14, 2.9) },
  { id: 'burnt', kind: 'dirt', poly: burnt },
  { id: 'old-growth', kind: 'woods', poly: grove },
  { id: 'birch-wood', kind: 'woods', poly: birchWood },
  { id: 'larch-east', kind: 'woods', poly: blob(420, 80, 78, 150, 0.1, 22, 6.3) },
  { id: 'maple-shore', kind: 'woods', poly: blob(-190, 280, 82, 52, 0.12, 20, 2.7) },
  { id: 'aspen-west', kind: 'woods', poly: blob(-846, 40, 60, 96, 0.12, 20, 1.6) },
  ...trails,
];

// --- Buildings -------------------------------------------------------------------------------------------------------

const lots = [], pads = [], props = [], parking = [], payphones = [];
const lot = (kind, x, z, rot, w, d, h, more = {}) => { lots.push({ id: `L${lots.length}`, kind, x: round(x, 2), z: round(z, 2), rot: round(rot, 4), w: round(w, 2), d: round(d, 2), h: round(h, 2), wall: Math.floor(rand() * 11), roof: Math.floor(rand() * 7), ...more, seed: round(rand(), 4) }); return lots.at(-1); };
const prop = (kind, x, z, heading = 0, more = {}) => props.push({ kind, x: round(x, 2), z: round(z, 2), heading: round(heading, 4), ...more });
const pad = (x, z, rot, w, d, bays = false) => pads.push({ x: round(x, 2), z: round(z, 2), rot: round(rot, 4), w, d, bays });
/** Beside a road: a point `s` (0..1) along it, `out` m to its right (left when negative), and the heading that faces it. */
function beside(id, s, out) {
  const r = roadLines.find((q) => q.e.id === id), L = toLine(r.line, ...r.line.at(-1)).length;
  let run = 0;
  for (let i = 0; i + 1 < r.line.length; i++) {
    const [ax, az] = r.line[i], [bx, bz] = r.line[i + 1], l = Math.hypot(bx - ax, bz - az);
    if (run + l >= s * L || i + 2 === r.line.length) {
      const t = (s * L - run) / l, tx = (bx - ax) / l, tz = (bz - az) / l;
      return { x: ax + (bx - ax) * t - tz * out, z: az + (bz - az) * t + tx * out, along: Math.atan2(tx, tz), face: Math.atan2(tz * Math.sign(out), -tx * Math.sign(out)) };
    }
    run += l;
  }
}
const S = Math.PI, W = -Math.PI / 2, EAST = Math.PI / 2;

// Main Street: shops to the north (facing south, rot 0) and the south (facing north).
const north = (x, w, d, h, sign, kind = 'shop', more = {}) => lot(kind, x, 326 + (x - 92) * -0.035 - 7 - 5.2 - d / 2, 0, w, d, h, { ...(sign ? { sign } : {}), ...more });
const south = (x, w, d, h, sign, kind = 'shop', more = {}) => lot(kind, x, 326 + (x - 92) * -0.035 + 7 + 5.2 + d / 2, S, w, d, h, { ...(sign ? { sign } : {}), ...more });
north(70, 15, 13, 5.6, 'GENERAL STORE'); north(50, 13, 12, 5.1, 'TIMBER DINER'); north(29, 14, 13, 5.8, 'OUTFITTERS'); north(8, 12, 12, 5, 'BAKERY'); north(-13, 13, 12, 5.4, 'TRADING POST');
south(66, 14, 13, 5.5, 'STUMP BAR'); south(45, 13, 12, 5.2, 'HARDWARE'); south(24, 13, 13, 6); south(-16, 14, 12, 5.3);
north(128, 13, 13, 5.4); north(149, 14, 12, 5.8, 'RIDGE GAS'); south(196, 14, 12, 5.2);
// The ranger station, with its yard; the clinic.
const police = lot('police', 128, 326 - 1.3 + 7 + 5.2 + 13 + 6.5, S, 17, 12.5, 5.2, { wall: 9, roof: 6, sign: 'POLICE' });
pad(128, 326 - 1.3 + 7 + 5.2 + 6.4, S, 21, 13, true);
const hospital = lot('hospital', 2, 326 + 3 + 7 + 5.2 + 13 + 7, S, 18, 13, 6, { wall: 9, roof: 4, sign: 'HOSPITAL' });
pad(2, 326 + 3 + 7 + 5.2 + 6.4, S, 22, 13, true);
// The gas station's canopy and pumps, before RIDGE GAS.
prop('gas_canopy', 176, 306, EAST); prop('gas_pump', 176, 303.6, 0); prop('gas_pump', 176, 308.4, 0); pad(176, 308, 0, 16, 16);
// The motel on the way in, round its court.
lot('motel', 168, 520, EAST, 38, 9.5, 6.2, { sign: 'MOTOR LODGE', wall: 3, roof: 2 });
pad(186, 520, EAST, 36, 18, true);
lot('motel', 158, 486, 0, 26, 9, 3.6, { wall: 3, roof: 2 });
// Houses on the back streets, and cabins in the trees.
for (const [id, s, out, w, d] of [['back-1', 0.62, 14, 9, 8], ['back-2', 0.18, 15, 10, 8], ['back-2', 0.42, 16, 9, 9], ['back-2', 0.66, 15, 10, 8], ['back-2', 0.86, 16, 9, 8], ['back-2', 0.3, -15, 9, 8], ['back-2', 0.6, -16, 10, 8], ['back-3', 0.45, 14, 9, 8], ['back-4', 0.3, 15, 10, 8], ['back-4', 0.62, 15, 9, 8],
  ['foot-road', 0.72, 19, 10, 8], ['foot-road', 0.5, -19, 9, 8], ['shore-1', 0.2, 19, 10, 8], ['shore-1', 0.42, 20, 9, 8], ['fork-lane', 0.82, 15, 9, 8], ['fork-lane', 0.7, -15, 9, 8]]) {
  const p = beside(id, s, out);
  lot('house', p.x, p.z, p.face, w + rand() * 1.5, d + rand(), 3.4 + rand() * 0.8);
  const box = beside(id, s, out > 0 ? 7 : -7);
  prop('mailbox_rural', box.x, box.z, box.face);
}
/** Level ground for what the park's kit stands there (`parkLayout.ts`); the pads are for cars. */
const yards = [
  [-326, 293, 0, 52, 32], [-388, 294, 0.3, 8, 9], [-406, 304, 0.55, 8, 9], [-248, 304, -0.35, 8, 9], [-231, 318, -0.6, 8, 9], // the lodge and its cabins
  [-381, -213, 0.2, 7, 9], [-415, -168, 1.5, 7, 9], [-352, -138, 2.8, 7, 9], [-332, -178, -1.7, 7, 9], [202.2, 545, 0, 9, 5], // the campers, the motel's sign
  [-520, 492, 0, 44, 20], [752, 14, 0, 14, 14], [-770, -392, 0.5, 9, 9], [-913, -96, 0, 26, 28], // the mill, the lookout, the hermit's, the springs
].map(([x, z, rot, w, d]) => ({ x, z, rot, w, d }));
pad(-318, 330, 0, 40, 17, true);
pad(750, 38, 0, 24, 10, true);
pad(562, -512, 0, 22, 12, true);
pad(-884, -56, 0, 24, 12, true);

// --- Props -----------------------------------------------------------------------------------------------------------

for (const [id, s, side] of [['main-1', 0.12, 1], ['main-1', 0.4, -1], ['main-1', 0.66, 1], ['main-1', 0.9, -1], ['main-2', 0.12, 1], ['main-2', 0.36, -1], ['main-2', 0.6, 1], ['main-2', 0.85, -1], ['back-1', 0.5, 1], ['back-2', 0.12, 1], ['back-2', 0.5, 1], ['back-2', 0.88, 1], ['back-4', 0.5, 1], ['village-road', 0.3, 1], ['village-road', 0.75, -1], ['pass-down', 0.8, 1], ['shore-1', 0.1, 1], ['lodge-drive', 0.35, 1], ['lodge-drive', 0.9, -1]]) {
  const r = E.find((e) => e.id === id), p = beside(id, s, side * (r.width / 2 + 1.1));
  prop('streetlamp', p.x, p.z, p.face);
}
for (const [x, z, h] of [[88, 316, 0], [36, 318.6, 0], [14, 319.6, 0], [58, 337, S], [30, 338, S], [-6, 339, S]]) prop('bench', x, z, h);
for (const [x, z] of [[61, 317.5], [18, 319], [-24, 341], [120, 334]]) prop('bear_bin', x, z, 0);
prop('chainsaw_bear', 79, 316.4, 0); prop('chainsaw_bear', -290, 334, S); prop('carving_shop_sign', 36, 344, S);
prop('welcome_sign', 226, 606, Math.atan2(0.42, 1)); prop('welcome_sign', -62, 322, W);
prop('mailbox_row', 108, 436, 0);
// The campground: pitches round the loop, each with its fire.
const pitches = [[-346, -198, 0.4], [-368, -204, 0], [-392, -198, -0.5], [-404, -180, -1.4], [-392, -160, -2.4], [-366, -148, 3.1], [-340, -156, 2.4]];
pitches.forEach(([x, z, h], i) => {
  prop('tent', x, z, h, { scale: 1 });
  const dx = Math.sin(h), dz = Math.cos(h);
  prop('campfire', x + dx * 5.2, z + dz * 5.2, 0);
  if (i % 2 === 0) prop('picnic_table', x + dx * 4 + dz * 4.6, z + dz * 4 - dx * 4.6, h + 1.2);
});
prop('outhouse', -326, -190, 0.6); prop('bear_bin', -330, -186, 0.6); prop('bear_bin', -330, -204, 0.2);
for (const [x, z, h] of [[-338, -218, 0.9], [-330, -172, 2.2], [-414, -196, 1.9]]) prop('wood_sign', x, z, h);
// Picnics by the water, at the falls and the springs.
for (const [x, z, h] of [[-262, 262, 0.4], [-226, 246, 1], [-396, 268, 0.1], [538, -520, 1], [544, -534, 0.3], [-874, -84, 0.8], [-882, -112, 0.2], [736, 34, 0.4]]) prop('picnic_table', x, z, h);
prop('campfire', -292, 268, 0); prop('campfire', -270, 276, 0);
// The mill and its leavings.
prop('wigwam_burner', -472, 500, 0); for (const [x, z, h] of [[-486, 474, 0.2], [-560, 476, 0.4], [-572, 500, 1.4]]) prop('log_deck', x, z, h);
for (const [x, z, h] of [[-500, 512, 0], [-536, 516, 0.1], [-548, 512, 0.2]]) prop('lumber_stack', x, z, h);
for (let i = 0; i < 16; i++) prop('stump_cut', -520 + (rand() - 0.5) * 170, 540 + rand() * 40, rand() * 6);
prop('car_wreck', -588, 478, 0.7); prop('car_wreck', -466, 480, 2.1); prop('log_pile', -300, 330, 0); prop('log_pile', -760, -384, 0.4); prop('log_pile', 60, 300, 0);
// Signs where the roads part.
for (const [id, s, out, kind] of [['pass-down', 0.4, 8, 'wood_sign'], ['shore-1', 0.92, 8, 'wood_sign'], ['shore-2', 0.94, 8, 'wood_sign'], ['shore-4', 0.94, 7, 'wood_sign'], ['grove-2', 0.05, 7, 'wood_sign'], ['grove-3', 0.94, 7, 'wood_sign'], ['arch', 0.08, 8, 'wood_sign'], ['foot-road', 0.06, 8, 'wood_sign'],
  ['shore-1', 0.6, 8, 'deer_sign'], ['burn-3', 0.4, 8, 'deer_sign'], ['burn-1', 0.7, 8, 'deer_sign'], ['fork-lane', 0.4, 7, 'deer_sign'], ['birch-1', 0.5, 8, 'deer_sign'], ['shore-4', 0.4, 7, 'deer_sign']]) {
  const p = beside(id, s, out);
  prop(kind, p.x, p.z, p.along + (out > 0 ? Math.PI : 0));
}
// Rails on the outside of the bends and along the drops; split rails round the meadows.
const rails = (id, s0, s1, side, kind = 'guard_rail', gap = 1.3) => {
  const r = roadLines.find((q) => q.e.id === id), L = toLine(r.line, ...r.line.at(-1)).length, n = Math.floor((L * (s1 - s0)) / 4);
  for (let i = 0; i < n; i++) { const p = beside(id, s0 + ((s1 - s0) * (i + 0.5)) / n, side * (r.e.width / 2 + gap)); prop(kind, p.x, p.z, p.along + EAST); }
};
rails('switchbacks', 0.1, 0.2, -1); rails('switchbacks', 0.33, 0.43, 1); rails('switchbacks', 0.55, 0.65, -1); rails('switchbacks', 0.8, 0.9, 1); rails('switchbacks', 0.44, 0.54, -1); rails('switchbacks', 0.66, 0.79, 1);
rails('arch', 0.05, 0.34, 1); rails('arch', 0.05, 0.34, -1); rails('arch', 0.86, 0.97, 1); rails('arch', 0.86, 0.97, -1); rails('burn-2', 0.3, 0.7, 1); rails('pass-road', 0.62, 0.95, 1); rails('shore-1', 0.62, 0.8, 1);
rails('fork-lane', 0.3, 0.62, 1, 'split_rail_fence', 1.6); rails('fork-lane', 0.12, 0.5, -1, 'split_rail_fence', 1.6); rails('foot-road', 0.15, 0.42, 1, 'split_rail_fence', 1.8); rails('lodge-drive', 0.1, 0.8, 1, 'split_rail_fence', 1.4); rails('camp-3', 0.02, 0.2, 1, 'split_rail_fence', 1.6);
// Rocks that came down.
for (const [x, z, k] of [[540, -544, 'rock_cluster'], [574, -546, 'boulder_l'], [-930, -112, 'rock_cluster'], [-934, -72, 'boulder_l'], [766, 2, 'rock_cluster'], [244, 690, 'rock_cluster'], [300, 690, 'boulder_l'], [100, -470, 'boulder_l'], [-206, -470, 'rock_cluster']]) prop(k, x, z, rand() * 6);

// --- Cars, places, what there is to do -------------------------------------------------------------------------------

for (const [x, z, h, a] of [[120.5, 341, S, 'police'], [-300, 330, 0, 'van'], [-312, 330, 0, 'sedan'], [-336, 330, 0, 'pickup'], [186, 508, W, 'sedan'], [186, 530, W, 'pickup'], [-356, -214, 0.6, 'van'], [-412, -166, 1.9, 'van'], [-341, -148, 2.6, 'pickup'], [748, 38, 0, 'pickup'], [560, -512, 0, 'van'], [-884, -56, 0, 'sedan'], [-552, 450, 0.3, 'pickup'], [22, 453, 1.7, 'pickup'], [-90, 354, 1.4, 'sedan'], [-770, -376, 0.3, 'pickup']]) parking.push({ x, z, heading: round(h, 4), archetype: a });
const phone = (id, at, s, out) => { const p = beside(at, s, out); payphones.push({ id, x: round(p.x), z: round(p.z), snap: 'pavement' }); };
phone('phone-diner', 'main-2', 0.3, 9); phone('phone-motel', 'back-4', 0.92, 7); phone('phone-lodge', 'lodge-drive', 0.8, 6.5); phone('phone-camp', 'camp-3', 0.05, 7); phone('phone-falls', 'falls-road', 0.86, 6); phone('phone-springs', 'springs-drive', 0.5, 6);

const at = (id, s, out = 0) => { const p = beside(id, s, out); return [round(p.x), round(p.z)]; };
const legs = (ids) => ids.map(([id, s, out]) => at(id, s, out));
const content = {
  places: [
    { id: 'safehouse', x: 92, z: 440, snap: 'pavement', role: 'safehouse' },
    { id: 'yard', x: -520, z: 470, snap: 'kerb', role: 'yard' },
    { id: 'lodge', x: -318, z: 322, snap: 'pavement' },
    { id: 'lookout', x: 740, z: 32, snap: 'pavement' },
  ],
  payphones,
  frenzies: [
    { id: 'fz-main', x: 56, z: 334, snap: 'pavement', goal: 'knockdown', target: 8, seconds: 60, gift: 'smg' },
    { id: 'fz-mill', x: -548, z: 440, snap: 'pavement', goal: 'wreck', target: 4, seconds: 90, gift: 'rocket' },
    { id: 'fz-pass', x: 270, z: 650, snap: 'pavement', goal: 'wreck', target: 5, seconds: 90, gift: 'shotgun' },
  ],
  packages: [[-398, 262], [-520, 430], [-874, -120], [-528, -420], [-424, -206], [-100, -330], [560, -540], [700, -350], [764, 22], [40, 190], [300, 90], [-742, 330], [-760, -376], [40, -30], [180, 560], [-60, 252], [-300, -90], [430, -330], [606, 40], [250, 716]].map(([x, z]) => ({ x, z })),
  races: [
    { id: 'race-switchbacks', name: 'SWITCHBACK SPRINT', points: legs([['foot-road', 0.1], ['switchbacks', 0.09], ['switchbacks', 0.2], ['switchbacks', 0.32], ['switchbacks', 0.43], ['switchbacks', 0.55], ['switchbacks', 0.66], ['switchbacks', 0.78], ['switchbacks', 0.9], ['switchbacks', 0.985]]) },
    { id: 'race-lake', name: 'ROUND MIRROR LAKE', points: legs([['shore-1', 0.1], ['shore-1', 0.9], ['shore-2', 0.6], ['shore-3', 0.4], ['shore-4', 0.1], ['shore-4', 0.9], ['grove-1', 0.6], ['grove-2', 0.5], ['grove-3', 0.5], ['camp-1', 0.6], ['camp-3', 0.5], ['covered', 0.5], ['fork-lane', 0.5], ['main-2', 0.2]]) },
    { id: 'race-pass', name: 'DOWN THE PASS', points: legs([['pass-tunnel', 0.55], ['pass-road', 0.5], ['pass-down', 0.5], ['village-road', 0.5], ['main-1', 0.5]]) },
  ],
  gangs: [],
  arcs: [{ id: 'main', name: 'Odd Jobs' }],
  jobs: [
    {
      id: 'np1-kettle', title: 'WATCHED KETTLE', arc: 'main', phone: 'phone-diner', reward: 600,
      intro: [
        { who: 'WINIFRED', text: 'Winifred, up in the lookout. Eleven years, one stove, no neighbours. I recommend it.' },
        { who: 'WINIFRED', text: 'The supply man left my box at the diner and himself in the bar. I have tea for one more day.' },
        { who: 'WINIFRED', text: 'Borrow a pickup and bring it up the switchbacks. In one piece, dear. The box, I mean.' },
      ],
      outro: [{ who: 'WINIFRED', text: 'Tea, biscuits and only one hoofprint. Look at that view. Now go away, I have a forest to watch.' }],
      steps: [
        { kind: 'enter', archetype: 'pickup', text: 'BORROW A PICKUP' },
        { kind: 'goto', x: 50, z: 334, snap: 'kerb', r: 9, inCar: true, text: 'COLLECT THE BOX AT THE DINER', timer: 180 },
        { kind: 'deliver', at: 'lookout', r: 12, archetype: 'pickup', minHealth: 0.55, text: 'TAKE IT UP TO THE LOOKOUT', timer: 210 },
      ],
    },
    {
      id: 'np2-canoes', title: 'UP THE CREEK', arc: 'main', phone: 'phone-lodge', reward: 750,
      intro: [
        { who: 'WINIFRED', text: 'I can see the lodge from here. I can see their canoes from here. I can see them where they should not be.' },
        { who: 'WINIFRED', text: 'Some lads took the paddles for a lark. Four of them, scattered round the lake. Paddles, not lads.' },
        { who: 'WINIFRED', text: 'Fetch them in before the wedding party finds out it is going in circles.' },
      ],
      outro: [{ who: 'WINIFRED', text: 'Four paddles, dry. The bride waved at me. She was waving at a moose, but I took it.' }],
      steps: [
        { kind: 'collect', points: [at('shore-2', 0.4, 9), at('shore-4', 0.35, 9), [-372, -128], at('covered', 0.08, 8)], text: 'FIND THE 4 PADDLES', timer: 330 },
        { kind: 'goto', at: 'lodge', r: 9, text: 'BRING THEM TO THE LODGE', timer: 180 },
      ],
    },
    {
      id: 'np3-smoke', title: 'WHERE THERE IS SMOKE', arc: 'main', phone: 'phone-falls', reward: 1100,
      intro: [
        { who: 'WINIFRED', text: 'Smoke by the old mill, dear. Not campfire smoke. The kind with an insurance form in it.' },
        { who: 'WINIFRED', text: 'Two men and a can of petrol. The mill is a ruin, but it is our ruin.' },
        { who: 'WINIFRED', text: 'See them off. Then lose whoever comes about the noise. I saw nothing. I see everything.' },
      ],
      outro: [{ who: 'WINIFRED', text: 'Still standing, still derelict. Lovely. I have put you in the log book, under weather.' }],
      steps: [
        {
          kind: 'knockOutAll', tags: ['torch1', 'torch2'], text: 'STOP THE FIRESTARTERS AT THE MILL', timer: 300,
          start: [
            { do: 'spawnPed', x: -532, z: 462, snap: 'pavement', tag: 'torch1', shirt: '#b3352b', hostile: true, body: 'ped_stocky' },
            { do: 'spawnPed', x: -540, z: 452, snap: 'pavement', tag: 'torch2', shirt: '#d47a2a', hostile: true, body: 'ped_slim' },
          ],
        },
        { kind: 'loseHeat', text: 'LOSE THE HEAT', start: [{ do: 'wanted', stars: 2 }] },
        { kind: 'goto', at: 'safehouse', r: 9, text: 'BACK TO THE CABIN', timer: 240 },
      ],
    },
  ],
};

const px = police.x, hx = hospital.x, yardZ = 326 - 1.3 + 7 + 5.2 + 5, clinicZ = 326 + 3 + 7 + 5.2 + 5;
const map = {
  format: JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/northridge.json', import.meta.url), 'utf8')).format,
  version: 1,
  id: 'northpass',
  name: 'Northpass',
  author: 'Curbside',
  seed: 5309,
  surfaces,
  areas: [
    ['village', 'MAIN STREET', 'oldtown', [[-150, 180], [440, 180], [440, 600], [-150, 600]]],
    ['pass', 'THE PASS', 'arts', [[-150, 600], [1390, 600], [1390, 1390], [-150, 1390]]],
    ['lodge', 'LODGE SHORE', 'residential', [[-470, 200], [-150, 200], [-150, 1390], [-470, 1390]]],
    ['mill', 'EAGLE CREEK', 'industrial', [[-1390, 200], [-470, 200], [-470, 1390], [-1390, 1390]]],
    ['lake', 'MIRROR LAKE', 'residential', [[-710, -200], [-60, -200], [-60, 200], [-710, 200]]],
    ['springs', 'SULPHUR FLATS', 'arts', [[-1390, -210], [-710, -210], [-710, 200], [-1390, 200]]],
    ['grove', 'THE OLD GROVE', 'residential', [[-1390, -1390], [-330, -1390], [-330, -200], [-1390, -200]]],
    ['birch', 'BIRCH FLATS', 'residential', [[-330, -1390], [180, -1390], [180, -200], [-330, -200]]],
    ['gorge', 'SILVER GORGE', 'arts', [[180, -1390], [1390, -1390], [1390, -160], [180, -160]]],
    ['ridge', 'LOOKOUT RIDGE', 'residential', [[-60, -200], [1390, -200], [1390, 600], [-60, 600]]],
  ].map(([id, name, style, poly]) => ({ id, name, style, poly })),
  roads: {
    nodes: Object.entries(N).map(([id, [x, z, , more]]) => ({ id, x, z, ...more })),
    edges: E,
  },
  lots, pads, piers: [], boats: [], slips: [], props, fountains: [], sprinklers: [], parking,
  places: {
    spawn: { x: 108, z: 330, heading: round(W, 4) },
    police: { x: px, z: round(yardZ - 6), heading: round(S, 4), bays: [-4.2, 0, 4.2].map((o) => ({ x: round(px + o), z: round(yardZ), heading: round(S, 4) })) },
    hospital: { x: hx, z: round(clinicZ - 6), heading: round(S, 4), bays: [-3, 3].map((o) => ({ x: round(hx + o), z: round(clinicZ), heading: round(S, 4) })), bayX: hx, bayZ: round(clinicZ + 6) },
    sprays: [{ x: 170, z: 300, heading: 0 }],
  },
  terrain: { cell, minX: -half, minZ: -half, cols, rows: cols, spans, yards, heights },
  content,
};
const text = JSON.stringify(map);
if (process.argv.includes('--check')) {
  const same = readFileSync(OUT, 'utf8').trim() === text;
  console.log(same ? 'northpass.json is what this script writes.' : 'northpass.json differs from what this script writes (edited in the Studio since?).');
  process.exit(same ? 0 : 1);
}
writeFileSync(OUT, `${text}\n`);
console.log(`northpass.json: ${E.length} roads, ${lots.length} lots, ${props.length} props, ${(text.length / 1024).toFixed(0)} KB, land ${Math.min(...heights) / 10} to ${Math.max(...heights) / 10} m`);
