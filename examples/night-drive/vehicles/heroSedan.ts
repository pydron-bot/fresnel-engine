/**
 * Job 128b — Sculpted 2020s unbadged midsize fastback sedan (`HeroSedan`), built directly from
 * the pure-TS port of `headstart/vehicles/{geo,body,details}.py`:
 *   - Exact bicubic B-spline trimmed sheet-metal panels with rolled bevelled shut lines, dark gap floors,
 *     recessed headlamps (bucket + lens + DRL + chrome brow + amber + 3 projectors), recessed taillamps
 *     (red lens + dual light guides + reflectors), grille & intake blades + satin surround, side vents,
 *     plates, diffuser, dual exhaust tips, treaded tires + 72×2 shoulder blocks, split 5-spoke alloys +
 *     lug nuts + valve stem + vented discs & calipers, wing mirrors with amber strips, pulled door
 *     handles + fuel door, satin DLO trim, wipers, undertray & recessed wheel-well liners.
 *   - Clearcoat metallic paint (`midnight`, `silver`, `pearl`) over micro-flake normal map reflecting
 *     a `PMREMGenerator` environment map (soft gray studio or night highway).
 *   - Rounded 2020s interior (no red wheel stripe, hairline dim ambient strip, sculpted airbag hub &
 *     spokes with thumb buttons & scroll wheels, paddle shifters, stalks, stitched boot & shifter,
 *     diamond-stitched seats, door cards, frameless center mirror, articulated 5-finger hands + cuffs!).
 *   - Live rear-facing mirror `RenderTarget`s updated ~5×/sec on High (cheap stand-in on Phone).
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lights, uniform } from 'three/tsl';
import { uExposure } from '../light/units';
import { makeCabinMaterial } from '../light/cabinLighting';
import { wheelTurn } from './wheelTurn';
import { makeClusterDrawer, makeInfotainmentTexture, makeStitchedLeatherTexture } from './heroTextures';
import type { RawMeshBucket, V3 } from './headstart/geo';
import type { PartialVehicleBodySpec } from './headstart/sedanBody';
import { buildSedanBody } from './headstart/sedanDetails';
import { makeFlakeNormalTexture, makeGrainBumpTexture } from './headstart/envAndTex';

function rawBucketToBufferGeometry(b: RawMeshBucket): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(b.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(b.normals, 3));
  geo.setIndex(new THREE.BufferAttribute(b.indices, 1));
  return geo;
}

export type SedanPaintId = 'midnight' | 'silver' | 'pearl';

export const SEDAN_PAINTS: Record<SedanPaintId, { hex: number; metal: number; rough: number; label: string }> = {
  midnight: { hex: 0x3b4f69, metal: 0.72, rough: 0.24, label: 'Midnight Blue' },
  silver: { hex: 0xbac2cc, metal: 0.86, rough: 0.20, label: 'Metallic Silver' },
  pearl: { hex: 0xe6e8ec, metal: 0.35, rough: 0.18, label: 'Pearl White' },
};

export interface HeroSedan {
  readonly root: THREE.Group;
  readonly eyeLocal: THREE.Vector3;
  readonly wheelGroup: THREE.Group;
  readonly wheels: readonly THREE.Group[];
  readonly mirrorCenter: THREE.Mesh;
  readonly triangleCount: number;
  setTelemetry(
    mph: number,
    rpm: number,
    steer: number,
    highBeam: boolean,
    brake: boolean,
    milepost: string,
    leftTurn?: boolean,
    rightTurn?: boolean,
  ): void;
  setWiperAngle?(rad: number): void;
  updateMirrors?(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    carQuat: THREE.Quaternion,
    carPos: THREE.Vector3,
    vFwd: THREE.Vector3,
    vUp: THREE.Vector3,
    vRight: THREE.Vector3,
    nowMs: number,
  ): void;
  dispose(): void;
}

/** Generate planar UVs for a mirror glass geometry (so a live rear-facing RenderTarget maps cleanly). */
function assignMirrorUVs(geo: THREE.BufferGeometry, flipX = true): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  const dx = Math.max(1e-4, bb.max.x - bb.min.x);
  const dy = Math.max(1e-4, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / dx;
    const v = (pos.getY(i) - bb.min.y) / dy;
    uvs[i * 2] = flipX ? 1 - u : u;
    uvs[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Sculpted 5-finger articulated hand + wrist + cuff gripping steering wheel rim naturally at 9 or 3! */
function makeSculptedHand(side: -1 | 1, skinMat: THREE.Material, cuffMat: THREE.Material, sleeveMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Palm / metacarpal mass hugging outer edge of rim
  const palm = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.088, 0.068, 3, 0.014), skinMat);
  palm.position.set(side * 0.012, -0.012, -0.022);
  palm.rotation.z = side * 0.14;
  g.add(palm);
  // Subtle knuckle ridge along front edge
  const knuckles = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.082, 0.022, 3, 0.009), skinMat);
  knuckles.position.set(side * 0.018, -0.010, 0.014);
  g.add(knuckles);
  // Four individual curled fingers (index, middle, ring, pinky) wrapping cleanly around rim front
  const fingerYs = [0.026, 0.006, -0.014, -0.034];
  const fingerLens = [0.044, 0.048, 0.045, 0.036];
  const fingerRads = [0.0092, 0.0096, 0.0090, 0.0076];
  for (let i = 0; i < 4; i++) {
    const r = fingerRads[i];
    // Proximal phalanx extending forward over wheel
    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(r, fingerLens[i] * 0.52, 5, 10), skinMat);
    prox.position.set(side * 0.002, fingerYs[i], 0.022);
    prox.rotation.z = Math.PI / 2;
    prox.rotation.y = -side * 0.35;
    g.add(prox);
    // Distal phalanx curling inward back toward driver
    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(r * 0.90, fingerLens[i] * 0.45, 5, 10), skinMat);
    dist.position.set(-side * 0.018, fingerYs[i] - 0.002, 0.014);
    dist.rotation.x = 0.25;
    dist.rotation.z = side * 0.22;
    g.add(dist);
  }
  // Opposable thumb resting naturally along inner spoke ledge
  const thumbBase = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.032, 5, 10), skinMat);
  thumbBase.position.set(-side * 0.012, 0.032, -0.018);
  thumbBase.rotation.z = side * 0.72;
  thumbBase.rotation.x = 0.28;
  g.add(thumbBase);
  const thumbTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0092, 0.022, 5, 10), skinMat);
  thumbTip.position.set(-side * 0.032, 0.044, -0.002);
  thumbTip.rotation.z = side * 1.15;
  g.add(thumbTip);

  // Seamless forearm chain: palm -> wrist -> white cuff -> dark sleeve along one shared axis!
  const armGroup = new THREE.Group();
  armGroup.position.set(side * 0.018, -0.042, -0.038);
  armGroup.rotation.set(1.02, 0, -side * 0.24);
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.029, 0.082, 16), skinMat);
  wrist.position.set(0, -0.028, 0);
  armGroup.add(wrist);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.037, 0.032, 16), cuffMat);
  cuff.position.set(0, -0.072, 0);
  armGroup.add(cuff);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.056, 0.30, 16), sleeveMat);
  sleeve.position.set(0, -0.228, 0);
  armGroup.add(sleeve);
  g.add(armGroup);
  return g;
}

