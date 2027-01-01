// Parametric forklift prop.json (round 5 — no side/back paint smear on chassis, rounded counterweight, layered steel wheel hubs, tilted wheel).
// Side: x=54..665 (w=612), y=144..575 (h=432), brief.long=3.0 m -> scale 204 px/m, height 2.118 m.
import { writeFileSync } from 'node:fs';

const S = 612 / 3.0;
const zOf = (uPct) => 1.5 - (uPct / 100) * 3.0;
const yOf = (vPct) => (vPct / 100) * (432 / S);

const YELLOW = [1, 1, 1];
const DARK_MATTE = [0.86, 0.86, 0.88];
const GUNMETAL = [0.88, 0.88, 0.90];
const RIM_STEEL = [0.76, 0.77, 0.80];
const BARE = [1, 1, 1];
const AMBER = [1.0, 0.58, 0.08];
const WHITE_LAMP = [1.0, 0.97, 0.85];
const RED_LAMP = [0.85, 0.14, 0.10];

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
const addBox = (name, swatch, colour, x0, x1, y0, y1, z0, z1, paint) => {
  pieces.push({ name, swatch, colour, ...(paint ? { paint } : {}), depth: [z0, z1], rows: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
};
// Horizontal planform slab: turn [90,0,0] maps (lx, ly, lz) -> (lx, -lz, ly)
const addHorizPoly = (name, swatch, colour, y0, y1, xzPts, paint) => {
  pieces.push({ name, swatch, colour, ...(paint ? { paint } : {}), turn: [90, 0, 0], depth: [-y1, -y0], rows: convexCCW(xzPts) });
};
const addSidePoly = (name, swatch, colour, x0, x1, zPtsY, paint) => {
  const pts = convexCCW(zPtsY.map(([wz, wy]) => [-wz, wy]));
  pieces.push({ name, swatch, colour, ...(paint ? { paint } : {}), turn: [0, 90, 0], depth: [x0, x1], rows: pts });
};
const addCylY = (name, swatch, colour, cx, cz, y0, y1, rx, rz = rx) => {
  pieces.push({ name, swatch, colour, depth: [], rows: [[cx, y1, cz, rx, rz], [cx, y0, cz, rx, rz]] });
};
const addWheel = (name, cx, cy, cz, wHalf, r, rimR) => {
  pieces.push({ name: `${name}_tire`, swatch: 1, colour: DARK_MATTE, turn: [0, 0, -90], depth: [], rows: [[-cy, cx + wHalf, cz, r, r], [-cy, cx - wHalf, cz, r, r]] });
  pieces.push({ name: `${name}_rim`, swatch: 2, colour: RIM_STEEL, turn: [0, 0, -90], depth: [], rows: [[-cy, cx + wHalf + 0.015, cz, rimR, rimR], [-cy, cx - wHalf - 0.015, cz, rimR, rimR]] });
  pieces.push({ name: `${name}_hub`, swatch: 3, colour: [0.82, 0.80, 0.78], turn: [0, 0, -90], depth: [], rows: [[-cy, cx + wHalf + 0.026, cz, rimR * 0.44, rimR * 0.44], [-cy, cx - wHalf - 0.026, cz, rimR * 0.44, rimR * 0.44]] });
  pieces.push({ name: `${name}_cap`, swatch: 2, colour: [0.50, 0.50, 0.54], turn: [0, 0, -90], depth: [], rows: [[-cy, cx + wHalf + 0.032, cz, rimR * 0.20, rimR * 0.20], [-cy, cx - wHalf - 0.032, cz, rimR * 0.20, rimR * 0.20]] });
};
const addSideBar = (name, swatch, colour, x0, x1, zA, yA, zB, yB, thick) => {
  const dz = zB - zA, dy = yB - yA, l = Math.hypot(dz, dy) || 1;
  const nz = -dy / l * thick * 0.5, ny = dz / l * thick * 0.5;
  addSidePoly(name, swatch, colour, x0, x1, [[zA - nz, yA - ny], [zB - nz, yB - ny], [zB + nz, yB + ny], [zA + nz, yA + ny]]);
};

// 1. Yellow chassis & rounded counterweight (clean chipped safety-yellow swatch 0 — zero side-projection blue/stripe smear!)
const cwXZ = [];
const zCWFront = zOf(74.0), zCWBack = zOf(99.0), zCWCurve = zOf(88.0);
cwXZ.push([-0.54, zCWFront], [0.54, zCWFront], [0.54, zCWCurve]);
for (let i = 1; i <= 7; i++) {
  const a = (i / 8) * Math.PI * 0.5;
  cwXZ.push([Math.cos(a) * 0.54, zCWCurve + Math.sin(a) * (zCWBack - zCWCurve)]);
}
for (let i = 1; i <= 8; i++) {
  const a = Math.PI * 0.5 + (i / 8) * Math.PI * 0.5;
  cwXZ.push([Math.cos(a) * 0.54, zCWCurve + Math.sin(a) * (zCWBack - zCWCurve)]);
}
addHorizPoly('chassis_rear_low', 2, GUNMETAL, yOf(10.0), yOf(20.0), cwXZ.map(([x, z]) => [x * 0.90, z + 0.01]));
addHorizPoly('chassis_rear_main', 0, YELLOW, yOf(20.0), yOf(47.2), cwXZ);
addHorizPoly('chassis_rear_cap', 0, YELLOW, yOf(46.8), yOf(49.2), cwXZ.map(([x, z]) => [x * 0.92, z * 0.992]));
// Subtle rear recessed grille trim (matte dark metal, no backdrop leak)
addBox('rear_vent_upper', 2, [0.46, 0.46, 0.48], -0.30, 0.30, yOf(34.5), yOf(41.0), zOf(99.2), zOf(94.5));
addBox('rear_vent_lower', 1, [0.55, 0.55, 0.58], -0.18, 0.18, yOf(13.0), yOf(18.5), zOf(99.2), zOf(94.5));
addBox('rear_step_l', 2, GUNMETAL, 0.24, 0.42, yOf(12.5), yOf(17.5), zOf(98.5), zOf(94.5));
addBox('rear_step_r', 2, GUNMETAL, -0.42, -0.24, yOf(12.5), yOf(17.5), zOf(98.5), zOf(94.5));

// Side yellow chassis mid & front fenders (clean swatch 0)
addSidePoly('chassis_mid', 0, YELLOW, -0.545, 0.545, [
  [zOf(43), yOf(10)], [zOf(75.5), yOf(10)], [zOf(75.5), yOf(38)], [zOf(58), yOf(33.5)], [zOf(43), yOf(29)],
]);
addSidePoly('chassis_front', 0, YELLOW, -0.56, 0.56, [
  [zOf(28.5), yOf(10)], [zOf(45), yOf(10)], [zOf(45), yOf(32)], [zOf(33), yOf(32)], [zOf(28.5), yOf(24)],
]);
addSidePoly('hood_yellow', 0, YELLOW, -0.44, 0.44, [
  [zOf(61), yOf(31)], [zOf(79.5), yOf(31)], [zOf(78.5), yOf(41.5)], [zOf(63), yOf(41.5)], [zOf(61), yOf(36.5)],
]);
// Dark side trim stripe along rocker edge (gives visual depth echoing master drawing!)
addSidePoly('rocker_trim_l', 2, [0.58, 0.58, 0.60], 0.53, 0.562, [
  [zOf(48), yOf(14)], [zOf(73), yOf(14)], [zOf(73), yOf(19)], [zOf(48), yOf(19)],
]);
addSidePoly('rocker_trim_r', 2, [0.58, 0.58, 0.60], -0.562, -0.53, [
  [zOf(48), yOf(14)], [zOf(73), yOf(14)], [zOf(73), yOf(19)], [zOf(48), yOf(19)],
]);
// Subtle yellow rear fender lip & dark footwell/dashboard cowl
addBox('footwell', 2, GUNMETAL, -0.46, 0.46, yOf(20), yOf(26), zOf(59), zOf(37));
addSidePoly('dash_cowl', 2, GUNMETAL, -0.32, 0.32, [
  [zOf(38), yOf(24)], [zOf(49), yOf(24)], [zOf(50), yOf(48)], [zOf(43), yOf(50)], [zOf(38), yOf(42)],
]);

// 2. Solid rubber tires (exact pixel centers: front u=40.85%, rear u=86.9%)
const fR = yOf(15.2), fZ = zOf(40.85);
const rR = yOf(11.4), rZ = zOf(86.9);
addWheel('wheel_fl',  0.495, fR, fZ, 0.105, fR, fR * 0.56);
addWheel('wheel_fr', -0.495, fR, fZ, 0.105, fR, fR * 0.56);
addWheel('wheel_rl',  0.465, rR, rZ, 0.090, rR, rR * 0.55);
addWheel('wheel_rr', -0.465, rR, rZ, 0.090, rR, rR * 0.55);

// 3. Twin vertical mast channels (slightly forward to match fit.png)
for (const [tag, x] of [['l', 0.31], ['r', -0.31]]) {
  addBox(`mast_outer_${tag}`, 2, GUNMETAL, x - 0.06, x + 0.06, yOf(9), yOf(93), zOf(38.4), zOf(29.0));
  addBox(`mast_inner_${tag}`, 3, BARE, x - 0.032, x + 0.032, yOf(14), yOf(94), zOf(36.5), zOf(30.0));
}
addBox('mast_top_beam', 2, GUNMETAL, -0.38, 0.38, yOf(88), yOf(93), zOf(40.2), zOf(29.0));
addBox('mast_mid_beam', 2, GUNMETAL, -0.35, 0.35, yOf(54), yOf(58), zOf(38.4), zOf(29.8));
addCylY('lift_cylinder', 3, BARE, 0, zOf(34.0), yOf(12), yOf(87), 0.026);
addCylY('pulley_l', 2, GUNMETAL, 0.14, zOf(33.5), yOf(80), yOf(87), 0.044);
addCylY('pulley_r', 2, GUNMETAL, -0.14, zOf(33.5), yOf(80), yOf(87), 0.044);
addBox('chain_l', 3, BARE, 0.125, 0.155, yOf(28), yOf(87), zOf(33.6), zOf(32.2));
addBox('chain_r', 3, BARE, -0.155, -0.125, yOf(28), yOf(87), zOf(33.6), zOf(32.2));
for (const [tag, x] of [['l', 0.37], ['r', -0.37]]) {
  addSideBar(`tilt_cyl_${tag}`, 3, BARE, x - 0.032, x + 0.032, zOf(46), yOf(26), zOf(35), yOf(34), 0.068);
}

// 4. Forks, backrest, carriage (overlaps mast cleanly)
addBox('carriage_bot', 2, GUNMETAL, -0.46, 0.46, yOf(9), yOf(14), zOf(31.8), zOf(26.5));
addBox('carriage_top', 2, GUNMETAL, -0.46, 0.46, yOf(27), yOf(32), zOf(31.8), zOf(26.5));
addBox('backrest_top', 2, GUNMETAL, -0.46, 0.46, yOf(44), yOf(47.5), zOf(30.4), zOf(26.2));
for (let i = 0; i < 6; i++) {
  const bx = -0.42 + (i / 5) * 0.84;
  addBox(`backrest_bar_${i}`, 2, GUNMETAL, bx - 0.017, bx + 0.017, yOf(11), yOf(46.5), zOf(30.0), zOf(26.5));
}
for (const [tag, x] of [['l', 0.25], ['r', -0.25]]) {
  addSidePoly(`fork_blade_${tag}`, 3, BARE, x - 0.052, x + 0.052, [
    [zOf(0.2), yOf(5.8)], [zOf(28.8), yOf(5.8)], [zOf(28.8), yOf(8.8)], [zOf(0.2), yOf(6.8)],
  ]);
  addBox(`fork_shank_${tag}`, 3, BARE, x - 0.052, x + 0.052, yOf(5.8), yOf(32), zOf(28.8), zOf(25.8));
}

// 5. Overhead roll cage (tightened A-post rake to match fit.png)
for (const [tag, x] of [['l', 0.445], ['r', -0.445]]) {
  addSideBar(`cage_front_${tag}`, 2, GUNMETAL, x - 0.036, x + 0.036, zOf(42.8), yOf(38), zOf(52.5), yOf(90), 0.068);
  addSideBar(`cage_rear_${tag}`, 2, GUNMETAL, x - 0.036, x + 0.036, zOf(80.8), yOf(45), zOf(79.5), yOf(90), 0.070);
  addSideBar(`cage_rail_${tag}`, 2, GUNMETAL, x - 0.038, x + 0.038, zOf(52.1), yOf(90.5), zOf(84.3), yOf(90.5), 0.072);
}
for (const u of [53, 60, 68, 76, 83]) {
  addBox(`roof_cross_${u}`, 2, GUNMETAL, -0.47, 0.47, yOf(89.0), yOf(92.0), zOf(u + 1.5), zOf(u - 1.5));
}
for (const x of [-0.26, 0, 0.26]) {
  addBox(`roof_slat_${Math.round(x * 100)}`, 2, GUNMETAL, x - 0.022, x + 0.022, yOf(89.5), yOf(92.2), zOf(84), zOf(52));
}

// Amber beacon centered & level
addCylY('beacon_base', 2, GUNMETAL, 0, zOf(76.0), yOf(91.5), yOf(94.2), 0.070);
addCylY('beacon_dome', 0, AMBER, 0, zOf(76.0), yOf(94.0), yOf(100.0), 0.058);

// Headlights, mirrors, taillights
for (const [tag, x] of [['l', 0.48], ['r', -0.48]]) {
  addBox(`headlight_body_${tag}`, 2, GUNMETAL, x - 0.048, x + 0.048, yOf(74), yOf(81), zOf(53.5), zOf(48.0));
  addBox(`headlight_lens_${tag}`, 3, WHITE_LAMP, x - 0.038, x + 0.038, yOf(75), yOf(80), zOf(48.3), zOf(47.2));
  const mx0 = x > 0 ? x + 0.03 : x - 0.11;
  const mx1 = x > 0 ? x + 0.11 : x - 0.03;
  addBox(`mirror_arm_${tag}`, 2, GUNMETAL, x > 0 ? x - 0.04 : x - 0.06, x > 0 ? x + 0.06 : x + 0.04, yOf(73), yOf(75), zOf(55.0), zOf(50.0));
  addBox(`mirror_${tag}`, 1, DARK_MATTE, mx0, mx1, yOf(69), yOf(79), zOf(55.5), zOf(53.2));
  addBox(`taillight_${tag}`, 0, RED_LAMP, x * 0.72 - 0.055, x * 0.72 + 0.055, yOf(86), yOf(89.5), zOf(83.2), zOf(80.8));
}

// 6. Contoured seat, steering column, tilted wheel, hydraulic levers
addBox('seat_base', 2, GUNMETAL, -0.17, 0.17, yOf(41), yOf(46.5), zOf(76.5), zOf(64.5));
addSidePoly('seat_cushion', 1, DARK_MATTE, -0.19, 0.19, [
  [zOf(63.2), yOf(46.5)], [zOf(77.0), yOf(46.5)], [zOf(76.5), yOf(51.5)], [zOf(65.0), yOf(51.0)], [zOf(63.2), yOf(49.2)],
]);
addSidePoly('seat_back', 1, DARK_MATTE, -0.175, 0.175, [
  [zOf(73.2), yOf(49.5)], [zOf(77.5), yOf(49.5)], [zOf(78.6), yOf(58.5)], [zOf(77.5), yOf(63.5)], [zOf(74.2), yOf(64.0)], [zOf(73.6), yOf(56.0)],
]);
for (const [tag, x] of [['l', 0.175], ['r', -0.175]]) {
  addSidePoly(`seat_bolster_${tag}`, 1, [0.76, 0.76, 0.78], x - 0.025, x + 0.025, [
    [zOf(65.0), yOf(49.5)], [zOf(75.5), yOf(49.5)], [zOf(75.5), yOf(53.0)], [zOf(66.5), yOf(52.2)],
  ]);
}
addSideBar('steer_col', 2, GUNMETAL, -0.028, 0.028, zOf(48.5), yOf(43), zOf(55.5), yOf(60.5), 0.056);
const swY = yOf(60.2), swZ = zOf(55.4);
pieces.push({
  name: 'steer_wheel', swatch: 1, colour: DARK_MATTE,
  turn: [-22, 0, 0], about: [0, swY, swZ], depth: [],
  rows: [[0, swY + 0.015, swZ, 0.14, 0.14], [0, swY - 0.015, swZ, 0.14, 0.14]],
});
for (let i = 0; i < 3; i++) {
  const lx = -0.18 + i * 0.045;
  addSideBar(`lever_${i}`, 2, GUNMETAL, lx - 0.011, lx + 0.011, zOf(48), yOf(43), zOf(45), yOf(55), 0.022);
}

writeFileSync(new URL('./prop.json', import.meta.url), JSON.stringify(pieces, null, 1) + '\n');
console.log(`forklift prop.json (r5): ${pieces.length} pieces`);
