/**
 * Job 128 — Sculpted 2020s unbadged midsize fastback sedan (`HeroSedan`, exterior + FULL interior).
 * Uses exact `headstart/vehicles/body.py` proportions (`FX=1.52`, `RX=-1.31`, `HUB=0.335`, `TRACK=0.795`,
 * length `4.82 m`, width `1.82 m`, height `1.44 m`, `+Z` forward, `+Y` up, `+X` left-hand driver side).
 *
 * Key engineering details:
 *   - Real semi-circular wheel-arch cutouts via `THREE.ExtrudeGeometry` side profile + recessed dark liners.
 *   - True-width round tires (no axial squash!) + beveled 5-twin-spoke alloys + brake rotors & red calipers.
 *   - Solid seamless fastback greenhouse (`CatmullRomCurve3` A/B/C pillars joining exact belt & roof rails).
 *   - Unobstructed high-res digital gauge cluster (`1024×360`) framed cleanly through upper steering-wheel aperture.
 *   - Rounded (`RoundedBoxGeometry`) sculpted dash, console, armrest, shifter, diamond-stitched seats,
 *     chrome air vents, climate knobs, door cards, live mirror frame, and sculpted driver hands at 9 & 3!
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { uniform } from 'three/tsl';
import { uExposure } from '../light/units';
import { makeCabinMaterial } from '../light/cabinLighting';
import { makeClusterDrawer, makeGrilleTexture, makeInfotainmentTexture, makeStitchedLeatherTexture } from './heroTextures';

export interface HeroSedan {
  readonly root: THREE.Group;
  readonly eyeLocal: THREE.Vector3;
  readonly wheelGroup: THREE.Group;
  readonly wheels: readonly THREE.Group[];
  readonly mirrorCenter: THREE.Mesh;
  readonly triangleCount: number;
  setTelemetry(mph: number, rpm: number, steer: number, highBeam: boolean, brake: boolean, milepost: string, leftTurn?: boolean, rightTurn?: boolean): void;
  dispose(): void;
}

const FX = 1.52;
const RX = -1.31;
const HUB = 0.335;
const ARCH_R = 0.388;
const TRACK = 0.795;

function loftSurface(rings: THREE.Vector3[][]): THREE.BufferGeometry {
  const rows = rings.length;
  const cols = rings[0].length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = rings[r][c];
      pos.push(p.x, p.y, p.z);
      uv.push(c / Math.max(1, cols - 1), r / Math.max(1, rows - 1));
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = (r + 1) * cols + c, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Build sculpted side quarter/fender/door panel WITH true semi-circular wheel-arch cutouts! */
function makeSculptedSidePanel(sign: number, detailed: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // 2D shape coordinates: x = car Z (forward +), y = car Y (up +)
  shape.moveTo(-2.36, 0.28);
  // Rear bumper lower sweep to rear arch start
  shape.lineTo(RX - ARCH_R, 0.21);
  // Rear wheel arch semicircle
  shape.absarc(RX, HUB, ARCH_R, Math.PI, 0, true);
  // Rocker sill between arches
  shape.lineTo(FX - ARCH_R, 0.19);
  // Front wheel arch semicircle
  shape.absarc(FX, HUB, ARCH_R, Math.PI, 0, true);
  // Front bumper lower chin & nose
  shape.lineTo(2.33, 0.21);
  shape.quadraticCurveTo(2.43, 0.44, 2.34, 0.67);
  // Hood line curving smoothly back to windshield base / beltline
  shape.quadraticCurveTo(1.78, 0.85, 1.02, 0.93);
  shape.lineTo(-1.34, 0.97);
  shape.quadraticCurveTo(-2.05, 1.01, -2.36, 0.96);
  shape.quadraticCurveTo(-2.42, 0.68, -2.36, 0.28);

  const depth = 0.068;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.016,
    bevelSegments: detailed ? 6 : 2,
    curveSegments: detailed ? 32 : 14,
  });
  // Map shape (x=Z, y=Y, extrudeZ=thickness) -> car (X, Y, Z) with clean sheet-metal crease normals!
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const p = nonIdx.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const sx = p.getX(i); // car Z
    const sy = p.getY(i); // car Y
    const sz = p.getZ(i); // panel thickness 0..depth
    const taper = (Math.abs(sx) > 1.75 ? -Math.pow((Math.abs(sx) - 1.75) / 0.68, 2) * 0.095 : 0);
    const tumble = sy > 0.72 ? -(sy - 0.72) * 0.14 : (sy < 0.34 ? -(0.34 - sy) * 0.16 : 0);
    p.setXYZ(i, sign * (0.815 + sz + taper + tumble), sy, sx);
  }
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/** True round automotive tire + 5-twin-spoke machined alloy wheel + rotor + red brake caliper. */
function makeAlloyWheel(
  tireMat: THREE.Material,
  alloyMat: THREE.Material,
  rotorMat: THREE.Material,
  caliperMat: THREE.Material,
  detailed: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const segs = detailed ? 48 : 20;
  // Lathe profile revolves a realistic cross-section around Y, then rotate Z=PI/2 so axle = X!
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.228, -0.106),
    new THREE.Vector2(0.285, -0.112),
    new THREE.Vector2(0.326, -0.105),
    new THREE.Vector2(0.336, -0.088),
    new THREE.Vector2(0.336, 0.088),
    new THREE.Vector2(0.326, 0.105),
    new THREE.Vector2(0.285, 0.112),
    new THREE.Vector2(0.228, 0.106),
    new THREE.Vector2(0.228, -0.106),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, segs);
  tireGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(tireGeo, tireMat));

  // Alloy barrel & lip
  const rimPts: THREE.Vector2[] = [
    new THREE.Vector2(0.195, -0.095),
    new THREE.Vector2(0.232, -0.095),
    new THREE.Vector2(0.236, 0.092),
    new THREE.Vector2(0.215, 0.102),
    new THREE.Vector2(0.195, 0.088),
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(rimGeo, alloyMat));

  // Center hub & lug nuts
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.17, 22), alloyMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = 0.015;
  g.add(hub);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 8), alloyMat);
    lug.rotation.z = Math.PI / 2;
    lug.position.set(0.096, Math.sin(a) * 0.036, Math.cos(a) * 0.036);
    g.add(lug);
    // Twin sculpted spokes
    for (const off of [-0.14, 0.14]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.175, 0.020), alloyMat);
      sp.position.set(0.082, Math.sin(a + off) * 0.132, Math.cos(a + off) * 0.132);
      sp.rotation.x = -(a + off * 0.5);
      g.add(sp);
    }
  }
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.020, 28), rotorMat);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = 0.012;
  g.add(rotor);
  const caliper = new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.115, 0.072, 3, 0.014), caliperMat);
  caliper.position.set(0.022, 0.055, -0.132);
  g.add(caliper);
  return g;
}