function makeSeat(stitchMat: THREE.Material, leatherMat: THREE.Material, alumMat: THREE.Material, rear: boolean, detailed: boolean): THREE.Group {
  const g = new THREE.Group();
  const s = detailed ? 4 : 2;
  const w = rear ? 1.24 : 0.48;
  const cush = new THREE.Mesh(new RoundedBoxGeometry(w, 0.115, 0.48, s, 0.036), stitchMat);
  cush.position.set(0, 0.06, 0.04);
  g.add(cush);
  if (!rear) {
    for (const sx of [-0.23, 0.23]) {
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.34, detailed ? 8 : 4, detailed ? 14 : 8), leatherMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(sx, 0.105, 0.05);
      g.add(b);
    }
  }
  const back = new THREE.Mesh(new RoundedBoxGeometry(w, rear ? 0.56 : 0.60, 0.115, s, 0.038), stitchMat);
  back.position.set(0, 0.37, -0.19);
  back.rotation.x = -0.22;
  g.add(back);
  if (!rear) {
    for (const sx of [-0.23, 0.23]) {
      const sb = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.48, detailed ? 8 : 4, detailed ? 14 : 8), leatherMat);
      sb.position.set(sx, 0.37, -0.16);
      sb.rotation.x = -0.22;
      g.add(sb);
    }
  }
  for (const hx of rear ? [-0.42, 0.42] : [0]) {
    const hr = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.175, 0.10, s, 0.038), leatherMat);
    hr.position.set(hx, 0.74, -0.29);
    hr.rotation.x = -0.14;
    g.add(hr);
    for (const px of [-0.05, 0.05]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 10), alumMat);
      post.position.set(hx + px, 0.65, -0.26);
      g.add(post);
    }
  }
  return g;
}

