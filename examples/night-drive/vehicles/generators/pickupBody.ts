/**
 * Parametric unbadged crew-cab pickup body generator (pure TypeScript, zero Three.js imports).
 * Numbers in (`PickupBodySpec`), plain typed arrays out (`VehicleBodyArrays`) — built from the exact
 * same `geo.ts` bicubic B-spline `Surf`, `loft`, `lathe`, `plate`, `rbox`, and `tube` primitives as
 * `buildSedanBody()`.
 *
 * Working frame (matching `geo.ts`): `x` forward, `y` left, `z` up (meters).
 * Output buckets are converted by `MeshCollector` into Three.js car frame (`+X` left, `+Y` up, `+Z` forward).
 */
import type { Pt2 } from '../headstart/cdt2d';
import {
  add3, cross3, dot3, gridF, interp1, lathe, loft, makeFrame, mergeG, MeshCollector, mul3,
  place, plate, rbox, rotG, rrect, scaleG, shiftG, sm, spline2, spline3, sub3, Surf, tube, unit3,
  vnorm, type GeomData, type Tri3, type V3,
} from '../headstart/geo';
import type { VehicleBodyArrays, VehicleBodySpec } from '../headstart/sedanBody';

export interface PickupBodySpec {
  wheelbase: number;
  length: number;
  width: number;
  height: number;
  bedLength: number;
  groundClearance: number;
  wheelRadius: number;
  wheelWidth: number;
  spokePairs: number;
  treadBlocks: number;
  grilleBars: number;
}

export const DEFAULT_PICKUP_SPEC: PickupBodySpec = {
  wheelbase: 3.68,
  length: 5.88,
  width: 2.02,
  height: 1.92,
  bedLength: 1.72,
  groundClearance: 0.28,
  wheelRadius: 0.42,
  wheelWidth: 0.275,
  spokePairs: 6,
  treadBlocks: 44,
  grilleBars: 4,
};

const toCarXYZ = (p: V3): [number, number, number] => [p[1], p[2], p[0]];

/** Sample a Surf into a clean smooth quad mesh with analytical/finite-diff normals. */
function surfMesh(
  surf: Surf,
  sSteps: number,
  vSteps: number,
  s0 = 0,
  s1 = surf.ns - 1,
  v0 = 0,
  v1 = surf.nv - 1,
  off = 0,
): GeomData {
  const V: V3[] = [];
  const N: V3[] = [];
  for (let i = 0; i <= sSteps; i++) {
    const s = s0 + ((s1 - s0) * i) / sSteps;
    for (let j = 0; j <= vSteps; j++) {
      const v = v0 + ((v1 - v0) * j) / vSteps;
      const pn = surf.pn(s, v, off);
      V.push(pn.p);
      N.push(pn.n);
    }
  }
  const F = gridF(sSteps + 1, vSteps + 1);
  // Orient consistently against surf.pn normals.
  const mid = F[Math.floor(F.length / 2)];
  const c = cross3(sub3(V[mid[1]], V[mid[0]]), sub3(V[mid[2]], V[mid[0]]));
  if (dot3(c, N[mid[0]]) < 0) return { V, F: F.map((f) => [f[0], f[2], f[1]]), N };
  return { V, F, N };
}

/** Add a recessed dark shut-line seam strip hugging a surface along a polyline of `(x, z)` points. */
function shutLine(M: MeshCollector, pts: V3[], r = 0.0045, mirror = true): void {
  M.add('body', 'dark', tube(pts, r, 5, false, [0, 1, 0]), mirror);
}

/** Curved wheel-arch fender flare + inner recessed wheel-well liner. */
function addArchFlareAndLiner(
  M: MeshCollector,
  ax: number,
  hub: number,
  archR: number,
  sideY: number,
  innerY: number,
  detail: number,
): void {
  const na = detail >= 3 ? 28 : 16;
  const angs = Array.from({ length: na }, (_, i) => ((-16 + (212 * i) / (na - 1)) * Math.PI) / 180);
  // Sculpted painted lip flare wrapping the wheel opening.
  const secs: V3[][] = angs.map((a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = ax + archR * ca;
    const rz = hub + archR * sa;
    const prof: [number, number][] = [
      [0.0, -0.055], [0.048, -0.048], [0.068, 0.00], [0.048, 0.042], [-0.015, 0.052],
    ];
    return prof.map(([dr, dy]): V3 => [rx + ca * dr, sideY + dy, rz + sa * dr]);
  });
  M.add('body', 'trim', loft(secs, [true, true], true), true);

  // Dark inner arch liner cylinder segment.
  const wV: V3[] = [];
  for (const y of [sideY + 0.01, innerY]) {
    for (const a of angs) wV.push([ax + (archR - 0.012) * Math.cos(a), y, hub + (archR - 0.012) * Math.sin(a)]);
  }
  let wF = gridF(2, na);
  const wN = wV.map((v) => unit3([ax - v[0], 0, hub - v[2]]));
  if (dot3(cross3(sub3(wV[wF[0][1]], wV[wF[0][0]]), sub3(wV[wF[0][2]], wV[wF[0][0]])), wN[0]) < 0) {
    wF = wF.map((f) => [f[0], f[2], f[1]]);
  }
  M.add('body', 'under', { V: wV, F: wF, N: wN }, true);

  // Inner backing wall cap.
  const innerRing = wV.slice(na);
  const capV: V3[] = [...innerRing, [ax, innerY, hub]];
  let capF: Tri3[] = Array.from({ length: na - 1 }, (_, i) => [i, i + 1, na]);
  if (cross3(sub3(capV[capF[0][1]], capV[capF[0][0]]), sub3(capV[capF[0][2]], capV[capF[0][0]]))[1] < 0) {
    capF = capF.map((f) => [f[0], f[2], f[1]]);
  }
  M.add('body', 'under', { V: capV, F: capF, N: capV.map((): V3 => [0, -1, 0]) }, true);
}

