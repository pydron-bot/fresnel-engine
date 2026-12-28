/**
 * Job 128 — Remaining 3 drivable unbadged vehicles (`pickup`, `semi` + articulated 53-ft trailer,
 * `motorcycle` + rider), sharing the exact `HeroSedan` runtime interface so `main.ts` switches cleanly.
 *   - Real semi-circular wheel-arch cutouts & recessed liners on pickup (zero tire clipping!).
 *   - Sleeper tractor with front steer fenders, exhaust stacks, dual fuel tanks, glass & swung-clear
 *     53-ft dry-van trailer (`box` front sits cleanly behind sleeper with 0.48 m gap).
 *   - Sport-touring motorcycle with sculpted tank/fairing, windshield, alloy rims, brake discs,
 *     swingarm, dual forks, leaning rider (torso/arms/legs/helmet), and handlebar TFT dash.
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { uniform } from 'three/tsl';
import { uExposure } from '../light/units';
import { makeCabinMaterial } from '../light/cabinLighting';
import { makeClusterDrawer, makeInfotainmentTexture } from './heroTextures';
import type { HeroSedan } from './heroSedan';

function batchStatic(root: THREE.Group, dynamicRoots: Set<THREE.Object3D>): number {
  root.updateMatrixWorld(true);
  const isDyn = (o: THREE.Object3D) => {
    let c: THREE.Object3D | null = o;
    while (c && c !== root) {
      if (dynamicRoots.has(c)) return true;
      c = c.parent;
    }
    return false;
  };
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const rem: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || isDyn(m)) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const mat = m.material as THREE.Material;
    const list = buckets.get(mat);
    if (list) list.push(g);
    else buckets.set(mat, [g]);
    rem.push(m);
  });
  for (const m of rem) m.removeFromParent();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (merged) root.add(new THREE.Mesh(merged, mat));
  }
  let tris = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      tris += m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
    }
  });
  return Math.round(tris);
}

/** True-profile lathe tire + recessed alloy rim with radial spokes & brake disc. */
function makeDetailedWheel(
  r: number,
  w: number,
  spokes: number,
  tireMat: THREE.Material,
  alloyMat: THREE.Material,
  rotorMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const hw = w * 0.5;
  const rimR = r * 0.62;
  const prof = [
    new THREE.Vector2(rimR, -hw * 0.88),
    new THREE.Vector2(rimR + (r - rimR) * 0.35, -hw),
    new THREE.Vector2(r - 0.025, -hw * 0.96),
    new THREE.Vector2(r, -hw * 0.72),
    new THREE.Vector2(r, hw * 0.72),
    new THREE.Vector2(r - 0.025, hw * 0.96),
    new THREE.Vector2(rimR + (r - rimR) * 0.35, hw),
    new THREE.Vector2(rimR, hw * 0.88),
  ];
  const tireGeo = new THREE.LatheGeometry(prof, 30);
  tireGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(tireGeo, tireMat));

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, w * 0.78, 24, 1, true), alloyMat);
  barrel.rotation.z = Math.PI / 2;
  g.add(barrel);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.30, w * 0.42, 16), alloyMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = 0.01;
  g.add(hub);

  const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.76, rimR * 0.76, 0.024, 22), rotorMat);
  disc.rotation.z = Math.PI / 2;
  disc.position.x = -hw * 0.18;
  g.add(disc);

  for (let i = 0; i < spokes; i++) {
    const ang = (i / spokes) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.032, rimR * 0.88, 0.038), alloyMat);
    const rr = rimR * 0.56;
    sp.position.set(hw * 0.52, Math.sin(ang) * rr, Math.cos(ang) * rr);
    sp.rotation.x = Math.PI / 2 - ang;
    g.add(sp);
  }
  return g;
}

