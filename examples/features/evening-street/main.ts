/**
 * Job 170 — Relit Walkable Evening Street Combining Jobs 154–158 (`examples/features/evening-street/`).
 *
 * Brings all five systems into ONE cohesive historic city block built from real engine pieces:
 *   - **154 Weathering:** unified world-meter `225×75 mm` running-bond brick (`1.80×1.20 m` tile)
 *     matching `feat/buildings-4` (`district.ts` `hour = 21`), rain streaks, damp moss, rust & dust.
 *   - **155 Deep Surfaces:** damp cool-slate staggered granite street setts (`cobbles`) + matched dusk
 *     recessed brick pilaster POM at zero extra triangles.
 *   - **156 Portals & Mirrors:** live `PortalSystem` gilded street mirror reflecting the warmly lit
 *     `HARBOR BAR` & sedan + live twilight coastal terrace doorway portal (with backing wall hidden
 *     during the mirror pass and WebGPU RT Y-orientation corrected).
 *   - **157 Optical Glass:** enclosed warm `HARBOR BAR` room (walnut bar-back, 3 backlit wooden shelves,
 *     21 emerald/amber Beer-Lambert bottles, pendant lamps, brass stools) seen through front leaded plate
 *     glass with **real screen-space refraction (`refractRT`)** on Medium/High/Ultra (single-pass Fresnel
 *     Beer-Lambert glass on Phone to stay well inside the mobile draw budget!).
 *   - **158 Film Camera:** `cameraOptics` post pass with subtle `kodak_500t` grain (`0.009`), neutral
 *     warm-charcoal shadows, and zero letterbox bars.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  clamp, dot, float, Fn, fract, mix, normalize, pass, positionLocal, positionWorld,
  pow, screenUV, sin, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { inSteps } from '../../../src/core/steps';
import { applyColourSpaceAndWb, kelvinWhiteBalanceGain } from '../../../src/webgpu/post/cameraOptics';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { apartment } from '../../../src/experimental/buildings/city';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { buildVehicle, type CloseMaterialRole, type VehicleMeshArrays } from '../../../src/experimental/vehicles';
import { computeWeatheringProfile, createWeatheringUniforms, makeWeatheredMaterial } from '../../../src/experimental/weathering';
import { createDeepSurfaceTextures, createDeepSurfaceUniforms, makeDeepSurfaceMaterial } from '../../../src/experimental/deepSurfaces';
import { PortalSystem } from '../../../src/experimental/portals';
import { createOpticalGlassUniforms, makeOpticalGlassMaterial } from '../../../src/experimental/glass';
import { FILM_STOCKS, type FilmStockId } from '../../../src/experimental/filmCamera';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type QualityTier = 'phone' | 'medium' | 'high' | 'ultra';

const params = new URLSearchParams(location.search);
let tier: QualityTier = (['phone', 'medium', 'high', 'ultra'].includes(params.get('tier') || '')
  ? params.get('tier')
  : Math.min(window.innerWidth, window.innerHeight) <= 520 ? 'phone' : 'high') as QualityTier;
let stockId: FilmStockId = (params.get('stock') === 'plain' || params.get('stock') === 'news_eng')
  ? (params.get('stock') as FilmStockId)
  : 'kodak_500t';
let ageYears = params.has('age') ? Number(params.get('age')) : 38;
const startView = params.get('view') || 'street';

const isPhoneTier = () => tier === 'phone';
const wSize = () => (isPhoneTier() ? 390 : window.innerWidth);
const hSize = () => (isPhoneTier() ? 844 : window.innerHeight);

// Exact world-meter brick module matching `src/experimental/buildings/district.ts` (`225 × 75 mm`).
const BRICK_TILE_W = 1.80; // 8 bricks × 0.225 m
const BRICK_TILE_H = 1.20; // 16 courses × 0.075 m

function makeBoxWorldUv(w: number, h: number, d: number, tileW: number, tileH: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    if (nx > 0.5) uvAttr.setXY(i, (pz + d * 0.5) / tileW, (py + h * 0.5) / tileH);
    else if (ny > 0.5) uvAttr.setXY(i, (px + w * 0.5) / tileW, (pz + d * 0.5) / tileH);
    else uvAttr.setXY(i, (px + w * 0.5) / tileW, (py + h * 0.5) / tileH);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function flipPlaneUv(geo: THREE.PlaneGeometry, flipX: boolean, flipY: boolean): THREE.PlaneGeometry {
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    const u = flipX ? 1 - uvAttr.getX(i) : uvAttr.getX(i);
    const v = flipY ? 1 - uvAttr.getY(i) : uvAttr.getY(i);
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function mergeStatic(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  });
  const merged = mergeGeometries(norm, false);
  norm.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  if (!merged) throw new Error('Failed to merge static geometries');
  return merged;
}

function placeGeo(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
}

const renderer = new THREE.WebGPURenderer({ antialias: !isPhoneTier(), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping; // Managed by `cameraOptics` post pass!
renderer.info.autoReset = false;
renderer.shadowMap.enabled = tier === 'high' || tier === 'ultra';
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setPixelRatio(tier === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2.0) : tier === 'high' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0);
renderer.setSize(wSize(), hSize(), !isPhoneTier());
await renderer.init();
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c101a);
scene.fog = new THREE.FogExp2(0x12151f, 0.015);

const camera = new THREE.PerspectiveCamera(46, wSize() / hSize(), 0.15, 220);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;

const VIEWS: Record<string, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  street: { pos: [1.6, 2.25, 14.2], tgt: [-1.2, 3.0, -8.0] },
  bar: { pos: [-4.4, 1.80, -1.6], tgt: [-12.6, 1.85, -5.2] },
  brick: { pos: [-3.8, 1.45, 3.6], tgt: [-8.6, 1.25, 0.4] },
  mirror: { pos: [1.8, 1.85, 0.2], tgt: [9.5, 1.85, -1.6] },
};
const setView = (name: string) => {
  const v = VIEWS[name] ?? VIEWS.street;
  camera.position.set(...v.pos);
  controls.target.set(...v.tgt);
  controls.update();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.view === name));
};
setView(startView);

// ---- Panel collapse helper (auto-collapse under `?still=1` or narrow phone screens; `?hud=1` keeps open) ----
const panelEl = document.getElementById('panel')!;
const panelToggle = document.getElementById('panelToggle')!;
const setCollapsed = (c: boolean) => {
  panelEl.classList.toggle('collapsed', c);
  panelToggle.textContent = c ? 'Show' : 'Hide';
};
panelToggle.onclick = () => setCollapsed(!panelEl.classList.contains('collapsed'));
if ((params.get('still') === '1' || isPhoneTier()) && params.get('hud') !== '1') setCollapsed(true);

// ---- Cool deep-indigo dusk sky dome (matches Job 161's evening palette) ----
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
(skyMat as N).colorNode = Fn(() => {
  const d: N = normalize(positionLocal);
  const h: N = clamp(d.y, float(0.0), float(1.0));
  const hor: N = vec3(0.16, 0.14, 0.24);
  const mid: N = vec3(0.045, 0.070, 0.14);
  const zen: N = vec3(0.015, 0.022, 0.048);
  return mix(mix(hor, mid, smoothstep(float(0.0), float(0.24), h)), zen, pow(h, float(0.55)));
})() as N;
const skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 14), skyMat);
scene.add(skyDomeMesh);

// Balanced evening PMREM env so clearcoat paint & racing-green trim gleam softly without clipping
const pmrem = new THREE.PMREMGenerator(renderer);
const envSc = new THREE.Scene();
envSc.background = new THREE.Color(0x161f30);
const eWarm = new THREE.Mesh(new THREE.BoxGeometry(6, 2, 1), new THREE.MeshBasicMaterial({ color: 0x84582e }));
eWarm.position.set(-12, 6, -8); eWarm.lookAt(0, 0, 0);
const eSky = new THREE.Mesh(new THREE.SphereGeometry(20, 12, 8), new THREE.MeshBasicMaterial({ color: 0x1d293b, side: THREE.BackSide }));
const eGlow = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 1), new THREE.MeshBasicMaterial({ color: 0x453b52 }));
eGlow.position.set(0, 3, -18);
envSc.add(eSky, eWarm, eGlow);
scene.environment = pmrem.fromScene(envSc, 0.06).texture;
pmrem.dispose();

// ---- Job 161 dusk lighting: cool indigo ambient fill + warm amber sodium lamps & pub windows leading the frame ----
const hemi = new THREE.HemisphereLight(0x5c739e, 0x1e2028, 0.68);
const keyMoon = new THREE.DirectionalLight(0x8fa6cc, 0.38);
keyMoon.position.set(18, 28, 22);
scene.add(hemi, keyMoon);

const streetLightCoords: [number, number][] = [[-5.6, 5.5], [5.6, 3.0], [-5.6, -12.5], [5.6, -14.0]];
for (let i = 0; i < streetLightCoords.length; i++) {
  const [lx, lz] = streetLightCoords[i];
  const pl = new THREE.PointLight(0xffa642, i < 2 ? 46 : 38, 22, 1.65);
  pl.position.set(lx + (lx < 0 ? 1.4 : -1.4), 5.3, lz);
  scene.add(pl);
}

// Warm golden interior pub lights + subtle doorway spill washing the emerald plinth & reflecting in the mirror!
const barLight1 = new THREE.PointLight(0xffa440, 28, 13, 1.5);
barLight1.position.set(-12.4, 3.0, -6.5);
const barLight2 = new THREE.PointLight(0xffb458, 20, 11, 1.5);
barLight2.position.set(-14.2, 2.5, -3.5);
const barPorchFill = new THREE.PointLight(0xffb45c, 8, 9, 1.7);
barPorchFill.position.set(-7.6, 2.5, -4.6);
scene.add(barLight1, barLight2, barPorchFill);

// ---- Shared procedural textures (exact `225×75 mm` modular running-bond bricks matching `district.ts`!) ----
function makeSmallBrickTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#625d58'; g.fillRect(0, 0, 512, 512); // muted dusk lime mortar matching deepSurfaces brick & district!
  let s = 3011;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  const rows = 16, cols = 8;
  const bh = 512 / rows, bw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = rn();
      const red = Math.round(98 + shade * 28);
      const grn = Math.round(52 + shade * 15);
      const blu = Math.round(47 + shade * 13);
      g.fillStyle = `rgb(${red},${grn},${blu})`;
      g.fillRect(col * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      if (rn() > 0.72) {
        g.fillStyle = 'rgba(26,22,24,0.22)';
        g.fillRect(col * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeWindowTex(lit: boolean, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 224;
  const g = c.getContext('2d')!;
  let s = seed >>> 0;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  if (lit) {
    const gr = g.createLinearGradient(0, 0, 0, 224);
    gr.addColorStop(0.0, '#1e1614');
    gr.addColorStop(0.28, '#8a5526');
    gr.addColorStop(0.62, '#ffc973');
    gr.addColorStop(0.88, '#c87e36');
    gr.addColorStop(1.0, '#301d12');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 224);
    const lamp = g.createRadialGradient(54 + rn() * 24, 118, 6, 64, 118, 56);
    lamp.addColorStop(0.0, 'rgba(255,244,205,0.92)');
    lamp.addColorStop(0.45, 'rgba(255,190,105,0.38)');
    lamp.addColorStop(1.0, 'rgba(40,22,12,0.0)');
    g.fillStyle = lamp; g.fillRect(0, 0, 128, 224);
    g.fillStyle = 'rgba(42,26,18,0.62)';
    g.fillRect(0, 0, 22 + rn() * 8, 224);
    g.fillRect(102 - rn() * 8, 0, 30, 224);
    g.fillStyle = 'rgba(28,18,12,0.35)';
    for (let y = 10; y < 74; y += 9) g.fillRect(16, y, 96, 3);
  } else {
    const gr = g.createLinearGradient(0, 0, 0, 224);
    gr.addColorStop(0.0, '#1f2e48');
    gr.addColorStop(0.55, '#0f1624');
    gr.addColorStop(1.0, '#070a12');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 224);
    g.fillStyle = 'rgba(110,145,195,0.14)';
    g.beginPath(); g.moveTo(14, 0); g.lineTo(54, 0); g.lineTo(0, 120); g.lineTo(0, 60); g.closePath(); g.fill();
  }
  g.fillStyle = '#181a1f';
  g.fillRect(0, 108, 128, 8);
  g.fillRect(61, 0, 6, 224);
  g.strokeStyle = '#181a1f'; g.lineWidth = 8; g.strokeRect(2, 2, 124, 220);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSidewalkTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5c5b58'; g.fillRect(0, 0, 256, 256);
  let s = 8821;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const v = Math.round(92 + rn() * 18);
    g.fillStyle = `rgb(${v},${v - 1},${v - 3})`;
    g.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
  }
  for (let i = 0; i < 2000; i++) {
    g.fillStyle = rn() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(18,16,14,0.09)';
    g.fillRect(rn() * 256, rn() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 26);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSignTex(text: string, bg: string, fg: string, trim: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = trim; g.lineWidth = 8; g.strokeRect(10, 10, 492, 108);
  g.fillStyle = fg; g.font = 'bold 58px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeLightPoolTex(inner: string, mid: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(128, 128, 8, 128, 128, 124);
  gr.addColorStop(0.0, inner);
  gr.addColorStop(0.45, mid);
  gr.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Job 154 Weathering + Job 155 Deep Surfaces uniforms ----
const weatherPack = createWeatheringUniforms();
weatherPack.applyProfile(computeWeatheringProfile(ageYears, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));

const deepU = createDeepSurfaceUniforms(tier === 'phone' ? 'shade' : 'pom', 0.042);
deepU.uSunDir.value.set(0.35, 0.52, 0.78).normalize();
const cobblePack = createDeepSurfaceTextures('cobbles', 256);
const brickDeepPack = createDeepSurfaceTextures('brick', 256);

// ---- 1. DAMP SLATE GRANITE SETTS (calm contrast, warm streetlamp & headlight pools!) ----
const roadMat = makeDeepSurfaceMaterial(cobblePack, deepU, {
  repeat: [6, 24],
  depthScale: 0.020,
  tint: [0.46, 0.48, 0.55],
  ambient: [0.22, 0.25, 0.34],
  sunColor: [0.34, 0.31, 0.30],
  aoStrength: 0.26,
  selfShadowStrength: 0.32,
  specGain: 0.62,
});
const road = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 56), roadMat);
road.rotation.x = -Math.PI * 0.5;
road.position.set(0, 0.0, -3);
road.receiveShadow = true;
scene.add(road);

// Subtle feathered warm amber streetlamp & pub spill pools on the damp granite roadway (merged 1 draw!)
const poolMat = new THREE.MeshBasicMaterial({
  map: makeLightPoolTex('rgba(255,176,84,0.42)', 'rgba(220,122,42,0.16)'),
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});
const poolGeos: THREE.BufferGeometry[] = [];
for (const [lx, lz] of streetLightCoords) {
  poolGeos.push(placeGeo(new THREE.PlaneGeometry(8.5, 8.5), lx + (lx < 0 ? 1.6 : -1.6), 0.016, lz, -Math.PI * 0.5));
}
poolGeos.push(placeGeo(new THREE.PlaneGeometry(9.0, 12.0), -6.2, 0.018, -5.0, -Math.PI * 0.5));
// Warm low-beam headlight throw ahead of the parked sedan
poolGeos.push(placeGeo(new THREE.PlaneGeometry(4.2, 7.6), -3.2, 0.018, 2.2, -Math.PI * 0.5));
scene.add(new THREE.Mesh(mergeStatic(poolGeos), poolMat));

// Wet puddle reflection patch outside the bar curb
const puddle = new THREE.Mesh(
  new THREE.CircleGeometry(1.75, 20),
  new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.08, metalness: 0.52, transparent: true, opacity: 0.55 }),
);
puddle.rotation.x = -Math.PI * 0.5;
puddle.scale.set(1.3, 0.72, 1);
puddle.position.set(-4.0, 0.020, -3.5);
scene.add(puddle);

// Crosswalk stripes merged (1 draw!)
const stripeGeos: THREE.BufferGeometry[] = [];
for (let i = -4; i <= 4; i++) stripeGeos.push(placeGeo(new THREE.BoxGeometry(0.58, 0.02, 2.4), i * 1.15, 0.012, -17.5));
scene.add(new THREE.Mesh(mergeStatic(stripeGeos), new THREE.MeshStandardMaterial({ color: 0x9b958a, roughness: 0.85 })));

// Sidewalks & curbs merged (2 draws!)
const walkMat = new THREE.MeshStandardMaterial({ map: makeSidewalkTex(), roughness: 0.80 });
const curbMat = makeWeatheredMaterial(weatherPack, { recipeId: 'granite', color: 0x8a857c, groundY: 0.0, phone: isPhoneTier() });
const swGeos: THREE.BufferGeometry[] = [], curbGeos: THREE.BufferGeometry[] = [];
for (const side of [-1, 1]) {
  swGeos.push(placeGeo(new THREE.BoxGeometry(4.4, 0.16, 56), side * 7.7, 0.08, -3));
  curbGeos.push(placeGeo(new THREE.BoxGeometry(0.24, 0.18, 56), side * 5.5, 0.09, -3));
}
// Street planter curbs merged into curbGeos!
const treeDefs: [number, number, 'oak' | 'maple'][] = [[-7.6, 5.2, 'oak'], [7.2, -9.2, 'maple'], [-7.9, -15.2, 'oak']];
for (const [tx, tz] of treeDefs) curbGeos.push(placeGeo(new THREE.BoxGeometry(1.7, 0.34, 1.7), tx, 0.24, tz));
const swMesh = new THREE.Mesh(mergeStatic(swGeos), walkMat);
swMesh.receiveShadow = true;
scene.add(swMesh, new THREE.Mesh(mergeStatic(curbGeos), curbMat));

// Vintage streetlamp posts & warm glowing globes merged (2 draws!)
const ironMat = makeWeatheredMaterial(weatherPack, { recipeId: 'steel', color: 0x262a32, rustBandY: 0.4, roughnessOverride: 0.48, phone: isPhoneTier() });
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.75, 0.92) });
const lampIronGeos: THREE.BufferGeometry[] = [], lampBulbGeos: THREE.BufferGeometry[] = [];
for (const [lx, lz] of streetLightCoords) {
  lampIronGeos.push(
    placeGeo(new THREE.CylinderGeometry(0.065, 0.11, 5.4, 10), lx, 2.86, lz),
    placeGeo(new THREE.BoxGeometry(1.6, 0.09, 0.09), lx + (lx < 0 ? 0.72 : -0.72), 5.5, lz),
    placeGeo(new THREE.ConeGeometry(0.32, 0.22, 10), lx + (lx < 0 ? 1.42 : -1.42), 5.42, lz),
  );
  lampBulbGeos.push(placeGeo(new THREE.SphereGeometry(0.16, 10, 8), lx + (lx < 0 ? 1.42 : -1.42), 5.26, lz));
}

// ---- 2. LEFT BLOCK: ENCLOSED `HARBOR BAR` + REFRACTING GLASS (157) + UNIFIED `225×75 mm` BRICK ----
const smallBrickTex = makeSmallBrickTex();
const weatheredBrickMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'brick',
  map: smallBrickTex,
  color: 0xffffff,
  groundY: 0.16,
  dripLineY: 8.6,
  rustBandY: 4.3,
  susceptibility: { mossGain: 0.24 },
  phone: isPhoneTier(),
});
const darkTimberMat = makeWeatheredMaterial(weatherPack, {
  recipeId: 'wood_painted',
  color: 0x1f4936, // rich British racing-green pub wainscoting
  groundY: 0.16,
  rustBandY: 0.2,
  roughnessOverride: 0.50,
  susceptibility: { mossGain: 0.20 },
  phone: isPhoneTier(),
});
const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a84c, metalness: 0.85, roughness: 0.28 });

// Real enclosed HARBOR BAR room (`x = -16.2..-9.6, z = -11.5..+1.5, y = 0.16..4.16`)
const barFloor = new THREE.Mesh(
  new THREE.BoxGeometry(6.8, 0.16, 13.0),
  new THREE.MeshStandardMaterial({ color: 0x523722, roughness: 0.60 }),
);
barFloor.position.set(-12.9, 0.08, -5.0);
const barCeil = new THREE.Mesh(
  new THREE.BoxGeometry(6.8, 0.2, 13.0),
  new THREE.MeshStandardMaterial({ color: 0x2e2117, roughness: 0.90 }),
);
barCeil.position.set(-12.9, 4.18, -5.0);
const barBackWall = new THREE.Mesh(
  makeBoxWorldUv(0.28, 4.2, 13.0, BRICK_TILE_W, BRICK_TILE_H),
  new THREE.MeshStandardMaterial({ map: smallBrickTex, color: 0x9c7258, roughness: 0.86 }),
);
barBackWall.position.set(-16.1, 2.2, -5.0);
const barWallGeos = [
  placeGeo(makeBoxWorldUv(6.8, 4.2, 0.28, BRICK_TILE_W, BRICK_TILE_H), -12.9, 2.2, -11.4),
  placeGeo(makeBoxWorldUv(6.8, 4.2, 0.28, BRICK_TILE_W, BRICK_TILE_H), -12.9, 2.2, 1.4),
  placeGeo(makeBoxWorldUv(0.45, 8.2, 13.0, BRICK_TILE_W, BRICK_TILE_H), -9.75, 8.3, -5.0),
];
scene.add(barFloor, barCeil, barBackWall);

// Walnut bar counter, brass footrail, dark paneled back-bar & 3 wooden shelves with warm LED strips!
const walnutMat = new THREE.MeshStandardMaterial({ color: 0x62391f, roughness: 0.36 });
const woodGeos: THREE.BufferGeometry[] = [
  placeGeo(new THREE.BoxGeometry(1.15, 1.08, 9.2), -13.1, 0.70, -5.0), // counter
  placeGeo(new THREE.BoxGeometry(0.16, 2.5, 8.9), -15.86, 2.05, -5.0), // dark walnut back-bar panel
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 1.32, -5.0), // lower shelf
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 1.92, -5.0), // mid shelf
  placeGeo(new THREE.BoxGeometry(0.42, 0.06, 8.6), -15.62, 2.52, -5.0), // top shelf
];
scene.add(new THREE.Mesh(mergeStatic(woodGeos), walnutMat));
const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.09, 9.4), new THREE.MeshStandardMaterial({ color: 0x3f2314, roughness: 0.20, metalness: 0.10 }));
barTop.position.set(-13.05, 1.28, -5.0);
const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 9.0, 8), brassMat);
footRail.rotation.x = Math.PI * 0.5;
footRail.position.set(-12.35, 0.34, -5.0);
scene.add(barTop, footRail);

// Thin warm under-shelf amber strips (NOT a giant glowing flat beige slab!)
const shelfStripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.88, 0.34) });
const shelfStripGeos = [1.86, 2.46, 3.06].map((sy) => placeGeo(new THREE.BoxGeometry(0.05, 0.035, 8.4), -15.72, sy, -5.0));
scene.add(new THREE.Mesh(mergeStatic(shelfStripGeos), shelfStripMat));

// Warm pendant lamps + bar stools merged cleanly!
const pendantShadeMat = new THREE.MeshStandardMaterial({ color: 0x2b5a3d, roughness: 0.38, side: THREE.DoubleSide });
const pendantGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.55, 0.82) });
const stoolSeatMat = new THREE.MeshStandardMaterial({ color: 0x82281e, roughness: 0.62 });
const shadeGeos: THREE.BufferGeometry[] = [], bulbGeos: THREE.BufferGeometry[] = [], seatGeos: THREE.BufferGeometry[] = [];
for (const pz of [-8.2, -5.0, -1.8]) {
  lampIronGeos.push(
    placeGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.25, 6), -12.7, 3.55, pz),
    placeGeo(new THREE.CylinderGeometry(0.04, 0.07, 0.76, 8), -11.85, 0.54, pz),
  );
  shadeGeos.push(placeGeo(new THREE.ConeGeometry(0.28, 0.24, 10, 1, true), -12.7, 2.86, pz));
  bulbGeos.push(placeGeo(new THREE.SphereGeometry(0.11, 10, 8), -12.7, 2.74, pz));
  seatGeos.push(placeGeo(new THREE.CylinderGeometry(0.22, 0.21, 0.08, 12), -11.85, 0.96, pz));
}
scene.add(new THREE.Mesh(mergeStatic(shadeGeos), pendantShadeMat));
scene.add(new THREE.Mesh(mergeStatic(bulbGeos), pendantGlowMat));
scene.add(new THREE.Mesh(mergeStatic(seatGeos), stoolSeatMat));

// 21 Beer-Lambert glass bottles standing cleanly ON the three walnut shelves!
const glassU = createOpticalGlassUniforms();
glassU.uSunDir.value.set(0.45, 0.42, 0.78).normalize();
const sodaBottleMat = makeOpticalGlassMaterial('clear_soda', glassU, { thickness: 1.5, isDoubleSide: true, dispersionGain: 0.25 });
const amberBottleMat = makeOpticalGlassMaterial('amber_bottle', glassU, { thickness: 1.4, isDoubleSide: true, dispersionGain: 0.25 });
const sodaBotGeos: THREE.BufferGeometry[] = [], amberBotGeos: THREE.BufferGeometry[] = [];
for (let shelf = 0; shelf < 3; shelf++) {
  const sy = 1.35 + shelf * 0.60 + 0.19;
  for (let i = 0; i < 7; i++) {
    const bz = -8.4 + i * 1.1 + shelf * 0.22;
    const g = placeGeo(new THREE.CylinderGeometry(0.055, 0.072, 0.38, 10), -15.56, sy, bz);
    if ((shelf + i) % 2 === 0) amberBotGeos.push(g);
    else sodaBotGeos.push(g);
  }
}
scene.add(new THREE.Mesh(mergeStatic(amberBotGeos), amberBottleMat));
scene.add(new THREE.Mesh(mergeStatic(sodaBotGeos), sodaBottleMat));

// Front facade timber framing, window frames & cornice merged!
const timberGeos: THREE.BufferGeometry[] = [
  placeGeo(new THREE.BoxGeometry(0.42, 0.92, 12.8), -9.65, 0.62, -5.0), // barBasePlinth
  placeGeo(new THREE.BoxGeometry(0.48, 0.78, 13.0), -9.60, 4.18, -5.0), // barFascia
  placeGeo(new THREE.BoxGeometry(0.10, 3.04, 2.12), 9.49, 1.65, 1.6), // dFrame
];
for (const [pz, pw] of [[-7.8, 5.1], [-2.0, 4.4]] as [number, number][]) {
  timberGeos.push(placeGeo(new THREE.BoxGeometry(0.06, 0.06, pw), -9.47, 2.45, pz)); // mullions
}
lampIronGeos.push(placeGeo(new THREE.BoxGeometry(0.75, 0.34, 13.2), -9.42, 12.45, -5.0)); // cornice

// Illuminated `HARBOR BAR` sign above storefront
const barSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.72, 4.4),
  new THREE.MeshBasicMaterial({ map: makeSignTex('HARBOR BAR', '#18362a', '#ffe3a6', '#d0a24b') }),
);
barSign.position.set(-9.32, 4.18, -5.0);
scene.add(barSign);

// Recessed POM `16×8` brick pilaster & piers matching EXACT dusk brick tone & scale (`1.80 × 1.20 m`)!
const pilasterOpts = {
  depthScale: 0.026,
  tint: [0.38, 0.36, 0.38] as [number, number, number],
  ambient: [0.22, 0.22, 0.26] as [number, number, number],
  sunColor: [0.42, 0.34, 0.28] as [number, number, number],
  aoStrength: 0.30,
  selfShadowStrength: 0.40,
  specGain: 0.12,
};
const pilasterMat = makeDeepSurfaceMaterial(brickDeepPack, deepU, { repeat: [1, 1], ...pilasterOpts });
const pilasterGeos = [
  placeGeo(makeBoxWorldUv(0.48, 4.1, 1.45, BRICK_TILE_W, BRICK_TILE_H), -9.50, 2.2, 0.72),
  placeGeo(makeBoxWorldUv(0.46, 4.1, 0.9, BRICK_TILE_W, BRICK_TILE_H), -9.60, 2.2, -10.8),
  placeGeo(makeBoxWorldUv(0.46, 4.1, 0.9, BRICK_TILE_W, BRICK_TILE_H), -9.60, 2.2, -4.8),
];
scene.add(new THREE.Mesh(mergeStatic(pilasterGeos), pilasterMat));

// Lived-in upstairs apartment windows (curtains, blinds, warm tungsten lamps, dark dusk panes)
const winLitMatA = new THREE.MeshBasicMaterial({ map: makeWindowTex(true, 101), color: new THREE.Color(1.38, 1.24, 1.06) });
const winLitMatB = new THREE.MeshBasicMaterial({ map: makeWindowTex(true, 207), color: new THREE.Color(1.18, 1.08, 0.92) });
const winDarkMat = new THREE.MeshStandardMaterial({ map: makeWindowTex(false, 309), roughness: 0.14, metalness: 0.5 });
const sillGeos: THREE.BufferGeometry[] = [], wAGeos: THREE.BufferGeometry[] = [], wBGeos: THREE.BufferGeometry[] = [], wDGeos: THREE.BufferGeometry[] = [];
for (const wy of [6.3, 9.6]) {
  for (const wz of [-8.8, -6.2, -3.6, -1.0]) {
    timberGeos.push(placeGeo(new THREE.BoxGeometry(0.16, 2.05, 1.25), -9.48, wy, wz));
    sillGeos.push(placeGeo(new THREE.BoxGeometry(0.28, 0.14, 1.42), -9.40, wy - 1.04, wz));
    const pane = placeGeo(new THREE.BoxGeometry(0.18, 1.72, 0.96), -9.44, wy, wz);
    const key = Math.abs(Math.round(wy * 10 + wz));
    if (key % 3 === 0) wDGeos.push(pane);
    else if (key % 2 === 0) wAGeos.push(pane);
    else wBGeos.push(pane);
  }
}
scene.add(new THREE.Mesh(mergeStatic(sillGeos), curbMat));
scene.add(new THREE.Mesh(mergeStatic(wAGeos), winLitMatA));
scene.add(new THREE.Mesh(mergeStatic(wBGeos), winLitMatB));
scene.add(new THREE.Mesh(mergeStatic(wDGeos), winDarkMat));

// **REAL SCREEN-SPACE REFRACTING `HARBOR BAR` FRONT GLASS (`refractRT` on Medium/High/Ultra, Beer-Lambert Fresnel on Phone!)**
let refractSize = tier === 'ultra' ? 1024 : tier === 'high' ? 640 : tier === 'medium' ? 512 : 256;
const refractRT = new THREE.RenderTarget(refractSize, refractSize, {
  depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
});
const barGlassMatRefract = makeOpticalGlassMaterial('clear_soda', glassU, {
  thickness: 1.45,
  isDoubleSide: true,
  refractTex: refractRT.texture,
  refractStrength: 0.0042,
  refractChroma: 0.0009,
  dispersionGain: 0.10, // eliminate grazing magenta wash on flat architectural window panes
});
const barGlassMatPhone = makeOpticalGlassMaterial('clear_soda', glassU, {
  thickness: 1.2,
  isDoubleSide: true,
  dispersionGain: 0.10,
});
const barPanes: THREE.Mesh[] = [];
for (const [pz, pw] of [[-7.8, 5.1], [-2.0, 4.4]] as [number, number][]) {
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(pw, 2.86, 1, 1), isPhoneTier() ? barGlassMatPhone : barGlassMatRefract);
  pane.rotation.y = Math.PI * 0.5;
  pane.position.set(-9.50, 2.48, pz);
  scene.add(pane);
  barPanes.push(pane);
}

// ---- 3. REAL `feat/buildings-4` CONTEXT BLOCKS AT `hour = 21` (real dusk masonry + warm lit apartment windows!) ----
const contextDist = await inSteps(districtSteps([
  { building: apartment({ kind: 'brick', seed: 23, floors: 4, width: 13.0, depth: 11.0, bays: 5 }), x: -15.5, z: -18.5, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 19, floors: 3, width: 12.0, depth: 10.0, bays: 4 }), x: -14.8, z: 7.6, turn: Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 41, floors: 3, width: 14.0, depth: 11.0, bays: 5 }), x: 15.5, z: -12.0, turn: -Math.PI * 0.5 },
  { building: apartment({ kind: 'brick', seed: 77, floors: 3, width: 18.0, depth: 12.0, bays: 6 }), x: 0.0, z: -30.5, turn: 0 },
], 21, { shade: vec3(0.60, 0.62, 0.72) }));
contextDist.update(camera, 0);
scene.add(contextDist.mesh);

// Right sidewalk shopfront bay (world-meter brick UVs, zero stretching!)
const shopWall = new THREE.Mesh(makeBoxWorldUv(0.45, 4.8, 12.0, BRICK_TILE_W, BRICK_TILE_H), weatheredBrickMat);
shopWall.position.set(9.75, 2.55, -1.0);
const shopSign = new THREE.Mesh(
  new THREE.BoxGeometry(0.14, 0.65, 4.2),
  new THREE.MeshBasicMaterial({ map: makeSignTex('MIRROR & CO.', '#2b2433', '#f7e6c4', '#b8945e') }),
);
shopSign.position.set(9.35, 4.25, -3.6);
scene.add(shopWall, shopSign);

// Add main brick wall mesh (merged!) + timber/iron/bulb meshes
scene.add(new THREE.Mesh(mergeStatic(barWallGeos), weatheredBrickMat));
scene.add(new THREE.Mesh(mergeStatic(timberGeos), darkTimberMat));
scene.add(new THREE.Mesh(mergeStatic(lampIronGeos), ironMat));
scene.add(new THREE.Mesh(mergeStatic(lampBulbGeos), bulbMat));

// **Job 156 live `PortalSystem` (1) Gilded Street Mirror + (2) Twilight Coastal Doorway**
const portals = new PortalSystem(isPhoneTier() ? 'phone' : 'high');
const mirrorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
// Mirror needs BOTH U flip (left-right reflection) AND V flip (WebGPU RT top-down origin)!
const mirrorMesh = new THREE.Mesh(flipPlaneUv(new THREE.PlaneGeometry(2.45, 2.75), true, true), mirrorPlaneMat);
mirrorMesh.rotation.y = -Math.PI * 0.5;
mirrorMesh.position.set(9.41, 1.85, -3.8);
const mFrame = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.02, 2.76), brassMat);
mFrame.position.set(9.49, 1.85, -3.8);
scene.add(mFrame, mirrorMesh);

// Mini distant coastal terrace scene visible INSIDE the live portal doorway!
const portalScene = new THREE.Scene();
portalScene.background = new THREE.Color(0x162b4d);
const pSky = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 10), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, lights: false }));
(pSky.material as N).colorNode = Fn(() => mix(vec3(0.95, 0.54, 0.28), vec3(0.08, 0.16, 0.38), smoothstep(float(-1.0), float(12.0), positionWorld.y)))() as N;
const pDeck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0x7d6146, roughness: 0.72 }));
pDeck.position.set(0, 0, -4);
const pSea = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.MeshBasicMaterial({ color: 0x102845 }));
pSea.rotation.x = -Math.PI * 0.5; pSea.position.set(0, -0.35, -18);
const pMoonStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 24), new THREE.MeshBasicMaterial({ color: 0xf4c27c, transparent: true, opacity: 0.45 }));
pMoonStrip.rotation.x = -Math.PI * 0.5; pMoonStrip.position.set(-0.6, -0.32, -16);
const pRail = new THREE.Mesh(new THREE.BoxGeometry(10, 0.85, 0.16), new THREE.MeshStandardMaterial({ color: 0xd9cbb4, roughness: 0.65 }));
pRail.position.set(0, 0.55, -8.5);
const pLanternMat = new THREE.MeshBasicMaterial({ color: 0xffd184 });
for (const lx of [-2.6, 2.6]) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), new THREE.MeshStandardMaterial({ color: 0x242830 }));
  post.position.set(lx, 1.25, -8.5);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), pLanternMat);
  bulb.position.set(lx, 2.02, -8.5);
  portalScene.add(post, bulb);
}
const pSun = new THREE.Mesh(new THREE.CircleGeometry(1.6, 18), new THREE.MeshBasicMaterial({ color: 0xffc478 }));
pSun.position.set(-0.8, 2.4, -26);
portalScene.add(pSky, pDeck, pSea, pMoonStrip, pRail, pSun, new THREE.HemisphereLight(0xffcf9a, 0x182b48, 1.45));
const portalCam = new THREE.PerspectiveCamera(50, 1.8 / 2.75, 0.2, 60);
portalCam.position.set(0, 1.75, -0.8);
portalCam.lookAt(0, 1.35, -12);

const doorPlaneMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
// Flip V for WebGPU RenderTarget top-down coordinate convention so sky stays UP & deck stays DOWN!
const doorMesh = new THREE.Mesh(flipPlaneUv(new THREE.PlaneGeometry(1.82, 2.75), false, true), doorPlaneMat);
doorMesh.rotation.y = -Math.PI * 0.5;
doorMesh.position.set(9.41, 1.65, 1.6);
scene.add(doorMesh);

const reflectCam = new THREE.PerspectiveCamera(56, 1, 0.25, 120);

// ---- 4. HERO PARKED VEHICLES (`buildVehicle`, calmed evening materials so nose NEVER burns white!) ----
const CLOSE_MATS: Record<CloseMaterialRole, THREE.Material> = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0x35597d, metalness: 0.28, roughness: 0.36, clearcoat: 0.65, clearcoatRoughness: 0.16 }),
  secondary: new THREE.MeshPhysicalMaterial({ color: 0x263240, metalness: 0.22, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.20 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.72 }),
  black: new THREE.MeshStandardMaterial({ color: 0x101317, roughness: 0.85 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.76 }),
  under: new THREE.MeshStandardMaterial({ color: 0x0e1014, roughness: 0.94 }),
  satin: new THREE.MeshStandardMaterial({ color: 0x383f4a, metalness: 0.28, roughness: 0.52 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.78, roughness: 0.32 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.90 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x131519, roughness: 0.92 }),
  alloy: new THREE.MeshStandardMaterial({ color: 0x7e8792, metalness: 0.76, roughness: 0.34 }),
  alloydark: new THREE.MeshStandardMaterial({ color: 0x3a404a, metalness: 0.70, roughness: 0.38 }),
  disc: new THREE.MeshStandardMaterial({ color: 0x5c626c, metalness: 0.78, roughness: 0.40 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0x7d2222, metalness: 0.38, roughness: 0.45 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x16222c, roughness: 0.10, metalness: 0.1, clearcoat: 0.8, transparent: true, opacity: 0.80 }),
  glassdark: new THREE.MeshPhysicalMaterial({ color: 0x0d141c, roughness: 0.12, clearcoat: 0.8 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x6f7b8a, roughness: 0.18, transparent: true, opacity: 0.36 }),
  lensred: new THREE.MeshStandardMaterial({ color: 0x781418, roughness: 0.20 }),
  led: new THREE.MeshBasicMaterial({ color: 0x444c58 }),
  lowbeam: new THREE.MeshBasicMaterial({ color: 0xb8965c }),
  tail: new THREE.MeshBasicMaterial({ color: 0xc82418 }),
  amber: new THREE.MeshBasicMaterial({ color: 0xc97a16 }),
  reflector: new THREE.MeshStandardMaterial({ color: 0x8e2018, roughness: 0.26, metalness: 0.2 }),
  mirror: new THREE.MeshStandardMaterial({ color: 0x9aa2ae, metalness: 0.92, roughness: 0.10 }),
  plate: new THREE.MeshStandardMaterial({ color: 0x76746c, roughness: 0.85 }),
  interior: new THREE.MeshStandardMaterial({ color: 0x1a1818, roughness: 0.92 }),
};

function makeGeoFromArrays(a: VehicleMeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
  if (a.colors) g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
  g.setIndex(new THREE.BufferAttribute(a.indices, 1));
  return g;
}

const sedanGroup = new THREE.Group();
const sedanNearBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x35597d }, { lod: 'near' });
const sedanNearMesh = new THREE.Mesh(makeGeoFromArrays(sedanNearBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.34 }));
sedanNearMesh.castShadow = sedanNearMesh.receiveShadow = true;

const sedanCloseBuilt = buildVehicle('sedan', { seed: 12, paintHex: 0x35597d }, { lod: 'close' });
const sedanCloseSub = new THREE.Group();
if (sedanCloseBuilt.closeParts) {
  for (const [role, arr] of Object.entries(sedanCloseBuilt.closeParts)) {
    if (!arr) continue;
    const m = new THREE.Mesh(makeGeoFromArrays(arr), CLOSE_MATS[role as CloseMaterialRole]);
    m.castShadow = m.receiveShadow = true;
    sedanCloseSub.add(m);
  }
}
sedanGroup.add(sedanNearMesh, sedanCloseSub);
sedanGroup.position.set(-3.4, 0.0, -3.5);
scene.add(sedanGroup);

const suvBuilt = buildVehicle('suv', { seed: 28, paintHex: 0x45564d }, { lod: 'near' });
const suvMesh = new THREE.Mesh(makeGeoFromArrays(suvBuilt.combined), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.34 }));
suvMesh.position.set(3.4, 0.0, -11.5);
suvMesh.rotation.y = Math.PI;
scene.add(suvMesh);

const syncCarLod = () => {
  const useClose = tier === 'high' || tier === 'ultra';
  sedanCloseSub.visible = useClose;
  sedanNearMesh.visible = !useClose;
};
syncCarLod();

// ---- 5. REAL `hyperTrees` STREET PLANTERS (`oak`, `maple`) via canonical Job 167 `createHyperTreeMaterial`! ----
const treeLib = buildHyperTextureLibrary(256, 256);
const oakGeo = buildHyperSpeciesGeometry('oak', 0);
const mapleGeo = buildHyperSpeciesGeometry('maple', 0);
const treeMats = {
  oak: createHyperTreeMaterial('oak', treeLib, {
    sunDir: new THREE.Vector3(0.35, 0.55, 0.72).normalize(),
    sunColor: new THREE.Color(0xb8ccef),
    sssStrength: 0.85,
    aoFloor: 0.65,
  }),
  maple: createHyperTreeMaterial('maple', treeLib, {
    sunDir: new THREE.Vector3(0.35, 0.55, 0.72).normalize(),
    sunColor: new THREE.Color(0xb8ccef),
    sssStrength: 0.85,
    aoFloor: 0.65,
  }),
};
const treeMeshes: { m: THREE.Mesh; sp: 'oak' | 'maple' }[] = [];
const initTreeLod = tier === 'phone' ? 2 : tier === 'medium' ? 1 : 0;
for (const [tx, tz, sp] of treeDefs) {
  const tm = new THREE.Mesh(sp === 'oak' ? oakGeo.lod[initTreeLod] : mapleGeo.lod[initTreeLod], treeMats[sp].material);
  tm.position.set(tx, 0.28, tz);
  tm.scale.setScalar(0.72);
  scene.add(tm);
  treeMeshes.push({ m: tm, sp });
}

// ---- 6. `Job 158` FILM CAMERA POST (`cameraOptics.ts` — subtle grain, zero blue shadows, full bleed!) ----
const postProcessing = new THREE.PostProcessing(renderer);
const scenePass = pass(scene, camera);
const uContrast = uniform(FILM_STOCKS[stockId].contrast);
const uSat = uniform(FILM_STOCKS[stockId].saturation);
const uGrain = uniform(FILM_STOCKS[stockId].grain);
const uVig = uniform(FILM_STOCKS[stockId].vignette);
const uShadowT = uniform(new THREE.Vector3(...FILM_STOCKS[stockId].shadowTint));
const uHighT = uniform(new THREE.Vector3(...FILM_STOCKS[stockId].highlightTint));
const uWbGain = uniform(new THREE.Vector3(...kelvinWhiteBalanceGain(FILM_STOCKS[stockId].kelvin)));
const uTime = uniform(0);

const applyFilmStock = (id: FilmStockId) => {
  stockId = id;
  const s = FILM_STOCKS[id];
  uContrast.value = s.contrast;
  uSat.value = s.saturation;
  uGrain.value = s.grain;
  uVig.value = s.vignette;
  uShadowT.value.set(...s.shadowTint);
  uHighT.value.set(...s.highlightTint);
  kelvinWhiteBalanceGain(s.kelvin, uWbGain.value);
  document.querySelectorAll('#stocks button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.stock === id));
};
applyFilmStock(stockId);

postProcessing.outputNode = Fn(() => {
  const sUv: N = screenUV;
  const raw: N = scenePass.getTextureNode('output').rgb;
  const balanced: N = applyColourSpaceAndWb(raw.mul(float(0.95)), uWbGain, 2);
  const graded: N = balanced.sub(float(0.5)).mul(uContrast).add(float(0.5)).max(float(0.0));
  const luma: N = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  const satCol: N = mix(vec3(luma, luma, luma), graded, uSat);
  const tinted: N = satCol
    .add(uShadowT.mul(float(1.0).sub(smoothstep(float(0.0), float(0.45), luma))))
    .add(uHighT.mul(smoothstep(float(0.55), float(1.0), luma)));
  const gNoise: N = fract(sin(dot(sUv.mul(vec2(127.1, 311.7)).add(uTime.mul(13.7)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  const withGrain: N = clamp(tinted.add(gNoise.mul(uGrain)), float(0.0), float(1.0));
  const vd: N = sUv.sub(vec2(0.5, 0.5)).length();
  const vig: N = float(1.0).sub(smoothstep(float(0.48), float(0.98), vd).mul(uVig));
  return vec4(withGrain.mul(vig), 1.0);
})() as N;

// ---- Tier switcher & real cost telemetry ----
const syncTierButtons = () => {
  document.querySelectorAll('#tiers button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.tier === tier));
};
syncTierButtons();

const applyTier = (next: QualityTier) => {
  tier = next;
  const pr = tier === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2.0) : tier === 'high' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0;
  renderer.setPixelRatio(pr);
  renderer.setSize(wSize(), hSize(), !isPhoneTier());
  camera.aspect = wSize() / hSize();
  camera.updateProjectionMatrix();
  renderer.shadowMap.enabled = tier === 'high' || tier === 'ultra';
  deepU.setMode(tier === 'phone' ? 'shade' : 'pom');
  portals.setTier(tier === 'phone' ? 'phone' : 'high');
  const nextRefr = tier === 'ultra' ? 1024 : tier === 'high' ? 640 : tier === 'medium' ? 512 : 256;
  if (nextRefr !== refractSize) {
    refractSize = nextRefr;
    refractRT.setSize(refractSize, refractSize);
  }
  const treeLodIdx = tier === 'phone' ? 2 : tier === 'medium' ? 1 : 0;
  for (const tm of treeMeshes) tm.m.geometry = (tm.sp === 'oak' ? oakGeo : mapleGeo).lod[treeLodIdx];
  const paneMat = isPhoneTier() ? barGlassMatPhone : barGlassMatRefract;
  for (const p of barPanes) p.material = paneMat;
  syncCarLod();
  syncTierButtons();
};

// ---- Walkable WASD / Arrow controls ----
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
document.querySelectorAll('#views button').forEach((b) => ((b as HTMLElement).onclick = () => setView((b as HTMLElement).dataset.view!)));
document.querySelectorAll('#stocks button').forEach((b) => ((b as HTMLElement).onclick = () => applyFilmStock((b as HTMLElement).dataset.stock as FilmStockId)));
document.querySelectorAll('#tiers button').forEach((b) => ((b as HTMLElement).onclick = () => applyTier((b as HTMLElement).dataset.tier as QualityTier)));
const ageSlider = document.getElementById('ageSlider') as HTMLInputElement;
const ageVal = document.getElementById('ageVal')!;
ageSlider.oninput = () => {
  ageYears = Number(ageSlider.value);
  ageVal.textContent = `${ageYears} yr`;
  weatherPack.applyProfile(computeWeatheringProfile(ageYears, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));
};

const statsEl = document.getElementById('stats')!;
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let frames = 0, lastMs = performance.now(), emaMs = 16.7;

function updateMirrorCamera(): void {
  const mPos = mirrorMesh.position;
  reflectCam.position.set(2 * mPos.x - camera.position.x, camera.position.y, camera.position.z);
  const dx = controls.target.x - camera.position.x;
  const dy = controls.target.y - camera.position.y;
  const dz = controls.target.z - camera.position.z;
  reflectCam.lookAt(reflectCam.position.x - dx, reflectCam.position.y + dy, reflectCam.position.z + dz);
  reflectCam.updateMatrixWorld();
}

function loop(): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  const frameMs = now - lastMs;
  lastMs = now;
  emaMs = emaMs * 0.90 + frameMs * 0.10;
  uTime.value = now * 0.001;

  const moveSpd = 6.0 * dt;
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, up).normalize();
  if (keys.has('w') || keys.has('arrowup')) { camera.position.addScaledVector(fwd, moveSpd); controls.target.addScaledVector(fwd, moveSpd); }
  if (keys.has('s') || keys.has('arrowdown')) { camera.position.addScaledVector(fwd, -moveSpd); controls.target.addScaledVector(fwd, -moveSpd); }
  if (keys.has('a') || keys.has('arrowleft')) { camera.position.addScaledVector(right, -moveSpd); controls.target.addScaledVector(right, -moveSpd); }
  if (keys.has('d') || keys.has('arrowright')) { camera.position.addScaledVector(right, moveSpd); controls.target.addScaledVector(right, moveSpd); }
  controls.update();

  renderer.info.reset();

  // 1. Render live `PortalSystem` (hide backing `shopWall`/`mFrame`/`dFrame`/`doorMesh` so mirror camera sees straight across!)
  updateMirrorCamera();
  const pStats = portals.renderAll(renderer, [
    {
      desc: { id: 'mirror', kind: 'mirror', screenFraction: 0.14, distance: camera.position.distanceTo(mirrorMesh.position), visible: true },
      scene,
      camera: reflectCam,
      hide: [mirrorMesh, shopWall, shopSign, mFrame, doorMesh, ...barPanes],
      onTexture: (tex) => { mirrorPlaneMat.map = tex; mirrorPlaneMat.needsUpdate = true; },
    },
    {
      desc: { id: 'door', kind: 'door', screenFraction: 0.12, distance: camera.position.distanceTo(doorMesh.position), visible: true },
      scene: portalScene,
      camera: portalCam,
      onTexture: (tex) => { doorPlaneMat.map = tex; doorPlaneMat.needsUpdate = true; },
    },
  ], Math.max(wSize(), hSize()), true);

  // 2. Capture opaque scene backdrop (`refractRT`) on Medium/High/Ultra (skip double pass on Phone!)
  if (!isPhoneTier()) {
    const prevRT = renderer.getRenderTarget();
    barPanes.forEach((p) => { p.visible = false; });
    renderer.setRenderTarget(refractRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prevRT);
    barPanes.forEach((p) => { p.visible = true; });
  }

  // 3. Final composited frame through `cameraOptics` (`kodak_500t` subtle grain + neutral shadows!)
  postProcessing.render();
  frames++;

  const draws = renderer.info.render.drawCalls;
  const passes = renderer.info.render.frameCalls;
  const tris = renderer.info.render.triangles;
  statsEl.textContent =
    `tier: ${tier.toUpperCase()} · stock: ${FILM_STOCKS[stockId].label} (grain ${FILM_STOCKS[stockId].grain})\n` +
    `frame: ${emaMs.toFixed(1)} ms · draws: ${draws} · tris: ${tris.toLocaleString()}\n` +
    `portals: ${pStats.drawnThisFrame} · refract: ${isPhoneTier() ? 'off (phone)' : `${refractSize}px`}`;

  (globalThis as { __fresnel?: unknown }).__fresnel = {
    stats: () => ({ frames, draws, triangles: tris }),
  };
  (window as unknown as Record<string, unknown>).__evening = {
    frames,
    tier,
    stockId,
    draws,
    passes,
    tris,
    emaMs,
    refractSize: isPhoneTier() ? 0 : refractSize,
    portalsDrawn: pStats.drawnThisFrame,
    setView,
    setTier: applyTier,
    setStock: applyFilmStock,
    setAge: (y: number) => {
      ageYears = y; ageSlider.value = String(y); ageVal.textContent = `${y} yr`;
      weatherPack.applyProfile(computeWeatheringProfile(y, 'temperate', { sunDir: [0.65, 0.52, 0.55] }));
    },
    stats: () => statsEl.textContent,
  };
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
