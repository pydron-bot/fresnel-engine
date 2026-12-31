/**
 * Job 152 — Everything That Glows Lights the World (Step 2).
 *
 * True GPU-baked RGBA16F Radiance Cascades (`< 1 ms` on Quadro P1000 High, zero CPU loop!)
 * driving a rich rain-slicked night street built from REAL engine assets:
 *   - Walk-up brick apartments & striped-awning shops (`src/experimental/buildings` from `feat/buildings-3`)
 *   - Curved parametric vehicles (`src/experimental/vehicles` from `feat/vehicle-rules` Job 151)
 *   - Stylized pedestrians (`src/assets/humanoid`)
 *   - Wet rain-slicked asphalt puddles catching neon, fire & headlight reflections
 *   - Real glowing neon tube signage with letters (`DINER`, `STARLIGHT HOTEL`, `ARCADE`, `COFFEE 24H`)
 *   - Animated burning fire barrel (flickering flames, embers, smoke) feeding live cascades
 *   - Night Drive Rest Stop trial (`?scene=reststop`) with fuel canopy, pumps, store, sedan & semi
 *   - Shootable lamp proving 1-frame live darkness drop (`~0.016 s << 0.3 s`)
 */
import { measuring, meter } from '../compare/measure';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createGpuRadianceCascades, createLiveLightUniforms, makeLiveLitMaterial,
  type EmissiveSurface, type LiveLightBounds, type LiveLightMode,
  type LiveLightSceneKind, type LiveLightTier, type OccluderBox,
} from '../../../src/experimental/liveLight';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { cityFront } from '../../../src/experimental/buildings/city';
import { streetFront } from '../../../src/experimental/buildings/fronts';
import type { Parcel } from '../../../src/experimental/buildings/parcel';
import { buildVehicle, type VehicleKind } from '../../../src/experimental/vehicles';
import { buildHumanoidBody } from '../../../src/assets/humanoid/body';
import { humanoidDims } from '../../../src/assets/humanoid/rig';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry } from '../../../src/webgpu/foliage/hyperTrees';

const params = new URLSearchParams(location.search);
let currentScene: LiveLightSceneKind =
  params.get('scene') === 'room' ? 'room' : params.get('scene') === 'reststop' ? 'reststop' : 'street';
let currentMode: LiveLightMode =
  params.get('mode') === 'off' ? 'off' : params.get('mode') === 'restir' ? 'restir' : 'cascades';
let currentTier: LiveLightTier =
  params.get('tier') === 'phone' ? 'phone' : params.get('tier') === 'ultra' ? 'ultra' : 'high';
let lampShot = params.get('shot') === '1';

const backendEl = document.getElementById('backend')!;
const statsEl = document.getElementById('stats')!;

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
await renderer.init();
document.body.appendChild(renderer.domElement);
const isWebGPU = !(renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend;
backendEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL2';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060a14);
scene.fog = new THREE.FogExp2(0x070c18, 0.022);
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 140);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;

// Subtle dim night sky bounce only (keeps silhouette shapes readable when GI = Off, never steals emissive bounce!)
const hemi = new THREE.HemisphereLight(0x6e85ba, 0x262c3a, 1.05);
scene.add(hemi);
// Phone fallback clustered/direct lights (strictly disabled on High/Ultra where GPU Cascades handle ALL lights!)
const phoneLightL = new THREE.PointLight(0xff4c92, 0, 22, 1.6);
phoneLightL.position.set(-6.5, 4.0, 5.2);
const phoneLightR = new THREE.PointLight(0x38d2ff, 0, 22, 1.6);
phoneLightR.position.set(6.5, 4.0, -3.8);
const phoneLightF = new THREE.PointLight(0xff9228, 0, 14, 1.6);
phoneLightF.position.set(5.4, 2.0, 1.8);
scene.add(phoneLightL, phoneLightR, phoneLightF);

// Fallback dummy texture before GPU cascades attach
const dummyTex = new THREE.DataTexture(new Float32Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.FloatType);
dummyTex.needsUpdate = true;
const pack = createLiveLightUniforms(dummyTex);
const gpuCascades = createGpuRadianceCascades(pack, 28);
pack.setCascadeTexture(gpuCascades.texture);

const worldGroup = new THREE.Group();
scene.add(worldGroup);

let emitters: EmissiveSurface[] = [];
let occluders: OccluderBox[] = [];
let bounds: LiveLightBounds = { minX: -15, maxX: 15, minZ: -15, maxZ: 15, sliceHeights: [0.55, 2.2] };
let shootableMeshes: THREE.Mesh[] = [];
let fireGroup: { flames: THREE.Mesh[]; embers: { mesh: THREE.Mesh; phase: number; speed: number; r: number }[]; smoke: THREE.Mesh[]; basePos: THREE.Vector3 } | null = null;
let policeStrobe: { red: THREE.Mesh; blue: THREE.Mesh } | null = null;
const disposables: { dispose(): void }[] = [];

function track<T extends { dispose(): void }>(x: T): T {
  disposables.push(x);
  return x;
}

function clearWorld(): void {
  while (worldGroup.children.length) worldGroup.remove(worldGroup.children[0]);
  while (disposables.length) disposables.pop()!.dispose();
  shootableMeshes = [];
  fireGroup = null;
  policeStrobe = null;
  emitters = [];
  occluders = [];
}