function batchStaticGroup(root: THREE.Group, dynamicRoots: Set<THREE.Object3D>): number {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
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
    relMat.multiplyMatrices(invRoot, m.matrixWorld);
    g.applyMatrix4(relMat);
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
    if (merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.frustumCulled = false;
      root.add(mesh);
    }
    for (const g of geos) g.dispose();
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

export function createHeroSedan(opts?: {
  phone?: boolean;
  showroom?: boolean;
  paint?: SedanPaintId;
  paintLights?: THREE.Light[];
  envMap?: THREE.Texture | null;
  spec?: PartialVehicleBodySpec;
}): HeroSedan {
  const phone = opts?.phone ?? false;
  const showroom = opts?.showroom ?? false;
  const paintId: SedanPaintId = opts?.paint ?? 'midnight';
  const paintCfg = SEDAN_PAINTS[paintId];
  const detailed = !phone;

  const root = new THREE.Group();
  root.name = 'hero-sedan';

  const stitchTex = makeStitchedLeatherTexture();
  const infoTex = makeInfotainmentTexture();
  const cluster = makeClusterDrawer();
  const flakeTex = makeFlakeNormalTexture();
  const grainTex = makeGrainBumpTexture();

  // Clearcoat metallic paint reflecting real PMREM environment map!
  const paintMat = new THREE.MeshPhysicalNodeMaterial({
    color: paintCfg.hex,
    roughness: paintCfg.rough,
    metalness: paintCfg.metal,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    normalMap: flakeTex,
    normalScale: new THREE.Vector2(0.06, 0.06),
    envMapIntensity: showroom ? 1.35 : 0.24,
    side: showroom ? THREE.DoubleSide : THREE.FrontSide,
  });

  const std = (hex: number, rough: number, metal = 0.06, bump = false, envI = 1.0) =>
    new THREE.MeshStandardNodeMaterial({
      color: hex, roughness: rough, metalness: metal,
      bumpMap: bump ? grainTex : null, bumpScale: bump ? 0.0025 : 0,
      envMapIntensity: envI, side: THREE.DoubleSide,
    });

  // Exterior & interior material library matching headstart `MATS`!
  const mats: Record<string, THREE.Material> = {
    paint: paintMat,
    dark: std(0x030304, 0.96, 0.0, false, 0.06),
    black: new THREE.MeshPhysicalNodeMaterial({ color: 0x0b0d10, roughness: 0.14, metalness: 0.15, clearcoat: 0.7, clearcoatRoughness: 0.05, side: THREE.DoubleSide }),
    trim: std(0x1b1e23, 0.64, 0.06, true),
    satin: std(0xa5acb6, 0.28, 0.92, false, showroom ? 1.2 : 0.28),
    chrome: std(0xd8dde4, 0.10, 0.98, false, showroom ? 1.4 : 0.35),
    alloy: std(0xb4bbc4, 0.24, 0.94, false, 1.3),
    alloydark: std(0x282c32, 0.36, 0.82),
    rubber: std(0x121316, 0.82, 0.0),
    tire: std(0x16181c, 0.86, 0.02, true),
    disc: std(0x8e939a, 0.30, 0.92),
    caliper: std(0x464a50, 0.42, 0.65),
    plate: std(0xe8eaec, 0.40, 0.04),
    under: std(0x0e1013, 0.86, 0.08),
    reflector: std(0xdadce0, 0.14, 0.96),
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
  };

  const drlMat = new THREE.MeshBasicNodeMaterial();
  drlMat.colorNode = (showroom ? uniform(new THREE.Color(2.6, 2.7, 2.9)) : uniform(new THREE.Color(42, 41, 38)).mul(uExposure)) as never;
  const lowbeamMat = new THREE.MeshBasicNodeMaterial();
  lowbeamMat.colorNode = (showroom ? uniform(new THREE.Color(3.6, 3.7, 4.0)) : uniform(new THREE.Color(68, 66, 60)).mul(uExposure)) as never;
  const uTailCol = uniform(new THREE.Color(showroom ? 2.4 : 26, showroom ? 0.08 : 0.35, showroom ? 0.05 : 0.20));
  const tailMat = new THREE.MeshBasicNodeMaterial();
  tailMat.colorNode = (showroom ? uTailCol : uTailCol.mul(uExposure)) as never;
  mats.led = drlMat;
  mats.lowbeam = lowbeamMat;
  mats.tail = tailMat;

  // Live mirrors on High (3 RenderTargets), sleek tinted stand-in on Phone!
  const rtCenter = !phone && !showroom ? new THREE.RenderTarget(256, 128, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  const rtLeft = !phone && !showroom ? new THREE.RenderTarget(192, 128, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  const rtRight = !phone && !showroom ? new THREE.RenderTarget(192, 128, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  const mCam = rtCenter ? new THREE.PerspectiveCamera(42, 2.0, 0.4, 900) : null;
  const makeMirrorMat = (rt: THREE.RenderTarget | null) =>
    rt
      ? new THREE.MeshBasicNodeMaterial({ map: rt.texture })
      : new THREE.MeshStandardNodeMaterial({ color: showroom ? 0x6b7c92 : 0x162234, roughness: 0.04, metalness: 0.96, envMapIntensity: 1.5 });
  const centerMirrorMat = makeMirrorMat(rtCenter);
  const leftMirrorMat = makeMirrorMat(rtLeft);
  const rightMirrorMat = makeMirrorMat(rtRight);

  // ----- 1. PARAMETRIC SCULPTED EXTERIOR (plain typed arrays -> Three.js BufferGeometry!) -----
  // Showroom keeps full 193k showcase detail; live road driving uses ~105k (High) / ~75k (Phone) for steady 60 fps!
  const body = buildSedanBody(opts?.spec, {
    D: showroom ? 1.48 : phone ? 2.85 : 2.38,
    gaps: !phone,
    darkEdges: !!opts?.paintLights,
    detail: showroom ? 3 : 2,
  });

  const byPart = new Map<string, { mat: string; geo: THREE.BufferGeometry }[]>();
  for (const b of body.buckets) {
    const geo = rawBucketToBufferGeometry(b);
    const list = byPart.get(b.part);
    if (list) list.push({ mat: b.mat, geo }); else byPart.set(b.part, [{ mat: b.mat, geo }]);
  }

  // Mirror static body & glass meshes cleanly onto root
  for (const [part, list] of byPart.entries()) {
    if (part.startsWith('wheel_') || part.startsWith('brake_')) continue;
    for (const { mat, geo } of list) {
      if (part === 'mirror_L' || part === 'mirror_R') {
        assignMirrorUVs(geo, true);
        const mm = new THREE.Mesh(geo, part === 'mirror_L' ? leftMirrorMat : rightMirrorMat);
        mm.name = part;
        root.add(mm);
      } else {
        const mesh = new THREE.Mesh(geo, mats[mat] ?? mats.trim);
        root.add(mesh);
      }
    }
  }

  // Instantiate spinning wheels + stationary brakes at exact parametric wheel anchors from `body.wheels`.
  const wheels: THREE.Group[] = [];
  for (const wd of body.wheels) {
    const wg = new THREE.Group();
    wg.position.set(wd.position[0], wd.position[1], wd.position[2]);
    for (const { mat, geo } of byPart.get(wd.partKey) ?? []) {
      wg.add(new THREE.Mesh(geo, mats[mat] ?? mats.tire));
    }
    root.add(wg);
    wheels.push(wg);

    const bg = new THREE.Group();
    bg.position.set(wd.position[0], wd.position[1], wd.position[2]);
    for (const { mat, geo } of byPart.get(wd.brakeKey) ?? []) {
      bg.add(new THREE.Mesh(geo, mats[mat] ?? mats.disc));
    }
    root.add(bg);
  }

  // ----- 2. REFINED ROUNDED 2020s INTERIOR (soft plastic, satin leather, hairline ambient, 5-finger hands!) -----
  const dashMat = showroom ? std(0x1f242e, 0.72, 0.04, true) : makeCabinMaterial('sedan-dash', [0.12, 0.14, 0.17], 0.25, 24);
  const leatherMat = showroom ? std(0x282d36, 0.48, 0.05, true) : makeCabinMaterial('sedan-leather', [0.15, 0.17, 0.20], 0.38, 28);
  const stitchMat = showroom
    ? new THREE.MeshStandardNodeMaterial({ map: stitchTex, roughness: 0.56, metalness: 0.04, side: THREE.DoubleSide })
    : makeCabinMaterial('sedan-stitch', [0.11, 0.12, 0.15], 0.30, 22);
  const headlinerMat = showroom ? std(0x2d323b, 0.94, 0.0) : makeCabinMaterial('sedan-headliner', [0.06, 0.068, 0.082], 0.04, 8);
  const pillarMat = showroom ? std(0x252a33, 0.92, 0.0) : makeCabinMaterial('sedan-apillar', [0.045, 0.050, 0.062], 0.05, 10);
  const alumMat = showroom ? mats.satin : makeCabinMaterial('sedan-alum', [0.46, 0.50, 0.56], 0.85, 52);
  const pianoMat = showroom ? std(0x0b0e14, 0.08, 0.20) : makeCabinMaterial('sedan-piano', [0.05, 0.06, 0.08], 0.95, 72);
  const skinMat = showroom ? std(0xc99679, 0.62, 0.0) : makeCabinMaterial('sedan-skin', [0.44, 0.31, 0.24], 0.18, 16);
  const cuffMat = showroom ? std(0xc8cfd8, 0.78, 0.0) : makeCabinMaterial('sedan-cuff', [0.46, 0.48, 0.52], 0.15, 12);
  const sleeveMat = showroom ? std(0x1f2735, 0.86, 0.0) : makeCabinMaterial('sedan-sleeve', [0.10, 0.13, 0.18], 0.10, 10);

  // Subtle hairline 2.5 mm ambient light strip (soft warm-ice tint, NOT bright neon cyan!)
  const ambientLineMat = new THREE.MeshBasicNodeMaterial();
  ambientLineMat.colorNode = (showroom
    ? uniform(new THREE.Color(0.55, 0.72, 0.90))
    : uniform(new THREE.Color(0.32, 0.46, 0.65)).mul(uExposure)) as never;
  const clusterMat = new THREE.MeshBasicNodeMaterial({ map: cluster.texture });
  const infoMat = new THREE.MeshBasicNodeMaterial({ map: infoTex });

  // Cabin dimensions derived from parametric `body.spec` so shorter/taller/narrower/wider bodies never clip.
  const bSpec = body.spec;
  const wScale = bSpec.width / 1.830;
  const hDelta = bSpec.height - 1.440;
  const beltDelta = bSpec.roofLine.beltHeight - 0.903;
  const wsZShift = (body.eyeLocal[2] - (-0.30));

  // Cabin tub floor, carpet, bulkhead, rear shelf, inner roof headliner
  const floor = new THREE.Mesh(new RoundedBoxGeometry(1.48 * wScale, 0.06, 2.35, 2, 0.02), headlinerMat);
  floor.position.set(0, 0.28 + Math.max(-0.04, beltDelta * 0.3), -0.18 + wsZShift * 0.5); root.add(floor);
  const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.48 * wScale, 0.66, 0.08), dashMat);
  bulkhead.position.set(0, 0.62 + beltDelta * 0.5, 0.90 + wsZShift * 0.5); root.add(bulkhead);
  const rearShelf = new THREE.Mesh(new THREE.BoxGeometry(1.32 * wScale, 0.06, 0.55), headlinerMat);
  rearShelf.position.set(0, 0.92 + beltDelta, -1.25 + wsZShift * 0.5); root.add(rearShelf);
  const headliner = new THREE.Mesh(new RoundedBoxGeometry(0.84 * wScale, 0.025, 0.62, 2, 0.012), headlinerMat);
  headliner.position.set(0, 1.345 + hDelta, -0.44 + wsZShift); root.add(headliner);
  // Dark interior A-pillar trim linings (paired with `FrontSide` exterior paint at night so inside
  // A-pillars stay matte dark and only catch subtle passing-lamp sweeps!).
  for (const sx of [-1, 1]) {
    const aPillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.72 * wScale, 0.92 + beltDelta, 0.94 + wsZShift * 0.65),
      new THREE.Vector3(sx * 0.655 * wScale, 1.12 + (beltDelta + hDelta) * 0.5, 0.66 + wsZShift * 0.82),
      new THREE.Vector3(sx * 0.58 * wScale, 1.31 + hDelta, 0.38 + wsZShift),
    ]);
    const aPillarTrim = new THREE.Mesh(new THREE.TubeGeometry(aPillarCurve, 10, 0.044, 8, false), pillarMat);
    root.add(aPillarTrim);
  }

  // Rounded multi-tiered dash pad + recessed deep curved gauge cowl + satin inlay + hairline strip
  const dashBody = new THREE.Mesh(new RoundedBoxGeometry(1.48 * wScale, 0.26, 0.42, 5, 0.065), dashMat);
  dashBody.position.set(0, 0.78 + beltDelta, 0.74 + wsZShift * 0.5); root.add(dashBody);
  const dashTopPad = new THREE.Mesh(new RoundedBoxGeometry(1.44 * wScale, 0.085, 0.36, 5, 0.036), leatherMat);
  dashTopPad.position.set(0, 0.905 + beltDelta, 0.76 + wsZShift * 0.5); root.add(dashTopPad);
  const dashInlay = new THREE.Mesh(new RoundedBoxGeometry(1.42 * wScale, 0.026, 0.032, 3, 0.008), alumMat);
  dashInlay.position.set(0, 0.805 + beltDelta, 0.535 + wsZShift * 0.5); root.add(dashInlay);
  // Subtle 2.5 mm hairline ambient light tucked right underneath brushed metal inlay
  const ambDash = new THREE.Mesh(new THREE.BoxGeometry(1.38 * wScale, 0.0028, 0.008), ambientLineMat);
  ambDash.position.set(0, 0.790 + beltDelta, 0.525 + wsZShift * 0.5); root.add(ambDash);

  // Sculpted rounded cluster hood + working unobstructed high-res digital gauge cluster (`1024×360`)
  const clHood = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.06, 0.18, 4, 0.026), leatherMat);
  clHood.position.set(0.36, 1.005, 0.62); root.add(clHood);
  const clBack = new THREE.Mesh(new RoundedBoxGeometry(0.39, 0.145, 0.024, 3, 0.010), pianoMat);
  clBack.position.set(0.36, 0.930, 0.558); root.add(clBack);
  const clPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.365, 0.128), clusterMat);
  clPlane.position.set(0.36, 0.930, 0.544); clPlane.rotation.y = Math.PI; root.add(clPlane);

  // Floating 12.3" rounded infotainment display (`Glimmerjack's Travel Ctr` nav!)
  const navBezel = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.185, 0.018, 4, 0.010), alumMat);
  navBezel.position.set(0.0, 0.955, 0.568); root.add(navBezel);
  const navPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.165), infoMat);
  navPlane.position.set(0.0, 0.955, 0.556); navPlane.rotation.y = Math.PI; root.add(navPlane);

  // Slim rounded satin HVAC vents + physical rotary toggles
  for (const vx of [-0.52, -0.22, 0.14, 0.58]) {
    const vent = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.028, 0.026, 3, 0.008), pianoMat);
    vent.position.set(vx, 0.835, 0.534); root.add(vent);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.004, 0.010), alumMat);
    bar.position.set(vx, 0.835, 0.520); root.add(bar);
  }
  const hvacBar = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.036, 0.025, 3, 0.008), pianoMat);
  hvacBar.position.set(0.0, 0.77, 0.525); root.add(hvacBar);
  for (const kx of [-0.075, 0.0, 0.075]) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.010, 0.012, 16), alumMat);
    btn.rotation.x = Math.PI / 2; btn.position.set(kx, 0.77, 0.510); root.add(btn);
  }

  // Center console bridge + rounded leather armrest + stitched boot + sculpted rounded shifter + cupholders
  const consoleBase = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.30, 1.05, 4, 0.045), dashMat);
  consoleBase.position.set(0, 0.45, 0.04); root.add(consoleBase);
  const consoleDeck = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.02, 0.72, 3, 0.008), pianoMat);
  consoleDeck.position.set(0, 0.605, 0.16); root.add(consoleDeck);
  const armrest = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.085, 0.42, 4, 0.036), leatherMat);
  armrest.position.set(0, 0.655, -0.28); root.add(armrest);
  // Stitched boot + rounded leather/chrome shifter knob
  const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.046, 0.068, 16), stitchMat);
  boot.position.set(0, 0.64, 0.24); root.add(boot);
  const knob = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.056, 0.064, 4, 0.022), leatherMat);
  knob.position.set(0, 0.692, 0.245); knob.rotation.x = -0.15; root.add(knob);
  const knobCap = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.014, 0.046, 3, 0.006), alumMat);
  knobCap.position.set(0, 0.718, 0.245); knobCap.rotation.x = -0.15; root.add(knobCap);
  // Rotary drive dial + recessed chrome cupholders
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.022, 24), alumMat);
  dial.position.set(0, 0.625, 0.10); root.add(dial);
  for (const cz of [0.02, -0.07]) {
    const cup = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.004, 10, 24), alumMat);
    cup.rotation.x = Math.PI / 2; cup.position.set(0.0, 0.616, cz); root.add(cup);
  }

  // Sculpted door cards with rounded armrests, brushed speaker rings & hairline ambient piping
  for (const sx of [-1, 1]) {
    const card = new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.56, 1.48, 3, 0.026), dashMat);
    card.position.set(sx * 0.74 * wScale, 0.62 + beltDelta * 0.5, -0.10 + wsZShift * 0.5); root.add(card);
    const pull = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.045, 0.44, 3, 0.018), leatherMat);
    pull.position.set(sx * 0.68 * wScale, 0.68 + beltDelta * 0.5, 0.02 + wsZShift * 0.5); root.add(pull);
    const ambDoor = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.0028, 0.96), ambientLineMat);
    ambDoor.position.set(sx * 0.695 * wScale, 0.790 + beltDelta * 0.5, 0.06 + wsZShift * 0.5); root.add(ambDoor);
    const spk = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.005, 8, 22), alumMat);
    spk.rotation.y = Math.PI / 2; spk.position.set(sx * 0.692 * wScale, 0.48 + beltDelta * 0.5, 0.34 + wsZShift * 0.5); root.add(spk);
  }

  // Seats (2 diamond-stitched bolstered front seats + contoured rear bench!)
  const sL = makeSeat(stitchMat, leatherMat, alumMat, false, detailed); sL.position.set(0.36, 0.33, -0.14); root.add(sL);
  const sR = makeSeat(stitchMat, leatherMat, alumMat, false, detailed); sR.position.set(-0.36, 0.33, -0.14); root.add(sR);
  const sRear = makeSeat(stitchMat, leatherMat, alumMat, true, detailed); sRear.position.set(0, 0.34, -0.84); root.add(sRear);

  // Rounded frameless auto-dimming center rearview mirror on slim stalk anchored inside windshield header
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.085, 12), dashMat);
  stalk.position.set(0, 1.258 + hDelta, 0.305 + wsZShift); stalk.rotation.x = -0.22; root.add(stalk);
  const mFrame = new THREE.Mesh(new RoundedBoxGeometry(0.245, 0.068, 0.022, 4, 0.016), dashMat);
  mFrame.position.set(0, 1.21 + hDelta, 0.31 + wsZShift); root.add(mFrame);
  const mirrorCenter = new THREE.Mesh(new THREE.PlaneGeometry(0.228, 0.056), centerMirrorMat);
  mirrorCenter.position.set(0, 1.21 + hDelta, 0.296 + wsZShift); mirrorCenter.rotation.y = Math.PI;
  root.add(mirrorCenter);

  // Steering column + turn/wiper stalks + REFINED steering wheel (NO red 12-o'clock mark!) + 5-finger hands!
  const colShroud = new THREE.Mesh(new RoundedBoxGeometry(0.115, 0.095, 0.24, 4, 0.032), dashMat);
  colShroud.position.set(0.36, 0.855, 0.46); colShroud.rotation.x = -0.30; root.add(colShroud);
  for (const sx of [-1, 1]) {
    const colStalk = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.095, 4, 8), dashMat);
    colStalk.position.set(0.36 + sx * 0.10, 0.87, 0.41);
    colStalk.rotation.z = Math.PI / 2 - sx * 0.12;
    root.add(colStalk);
  }

  const wheelGroup = new THREE.Group();
  // Positioned cleanly BELOW eye-line to the gauge cluster so BOTH speed/tach digits AND 5-finger hands read cleanly!
  wheelGroup.position.set(0.36, 0.768, 0.32);
  wheelGroup.rotation.x = -0.36;
  // Sculpted thick leather rim (NO red mark!)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.0185, detailed ? 20 : 12, detailed ? 48 : 28), leatherMat);
  wheelGroup.add(rim);
  // Rounded circular/hexagonal airbag center pad + brushed ring seam
  const hubPad = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.036, 24), leatherMat);
  hubPad.rotation.x = Math.PI / 2; hubPad.position.z = -0.012;
  wheelGroup.add(hubPad);
  const hubSeam = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0025, 8, 24), alumMat);
  hubSeam.position.z = -0.030; wheelGroup.add(hubSeam);
  // Sculpted brushed-metal 3-spoke arms + matte-black thumb button clusters + knurled scroll wheels + paddles
  for (const sx of [-1, 1]) {
    const spoke = new THREE.Mesh(new RoundedBoxGeometry(0.115, 0.030, 0.024, 3, 0.008), alumMat);
    spoke.position.set(sx * 0.098, -0.010, -0.010);
    spoke.rotation.z = sx * 0.06;
    wheelGroup.add(spoke);
    const pod = new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.042, 0.016, 3, 0.006), pianoMat);
    pod.position.set(sx * 0.115, -0.006, -0.022);
    wheelGroup.add(pod);
    const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.018, 12), alumMat);
    scroll.position.set(sx * 0.118, -0.006, -0.032);
    wheelGroup.add(scroll);
    // Paddle shifter peeking behind rim
    const paddle = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.072, 0.006, 2, 0.002), alumMat);
    paddle.position.set(sx * 0.128, 0.038, 0.024);
    wheelGroup.add(paddle);
  }
  const lowSpoke = new THREE.Mesh(new RoundedBoxGeometry(0.038, 0.115, 0.022, 3, 0.008), alumMat);
  lowSpoke.position.set(0, -0.108, -0.010);
  wheelGroup.add(lowSpoke);

  // Articulated 5-finger hands gripping 9-and-3!
  const handL = makeSculptedHand(1, skinMat, cuffMat, sleeveMat);
  handL.position.set(0.168, 0.0, -0.010);
  wheelGroup.add(handL);
  const handR = makeSculptedHand(-1, skinMat, cuffMat, sleeveMat);
  handR.position.set(-0.168, 0.0, -0.010);
  wheelGroup.add(handR);
  root.add(wheelGroup);

  // Soft cool gauge-cluster glow illuminating wheel rim, airbag hub & BOTH 5-finger hands at night!
  if (!showroom) {
    const gaugeLight = new THREE.PointLight(0xaad2ff, 0.95, 1.85, 1.4);
    gaugeLight.position.set(0.36, 0.95, 0.44);
    root.add(gaugeLight);
    if (opts?.paintLights) paintMat.lightsNode = lights([...opts.paintLights, gaugeLight]);
  }

  // Animated windshield wipers synced with `sound/cabin.ts` rain strokes (visible from driver seat & chase!).
  const wiperMat = new THREE.MeshStandardNodeMaterial({ color: 0x0b0d10, roughness: 0.65, metalness: 0.35 });
  const wiperPivots: THREE.Group[] = [];
  for (const wx of [0.58, -0.10]) {
    const pv = new THREE.Group();
    pv.position.set(wx, 0.96, 0.95);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.014, 0.018), wiperMat);
    arm.position.set(-0.23, 0.01, 0);
    pv.add(arm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.018, 0.012), wiperMat);
    blade.position.set(-0.34, 0.016, 0.012);
    pv.add(blade);
    root.add(pv);
    wiperPivots.push(pv);
  }

  // Batch static body AND internal meshes inside each dynamic sub-group (steering wheel+hands, wheels, wipers)
  // in local space — cuts hero-sedan from ~91 draws to ~28 draws with zero visual or animation change!
  batchStaticGroup(wheelGroup, new Set());
  for (const wg of wheels) batchStaticGroup(wg, new Set());
  for (const pv of wiperPivots) batchStaticGroup(pv, new Set());
  const dyn = new Set<THREE.Object3D>([wheelGroup, ...wheels, mirrorCenter, ...wiperPivots]);
  root.traverse((o) => {
    if (o.name === 'mirror_L' || o.name === 'mirror_R') dyn.add(o);
  });
  const tris = batchStaticGroup(root, dyn);

  // Staggered live mirrors on High: 1 mirror RenderTarget per update (~80 ms round-robin, eliminates 3-RT frame spike!).
  let lastMirrorMs = -999;
  let mirrorIdx = 0;
  const mirrorTargets: { rt: THREE.RenderTarget; offset: V3; look: V3; fov: number }[] = [];
  if (rtCenter && rtLeft && rtRight) {
    const [lx, ly, lz] = body.mirrors.leftGlassCenter;
    const [rx, ry, rz] = body.mirrors.rightGlassCenter;
    mirrorTargets.push(
      { rt: rtCenter, offset: [0, 1.21, 0.25], look: [0, 1.05, -25], fov: 36 },
      { rt: rtLeft, offset: [lx + 0.03, ly, lz - 0.01], look: [lx + 2.2, ly - 0.13, -25], fov: 44 },
      { rt: rtRight, offset: [rx - 0.03, ry, rz - 0.01], look: [rx - 2.2, ry - 0.13, -25], fov: 44 },
    );
  }
  const tmpEye = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();

  return {
    root,
    // Tuned eye point so full gauge cluster sits cleanly ABOVE steering rim & 5-finger hands show clearly!
    eyeLocal: new THREE.Vector3(body.eyeLocal[0], body.eyeLocal[1], body.eyeLocal[2]),
    wheelGroup,
    wheels,
    mirrorCenter,
    triangleCount: tris,
    setTelemetry(mph, rpm, steer, highBeam, brake, milepost, leftTurn = false, rightTurn = false) {
      cluster.update(mph, rpm, highBeam, leftTurn, rightTurn, milepost);
      wheelGroup.rotation.z = wheelTurn(steer);
      uTailCol.value.setRGB(
        brake ? 46 : showroom ? 2.4 : 26,
        brake ? 0.5 : showroom ? 0.08 : 0.35,
        brake ? 0.25 : showroom ? 0.05 : 0.20,
      );
    },
    setWiperAngle(rad: number) {
      for (const pv of wiperPivots) pv.rotation.z = rad;
    },
    updateMirrors(renderer, scene, carQuat, carPos, _vFwd, vUp, _vRight, nowMs) {
      if (!mCam || !mirrorTargets.length) return;
      const forceAll = nowMs === 999; // Startup warm-up compiles all 3 RTs behind #loading.
      if (!forceAll && nowMs - lastMirrorMs < 75) return;
      lastMirrorMs = nowMs;
      const prevTarget = renderer.getRenderTarget();
      const prevVis = root.visible;
      root.visible = false; // Don't render own cabin bulkhead into rear-facing mirror!
      mCam.up.copy(vUp);
      const startI = forceAll ? 0 : mirrorIdx;
      const endI = forceAll ? mirrorTargets.length : startI + 1;
      for (let i = startI; i < endI; i++) {
        const mt = mirrorTargets[i];
        tmpEye.set(mt.offset[0], mt.offset[1], mt.offset[2]).applyQuaternion(carQuat).add(carPos);
        tmpLook.set(mt.look[0], mt.look[1], mt.look[2]).applyQuaternion(carQuat).add(carPos);
        mCam.fov = mt.fov;
        mCam.position.copy(tmpEye);
        mCam.lookAt(tmpLook);
        mCam.updateProjectionMatrix();
        renderer.setRenderTarget(mt.rt);
        renderer.render(scene, mCam);
      }
      mirrorIdx = (mirrorIdx + 1) % mirrorTargets.length;
      root.visible = prevVis;
      renderer.setRenderTarget(prevTarget);
    },
    dispose() {
      cluster.texture.dispose();
      stitchTex.dispose();
      infoTex.dispose();
      flakeTex.dispose();
      grainTex.dispose();
      rtCenter?.dispose();
      rtLeft?.dispose();
      rtRight?.dispose();
    },
  };
}
