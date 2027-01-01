// Parametric wooden coastal fishing boat prop.json (round 4 — smooth horizontal waterline strakes, zero accordion ribs, zero orange backdrop leak).
import { writeFileSync } from 'node:fs';

const S = 634 / 9.0;
const zOf = (uPct) => 4.5 - (uPct / 100) * 9.0;
const yOf = (vPct) => (vPct / 100) * (452 / S);
const halfBeamAt = (uPct) => {
  if (uPct <= 2) return 0.08;
  if (uPct <= 12) return 0.08 + (uPct - 2) * 0.082;
  if (uPct <= 28) return 0.90 + (uPct - 12) * 0.044;
  if (uPct <= 48) return 1.604 + (uPct - 28) * 0.008;
  if (uPct <= 68) return 1.764 - (uPct - 48) * 0.006;
  if (uPct <= 84) return 1.644 - (uPct - 68) * 0.026;
  return Math.max(0.45, 1.228 - (uPct - 84) * 0.068);
};
const sheerYAt = (uPct) => {
  const t = uPct / 100;
  return yOf(34.5 + 8.0 * Math.pow((t - 0.54) * 1.9, 2));
};
const keelYAt = (uPct) => {
  if (uPct < 10) return yOf(24.0 - uPct * 2.25);
  if (uPct < 86) return yOf(0.8);
  return yOf(0.8 + (uPct - 86) * 1.75);
};

const WHITE = [1, 1, 1];
const BLUE = [1, 1, 1];
const WOOD = [0.64, 0.52, 0.38];
const WOOD_DARK = [0.46, 0.36, 0.26];
const IRON = [1, 1, 1];
const BRONZE = [1, 1, 1];
const FENDER = [0.90, 0.88, 0.84];
const GLASS = [0.16, 0.24, 0.34];

