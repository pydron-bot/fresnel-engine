import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Procedural Materials Shelf (`src/experimental/materialsShelf/`).
 * Shows the hero 12 recipes (spanning all 8 families) first, with toggles for all 44 / single family,
 * real objects vs spheres, Sun / Shade / Lamplight / Rain presets, live Wear / Dust / Wetness / Frost sliders,
 * and a slow camera move check to verify zero distance shimmering.
 */
import * as THREE from 'three/webgpu';
import { float, vec4 } from 'three/tsl';
import {
  createShelfMaterial,
  HERO_TWELVE_IDS,
  MATERIAL_FAMILIES,
  MATERIAL_RECIPES,
  type MaterialFamily,
  type MaterialLayerSettings,
  type MaterialRecipe,
  type ShelfMaterialInstance,
} from '../../../src/experimental/materialsShelf';
import {
  AGX_GRADE_PRESETS,
  backendFromUrl,
  bindViewportResize,
  createAgxGradeUniforms,
  EngineLoop,
  RendererRecovery,
  recoveryStores,
  tierFromUrlOrDevice,
} from '../../../src/index';
import { agxGradeNode, createWorldQuery, GamePipeline, GameSky } from '../../../src/webgpu';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

type LightPreset = 'sun' | 'shade' | 'lamplight' | 'rain';
type ShapeMode = 'objects' | 'spheres';
type SetMode = 'hero12' | 'all' | MaterialFamily;

const load = startLoading('materials', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const still = params.has('still');
const initialSet = (params.get('set') as SetMode) || 'hero12';
const initialShape = (params.get('shape') as ShapeMode) || 'objects';
const initialLight = (params.get('light') as LightPreset) || 'sun';
const initialMove = params.get('move') === '1';
const initialFocus = params.get('focus') || '';

let loop: EngineLoop | null = null;
const recovery = new RendererRecovery({
  key: 'materials-shelf-recovery',
  stores: recoveryStores(),
  stop: () => loop?.stop(),
  keep: () => history.replaceState(null, '', location.href),
  cover: () => cover('Restarting graphics…'),
  restore: () => location.reload(),
  giveUp: () => cover('Graphics stopped twice. Tap to retry.', () => recovery.retry()),
});
function cover(text: string, tap?: () => void): void {
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;inset:0;z-index:99;border:0;background:#101419;color:#edf2f7;font:600 17px system-ui,sans-serif;padding:24px';
  b.textContent = text;
  if (tap) b.onclick = tap;
  document.body.append(b);
}
const lost = (why: string): void => {
  if (document.getElementById('lab-loader')) load.fail(why);
  else recovery.lost(why);
};

// Track real WebGPU pipeline creations if running WebGPU so automated benchmarks report exact count.
let webgpuPipelines = 0;
let webgpuPipelineEvents: string[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const gpuCtor = (globalThis as any).GPUDevice;
if (gpuCtor?.prototype) {
  const origSync = gpuCtor.prototype.createRenderPipeline;
  const origAsync = gpuCtor.prototype.createRenderPipelineAsync;
  gpuCtor.prototype.createRenderPipeline = function (desc: { label?: string }) {
    webgpuPipelines++;
    webgpuPipelineEvents.push(desc?.label || 'rp');
    return origSync.call(this, desc);
  };
  gpuCtor.prototype.createRenderPipelineAsync = function (desc: { label?: string }) {
    webgpuPipelines++;
    webgpuPipelineEvents.push(desc?.label || 'rpA');
    return origAsync.call(this, desc);
  };
}

await load.step('renderer');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.08, 180);
const grade = createAgxGradeUniforms({ ...AGX_GRADE_PRESETS.neutral, exposure: 1.0 });
const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  tier,
  backend: backendFromUrl(),
  maxPixelRatioByTier: { phone: 1.5, low: 1, medium: 1.25, high: 1.5, ultra: 2 },
  bloomStrength: 0.04,
  toneMapNode: (hdr) => {
    const g = agxGradeNode(hdr, grade);
    return vec4(g.rgb.max(float(0)).pow(2.2), g.a);
  },
  world: createWorldQuery({ waterY: -10 }),
  settings: { lens: false, contactShadows: false, horizonHaze: false, ssrStrength: 0, giMode: 'off' },
  governor: { enabled: false },
  onFatal: lost,
  onLost: lost,
});
const canvas = pipeline.renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const sky = new GameSky(scene, pipeline, {
  hour: 10.6,
  clouds: false,
  shadowMapSize: tier === 'phone' ? 1024 : 2048,
  shadowHalfSpan: 18,
  envSource: 'atmosphere',
  latitude: 42,
  date: '2026-06-21',
});
sky.sunIntensity = 3.2;
sky.horizonHaze = 0.14;