function makePalette(showroom: boolean, paintHex: number) {
  const mk = (name: string, hex: number, rough: number, gloss = 0.25, metal = 0.1): THREE.Material => {
    if (showroom) {
      return new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, metalness: metal, side: THREE.DoubleSide });
    }
    const c = new THREE.Color(hex);
    return makeCabinMaterial(name, [c.r * 1.45, c.g * 1.45, c.b * 1.45], gloss, 26);
  };
  const paint = showroom
    ? new THREE.MeshPhysicalNodeMaterial({
        color: paintHex, roughness: 0.24, metalness: 0.72, clearcoat: 1.0, clearcoatRoughness: 0.08, side: THREE.DoubleSide,
      })
    : mk('veh-paint', paintHex, 0.26, 0.80, 0.65);
  const trim = mk('veh-trim', 0x151921, 0.72, 0.24, 0.08);
  const well = mk('veh-well', 0x090b10, 0.96, 0.04, 0.0);
  const bedLiner = mk('veh-bed', 0x111318, 0.92, 0.06, 0.0);
  const dash = mk('veh-dash', 0x1b2029, 0.62, 0.26, 0.06);
  const seat = mk('veh-seat', 0x282d37, 0.58, 0.30, 0.05);
  const alum = mk('veh-alum', 0xd1dae6, 0.18, 0.92, 0.94);
  const rotor = mk('veh-rotor', 0x8a929e, 0.35, 0.55, 0.85);
  const tire = mk('veh-tire', 0x14171c, 0.90, 0.08, 0.0);
  const skin = mk('veh-skin', 0xc08a6b, 0.66, 0.16, 0.0);
  const sleeve = mk('veh-sleeve', 0x1e283b, 0.86, 0.12, 0.0);
  const drl = new THREE.MeshBasicNodeMaterial();
  drl.colorNode = (showroom ? uniform(new THREE.Color(3.2, 3.2, 3.4)) : uniform(new THREE.Color(44, 42, 38)).mul(uExposure)) as never;
  const amber = new THREE.MeshBasicNodeMaterial();
  amber.colorNode = (showroom ? uniform(new THREE.Color(2.8, 1.2, 0.15)) : uniform(new THREE.Color(22, 9, 1.0)).mul(uExposure)) as never;
  const uTail = uniform(new THREE.Color(showroom ? 2.8 : 28, showroom ? 0.08 : 0.35, showroom ? 0.05 : 0.20));
  const tail = new THREE.MeshBasicNodeMaterial();
  tail.colorNode = (showroom ? uTail : uTail.mul(uExposure)) as never;
  const accent = new THREE.MeshBasicNodeMaterial();
  accent.colorNode = (showroom ? uniform(new THREE.Color(0.25, 1.35, 2.2)) : uniform(new THREE.Color(0.45, 1.85, 2.9)).mul(uExposure)) as never;
  const glass = new THREE.MeshPhysicalNodeMaterial({
    color: 0x0b1626, roughness: 0.05, metalness: 0.05, transparent: true, opacity: showroom ? 0.30 : 0.14,
    depthWrite: false, side: THREE.DoubleSide,
  });
  return { paint, trim, well, bedLiner, dash, seat, alum, rotor, tire, skin, sleeve, drl, amber, tail, uTail, accent, glass };
}

/** Sculpted side body panel with real semi-circular wheel-arch cutouts (front Z = +1.86, rear Z = -1.78). */
function makePickupSidePanel(sign: number): THREE.BufferGeometry {
  const FX = 1.86, RX = -1.78, HUB = 0.43, ARCH_R = 0.50;
  const s = new THREE.Shape();
  s.moveTo(-2.78, 0.44);
  s.lineTo(RX - ARCH_R, 0.41);
  s.absarc(RX, HUB, ARCH_R, Math.PI, 0, true);
  s.lineTo(FX - ARCH_R, 0.40);
  s.absarc(FX, HUB, ARCH_R, Math.PI, 0, true);
  s.lineTo(2.74, 0.44);
  s.lineTo(2.78, 1.24);
  s.quadraticCurveTo(2.60, 1.34, 2.25, 1.35);
  s.lineTo(1.22, 1.37);
  s.lineTo(-2.76, 1.36);
  s.lineTo(-2.78, 0.44);

  const depth = 0.10;
  const geo = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.022, bevelSegments: 3, curveSegments: 22,
  });
  // Map shape (x=Z, y=Y, z=thickness) -> car (X, Y, Z) without flipping Z!
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i); // car Z
    const sy = pos.getY(i); // car Y
    const sz = pos.getZ(i); // thickness 0..depth
    pos.setXYZ(i, sign * (0.90 + sz - depth), sy, sx);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 1. Full-size crew-cab pickup (real wheel-arch cutouts, open bed, C-clamp DRLs, full interior!). */