/** Paint a crisp glowing neon sign texture WITH REAL LETTERS (zero images/downloads!). */
function makeNeonTexture(
  text: string,
  sub: string,
  bg: string,
  glowHex: string,
  coreHex: string,
  borderHex: string,
  w = 512,
  h = 192,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // Outer neon border frame
  g.lineWidth = 7;
  g.strokeStyle = borderHex;
  g.shadowColor = borderHex;
  g.shadowBlur = 22;
  g.strokeRect(14, 14, w - 28, h - 28);
  g.lineWidth = 2.5;
  g.strokeStyle = '#ffffff';
  g.strokeRect(14, 14, w - 28, h - 28);

  // Main neon tube lettering
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${sub ? 84 : 96}px system-ui, -apple-system, sans-serif`;
  g.shadowColor = glowHex;
  g.shadowBlur = 32;
  g.fillStyle = glowHex;
  g.fillText(text, w * 0.5, sub ? h * 0.43 : h * 0.52);
  g.shadowBlur = 10;
  g.fillStyle = coreHex;
  g.fillText(text, w * 0.5, sub ? h * 0.43 : h * 0.52);

  if (sub) {
    g.font = 'bold 34px system-ui, -apple-system, sans-serif';
    g.shadowColor = borderHex;
    g.shadowBlur = 18;
    g.fillStyle = borderHex;
    g.fillText(sub, w * 0.5, h * 0.78);
    g.shadowBlur = 4;
    g.fillStyle = '#ffffff';
    g.fillText(sub, w * 0.5, h * 0.78);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return track(tex);
}

/** Paint a `feat/buildings-3` facade wall canvas texture at night (`hour = 22`). */
function paintParcelWallTex(parcel: Parcel, painter: 'city' | 'street'): THREE.CanvasTexture {
  const wall = parcel.facades[0];
  const cw = 512, ch = 512;
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d')!;
  g.save();
  g.scale(cw / Math.max(1, wall.width), ch / Math.max(1, wall.height));
  if (painter === 'city') cityFront(g, parcel, wall, 22);
  else streetFront(g, parcel, wall, 22);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return track(tex);
}

/** Convert a `feat/buildings-3` `Parcel` (`levels[0]`) into two crisp Three.js meshes lit by GPU cascades! */
function addBuildingParcel(
  parcel: Parcel,
  painter: 'city' | 'street',
  pos: [number, number, number],
  rotY: number,
): THREE.Group {
  const grp = new THREE.Group();
  grp.position.set(pos[0], pos[1], pos[2]);
  grp.rotation.y = rotY;
  const wallTex = paintParcelWallTex(parcel, painter);
  const faces = parcel.levels[0];

  const tPos: number[] = [], tUv: number[] = [], tCol: number[] = [];
  const pPos: number[] = [], pCol: number[] = [];
  const lin = new THREE.Color();

  for (const f of faces) {
    const pts = f.p;
    if (pts.length < 3) continue;
    lin.setHex(f.color);
    const isTiled = f.tile !== undefined && f.uv && f.uv.length >= 4;
    for (let k = 1; k < pts.length - 1; k++) {
      const tri = [pts[0], pts[k], pts[k + 1]];
      if (isTiled) {
        const [u0, v0, u1, v1] = f.uv!;
        const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        const idx = [0, k, k + 1];
        for (let m = 0; m < 3; m++) {
          tPos.push(tri[m][0], tri[m][1], tri[m][2]);
          const q = uvs[Math.min(3, idx[m])];
          tUv.push(q[0], q[1]);
          tCol.push(lin.r, lin.g, lin.b);
        }
      } else {
        for (const p of tri) {
          pPos.push(p[0], p[1], p[2]);
          pCol.push(lin.r, lin.g, lin.b);
        }
      }
    }
  }

  if (tPos.length > 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tCol, 3));
    g.computeVertexNormals();
    const mat = makeLiveLitMaterial(pack, {
      color: 0xffffff, map: wallTex, roughness: 0.86, metalness: 0.04,
      gain: 1.55, side: THREE.DoubleSide, name: 'b3-facade-gi',
    });
    const winEm = new THREE.Mesh(track(g), track(mat));
    grp.add(winEm);

    // Subtle warm window emissive overlay (dark brick stays rich, golden panes twinkle softly!)
    const gGlow = track(g.clone());
    const glowMat = track(new THREE.MeshBasicNodeMaterial({
      map: wallTex, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    const glowMesh = new THREE.Mesh(gGlow, glowMat);
    glowMesh.scale.set(1.003, 1.001, 1.003);
    grp.add(glowMesh);
  }
  if (pPos.length > 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
    g.computeVertexNormals();
    const mat = track(makeLiveLitMaterial(pack, {
      color: 0xffffff, vertexColors: true, roughness: 0.72, metalness: 0.14,
      gain: 1.35, side: THREE.DoubleSide, name: 'b3-trim-gi',
    }));
    grp.add(new THREE.Mesh(track(g), mat));
  }
  worldGroup.add(grp);
  return grp;
}

/** Add a real Job 151 parametric vehicle (`src/experimental/vehicles`) with glowing headlamps & taillamps! */
function addParametricVehicle(
  kind: VehicleKind,
  paintHex: number,
  pos: [number, number, number],
  rotY: number,
  hasStrobe = false,
): THREE.Group {
  const gen = buildVehicle(kind, { paintHex, seed: 120 + kind.length * 13 }, { look: 'realistic', lod: currentTier === 'phone' ? 'far' : 'near' });
  const grp = new THREE.Group();
  grp.position.set(pos[0], pos[1], pos[2]);
  grp.rotation.y = rotY;

  const mkGeo = (arr: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(arr.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(arr.colors, 3));
    g.setIndex(new THREE.BufferAttribute(arr.indices, 1));
    return track(g);
  };
  const bodyMat = track(makeLiveLitMaterial(pack, { color: 0xffffff, vertexColors: true, roughness: 0.24, metalness: 0.52, gain: 2.35, name: `veh-${kind}` }));
  const glassMat = track(new THREE.MeshPhysicalMaterial({ color: 0x0b1624, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide }));
  grp.add(new THREE.Mesh(mkGeo(gen.body), bodyMat));
  if (gen.glass.triangleCount > 0) grp.add(new THREE.Mesh(mkGeo(gen.glass), glassMat));

  // Glowing HDR headlights & taillights
  const headMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 4.1, 3.2) }));
  const tailMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.8, 0.22, 0.14) }));
  const bulbGeo = track(new THREE.BoxGeometry(0.24, 0.09, 0.08));
  for (const h of gen.lamps.headLamps) {
    const m = new THREE.Mesh(bulbGeo, headMat);
    m.position.set(h[0], h[1], h[2] + 0.03);
    grp.add(m);
  }
  for (const t of gen.lamps.tailLamps) {
    const m = new THREE.Mesh(bulbGeo, tailMat);
    m.position.set(t[0], t[1], t[2] - 0.03);
    grp.add(m);
  }
  if (hasStrobe && gen.lamps.emergency.length >= 2) {
    const rMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.8, 0.25, 0.18) }));
    const bMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.22, 0.72, 4.8) }));
    const sg = track(new THREE.BoxGeometry(0.38, 0.10, 0.18));
    const rM = new THREE.Mesh(sg, rMat);
    const bM = new THREE.Mesh(sg, bMat);
    rM.position.set(gen.lamps.emergency[0][0], gen.lamps.emergency[0][1] + 0.02, gen.lamps.emergency[0][2]);
    bM.position.set(gen.lamps.emergency[1][0], gen.lamps.emergency[1][1] + 0.02, gen.lamps.emergency[1][2]);
    grp.add(rM, bM);
    policeStrobe = { red: rM, blue: bM };
  }
  worldGroup.add(grp);
  return grp;
}

/** Add a stylized real humanoid pedestrian (`src/assets/humanoid`) catching colored GI rim bounce! */
function addPedestrian(pos: [number, number, number], rotY: number, coatHex: number, pantsHex: number): void {
  const dims = humanoidDims({ height: 1.0 });
  const parts = buildHumanoidBody('ped', { height: 1.0, jacket: true }, dims);
  const grp = new THREE.Group();
  grp.position.set(pos[0], pos[1], pos[2]);
  grp.rotation.y = rotY;
  const matCoat = track(makeLiveLitMaterial(pack, { color: coatHex, roughness: 0.78, gain: 1.85 }));
  const matPants = track(makeLiveLitMaterial(pack, { color: pantsHex, roughness: 0.85, gain: 1.65 }));
  const matSkin = track(makeLiveLitMaterial(pack, { color: 0xc99679, roughness: 0.65, gain: 1.65 }));
  const matHair = track(makeLiveLitMaterial(pack, { color: 0x261c16, roughness: 0.88, gain: 1.45 }));
  for (const p of parts) {
    if (p.lod !== 0 || p.variant !== undefined) continue;
    const mat = p.slot === 'pants' || p.slot === 'shoes' ? matPants
      : p.slot === 'skin' ? matSkin
        : p.slot === 'hair' ? matHair
          : matCoat;
    const m = new THREE.Mesh(track(p.geometry.clone()), mat);
    grp.add(m);
  }
  worldGroup.add(grp);
}

/** Add an animated burning fire barrel (rusty drum + flickering flame ribbons + embers + warm smoke). */
function addFireBarrel(pos: [number, number, number]): void {
  const grp = new THREE.Group();
  grp.position.set(pos[0], pos[1], pos[2]);
  const barrel = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.32, 0.30, 0.90, 14)),
    track(makeLiveLitMaterial(pack, { color: 0x3b2c25, roughness: 0.82, metalness: 0.35, gain: 4.5 })),
  );
  barrel.position.y = 0.45;
  grp.add(barrel);
  // Ash/coal glowing bed inside top of drum
  const coals = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12)),
    track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 1.4, 0.25) })),
  );
  coals.position.y = 0.89;
  grp.add(coals);

  const flames: THREE.Mesh[] = [];
  const fCols = [new THREE.Color(5.5, 3.6, 0.8), new THREE.Color(4.8, 1.8, 0.22), new THREE.Color(3.6, 0.75, 0.10)];
  for (let i = 0; i < 6; i++) {
    const fMat = track(new THREE.MeshBasicMaterial({
      color: fCols[i % 3], transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    const h = 0.58 + (i % 3) * 0.22;
    const f = new THREE.Mesh(track(new THREE.ConeGeometry(0.18 - (i % 2) * 0.04, h, 7)), fMat);
    const a = (i / 6) * Math.PI * 2;
    f.position.set(Math.cos(a) * 0.08, 0.92 + h * 0.42, Math.sin(a) * 0.08);
    grp.add(f);
    flames.push(f);
  }
  const embers: { mesh: THREE.Mesh; phase: number; speed: number; r: number }[] = [];
  const eGeo = track(new THREE.SphereGeometry(0.022, 5, 4));
  const eMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 2.4, 0.4) }));
  for (let i = 0; i < 12; i++) {
    const em = new THREE.Mesh(eGeo, eMat);
    grp.add(em);
    embers.push({ mesh: em, phase: i * 0.61, speed: 0.75 + (i % 4) * 0.22, r: 0.08 + (i % 3) * 0.09 });
  }
  const smoke: THREE.Mesh[] = [];
  const sGeo = track(new THREE.SphereGeometry(0.28, 7, 6));
  const sMat = track(new THREE.MeshBasicMaterial({ color: 0x3b2a20, transparent: true, opacity: 0.16, depthWrite: false }));
  for (let i = 0; i < 4; i++) {
    const sm = new THREE.Mesh(sGeo, sMat);
    sm.position.set(0, 1.85 + i * 0.52, 0);
    grp.add(sm);
    smoke.push(sm);
  }
  worldGroup.add(grp);
  fireGroup = { flames, embers, smoke, basePos: new THREE.Vector3(...pos) };
}

function addNeonSign(
  pos: [number, number, number],
  rotY: number,
  size: [number, number],
  text: string,
  sub: string,
  glowHex: string,
  borderHex: string,
): THREE.Mesh {
  const tex = makeNeonTexture(text, sub, '#0c0812', glowHex, '#ffffff', borderHex);
  const frame = new THREE.Mesh(
    track(new THREE.BoxGeometry(size[0] + 0.12, size[1] + 0.12, 0.16)),
    track(new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.65, metalness: 0.5 })),
  );
  frame.position.set(pos[0], pos[1], pos[2]);
  frame.rotation.y = rotY;
  worldGroup.add(frame);
  const face = new THREE.Mesh(
    track(new THREE.PlaneGeometry(size[0], size[1])),
    track(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })),
  );
  face.position.set(0, 0, 0.088);
  frame.add(face);
  const faceBack = face.clone();
  faceBack.position.set(0, 0, -0.088);
  faceBack.rotation.y = Math.PI;
  frame.add(faceBack);
  return face;
}

function addStreetLamp(pos: [number, number, number], armDirX: number): { mesh: THREE.Mesh; tip: [number, number, number] } {
  const poleMat = track(makeLiveLitMaterial(pack, { color: 0x2c3645, roughness: 0.48, metalness: 0.72, gain: 3.5 }));
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.22, 0.85, 10)), poleMat);
  base.position.set(pos[0], 0.425, pos[2]);
  worldGroup.add(base);
  const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.13, 6.2, 10)), poleMat);
  pole.position.set(pos[0], 3.1, pos[2]);
  worldGroup.add(pole);
  const arm = new THREE.Mesh(track(new THREE.BoxGeometry(2.05, 0.09, 0.12)), poleMat);
  arm.position.set(pos[0] + armDirX * 1.0, 6.08, pos[2]);
  worldGroup.add(arm);
  // Dark sculpted cast-aluminum cobrahead hood framing the recessed warm lens (zero bare glowing floating panel!)
  const hood = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.18, 0.48)), poleMat);
  hood.position.set(pos[0] + armDirX * 1.9, 6.02, pos[2]);
  worldGroup.add(hood);
  const tip: [number, number, number] = [pos[0] + armDirX * 1.9, 5.91, pos[2]];
  const bulb = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.68, 0.06, 0.30)),
    track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.4, 1.9) })),
  );
  bulb.position.set(tip[0], tip[1], tip[2]);
  worldGroup.add(bulb);
  shootableMeshes.push(bulb);
  return { mesh: bulb, tip };
}

/** Paint a rich rain-slicked `1024×1024` urban asphalt road texture (aggregate, wheel sheen, tar cracks, gutters, double yellow & worn zebra crosswalk). */
function makeWetAsphaltTexture(): THREE.CanvasTexture {
  const w = 1024, h = 1024;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#58606e'; g.fillRect(0, 0, w, h);

  // Subtle aggregate grain speckle across entire asphalt deck
  let sd = 9001;
  const rnd = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 0xffffffff; };
  for (let i = 0; i < 42000; i++) {
    const x = rnd() * w, y = rnd() * h;
    const v = 68 + Math.floor(rnd() * 48);
    g.fillStyle = `rgba(${v},${v + 3},${v + 9},0.55)`;
    g.fillRect(x, y, 2, 2);
  }
  // Darker damp curb gutters + polished wheel tracks catching neon glow
  const gutterL = g.createLinearGradient(0, 0, 120, 0);
  gutterL.addColorStop(0, 'rgba(20,24,34,0.62)'); gutterL.addColorStop(1, 'rgba(20,24,34,0)');
  g.fillStyle = gutterL; g.fillRect(0, 0, 120, h);
  const gutterR = g.createLinearGradient(w, 0, w - 120, 0);
  gutterR.addColorStop(0, 'rgba(20,24,34,0.62)'); gutterR.addColorStop(1, 'rgba(20,24,34,0)');
  g.fillStyle = gutterR; g.fillRect(w - 120, 0, 120, h);
  for (const tx of [240, 390, 634, 784]) {
    const tr = g.createLinearGradient(tx - 48, 0, tx + 48, 0);
    tr.addColorStop(0, 'rgba(26,30,42,0)'); tr.addColorStop(0.5, 'rgba(24,28,40,0.48)'); tr.addColorStop(1, 'rgba(26,30,42,0)');
    g.fillStyle = tr; g.fillRect(tx - 48, 0, 96, h);
  }
  // Subtle meandering tarred crack lines
  g.strokeStyle = 'rgba(14,16,22,0.55)'; g.lineWidth = 2.5;
  for (let k = 0; k < 6; k++) {
    let cx = 140 + k * 140, cy = 0;
    g.beginPath(); g.moveTo(cx, cy);
    while (cy < h) { cy += 48 + rnd() * 44; cx += (rnd() - 0.5) * 32; g.lineTo(cx, cy); }
    g.stroke();
  }
  // Puddle sheen blotches
  for (let i = 0; i < 20; i++) {
    const px = 120 + rnd() * (w - 240), py = rnd() * h;
    const rx = 50 + rnd() * 90, ry = 80 + rnd() * 140;
    const pg = g.createRadialGradient(px, py, 8, px, py, ry);
    pg.addColorStop(0, 'rgba(65,78,102,0.34)'); pg.addColorStop(1, 'rgba(40,48,64,0)');
    g.save(); g.translate(px, py); g.scale(rx / ry, 1); g.fillStyle = pg; g.beginPath(); g.arc(0, 0, ry, 0, Math.PI * 2); g.fill(); g.restore();
  }
  // Crisp worn double yellow center line & white shoulder lane lines
  g.fillStyle = '#cf9e36';
  g.fillRect(w * 0.5 - 16, 0, 10, h);
  g.fillRect(w * 0.5 + 6, 0, 10, h);
  g.fillStyle = 'rgba(220,226,236,0.78)';
  g.fillRect(58, 0, 10, h);
  g.fillRect(w - 68, 0, 10, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3); tex.anisotropy = 4;
  return track(tex);
}

/** Paint realistic concrete sidewalk slabs with expansion joints, aggregate grain & damp sheen patches. */
function makeSidewalkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a606d'; g.fillRect(0, 0, 512, 512);
  let sd = 2026;
  const rnd = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 0xffffffff; };
  for (let r = 0; r < 4; r++) {
    for (let col = 0; col < 2; col++) {
      const sh = 82 + Math.floor(rnd() * 18);
      g.fillStyle = `rgb(${sh},${sh + 4},${sh + 11})`;
      g.fillRect(col * 256 + 3, r * 128 + 3, 250, 122);
    }
  }
  for (let i = 0; i < 16000; i++) {
    const v = 64 + Math.floor(rnd() * 52);
    g.fillStyle = `rgba(${v},${v + 2},${v + 6},0.35)`;
    g.fillRect(rnd() * 512, rnd() * 512, 2, 2);
  }
  g.strokeStyle = 'rgba(22,25,32,0.72)'; g.lineWidth = 4;
  for (let r = 0; r <= 4; r++) { g.beginPath(); g.moveTo(0, r * 128); g.lineTo(512, r * 128); g.stroke(); }
  g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 10); tex.anisotropy = 4;
  return track(tex);
}

/** Paint a deep twilight-to-midnight urban sky dome texture with soft horizon city glow & faint clouds. */
function makeNightSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#101a38');
  grad.addColorStop(0.26, '#23325c');
  grad.addColorStop(0.40, '#44325e');
  grad.addColorStop(0.52, '#5e3b5c');
  grad.addColorStop(0.68, '#2b2442');
  grad.addColorStop(1.0, '#121826');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
  // Subtle twinkling night stars in upper zenith & city-lit wispy clouds above rooflines!
  for (let i = 0; i < 65; i++) {
    const sx = (i * 193) % 512, sy = (i * 41) % 86;
    g.fillStyle = `rgba(220,232,255,${0.32 + (i % 4) * 0.16})`;
    g.fillRect(sx, sy, (i % 5 === 0) ? 2 : 1, (i % 5 === 0) ? 2 : 1);
  }
  for (let i = 0; i < 22; i++) {
    const cx = (i * 89) % 512, cy = 72 + ((i * 29) % 56);
    const rx = 56 + (i % 5) * 28, ry = 10 + (i % 3) * 7;
    const cg = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
    cg.addColorStop(0, 'rgba(138,104,162,0.34)'); cg.addColorStop(1, 'rgba(56,46,92,0)');
    g.save(); g.translate(cx, cy); g.scale(1, ry / rx); g.fillStyle = cg; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return track(tex);
}

function buildNightStreet(): void {
  bounds = { minX: -15, maxX: 15, minZ: -26, maxZ: 18, sliceHeights: [0.55, 2.5] };
  scene.background = new THREE.Color(0x161f38);
  scene.fog = new THREE.FogExp2(0x181f36, 0.015);

  // Real twilight-midnight urban sky dome (crisp roofline silhouettes, zero pitch-black void!)
  const skyDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(95, 24, 14)),
    track(new THREE.MeshBasicMaterial({ map: makeNightSkyTexture(), side: THREE.BackSide, depthWrite: false })),
  );
  worldGroup.add(skyDome);

  // Textured rain-slicked asphalt avenue (`1024×1024`), chamfered raised concrete curbs, tiled wet sidewalks!
  const asphaltTex = makeWetAsphaltTexture();
  const roadMat = track(makeLiveLitMaterial(pack, { color: 0xe6ebf5, map: asphaltTex, roughness: 0.62, metalness: 0.02, wetness: 0.88, gain: 1.55, name: 'wet-asphalt' }));
  const road = new THREE.Mesh(track(new THREE.PlaneGeometry(12.2, 68)), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, -10);
  worldGroup.add(road);

  // Painted worn crosswalk zebra stripes + stop bars directly beneath the street lamp (`z = -0.4`)!
  const cwMat = track(makeLiveLitMaterial(pack, { color: 0xd8dee8, roughness: 0.44, wetness: 0.55, gain: 1.95 }));
  for (let x = -4.9; x <= 4.9; x += 1.4) {
    const bar = new THREE.Mesh(track(new THREE.PlaneGeometry(0.66, 2.6)), cwMat);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(x, 0.015, -0.4);
    worldGroup.add(bar);
  }
  const stopBar = new THREE.Mesh(track(new THREE.PlaneGeometry(5.1, 0.42)), cwMat);
  stopBar.rotation.x = -Math.PI / 2;
  stopBar.position.set(-2.9, 0.015, 2.2);
  worldGroup.add(stopBar);

  // Raised concrete curbs + textured concrete sidewalks + storm drain grates!
  const walkTex = makeSidewalkTexture();
  const walkMat = track(makeLiveLitMaterial(pack, { color: 0xc2c8d4, map: walkTex, roughness: 0.58, wetness: 0.48, gain: 1.65, name: 'wet-sidewalk' }));
  const curbMat = track(makeLiveLitMaterial(pack, { color: 0x7e8592, roughness: 0.64, gain: 1.75 }));
  const grateMat = track(makeLiveLitMaterial(pack, { color: 0x222730, roughness: 0.52, metalness: 0.68, gain: 1.4 }));
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.18, 68)), walkMat);
    walk.position.set(side * 9.7, 0.09, -10);
    worldGroup.add(walk);
    const curb = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.21, 68)), curbMat);
    curb.position.set(side * 6.12, 0.105, -10);
    worldGroup.add(curb);
    for (const gz of [-10, 4]) {
      const grate = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.025, 1.1)), grateMat);
      grate.position.set(side * 5.75, 0.01, gz);
      worldGroup.add(grate);
    }
  }

  // Real `feat/buildings-4` fronts ALL the way down both sides of the street + closing T-junction building at end!
  // (Zero floating windows in the sky!)
  const walkupL1 = buildStreetHouse({ kind: 'brick', width: 12.5, depth: 9.5, floors: 4, bays: 5, palette: 0, seed: 14 });
  const dinerL = buildStreetHouse({ kind: 'shop', width: 10.5, depth: 8.5, floors: 2, bays: 3, palette: 1, seed: 27 });
  const farL = buildStreetHouse({ kind: 'brick', width: 13.0, depth: 9.5, floors: 4, bays: 5, palette: 3, seed: 61 });
  const shopR = buildStreetHouse({ kind: 'shop', width: 11.0, depth: 8.5, floors: 3, bays: 4, palette: 2, seed: 41 });
  const walkupR = buildStreetHouse({ kind: 'brick', width: 12.0, depth: 9.5, floors: 4, bays: 5, palette: 4, seed: 53 });
  const farR = buildStreetHouse({ kind: 'brick', width: 13.0, depth: 9.5, floors: 4, bays: 5, palette: 1, seed: 73 });
  const endCenter = buildStreetHouse({ kind: 'brick', width: 18.0, depth: 9.5, floors: 4, bays: 6, palette: 2, seed: 91 });
  const endL = buildStreetHouse({ kind: 'shop', width: 11.5, depth: 9.0, floors: 3, bays: 4, palette: 0, seed: 95 });
  const endR = buildStreetHouse({ kind: 'brick', width: 11.5, depth: 9.0, floors: 4, bays: 4, palette: 4, seed: 99 });

  addBuildingParcel(dinerL, 'street', [-12.2, 0.18, 6.2], Math.PI / 2);
  addBuildingParcel(walkupL1, 'city', [-12.7, 0.18, -5.8], Math.PI / 2);
  addBuildingParcel(farL, 'city', [-12.7, 0.18, -18.5], Math.PI / 2);
  addBuildingParcel(shopR, 'street', [12.2, 0.18, -4.5], -Math.PI / 2);
  addBuildingParcel(walkupR, 'city', [12.7, 0.18, 7.2], -Math.PI / 2);
  addBuildingParcel(farR, 'city', [12.7, 0.18, -17.0], -Math.PI / 2);
  addBuildingParcel(endCenter, 'city', [0, 0.18, -32.0], 0);
  addBuildingParcel(endL, 'street', [-14.0, 0.18, -31.5], 0);
  addBuildingParcel(endR, 'city', [14.0, 0.18, -31.5], 0);

  // Real street-planter oak trees from `hyperTrees` (no stand-ins!)
  const texLib = buildHyperTextureLibrary(128, 256);
  const oakSpec = buildHyperSpeciesGeometry('oak', 0);
  const treeMat = track(new THREE.MeshStandardMaterial({
    map: texLib.foliageAtlas.albedo, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.82,
    emissive: new THREE.Color(0x0b1610), emissiveIntensity: 0.65,
  }));
  const treeGeo = track(oakSpec.lod[currentTier === 'phone' ? 2 : 1]);
  oakSpec.lod.forEach((g, i) => { if (g !== treeGeo) g.dispose(); });
  for (const [tx, tz, sc] of [[-7.0, -14.2, 0.56], [7.0, -13.6, 0.52]] as [number, number, number][]) {
    const planter = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 0.28, 1.6)), curbMat);
    planter.position.set(tx, 0.24, tz);
    worldGroup.add(planter);
    const tMesh = new THREE.Mesh(treeGeo, treeMat);
    tMesh.position.set(tx, 0.34, tz);
    tMesh.scale.setScalar(sc);
    worldGroup.add(tMesh);
  }
  disposables.push(texLib);

  // Real glowing NEON SIGNS cleanly mounted on piers/brackets — 100% clear sightline past streetlamp & fire escapes!
  addNeonSign([-7.75, 4.35, 5.2], Math.PI / 2, [3.8, 1.3], 'DINER', 'OPEN 24 HOURS', '#ff2d78', '#38bdf8');
  addNeonSign([-7.55, 8.65, -6.2], Math.PI * 0.14, [1.5, 3.4], 'HOTEL', 'STAR', '#22d3ee', '#ff5ea8');
  addNeonSign([7.75, 4.35, -4.4], -Math.PI / 2, [3.8, 1.3], 'ARCADE', 'INSERT COIN', '#a855f7', '#22d3ee');
  addNeonSign([7.6, 4.4, 5.2], -Math.PI / 2, [3.0, 1.1], 'COFFEE', 'ROASTERY', '#fbbf24', '#38bdf8');

  // Real Job 159 curved parametric vehicles along the wet curbs (with full grilles, plates, seams & lamps!)
  addParametricVehicle('coupe', 0x9e2219, [-4.05, 0.0, 5.0], Math.PI);
  addParametricVehicle('police', 0x161d29, [3.95, 0.0, -4.5], 0, true);
  addParametricVehicle('sedan', 0x2a4668, [-4.05, 0.0, -8.5], Math.PI);
  addParametricVehicle('suv', 0x24303e, [4.05, 0.0, 7.8], 0);

  // Street furniture: steel sidewalk bollards & trash bin
  const bollardGeo = track(new THREE.CylinderGeometry(0.08, 0.09, 0.92, 8));
  for (const bx of [-6.5, 6.5]) {
    for (const bz of [-2.4, 1.6]) {
      const bl = new THREE.Mesh(bollardGeo, grateMat);
      bl.position.set(bx, 0.64, bz);
      worldGroup.add(bl);
    }
  }

  // Real stylized humanoids standing beneath neon & beside burning barrel fire!
  addPedestrian([-7.0, 0.18, 4.8], 1.15, 0x2d4a6e, 0x1e2430);
  addPedestrian([-7.1, 0.18, 3.6], 2.15, 0x823448, 0x242830);
  addPedestrian([6.9, 0.18, 1.6], -1.65, 0x3f5440, 0x1c2026);

  // Crackling animated fire barrel on right sidewalk corner
  addFireBarrel([6.7, 0.18, 1.0]);

  // Sculpted cobrahead street lamps (near crosswalk + further down the block for true avenue depth!)
  const lamp = addStreetLamp([-6.3, 0, -0.4], 1);
  addStreetLamp([6.3, 0, -16.5], -1);

  occluders = [
    { id: 'coupe', center: [-4.05, 0.72, 5.0], halfExtents: [0.95, 0.65, 2.3], albedo: [0.5, 0.1, 0.1] },
    { id: 'police', center: [3.95, 0.78, -4.5], halfExtents: [0.95, 0.75, 2.5], albedo: [0.3, 0.3, 0.3] },
    { id: 'suv', center: [4.05, 0.95, 7.8], halfExtents: [1.0, 0.9, 2.6], albedo: [0.2, 0.2, 0.2] },
  ];
  emitters = [
    { id: 'diner-neon', center: [-7.7, 4.35, 5.2], halfExtents: [0.15, 0.65, 1.9], normal: [1, -0.1, 0], radiance: [3.0, 0.38, 1.4], power: 1.0, label: 'DINER neon' },
    { id: 'hotel-neon', center: [-7.55, 8.65, -6.2], halfExtents: [0.75, 1.7, 0.18], normal: [0.6, -0.1, 0.8], radiance: [0.32, 2.1, 2.8], power: 1.0, label: 'HOTEL neon' },
    { id: 'arcade-neon', center: [7.7, 4.35, -4.4], halfExtents: [0.15, 0.65, 1.9], normal: [-1, -0.1, 0], radiance: [1.85, 0.42, 3.0], power: 1.0, label: 'ARCADE neon' },
    { id: 'coffee-neon', center: [7.6, 4.4, 5.2], halfExtents: [0.15, 0.55, 1.5], normal: [-1, -0.1, 0], radiance: [2.5, 1.6, 0.48], power: 0.95, label: 'COFFEE neon' },
    { id: 'fire-barrel', center: [6.7, 1.32, 1.0], halfExtents: [0.32, 0.45, 0.32], normal: [0, 0, 0], radiance: [3.4, 1.3, 0.25], power: 1.0, label: 'Barrel fire' },
    { id: 'coupe-hl', center: [-4.05, 0.68, 2.6], halfExtents: [0.78, 0.18, 0.18], normal: [0, -0.15, -1], radiance: [2.6, 2.2, 1.7], power: 0.9, label: 'Coupe headlights' },
    { id: 'police-hl', center: [3.95, 0.72, -2.0], halfExtents: [0.78, 0.18, 0.18], normal: [0, -0.15, 1], radiance: [2.6, 2.3, 2.0], power: 0.9, label: 'Cruiser headlights' },
    { id: 'police-bar', center: [3.95, 1.68, -4.4], halfExtents: [0.55, 0.08, 0.12], normal: [0, 0, 0], radiance: [2.2, 0.35, 2.4], power: 0.85, label: 'Cruiser bar' },
    { id: 'coupe-tl', center: [-4.05, 0.72, 7.3], halfExtents: [0.75, 0.10, 0.10], normal: [0, 0, 1], radiance: [2.5, 0.18, 0.10], power: 0.8, label: 'Coupe taillights' },
    { id: 'street-lamp', center: lamp.tip, halfExtents: [0.42, 0.08, 0.22], normal: [0, -1, 0], radiance: [4.5, 3.0, 1.5], power: lampShot ? 0 : 1.65, shootable: true, label: 'Street lamp' },
  ];
  camera.position.set(0.6, 2.65, 16.2);
  controls.target.set(-0.2, 2.75, -5.0);
  controls.update();
}

function buildRestStop(): void {
  bounds = { minX: -18, maxX: 18, minZ: -18, maxZ: 18, sliceHeights: [0.6, 3.0] };
  scene.background = new THREE.Color(0x070e1f);
  scene.fog = new THREE.FogExp2(0x070e1f, 0.017);

  // Rain-slicked concrete forecourt + highway asphalt edge
  const apron = new THREE.Mesh(
    track(new THREE.PlaneGeometry(52, 52)),
    track(makeLiveLitMaterial(pack, { color: 0x353a44, roughness: 0.44, wetness: 0.78, gain: 1.05, name: 'reststop-concrete' })),
  );
  apron.rotation.x = -Math.PI / 2;
  worldGroup.add(apron);

  // Convenience store building from `feat/buildings-3`!
  const store = buildStreetHouse({ kind: 'shop', width: 13.5, depth: 7.5, floors: 2, bays: 5, palette: 2, seed: 84 });
  addBuildingParcel(store, 'street', [0, 0.05, -9.8], 0);
  // Mount glowing `GLIMMERJACK'S` sign proudly ABOVE the canopy edge so it's 100% readable!
  addNeonSign([0, 6.65, 6.36], 0, [6.6, 1.4], "GLIMMERJACK'S", 'EXIT 84 · FUEL & COFFEE', '#f59e0b', '#2dd4bf');

  // Towering fuel canopy + 4 steel columns + dark recessed soffit + shootable LED bay strips!
  const steelMat = track(makeLiveLitMaterial(pack, { color: 0x263242, roughness: 0.45, metalness: 0.55, gain: 1.25 }));
  const soffitMat = track(makeLiveLitMaterial(pack, { color: 0x8a929e, roughness: 0.68, gain: 1.35 }));
  const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(15.5, 0.85, 8.2)), soffitMat);
  canopy.position.set(0, 5.45, 2.2);
  worldGroup.add(canopy);
  const fascia = new THREE.Mesh(track(new THREE.BoxGeometry(15.7, 0.90, 0.16)), track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 1.45, 1.35) })));
  fascia.position.set(0, 5.45, 6.32);
  worldGroup.add(fascia);
  for (const px of [-6.0, 6.0]) {
    for (const pz of [-0.6, 5.0]) {
      const col = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.28, 5.1, 10)), steelMat);
      col.position.set(px, 2.55, pz);
      worldGroup.add(col);
    }
  }
  const bayMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 4.1, 3.3) }));
  for (const bx of [-3.5, 3.5]) {
    const bay = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.08, 1.1)), bayMat);
    bay.position.set(bx, 4.98, 2.2);
    worldGroup.add(bay);
    shootableMeshes.push(bay);
  }
  const pumpMat = track(makeLiveLitMaterial(pack, { color: 0x334155, roughness: 0.45, metalness: 0.35, gain: 1.55 }));
  for (const ix of [-3.5, 3.5]) {
    const island = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.18, 5.2)), steelMat);
    island.position.set(ix, 0.09, 2.2);
    worldGroup.add(island);
    const pump = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 1.85, 0.85)), pumpMat);
    pump.position.set(ix, 1.1, 2.2);
    worldGroup.add(pump);
  }

  addParametricVehicle('sedan', 0x3b6c94, [-1.4, 0.0, 2.2], 0);
  addParametricVehicle('suv', 0x8f3a1f, [5.4, 0.0, 2.2], 0);
  addParametricVehicle('semi', 0x7b292e, [11.8, 0.0, -3.2], Math.PI * 0.5);
  addPedestrian([-2.4, 0.0, 2.8], 1.5, 0xc27b38, 0x1f242d);
  addFireBarrel([-9.2, 0.0, -3.0]);

  occluders = [
    { id: 'pumpL', center: [-3.5, 1.1, 2.2], halfExtents: [0.4, 0.95, 0.5], albedo: [0.3, 0.3, 0.3] },
    { id: 'pumpR', center: [3.5, 1.1, 2.2], halfExtents: [0.4, 0.95, 0.5], albedo: [0.3, 0.3, 0.3] },
    { id: 'sedan', center: [-1.4, 0.72, 2.2], halfExtents: [0.95, 0.7, 2.4], albedo: [0.25, 0.4, 0.6] },
  ];
  emitters = [
    { id: 'store-sign', center: [0, 6.65, 6.4], halfExtents: [3.2, 0.7, 0.15], normal: [0, -0.1, 1], radiance: [2.8, 1.8, 0.50], power: 0.95, label: 'Store sign' },
    { id: 'canopy-strip', center: [0, 5.45, 6.3], halfExtents: [7.6, 0.42, 0.15], normal: [0, -0.15, 1], radiance: [0.22, 1.75, 1.65], power: 0.75, label: 'Canopy fascia' },
    { id: 'canopy-led-l', center: [-3.5, 4.92, 2.2], halfExtents: [1.4, 0.08, 0.55], normal: [0, -1, 0], radiance: [4.2, 3.8, 3.0], power: lampShot ? 0 : 1.55, shootable: true, label: 'Canopy LED L' },
    { id: 'canopy-led-r', center: [3.5, 4.92, 2.2], halfExtents: [1.4, 0.08, 0.55], normal: [0, -1, 0], radiance: [4.2, 3.8, 3.0], power: lampShot ? 0 : 1.55, shootable: true, label: 'Canopy LED R' },
    { id: 'sedan-hl', center: [-1.4, 0.68, 4.6], halfExtents: [0.75, 0.16, 0.16], normal: [0, -0.15, 1], radiance: [2.4, 2.1, 1.6], power: 0.85, label: 'Sedan lights' },
    { id: 'fire-barrel', center: [-9.2, 1.25, -3.0], halfExtents: [0.3, 0.4, 0.3], normal: [0, 0, 0], radiance: [3.0, 1.2, 0.22], power: 1.0, label: 'Warming barrel' },
  ];
  camera.position.set(-10.5, 4.4, 16.5);
  controls.target.set(0.8, 2.6, -0.5);
  controls.update();
}