// Studio courtyard floor (neutral architectural concrete so vibrant materials pop cleanly!).
const floorMat = createShelfMaterial('concrete', { wear: 0.14, dust: 0.05 });
floorMat.setBaseColor(0x5b5e63);
const floorGeo = new THREE.PlaneGeometry(180, 180);
floorGeo.rotateX(-Math.PI / 2);
const floorMesh = new THREE.Mesh(floorGeo, floorMat.material);
floorMesh.receiveShadow = true;
floorMesh.name = 'shelf-floor';
scene.add(floorMesh);
const sceneFog = new THREE.FogExp2(0x9fb0c4, 0.011);
scene.fog = sceneFog;

// Subtle dark slate plinth base material + high-contrast checker card for transparent glass specimens.
const plinthMat = new THREE.MeshStandardNodeMaterial({ color: 0x20242a, roughness: 0.72, metalness: 0.05 });
const checkerCanvas = document.createElement('canvas');
checkerCanvas.width = 128;
checkerCanvas.height = 128;
const cctx = checkerCanvas.getContext('2d')!;
for (let y = 0; y < 8; y++) {
  for (let x = 0; x < 8; x++) {
    cctx.fillStyle = (x + y) % 2 === 0 ? '#d8dfe5' : '#262d36';
    cctx.fillRect(x * 16, y * 16, 16, 16);
  }
}
const checkerTex = new THREE.CanvasTexture(checkerCanvas);
checkerTex.colorSpace = THREE.SRGBColorSpace;
const checkerMat = new THREE.MeshStandardNodeMaterial({ map: checkerTex, roughness: 0.85 });

// Lamp-lit / Shade studio rig lights (enabled smoothly per preset).
const keySpot = new THREE.DirectionalLight(0xffdfb0, 0);
keySpot.position.set(5, 6.5, 6);
keySpot.castShadow = initialLight === 'lamplight';
keySpot.shadow.mapSize.set(1024, 1024);
scene.add(keySpot);
const rimSpot = new THREE.DirectionalLight(0x88b8ff, 0);
rimSpot.position.set(-6, 4.5, -5);
scene.add(rimSpot);
const warmFill = new THREE.PointLight(0xffb86c, 0, 26, 1.4);
warmFill.position.set(0, 3.2, 5.5);
scene.add(warmFill);
const shadeHemi = new THREE.HemisphereLight(0xdce8f8, 0x524c44, 0);
scene.add(shadeHemi);

// ---- Build specimen geometries once (shared across all 44 recipes!) ----
function buildDrapedClothGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.68, 0.72, 26, 26);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const fold = Math.sin(x * 17.5 + y * 2.4) * 0.048 * (0.35 + 0.65 * (0.5 - y / 0.72));
    const bow = -0.075 * (1 - Math.pow(y / 0.39, 2));
    pos.setZ(i, fold + bow);
  }
  g.computeVertexNormals();
  return g;
}

function buildLeafGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.46, 0.68, 14, 18);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, (y + 0.34) / 0.68);
    const widthCurve = Math.sin(Math.pow(t, 0.72) * Math.PI);
    pos.setX(i, x * (0.08 + 0.92 * widthCurve));
    pos.setZ(i, Math.abs(x) * 0.14 - Math.pow(t - 0.45, 2) * 0.18);
  }
  g.computeVertexNormals();
  return g;
}