const pieces = [];
const ensureCCW = (pts) => {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  return area < 0 ? pts.reverse() : pts;
};
const convexCCW = (pts) => {
  const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of s) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-6) lo.pop(); lo.push(p); }
  for (let i = s.length - 1; i >= 0; i--) { const p = s[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 1e-6) hi.pop(); hi.push(p); }
  lo.pop(); hi.pop();
  return ensureCCW(lo.concat(hi));
};
const addBox = (name, swatch, colour, x0, x1, y0, y1, z0, z1) => {
  pieces.push({ name, swatch, colour, depth: [z0, z1], rows: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
};
// Horizontal planform slab: turn [90,0,0] maps (lx, ly, lz) -> (lx, -lz, ly)
const addHorizPoly = (name, swatch, colour, y0, y1, xzPts) => {
  pieces.push({ name, swatch, colour, turn: [90, 0, 0], depth: [-y1, -y0], rows: convexCCW(xzPts) });
};
const addCylY = (name, swatch, colour, cx, cz, y0, y1, rx, rz = rx) => {
  pieces.push({ name, swatch, colour, depth: [], rows: [[cx, y1, cz, rx, rz], [cx, y0, cz, rx, rz]] });
};
const addSideBar = (name, swatch, colour, x0, x1, zA, yA, zB, yB, thick) => {
  const dz = zB - zA, dy = yB - yA, l = Math.hypot(dz, dy) || 1;
  const nz = -dy / l * thick * 0.5, ny = dz / l * thick * 0.5;
  pieces.push({
    name, swatch, colour, turn: [0, 90, 0], depth: [x0, x1],
    rows: convexCCW([[-(zA - nz), yA - ny], [-(zB - nz), yB - ny], [-(zB + nz), yB + ny], [-(zA + nz), yA + ny]]),
  });
};
const addFrontBar = (name, swatch, colour, xA, yA, xB, yB, z0, z1, thick) => {
  const dx = xB - xA, dy = yB - yA, l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l * thick * 0.5, ny = dx / l * thick * 0.5;
  pieces.push({
    name, swatch, colour, depth: [z0, z1],
    rows: convexCCW([[xA - nx, yA - ny], [xB - nx, yB - ny], [xB + nx, yB + ny], [xA + nx, yA + ny]]),
  });
};

// Build a smooth horizontal hull waterline polygon across u=[uStart..uEnd] at height yMid
function hullSliceXZ(yMid, uStart, uEnd, scale = 1.0, samples = 14) {
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const u = uStart + ((uEnd - uStart) * i) / samples;
    const kY = keelYAt(u), sY = sheerYAt(u);
    const t = Math.max(0.06, Math.min(1.0, (yMid - kY) / Math.max(0.10, sY - kY)));
    const w = Math.max(0.06, halfBeamAt(u) * Math.pow(t, 0.36)) * scale;
    const z = zOf(u);
    pts.push([w, z], [-w, z]);
  }
  return convexCCW(pts);
}

// 1. Continuous horizontal lapstrake hull strakes (6 marine-blue lower + 8 weathered-white upper — ZERO vertical station seams!)
const uBowEnd = 2.0, uSternEnd = 95.5;
const yWL = yOf(18.0);
for (let i = 0; i < 6; i++) {
  const y0 = yOf(0.8) + ((yWL - yOf(0.8)) * i) / 6;
  const y1 = yOf(0.8) + ((yWL - yOf(0.8)) * (i + 1)) / 6 + 0.015;
  const ym = (y0 + y1) * 0.5;
  let u0 = uBowEnd, u1 = uSternEnd;
  while (u0 < 40 && keelYAt(u0) > ym) u0 += 0.5;
  while (u1 > 60 && keelYAt(u1) > ym) u1 -= 0.5;
  addHorizPoly(`hull_blue_${i}`, 1, BLUE, y0, y1, hullSliceXZ(ym, u0, u1, 0.99));
}
// Continuous white topsides up to midships sheer yOf(34.5)
const yMidSheer = yOf(34.5);
for (let i = 0; i < 6; i++) {
  const y0 = yWL - 0.015 + ((yMidSheer - yWL + 0.015) * i) / 6;
  const y1 = yWL - 0.015 + ((yMidSheer - yWL + 0.015) * (i + 1)) / 6 + 0.015;
  const ym = (y0 + y1) * 0.5;
  addHorizPoly(`hull_white_${i}`, 0, WHITE, y0, y1, hullSliceXZ(ym, uBowEnd, uSternEnd, 1.00));
}
// Swept raised bow & stern sheer strakes (creates graceful rising bow & stern without blocky ribs!)
for (let i = 0; i < 3; i++) {
  const y0 = yMidSheer + i * yOf(2.6);
  const y1 = y0 + yOf(2.85);
  let uBowMax = 45;
  while (uBowMax > 4 && sheerYAt(uBowMax) < y0 + 0.05) uBowMax -= 1;
  if (uBowMax > 4) addHorizPoly(`hull_bow_sheer_${i}`, 0, WHITE, y0, y1, hullSliceXZ(yMidSheer, uBowEnd, uBowMax, 1.00, 8));
  let uSternMin = 60;
  while (uSternMin < 93 && sheerYAt(uSternMin) < y0 + 0.05) uSternMin += 1;
  if (uSternMin < 93) addHorizPoly(`hull_stern_sheer_${i}`, 0, WHITE, y0, y1, hullSliceXZ(yMidSheer, uSternMin, uSternEnd, 1.00, 6));
}

// Smooth wooden deck slab inset slightly below gunwale cap
addHorizPoly('deck_wood', 0, WOOD, yOf(31.8), yOf(33.4), hullSliceXZ(yOf(32.8), 4.0, 93.5, 0.94, 14));
addHorizPoly('deck_bow_cap', 0, WOOD, yOf(35.0), yOf(36.4), hullSliceXZ(yOf(34.5), 4.0, 18.0, 0.92, 6));

// Keel timber, bow stem, stern post
addBox('keel_bar', 1, BLUE, -0.14, 0.14, yOf(0.5), yOf(12), zOf(88), zOf(14));
addBox('bow_stem', 0, WOOD_DARK, -0.12, 0.12, yOf(20), yOf(43.5), zOf(4.2), zOf(0.8));
addBox('stern_post', 0, WOOD_DARK, -0.12, 0.12, yOf(10), yOf(42.5), zOf(97.2), zOf(93));

// Smooth wooden gunwale cap rail & blue rubbing strake (14 smooth overlapping bars)
for (let i = 0; i < 14; i++) {
  const u0 = 3 + (91 * i) / 14, u1 = 3 + (91 * (i + 1)) / 14;
  const um = (u0 + u1) * 0.5;
  const bw = halfBeamAt(um) * 1.01;
  const y0 = sheerYAt(u0), y1 = sheerYAt(u1);
  for (const sgn of [-1, 1]) {
    const x = sgn * bw;
    addSideBar(`rail_${sgn > 0 ? 'l' : 'r'}_${i}`, 0, WOOD_DARK, x - 0.065, x + 0.065, zOf(u0), y0, zOf(u1), y1, 0.12);
    addSideBar(`strake_${sgn > 0 ? 'l' : 'r'}_${i}`, 1, BLUE, x * 1.015 - 0.055, x * 1.015 + 0.055, zOf(u0), y0 - 0.28, zOf(u1), y1 - 0.28, 0.085);
  }
}

// 2. Rudder, tiller, propeller
addBox('rudder_blade', 0, WOOD_DARK, -0.055, 0.055, yOf(2.0), yOf(24.0), zOf(97.2), zOf(90.5));
addCylY('rudder_post', 2, IRON, 0, zOf(92.0), yOf(22.0), yOf(43.5), 0.065);
addBox('tiller_arm', 0, WOOD_DARK, -0.045, 0.045, yOf(40.5), yOf(42.8), zOf(98.8), zOf(88.0));
addBox('prop_hub', 3, BRONZE, -0.09, 0.09, yOf(5.0), yOf(9.8), zOf(89.5), zOf(85.0));
addBox('prop_blade_a', 3, BRONZE, -0.035, 0.035, yOf(2.5), yOf(14.0), zOf(88.6), zOf(86.6));
addBox('prop_blade_b', 3, BRONZE, -0.30, 0.30, yOf(6.2), yOf(8.6), zOf(88.6), zOf(86.6));

// 3. Wheelhouse aft (clean peeling white plank swatch 0, zero orange leak! Multi-pane glass windows + frames!)
const cabZ0 = zOf(77.4), cabZ1 = zOf(62.2);
addBox('cabin_body', 0, WHITE, -0.82, 0.82, yOf(31.5), yOf(52.2), cabZ0, cabZ1);
addBox('cabin_skirt', 1, BLUE, -0.835, 0.835, yOf(31.5), yOf(34.6), cabZ0 - 0.015, cabZ1 + 0.015);
addBox('cabin_roof', 0, WHITE, -0.88, 0.88, yOf(51.9), yOf(54.2), zOf(78.4), zOf(61.2));
addBox('cabin_roof_rail_f', 0, WOOD_DARK, -0.88, 0.88, yOf(54.2), yOf(55.7), zOf(62.0), zOf(60.9));
addBox('cabin_roof_rail_b', 0, WOOD_DARK, -0.88, 0.88, yOf(54.2), yOf(55.7), zOf(78.2), zOf(77.1));
for (const sgn of [-1, 1]) {
  addBox(`cabin_roof_rail_${sgn > 0 ? 'l' : 'r'}`, 0, WOOD_DARK, sgn * 0.84 - 0.04, sgn * 0.84 + 0.04, yOf(54.2), yOf(55.7), zOf(78.2), zOf(60.9));
}
// Front 3 glazed windows
for (let i = 0; i < 3; i++) {
  const wx = -0.50 + i * 0.50;
  addBox(`cabin_win_f_frame_${i}`, 1, [0.85, 0.88, 0.92], wx - 0.20, wx + 0.20, yOf(42.5), yOf(50.2), cabZ1 - 0.02, cabZ1 + 0.035);
  addBox(`cabin_win_f_glass_${i}`, 2, GLASS, wx - 0.16, wx + 0.16, yOf(43.2), yOf(49.5), cabZ1 - 0.01, cabZ1 + 0.048);
}
// Back 2 glazed windows (matching stern drawing!)
for (const [idx, wx] of [[0, -0.38], [1, 0.38]]) {
  addBox(`cabin_win_b_frame_${idx}`, 1, [0.85, 0.88, 0.92], wx - 0.21, wx + 0.21, yOf(43.2), yOf(49.8), cabZ0 - 0.035, cabZ0 + 0.02);
  addBox(`cabin_win_b_glass_${idx}`, 2, GLASS, wx - 0.16, wx + 0.16, yOf(43.9), yOf(49.1), cabZ0 - 0.048, cabZ0 + 0.01);
}
// Side windows + wheelhouse door (both port & starboard)
for (const sgn of [-1, 1]) {
  const sx = sgn * 0.82;
  addBox(`cabin_door_${sgn > 0 ? 'l' : 'r'}`, 0, [0.92, 0.90, 0.86], sx - 0.025, sx + 0.025, yOf(33.5), yOf(50.0), zOf(72.0), zOf(67.2));
  addBox(`cabin_door_win_${sgn > 0 ? 'l' : 'r'}`, 2, GLASS, sx - 0.042, sx + 0.042, yOf(43.2), yOf(48.8), zOf(71.0), zOf(68.2));
  for (const [idx, uz] of [[0, 64.8], [1, 74.8]]) {
    addBox(`cabin_side_win_${sgn > 0 ? 'l' : 'r'}_${idx}`, 2, GLASS, sx - 0.042, sx + 0.042, yOf(43.2), yOf(49.2), zOf(uz + 1.5), zOf(uz - 1.5));
  }
}

// 4. Foredeck hatch, flanged cylindrical iron hand winch, banded wooden fish crates
addBox('fore_hatch', 0, WOOD_DARK, -0.45, 0.45, yOf(32.5), yOf(36.2), zOf(48.0), zOf(39.0));
addBox('winch_base', 2, IRON, -0.34, 0.34, yOf(32.5), yOf(35.8), zOf(26.0), zOf(20.0));
addBox('winch_side_l', 2, IRON, 0.24, 0.33, yOf(35.0), yOf(43.2), zOf(24.8), zOf(21.2));
addBox('winch_side_r', 2, IRON, -0.33, -0.24, yOf(35.0), yOf(43.2), zOf(24.8), zOf(21.2));
const wy = yOf(39.8), wz = zOf(23.0);
pieces.push({ name: 'winch_drum', swatch: 3, colour: BRONZE, turn: [0, 0, -90], depth: [], rows: [[-wy, 0.25, wz, 0.16, 0.16], [-wy, -0.25, wz, 0.16, 0.16]] });
pieces.push({ name: 'winch_flange_l', swatch: 2, colour: IRON, turn: [0, 0, -90], depth: [], rows: [[-wy, 0.24, wz, 0.24, 0.24], [-wy, 0.20, wz, 0.24, 0.24]] });
pieces.push({ name: 'winch_flange_r', swatch: 2, colour: IRON, turn: [0, 0, -90], depth: [], rows: [[-wy, -0.20, wz, 0.24, 0.24], [-wy, -0.24, wz, 0.24, 0.24]] });
for (const [tag, x0, x1] of [['l', 0.54, 0.98], ['r', -0.98, -0.54]]) {
  addBox(`fish_crate_${tag}`, 0, WOOD, x0, x1, yOf(32.5), yOf(39.5), zOf(56.0), zOf(47.0));
  addBox(`fish_crate_band_${tag}`, 2, WOOD_DARK, x0 - 0.012, x1 + 0.012, yOf(38.0), yOf(39.6), zOf(56.2), zOf(46.8));
}

// 5. Mast + cargo boom + rigging wire stays
addCylY('mast', 0, WOOD_DARK, 0, zOf(36.5), yOf(32), yOf(100.0), 0.088);
addCylY('mast_cap', 2, IRON, 0, zOf(36.5), yOf(97.0), yOf(100.0), 0.105);
addCylY('mast_collar', 2, IRON, 0, zOf(36.5), yOf(51.5), yOf(55.5), 0.115);
addSideBar('cargo_boom', 0, WOOD_DARK, -0.05, 0.05, zOf(37.0), yOf(54.0), zOf(65.5), yOf(66.5), 0.09);
addSideBar('forestay', 3, BRONZE, -0.018, 0.018, zOf(36.5), yOf(92.0), zOf(3.8), yOf(42.5), 0.036);
addSideBar('backstay', 3, BRONZE, -0.018, 0.018, zOf(36.5), yOf(92.0), zOf(65.5), yOf(66.5), 0.032);
for (const sgn of [-1, 1]) {
  addFrontBar(`shroud_${sgn > 0 ? 'l' : 'r'}`, 3, BRONZE, 0, yOf(92.0), sgn * 1.48, yOf(36.5), zOf(38.0), zOf(36.0), 0.036);
}

// 6. Four hanging fenders (two per side)
for (const sgn of [-1, 1]) {
  for (const [idx, u] of [[0, 39], [1, 69]]) {
    const fx = sgn * (halfBeamAt(u) + 0.12);
    const fz = zOf(u);
    addCylY(`fender_${sgn > 0 ? 'l' : 'r'}_${idx}`, 0, FENDER, fx, fz, yOf(21.0), yOf(32.5), 0.16);
    addBox(`fender_rope_${sgn > 0 ? 'l' : 'r'}_${idx}`, 2, IRON, fx * 0.94 - 0.025, fx * 0.94 + 0.025, yOf(31.5), yOf(38.5), fz - 0.025, fz + 0.025);
  }
}

writeFileSync(new URL('./prop.json', import.meta.url), JSON.stringify(pieces, null, 1) + '\n');
console.log(`fishing-boat prop.json (r4): ${pieces.length} pieces`);
