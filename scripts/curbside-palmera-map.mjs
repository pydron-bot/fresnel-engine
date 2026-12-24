/**
 * Writes Palmera's map (`examples/public/assets/curbside/maps/palmera.json`): its land, roads, buildings, props and
 * activities. The file is what the game and the Studio read. Run it again only to lay the town out anew: it replaces
 * what was changed in the Studio since.
 *
 *   node scripts/curbside-palmera-map.mjs [--check]     (--check: say whether the file is what this writes)
 *
 * x runs east, z south, heights are metres above the sea. The ocean and its beach lie west, where the sun sets; Ocean
 * Parade runs along them, Coral and Palm Avenue behind it, then the canals, Bay Drive and the marina on the bay. The
 * hill stands to the south with Vista Drive up its face and the Corniche round its foot. The Skyway comes over the
 * water from Port Sterling, touches the north point and leaves for Low Key.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = new URL('../examples/public/assets/curbside/maps/palmera.json', import.meta.url);
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const mix = (a, b, t) => a + (b - a) * t;
let seed = 20261107;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const N_ = Math.PI, S_ = 0, W_ = -Math.PI / 2, E_ = Math.PI / 2; // what faces north, south, west, east

/** Nearest point on a line of points: distance, how far along (m), its length, which side. */
function toLine(line, x, z) {
  let best = Infinity, at = 0, run = 0, side = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], l = Math.hypot(bx - ax, bz - az) || 1e-6;
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l));
    const d = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (d < best) { best = d; at = run + t * l; side = Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax)); }
    run += l;
  }
  return { d: best, s: at, length: run, side };
}
/** A smooth curve through points, a point every `step` m. */
function curve(pts, step = 10) {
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
/** Metres inside a polygon (negative outside). */
const into = (poly, x, z) => { const { d } = toLine([...poly, poly[0]], x, z); return inside(poly, x, z) ? d : -d; };
const pts = (list) => list.map(([x, z]) => [round(x), round(z)]);
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

// --- The shore -------------------------------------------------------------------------------------------------------

/** Street level over the sea. */
const T = 1.6;
/** The waterline and the back of the beach at z. */
const waterline = (z) => -322 + 9 * Math.sin((z + 90) / 120) + 5 * Math.sin((z - 40) / 47);
const beachBack = (z) => -236 + 2.5 * Math.sin(z / 31);
/** The bay's quay, east. */
const BAY = 264;
const west = [];
for (let z = 330; z >= -455; z -= 15) west.push([waterline(z), z]);
const land = [
  ...west,
  // The north point, where the Skyway touches down.
  ...curve([[-292, -482], [-238, -506], [-176, -530], [-128, -572], [-64, -592], [4, -580], [52, -548], [104, -514], [168, -486], [226, -462]], 14),
  [BAY, -440], [BAY, 306],
  // Round the hill: rock, and the sea under it.
  ...curve([[276, 330], [296, 400], [300, 486], [276, 580], [210, 664], [96, 712], [-40, 724], [-168, 704], [-268, 640], [-326, 552], [-342, 460], [-326, 380], [waterline(330) - 2, 344]], 16),
];
/** The canals: one loop off the bay behind Palm Avenue, and a short cut through its middle. */
const CANAL = { x0: 104, x1: 129, n0: -264, n1: -240, s0: 230, s1: 254, m0: -13, m1: 11 };
const canal = [[CANAL.x0, CANAL.n0], [BAY + 20, CANAL.n0], [BAY + 20, CANAL.n1], [CANAL.x1, CANAL.n1], [CANAL.x1, CANAL.s0], [BAY + 20, CANAL.s0], [BAY + 20, CANAL.s1], [CANAL.x0, CANAL.s1]];
const shortcut = rect(CANAL.x1 - 4, CANAL.m0, BAY + 20, CANAL.m1);
const beach = [
  ...west.map(([x, z]) => [x - 14, z]), [-300, -486], [-262, -470],
  ...Array.from({ length: 27 }, (_, i) => [beachBack(-455 + i * 30), -455 + i * 30]), [-262, 338], [-322, 352],
];

// --- Roads -----------------------------------------------------------------------------------------------------------

const ZS = [-420, -300, -180, -60, 60, 180, 300];
/** Ocean Parade bends with the beach. */
const paradeX = (z) => -180 - 15 * ease((-z - 200) / 230) - 10 * ease((z - 160) / 150);
const CORAL = -88, PALM = 16, BAYX = 222;
const N = {};
ZS.forEach((z, i) => {
  N[`p${i}`] = [paradeX(z), z, { control: i === 2 || i === 4 || i === 5 ? 'stop' : 'signal' }];
  N[`c${i}`] = [CORAL, z, i === 3 || i === 5 ? { control: 'signal' } : { control: 'stop' }];
  N[`m${i}`] = [PALM, z, i === 3 || i === 4 ? { control: 'signal' } : { control: 'stop' }];
  N[`b${i}`] = [i === 0 ? 206 : i === 6 ? 218 : BAYX, z, { control: 'stop' }];
});
N.gate = [-60, -545, { control: 'stop' }];
N['sterling-end'] = [-900, -560, { barrier: true, link: 'sterling' }];
N['lowkey-end'] = [900, -420, { barrier: true, link: 'lowkey' }];
N.overlook = [-46, 486, {}];
const road = (id, a, b, style, width, via = [], more = {}) => ({ id, a, b, ...(via.length ? { via } : {}), style, width, lanes: [1, 1], ...more });
const E = [];
for (let i = 0; i < 6; i++) {
  const zm = (ZS[i] + ZS[i + 1]) / 2;
  E.push(road(`parade-${i + 1}`, `p${i}`, `p${i + 1}`, 'boulevard', 24, [[round(paradeX(zm)), zm]], { median: 4, lanes: [2, 2], major: true, speed: 15 }));
  E.push(road(`coral-${i + 1}`, `c${i}`, `c${i + 1}`, 'street', 13, [], { major: true }));
  E.push(road(`palm-${i + 1}`, `m${i}`, `m${i + 1}`, 'street', 16, [], { major: true }));
  E.push(road(`bay-${i + 1}`, `b${i}`, `b${i + 1}`, 'street', 13, i === 0 ? [[218, -360]] : [], { major: true }));
}
ZS.forEach((z, i) => {
  // Two of the ways from the Parade to Coral are for people on foot: a palm walk, and the café street.
  E.push(road(`walk-${i}`, `p${i}`, `c${i}`, 'street', i === 2 || i === 5 ? 12 : 13, [], i === 2 || i === 5 ? { access: 'pedestrian' } : {}));
  E.push(road(`cross-${i}`, `c${i}`, `m${i}`, 'street', 13));
  E.push(road(`bridge-${i}`, `m${i}`, `b${i}`, 'street', 13));
});
/** Up the hill's face to the overlook: x, z, and the height asked for there. */
const vista = [[16, 300, T], [22, 330, 3], [58, 350, 6], [112, 356, 10.5], [146, 372, 13.5], [132, 394, 16], [60, 392, 21], [-20, 388, 26.5], [-62, 398, 30], [-60, 422, 32], [-14, 430, 36], [58, 432, 41], [98, 446, 44], [90, 470, 46.5], [36, 474, 50.5], [-46, 486, 55]];
const corniche = [[-190, 300, T], [-206, 344, 4], [-246, 404, 9], [-268, 480, 14], [-246, 562, 18], [-176, 624, 20], [-72, 652, 20], [40, 654, 19], [138, 628, 17], [208, 572, 13], [240, 494, 9], [242, 412, 5], [226, 344, 3], [218, 300, T]];
const viaOf = (line) => line.slice(1, -1).map(([x, z]) => [x, z]);
// (Its bends as they are laid here, so that what stands beside them does so in the game too.)
E.push(road('vista-drive', 'm6', 'overlook', 'highway', 9.5, viaOf(curve(vista.map(([x, z]) => [x, z]), 17)).map(([x, z]) => [round(x), round(z)]), { speed: 10 }));
E.push(road('corniche', 'p6', 'b6', 'highway', 10.5, viaOf(corniche), { speed: 16, major: true }));
E.push(road('gate-ramp', 'gate', 'c0', 'highway', 12, [[-66, -506], [-86, -462]], { speed: 14 }));
E.push(road('skyway-west', 'sterling-end', 'gate', 'causeway', 16, [[-650, -560], [-600, -560], [-330, -560], [-160, -556]], { speed: 22, major: true }));
E.push(road('skyway-east', 'gate', 'lowkey-end', 'causeway', 16, [[60, -546], [190, -544], [330, -516], [450, -458], [550, -426], [600, -420], [650, -420]], { speed: 22, major: true }));
const nodeAt = (id) => [N[id][0], N[id][1]];
const roadLines = E.map((e) => ({ e, line: curve([nodeAt(e.a), ...(e.via ?? []), nodeAt(e.b)], 8) }));

// --- The land --------------------------------------------------------------------------------------------------------

/** Heights the hill goes through: x, z, y. */
const anchors = [];
for (const [list, step] of [[vista, 9], [corniche, 22]]) {
  const line = curve(list.map((p) => [p[0], p[1]]), step);
  const marks = list.map(([x, z]) => toLine(line, x, z).s);
  for (const [x, z] of line) {
    const s = toLine(line, x, z).s;
    let i = 0;
    while (i < marks.length - 2 && s > marks[i + 1]) i++;
    anchors.push([x, z, mix(list[i][2], list[i + 1][2], clamp((s - marks[i]) / (marks[i + 1] - marks[i] || 1)))]);
  }
}
anchors.push([-46, 510, 56], [10, 512, 59], [70, 512, 57], [130, 500, 46], [-120, 500, 44], [-20, 560, 50], [60, 566, 48], [-110, 566, 38], [140, 562, 36], [-160, 420, 24], [-190, 480, 25], [180, 440, 24], [190, 510, 26], [-20, 606, 34], [80, 606, 32]);
for (let x = -170; x <= 220; x += 30) anchors.push([x, 326, T]);
const fine = (x, z) => Math.sin(x / 23 + 1.7) * Math.cos(z / 19) + 0.6 * Math.sin(x / 11 - z / 13);
function landAt(x, z) {
  const d = into(land, x, z), canalD = Math.max(into(canal, x, z), into(shortcut, x, z));
  // The streets, a hand higher in the middle so that water runs off them; a quay all along the bay and the canals.
  const crown = 1.3 * Math.exp(-(((x + 40) / 100) ** 2) - (z / 330) ** 4);
  let h = T + crown * ease(-canalD / 26);
  if (z > 318) {
    let sum = 0, w = 0;
    for (const [ax, az, y] of anchors) { const q = ((x - ax) ** 2 + (z - az) ** 2) / 900, k = 1 / (0.02 + q * q); sum += y * k; w += k; }
    const up = sum / w + fine(x, z) * 0.8 * ease((sum / w - 8) / 14);
    h = mix(h, up, ease((z - 318) / 16));
    // Down to the sea over bare rock.
    if (d < 52) h = Math.min(h, Math.max(0, d) * (0.5 + 0.1 * Math.sin(x / 17 + z / 23)));
  } else if (x < -200) {
    // The beach: a long flat slope, and a low bank of dunes behind it.
    const up = clamp((x - waterline(z)) / (beachBack(z) - waterline(z)));
    if (z > -470) h = d < 0 ? 0 : T * (0.75 * up + 0.25 * ease((up - 0.75) / 0.25));
  }
  // The north point: banks up to the Skyway, natural shore round it.
  if (z < -440) {
    const k = ease(1 - (Math.hypot(x + 60, (z + 545) * 1.1) - 26) / 62);
    h = mix(T, 7.6, k);
    if (x < 236) h = Math.min(h, Math.max(0, d) * 0.4);
  }
  if (d < -15) h = 0;
  return h;
}
const cell = 8, minX = -912, minZ = -656, cols = 229, rows = 174;
const heights = [];
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights.push(Math.round(Math.max(0, landAt(minX + c * cell, minZ + r * cell)) * 10));

const PIER = { z: 60, from: -231, neck: -430, end: -520 };
const bridge = (i) => ({ id: `bridge-${i}`, from: [CANAL.x0 - 13, ZS[i]], to: [CANAL.x1 + 13, ZS[i]], width: 21, rise: 2.1 });
const bayBridge = (id, z0, z1) => ({ id, from: [BAYX, z0 - 12], to: [BAYX, z1 + 12], width: 21, rise: 1.9 });
const spans = [
  { id: 'skyway-1', from: [-640, -560], to: [-470, -560], width: 30, y: [0.5, 11] },
  { id: 'skyway-2', from: [-470, -560], to: [-150, -556], width: 30, y: [11, 8.6] },
  { id: 'skyway-3', from: [20, -544.5], to: [190, -544], width: 30, y: [8.4, 11.5] },
  { id: 'skyway-4', from: [190, -544], to: [330, -516], width: 30, y: [11.5, 12] },
  { id: 'skyway-5', from: [330, -516], to: [450, -458], width: 30, y: [12, 9] },
  { id: 'skyway-6', from: [450, -458], to: [600, -420], width: 30, y: [9, 0.5] },
  bridge(2), bridge(3), bridge(4), bridge(5),
  bayBridge('bay-north', CANAL.n0, CANAL.n1), bayBridge('bay-middle', CANAL.m0, CANAL.m1), bayBridge('bay-south', CANAL.s0, CANAL.s1),
  { id: 'pier-neck', from: [PIER.from, PIER.z], to: [PIER.neck, PIER.z], width: 17, y: [T, 4.4] },
  { id: 'pier-head', from: [PIER.neck, PIER.z], to: [PIER.end, PIER.z], width: 59, y: [4.4, 4.4] },
];

// --- Surfaces --------------------------------------------------------------------------------------------------------

const CASINO = { x: -30, z: 0 };
const strip = (x0, x1, z0, z1, step = 15) => { const l = [], r = []; for (let z = z0; z <= z1; z += step) { l.push([x0(z), z]); r.push([x1(z), z]); } return [...l, ...r.reverse()]; };
const surfaces = [
  { id: 'town', kind: 'land', poly: pts(land) },
  { id: 'beach', kind: 'sand', poly: pts(beach) },
  // The walk along the beach, and the squares.
  { id: 'boardwalk', kind: 'paved', poly: pts(strip((z) => beachBack(z) + 1, (z) => beachBack(z) + 9, -445, 320)) },
  { id: 'parade-front', kind: 'plaza', poly: pts(strip((z) => paradeX(z) + 12, (z) => paradeX(z) + 20, -408, 288, 24)) },
  { id: 'casino-court', kind: 'plaza', poly: rect(-81, -50, 8, 50) },
  { id: 'quay', kind: 'plaza', poly: rect(249, -440, 264, 330) },
  { id: 'pier-court', kind: 'plaza', poly: rect(-234, 40, -194, 80) },
  { id: 'cafe-street', kind: 'plaza', poly: rect(-168, 170, -95, 190) },
  { id: 'palm-walk', kind: 'plaza', poly: rect(-168, -190, -95, -170) },
  { id: 'market', kind: 'plaza', poly: rect(-81, 188, 7, 292) },
  { id: 'botanical', kind: 'park', poly: rect(-81, -293, 7, -187) },
  { id: 'overlook-court', kind: 'plaza', poly: pts([[-70, 476], [-30, 474], [-26, 500], [-66, 502]]) },
  { id: 'hill', kind: 'park', poly: pts(curve([[-150, 340], [40, 336], [200, 350], [262, 420], [268, 500], [232, 588], [130, 656], [-20, 676], [-170, 650], [-262, 580], [-288, 480], [-262, 400], [-216, 356], [-150, 340]], 24).slice(0, -1)) },
  { id: 'canal', kind: 'water', poly: canal },
  { id: 'canal-cut', kind: 'water', poly: shortcut },
];

// --- Buildings -------------------------------------------------------------------------------------------------------

const lots = [], pads = [], props = [], parking = [], payphones = [], piers = [], yards = [];
/** What stands on top (`roof`): 0 plain, 1 stepped, 2 a fin with the sign on it, 3 a drum, 4 a terrace and pool, 5 modern and flat, 6 tiles. */
const lot = (kind, x, z, rot, w, d, h, wall, roof, sign) => { lots.push({ id: `L${lots.length}`, kind, x: round(x, 2), z: round(z, 2), rot: round(rot, 4), w: round(w, 2), d: round(d, 2), h: round(h, 2), wall, roof, ...(sign ? { sign } : {}), seed: round(rand(), 4) }); return lots.at(-1); };
const prop = (kind, x, z, heading = 0, more = {}) => props.push({ kind, x: round(x, 2), z: round(z, 2), heading: round(heading, 4), ...more });
const pad = (x, z, rot, w, d, bays = false) => pads.push({ x: round(x, 2), z: round(z, 2), rot: round(rot, 4), w, d, bays });
/**
 * Buildings side by side along a street that runs north to south: from z0 to z1, their fronts at x (a function of z),
 * facing west (`way` -1) or east. Each: width, depth, height, wall, roof, sign.
 */
function terrace(z0, z1, frontX, way, list, gap = 3) {
  const wide = list.reduce((n, l) => n + l[0], 0) + gap * (list.length - 1), k = (z1 - z0 - gap * (list.length - 1)) / (wide - gap * (list.length - 1));
  let z = z0;
  return list.map(([w, d, h, wall, roof, sign, kind = 'motel']) => {
    const width = w * k, at = z + width / 2;
    z += width + gap;
    return lot(kind, frontX(at) - way * (d / 2), at, way < 0 ? W_ : E_, width, d, h, wall, roof, sign);
  });
}
// Ocean Parade: the grand hotels, faces to the sea. Heights in whole storeys of 3.4 m over a 4.6 m lobby.
const storeys = (n) => 4.6 + 3.4 * n;
const front = (z) => paradeX(z) + 20;
terrace(-407, -313, front, -1, [[26, 24, storeys(4), 0, 2, 'MOONRAKER'], [21, 22, storeys(3), 3, 1, 'LA SIRENA'], [27, 25, storeys(6), 6, 3, 'THE HALCYON'], [20, 22, storeys(3), 8, 2, 'SEAGLASS']]);
terrace(-287, -193, front, -1, [[23, 23, storeys(4), 1, 1, 'PLAYA ROSA'], [27, 25, storeys(7), 5, 2, 'THE COMET'], [21, 22, storeys(3), 2, 3, 'PELICANO'], [24, 24, storeys(5), 9, 2, 'NAUTILINE']]);
terrace(-167, -73, front, -1, [[24, 24, storeys(5), 4, 3, 'THE CORALINE'], [21, 22, storeys(3), 7, 2, 'SOLARA'], [20, 22, storeys(4), 0, 1, 'PARASOL'], [27, 26, storeys(8), 10, 2, 'HOTEL PALMERA']]);
terrace(-47, 47, front, -1, [[27, 25, storeys(6), 3, 2, 'EL DORSAL'], [22, 23, storeys(4), 1, 1, 'VELVET REEF'], [22, 23, storeys(3), 6, 3, 'OCEANO'], [24, 24, storeys(5), 2, 2, 'BELVISTA']]);
terrace(73, 167, front, -1, [[25, 25, storeys(7), 8, 1, 'THE ECLIPSE'], [21, 22, storeys(3), 5, 2, 'SANDPIPER'], [25, 24, storeys(5), 0, 3, 'LUNA AZUL'], [21, 22, storeys(4), 4, 1, 'THE HIBISCUS']]);
terrace(193, 287, front, -1, [[22, 23, storeys(4), 9, 2, 'VERMILION'], [21, 22, storeys(3), 1, 1, 'MIRADOR'], [27, 25, storeys(6), 7, 2, 'ROYAL PLUME'], [21, 22, storeys(3), 3, 3, 'TIDEWATER']]);
// Coral Avenue: shops and flats, faces to the avenue; west side, then east.
const coralW = () => CORAL - 12.5, coralE = () => CORAL + 12.5, palmW = () => PALM - 14, palmE = () => PALM + 14;
terrace(-405, -315, coralW, 1, [[24, 18, storeys(2), 2, 0, 'CAFE CORTADO', 'shop'], [22, 18, storeys(3), 5, 1, 'DISCOS LUNA', 'shop'], [26, 18, storeys(5), 9, 4, , 'shop']]);
terrace(-285, -195, coralW, 1, [[30, 18, storeys(3), 6, 0, 'CLUB TROPICO', 'shop'], [22, 18, storeys(2), 0, 1, 'GELATO GIRO', 'shop'], [26, 18, storeys(4), 4, 4, , 'shop']]);
terrace(-165, -75, coralW, 1, [[24, 18, storeys(2), 8, 0, 'SUN & SHUTTER', 'shop'], [34, 18, storeys(6), 1, 4, 'THE MERIDIAN', 'shop'], [22, 18, storeys(3), 3, 1, 'PEARL TAILORS', 'shop']]);
terrace(-45, 45, coralW, 1, [[24, 18, storeys(3), 7, 1, 'CINE ORFEO', 'shop'], [26, 18, storeys(2), 10, 0, 'BAR BOLERO', 'shop'], [24, 18, storeys(4), 2, 4, , 'shop']]);
terrace(75, 165, coralW, 1, [[28, 18, storeys(5), 5, 4, , 'shop'], [22, 18, storeys(2), 9, 0, 'MOTO SCOOTERS', 'shop'], [24, 18, storeys(3), 0, 1, 'HOTEL AZUR', 'shop']]);
terrace(195, 285, coralW, 1, [[24, 18, storeys(3), 4, 1, 'LA CONCHA', 'shop'], [26, 18, storeys(4), 8, 4, , 'shop'], [24, 18, storeys(2), 6, 0, 'PANADERIA SOL', 'shop']]);
terrace(-405, -315, coralE, -1, [[26, 20, storeys(4), 10, 1, 'BANCO MARISOL', 'shop'], [34, 20, storeys(7), 3, 4, 'SKYLINE CLUB', 'shop'], [22, 20, storeys(3), 1, 0, 'NOVELTY', 'shop']]);
terrace(-405, -315, palmW, 1, [[28, 22, storeys(6), 7, 1, , 'shop'], [30, 22, storeys(9), 0, 3, 'ONE PALM', 'shop'], [24, 22, storeys(5), 5, 4, , 'shop']]);
// The hospital and the police, each behind its yard.
const hospital = lot('hospital', CORAL + 12.5 + 14 + 10, 118, W_, 42, 20, storeys(4), 9, 1, 'HOSPITAL');
pad(CORAL + 12.5 + 7, 118, W_, 34, 13, true);
terrace(75, 165, palmW, 1, [[26, 22, storeys(7), 2, 2, 'THE PARADISO', 'shop'], [34, 22, storeys(4), 6, 1, 'DEPARTMENT STORE', 'shop'], [24, 22, storeys(5), 8, 4, , 'shop']]);
const police = lot('police', PALM - 14 - 14 - 9, -120, E_, 36, 18, storeys(2), 9, 2, 'POLICE');
pad(PALM - 14 - 7, -120, E_, 28, 13, true);
terrace(-165, -75, coralE, -1, [[28, 18, storeys(3), 4, 0, 'EL FARO', 'shop'], [32, 18, storeys(5), 0, 1, , 'shop'], [24, 18, storeys(4), 7, 4, , 'shop']]);
// The casino, across its court.
lot('shop', CASINO.x, CASINO.z, W_, 54, 38, storeys(5), 0, 3, 'CASINO PALMERA');
// Palm Avenue's east side: flats and offices.
terrace(-405, -315, palmE, -1, [[28, 22, storeys(5), 9, 1, , 'shop'], [26, 22, storeys(8), 4, 2, 'EL MIRASOL', 'shop'], [28, 22, storeys(4), 1, 4, , 'shop']]);
terrace(-220, -193, palmE, -1, [[26, 22, storeys(3), 5, 0, 'PINA COLADA CO', 'shop']]);
terrace(-165, -75, palmE, -1, [[30, 22, storeys(7), 3, 3, 'THE ALMENDRA', 'shop'], [22, 22, storeys(3), 10, 0, 'RADIO PALMERA', 'shop'], [28, 22, storeys(5), 6, 4, , 'shop']]);
terrace(-45, 45, palmE, -1, [[26, 22, storeys(4), 8, 1, 'TEATRO ESTRELLA', 'shop'], [34, 22, storeys(11), 1, 2, 'THE PALMERA GRAND', 'shop'], [22, 22, storeys(3), 2, 0, 'EL CHIRINGUITO', 'shop']]);
terrace(75, 165, palmE, -1, [[28, 22, storeys(5), 7, 4, , 'shop'], [24, 22, storeys(3), 0, 1, 'VINYL & ICE', 'shop'], [30, 22, storeys(8), 9, 3, 'TORRE CELESTE', 'shop']]);
terrace(195, 285, palmE, -1, [[24, 22, storeys(3), 5, 0, 'SALSA SOCIAL', 'shop'], [30, 22, storeys(6), 4, 4, , 'shop'], [24, 22, storeys(4), 3, 1, 'CASA ROJA', 'shop']]);
// The market: low halls round a yard, their walls painted end to end.
lot('shop', -60, 206, S_, 30, 14, 7.4, 6, 0, 'EL MERCADO'); lot('shop', -22, 206, S_, 28, 14, 7.4, 1, 0, 'TACOS EL REY');
lot('shop', -62, 276, N_, 26, 14, 7.8, 8, 0, 'GALERIA MURO'); lot('shop', -31, 276, N_, 24, 14, 7.8, 3, 0, 'NEON GARAGE');
const spray = lot('shop', -6, 276, N_, 16, 14, 6.6, 5, 0, 'RESPRAY');
pad(-6, 262.5, N_, 14, 11);
// Gas on the corner by the Corniche.
lot('shop', 178, 330, W_, 16, 10, 5.4, 10, 5, 'SOL GAS');
pad(160, 330, 0, 24, 24);
prop('gas_canopy', 160, 330, E_); prop('gas_pump', 160, 327.4, 0); prop('gas_pump', 160, 332.6, 0);
// The fire station on Palm Avenue, by the first bridge.
const fire = { frontX: PALM + 13, frontZ: -274 };
lot('fire', PALM + 13 + 8, -274, W_, 15, 16, 7, 0, 0);
pad(PALM + 13 - 2.5, -274, W_, 12, 5);
// Villas along the canals: gardens behind, a quay in front.
const villa = (x, z, rot, w, d, h, wall, roof) => lot('house', x, z, rot, w, d, h, wall, roof);
[-232, -152, -122, -92, -34, 34, 88, 118, 150, 208].forEach((z, i) => villa(CANAL.x0 - 9 - 6.5, z, E_, 15 + (i % 3) * 2, 13, i % 4 === 1 ? 10.4 : 7, [1, 6, 3, 9, 0, 8, 5, 2, 7, 4][i], i % 3 === 0 ? 6 : i % 3 === 1 ? 0 : 1));
[-212, -146, -116, -88, -36, 34, 88, 118, 148, 206].forEach((z, i) => villa(CANAL.x1 + 9 + 6.5, z, W_, 14 + (i % 3) * 2, 13, i % 4 === 2 ? 10.4 : 7, [2, 0, 7, 4, 8, 3, 1, 9, 6, 5][i], i % 3 === 0 ? 1 : i % 3 === 1 ? 6 : 0));
// Bay Drive: slender towers over the marina.
const bayFront = () => BAYX - 13;
terrace(-223, -193, bayFront, 1, [[22, 20, storeys(6), 3, 1, 'MARINA HOUSE', 'shop']]);
terrace(-163, -77, bayFront, 1, [[24, 20, storeys(10), 0, 4, 'BAYSIDE ONE', 'shop'], [24, 20, storeys(7), 8, 3, , 'shop'], [22, 20, storeys(12), 5, 2, 'THE MERCURY', 'shop']], 6);
terrace(-44, -26, bayFront, 1, [[18, 18, storeys(3), 1, 0, 'YACHT CLUB', 'shop']]);
terrace(77, 163, bayFront, 1, [[24, 20, storeys(9), 9, 1, , 'shop'], [24, 20, storeys(11), 4, 4, 'BAYSIDE TWO', 'shop'], [22, 20, storeys(6), 7, 1, , 'shop']], 6);
terrace(194, 219, bayFront, 1, [[22, 20, storeys(5), 2, 3, 'AQUARELA', 'shop']]);
terrace(-405, -315, () => 196, 1, [[28, 20, storeys(4), 6, 0, 'HOTEL MARINERO', 'shop'], [26, 20, storeys(8), 10, 4, , 'shop'], [26, 20, storeys(5), 3, 1, , 'shop']], 5);
lot('shop', 92, -334, N_, 34, 16, storeys(2), 1, 0, 'BOWLARAMA'); lot('shop', 138, -334, N_, 30, 16, storeys(3), 8, 1, 'SEASIDE PALAIS');
lot('shop', 92, -390, S_, 30, 18, storeys(4), 4, 4); lot('shop', 134, -390, S_, 28, 18, storeys(3), 0, 1, 'ORANGE COURT');
lot('shop', 78, 276, N_, 34, 16, storeys(2), 7, 0, 'EL PATIO'); lot('shop', 122, 276, N_, 30, 16, storeys(3), 2, 4); lot('shop', 168, 276, N_, 30, 16, storeys(2), 9, 0, 'SPLASH ARCADE');
/** Beside a road: a point `s` (0..1) along it, `out` m to its right (left when negative), and the heading that faces it. */
function beside(id, s, out) {
  const r = roadLines.find((q) => q.e.id === id), L = toLine(r.line, ...r.line.at(-1)).length;
  let run = 0;
  for (let i = 0; i + 1 < r.line.length; i++) {
    const [ax, az] = r.line[i], [bx, bz] = r.line[i + 1], l = Math.hypot(bx - ax, bz - az);
    if (run + l >= s * L || i + 2 === r.line.length) {
      const t = (s * L - run) / l, tx = (bx - ax) / l, tz = (bz - az) / l;
      return { x: ax + (bx - ax) * t - tz * out, z: az + (bz - az) * t + tx * out, along: Math.atan2(tx, tz), face: Math.atan2(tz * Math.sign(out || 1), -tx * Math.sign(out || 1)), length: L };
    }
    run += l;
  }
}
// The hill's houses: glass and white walls on stilts of terrace, each over the one below.
for (const [id, s, out, w, d] of [
  ['vista-drive', 0.155, 17, 18, 12], ['vista-drive', 0.255, -16, 17, 11], ['vista-drive', 0.385, 16, 18, 11], ['vista-drive', 0.47, -16, 19, 11],
  ['vista-drive', 0.71, 16, 20, 11], ['vista-drive', 0.93, 17, 18, 11],
  ['corniche', 0.16, -19, 18, 12], ['corniche', 0.4, -20, 18, 12], ['corniche', 0.5, -20, 20, 12], ['corniche', 0.62, -20, 18, 12], ['corniche', 0.76, -19, 18, 12], ['corniche', 0.87, -19, 17, 12],
]) { const p = beside(id, s, out); villa(p.x, p.z, p.face, w, d, 7.2, 9, 5); }

// --- What the kit stands on --------------------------------------------------------------------------------------------

const yard = (x, z, rot, w, d) => yards.push({ x: round(x), z: round(z), rot: round(rot, 4), w, d });
yard(-48, 489, 0.05, 30, 22); // the overlook
pad(-46, 489, 0.05, 26, 14, true);
pad(-66, 20, 0, 16, 12); pad(-66, -20, 0, 16, 12); // the casino's drive
pad(236, 330, 0, 14, 20, true); // where the Corniche starts
piers.push({ id: 'pleasure-pier', x: PIER.from, z: PIER.z, rot: round(W_, 4), length: PIER.from - PIER.neck, width: 17, lamp: false });
piers.push({ id: 'pier-head', x: PIER.neck, z: PIER.z, rot: round(W_, 4), length: PIER.neck - PIER.end, width: 58, lamp: false });
for (const [i, z] of [-206, -166, -126, -86, -46].entries()) piers.push({ id: `jetty-${i}`, x: BAY - 1, z, rot: round(E_, 4), length: 68, width: 4.4, lamp: true });

// --- Props -----------------------------------------------------------------------------------------------------------

// Lamps down both sides of the streets, one side after the other, clear of the corners.
const lampsAlong = (id, every, both = false, out = 1.1) => {
  const r = E.find((e) => e.id === id), { length } = beside(id, 0, 1), n = Math.max(1, Math.round((length - 34) / every));
  for (let i = 0; i < n; i++) for (const side of both ? [1, -1] : [i % 2 ? 1 : -1]) { const p = beside(id, (17 + ((length - 34) * (i + 0.5)) / n) / length, side * (r.width / 2 + out)); prop('streetlamp', p.x, p.z, p.face); }
};
for (const e of E) {
  if (e.id.startsWith('parade')) lampsAlong(e.id, 34, true);
  else if (/^(coral|palm|bay)-/.test(e.id)) lampsAlong(e.id, 30);
  else if (/^(cross|walk|bridge)-/.test(e.id)) lampsAlong(e.id, 32);
  else if (e.id === 'corniche') lampsAlong(e.id, 62, false, 1.8);
  else if (e.id === 'vista-drive') lampsAlong(e.id, 44, false, 1.6);
}
for (let x = PIER.from - 8; x > PIER.neck + 6; x -= 22) for (const s of [-1, 1]) prop('pier_lamp', x, PIER.z + s * 7.6, 0);
// The beach: beds in pairs under umbrellas, in the hotels' own rows, with a way left to the water by each tower.
const TOWERS = [-380, -230, -110, 10, 130, 250];
for (let z = -430; z < 312; z += 7.4) {
  if (TOWERS.some((t) => Math.abs(t - z) < 11) || Math.abs(z - PIER.z) < 24 || (z > -196 && z < -140)) continue;
  for (const [row, share] of [[0, 0.95], [1, 0.8], [2, 0.42], [3, 0.36], [4, 0.14]]) {
    if (rand() > share) continue;
    const x = beachBack(z) - 15 - row * 9.5 + (rand() - 0.5) * 1.4, turn = W_ + (rand() - 0.5) * 0.24;
    // The bandstand's, and room to dance before it (`resort/layout.ts`).
    if (Math.abs(z - 160) < 15 && x > -292) continue;
    prop('beach_umbrella', x, z, rand() * 6);
    prop('beach_lounger', x - 0.4, z - 1.35, turn); prop('beach_lounger', x - 0.4, z + 1.35, turn);
    if (rand() < 0.16) prop('cooler', x + 1.6, z + 0.4, rand() * 6);
  }
}
for (const z of TOWERS) { prop('surfboards', beachBack(z) - 8, z + 9, 0.3); prop('kayak', beachBack(z) - 30, z - 9, 1.3); }
// Cafés before the hotels and along the café street.
for (const l of lots) {
  if (l.kind !== 'motel' || l.x > -140) continue;
  const n = Math.floor(l.w / 7);
  for (let i = 0; i < n; i++) if (Math.abs(i - (n - 1) / 2) > 0.6) prop('cafe_table', l.x - l.d / 2 - 2.6, l.z + (i - (n - 1) / 2) * 6.4, rand() * 6);
}
for (let x = -158; x < -104; x += 7) prop('cafe_table', x, 180 + (Math.round(x) % 2 ? 3 : -3), rand() * 6);
for (const [x, z, h] of [[-50, 240, 0.4], [-14, 236, 2.2], [-64, 226, 1.2]]) prop('food_cart_hotdog', x, z, h);
// The market's two rows: fruit on one side of the way, and on the other what is done to fruit.
for (const [i, x] of [-67, -60, -53, -26, -19, -12].entries()) {
  prop(i % 3 === 1 ? 'food_cart_coffee' : 'fruit_stand', x, 217.6, S_ + (rand() - 0.5) * 0.2);
  prop(i % 3 === 2 ? 'food_cart_hotdog' : 'fruit_stand', x + 1.5, 264.6, N_ + (rand() - 0.5) * 0.2);
}
for (const [x, z] of [[-24, 246], [-18, 252], [-27, 254], [-56, 254], [-60, 235]]) prop('cafe_table', x, z, rand() * 6);
prop('food_cart_coffee', -218, 48, W_); prop('fruit_stand', -40, 222, 0); prop('food_cart_hotdog', -216, 74, W_);
for (const z of [-360, -270, -90, 90, 210]) prop('bench', paradeX(z) - 17, z, W_);
for (const z of [-340, -140, -20, 100, 240]) { prop('trash_bin', paradeX(z) - 16.4, z, 0); prop('mailbox', CORAL + 8.6, z + 12, W_); prop('hydrant', PALM + 9.4, z + 22, 0); prop('hydrant', CORAL - 7.6, z - 16, 0); }
for (const [x, z, h] of [[-104, -376, 0], [PALM + 10.6, -96, W_], [CORAL + 8.6, 96, W_], [BAYX - 8.4, 118, E_]]) prop('bus_shelter', x === -104 ? CORAL + 8.6 : x, z, x === -104 ? W_ : h);
for (const [x, z] of [[CORAL - 9, -250], [PALM + 11, 130], [PALM - 11, -340], [CORAL - 9, 240]]) prop('atm', x, z, x < CORAL ? E_ : x > PALM ? W_ : E_);
for (let z = -390; z < 290; z += 9) { if (ZS.every((s) => Math.abs(s - z) > 16)) prop('parking_meter', CORAL + 7.4, z, W_); }
for (const [x, z, h] of [[-48, 499, S_], [-58, 498, S_], [-38, 499, S_], [-62, 478, N_]]) prop('bench', x, z, h);
// Palms where people sit: the squares, the pier's court, the quays, the overlook. The Parade's own come by themselves.
for (let z = -430; z <= 316; z += 13) { if (Math.abs(z - PIER.z) > 26) { prop('palm', beachBack(z) + 13.5, z, rand() * 6); if (paradeX(z) - beachBack(z) > 38) prop('palm', beachBack(z) + 22, z + 6.5, rand() * 6); } }
for (const [x, z] of [[-76, -46], [-76, 46], [-54, -46], [-54, 46], [2, -46], [2, 46], [-228, 44], [-228, 76], [-214, 42], [-214, 78], [-76, 226], [-76, 254], [2, 226], [-44, 250], [-72, 472], [-22, 494], [-46, 512], [172, 316], [150, 314]]) prop('palm', x, z, rand() * 6);
// Down the Parade's median, clear of its crossings.
for (let z = -404; z < 290; z += 11.5) if (ZS.every((s) => Math.abs(s - z) > 19)) prop('palm', paradeX(z), z, rand() * 6);
for (let z = -226; z < 226; z += 17) { if (ZS.some((s) => Math.abs(s - z) < 15)) continue; prop('palm', CANAL.x0 - 5.4, z, rand() * 6); if (Math.abs(z) > 26) prop('palm', CANAL.x1 + 5.4, z + 5, rand() * 6); }
for (let z = -420; z < 300; z += 19) if (Math.abs(z + 252) > 24 && Math.abs(z) > 24 && Math.abs(z - 242) > 24) prop('palm', BAY - 13, z, rand() * 6);
for (const l of lots) if (l.kind === 'shop' && l.h > 14 && rand() < 0.6) for (const s of [-1, 1]) prop('planter', l.x + Math.sin(l.rot) * (l.d / 2 + 1) + Math.cos(l.rot) * s * 2.6, l.z + Math.cos(l.rot) * (l.d / 2 + 1) - Math.sin(l.rot) * s * 2.6, 0);
// Rails where the Corniche and Vista Drive hang over nothing.
const rails = (id, s0, s1, side, gap = 1.2) => {
  const r = roadLines.find((q) => q.e.id === id), { length } = beside(id, 0, 1), n = Math.floor((length * (s1 - s0)) / 4);
  for (let i = 0; i < n; i++) { const p = beside(id, s0 + ((s1 - s0) * (i + 0.5)) / n, side * (r.e.width / 2 + gap)); prop('guard_rail', p.x, p.z, p.along + E_); }
};
rails('corniche', 0.05, 0.95, 1); rails('vista-drive', 0.13, 0.22, 1); rails('vista-drive', 0.255, 0.35, -1); rails('vista-drive', 0.49, 0.57, 1, 2.2); rails('vista-drive', 0.62, 0.68, -1);
prop('welcome_sign', -94, -486, 0.4);
for (const [x, z, k] of [[-300, 420, 'rock_cluster'], [-318, 520, 'boulder_l'], [-120, 700, 'rock_cluster'], [60, 698, 'boulder_l'], [270, 560, 'rock_cluster'], [284, 440, 'boulder_l'], [-110, -574, 'rock_cluster'], [-10, -574, 'boulder_l']]) prop(k, x, z, rand() * 6);

// --- Cars, places, what there is to do -------------------------------------------------------------------------------

for (const [x, z, h, a] of [
  [police.x + 16, -128, E_, 'police'], [hospital.x - 17, 110, W_, 'van'], [-66, 20, E_, 'sports'], [-66, -20, E_, 'sedan'], [-62, 489, 0.05, 'sports'], [-40, 489, 0.05, 'sedan'],
  [236, 326, 0, 'pickup'], [-49, 246, 1.2, 'van'], [-18, 246, 0.3, 'pickup'], [248, -150, 0, 'sports'], [248, -70, N_, 'sports'], [248, 130, 0, 'sedan'], [100, -362, E_, 'sedan'], [64, 262, W_, 'sedan'],
  ...[-388, -268, -146, -26, 94, 214].map((z) => [paradeX(z) + 10.6, z, N_, 'sports']), ...[-330, -210, -88, 34, 152, 272].map((z) => [paradeX(z) + 10.6, z, N_, 'sedan']),
]) parking.push({ x: round(x), z: round(z), heading: round(h, 4), archetype: a });
const phone = (id, x, z) => payphones.push({ id, x: round(x), z: round(z), snap: 'pavement' });
phone('phone-parade', paradeX(-120) + 13.6, -120); phone('phone-pier', paradeX(60) - 14, 34); phone('phone-market', CORAL + 8, 214); phone('phone-marina', BAYX + 8, -96); phone('phone-casino', PALM - 9.6, 30); phone('phone-vista', 30, 318);

const at = (id, s, out = 0) => { const p = beside(id, s, out); return [round(p.x), round(p.z)]; };
const legs = (ids) => ids.map(([id, s]) => at(id, s));
const node = (...ids) => ids.map((id) => nodeAt(id).map((v) => round(v)));
const content = {
  places: [
    { id: 'safehouse', x: round(paradeX(-26) + 14), z: -26, snap: 'pavement', role: 'safehouse' },
    { id: 'yard', x: 40, z: 300, snap: 'kerb', role: 'yard' },
    { id: 'casino', x: -70, z: 0, snap: 'pavement' },
    { id: 'overlook', x: -46, z: 484, snap: 'pavement' },
    { id: 'marina', x: 232, z: -126, snap: 'kerb' },
    { id: 'market', x: -80, z: 240, snap: 'pavement' },
  ],
  payphones,
  frenzies: [
    { id: 'fz-parade', x: round(paradeX(-20) - 14), z: -20, snap: 'pavement', goal: 'knockdown', target: 9, seconds: 60, gift: 'smg' },
    { id: 'fz-marina', x: 232, z: -40, snap: 'pavement', goal: 'wreck', target: 5, seconds: 90, gift: 'rocket' },
    { id: 'fz-coral', x: -78, z: 150, snap: 'pavement', goal: 'wreck', target: 5, seconds: 90, gift: 'shotgun' },
  ],
  packages: [[-300, -400], [-290, -110], [-270, 250], [-500, 40], [-506, 80], [-330, 60], [-36, -214], [-60, -272], [-70, 262], [-10, -66], [92, -140], [92, 60], [142, 100], [142, -180], [322, -166], [326, -86], [160, 366], [-24, 512], [-200, 604], [150, 640], [-100, -566], [200, -440], [60, 150], [180, 214]].map(([x, z]) => ({ x, z })),
  races: [
    { id: 'race-parade', name: 'OCEAN PARADE MILE', points: node('p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6') },
    { id: 'race-hill', name: 'SUNSET HILL CLIMB', points: [...node('m5', 'm6'), ...legs([['vista-drive', 0.14], ['vista-drive', 0.26], ['vista-drive', 0.38], ['vista-drive', 0.5], ['vista-drive', 0.62], ['vista-drive', 0.73], ['vista-drive', 0.84], ['vista-drive', 0.98]])] },
    { id: 'race-corniche', name: 'CORNICHE RUN', points: [...node('p3', 'p4', 'p5', 'p6'), ...legs([['corniche', 0.2], ['corniche', 0.4], ['corniche', 0.6], ['corniche', 0.8]]), ...node('b6', 'b5', 'b4')] },
    { id: 'race-bridges', name: 'FOUR BRIDGES', points: node('m2', 'b2', 'b3', 'm3', 'm4', 'b4', 'b5', 'm5', 'c5') },
  ],
  gangs: [],
  arcs: [{ id: 'main', name: 'Room Service' }],
  jobs: [
    {
      id: 'pl1-checkout', title: 'LATE CHECKOUT', arc: 'main', phone: 'phone-parade', reward: 700,
      intro: [
        { who: 'DOLORES', text: 'Dolores, night desk at the Hotel Palmera. Thirty-one years. I have the keys to everything and the patience for nothing.' },
        { who: 'DOLORES', text: 'The gentleman in 812 left by the window. He took a robe, two lamps and the good pillows.' },
        { who: 'DOLORES', text: 'He dropped them all along the Parade. Pick them up before the breakfast people see.' },
      ],
      outro: [{ who: 'DOLORES', text: 'Robe, lamps, pillows. One pillow has a footprint. I will put that on his bill.' }],
      steps: [
        { kind: 'collect', points: [[round(paradeX(-200) - 14), -200], [round(paradeX(-360) - 14), -360], [-262, -300], [round(paradeX(20) - 14), 20]], text: 'PICK UP THE HOTEL’S 4 THINGS', timer: 210 },
        { kind: 'goto', x: round(paradeX(-88) + 14), z: -88, snap: 'pavement', r: 10, text: 'BACK TO THE HOTEL PALMERA', timer: 120 },
      ],
    },
    {
      id: 'pl2-valet', title: 'VALET PARKING', arc: 'main', phone: 'phone-casino', reward: 1000,
      intro: [
        { who: 'DOLORES', text: 'My nephew parks cars at the casino. He has parked one, he says, and cannot say where.' },
        { who: 'DOLORES', text: 'It is red and it is fast. It belongs to a man who owns the building he is standing in.' },
        { who: 'DOLORES', text: 'Any sports car will do. Bring it to the front, unscratched, before he finishes his coffee. He drinks it cold.' },
      ],
      outro: [{ who: 'DOLORES', text: 'He tipped my nephew twenty for finding it. My nephew owes you nineteen.' }],
      steps: [
        { kind: 'enter', archetype: 'sports', text: 'FIND A SPORTS CAR' },
        { kind: 'deliver', at: 'casino', r: 12, archetype: 'sports', minHealth: 0.7, text: 'BRING IT TO THE CASINO’S DOOR', timer: 150 },
      ],
    },
    {
      id: 'pl3-anchor', title: 'DROP ANCHOR', arc: 'main', phone: 'phone-marina', reward: 1400,
      intro: [
        { who: 'DOLORES', text: '812 is back. He is on a yacht that is not his, selling my towels to people who own towels.' },
        { who: 'DOLORES', text: 'Two friends of his are on the marina front, pretending to like boats. Persuade them to go home.' },
        { who: 'DOLORES', text: 'Then take the towels up to the overlook. My sister has the laundry there. Best view of any laundry in the world.' },
      ],
      outro: [{ who: 'DOLORES', text: 'Forty-one towels. We only owned thirty-eight. Room 812 is yours whenever you want it. Mind the window.' }],
      steps: [
        {
          kind: 'knockOutAll', tags: ['deck1', 'deck2'], text: 'SEE OFF THE TOWEL SELLERS AT THE MARINA', timer: 240,
          start: [
            { do: 'spawnPed', x: 234, z: -118, snap: 'pavement', tag: 'deck1', shirt: '#ff9ac2', hostile: true, body: 'ped_stocky' },
            { do: 'spawnPed', x: 234, z: -134, snap: 'pavement', tag: 'deck2', shirt: '#7fe0d2', hostile: true, body: 'ped_slim' },
          ],
        },
        { kind: 'loseHeat', text: 'LOSE THE HEAT', start: [{ do: 'wanted', stars: 2 }] },
        { kind: 'goto', at: 'overlook', r: 10, text: 'TAKE THE TOWELS TO THE OVERLOOK', timer: 240 },
      ],
    },
  ],
};

const px = police.x, pz = police.z, hx = hospital.x, hz = hospital.z;
const map = {
  format: 'curbside-map', version: 1, id: 'palmera', name: 'Palmera', author: 'Curbside', seed: 8127,
  surfaces,
  areas: [
    ['parade', 'OCEAN PARADE', 'arts', [[-420, -470], [-128, -470], [-128, 322], [-420, 322]]],
    ['pier', 'THE PIER', 'arts', [[-620, -100], [-420, -100], [-420, 200], [-620, 200]]],
    ['coral', 'CORAL AVENUE', 'downtown', [[-128, -470], [-20, -470], [-20, 180], [-128, 180]]],
    ['palm', 'PALM AVENUE', 'downtown', [[-20, -470], [64, -470], [64, 322], [-20, 322]]],
    ['market', 'EL MERCADO', 'oldtown', [[-128, 180], [-20, 180], [-20, 322], [-128, 322]]],
    ['canals', 'THE CANALS', 'residential', [[64, -280], [190, -280], [190, 322], [64, 322]]],
    ['marina', 'BAYSIDE', 'downtown', [[190, -300], [480, -300], [480, 322], [190, 322]]],
    ['north', 'NORTH POINT', 'oldtown', [[64, -470], [480, -470], [480, -300], [64, -300]]],
    ['skyway', 'THE SKYWAY', 'industrial', [[-960, -664], [960, -664], [960, -470], [-960, -470]]],
    ['hill', 'VISTA HILL', 'residential', [[-420, 322], [480, 322], [480, 742], [-420, 742]]],
  ].map(([id, name, style, poly]) => ({ id, name, style, poly })),
  roads: { nodes: Object.entries(N).map(([id, [x, z, more]]) => ({ id, x: round(x), z, ...more })), edges: E },
  lots, pads, piers, boats: [], slips: [], props, fountains: [], sprinklers: [], parking,
  places: {
    spawn: { x: round(paradeX(-30) + 14.4), z: -30, heading: round(W_, 4) },
    police: { x: round(px + 22), z: pz, heading: round(E_, 4), bays: [-8, 0, 8].map((o) => ({ x: round(px + 16), z: pz + o, heading: round(E_, 4) })) },
    fire: { x: fire.frontX, z: fire.frontZ, heading: round(W_, 4), bays: [-3.2, 3.2].map((o) => ({ x: fire.frontX - 3, z: fire.frontZ + o, heading: round(W_, 4) })), ...fire },
    hospital: { x: round(hx - 23), z: hz, heading: round(W_, 4), bays: [-7, 7].map((o) => ({ x: round(hx - 17), z: hz + o, heading: round(W_, 4) })), bayX: round(hx - 11.4), bayZ: hz },
    sprays: [{ x: spray.x, z: round(spray.z - 13.5), heading: 0 }],
  },
  terrain: { cell, minX, minZ, cols, rows, sea: true, spans, yards, heights },
  content,
};
const text = JSON.stringify(map);
if (process.argv.includes('--check')) {
  const same = readFileSync(OUT, 'utf8').trim() === text;
  console.log(same ? 'palmera.json is what this script writes.' : 'palmera.json differs from what this script writes (edited in the Studio since?).');
  process.exit(same ? 0 : 1);
}
writeFileSync(OUT, `${text}\n`);
console.log(`palmera.json: ${E.length} roads, ${lots.length} lots, ${props.length} props, ${(text.length / 1024).toFixed(0)} KB, land up to ${Math.max(...heights) / 10} m`);