export function createHeroPickup(opts?: { showroom?: boolean }): HeroSedan {
  const showroom = opts?.showroom ?? false;
  const p = makePalette(showroom, 0x3b4d5a);
  const root = new THREE.Group();
  root.name = 'hero-pickup';
  const cluster = makeClusterDrawer();
  const infoTex = makeInfotainmentTexture();

  // Sculpted side flanks WITH arch cutouts + dark liners
  root.add(new THREE.Mesh(makePickupSidePanel(1), p.paint));
  root.add(new THREE.Mesh(makePickupSidePanel(-1), p.paint));
  for (const ax of [1.86, -1.78]) {
    for (const sx of [-1, 1]) {
      const liner = new THREE.Mesh(new THREE.CylinderGeometry(0.495, 0.495, 0.36, 26, 1, true, 0, Math.PI), p.well);
      liner.rotation.z = Math.PI / 2;
      liner.position.set(sx * 0.84, 0.43, ax);
      root.add(liner);
      // Bold matte wheel-arch flare molding
      const flare = new THREE.Mesh(new THREE.TorusGeometry(0.515, 0.032, 10, 22, Math.PI), p.trim);
      flare.rotation.y = Math.PI / 2;
      flare.position.set(sx * 1.005, 0.43, ax);
      root.add(flare);
    }
  }

  // Underbody frame + recessed cargo bed floor (sits cleanly inside narrow frame rails between rear wheels!)
  const frameRail = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.24, 5.15), p.well);
  frameRail.position.set(0, 0.56, 0.0); root.add(frameRail);
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 2.22), p.bedLiner);
  bedFloor.position.set(0, 0.86, -1.66); root.add(bedFloor);
  // Subtle corrugated bed ribs
  for (let i = -5; i <= 5; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 2.12), p.trim);
    rib.position.set(i * 0.14, 0.905, -1.66); root.add(rib);
  }
  const bedBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.50, 0.08), p.bedLiner);
  bedBulkhead.position.set(0, 1.12, -0.58); root.add(bedBulkhead);
  const tailgate = new THREE.Mesh(new RoundedBoxGeometry(1.86, 0.58, 0.10, 3, 0.03), p.paint);
  tailgate.position.set(0, 1.10, -2.74); root.add(tailgate);

  // High sculpted power-dome hood sitting cleanly ABOVE front tires (`y = 1.16..1.40` > tire top `0.86`!)
  const hood = new THREE.Mesh(new RoundedBoxGeometry(1.94, 0.26, 1.58, 4, 0.08), p.paint);
  hood.position.set(0, 1.24, 1.96); root.add(hood);
  const dome = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.06, 1.28, 3, 0.03), p.paint);
  dome.position.set(0, 1.38, 1.92); root.add(dome);
  // Lower engine bay & bold upright grille + chrome bars + tow hooks
  const radWall = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.58, 0.22), p.trim);
  radWall.position.set(0, 0.88, 2.66); root.add(radWall);
  const grille = new THREE.Mesh(new RoundedBoxGeometry(1.26, 0.48, 0.09, 3, 0.025), p.trim);
  grille.position.set(0, 0.98, 2.77); root.add(grille);
  for (const gy of [0.89, 1.07]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.045, 0.04), p.alum);
    bar.position.set(0, gy, 2.82); root.add(bar);
  }
  const fBump = new THREE.Mesh(new RoundedBoxGeometry(2.04, 0.24, 0.26, 3, 0.04), p.alum);
  fBump.position.set(0, 0.54, 2.76); root.add(fBump);
  const rBump = new THREE.Mesh(new RoundedBoxGeometry(2.04, 0.22, 0.24, 3, 0.04), p.alum);
  rBump.position.set(0, 0.56, -2.78); root.add(rBump);

  // Crew cab roof, floor, steps, pillars, glass, tow mirrors, lights
  const roof = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.10, 1.94, 4, 0.045), p.paint);
  roof.position.set(0, 1.92, 0.22); root.add(roof);
  const floorCab = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.12, 1.88), p.trim);
  floorCab.position.set(0, 0.66, 0.26); root.add(floorCab);
  for (const sx of [-1, 1]) {
    // Running board step
    const step = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.06, 1.98, 2, 0.015), p.trim);
    step.position.set(sx * 0.98, 0.42, 0.26); root.add(step);
    const pA = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.72, 0.095, 2, 0.02), p.trim);
    pA.position.set(sx * 0.85, 1.60, 1.12); pA.rotation.x = -0.45; root.add(pA);
    const pB = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.58, 0.11, 2, 0.02), p.trim);
    pB.position.set(sx * 0.87, 1.62, 0.18); root.add(pB);
    const pC = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.60, 0.16, 2, 0.02), p.paint);
    pC.position.set(sx * 0.86, 1.62, -0.66); root.add(pC);
    // Tow mirror with dual arms
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), p.trim);
    arm.position.set(sx * 1.04, 1.44, 0.96); root.add(arm);
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.30, 0.14, 2, 0.02), p.trim);
    mirror.position.set(sx * 1.18, 1.48, 0.95); root.add(mirror);
    // C-clamp DRL + dual headlamp projectors
    const drlTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.05), p.drl);
    drlTop.position.set(sx * 0.80, 1.16, 2.79); root.add(drlTop);
    const drlBot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.05), p.drl);
    drlBot.position.set(sx * 0.80, 0.86, 2.79); root.add(drlBot);
    const drlSide = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.32, 0.05), p.drl);
    drlSide.position.set(sx * 0.92, 1.01, 2.79); root.add(drlSide);
    const proj = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.04), p.drl);
    proj.position.set(sx * 0.78, 1.01, 2.78); root.add(proj);
    // Amber cab clearance lamps
    const am = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.08), p.amber);
    am.position.set(sx * 0.54, 1.98, 1.08); root.add(am);
    // Vertical LED taillamps
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.42, 0.06), p.tail);
    tl.position.set(sx * 0.92, 1.08, -2.81); root.add(tl);
    // Door side glass
    const sGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.50), p.glass);
    sGlass.rotation.y = Math.PI / 2; sGlass.position.set(sx * 0.88, 1.62, 0.20); root.add(sGlass);
  }
  const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.04), p.tail);
  chmsl.position.set(0, 1.96, -0.76); root.add(chmsl);
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 0.72), p.glass);
  ws.position.set(0, 1.62, 1.12); ws.rotation.x = -0.45; root.add(ws);
  const rGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.50), p.glass);
  rGlass.position.set(0, 1.62, -0.74); root.add(rGlass);

  // Full interior: wide seats, center console, dash, 12" screen, live cluster, wheel + hands
  for (const sx of [-0.46, 0.46]) {
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.14, 0.54, 3, 0.03), p.seat);
    base.position.set(sx, 0.98, 0.18); root.add(base);
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.62, 0.13, 3, 0.03), p.seat);
    back.position.set(sx, 1.32, -0.06); back.rotation.x = -0.18; root.add(back);
    const hr = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.18, 0.10, 3, 0.03), p.seat);
    hr.position.set(sx, 1.72, -0.14); root.add(hr);
  }
  const rearBench = new THREE.Mesh(new RoundedBoxGeometry(1.54, 0.16, 0.46, 3, 0.03), p.seat);
  rearBench.position.set(0, 0.98, -0.42); root.add(rearBench);
  const consoleBox = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.36, 1.05, 3, 0.03), p.dash);
  consoleBox.position.set(0, 0.96, 0.34); root.add(consoleBox);
  const dash = new THREE.Mesh(new RoundedBoxGeometry(1.70, 0.34, 0.44, 3, 0.04), p.dash);
  dash.position.set(0, 1.28, 0.96); root.add(dash);
  const ambient = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.014, 0.018), p.accent);
  ambient.position.set(0, 1.31, 0.74); root.add(ambient);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.148), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0.46, 1.36, 0.73); clPlane.rotation.y = Math.PI; root.add(clPlane);
  const navPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.18), new THREE.MeshBasicNodeMaterial({ map: infoTex }));
  navPlane.position.set(0, 1.30, 0.73); navPlane.rotation.y = Math.PI; root.add(navPlane);

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.46, 1.24, 0.46); wheelGroup.rotation.x = -0.34;
  wheelGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.022, 14, 36), p.trim));
  wheelGroup.add(new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.11, 0.05, 3, 0.02), p.trim));
  const topMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.048, 0.048), p.tail);
  topMark.position.set(0, 0.188, 0); wheelGroup.add(topMark);
  for (const sx of [-1, 1]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.025), p.alum);
    spoke.position.set(sx * 0.10, -0.02, 0); wheelGroup.add(spoke);
    const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.048, 6, 10), p.skin);
    hand.position.set(sx * 0.188, 0, -0.014); wheelGroup.add(hand);
  }
  root.add(wheelGroup);
  const mirrorCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.06), new THREE.MeshBasicNodeMaterial({ color: 0x24344d }));
  mirrorCenter.position.set(0, 1.76, 0.70); mirrorCenter.rotation.y = Math.PI; root.add(mirrorCenter);

  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of [[0.92, 1.86], [-0.92, 1.86], [0.92, -1.78], [-0.92, -1.78]]) {
    const w = makeDetailedWheel(0.43, 0.28, 6, p.tire, p.alum, p.rotor);
    w.position.set(wx, 0.43, wz); root.add(w); wheels.push(w);
  }
  const tris = batchStatic(root, new Set([wheelGroup, ...wheels, mirrorCenter]));
  return {
    root, eyeLocal: new THREE.Vector3(0.46, 1.56, 0.04), wheelGroup, wheels, mirrorCenter, triangleCount: tris,
    setTelemetry: (mph, rpm, steer, hi, brake, mp, lt = false, rt = false) => {
      cluster.update(mph, rpm, hi, lt, rt, mp);
      wheelGroup.rotation.z = -steer * 1.4;
      p.uTail.value.setRGB(brake ? 48 : showroom ? 2.8 : 28, brake ? 0.5 : showroom ? 0.08 : 0.35, brake ? 0.25 : showroom ? 0.05 : 0.20);
    },
    dispose: () => { cluster.texture.dispose(); infoTex.dispose(); },
  };
}

