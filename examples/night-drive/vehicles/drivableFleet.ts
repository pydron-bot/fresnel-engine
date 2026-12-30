/**
 * Job 132 — Remaining 3 drivable unbadged vehicles (`pickup`, `semi` + 53-ft dry-van trailer,
 * `motorcycle` + proportional rider), built from pure TypeScript parametric plain-array generators:
 *   - `generators/pickupBody.ts` (`buildPickupBody`)
 *   - `generators/semiBody.ts` (`buildSemiBody`)
 *   - `generators/motorcycleBody.ts` (`buildMotorcycleBody`)
 *
 * Upgraded to `HeroSedan` material, mirror, and interior standard: clearcoat metallic paint over
 * micro-flake normal map reflecting PMREM studio/night env, tinted glass, recessed lamp optics,
 * articulated 5-finger hands + cuffs, `1024×360` digital gauges + infotainment/ELD/TFT screens,
 * dark A-pillar trim at night, and live rear-facing `RenderTarget` side mirrors on High!
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { uniform } from 'three/tsl';
import { uExposure } from '../light/units';
import { makeCabinMaterial } from '../light/cabinLighting';
import { wheelTurn } from './wheelTurn';
import { makeClusterDrawer, makeInfotainmentTexture, makeStitchedLeatherTexture } from './heroTextures';
import { makeFlakeNormalTexture, makeGrainBumpTexture } from './headstart/envAndTex';
import type { RawMeshBucket, V3 } from './headstart/geo';
import type { VehicleBodyArrays } from './headstart/sedanBody';
import { buildPickupBody } from './generators/pickupBody';
import { buildSemiBody } from './generators/semiBody';
import { buildMotorcycleBody } from './generators/motorcycleBody';
import type { HeroSedan } from './heroSedan';

function rawToGeo(b: RawMeshBucket): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.normals, 3));
  g.setIndex(new THREE.BufferAttribute(b.indices, 1));
  return g;
}

function assignMirrorUVs(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  const dx = Math.max(1e-4, bb.max.x - bb.min.x);
  const dy = Math.max(1e-4, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = 1 - (pos.getX(i) - bb.min.x) / dx;
    uvs[i * 2 + 1] = (pos.getY(i) - bb.min.y) / dy;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function makeHands(side: -1 | 1, skinMat: THREE.Material, cuffMat: THREE.Material, sleeveMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const palm = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.088, 0.068, 3, 0.014), skinMat);
  palm.position.set(side * 0.012, -0.012, -0.022); palm.rotation.z = side * 0.14; g.add(palm);
  for (let i = 0; i < 4; i++) {
    const fy = 0.026 - i * 0.020;
    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.025, 4, 8), skinMat);
    prox.position.set(side * 0.002, fy, 0.022); prox.rotation.z = Math.PI / 2; prox.rotation.y = -side * 0.35; g.add(prox);
    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.020, 4, 8), skinMat);
    dist.position.set(-side * 0.018, fy - 0.002, 0.014); dist.rotation.x = 0.25; dist.rotation.z = side * 0.22; g.add(dist);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.032, 4, 8), skinMat);
  thumb.position.set(-side * 0.016, 0.032, -0.015); thumb.rotation.z = side * 0.85; g.add(thumb);
  const arm = new THREE.Group();
  arm.position.set(side * 0.018, -0.042, -0.038); arm.rotation.set(1.02, 0, -side * 0.24);
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.029, 0.08, 12), skinMat); wrist.position.y = -0.028; arm.add(wrist);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.037, 0.032, 12), cuffMat); cuff.position.y = -0.072; arm.add(cuff);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.056, 0.28, 12), sleeveMat); sleeve.position.y = -0.22; arm.add(sleeve);
  g.add(arm);
  return g;
}

function batchStatic(root: THREE.Group, dynamicRoots: Set<THREE.Object3D>): number {
  root.updateMatrixWorld(true);
  const isDyn = (o: THREE.Object3D) => {
    let c: THREE.Object3D | null = o;
    while (c && c !== root) { if (dynamicRoots.has(c)) return true; c = c.parent; }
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
    if (list) list.push(g); else buckets.set(mat, [g]);
    rem.push(m);
  });
  for (const m of rem) m.removeFromParent();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (merged) { const mesh = new THREE.Mesh(merged, mat); mesh.frustumCulled = false; root.add(mesh); }
    for (const g of geos) g.dispose();
  }
  let tris = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) tris += m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
  });
  return Math.round(tris);
}

function makeMaterialSet(showroom: boolean, paintHex: number, flakeTex: THREE.Texture, grainTex: THREE.Texture) {
  const std = (hex: number, rough: number, metal = 0.06, bump = false, envI = 1.0) =>
    new THREE.MeshStandardNodeMaterial({
      color: hex, roughness: rough, metalness: metal,
      bumpMap: bump ? grainTex : null, bumpScale: bump ? 0.0025 : 0,
      envMapIntensity: showroom ? envI : envI * 0.28, side: THREE.DoubleSide,
    });
  const drlMat = new THREE.MeshBasicNodeMaterial();
  drlMat.colorNode = (showroom ? uniform(new THREE.Color(2.6, 2.7, 2.9)) : uniform(new THREE.Color(42, 41, 38)).mul(uExposure)) as never;
  const lowbeamMat = new THREE.MeshBasicNodeMaterial();
  lowbeamMat.colorNode = (showroom ? uniform(new THREE.Color(3.6, 3.7, 4.0)) : uniform(new THREE.Color(68, 66, 60)).mul(uExposure)) as never;
  const uTailCol = uniform(new THREE.Color(showroom ? 2.4 : 26, showroom ? 0.08 : 0.35, showroom ? 0.05 : 0.20));
  const tailMat = new THREE.MeshBasicNodeMaterial();
  tailMat.colorNode = (showroom ? uTailCol : uTailCol.mul(uExposure)) as never;

  const mats: Record<string, THREE.Material> = {
    paint: new THREE.MeshPhysicalNodeMaterial({
      color: paintHex, roughness: 0.22, metalness: 0.72, clearcoat: 1.0, clearcoatRoughness: 0.04,
      normalMap: flakeTex, normalScale: new THREE.Vector2(0.06, 0.06),
      envMapIntensity: showroom ? 1.35 : 0.26, side: showroom ? THREE.DoubleSide : THREE.FrontSide,
    }),
    dark: std(0x030304, 0.96, 0.0, false, 0.06),
    black: new THREE.MeshPhysicalNodeMaterial({ color: 0x0b0d10, roughness: 0.14, metalness: 0.15, clearcoat: 0.7, clearcoatRoughness: 0.05, side: THREE.DoubleSide }),
    trim: std(0x1b1e23, 0.64, 0.06, true),
    chrome: std(0xd8dde4, 0.10, 0.98, false, 1.4),
    satin: std(0xa5acb6, 0.28, 0.92, false, 1.2),
    alloy: std(0xb4bbc4, 0.24, 0.94, false, 1.3),
    alloydark: std(0x282c32, 0.36, 0.82),
    gold: std(0xc9a13b, 0.24, 0.92, false, 1.2),
    rubber: std(0x121316, 0.82, 0.0),
    tire: std(0x16181c, 0.86, 0.02, true),
    disc: std(0x8e939a, 0.30, 0.92),
    caliper: std(0x9a1e1c, 0.38, 0.45),
    plate: std(0xe8eaec, 0.40, 0.04),
    under: std(0x0e1013, 0.88, 0.06),
    trailer: std(0xdce0e6, 0.44, 0.24, true, 0.9),
    jacket: std(0x202630, 0.78, 0.04, true),
    pants: std(0x1b2230, 0.86, 0.02, true),
    leather: std(0x1c1816, 0.46, 0.05, true),
    helmet: new THREE.MeshPhysicalNodeMaterial({ color: 0xe6e8ec, roughness: 0.12, metalness: 0.25, clearcoat: 1.0, clearcoatRoughness: 0.02, side: THREE.DoubleSide }),
    visor: new THREE.MeshPhysicalNodeMaterial({ color: 0x0a1016, roughness: 0.03, metalness: 0.65, clearcoat: 1.0, clearcoatRoughness: 0.01, side: THREE.DoubleSide }),
    amber: new THREE.MeshBasicNodeMaterial({ color: showroom ? 0xd96e14 : 0xff8a18 }),
    glass: new THREE.MeshPhysicalNodeMaterial({
      color: 0x1a262c, roughness: 0.03, metalness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.02,
      transparent: true, opacity: showroom ? 0.34 : 0.16, depthWrite: false, envMapIntensity: 1.45, side: THREE.DoubleSide,
    }),
    glassdark: new THREE.MeshPhysicalNodeMaterial({
      color: 0x0b1014, roughness: 0.03, metalness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.02,
      transparent: true, opacity: showroom ? 0.56 : 0.24, depthWrite: false, envMapIntensity: 1.35, side: THREE.DoubleSide,
    }),
    lens: new THREE.MeshPhysicalNodeMaterial({
      color: 0xffffff, roughness: 0.02, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.01,
      transparent: true, opacity: 0.09, depthWrite: false, envMapIntensity: 0.85, side: THREE.DoubleSide,
    }),
    lensred: new THREE.MeshPhysicalNodeMaterial({
      color: 0x9b0d12, roughness: 0.05, metalness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.02,
      transparent: true, opacity: 0.58, depthWrite: false, envMapIntensity: 1.3, side: THREE.DoubleSide,
    }),
    led: drlMat,
    lowbeam: lowbeamMat,
    tail: tailMat,
  };
  return { mats, uTailCol };
}

function mountBody(
  root: THREE.Group,
  body: VehicleBodyArrays,
  mats: Record<string, THREE.Material>,
  leftMirrorMat: THREE.Material,
  rightMirrorMat: THREE.Material,
): THREE.Group[] {
  const byPart = new Map<string, { mat: string; geo: THREE.BufferGeometry }[]>();
  for (const b of body.buckets) {
    const geo = rawToGeo(b);
    const list = byPart.get(b.part);
    if (list) list.push({ mat: b.mat, geo }); else byPart.set(b.part, [{ mat: b.mat, geo }]);
  }
  for (const [part, list] of byPart.entries()) {
    if (part.startsWith('wheel_') || part.startsWith('brake_')) continue;
    for (const { mat, geo } of list) {
      if (part === 'mirror_L' || part === 'mirror_R') {
        assignMirrorUVs(geo);
        const mm = new THREE.Mesh(geo, part === 'mirror_L' ? leftMirrorMat : rightMirrorMat);
        mm.name = part; root.add(mm);
      } else {
        root.add(new THREE.Mesh(geo, mats[mat] ?? mats.trim));
      }
    }
  }
  const wheels: THREE.Group[] = [];
  for (const wd of body.wheels) {
    const wg = new THREE.Group();
    wg.position.set(wd.position[0], wd.position[1], wd.position[2]);
    for (const { mat, geo } of byPart.get(wd.partKey) ?? []) wg.add(new THREE.Mesh(geo, mats[mat] ?? mats.tire));
    root.add(wg);
    wheels.push(wg);

    const bg = new THREE.Group();
    bg.position.set(wd.position[0], wd.position[1], wd.position[2]);
    for (const { mat, geo } of byPart.get(wd.brakeKey) ?? []) bg.add(new THREE.Mesh(geo, mats[mat] ?? mats.disc));
    root.add(bg);
  }
  return wheels;
}

function makeMirrorRig(phone: boolean, showroom: boolean, body: VehicleBodyArrays) {
  const rtLeft = !phone && !showroom ? new THREE.RenderTarget(192, 128, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  const rtRight = !phone && !showroom ? new THREE.RenderTarget(192, 128, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  const mCam = rtLeft ? new THREE.PerspectiveCamera(44, 1.5, 0.4, 900) : null;
  const mkMat = (rt: THREE.RenderTarget | null) =>
    rt
      ? new THREE.MeshBasicNodeMaterial({ map: rt.texture })
      : new THREE.MeshStandardNodeMaterial({ color: showroom ? 0x6b7c92 : 0x162234, roughness: 0.04, metalness: 0.96, envMapIntensity: 1.5 });
  const leftMirrorMat = mkMat(rtLeft);
  const rightMirrorMat = mkMat(rtRight);
  const targets: { rt: THREE.RenderTarget; offset: V3; look: V3; fov: number }[] = [];
  if (rtLeft && rtRight) {
    const [lx, ly, lz] = body.mirrors.leftGlassCenter;
    const [rx, ry, rz] = body.mirrors.rightGlassCenter;
    targets.push(
      { rt: rtLeft, offset: [lx + 0.04, ly, lz - 0.02], look: [lx + 2.4, ly - 0.14, -28], fov: 44 },
      { rt: rtRight, offset: [rx - 0.04, ry, rz - 0.02], look: [rx - 2.4, ry - 0.14, -28], fov: 44 },
    );
  }
  return { rtLeft, rtRight, mCam, leftMirrorMat, rightMirrorMat, targets };
}

function attachMirrorUpdater(
  root: THREE.Group,
  mCam: THREE.PerspectiveCamera | null,
  targets: { rt: THREE.RenderTarget; offset: V3; look: V3; fov: number }[],
) {
  let lastMs = -999;
  const tmpEye = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  return (
    renderer: THREE.WebGPURenderer, scene: THREE.Scene, carQuat: THREE.Quaternion, carPos: THREE.Vector3,
    _vFwd: THREE.Vector3, vUp: THREE.Vector3, _vRight: THREE.Vector3, nowMs: number,
  ) => {
    if (!mCam || !targets.length) return;
    if (nowMs - lastMs < 200) return;
    lastMs = nowMs;
    const prev = renderer.getRenderTarget();
    const vis = root.visible;
    root.visible = false;
    mCam.up.copy(vUp);
    for (const mt of targets) {
      tmpEye.set(...mt.offset).applyQuaternion(carQuat).add(carPos);
      tmpLook.set(...mt.look).applyQuaternion(carQuat).add(carPos);
      mCam.fov = mt.fov; mCam.position.copy(tmpEye); mCam.lookAt(tmpLook); mCam.updateProjectionMatrix();
      renderer.setRenderTarget(mt.rt);
      renderer.render(scene, mCam);
    }
    root.visible = vis;
    renderer.setRenderTarget(prev);
  };
}

/** 1. Unbadged Crew-Cab Pickup (`buildPickupBody` + HeroSedan-class truck cabin + live tow mirrors). */
export function createHeroPickup(opts?: { phone?: boolean; showroom?: boolean }): HeroSedan {
  const phone = opts?.phone ?? false;
  const showroom = opts?.showroom ?? false;
  const root = new THREE.Group();
  root.name = 'hero-pickup';

  const cluster = makeClusterDrawer();
  const infoTex = makeInfotainmentTexture();
  const stitchTex = makeStitchedLeatherTexture();
  const flakeTex = makeFlakeNormalTexture();
  const grainTex = makeGrainBumpTexture();
  const { mats, uTailCol } = makeMaterialSet(showroom, 0x2d4138, flakeTex, grainTex);

  const body = buildPickupBody(undefined, { detail: phone ? 2 : 3 });
  const mirrors = makeMirrorRig(phone, showroom, body);
  const wheels = mountBody(root, body, mats, mirrors.leftMirrorMat, mirrors.rightMirrorMat);

  // Hero-class crew-cab truck interior!
  const dashMat = showroom ? mats.trim : makeCabinMaterial('pk-dash', [0.11, 0.13, 0.16], 0.22, 22);
  const leatherMat = showroom ? mats.leather : makeCabinMaterial('pk-leather', [0.16, 0.14, 0.13], 0.34, 26);
  const stitchMat = showroom
    ? new THREE.MeshStandardNodeMaterial({ map: stitchTex, roughness: 0.56, metalness: 0.04, side: THREE.DoubleSide })
    : makeCabinMaterial('pk-stitch', [0.13, 0.12, 0.11], 0.28, 22);
  const alumMat = showroom ? mats.satin : makeCabinMaterial('pk-alum', [0.46, 0.49, 0.54], 0.80, 48);
  const pillarMat = showroom ? mats.trim : makeCabinMaterial('pk-pillar', [0.05, 0.055, 0.065], 0.05, 10);
  const skinMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0xc99679, roughness: 0.62 }) : makeCabinMaterial('pk-skin', [0.44, 0.31, 0.24], 0.18, 16);
  const cuffMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0xc8cfd8, roughness: 0.78 }) : makeCabinMaterial('pk-cuff', [0.46, 0.48, 0.52], 0.15, 12);
  const sleeveMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0x26313d, roughness: 0.86 }) : makeCabinMaterial('pk-sleeve', [0.10, 0.14, 0.18], 0.10, 10);
  const ambLine = new THREE.MeshBasicNodeMaterial();
  ambLine.colorNode = (showroom ? uniform(new THREE.Color(0.60, 0.76, 0.92)) : uniform(new THREE.Color(0.32, 0.46, 0.65)).mul(uExposure)) as never;

  const dash = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.34, 0.48, 4, 0.065), dashMat);
  dash.position.set(0, 1.24, 1.12); root.add(dash);
  const dashInlay = new THREE.Mesh(new RoundedBoxGeometry(1.68, 0.032, 0.03, 3, 0.008), alumMat);
  dashInlay.position.set(0, 1.28, 0.88); root.add(dashInlay);
  const ambDash = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.003, 0.008), ambLine);
  ambDash.position.set(0, 1.26, 0.865); root.add(ambDash);

  // Dark matte interior A-pillar grab-handle trims.
  for (const sx of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(sx * 0.86, 1.28, 1.38), new THREE.Vector3(sx * 0.78, 1.80, 0.82)]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.055, 8, false), pillarMat));
  }
  const clHood = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.055, 0.18, 3, 0.022), leatherMat);
  clHood.position.set(0.46, 1.485, 0.92); root.add(clHood);
  const clBack = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.155, 0.02, 3, 0.008), mats.black);
  clBack.position.set(0.46, 1.40, 0.878); root.add(clBack);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.138), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0.46, 1.40, 0.865); clPlane.rotation.y = Math.PI; root.add(clPlane);
  // Large vertical portrait truck infotainment screen mounted cleanly in front of dash!
  const navBezel = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.28, 0.022, 3, 0.012), alumMat);
  navBezel.position.set(0, 1.38, 0.872); root.add(navBezel);
  const navPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.255, 0.255), new THREE.MeshBasicNodeMaterial({ map: infoTex }));
  navPlane.position.set(0, 1.38, 0.858); navPlane.rotation.y = Math.PI; root.add(navPlane);
  // Wide truck center console + stitched seats + chunky shifter!
  const con = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.40, 1.15, 4, 0.05), dashMat);
  con.position.set(0, 0.92, 0.56); root.add(con);
  const arm = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.09, 0.48, 3, 0.03), leatherMat);
  arm.position.set(0, 1.15, 0.22); root.add(arm);
  const shifter = new THREE.Mesh(new RoundedBoxGeometry(0.065, 0.09, 0.085, 3, 0.024), leatherMat);
  shifter.position.set(0.10, 1.22, 0.68); root.add(shifter);
  for (const [sx, sz] of [[0.46, 0.24], [-0.46, 0.24]] as const) {
    const sC = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.14, 0.52, 3, 0.04), stitchMat); sC.position.set(sx, 0.88, sz); root.add(sC);
    const sB = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.64, 0.14, 3, 0.04), stitchMat); sB.position.set(sx, 1.24, sz - 0.22); sB.rotation.x = -0.18; root.add(sB);
  }
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.46, 1.195, 0.65); wheelGroup.rotation.x = -0.34;
  wheelGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.021, 14, 36), leatherMat));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.04, 20), leatherMat);
  hub.rotation.x = Math.PI / 2; hub.position.z = -0.012; wheelGroup.add(hub);
  for (const sx of [-1, 1]) {
    const sp = new THREE.Mesh(new RoundedBoxGeometry(0.125, 0.036, 0.024, 2, 0.008), alumMat);
    sp.position.set(sx * 0.105, -0.01, -0.01); wheelGroup.add(sp);
  }
  const hL = makeHands(1, skinMat, cuffMat, sleeveMat); hL.position.set(0.186, 0, -0.01); wheelGroup.add(hL);
  const hR = makeHands(-1, skinMat, cuffMat, sleeveMat); hR.position.set(-0.186, 0, -0.01); wheelGroup.add(hR);
  root.add(wheelGroup);
  if (!showroom) {
    const gl = new THREE.PointLight(0xaad2ff, 0.90, 2.0, 1.4); gl.position.set(0.46, 1.44, 0.80); root.add(gl);
  }

  const mStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.11, 10), dashMat);
  mStalk.position.set(0, 1.78, 0.75); mStalk.rotation.x = -0.2; root.add(mStalk);
  const mFrame = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.072, 0.024, 3, 0.014), dashMat);
  mFrame.position.set(0, 1.72, 0.734); root.add(mFrame);
  const dummyMirror = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.056), mirrors.leftMirrorMat);
  dummyMirror.position.set(0, 1.72, 0.719); dummyMirror.rotation.y = Math.PI; root.add(dummyMirror);

  const dyn = new Set<THREE.Object3D>([wheelGroup, ...wheels, dummyMirror]);
  root.traverse((o) => { if (o.name === 'mirror_L' || o.name === 'mirror_R') dyn.add(o); });
  const tris = batchStatic(root, dyn);

  return {
    root,
    eyeLocal: new THREE.Vector3(0.46, 1.63, 0.24),
    wheelGroup,
    wheels,
    mirrorCenter: dummyMirror,
    triangleCount: tris,
    setTelemetry(mph, rpm, steer, highBeam, brake, milepost, l = false, r = false) {
      cluster.update(mph, rpm, highBeam, l, r, milepost);
      wheelGroup.rotation.z = wheelTurn(steer);
      uTailCol.value.setRGB(brake ? 46 : showroom ? 2.4 : 26, brake ? 0.5 : 0.35, brake ? 0.25 : 0.20);
    },
    updateMirrors: attachMirrorUpdater(root, mirrors.mCam, mirrors.targets),
    dispose() {
      cluster.texture.dispose(); infoTex.dispose(); stitchTex.dispose(); flakeTex.dispose(); grainTex.dispose();
      mirrors.rtLeft?.dispose(); mirrors.rtRight?.dispose();
    },
  };
}