function buildNightRoom(): void {
  bounds = { minX: -5.2, maxX: 5.2, minZ: -5.2, maxZ: 5.2, sliceHeights: [0.55, 2.2] };
  scene.background = new THREE.Color(0x03050a);
  scene.fog = null;
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(10, 10)), track(makeLiveLitMaterial(pack, { color: 0x7c7f85, roughness: 0.72, wetness: 0.28, gain: 2.2 })));
  floor.rotation.x = -Math.PI / 2;
  worldGroup.add(floor);
  const back = new THREE.Mesh(track(new THREE.BoxGeometry(10, 4.2, 0.3)), track(makeLiveLitMaterial(pack, { color: 0xc8c3ba, roughness: 0.88, gain: 2.2 })));
  back.position.set(0, 2.1, -5.0);
  worldGroup.add(back);
  const left = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 4.2, 10)), track(makeLiveLitMaterial(pack, { color: 0xb0483d, roughness: 0.86, gain: 2.2 })));
  left.position.set(-5.0, 2.1, 0);
  worldGroup.add(left);
  const right = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 4.2, 10)), track(makeLiveLitMaterial(pack, { color: 0x3b6e98, roughness: 0.86, gain: 2.2 })));
  right.position.set(5.0, 2.1, 0);
  worldGroup.add(right);
  const pillar = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 4.2, 1.1)), track(makeLiveLitMaterial(pack, { color: 0xa49e94, roughness: 0.82, gain: 2.2 })));
  pillar.position.set(0.4, 2.1, -0.8);
  worldGroup.add(pillar);
  addFireBarrel([-2.4, 0.0, -2.5]);
  addNeonSign([-4.7, 2.35, -0.2], Math.PI / 2, [2.6, 0.9], 'LIVE GI', 'RADIANCE', '#22d3ee', '#ff2d78');
  const tube = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.10, 0.24)), track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 4.3, 3.8) })));
  tube.position.set(0.0, 3.65, -2.2);
  worldGroup.add(tube);
  shootableMeshes.push(tube);

  occluders = [{ id: 'pillar', center: [0.4, 2.1, -0.8], halfExtents: [0.55, 2.1, 0.55], albedo: [0.45, 0.43, 0.40] }];
  emitters = [
    { id: 'room-neon', center: [-4.6, 2.35, -0.2], halfExtents: [0.1, 0.45, 1.3], normal: [1, 0, 0], radiance: [0.4, 2.4, 2.8], power: 1.0, label: 'Neon sign' },
    { id: 'fire', center: [-2.4, 1.25, -2.5], halfExtents: [0.3, 0.4, 0.3], normal: [0, 0, 0], radiance: [3.2, 1.4, 0.35], power: 1.0, label: 'Fire barrel' },
    { id: 'tube', center: [0.0, 3.60, -2.2], halfExtents: [1.4, 0.08, 0.12], normal: [0, -1, 0], radiance: [3.2, 3.0, 2.6], power: lampShot ? 0 : 1.0, shootable: true, label: 'Ceiling tube' },
  ];
  camera.position.set(0.2, 2.1, 6.2);
  controls.target.set(0.0, 1.6, -2.4);
  controls.update();
}