/** 2. Class-8 long-nose sleeper tractor + articulated 53-ft dry-van trailer (0.48 m swing clearance!). */
export function createHeroSemi(opts?: { showroom?: boolean }): HeroSedan {
  const showroom = opts?.showroom ?? false;
  const p = makePalette(showroom, 0x742428);
  const root = new THREE.Group();
  root.name = 'hero-semi';
  const cluster = makeClusterDrawer();
  const infoTex = makeInfotainmentTexture();

  // Heavy chassis frame rails from nose to fifth wheel
  for (const sx of [-0.46, 0.46]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 7.15), p.well);
    rail.position.set(sx, 0.72, 0.05); root.add(rail);
  }

  // Long-nose hood, curved steer fenders, chrome grille, bumper, vertical stacks, sleeper cab
  const hood = new THREE.Mesh(new RoundedBoxGeometry(1.64, 1.08, 2.38, 4, 0.11), p.paint);
  hood.position.set(0, 1.48, 2.36); root.add(hood);
  const grille = new THREE.Mesh(new RoundedBoxGeometry(1.30, 1.02, 0.14, 3, 0.03), p.alum);
  grille.position.set(0, 1.46, 3.55); root.add(grille);
  for (let i = -3; i <= 3; i++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.90, 0.05), p.trim);
    louver.position.set(i * 0.16, 1.46, 3.62); root.add(louver);
  }
  const bumper = new THREE.Mesh(new RoundedBoxGeometry(2.46, 0.44, 0.26, 3, 0.04), p.alum);
  bumper.position.set(0, 0.62, 3.56); root.add(bumper);
  // Aero sleeper cab + raised roof fairing
  const cabRoof = new THREE.Mesh(new RoundedBoxGeometry(2.26, 0.22, 2.48, 4, 0.06), p.paint);
  cabRoof.position.set(0, 3.04, 0.04); root.add(cabRoof);
  const fairing = new THREE.Mesh(new RoundedBoxGeometry(2.20, 0.68, 1.48, 4, 0.12), p.paint);
  fairing.position.set(0, 3.42, -0.45); fairing.rotation.x = 0.28; root.add(fairing);
  const sleeper = new THREE.Mesh(new RoundedBoxGeometry(2.34, 2.02, 1.48, 4, 0.08), p.paint);
  sleeper.position.set(0, 2.10, -0.58); root.add(sleeper);
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.20, 1.38), p.trim);
  cabFloor.position.set(0, 1.08, 0.72); root.add(cabFloor);
  // Split flat windshield
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(2.08, 0.96), p.glass);
  ws.position.set(0, 2.46, 1.24); ws.rotation.x = -0.14; root.add(ws);
  const wsDiv = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.08), p.trim);
  wsDiv.position.set(0, 2.46, 1.25); root.add(wsDiv);

  for (const sx of [-1, 1]) {
    // Steer-axle curved fenders cleanly clearing 0.51 m steer tires
    const fender = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.50, 24, 1, true, 0, Math.PI), p.paint);
    fender.rotation.z = Math.PI / 2; fender.position.set(sx * 1.06, 0.51, 2.75); root.add(fender);
    // Air cleaner cans + vertical dual chrome stacks
    const airCan = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.62, 16), p.alum);
    airCan.position.set(sx * 1.12, 1.54, 1.22); root.add(airCan);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 3.05, 16), p.alum);
    stack.position.set(sx * 1.24, 2.28, -0.15); root.add(stack);
    // Polished aluminum diesel tanks
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.55, 20), p.alum);
    tank.rotation.x = Math.PI / 2; tank.position.set(sx * 1.08, 0.68, -0.35); root.add(tank);
    // Dual rectangular chrome headlamps + amber corner lights
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.20, 0.08), p.drl);
    hl.position.set(sx * 0.96, 1.04, 3.55); root.add(hl);
    const blinker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.08), p.amber);
    blinker.position.set(sx * 1.20, 1.04, 3.55); root.add(blinker);
    // West-coast chrome mirrors
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.56, 0.14, 2, 0.02), p.alum);
    mirror.position.set(sx * 1.40, 2.22, 1.08); root.add(mirror);
    const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.05), p.alum);
    mArm.position.set(sx * 1.24, 2.42, 1.08); root.add(mArm);
    const pA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.18, 0.12), p.trim);
    pA.position.set(sx * 1.10, 2.42, 1.20); root.add(pA);
    const sGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.72), p.glass);
    sGlass.rotation.y = Math.PI / 2; sGlass.position.set(sx * 1.14, 2.38, 0.65); root.add(sGlass);
    // Tractor mudflaps behind tandem drives
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.60, 0.03), p.trim);
    flap.position.set(sx * 1.08, 0.44, -3.54); root.add(flap);
  }
  for (let i = -2; i <= 2; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.08), p.amber);
    m.position.set(i * 0.38, 3.17, 1.18); root.add(m);
  }

  // Articulated 53-ft dry-van trailer hinged at fifth wheel (`z = -2.15`, box front `z = -1.80` -> 0.48 m behind sleeper!)
  const trailer = new THREE.Group();
  trailer.position.set(0, 0, -2.15);
  const whiteMat = showroom
    ? new THREE.MeshStandardNodeMaterial({ color: 0xe2e8f0, roughness: 0.42, metalness: 0.12 })
    : makeCabinMaterial('semi-trailer', [0.30, 0.32, 0.35], 0.30, 24);
  const box = new THREE.Mesh(new RoundedBoxGeometry(2.54, 2.75, 13.6, 3, 0.05), whiteMat);
  box.position.set(0, 2.72, -6.45); trailer.add(box);
  // Subtle DOT reflective red/white stripe + landing gear legs + ICC underride guard
  const dotStripe = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.07, 13.4), p.tail);
  dotStripe.position.set(0, 1.38, -6.45); trailer.add(dotStripe);
  for (const sx of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.92, 0.12), p.trim);
    leg.position.set(sx, 0.88, -2.15); trailer.add(leg);
  }
  const icc = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.14, 0.08), p.trim);
  icc.position.set(0, 0.56, -13.18); trailer.add(icc);
  for (const sx of [-1.10, 1.10]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.06), p.tail);
    tl.position.set(sx, 1.24, -13.26); trailer.add(tl);
    for (const tz of [-10.7, -11.95]) {
      const tw = makeDetailedWheel(0.51, 0.32, 8, p.tire, p.alum, p.rotor);
      tw.position.set(sx, 0.51, tz); trailer.add(tw);
    }
  }
  root.add(trailer);

  // High command dash + wrap-around switch console + live cluster + big wheel
  const dash = new THREE.Mesh(new RoundedBoxGeometry(2.08, 0.36, 0.48, 3, 0.04), p.dash);
  dash.position.set(0, 1.94, 1.02); root.add(dash);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.16), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0.56, 2.04, 0.77); clPlane.rotation.y = Math.PI; root.add(clPlane);
  const navPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.16), new THREE.MeshBasicNodeMaterial({ map: infoTex }));
  navPlane.position.set(0.06, 2.02, 0.77); navPlane.rotation.y = Math.PI; root.add(navPlane);
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.56, 1.88, 0.52); wheelGroup.rotation.x = -0.68;
  wheelGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.024, 14, 36), p.trim));
  wheelGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16), p.alum));
  root.add(wheelGroup);
  const mirrorCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.02), new THREE.MeshBasicNodeMaterial({ color: 0x111 }));
  mirrorCenter.visible = false; root.add(mirrorCenter);

  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of [[1.10, 2.75], [-1.10, 2.75], [1.08, -1.65], [-1.08, -1.65], [1.08, -2.92], [-1.08, -2.92]]) {
    const w = makeDetailedWheel(0.51, 0.34, 8, p.tire, p.alum, p.rotor);
    w.position.set(wx, 0.51, wz); root.add(w); wheels.push(w);
  }
  const tris = batchStatic(root, new Set([wheelGroup, trailer, ...wheels, mirrorCenter]));
  return {
    root, eyeLocal: new THREE.Vector3(0.56, 2.40, 0.24), wheelGroup, wheels, mirrorCenter, triangleCount: tris,
    setTelemetry: (mph, rpm, steer, hi, brake, mp, lt = false, rt = false) => {
      cluster.update(mph, rpm, hi, lt, rt, mp);
      wheelGroup.rotation.z = -steer * 2.0;
      trailer.rotation.y = -steer * 0.16;
      p.uTail.value.setRGB(brake ? 48 : showroom ? 2.8 : 28, brake ? 0.5 : showroom ? 0.08 : 0.35, brake ? 0.25 : showroom ? 0.05 : 0.20);
    },
    dispose: () => { cluster.texture.dispose(); infoTex.dispose(); },
  };
}