/** 2. Unbadged Class 8 Sleeper Tractor + 53-ft Dry-Van Trailer (`buildSemiBody` + Class 8 cab + West-Coast mirrors). */
export function createHeroSemi(opts?: { phone?: boolean; showroom?: boolean }): HeroSedan {
  const phone = opts?.phone ?? false;
  const showroom = opts?.showroom ?? false;
  const root = new THREE.Group();
  root.name = 'hero-semi';

  const cluster = makeClusterDrawer();
  const infoTex = makeInfotainmentTexture();
  const flakeTex = makeFlakeNormalTexture();
  const grainTex = makeGrainBumpTexture();
  const { mats, uTailCol } = makeMaterialSet(showroom, 0x6b1a1d, flakeTex, grainTex);

  const body = buildSemiBody(undefined, { detail: phone ? 2 : 3 });
  const mirrors = makeMirrorRig(phone, showroom, body);
  const wheels = mountBody(root, body, mats, mirrors.leftMirrorMat, mirrors.rightMirrorMat);

  // Class 8 high-roof sleeper cab interior!
  const dashMat = showroom ? mats.trim : makeCabinMaterial('sm-dash', [0.10, 0.11, 0.14], 0.20, 22);
  const woodMat = showroom
    ? new THREE.MeshStandardNodeMaterial({ color: 0x5c3a22, roughness: 0.34, metalness: 0.08 })
    : makeCabinMaterial('sm-wood', [0.34, 0.21, 0.12], 0.45, 36);
  const leatherMat = showroom ? mats.leather : makeCabinMaterial('sm-leather', [0.15, 0.14, 0.13], 0.35, 24);
  const alumMat = showroom ? mats.satin : makeCabinMaterial('sm-alum', [0.48, 0.50, 0.54], 0.80, 48);
  const pillarMat = showroom ? mats.trim : makeCabinMaterial('sm-pillar', [0.05, 0.055, 0.065], 0.05, 10);
  const skinMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0xc99679, roughness: 0.62 }) : makeCabinMaterial('sm-skin', [0.44, 0.31, 0.24], 0.18, 16);
  const cuffMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0xc8cfd8, roughness: 0.78 }) : makeCabinMaterial('sm-cuff', [0.46, 0.48, 0.52], 0.15, 12);
  const sleeveMat = showroom ? new THREE.MeshStandardNodeMaterial({ color: 0x202736, roughness: 0.86 }) : makeCabinMaterial('sm-sleeve', [0.10, 0.13, 0.18], 0.10, 10);

  const dash = new THREE.Mesh(new RoundedBoxGeometry(2.24, 0.40, 0.52, 4, 0.06), dashMat);
  dash.position.set(0, 2.02, 1.88); root.add(dash);
  const dashWood = new THREE.Mesh(new RoundedBoxGeometry(2.14, 0.16, 0.04, 3, 0.012), woodMat);
  dashWood.position.set(0, 2.06, 1.63); root.add(dashWood);
  // Classic yellow & red rounded air-brake valves mounted cleanly on wood dash face!
  const vYellow = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.04, 8), new THREE.MeshStandardNodeMaterial({ color: 0xe6c119, roughness: 0.35 }));
  vYellow.rotation.x = Math.PI / 2; vYellow.position.set(-0.09, 2.08, 1.595); root.add(vYellow);
  const vRed = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.04, 8), new THREE.MeshStandardNodeMaterial({ color: 0xc8221d, roughness: 0.35 }));
  vRed.rotation.x = Math.PI / 2; vRed.position.set(0.00, 2.08, 1.595); root.add(vRed);

  for (const sx of [-1, 1]) {
    root.add(new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.85, 0.09, 2, 0.02), pillarMat).translateX(sx * 1.06).translateY(2.42).translateZ(1.94));
  }
  const clBack = new THREE.Mesh(new RoundedBoxGeometry(0.49, 0.175, 0.022, 3, 0.008), mats.black);
  clBack.position.set(0.58, 2.15, 1.606); root.add(clBack);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.16), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0.58, 2.15, 1.592); clPlane.rotation.y = Math.PI; root.add(clPlane);
  const eldBack = new THREE.Mesh(new RoundedBoxGeometry(0.35, 0.20, 0.022, 3, 0.010), alumMat);
  eldBack.position.set(0.06, 2.26, 1.606); root.add(eldBack);
  const eldPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.18), new THREE.MeshBasicNodeMaterial({ map: infoTex }));
  eldPlane.position.set(0.06, 2.26, 1.592); eldPlane.rotation.y = Math.PI; root.add(eldPlane);

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.58, 2.00, 1.38); wheelGroup.rotation.x = -0.68;
  wheelGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.023, 14, 36), leatherMat));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.078, 0.045, 20), leatherMat);
  hub.rotation.x = Math.PI / 2; hub.position.z = -0.015; wheelGroup.add(hub);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const sp = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.032, 0.022, 2, 0.008), alumMat);
    sp.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, -0.012); sp.rotation.z = a; wheelGroup.add(sp);
  }
  const hL = makeHands(1, skinMat, cuffMat, sleeveMat); hL.position.set(0.236, 0, -0.012); wheelGroup.add(hL);
  const hR = makeHands(-1, skinMat, cuffMat, sleeveMat); hR.position.set(-0.236, 0, -0.012); wheelGroup.add(hR);
  root.add(wheelGroup);
  if (!showroom) {
    const gl = new THREE.PointLight(0xffdfb0, 0.85, 2.4, 1.4); gl.position.set(0.58, 2.34, 1.48); root.add(gl);
  }

  const dummyMirror = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), mats.dark);
  dummyMirror.visible = false; root.add(dummyMirror);

  const dyn = new Set<THREE.Object3D>([wheelGroup, ...wheels, dummyMirror]);
  root.traverse((o) => { if (o.name === 'mirror_L' || o.name === 'mirror_R') dyn.add(o); });
  const tris = batchStatic(root, dyn);

  return {
    root,
    eyeLocal: new THREE.Vector3(0.58, 2.44, 0.96),
    wheelGroup,
    wheels,
    mirrorCenter: dummyMirror,
    triangleCount: tris,
    setTelemetry(mph, rpm, steer, highBeam, brake, milepost, l = false, r = false) {
      cluster.update(mph, rpm, highBeam, l, r, milepost);
      wheelGroup.rotation.z = wheelTurn(steer);
      uTailCol.value.setRGB(brake ? 46 : showroom ? 2.4 : 26, brake ? 0.5 : 0.35, brake ? 0.25 : 0.20);
    },
    updateMirrors: attachMirrorUpdater(root, mirrors.mCam, mirrors.targets),
    dispose() {
      cluster.texture.dispose(); infoTex.dispose(); flakeTex.dispose(); grainTex.dispose();
      mirrors.rtLeft?.dispose(); mirrors.rtRight?.dispose();
    },
  };
}