/** True-profile all-terrain truck tire + 6-spoke-pair alloy + lug nuts + hub + vented brake rotor/caliper. */
export function addTruckWheel(
  M: MeshCollector,
  part: string,
  brakePart: string,
  r: number,
  w: number,
  spokePairs: number,
  treadBlocks: number,
  detail = 3,
): void {
  const hw = w * 0.5;
  const rr = r * 0.59;
  const n = detail >= 3 ? 34 : 20;
  const rSc = r / 0.42;
  const wSc = w / 0.275;
  const prof: Pt2[] = [
    [rr - 0.005, hw * 0.78], [rr + 0.015, hw * 0.90], [rr + (r - rr) * 0.38, hw],
    [r - 0.055 * rSc, hw * 0.98], [r - 0.022 * rSc, hw * 0.88], [r - 0.006, hw * 0.72],
    [r, hw * 0.56], [r - 0.012, hw * 0.42], [r, hw * 0.30], [r - 0.012, hw * 0.14], [r, hw * 0.04],
    [r, -hw * 0.04], [r - 0.012, -hw * 0.14], [r, -hw * 0.30], [r - 0.012, -hw * 0.42], [r, -hw * 0.56],
    [r - 0.006, -hw * 0.72], [r - 0.022 * rSc, -hw * 0.88], [r - 0.055 * rSc, -hw * 0.98],
    [rr + (r - rr) * 0.38, -hw], [rr + 0.015, -hw * 0.90], [rr - 0.005, -hw * 0.78],
  ];
  M.add(part, 'tire', lathe(prof, n, 'y', 48), true);

  if (detail >= 3) {
    const blocks: GeomData[] = [];
    for (let i = 0; i < treadBlocks; i++) {
      for (const s of [-1, 1]) {
        const b = rbox(0.024 * rSc, 0.013 * rSc, 0.046 * wSc, 0.003, 1, 1);
        const q: GeomData = {
          V: b.V.map((v) => [v[0], v[2] + s * hw * 0.78, v[1] + r - 0.008 * rSc]),
          F: b.F.map((f) => [f[0], f[2], f[1]]),
          N: b.N.map((nv) => [nv[0], nv[2], nv[1]]),
        };
        const t1 = rotG(q, 'x', -s * 14, [0, s * hw * 0.78, r - 0.008 * rSc]);
        blocks.push(rotG(t1, 'y', (360 / treadBlocks) * i + (s < 0 ? 180 / treadBlocks : 0)));
      }
    }
    M.add(part, 'tire', mergeG(blocks), true);
  }

  // Machined barrel + recessed lip.
  const barrel: Pt2[] = [
    [rr - 0.004, hw * 0.76], [rr + 0.006, hw * 0.84], [rr + 0.002, hw * 0.90],
    [rr - 0.014, hw * 0.82], [rr - 0.026, hw * 0.45], [rr - 0.032, -hw * 0.55], [rr, -hw * 0.78],
  ];
  M.add(part, 'alloy', lathe(barrel, n, 'y', 55), true);

  const spokes: GeomData[] = [];
  const stepDeg = 360 / spokePairs;
  for (let i = 0; i < spokePairs; i++) {
    for (const s of [-1, 1]) {
      const secs: V3[][] = [0, 0.35, 0.7, 1].map((t) => {
        const rad = rr * (0.24 + 0.70 * t);
        const ang = s * (0.04 + 0.14 * t);
        const y = hw * (0.48 + 0.24 * Math.sin(t * 2.0));
        const wd = 0.019 * rSc * (1.0 - 0.18 * t);
        const dp = 0.026 * wSc;
        const p2: Pt2[] = [[-wd, -dp], [-wd, 0], [wd, 0], [wd, -dp]];
        const c = Math.cos(ang), q = Math.sin(ang);
        return p2.map(([u, v]): V3 => [rad * q + u * c, y + v, rad * c - u * q]);
      });
      spokes.push(rotG(loft(secs, [false, false]), 'y', stepDeg * i));
    }
  }
  M.add(part, 'alloy', mergeG(spokes), true);
  M.add(part, 'black', lathe([[1e-4, hw * 0.58], [0.048 * rSc, hw * 0.56], [0.056 * rSc, hw * 0.44]], 18), true);
  if (detail >= 3) {
    for (let i = 0; i < 6; i++) {
      const lug = lathe([[1e-4, hw * 0.58], [0.010 * rSc, hw * 0.57], [0.012 * rSc, hw * 0.44]], 6, 'y', 20);
      M.add(part, 'chrome', rotG(shiftG(lug, [0, 0, 0.072 * rSc]), 'y', i * 60), true);
    }
  }

  // Brake rotor & caliper.
  M.add(brakePart, 'disc', lathe([[rr * 0.38, hw * 0.26], [rr * 0.76, hw * 0.26], [rr * 0.76, hw * 0.06], [rr * 0.38, hw * 0.06]], detail >= 3 ? 28 : 16), true);
  M.add(brakePart, 'caliper', rotG(rbox(0.08 * rSc, hw * 0.36, 0.14 * rSc, 0.015, 2, 1, makeFrame([rr * 0.68, hw * 0.20, 0])), 'y', 200), true);
}