const sphereGeo = new THREE.SphereGeometry(0.32, tier === 'phone' ? 24 : 36, tier === 'phone' ? 18 : 26);
const plinthGeo = new THREE.BoxGeometry(0.86, 0.28, 0.74);
const metalBarGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.54, tier === 'phone' ? 24 : 36);
metalBarGeo.rotateZ(Math.PI / 2);
const slabGeo = new THREE.BoxGeometry(0.76, 0.68, 0.14);
const plankGeo = new THREE.BoxGeometry(0.74, 0.56, 0.12);
plankGeo.rotateX(-0.22);
const clothGeo = buildDrapedClothGeo();
const tireGeo = new THREE.TorusGeometry(0.26, 0.115, tier === 'phone' ? 14 : 20, tier === 'phone' ? 28 : 42);
const lensGeo = new THREE.SphereGeometry(0.30, tier === 'phone' ? 22 : 34, tier === 'phone' ? 16 : 24);
const speedformGeo = new THREE.SphereGeometry(0.29, tier === 'phone' ? 24 : 36, tier === 'phone' ? 16 : 24);
speedformGeo.scale(1.28, 0.78, 0.96);
const candleGeo = new THREE.CylinderGeometry(0.18, 0.19, 0.54, 28);
const crystalGeo = new THREE.OctahedronGeometry(0.31, 1);
crystalGeo.scale(0.85, 1.15, 0.82);
const leafGeo = buildLeafGeo();
const checkerGeo = new THREE.PlaneGeometry(0.68, 0.58);

function geoForRecipe(r: MaterialRecipe, shape: ShapeMode): { geo: THREE.BufferGeometry; y: number; rotX?: number; backCard?: boolean; double?: boolean } {
  if (shape === 'spheres') {
    return { geo: sphereGeo, y: 0.61, backCard: r.family === 'glass' };
  }
  switch (r.family) {
    case 'metal':
      return r.id === 'chrome' || r.id === 'steel'
        ? { geo: sphereGeo, y: 0.61 }
        : { geo: metalBarGeo, y: 0.53 };
    case 'stone':
      return { geo: slabGeo, y: 0.62 };
    case 'wood':
      return { geo: plankGeo, y: 0.56 };
    case 'fabric':
      return { geo: clothGeo, y: 0.63, double: true };
    case 'plastic':
      return r.id === 'tire_rubber'
        ? { geo: tireGeo, y: 0.64 }
        : { geo: speedformGeo, y: 0.52 };
    case 'glass':
      return { geo: lensGeo, y: 0.60, backCard: true };
    case 'paint':
      return { geo: speedformGeo, y: 0.52 };
    case 'living':
      if (r.id === 'wax' || r.id === 'milk') return { geo: candleGeo, y: 0.55 };
      if (r.id === 'ice' || r.id === 'jade') return { geo: crystalGeo, y: 0.62 };
      if (r.id === 'leaves') return { geo: leafGeo, y: 0.62, double: true };
      return { geo: sphereGeo, y: 0.61 };
  }
}

// Instantiate all 44 Shelf materials ONCE (keeps shader count `<= 8` even when switching Hero 12 <-> All 44!).
const shelfRoot = new THREE.Group();
shelfRoot.name = 'materials-shelf';
scene.add(shelfRoot);

interface SpecimenSlot {
  recipe: MaterialRecipe;
  instance: ShelfMaterialInstance;
  root: THREE.Group;
  plinth: THREE.Mesh;
  mesh: THREE.Mesh;
  backCard: THREE.Mesh | null;
  pos: THREE.Vector3;
}

const layerState: MaterialLayerSettings = {
  wear: Number(params.get('wear') ?? 0),
  dust: Number(params.get('dust') ?? 0),
  wetness: Number(params.get('wetness') ?? (initialLight === 'rain' ? 0.85 : 0)),
  frost: Number(params.get('frost') ?? 0),
};

const slots = new Map<string, SpecimenSlot>();
for (const recipe of MATERIAL_RECIPES) {
  const instance = createShelfMaterial(recipe, layerState);
  const root = new THREE.Group();
  root.name = `specimen-${recipe.id}`;
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = 0.14;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const spec = geoForRecipe(recipe, initialShape);
  const mat = instance.material;
  const mesh = new THREE.Mesh(spec.geo, mat);
  mesh.position.y = spec.y;
  mesh.castShadow = recipe.family !== 'glass';
  mesh.receiveShadow = true;
  mesh.userData.recipeId = recipe.id;
  root.add(mesh);

  let backCard: THREE.Mesh | null = null;
  if (spec.backCard) {
    backCard = new THREE.Mesh(checkerGeo, checkerMat);
    backCard.position.set(0, 0.60, -0.32);
    backCard.receiveShadow = true;
    root.add(backCard);
  }
  root.visible = false;
  shelfRoot.add(root);
  slots.set(recipe.id, { recipe, instance, root, plinth, mesh, backCard, pos: new THREE.Vector3() });
}