/** 3. Sport-touring motorcycle + leaning rider with sculpted fairing, windshield, swingarm & TFT dash! */
export function createHeroMotorcycle(opts?: { showroom?: boolean }): HeroSedan {
  const showroom = opts?.showroom ?? false;
  const p = makePalette(showroom, 0xb91c1c);
  const root = new THREE.Group();
  root.name = 'hero-motorcycle';
  const leanGroup = new THREE.Group();
  root.add(leanGroup);
  const cluster = makeClusterDrawer();

  // Frame, sculpted fuel tank, front sport fairing + windscreen, seat, tail, swingarm & exhaust
  const tank = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.28, 0.64, 4, 0.11), p.paint);
  tank.position.set(0, 0.89, 0.14); leanGroup.add(tank);
  const engine = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.38, 0.58, 3, 0.06), p.trim);
  engine.position.set(0, 0.56, 0.06); leanGroup.add(engine);
  const cowl = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.32, 0.54, 4, 0.10), p.paint);
  cowl.position.set(0, 0.94, 0.56); cowl.rotation.x = 0.22; leanGroup.add(cowl);
  const screen = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.34, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84), p.glass);
  screen.position.set(0, 1.18, 0.54); screen.rotation.x = -0.62; leanGroup.add(screen);
  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.09, 0.46, 3, 0.03), p.seat);
  seat.position.set(0, 0.82, -0.34); leanGroup.add(seat);
  const tailCowling = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.17, 0.58, 3, 0.05), p.paint);
  tailCowling.position.set(0, 0.88, -0.78); tailCowling.rotation.x = 0.18; leanGroup.add(tailCowling);
  for (const sx of [-0.11, 0.11]) {
    const swing = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.68), p.alum);
    swing.position.set(sx, 0.34, -0.44); leanGroup.add(swing);
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.020, 0.72, 12), p.alum);
    fork.position.set(sx, 0.64, 0.64); fork.rotation.x = -0.36; leanGroup.add(fork);
    // Rider legs & boots straddling tank
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.28, 6, 10), p.sleeve);
    thigh.position.set(sx * 1.9, 0.82, -0.18); thigh.rotation.x = 0.78; leanGroup.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.26, 6, 10), p.trim);
    shin.position.set(sx * 2.0, 0.56, -0.12); shin.rotation.x = -0.32; leanGroup.add(shin);
    // Rider arms reaching bars
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.32, 6, 10), p.sleeve);
    arm.position.set(sx * 2.35, 1.15, 0.14); arm.rotation.x = 1.05; arm.rotation.z = sx * 0.22; leanGroup.add(arm);
  }
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.042, 0.68, 16), p.alum);
  exhaust.rotation.x = Math.PI * 0.44; exhaust.position.set(0.22, 0.46, -0.62); leanGroup.add(exhaust);
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 22), p.drl);
  hl.rotation.x = Math.PI / 2; hl.position.set(0, 0.96, 0.82); leanGroup.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.04), p.tail);
  tl.position.set(0, 0.94, -1.07); leanGroup.add(tl);

  // Handlebars + mirrors + TFT dash
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 1.04, 0.44);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.74, 12), p.alum);
  bar.rotation.z = Math.PI / 2; wheelGroup.add(bar);
  for (const sx of [-1, 1]) {
    const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.042, 6, 10), p.trim);
    hand.position.set(sx * 0.34, 0, -0.01); wheelGroup.add(hand);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.02), p.trim);
    stem.position.set(sx * 0.32, 0.08, 0.08); wheelGroup.add(stem);
    const mHead = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.06, 0.03, 2, 0.01), p.trim);
    mHead.position.set(sx * 0.39, 0.13, 0.08); wheelGroup.add(mHead);
  }
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.09), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0, 0.08, 0.13); clPlane.rotation.y = Math.PI; clPlane.rotation.x = 0.42; wheelGroup.add(clPlane);
  leanGroup.add(wheelGroup);

  // Rider torso + full-face helmet (placed neatly behind `eyeLocal` so first-person stays unobstructed!)
  const torso = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.48, 0.24, 4, 0.08), p.sleeve);
  torso.position.set(0, 1.18, -0.32); torso.rotation.x = 0.46; leanGroup.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), p.paint);
  helmet.position.set(0, 1.50, -0.22); leanGroup.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.147, 16, 12, -0.65, 1.3, 1.1, 0.45), p.well);
  visor.position.set(0, 1.50, -0.22); visor.rotation.y = Math.PI * 0.5; leanGroup.add(visor);

  const mirrorCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.02), new THREE.MeshBasicNodeMaterial({ color: 0x111 }));
  mirrorCenter.visible = false; root.add(mirrorCenter);
  const wheels: THREE.Group[] = [];
  for (const wz of [0.76, -0.78]) {
    const w = makeDetailedWheel(0.31, wz > 0 ? 0.13 : 0.18, 5, p.tire, p.alum, p.rotor);
    w.position.set(0, 0.31, wz); leanGroup.add(w); wheels.push(w);
  }
  const tris = batchStatic(root, new Set([wheelGroup, ...wheels, mirrorCenter, leanGroup]));
  return {
    root, eyeLocal: new THREE.Vector3(0, 1.50, 0.10), wheelGroup, wheels, mirrorCenter, triangleCount: tris,
    setTelemetry: (mph, rpm, steer, hi, brake, mp, lt = false, rt = false) => {
      cluster.update(mph, rpm, hi, lt, rt, mp);
      wheelGroup.rotation.y = steer * 0.35;
      leanGroup.rotation.z = -steer * 0.32;
      p.uTail.value.setRGB(brake ? 48 : showroom ? 2.8 : 28, brake ? 0.5 : showroom ? 0.08 : 0.35, brake ? 0.25 : showroom ? 0.05 : 0.20);
    },
    dispose: () => { cluster.texture.dispose(); },
  };
}