/** 3. Unbadged Sport-Touring Motorcycle + Proportional Rider (`buildMotorcycleBody` + TFT dash + live mirrors). */
export function createHeroMotorcycle(opts?: { phone?: boolean; showroom?: boolean }): HeroSedan {
  const phone = opts?.phone ?? false;
  const showroom = opts?.showroom ?? false;
  const root = new THREE.Group();
  root.name = 'hero-motorcycle';

  const cluster = makeClusterDrawer();
  const flakeTex = makeFlakeNormalTexture();
  const grainTex = makeGrainBumpTexture();
  const { mats, uTailCol } = makeMaterialSet(showroom, 0x26486e, flakeTex, grainTex);

  const body = buildMotorcycleBody(undefined, { detail: phone ? 2 : 3 });
  const mirrors = makeMirrorRig(phone, showroom, body);
  const wheels = mountBody(root, body, mats, mirrors.leftMirrorMat, mirrors.rightMirrorMat);

  // Sculpted handlebar TFT color display seated cleanly above top triple clamp!
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 1.11, 0.56);
  const tftTilt = new THREE.Group();
  tftTilt.rotation.x = 0.58;
  const tftBack = new THREE.Mesh(new RoundedBoxGeometry(0.188, 0.098, 0.016, 3, 0.008), mats.black);
  tftTilt.add(tftBack);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.172, 0.082), new THREE.MeshBasicNodeMaterial({ map: cluster.texture }));
  clPlane.position.set(0, 0, -0.010); clPlane.rotation.y = Math.PI;
  tftTilt.add(clPlane);
  wheelGroup.add(tftTilt);
  root.add(wheelGroup);
  if (!showroom) {
    const gl = new THREE.PointLight(0xaad2ff, 0.65, 1.2, 1.5); gl.position.set(0, 1.15, 0.45); root.add(gl);
  }

  const dummyMirror = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.05), mats.dark);
  dummyMirror.visible = false; root.add(dummyMirror);

  const dyn = new Set<THREE.Object3D>([wheelGroup, ...wheels, dummyMirror]);
  root.traverse((o) => { if (o.name === 'mirror_L' || o.name === 'mirror_R') dyn.add(o); });
  const tris = batchStatic(root, dyn);

  return {
    root,
    eyeLocal: new THREE.Vector3(0, 1.44, 0.28),
    wheelGroup,
    wheels,
    mirrorCenter: dummyMirror,
    triangleCount: tris,
    setTelemetry(mph, rpm, steer, highBeam, brake, milepost, l = false, r = false) {
      cluster.update(mph, rpm, highBeam, l, r, milepost);
      wheelGroup.rotation.y = -steer * 0.14;
      uTailCol.value.setRGB(brake ? 46 : showroom ? 2.4 : 26, brake ? 0.5 : 0.35, brake ? 0.25 : 0.20);
    },
    updateMirrors: attachMirrorUpdater(root, mirrors.mCam, mirrors.targets),
    dispose() {
      cluster.texture.dispose(); flakeTex.dispose(); grainTex.dispose();
      mirrors.rtLeft?.dispose(); mirrors.rtRight?.dispose();
    },
  };
}