/**
 * Pure parametric generator for an unbadged crew-cab pickup truck (`Float32Array`/`Uint32Array`).
 */
export function buildPickupBody(specInput?: Partial<PickupBodySpec>, opts?: { detail?: 1 | 2 | 3 }): VehicleBodyArrays {
  const sp: PickupBodySpec = { ...DEFAULT_PICKUP_SPEC, ...specInput };
  const detail = opts?.detail ?? 3;
  const M = new MeshCollector();

  const hw = sp.width * 0.5;       // 1.01
  const r = sp.wheelRadius;        // 0.42
  const tw = sp.wheelWidth;        // 0.275
  const hub = r;
  const archR = r + 0.065;
  const track = hw - tw * 0.56;
  const fx = sp.wheelbase * 0.5 + 0.16; // ~2.00
  const rx = fx - sp.wheelbase;         // ~-1.68
  const xFront = fx + 0.94;             // ~2.94
  const xRear = rx - 1.26;              // ~-2.94
  const beltZ = sp.groundClearance + 0.98; // ~1.26
  const hoodZ = sp.groundClearance + 0.92; // ~1.20
  const roofZ = sp.height;                 // ~1.92
  const bedFrontX = xRear + sp.bedLength;  // ~-1.22
  const cabFrontX = fx - 0.54;             // ~1.46 (base of hood / cowl)
  const wsTopX = cabFrontX - 0.66;         // ~0.80
  const cabRearX = bedFrontX + 0.07;       // ~-1.15 (7 cm cab-to-bed shut gap!)
  const rockerZ = sp.groundClearance + 0.08;

  // --- 1. Sculpted front hood (`Surf` bicubic B-spline, flush with grille brow & fenders) ---
  const hoodNet: V3[][] = [0, 0.25, 0.55, 0.85, 1].map((tv) => {
    const x = xFront + 0.01 + (cabFrontX - (xFront + 0.01)) * tv;
    const zEdge = hoodZ - 0.095 * (1 - tv) + 0.06 * tv;
    const zMid = zEdge + 0.06 * Math.sin(Math.PI * (0.20 + tv * 0.70));
    const yMax = hw * (0.94 + 0.03 * tv);
    return [
      [x, 0.0, zMid],
      [x, yMax * 0.36, zMid - 0.010],
      [x, yMax * 0.66, zEdge + 0.022],
      [x, yMax * 0.90, zEdge - 0.012],
      [x, yMax, zEdge - 0.05],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(hoodNet), detail >= 3 ? 12 : 8, detail >= 3 ? 10 : 6), true);

  // --- 2. Sculpted front fenders (curving smoothly over front wheel opening!) ---
  const fendPts: V3[][] = [0, 0.16, 0.35, 0.52, 0.72, 0.88, 1].map((u) => {
    const x = xFront - 0.08 - (xFront - 0.08 - cabFrontX) * u;
    const dx = x - fx;
    const archTop = Math.abs(dx) < archR * 1.05 ? hub + Math.sqrt(Math.max(0.01, archR * archR - dx * dx)) : rockerZ;
    const zBot = Math.max(rockerZ, archTop);
    const zTop = hoodZ - 0.08 * (1 - u) + 0.06 * u;
    const bulge = 0.032 * Math.exp(-Math.pow((Math.abs(dx) - archR * 0.6) / 0.35, 2));
    return [
      [x, hw * 0.91 + bulge * 0.4, zBot],
      [x, hw * 0.98 + bulge, zBot + (zTop - zBot) * 0.35],
      [x, hw * 0.99 + bulge * 0.8, zBot + (zTop - zBot) * 0.72],
      [x, hw * 0.96, zTop],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(fendPts), detail >= 3 ? 14 : 8, 6), true);

  // --- 3. Sculpted rounded front fascia, grille recess & chrome/steel front bumper ---
  const noseSurf = new Surf([0, 0.33, 0.66, 1].map((u) => {
    const y = hw * 0.97 * u;
    const xBack = xFront - 0.16 * u * u;
    return [
      [xBack - 0.02, y, rockerZ + 0.16],
      [xBack + 0.02, y, rockerZ + 0.38],
      [xBack, y, hoodZ - 0.24],
      [xBack - 0.06, y, hoodZ - 0.06],
    ];
  }));
  M.add('body', 'paint', surfMesh(noseSurf, 8, 8), true);

  // Bold sculpted front chrome bumper with lower dark air dam & dual tow hooks.
  M.add('body', 'chrome', place(rbox(0.24, hw * 1.98, 0.24, 0.045, 3, 2), makeFrame([xFront - 0.02, 0, rockerZ + 0.17])));
  M.add('body', 'trim', place(rbox(0.20, hw * 1.86, 0.10, 0.025, 2, 1), makeFrame([xFront - 0.06, 0, rockerZ + 0.03])));
  M.add('body', 'dark', rbox(0.08, 0.10, 0.05, 0.015, 2, 1, makeFrame([xFront + 0.08, 0.42, rockerZ + 0.05])), true);

  // Recessed unbadged grille cavity + satin surround + horizontal louvers + vertical divider mesh.
  const gHalfW = hw * 0.56;
  const gCenterZ = hoodZ - 0.23;
  const gH = 0.32;
  M.add('body', 'dark', place(rbox(0.12, gHalfW * 2, gH, 0.035, 3, 1), makeFrame([xFront - 0.05, 0, gCenterZ])));
  M.add('body', 'satin', place(plate(rrect(gHalfW * 2 + 0.05, gH + 0.05, 0.045, 4), 0.025, 0.008, 2), {
    R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xFront - 0.02, 0, gCenterZ],
  }));
  M.add('body', 'dark', place(plate(rrect(gHalfW * 2 - 0.02, gH - 0.02, 0.032, 4), 0.020, 0.004, 1), {
    R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xFront - 0.01, 0, gCenterZ],
  }));
  for (let i = 0; i < sp.grilleBars; i++) {
    const gz = gCenterZ - gH * 0.34 + (gH * 0.68 * i) / Math.max(1, sp.grilleBars - 1);
    M.add('body', 'satin', rbox(0.04, gHalfW * 1.92, 0.026, 0.008, 2, 1, makeFrame([xFront + 0.015, 0, gz])));
  }

  // Recessed dual-projector LED headlamps + C-shaped DRL + amber corner marker + clear outer lens!
  const hlY = hw * 0.77;
  M.add('body', 'black', place(rbox(0.16, 0.34, 0.30, 0.038, 3, 1), makeFrame([xFront - 0.14, hlY, gCenterZ + 0.01])), true);
  M.add('body', 'dark', place(rbox(0.06, 0.29, 0.25, 0.025, 2, 1), makeFrame([xFront - 0.08, hlY, gCenterZ + 0.01])), true);
  // C-shaped DRL blade hugging outer/top/bottom of housing.
  M.add('body', 'led', tube([[xFront - 0.07, hlY - 0.11, gCenterZ + 0.11], [xFront - 0.08, hlY + 0.12, gCenterZ + 0.11],
    [xFront - 0.10, hlY + 0.13, gCenterZ - 0.10], [xFront - 0.07, hlY - 0.11, gCenterZ - 0.10]], 0.010, 6), true);
  M.add('body', 'amber', rbox(0.05, 0.028, 0.16, 0.008, 2, 1, makeFrame([xFront - 0.12, hlY + 0.135, gCenterZ + 0.01])), true);
  for (const dz of [-0.048, 0.052]) {
    M.add('body', 'chrome', place(lathe([[1e-4, 0.020], [0.028, 0.018], [0.036, 0]], 16, 'z'), {
      R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xFront - 0.068, hlY, gCenterZ + dz],
    }), true);
    M.add('body', 'lowbeam', place(lathe([[1e-4, 0.014], [0.022, 0.012], [0.026, 0]], 14, 'z'), {
      R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xFront - 0.052, hlY, gCenterZ + dz],
    }), true);
  }
  M.add('body', 'lens', place(rbox(0.025, 0.33, 0.29, 0.030, 3, 1), makeFrame([xFront - 0.042, hlY, gCenterZ + 0.01])), true);
  // Lower bumper fog lamps.
  M.add('body', 'black', rbox(0.06, 0.12, 0.075, 0.018, 2, 1, makeFrame([xFront + 0.08, hlY * 0.90, rockerZ + 0.16])), true);
  M.add('body', 'led', rbox(0.02, 0.08, 0.045, 0.012, 2, 1, makeFrame([xFront + 0.105, hlY * 0.90, rockerZ + 0.16])), true);

  // --- 4. Crew-cab lower side body + sculpted doors + curved greenhouse + roof ---
  const cabSideNet = new Surf([0, 0.33, 0.66, 1].map((u) => {
    const x = cabFrontX - (cabFrontX - cabRearX) * u;
    return [
      [x, hw * 0.94, rockerZ],
      [x, hw * 1.00, rockerZ + 0.28],
      [x, hw * 0.99, beltZ - 0.24],
      [x, hw * 0.94, beltZ],
    ];
  }));
  M.add('body', 'paint', surfMesh(cabSideNet, detail >= 3 ? 12 : 6, 6), true);

  // Rocker running board / side step bar.
  M.add('body', 'trim', rbox(cabFrontX - cabRearX - 0.18, 0.16, 0.045, 0.012, 2, 1, makeFrame([(cabFrontX + cabRearX) * 0.5, hw * 0.98, rockerZ - 0.04])), true);
  M.add('body', 'satin', rbox(cabFrontX - cabRearX - 0.24, 0.04, 0.012, 0.004, 2, 1, makeFrame([(cabFrontX + cabRearX) * 0.5, hw * 1.045, rockerZ - 0.03])), true);

  // Shut lines for front/rear crew-cab doors + cab-to-bed gap + hood seams.
  const bPillarX = (cabFrontX + cabRearX) * 0.5 + 0.10;
  for (const sx of [cabFrontX - 0.04, bPillarX, cabRearX + 0.04]) {
    shutLine(M, [[sx, hw * 0.948, rockerZ + 0.04], [sx, hw * 1.006, rockerZ + 0.32], [sx, hw * 0.994, beltZ - 0.22], [sx, hw * 0.946, beltZ - 0.02]], 0.0048);
  }
  shutLine(M, [[cabFrontX - 0.06, hw * 0.915, hoodZ + 0.02], [xFront - 0.10, hw * 0.84, hoodZ - 0.065]], 0.0045);

  // Sculpted upper greenhouse frame (rounded overhanging roof cap + flush tapered A/B/C pillars!).
  const roofW = hw * 0.84;
  const roofNet = new Surf([0, 0.25, 0.5, 0.75, 1].map((u) => {
    const x = wsTopX + 0.05 - (wsTopX + 0.05 - (cabRearX + 0.01)) * u;
    const crown = 0.048 * Math.sin(Math.PI * u);
    return [
      [x, 0, roofZ + crown],
      [x, roofW * 0.45, roofZ + crown * 0.85],
      [x, roofW * 0.86, roofZ - 0.012 + crown * 0.45],
      [x, roofW * 1.02, roofZ - 0.065],
    ];
  }));
  M.add('body', 'paint', surfMesh(roofNet, 10, 8), true);
  // Roof high-mount brake / cargo lamp bar.
  M.add('body', 'black', rbox(0.08, 0.34, 0.042, 0.012, 2, 1, makeFrame([cabRearX + 0.08, 0, roofZ - 0.01])));
  M.add('body', 'tail', rbox(0.025, 0.18, 0.024, 0.006, 2, 1, makeFrame([cabRearX + 0.045, 0, roofZ - 0.01])));

  // Tapered flush A, B, C pillars tucked cleanly beneath the rounded roof rail!
  M.add('body', 'paint', tube([[cabFrontX - 0.03, hw * 0.90, beltZ - 0.02], [wsTopX - 0.01, roofW * 0.95, roofZ - 0.07]], 0.046, 10), true);
  M.add('body', 'black', tube([[bPillarX, hw * 0.92, beltZ - 0.01], [bPillarX - 0.03, roofW * 0.95, roofZ - 0.07]], 0.042, 8), true);
  M.add('body', 'paint', tube([[cabRearX + 0.06, hw * 0.92, beltZ - 0.02], [cabRearX + 0.07, roofW * 0.95, roofZ - 0.07]], 0.068, 10), true);
  // Rear solid cab bulkhead wall below glass.
  M.add('body', 'paint', rbox(0.08, hw * 1.88, beltZ - rockerZ, 0.02, 2, 1, makeFrame([cabRearX + 0.03, 0, (beltZ + rockerZ) * 0.5])));
  // Front windshield glass + black frit seal.
  const wsPts = (inOff: number): V3[][] => [
    [[cabFrontX - 0.02 + inOff, -(hw * 0.89), beltZ], [cabFrontX + 0.05 + inOff, 0, beltZ + 0.01], [cabFrontX - 0.02 + inOff, hw * 0.89, beltZ]],
    [[wsTopX + 0.02 + inOff, -(roofW * 0.94), roofZ - 0.04], [wsTopX + 0.08 + inOff, 0, roofZ - 0.01], [wsTopX + 0.02 + inOff, roofW * 0.94, roofZ - 0.04]],
  ];
  const wsG = new Surf(wsPts(0));
  M.add('glass', 'glass', surfMesh(wsG, 4, 8));
  M.add('body', 'black', tube([[cabFrontX - 0.01, hw * 0.90, beltZ], [cabFrontX + 0.055, 0, beltZ + 0.01], [cabFrontX - 0.01, -hw * 0.90, beltZ]], 0.018, 6));
  M.add('body', 'black', tube([[wsTopX + 0.02, roofW * 0.95, roofZ - 0.04], [wsTopX + 0.085, 0, roofZ - 0.01], [wsTopX + 0.02, -roofW * 0.95, roofZ - 0.04]], 0.022, 6));
  // Side glass + rear cab slider window.
  const sgSurf = new Surf([
    [[cabFrontX - 0.08, hw * 0.91, beltZ + 0.02], [bPillarX, hw * 0.92, beltZ + 0.01], [cabRearX + 0.12, hw * 0.91, beltZ + 0.02]],
    [[wsTopX - 0.02, roofW * 0.97, roofZ - 0.07], [bPillarX - 0.03, roofW * 0.97, roofZ - 0.07], [cabRearX + 0.14, roofW * 0.97, roofZ - 0.07]],
  ]);
  M.add('glass', 'glassdark', surfMesh(sgSurf, 4, 6), true);
  M.add('body', 'black', tube([[cabFrontX - 0.06, hw * 0.92, beltZ + 0.01], [cabRearX + 0.10, hw * 0.92, beltZ + 0.01]], 0.014, 6), true);
  M.add('glass', 'glassdark', rbox(0.025, roofW * 1.80, roofZ - beltZ - 0.14, 0.01, 1, 1, makeFrame([cabRearX + 0.06, 0, (beltZ + roofZ) * 0.5 - 0.02])));
  M.add('body', 'black', rbox(0.032, 0.04, roofZ - beltZ - 0.12, 0.008, 1, 1, makeFrame([cabRearX + 0.06, 0.24, (beltZ + roofZ) * 0.5 - 0.02])), true);

  // Dual windshield wipers + pulled door handles + tow mirrors (live mirror glass!).
  for (const [bx, by, tipY] of [[cabFrontX - 0.02, 0.45, -0.18], [cabFrontX - 0.01, -0.25, -0.72]] as const) {
    M.add('body', 'trim', tube([[bx, by, beltZ + 0.02], [bx - 0.14, (by + tipY) * 0.5, beltZ + 0.13]], 0.009, 5));
    M.add('body', 'rubber', tube([[bx - 0.10, by - 0.08, beltZ + 0.10], [bx - 0.19, tipY, beltZ + 0.16]], 0.007, 5));
  }
  for (const hx of [bPillarX + 0.22, cabRearX + 0.34]) {
    M.add('body', 'paint', rbox(0.20, 0.048, 0.038, 0.012, 2, 1, makeFrame([hx, hw * 1.00, beltZ - 0.16])), true);
    M.add('body', 'dark', rbox(0.14, 0.020, 0.045, 0.008, 1, 1, makeFrame([hx, hw * 0.985, beltZ - 0.16])), true);
  }
  const mCenter: V3 = [cabFrontX - 0.26, hw + 0.24, beltZ + 0.14];
  for (const dz of [-0.075, 0.065]) {
    M.add('body', 'black', tube([[cabFrontX - 0.24, hw * 0.92, beltZ + 0.10 + dz], [mCenter[0], mCenter[1] - 0.08, mCenter[2] + dz]], 0.016, 8), true);
  }
  M.add('body', 'black', rbox(0.11, 0.18, 0.30, 0.026, 3, 1, makeFrame(mCenter)), true);
  M.add('body', 'paint', rbox(0.06, 0.17, 0.14, 0.022, 2, 1, makeFrame([mCenter[0] + 0.03, mCenter[1], mCenter[2] + 0.07])), true);
  M.add('body', 'amber', rbox(0.04, 0.03, 0.22, 0.008, 1, 1, makeFrame([mCenter[0] + 0.035, mCenter[1] + 0.085, mCenter[2]])), true);
  const glassO: V3 = [mCenter[0] - 0.058, mCenter[1], mCenter[2] + 0.01];
  M.add('mirror_L', 'mirror', place(plate(rrect(0.155, 0.26, 0.022, 4), 0.005, 0.001, 1), {
    R: [[0, 1, 0], [0, 0, 1], [-1, 0, 0]], o: glassO,
  }), true);

  // --- 5. Sculpted pickup bed + dark spray-on liner + ribbed floor + tailgate + recessed taillamps ---
  const bedSideNet = new Surf([0, 0.22, 0.45, 0.65, 0.85, 1].map((u) => {
    const x = bedFrontX - (bedFrontX - xRear) * u;
    const dx = x - rx;
    const archTop = Math.abs(dx) < archR * 1.04 ? hub + Math.sqrt(Math.max(0.01, archR * archR - dx * dx)) : rockerZ;
    const zBot = Math.max(rockerZ, archTop);
    const bulge = 0.034 * Math.exp(-Math.pow((Math.abs(dx) - archR * 0.6) / 0.36, 2));
    return [
      [x, hw * 0.94 + bulge * 0.4, zBot],
      [x, hw * 1.00 + bulge, zBot + (beltZ - zBot) * 0.35],
      [x, hw * 0.99 + bulge * 0.8, zBot + (beltZ - zBot) * 0.72],
      [x, hw * 0.94, beltZ],
    ];
  }));
  M.add('body', 'paint', surfMesh(bedSideNet, detail >= 3 ? 14 : 8, 6), true);
  // Inner bed liner walls, ribbed floor & plastic rail caps!
  const bedFloorZ = rockerZ + 0.38;
  M.add('body', 'under', rbox(sp.bedLength - 0.14, hw * 1.66, 0.08, 0.01, 1, 1, makeFrame([(bedFrontX + xRear) * 0.5, 0, bedFloorZ])));
  for (let i = -4; i <= 4; i++) {
    M.add('body', 'trim', rbox(sp.bedLength - 0.24, 0.042, 0.018, 0.005, 1, 1, makeFrame([(bedFrontX + xRear) * 0.5, i * 0.16, bedFloorZ + 0.045])));
  }
  M.add('body', 'under', rbox(sp.bedLength - 0.06, 0.09, beltZ - bedFloorZ, 0.01, 1, 1, makeFrame([(bedFrontX + xRear) * 0.5, hw * 0.81, (bedFloorZ + beltZ) * 0.5])), true);
  M.add('body', 'under', rbox(0.08, hw * 1.72, beltZ - bedFloorZ, 0.01, 1, 1, makeFrame([bedFrontX - 0.04, 0, (bedFloorZ + beltZ) * 0.5])));
  // Inner wheel-well humps inside bed!
  M.add('body', 'under', rbox(0.84, 0.26, 0.32, 0.06, 3, 1, makeFrame([rx, hw * 0.66, bedFloorZ + 0.16])), true);
  // Black molded bed-rail caps.
  M.add('body', 'trim', rbox(sp.bedLength, 0.125, 0.032, 0.010, 2, 1, makeFrame([(bedFrontX + xRear) * 0.5, hw * 0.90, beltZ + 0.015])), true);
  // Sculpted tailgate + spoiler lip + recessed handle.
  M.add('body', 'paint', rbox(0.11, hw * 1.84, beltZ - bedFloorZ + 0.04, 0.025, 2, 1, makeFrame([xRear + 0.05, 0, (beltZ + bedFloorZ) * 0.5])));
  M.add('body', 'trim', rbox(0.14, hw * 1.86, 0.035, 0.012, 2, 1, makeFrame([xRear + 0.04, 0, beltZ + 0.02])));
  M.add('body', 'black', rbox(0.05, 0.26, 0.08, 0.012, 2, 1, makeFrame([xRear - 0.005, 0, beltZ - 0.14])));
  shutLine(M, [[xRear + 0.01, hw * 0.89, bedFloorZ + 0.02], [xRear + 0.01, hw * 0.89, beltZ - 0.02]], 0.005);

  // Recessed vertical LED taillamps (red lens + twin vertical light bars!).
  M.add('body', 'black', rbox(0.11, 0.14, 0.42, 0.024, 2, 1, makeFrame([xRear + 0.04, hw * 0.91, beltZ - 0.26])), true);
  for (const dy of [-0.032, 0.032]) {
    M.add('body', 'tail', rbox(0.03, 0.026, 0.32, 0.008, 1, 1, makeFrame([xRear - 0.008, hw * 0.91 + dy, beltZ - 0.26])), true);
  }
  M.add('body', 'lensred', rbox(0.025, 0.13, 0.40, 0.020, 2, 1, makeFrame([xRear - 0.014, hw * 0.91, beltZ - 0.26])), true);

  // Sculpted rear step bumper + tow hitch + license plate + dual exhaust tips.
  M.add('body', 'chrome', rbox(0.24, hw * 1.98, 0.24, 0.04, 3, 2, makeFrame([xRear - 0.04, 0, rockerZ + 0.19])));
  M.add('body', 'trim', rbox(0.22, 0.62, 0.08, 0.012, 2, 1, makeFrame([xRear - 0.05, 0, rockerZ + 0.28])));
  M.add('body', 'plate', rbox(0.016, 0.305, 0.152, 0.008, 2, 1, makeFrame([xRear - 0.162, 0, rockerZ + 0.19])));
  M.add('body', 'dark', rbox(0.10, 0.09, 0.09, 0.01, 1, 1, makeFrame([xRear - 0.08, 0, rockerZ + 0.03])));
  M.add('body', 'chrome', shiftG(scaleG(lathe([[0.042, -0.14], [0.046, 0], [0.050, 0], [0.050, -0.14]], 20, 'x'), [-1, 1.15, 0.9]), [xRear + 0.04, hw * 0.60, rockerZ + 0.04]), true);

  // Fuel filler door on left rear bed side.
  M.add('body', 'dark', tube(Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2;
    return [rx + 0.68 + Math.cos(a) * 0.08, hw * 0.996, beltZ - 0.28 + Math.sin(a) * 0.08] as V3;
  }), 0.0025, 5, true, [0, 1, 0]));

  // Wheel arch flares + liners + chassis underbody rails.
  addArchFlareAndLiner(M, fx, hub, archR, hw * 0.95, hw * 0.56, detail);
  addArchFlareAndLiner(M, rx, hub, archR, hw * 0.95, hw * 0.56, detail);
  M.add('body', 'under', rbox(sp.length - 0.5, 0.14, 0.18, 0.02, 1, 1, makeFrame([0, 0.44, rockerZ + 0.02])), true);
  M.add('body', 'under', rbox(sp.length - 0.6, hw * 1.65, 0.10, 0.02, 1, 1, makeFrame([0, 0, rockerZ + 0.08])));

  // Wheels + brakes!
  addTruckWheel(M, 'wheel_L', 'brake_L', r, tw, sp.spokePairs, sp.treadBlocks, detail);

  const buckets = M.toPlainArrays();
  let bodyTris = 0, wheelTris = 0;
  for (const b of buckets) {
    if (b.part === 'wheel_L' || b.part === 'brake_L') wheelTris += b.indices.length / 3;
    else if (!b.part.startsWith('wheel_') && !b.part.startsWith('brake_')) bodyTris += b.indices.length / 3;
  }

  const pseudoSpec: VehicleBodySpec = {
    wheelbase: sp.wheelbase,
    length: sp.length,
    width: sp.width,
    height: sp.height,
    roofLine: { beltHeight: beltZ, windshieldBaseX: cabFrontX, roofPeakX: wsTopX, backglassBaseX: cabRearX, roofHalfWidth: roofW },
    nose: { overhang: xFront - fx, hoodHeight: hoodZ, cowlHeight: beltZ, hoodCrown: 0.06, grilleScale: 1, intakeScale: 1 },
    tail: { deckHeight: beltZ, spoilerLip: 0.02, diffuserScale: 1, exhaustSpread: hw * 0.6 },
    wheels: { radius: r, width: tw, trackHalf: track, archClearance: 0.065, rimRatio: 0.59, spokePairs: sp.spokePairs, treadBlocks: sp.treadBlocks, caliperFrontDeg: 200, caliperRearDeg: -20 },
    lamps: { headlampHeightOffset: 0, headlampWidthScale: 1, drlEnabled: true, projectorCount: 2, taillampHeightOffset: 0, taillampWidthScale: 1, tailLightBars: 2 },
  };

  return {
    spec: pseudoSpec,
    buckets,
    wheels: [
      { id: 'FL', partKey: 'wheel_L', brakeKey: 'brake_L', position: [track, hub, fx], radius: r, width: tw, rear: false },
      { id: 'FR', partKey: 'wheel_R', brakeKey: 'brake_R', position: [-track, hub, fx], radius: r, width: tw, rear: false },
      { id: 'RL', partKey: 'wheel_L', brakeKey: 'brake_L', position: [track, hub, rx], radius: r, width: tw, rear: true },
      { id: 'RR', partKey: 'wheel_R', brakeKey: 'brake_R', position: [-track, hub, rx], radius: r, width: tw, rear: true },
    ],
    mirrors: { leftGlassCenter: toCarXYZ(glassO), rightGlassCenter: toCarXYZ([glassO[0], -glassO[1], glassO[2]]) },
    lamps: {
      headlampOrigins: [toCarXYZ([xFront - 0.05, hlY, gCenterZ]), toCarXYZ([xFront - 0.05, -hlY, gCenterZ])],
      taillampOrigins: [toCarXYZ([xRear - 0.01, hw * 0.91, beltZ - 0.26]), toCarXYZ([xRear - 0.01, -hw * 0.91, beltZ - 0.26])],
    },
    eyeLocal: [0.46, roofZ - 0.30, (cabFrontX + cabRearX) * 0.5 + 0.14],
    triangleCount: Math.round(bodyTris + wheelTris * 4),
  };
}
void interp1; void sm; void spline2; void spline3; void add3;