function applyTier(): void {
  const isPhone = currentTier === 'phone';
  hemi.intensity = isPhone ? 1.05 : 0.36;
  phoneLightL.position.set(-5.8, 3.6, 4.6);
  phoneLightL.intensity = isPhone ? 155 : 0;
  phoneLightR.intensity = isPhone ? 140 : 0;
  phoneLightF.intensity = isPhone ? 115 : 0;
  if (measuring) {
    // All comparisons share the capture viewport and street camera. Phone still uses direct light.
    pack.setMode(isPhone ? 'off' : currentMode);
  } else if (isPhone) {
    renderer.setSize(390, 844, false);
    camera.aspect = 390 / 844;
    if (currentScene === 'street') {
      // Frame the glowing magenta neon sign washing colour down the brick storefront wall & sidewalk (clear of the foreground car roof).
      camera.position.set(1.2, 3.0, 12.2);
      controls.target.set(-5.0, 2.7, 3.2);
      controls.update();
    }
    pack.setMode('off');
  } else if (currentTier === 'ultra') {
    renderer.setSize(1920, 1080, false);
    camera.aspect = 1920 / 1080;
    pack.setMode(currentMode);
  } else {
    renderer.setSize(1280, 720, false);
    camera.aspect = 1280 / 720;
    pack.setMode(currentMode);
  }
  camera.updateProjectionMatrix();
  for (const m of shootableMeshes) m.visible = !lampShot;
}