let currentSet: SetMode = initialSet;
let currentShape: ShapeMode = initialShape;
let currentLight: LightPreset = initialLight;
let slowMove = initialMove;
let focusedId: string | null = initialFocus || null;

// Orbit camera state.
const target = new THREE.Vector3(0, 0.6, 0);
let yaw = 0.28;
let pitch = 0.28;
let dist = 5.4;
let autoFrame = true;
let halfWidth = 0;
let halfDepth = 0;
let drag = false;
let lastX = 0;
let lastY = 0;

// Subtle specimen readout badge in bottom-left corner.
const badge = document.createElement('div');
badge.style.cssText = [
  'position:fixed', 'left:12px', 'bottom:12px', 'z-index:20',
  'max-width:min(360px,calc(100vw - 24px))', 'padding:8px 12px', 'border-radius:10px',
  'background:rgba(12,16,22,0.78)', 'backdrop-filter:blur(8px)',
  'border:1px solid rgba(255,255,255,0.12)', 'color:#edf2f7',
  'font:12px/1.45 system-ui,-apple-system,sans-serif', 'pointer-events:none',
].join(';');
document.body.append(badge);

function visibleRecipes(mode: SetMode): readonly MaterialRecipe[] {
  if (mode === 'hero12') return HERO_TWELVE_IDS.map((id) => slots.get(id)!.recipe);
  if (mode === 'all') return MATERIAL_RECIPES;
  return MATERIAL_RECIPES.filter((r) => r.family === mode);
}

function updateBadge(text?: string): void {
  if (text) {
    badge.innerHTML = text;
    return;
  }
  if (focusedId && slots.has(focusedId)) {
    const r = slots.get(focusedId)!.recipe;
    badge.innerHTML = `<b>${r.name}</b> <span style="opacity:.7">(${r.family})</span><br>`
      + `Tile <b>${r.tileMeters.toFixed(2)} m</b> · Rough ${r.roughness.toFixed(2)} · Metal ${r.metalness.toFixed(2)} · SSS [${r.sssMm.join(', ')}] mm<br>`
      + `<span style="opacity:.82">${r.note}</span>`;
  } else {
    const vis = visibleRecipes(currentSet);
    const label = currentSet === 'hero12' ? 'Hero 12 (all 8 families)' : currentSet === 'all' ? 'All 44 recipes' : `Family: ${currentSet}`;
    badge.innerHTML = `<b>${label}</b> · ${vis.length} shown · click any piece to inspect<br>`
      + `<span style="opacity:.78">True scale in meters · ${currentShape} · ${currentLight} lighting · ${pipeline.backendName.toLowerCase() === 'webgpu' ? webgpuPipelines : '≤8'} shaders</span>`;
  }
}

function layoutSet(mode: SetMode, shape: ShapeMode, resetCam = true): void {
  currentSet = mode;
  currentShape = shape;
  const list = visibleRecipes(mode);
  const portrait = camera.aspect < 0.85;
  const cols = mode === 'all' ? (portrait ? 5 : 8) : Math.min(portrait ? 3 : 4, list.length);
  const rows = Math.ceil(list.length / cols);
  const spX = 1.24;
  const spZ = 1.32;
  halfWidth = cols * spX * 0.5;
  halfDepth = rows * spZ * 0.5;

  for (const s of slots.values()) s.root.visible = false;
  list.forEach((r, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = (col - (cols - 1) * 0.5) * spX;
    const z = (row - (rows - 1) * 0.5) * spZ;
    const s = slots.get(r.id)!;
    const spec = geoForRecipe(r, shape);
    s.mesh.geometry = spec.geo;
    s.mesh.position.y = spec.y;
    if (spec.backCard && !s.backCard) {
      s.backCard = new THREE.Mesh(checkerGeo, checkerMat);
      s.backCard.position.set(0, 0.60, -0.32);
      s.root.add(s.backCard);
    }
    if (s.backCard) s.backCard.visible = Boolean(spec.backCard);
    s.root.position.set(x, 0, z);
    s.pos.set(x, spec.y, z);
    s.root.visible = true;
  });

  if (resetCam && !focusedId) {
    target.set(0, 0.58, 0);
    autoFrame = true;
    yaw = portrait ? 0.08 : 0.14;
    pitch = portrait ? 0.72 : 0.54;
  }
  updateBadge();
}