/** Rounded bolstered leather seat with diamond-stitched inserts & contoured headrest. */
function makeSeat(leatherMat: THREE.Material, stitchMat: THREE.Material, alumMat: THREE.Material, rear = false, detailed = true): THREE.Group {
  const g = new THREE.Group();
  const s = detailed ? 4 : 2;
  const w = rear ? 1.26 : 0.48;
  const cushion = new THREE.Mesh(new RoundedBoxGeometry(w, 0.125, 0.48, s, 0.032), stitchMat);
  cushion.position.set(0, 0.062, 0.05);
  g.add(cushion);
  if (!rear) {
    for (const sx of [-0.23, 0.23]) {
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.38, detailed ? 10 : 4, detailed ? 16 : 8), leatherMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(sx, 0.105, 0.05);
      g.add(b);
    }
  }
  const back = new THREE.Mesh(new RoundedBoxGeometry(w, rear ? 0.56 : 0.60, 0.115, s, 0.034), stitchMat);
  back.position.set(0, 0.37, -0.19);
  back.rotation.x = -0.22;
  g.add(back);
  if (!rear) {
    for (const sx of [-0.23, 0.23]) {
      const sb = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.48, detailed ? 10 : 4, detailed ? 16 : 8), leatherMat);
      sb.position.set(sx, 0.37, -0.16);
      sb.rotation.x = -0.22;
      g.add(sb);
    }
  }
  for (const hx of (rear ? [-0.42, 0.42] : [0])) {
    const hr = new THREE.Mesh(new RoundedBoxGeometry(0.23, 0.18, 0.10, s, 0.035), leatherMat);
    hr.position.set(hx, 0.74, -0.29);
    hr.rotation.x = -0.14;
    g.add(hr);
    for (const px of [-0.052, 0.052]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 10), alumMat);
      post.position.set(hx + px, 0.65, -0.26);
      g.add(post);
    }
  }
  return g;
}