function rebuildScene(): void {
  clearWorld();
  if (currentScene === 'street') buildNightStreet();
  else if (currentScene === 'reststop') buildRestStop();
  else buildNightRoom();
  applyTier();
  pack.syncEmitters(emitters, occluders, bounds);
  if (currentTier !== 'phone' && currentMode === 'cascades') gpuCascades.update(renderer);
}

const syncUI = () => {
  document.getElementById('scStreet')?.classList.toggle('active', currentScene === 'street');
  document.getElementById('scRest')?.classList.toggle('active', currentScene === 'reststop');
  document.getElementById('scRoom')?.classList.toggle('active', currentScene === 'room');
  document.getElementById('tierPhone')?.classList.toggle('active', currentTier === 'phone');
  document.getElementById('tierHigh')?.classList.toggle('active', currentTier === 'high');
  document.getElementById('tierUltra')?.classList.toggle('active', currentTier === 'ultra');
  document.getElementById('mOff')?.classList.toggle('active', currentMode === 'off');
  document.getElementById('mCasc')?.classList.toggle('active', currentMode === 'cascades');
  document.getElementById('mRis')?.classList.toggle('active', currentMode === 'restir');
};

document.getElementById('scStreet')!.onclick = () => { currentScene = 'street'; syncUI(); rebuildScene(); };
document.getElementById('scRest')!.onclick = () => { currentScene = 'reststop'; syncUI(); rebuildScene(); };
document.getElementById('scRoom')!.onclick = () => { currentScene = 'room'; syncUI(); rebuildScene(); };
document.getElementById('tierPhone')!.onclick = () => { currentTier = 'phone'; syncUI(); rebuildScene(); };
document.getElementById('tierHigh')!.onclick = () => { currentTier = 'high'; syncUI(); applyTier(); };
document.getElementById('tierUltra')!.onclick = () => { currentTier = 'ultra'; syncUI(); applyTier(); };
document.getElementById('mOff')!.onclick = () => { currentMode = 'off'; syncUI(); applyTier(); };
document.getElementById('mCasc')!.onclick = () => { currentMode = 'cascades'; syncUI(); applyTier(); gpuCascades.update(renderer); };
document.getElementById('mRis')!.onclick = () => { currentMode = 'restir'; syncUI(); applyTier(); };
document.getElementById('shootBtn')!.onclick = () => {
  lampShot = true;
  for (const e of emitters) if (e.shootable) e.power = 0;
  for (const m of shootableMeshes) m.visible = false;
  pack.syncEmitters(emitters, occluders, bounds);
  if (currentTier !== 'phone' && currentMode === 'cascades') gpuCascades.update(renderer);
};
document.getElementById('restoreBtn')!.onclick = () => {
  lampShot = false;
  for (const e of emitters) if (e.shootable) e.power = 1;
  for (const m of shootableMeshes) m.visible = true;
  pack.syncEmitters(emitters, occluders, bounds);
  if (currentTier !== 'phone' && currentMode === 'cascades') gpuCascades.update(renderer);
};