function applyLightPreset(preset: LightPreset): void {
  currentLight = preset;
  if (preset === 'sun') {
    sky.hour = 10.6;
    sky.sunIntensity = 3.0;
    sky.horizonHaze = 0.16;
    grade.setExposure(0.68);
    sceneFog.color.setHex(0xbcc9d8);
    sceneFog.density = 0.008;
    keySpot.intensity = 0;
    keySpot.castShadow = false;
    rimSpot.intensity = 0;
    warmFill.intensity = 0;
    shadeHemi.intensity = 0;
    floorMat.setLayers({ wetness: layerState.wetness });
  } else if (preset === 'shade') {
    sky.hour = 12.2;
    sky.sunIntensity = 0.42;
    sky.horizonHaze = 0.35;
    grade.setExposure(0.92);
    sceneFog.color.setHex(0x9fb2c6);
    sceneFog.density = 0.010;
    keySpot.intensity = 0;
    keySpot.castShadow = false;
    rimSpot.intensity = 0.6;
    warmFill.intensity = 0;
    shadeHemi.intensity = 1.4;
    floorMat.setLayers({ wetness: layerState.wetness });
  } else if (preset === 'lamplight') {
    sky.hour = 22.8;
    sky.sunIntensity = 0.04;
    sky.horizonHaze = 0.18;
    grade.setExposure(1.12);
    sceneFog.color.setHex(0x161b28);
    sceneFog.density = 0.018;
    keySpot.intensity = 3.6;
    keySpot.castShadow = true;
    rimSpot.intensity = 1.6;
    warmFill.intensity = 46;
    shadeHemi.intensity = 0.12;
    floorMat.setLayers({ wetness: layerState.wetness });
  } else {
    // rain
    sky.hour = 15.2;
    sky.sunIntensity = 0.68;
    sky.horizonHaze = 0.48;
    grade.setExposure(0.84);
    sceneFog.color.setHex(0x7c8a98);
    sceneFog.density = 0.014;
    keySpot.intensity = 0;
    keySpot.castShadow = false;
    rimSpot.intensity = 0.85;
    warmFill.intensity = 0;
    shadeHemi.intensity = 1.1;
    floorMat.setLayers({ wetness: 0.92 });
  }
  sky.update(camera.position, 0.016);
  updateBadge();
}

function applyLayers(next: Partial<MaterialLayerSettings>): void {
  Object.assign(layerState, next);
  for (const s of slots.values()) s.instance.setLayers(layerState);
  floorMat.setLayers({ wear: 0.15, dust: layerState.dust * 0.6, wetness: currentLight === 'rain' ? Math.max(0.85, layerState.wetness) : layerState.wetness, frost: layerState.frost });
}

function focusRecipe(id: string | null): void {
  focusedId = id && slots.has(id) ? id : null;
  if (focusedId) {
    const s = slots.get(focusedId)!;
    // Isolate the inspected specimen so neighboring rows never block macro close-ups.
    for (const [k, other] of slots) other.root.visible = k === focusedId;
    target.copy(s.pos);
    yaw = 0.28;
    pitch = 0.20;
    autoFrame = true;
  } else {
    layoutSet(currentSet, currentShape, true);
  }
  updateBadge();
}