/** Curved pillar connecting exact start/end/mid points seamlessly between beltline and roof rail. */
function makePillar(pts: THREE.Vector3[], r: number, mat: THREE.Material, detailed: boolean): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, detailed ? 18 : 8, r, detailed ? 12 : 6, false), mat);
}

export function createHeroSedan(opts?: { phone?: boolean; showroom?: boolean }): HeroSedan {
  const phone = opts?.phone ?? false;
  const showroom = opts?.showroom ?? false;
  const detailed = !phone;
  const root = new THREE.Group();
  root.name = 'hero-sedan';

  const stitchTex = makeStitchedLeatherTexture();
  const grilleTex = makeGrilleTexture();
  const infoTex = makeInfotainmentTexture();
  const cluster = makeClusterDrawer();

  const paintMat = showroom
    ? new THREE.MeshPhysicalNodeMaterial({ color: 0x334b6b, roughness: 0.22, metalness: 0.78, clearcoat: 1.0, clearcoatRoughness: 0.06, side: THREE.DoubleSide })
    : makeCabinMaterial('sedan-paint', [0.06, 0.09, 0.14], 0.85, 64);

  const mkMat = (name: string, hex: number, rough: number, gloss = 0.28, metal = 0.08): THREE.Material => {
    if (showroom) return new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, metalness: metal, side: THREE.DoubleSide });
    const c = new THREE.Color(hex);
    return makeCabinMaterial(name, [c.r * 1.5, c.g * 1.5, c.b * 1.5], gloss, 26);
  };

  const darkTrimMat = mkMat('sedan-dark-trim', 0x131720, 0.72, 0.26, 0.1);
  const wellMat = mkMat('sedan-well', 0x090b10, 0.95, 0.04, 0.0);
  const dashMat = mkMat('sedan-dash', 0x1b2029, 0.62, 0.28, 0.05);
  const leatherMat = mkMat('sedan-leather', 0x242934, 0.52, 0.36, 0.06);
  const stitchMat = showroom
    ? new THREE.MeshStandardNodeMaterial({ map: stitchTex, roughness: 0.58, metalness: 0.04, side: THREE.DoubleSide })
    : makeCabinMaterial('sedan-stitch', [0.09, 0.10, 0.12], 0.30, 22);
  const headlinerMat = mkMat('sedan-headliner', 0x20252f, 0.90, 0.06, 0.0);
  const alumMat = mkMat('sedan-alum', 0xc5cedb, 0.22, 0.92, 0.92);
  const alloyMat = mkMat('sedan-alloy', 0xd6dde8, 0.18, 0.90, 0.94);
  const pianoMat = mkMat('sedan-piano', 0x0b0e14, 0.08, 0.95, 0.2);
  const tireMat = mkMat('sedan-tire', 0x161920, 0.88, 0.08, 0.0);
  const rotorMat = mkMat('sedan-rotor', 0x808894, 0.34, 0.55, 0.85);
  const caliperMat = mkMat('sedan-caliper', 0xdc2626, 0.30, 0.48, 0.35);
  const skinMat = mkMat('sedan-skin', 0xc08a6b, 0.66, 0.16, 0.0);
  const sleeveMat = mkMat('sedan-sleeve', 0x1e283b, 0.85, 0.12, 0.0);
  const glassMat = new THREE.MeshPhysicalNodeMaterial({
    color: 0x0c1726, roughness: 0.05, metalness: 0.06, transparent: true, opacity: showroom ? 0.28 : 0.14,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const mirrorMat = new THREE.MeshBasicNodeMaterial({ color: 0x24344d });
  const grilleMat = new THREE.MeshBasicNodeMaterial({ map: grilleTex, side: THREE.DoubleSide });

  const drlMat = new THREE.MeshBasicNodeMaterial();
  drlMat.colorNode = showroom
    ? uniform(new THREE.Color(3.0, 3.1, 3.4)) as never
    : uniform(new THREE.Color(42, 41, 38)).mul(uExposure) as never;
  const ambientPipeMat = new THREE.MeshBasicNodeMaterial();
  ambientPipeMat.colorNode = showroom
    ? uniform(new THREE.Color(0.28, 1.5, 2.3)) as never
    : uniform(new THREE.Color(0.42, 1.9, 3.0)).mul(uExposure) as never;
  const uTailCol = uniform(new THREE.Color(showroom ? 2.8 : 28, showroom ? 0.08 : 0.4, showroom ? 0.05 : 0.25));
  const tailMat = new THREE.MeshBasicNodeMaterial();
  tailMat.colorNode = (showroom ? uTailCol : uTailCol.mul(uExposure)) as never;
  const clusterMat = new THREE.MeshBasicNodeMaterial({ map: cluster.texture });
  const infoMat = new THREE.MeshBasicNodeMaterial({ map: infoTex });

  // ----- 1. EXTERIOR SHELL (real cutout wheel arches, recessed liners, sculpted hood/bumpers/roof!) -----
  root.add(new THREE.Mesh(makeSculptedSidePanel(1, detailed), paintMat));
  root.add(new THREE.Mesh(makeSculptedSidePanel(-1, detailed), paintMat));

  // Recessed dark wheel-well arch liners (axis = X, upper arch covering top of tire cleanly!)
  for (const ax of [FX, RX]) {
    for (const sx of [-1, 1]) {
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(ARCH_R - 0.008, ARCH_R - 0.008, 0.28, detailed ? 28 : 14, 1, true, 0, Math.PI),
        wellMat,
      );
      liner.rotation.z = Math.PI / 2;
      liner.position.set(sx * 0.72, HUB, ax);
      root.add(liner);
    }
  }

  // Smooth lofted hood with subtle center power-dome
  const hoodRows = detailed ? 14 : 6;
  const hoodCols = detailed ? 13 : 5;
  const hoodRings: THREE.Vector3[][] = [];
  for (let r = 0; r < hoodRows; r++) {
    const f = r / (hoodRows - 1);
    const z = 2.38 - f * 1.36;
    const hw = 0.66 + Math.sin(f * Math.PI * 0.7) * 0.16;
    const yBase = 0.69 + Math.pow(f, 0.75) * 0.255;
    const ring: THREE.Vector3[] = [];
    for (let c = 0; c < hoodCols; c++) {
      const u = (c / (hoodCols - 1)) * 2 - 1;
      const x = u * hw;
      const crown = (1 - u * u) * 0.032;
      const dome = Math.abs(u) < 0.42 ? (1 - Math.abs(u) / 0.42) * 0.015 : 0;
      ring.push(new THREE.Vector3(x, yBase + crown + dome, z));
    }
    hoodRings.push(ring);
  }
  root.add(new THREE.Mesh(loftSurface(hoodRings), paintMat));

  // Front fascia (smooth curved nose bumper wrapping into recessed honeycomb grilles!)
  const fascia = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.48, 0.24, 5, 0.08), paintMat);
  fascia.position.set(0, 0.43, 2.28);
  root.add(fascia);
  const grilleUp = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.17), grilleMat);
  grilleUp.position.set(0, 0.56, 2.405);
  grilleUp.rotation.x = -0.10;
  root.add(grilleUp);
  const grilleLo = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.16), grilleMat);
  grilleLo.position.set(0, 0.29, 2.405);
  root.add(grilleLo);
  for (const sx of [-1, 1]) {
    // Flush swept LED headlamp blades & dual projectors gleaming cleanly along the curved nose!
    const housing = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.095, 0.14, 3, 0.025), darkTrimMat);
    housing.position.set(sx * 0.58, 0.65, 2.30);
    housing.rotation.y = sx * -0.30;
    root.add(housing);
    const blade = new THREE.Mesh(new RoundedBoxGeometry(0.40, 0.020, 0.032, 2, 0.007), drlMat);
    blade.position.set(sx * 0.59, 0.615, 2.375);
    blade.rotation.y = sx * -0.30;
    root.add(blade);
    for (const px of [-0.07, 0.07]) {
      const proj = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 10), drlMat);
      proj.position.set(sx * (0.58 + px), 0.655, 2.385);
      root.add(proj);
    }
    // Lower side brake air ducts
    const duct = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.12), grilleMat);
    duct.position.set(sx * 0.68, 0.30, 2.345);
    duct.rotation.y = sx * -0.28;
    root.add(duct);
  }

  // Smooth trunk deck, ducktail lip, rounded rear bumper, diffuser & dual chrome exhaust tips
  const deckRows = detailed ? 10 : 4;
  const deckRings: THREE.Vector3[][] = [];
  for (let r = 0; r < deckRows; r++) {
    const f = r / (deckRows - 1);
    const z = -1.62 - f * 0.72;
    const hw = 0.72 - Math.pow(f, 1.8) * 0.08;
    const yBase = 0.99 + Math.sin(f * Math.PI * 0.8) * 0.028 - f * 0.02;
    deckRings.push([-1, -0.5, 0, 0.5, 1].map((u) => new THREE.Vector3(u * hw, yBase + (1 - u * u) * 0.022, z)));
  }
  root.add(new THREE.Mesh(loftSurface(deckRings), paintMat));
  const rearBump = new THREE.Mesh(new RoundedBoxGeometry(1.66, 0.66, 0.24, 5, 0.08), paintMat);
  rearBump.position.set(0, 0.62, -2.29);
  root.add(rearBump);
  const diffuser = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.16, 0.12, 3, 0.03), darkTrimMat);
  diffuser.position.set(0, 0.30, -2.38);
  root.add(diffuser);
  for (const sx of [-0.50, 0.50]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.14, 22), alumMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(sx, 0.29, -2.42);
    root.add(tip);
  }
  // Full-width recessed crimson LED taillight bar
  const tailRecess = new THREE.Mesh(new RoundedBoxGeometry(1.56, 0.11, 0.06, 2, 0.015), darkTrimMat);
  tailRecess.position.set(0, 0.86, -2.39);
  root.add(tailRecess);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.028, 0.03), tailMat);
  tailBar.position.set(0, 0.86, -2.416);
  root.add(tailBar);
  for (const sx of [-0.58, 0.58]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.072, 0.035), tailMat);
    pod.position.set(sx, 0.86, -2.414);
    root.add(pod);
  }

  // Smooth fastback roof dome + molded charcoal headliner + seamless curved A/B/C pillars!
  const roofRings: THREE.Vector3[][] = [];
  for (let r = 0; r < (detailed ? 12 : 5); r++) {
    const f = r / ((detailed ? 12 : 5) - 1);
    const z = 0.42 - f * 1.48;
    const arch = Math.sin(f * Math.PI);
    const hw = 0.58 + arch * 0.02;
    const yBase = 1.35 + arch * 0.065;
    const ring: THREE.Vector3[] = [];
    for (let c = 0; c < (detailed ? 11 : 5); c++) {
      const u = (c / ((detailed ? 11 : 5) - 1)) * 2 - 1;
      ring.push(new THREE.Vector3(u * hw, yBase + (1 - u * u) * 0.028, z));
    }
    roofRings.push(ring);
  }
  root.add(new THREE.Mesh(loftSurface(roofRings), paintMat));
  const headliner = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.036, 1.44, 3, 0.015), headlinerMat);
  headliner.position.set(0, 1.365, -0.32);
  root.add(headliner);

  // Curved seamless pillars connecting EXACT beltline coords to EXACT roof edges!
  for (const sx of [-1, 1]) {
    // A-pillar: (0.76, 0.93, 1.02) -> (0.58, 1.36, 0.40)
    root.add(makePillar([
      new THREE.Vector3(sx * 0.76, 0.92, 1.04),
      new THREE.Vector3(sx * 0.67, 1.15, 0.72),
      new THREE.Vector3(sx * 0.58, 1.37, 0.41),
    ], 0.036, darkTrimMat, detailed));
    // Roof cant-rail linking A -> B -> C tops cleanly
    root.add(makePillar([
      new THREE.Vector3(sx * 0.58, 1.37, 0.41),
      new THREE.Vector3(sx * 0.59, 1.42, -0.32),
      new THREE.Vector3(sx * 0.57, 1.37, -1.04),
    ], 0.034, paintMat, detailed));
    // B-pillar
    root.add(makePillar([
      new THREE.Vector3(sx * 0.78, 0.93, -0.26),
      new THREE.Vector3(sx * 0.69, 1.18, -0.28),
      new THREE.Vector3(sx * 0.59, 1.41, -0.32),
    ], 0.036, darkTrimMat, detailed));
    // C-pillar: (0.74, 0.98, -1.66) -> (0.57, 1.37, -1.04)
    root.add(makePillar([
      new THREE.Vector3(sx * 0.74, 0.97, -1.66),
      new THREE.Vector3(sx * 0.66, 1.20, -1.36),
      new THREE.Vector3(sx * 0.57, 1.37, -1.04),
    ], 0.048, paintMat, detailed));
    // Sculpted wing mirror + chrome handles
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.055), darkTrimMat);
    stalk.position.set(sx * 0.89, 0.925, 0.72);
    root.add(stalk);
    const cap = new THREE.Mesh(new RoundedBoxGeometry(0.19, 0.095, 0.125, 4, 0.035), paintMat);
    cap.position.set(sx * 1.00, 0.94, 0.69);
    root.add(cap);
    const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.155, 0.072), mirrorMat);
    mGlass.position.set(sx * 1.00, 0.94, 0.625);
    mGlass.rotation.y = Math.PI;
    root.add(mGlass);
    for (const hz of [0.06, -0.78]) {
      const hdl = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.026, 0.16, 2, 0.008), alumMat);
      hdl.position.set(sx * 0.905, 0.82, hz);
      root.add(hdl);
    }
  }
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.80), glassMat);
  windshield.position.set(0, 1.15, 0.72);
  windshield.rotation.x = -0.82;
  root.add(windshield);
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.20, 0.78), glassMat);
  rearGlass.position.set(0, 1.18, -1.35);
  rearGlass.rotation.x = 0.89;
  root.add(rearGlass);

  // Four true-round alloy wheels mounted cleanly in the wheel-arch cutouts!
  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of [[TRACK, FX], [-TRACK, FX], [TRACK, RX], [-TRACK, RX]]) {
    const w = makeAlloyWheel(tireMat, alloyMat, rotorMat, caliperMat, detailed);
    w.position.set(wx, HUB, wz);
    if (wx < 0) w.rotation.y = Math.PI;
    root.add(w);
    wheels.push(w);
  }

  // ----- 2. FULL 2020s INTERIOR (unobstructed cluster, 12.3" screen, vents, rounded stitched leather, hands!) -----
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.07, 2.38), wellMat);
  floorPan.position.set(0, 0.23, -0.20);
  root.add(floorPan);

  // Sculpted rounded two-tier dash sitting forward of cluster/screen so NOTHING blocks the dials!
  const dashUpper = new THREE.Mesh(new RoundedBoxGeometry(1.48, 0.14, 0.42, 4, 0.036), dashMat);
  dashUpper.position.set(0, 0.90, 0.72);
  root.add(dashUpper);
  const dashLower = new THREE.Mesh(new RoundedBoxGeometry(1.46, 0.24, 0.30, 4, 0.035), leatherMat);
  dashLower.position.set(0, 0.73, 0.68);
  root.add(dashLower);
  // Brushed aluminum horizontal vent strip & subtle ambient cyan LED light pipe
  const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.028, 0.026), alumMat);
  dashTrim.position.set(0, 0.84, 0.518);
  root.add(dashTrim);
  const dashPipe = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.008, 0.012), ambientPipeMat);
  dashPipe.position.set(0, 0.818, 0.512);
  root.add(dashPipe);
  // Chrome vent louvers across dash
  for (const vx of [0.62, 0.16, -0.22, -0.60]) {
    const vFrame = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.044, 0.032, 2, 0.008), pianoMat);
    vFrame.position.set(vx, 0.842, 0.512);
    root.add(vFrame);
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.007, 0.038), alumMat);
    vBar.position.set(vx, 0.842, 0.506);
    root.add(vBar);
  }

  // UNOBSTRUCTED high-res working digital instrument cluster (`0.36×0.126` visible straight through upper wheel!)
  const clusterBezel = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.16, 0.035, 3, 0.012), pianoMat);
  clusterBezel.position.set(0.36, 0.96, 0.488);
  root.add(clusterBezel);
  const clusterHood = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.028, 0.14, 3, 0.012), dashMat);
  clusterHood.position.set(0.36, 1.04, 0.52);
  root.add(clusterHood);
  const clusterPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.136), clusterMat);
  clusterPlane.position.set(0.36, 0.96, 0.468);
  clusterPlane.rotation.y = Math.PI;
  root.add(clusterPlane);

  // Floating 12.3" center infotainment touchscreen cleanly separated from cluster (`x = -0.10`)!
  const infoBezel = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.19, 0.024, 3, 0.012), alumMat);
  infoBezel.position.set(-0.10, 0.965, 0.468);
  root.add(infoBezel);
  const infoScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.172), infoMat);
  infoScreen.position.set(-0.10, 0.965, 0.453);
  infoScreen.rotation.y = Math.PI;
  root.add(infoScreen);

  // Raised center console with piano-black surround, sculpted shifter, climate knobs, cupholders & stitched armrest
  const consoleBase = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.30, 1.38, 4, 0.04), dashMat);
  consoleBase.position.set(0, 0.54, -0.02);
  root.add(consoleBase);
  const consoleTop = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.024, 0.90, 3, 0.01), pianoMat);
  consoleTop.position.set(0, 0.695, 0.16);
  root.add(consoleTop);
  for (const kx of [-0.06, 0.06]) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.022, 18), alumMat);
    knob.position.set(kx, 0.715, 0.42);
    root.add(knob);
  }
  const shifter = new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.088, 0.072, 3, 0.016), leatherMat);
  shifter.position.set(0.03, 0.74, 0.24);
  root.add(shifter);
  const shifterCap = new THREE.Mesh(new RoundedBoxGeometry(0.050, 0.016, 0.066, 2, 0.006), alumMat);
  shifterCap.position.set(0.03, 0.785, 0.24);
  root.add(shifterCap);
  for (const cz of [0.06, -0.04]) {
    const cup = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.006, 10, 22), alumMat);
    cup.rotation.x = Math.PI / 2;
    cup.position.set(-0.04, 0.71, cz);
    root.add(cup);
  }
  const armrest = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.085, 0.44, 4, 0.028), stitchMat);
  armrest.position.set(0, 0.735, -0.44);
  root.add(armrest);

  // Sculpted door cards with ambient cyan piping, stitched armrests, chrome handles & speaker grilles
  for (const sx of [-1, 1]) {
    const card = new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.56, 1.92, 3, 0.025), dashMat);
    card.position.set(sx * 0.755, 0.64, -0.22);
    root.add(card);
    const doorArm = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.068, 0.92, 3, 0.022), stitchMat);
    doorArm.position.set(sx * 0.725, 0.66, -0.06);
    root.add(doorArm);
    const doorPipe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.009, 1.38), ambientPipeMat);
    doorPipe.position.set(sx * 0.71, 0.805, -0.04);
    root.add(doorPipe);
    const pull = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.022, 0.13, 2, 0.006), alumMat);
    pull.position.set(sx * 0.705, 0.768, 0.18);
    root.add(pull);
    const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.018, 22), alumMat);
    spk.rotation.z = Math.PI / 2;
    spk.position.set(sx * 0.708, 0.48, 0.34);
    root.add(spk);
  }

  // Rounded diamond-stitched leather front & rear seats
  const seatFL = makeSeat(leatherMat, stitchMat, alumMat, false, detailed);
  seatFL.position.set(0.36, 0.33, -0.18);
  root.add(seatFL);
  const seatFR = makeSeat(leatherMat, stitchMat, alumMat, false, detailed);
  seatFR.position.set(-0.36, 0.33, -0.18);
  root.add(seatFR);
  const seatRear = makeSeat(leatherMat, stitchMat, alumMat, true, detailed);
  seatRear.position.set(0, 0.35, -0.96);
  root.add(seatRear);

  // Center rearview mirror framed cleanly high on windshield
  const mArm = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.10, 10), darkTrimMat);
  mArm.position.set(0, 1.33, 0.44);
  root.add(mArm);
  const mHouse = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.068, 0.032, 3, 0.012), darkTrimMat);
  mHouse.position.set(0, 1.275, 0.43);
  root.add(mHouse);
  const mirrorCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.222, 0.054), mirrorMat);
  mirrorCenter.position.set(0, 1.275, 0.412);
  mirrorCenter.rotation.y = Math.PI;
  root.add(mirrorCenter);

  // Flat-bottom 3-spoke leather steering wheel dropped slightly so BOTH gauges read cleanly through the upper rim!
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.36, 0.835, 0.23);
  wheelGroup.rotation.x = -0.26;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.30, 18), darkTrimMat);
  col.rotation.x = Math.PI / 2;
  col.position.set(0.36, 0.80, 0.39);
  root.add(col);
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.14, 10), darkTrimMat);
    stalk.rotation.z = Math.PI / 2;
    stalk.position.set(0.36 + sx * 0.115, 0.825, 0.34);
    root.add(stalk);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.021, detailed ? 20 : 10, detailed ? 48 : 22), leatherMat);
  wheelGroup.add(rim);
  const pad = new THREE.Mesh(new RoundedBoxGeometry(0.125, 0.105, 0.045, 4, 0.022), leatherMat);
  wheelGroup.add(pad);
  const topMark = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.0215, 12, 10, 0.12), caliperMat);
  topMark.rotation.z = Math.PI * 0.5 - 0.06;
  wheelGroup.add(topMark);
  for (const [ang, len] of [[0, 0.16], [Math.PI, 0.16], [-Math.PI / 2, 0.15]]) {
    const sp = new THREE.Mesh(new RoundedBoxGeometry(len, 0.028, 0.022, 2, 0.006), alumMat);
    sp.position.set(Math.cos(ang) * len * 0.44, Math.sin(ang) * len * 0.44, -0.008);
    sp.rotation.z = ang;
    wheelGroup.add(sp);
  }
  // Sculpted driver hands (palms + thumbs + forearms gripping 9 & 3!)
  for (const sx of [-1, 1]) {
    const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.027, 0.048, detailed ? 10 : 5, detailed ? 14 : 8), skinMat);
    palm.position.set(sx * 0.168, -0.005, -0.015);
    palm.rotation.x = 0.25;
    wheelGroup.add(palm);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.032, 6, 10), skinMat);
    thumb.position.set(sx * 0.146, 0.022, -0.024);
    thumb.rotation.z = sx * 0.5;
    wheelGroup.add(thumb);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.30, detailed ? 10 : 5, detailed ? 14 : 8), sleeveMat);
    forearm.position.set(sx * 0.20, -0.10, -0.20);
    forearm.rotation.x = Math.PI * 0.36;
    forearm.rotation.z = sx * 0.14;
    wheelGroup.add(forearm);
  }
  root.add(wheelGroup);

  // Batch static meshes by material into one draw call per material (cuts HeroSedan from ~195 draws to ~18!).
  root.updateMatrixWorld(true);
  const dynamicRoots = new Set<THREE.Object3D>([wheelGroup, ...wheels, mirrorCenter]);
  const isDynamic = (o: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = o;
    while (cur && cur !== root) {
      if (dynamicRoots.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };
  const batchGroups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const toRemove: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || isDynamic(m)) return;
    const mat = m.material as THREE.Material;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    // Keep only position, normal, uv so every mesh merges cleanly regardless of attribute extras.
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
    const list = batchGroups.get(mat);
    if (list) list.push(g);
    else batchGroups.set(mat, [g]);
    toRemove.push(m);
  });
  for (const m of toRemove) m.removeFromParent();
  for (const [mat, geos] of batchGroups) {
    const merged = mergeGeometries(geos, false);
    if (merged) root.add(new THREE.Mesh(merged, mat));
  }
  // Also merge static wheel sub-meshes inside each wheel group (keeps wheels spinning at 4 draws instead of ~60!).
  for (const wg of wheels) {
    const wBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const wRem: THREE.Mesh[] = [];
    wg.updateMatrixWorld(true);
    const invW = new THREE.Matrix4().copy(wg.matrixWorld).invert();
    wg.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(invW, m.matrixWorld));
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      const mat = m.material as THREE.Material;
      const arr = wBuckets.get(mat);
      if (arr) arr.push(g); else wBuckets.set(mat, [g]);
      wRem.push(m);
    });
    for (const m of wRem) m.removeFromParent();
    for (const [mat, geos] of wBuckets) {
      const merged = mergeGeometries(geos, false);
      if (merged) wg.add(new THREE.Mesh(merged, mat));
    }
  }

  let triangleCount = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      triangleCount += m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
    }
  });

  return {
    root,
    eyeLocal: new THREE.Vector3(0.36, 1.15, -0.22),
    wheelGroup,
    wheels,
    mirrorCenter,
    triangleCount: Math.round(triangleCount),
    setTelemetry: (mph, rpm, steer, highBeam, brake, milepost, leftTurn = false, rightTurn = false) => {
      cluster.update(mph, rpm, highBeam, leftTurn, rightTurn, milepost);
      wheelGroup.rotation.z = -steer * 1.4;
      uTailCol.value.setRGB(brake ? 46 : showroom ? 2.8 : 26, brake ? 0.5 : showroom ? 0.08 : 0.35, brake ? 0.25 : showroom ? 0.05 : 0.22);
    },
    dispose: () => {
      stitchTex.dispose(); grilleTex.dispose(); infoTex.dispose(); cluster.texture.dispose();
    },
  };
}