syncUI();
rebuildScene();

// Pre-warm shaders & GPU radiance cascades behind the loading picture so the first live frames don't spike.
const loadingEl = document.getElementById('loading');
const loadingMsg = document.getElementById('loadingMsg');
try {
  if (loadingMsg) loadingMsg.textContent = currentTier !== 'phone' && currentMode === 'cascades' ? 'Warming radiance cascades & shaders…' : 'Warming shaders…';
  pack.syncEmitters(emitters, occluders, bounds);
  if (currentTier !== 'phone' && currentMode === 'cascades') {
    gpuCascades.update(renderer);
  }
  await renderer.compileAsync(scene, camera);
  if (currentTier !== 'phone' && currentMode === 'cascades') {
    gpuCascades.update(renderer);
  }
  renderer.render(scene, camera);
  const dev = (renderer.backend as { device?: { queue?: { onSubmittedWorkDone?: () => Promise<unknown> } } }).device;
  if (dev?.queue?.onSubmittedWorkDone) await dev.queue.onSubmittedWorkDone();
} catch (err) {
  console.warn('[live-light] warmup warning:', err);
} finally {
  if (loadingEl) {
    loadingEl.classList.add('hidden');
    setTimeout(() => loadingEl.remove(), 300);
  }
}

let frames = 0;
let lastMs = measuring ? 0 : performance.now();
let avgMs = 16.6;
function loop(ms: number): void {
  const now = measuring ? ms : performance.now();
  const dt = Math.min(0.1, (now - lastMs) / 1000);
  const frameMs = now - lastMs;
  lastMs = now;
  avgMs = avgMs * 0.9 + frameMs * 0.1;

  // Animate fire barrel flames, rising embers, smoke & live flickering GPU radiance!
  const t = now * 0.001;
  if (fireGroup) {
    const fFlick = 0.88 + Math.sin(t * 17.3) * 0.14 + Math.sin(t * 31.7) * 0.09;
    for (const e of emitters) if (e.id.includes('fire')) e.power = fFlick;
    fireGroup.flames.forEach((f, i) => {
      const s = 0.88 + Math.sin(t * (14 + i * 3.1) + i) * 0.24;
      f.scale.set(0.9 + Math.sin(t * 9 + i) * 0.12, s, 0.9 + Math.cos(t * 11 + i) * 0.12);
      f.rotation.z = Math.sin(t * 7.5 + i * 1.4) * 0.18;
    });
    for (const em of fireGroup.embers) {
      const ph = (t * em.speed + em.phase) % 1;
      em.mesh.position.set(
        Math.cos(t * 3.2 + em.phase * 7) * em.r * (1 + ph),
        0.95 + ph * 2.1,
        Math.sin(t * 2.7 + em.phase * 5) * em.r * (1 + ph),
      );
      em.mesh.scale.setScalar(1 - ph * 0.7);
    }
    fireGroup.smoke.forEach((sm, i) => {
      const ph = (t * 0.35 + i * 0.25) % 1;
      sm.position.set(Math.sin(t * 0.8 + i) * 0.25, 1.85 + ph * 2.2, Math.cos(t * 0.6 + i) * 0.15);
      sm.scale.setScalar(0.8 + ph * 1.4);
    });
  }
  if (policeStrobe) {
    const redOn = Math.floor(t * 5) % 2 === 0;
    (policeStrobe.red.material as THREE.MeshBasicMaterial).color.setRGB(redOn ? 4.8 : 0.3, 0.15, 0.12);
    (policeStrobe.blue.material as THREE.MeshBasicMaterial).color.setRGB(0.12, redOn ? 0.2 : 0.75, redOn ? 0.5 : 4.8);
  }

  pack.frameSeed.value = frames % 997;
  pack.syncEmitters(emitters, occluders, bounds);

  // GPU Radiance Cascades bake runs completely on GPU (0.00 ms CPU solve loop!)
  if (currentTier !== 'phone' && currentMode === 'cascades') {
    gpuCascades.update(renderer);
  }

  controls.update();
  renderer.render(scene, camera);
  frames++;

  const modeLbl = currentTier === 'phone' ? 'direct (phone)' : currentMode === 'cascades' ? 'GPU cascades (28×112 RGBA16F)' : currentMode === 'restir' ? 'GPU RIS' : 'off';
  statsEl.textContent = `${currentScene} · ${currentTier} · ${modeLbl} · ${emitters.filter((e) => e.power > 0.01).length}/${emitters.length} emitters · ${lampShot ? 'LAMP OUT' : 'LAMP ON'} · ${avgMs.toFixed(1)} ms`;

  const w = window as unknown as Record<string, unknown>;
  w.__llFrames = frames;
  w.__llBenchGpu = async (mode: LiveLightMode, runs = 20) => {
    const dev = (renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } } }).device;
    const prevMode = currentMode;
    currentMode = mode;
    pack.setMode(mode);
    // Warm up 2 frames
    if (mode === 'cascades') gpuCascades.update(renderer);
    renderer.render(scene, camera);
    if (dev) await dev.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      if (mode === 'cascades') gpuCascades.update(renderer);
      renderer.render(scene, camera);
    }
    if (dev) await dev.queue.onSubmittedWorkDone();
    const totalMs = (performance.now() - t0) / runs;
    let bakeOnlyMs = 0;
    if (mode === 'cascades') {
      const tb0 = performance.now();
      for (let i = 0; i < runs; i++) gpuCascades.update(renderer);
      if (dev) await dev.queue.onSubmittedWorkDone();
      bakeOnlyMs = (performance.now() - tb0) / runs;
    }
    currentMode = prevMode;
    pack.setMode(prevMode);
    return { mode, ms: Number(totalMs.toFixed(3)), bakeOnlyMs: Number(bakeOnlyMs.toFixed(3)) };
  };
  w.__llSet = (cfg: { scene?: LiveLightSceneKind; mode?: LiveLightMode; tier?: LiveLightTier; shot?: boolean; cam?: [number, number, number]; target?: [number, number, number] }) => {
    let needRebuild = false;
    if (cfg.scene && cfg.scene !== currentScene) { currentScene = cfg.scene; needRebuild = true; }
    if (cfg.tier && cfg.tier !== currentTier) { currentTier = cfg.tier; needRebuild = true; }
    if (cfg.mode) currentMode = cfg.mode;
    if (typeof cfg.shot === 'boolean') {
      lampShot = cfg.shot;
      for (const e of emitters) if (e.shootable) e.power = lampShot ? 0 : 1;
      for (const m of shootableMeshes) m.visible = !lampShot;
    }
    syncUI();
    if (needRebuild) rebuildScene();
    else { applyTier(); pack.syncEmitters(emitters, occluders, bounds); if (currentTier !== 'phone' && currentMode === 'cascades') gpuCascades.update(renderer); }
    if (cfg.cam) camera.position.set(...cfg.cam);
    if (cfg.target) controls.target.set(...cfg.target);
    controls.update();
  };
  void dt;
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