const captureFrames=meter(pipeline);
const lab = createLab('materials', [
  {
    kind: 'select',
    id: 'set',
    label: 'Collection',
    value: initialSet,
    options: [
      { value: 'hero12', label: 'Hero 12 (all 8 families)' },
      { value: 'all', label: 'All 44 recipes' },
      ...MATERIAL_FAMILIES.map((f) => ({ value: f, label: `Family: ${f}` })),
    ],
    onChange: (v) => {
      focusedId = null;
      layoutSet(v as SetMode, currentShape, true);
    },
  },
  {
    kind: 'select',
    id: 'shape',
    label: 'Shape',
    value: initialShape,
    options: [
      { value: 'objects', label: 'Real objects' },
      { value: 'spheres', label: 'Material spheres' },
    ],
    onChange: (v) => layoutSet(currentSet, v as ShapeMode, false),
  },
  {
    kind: 'select',
    id: 'light',
    label: 'Lighting',
    value: initialLight,
    options: [
      { value: 'sun', label: 'Sun (clear day)' },
      { value: 'shade', label: 'Shade (open sky)' },
      { value: 'lamplight', label: 'Lamplight (night)' },
      { value: 'rain', label: 'Rain (overcast + wet)' },
    ],
    onChange: (v) => {
      const p = v as LightPreset;
      applyLightPreset(p);
      if (p === 'rain') {
        applyLayers({ wetness: Math.max(layerState.wetness, 0.85) });
      }
    },
  },
  { kind: 'section', label: 'Live layers (0 shader compiles)' },
  { kind: 'slider', id: 'wear', label: 'Wear', min: 0, max: 1, step: 0.05, value: layerState.wear, onInput: (v) => applyLayers({ wear: v }) },
  { kind: 'slider', id: 'dust', label: 'Dust', min: 0, max: 1, step: 0.05, value: layerState.dust, onInput: (v) => applyLayers({ dust: v }) },
  { kind: 'slider', id: 'wetness', label: 'Wetness', min: 0, max: 1, step: 0.05, value: layerState.wetness, onInput: (v) => applyLayers({ wetness: v }) },
  { kind: 'slider', id: 'frost', label: 'Frost', min: 0, max: 1, step: 0.05, value: layerState.frost, onInput: (v) => applyLayers({ frost: v }) },
  { kind: 'section', label: 'Camera' },
  { kind: 'toggle', id: 'move', label: 'Slow move (shimmer test)', value: initialMove, onChange: (v) => { slowMove = v; } },
  {
    kind: 'buttons',
    buttons: [
      { id: 'overview', label: 'Reset view', onClick: () => focusRecipe(null) },
    ],
  },
], { tier });

// Pointer orbit + zoom + click-to-inspect.
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downX = 0;
let downY = 0;
canvas.addEventListener('pointerdown', (e) => {
  drag = true;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  yaw -= (e.clientX - lastX) * 0.0065;
  pitch = Math.max(0.06, Math.min(1.38, pitch + (e.clientY - lastY) * 0.0055));
  lastX = e.clientX;
  lastY = e.clientY;
});
addEventListener('pointerup', (e) => {
  if (!drag) return;
  drag = false;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) < 6) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(Array.from(slots.values()).filter((s) => s.root.visible).map((s) => s.mesh), false);
    if (hits.length > 0 && hits[0].object.userData.recipeId) {
      focusRecipe(String(hits[0].object.userData.recipeId));
    }
  }
});
canvas.addEventListener('wheel', (e) => {
  autoFrame = false;
  dist = Math.max(0.9, Math.min(60, dist * (1 + Math.sign(e.deltaY) * 0.09)));
}, { passive: true });

// Initial layout & prewarm ALL 44 recipes inside one quick off-screen warm frame so switching sets compiles NOTHING!
layoutSet('all', currentShape, true);
applyLightPreset(currentLight);
applyLayers(layerState);

await load.step('shaders');
const pipelinesBeforeWarm = webgpuPipelines;
await pipeline.prewarm({ includeHidden: true, onProgress: load.prewarmProgress });
await load.step('warm');
pipeline.render(0.016);
const pipelinesAfterWarm = webgpuPipelines;

// Switch to requested initial view (`hero12` by default) and apply URL controls.
layoutSet(initialSet, currentShape, true);
lab.setBackend(pipeline.backendName.toLowerCase() === 'webgpu' ? 'WebGPU' : 'WebGL 2');
lab.apply();
if (initialFocus) focusRecipe(initialFocus);
void load.done();

const bindResize = bindViewportResize(canvas, (w, h) => {
  const rotated = (camera.aspect < 0.85) !== (w / h < 0.85);
  camera.aspect = w / h;
  if (rotated && !focusedId) layoutSet(currentSet, currentShape);
  camera.updateProjectionMatrix();
  pipeline.resize(w, h);
});
void bindResize;

let t = 0;
let frames = 0;
let smoothedDt = 16.7;

function updateCamera(dt: number): void {
  const { left, right, top, bottom } = lab.insets();
  const inset = !measuring && left + right < innerWidth * 0.6 && top + bottom < innerHeight * 0.6;
  if (autoFrame && !slowMove) {
    // Keep the near row inside the area left by the drawer, including on rotation.
    const tan = Math.tan(camera.fov * Math.PI / 360);
    const w = tan * (innerWidth - (inset ? left + right : 0)) / innerHeight;
    const h = tan * (innerHeight - (inset ? top + bottom : 0)) / innerHeight;
    if (focusedId) dist = 0.4 + 0.51 / Math.min(w, h);
    else {
      const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
      const width = c * halfWidth + s * halfDepth;
      const depth = s * halfWidth + c * halfDepth;
      const height = Math.sin(pitch) * depth + Math.cos(pitch) * 0.62;
      dist = Math.cos(pitch) * depth + 1.02 * Math.max(width / w, height / h);
    }
  }
  if (slowMove && !still) {
    t += dt;
    const sweep = 0.5 - 0.5 * Math.cos(t * 0.42);
    const baseDist = currentSet === 'all' ? 11.5 : 4.2;
    const effDist = baseDist + sweep * 6.8;
    const effYaw = 0.16 + Math.sin(t * 0.25) * 0.34;
    const effPitch = 0.24 + sweep * 0.18;
    camera.position.set(
      target.x + Math.sin(effYaw) * Math.cos(effPitch) * effDist,
      target.y + Math.sin(effPitch) * effDist,
      target.z + Math.cos(effYaw) * Math.cos(effPitch) * effDist,
    );
  } else {
    camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist,
      target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
  }
  camera.lookAt(target);
  if (inset) {
    camera.setViewOffset(innerWidth, innerHeight, (right - left) * 0.5, (bottom - top) * 0.5, innerWidth, innerHeight);
  } else {
    camera.clearViewOffset();
  }
}

function stepFrame(dt: number): void {
  updateCamera(dt);
  sky.update(camera.position, dt);
  pipeline.render(dt);
  frames++;
  smoothedDt = smoothedDt * 0.9 + dt * 1000 * 0.1;
  if (frames % 15 === 0) {
    lab.setStats(`${(1000 / Math.max(smoothedDt, 1)).toFixed(0)} fps · ${smoothedDt.toFixed(1)} ms · ${pipeline.stats.draws} draws · ${pipeline.backendName.toLowerCase() === 'webgpu' ? webgpuPipelines : '≤8'} pipes`);
  }
}

// Expose automated verification & benchmark hook.
(window as unknown as Record<string, unknown>).matLab = {
  recipes: MATERIAL_RECIPES.map((r) => ({ id: r.id, family: r.family, tileMeters: r.tileMeters, sssMm: r.sssMm })),
  setSet: (m: SetMode, reset = true) => { focusedId = null; layoutSet(m, currentShape, reset); },
  setShape: (s: ShapeMode) => layoutSet(currentSet, s, false),
  setLight: (p: LightPreset) => {
    applyLightPreset(p);
    if (p === 'rain') applyLayers({ wetness: Math.max(layerState.wetness, 0.85) });
  },
  setLayers: (l: Partial<MaterialLayerSettings>) => applyLayers(l),
  setSlowMove: (v: boolean) => { slowMove = v; },
  setCamera: (tx: number, ty: number, tz: number, nextYaw: number, nextPitch: number, nextDist: number) => {
    slowMove = false;
    autoFrame = false;
    target.set(tx, ty, tz);
    yaw = nextYaw;
    pitch = nextPitch;
    dist = nextDist;
    updateCamera(0);
  },
  focus: (id: string | null) => focusRecipe(id),
  renderOnce: (dt = 0.016) => stepFrame(dt),
  getStats: () => ({
    backend: pipeline.backendName,
    tier,
    set: currentSet,
    shape: currentShape,
    light: currentLight,
    layers: { ...layerState },
    calls: pipeline.stats.draws,
    triangles: pipeline.stats.triangles,
    pipelinesTotal: webgpuPipelines,
    pipelinesBeforeWarm,
    pipelinesAfterWarm,
    pipelinesDeltaPostWarm: webgpuPipelines - pipelinesAfterWarm,
    pipelineEvents: webgpuPipelineEvents.slice(-80),
    shelfPipelineCount: webgpuPipelineEvents.filter((e) => e.includes('shelf-')).length,
    shelfUniquePipelines: [...new Set(webgpuPipelineEvents.filter((e) => e.includes('shelf-')))],
    programsCount: (pipeline.renderer.info as unknown as { programs?: unknown[] }).programs?.length ?? null,
    smoothedMs: smoothedDt,
  }),
};

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ frames, backend: pipeline.backendName, tier, draws: pipeline.stats.draws, triangles: pipeline.stats.triangles }),
};

loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: () => {},
  onRender: (dt) => {
    if (!still || frames < 2) stepFrame(dt);
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
