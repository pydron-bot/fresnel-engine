import { measuring, meter } from '../compare/measure';
/**
 * Job 166 Showcase: 15 rule-based diner & motel furnishings (`examples/features/furnishings/`).
 *
 * Uses REAL `materialsShelf` recipes (`getMaterialRecipe`), studio `PMREMGenerator` softbox reflections,
 * subtle procedural bump/albedo micro-textures for wood grain, fabric weave, leather & ceramic tile,
 * and shows 3 distinct seeds side by side per kind close up (plus a full diner+motel room layout).
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  FURNISHING_KINDS,
  buildFurnishing,
  type FurnishingKind,
  type FurnishPart,
} from '../../../src/experimental/furnishings';
import { getMaterialRecipe } from '../../../src/experimental/materialsShelf/recipes';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let activeKind: FurnishingKind | 'rooms' = (FURNISHING_KINDS.includes(params.get('kind') as FurnishingKind)
  ? (params.get('kind') as FurnishingKind)
  : params.get('mode') === 'rooms' ? 'rooms' : 'booth');
const phoneMode = params.has('phone') ? params.get('phone') === '1' : Math.min(window.innerWidth, window.innerHeight) <= 520;
const SEEDS = [11, 29, 53] as const;

const renderer = new THREE.WebGPURenderer({ antialias: !phoneMode, powerPreference: 'high-performance' });
// Preserve the phone pixel ceiling while following the real viewport on rotation.
function fitCanvas() {
  const cap = phoneMode ? 1.5 : 2;
  const area = phoneMode && !measuring ? Math.sqrt((390 * 844) / (innerWidth * innerHeight)) : 1;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap) * Math.min(1, area));
  renderer.setSize(innerWidth, innerHeight);
}
fitCanvas();
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = !phoneMode;
renderer.shadowMap.type = THREE.PCFShadowMap;
await renderer.init();
watchGraphics(renderer);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2d2926);
scene.fog = new THREE.Fog(0x2d2926, 16, 42);

const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.1, 80);
function fitRow() {
  camera.aspect = innerWidth / innerHeight;
  camera.zoom = measuring ? 1 : Math.min(1, camera.aspect / 1.52);
  camera.updateProjectionMatrix();
}
fitRow();
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
window.addEventListener('resize', () => {
  fitCanvas();
  fitRow();
});

// Warm gallery PMREM studio environment so every bevel, chrome rim & glass dome gleams!
const pmrem = new THREE.PMREMGenerator(renderer);
const envSc = new THREE.Scene();
envSc.background = new THREE.Color(0x56504a);
const sb1 = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 0.4), new THREE.MeshBasicMaterial({ color: 0xfff5e4 }));
sb1.position.set(6, 7, 8); sb1.lookAt(0, 0, 0);
const sb2 = new THREE.Mesh(new THREE.BoxGeometry(12, 5, 0.4), new THREE.MeshBasicMaterial({ color: 0xcfe0f5 }));
sb2.position.set(-8, 6, 4); sb2.lookAt(0, 0, 0);
const sb3 = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 0.4), new THREE.MeshBasicMaterial({ color: 0xffe0b8 }));
sb3.position.set(0, 8, -8); sb3.lookAt(0, 0, 0);
envSc.add(sb1, sb2, sb3);
scene.environment = pmrem.fromScene(envSc, 0.04).texture;
pmrem.dispose();

// Studio three-point lighting
const hemi = new THREE.HemisphereLight(0xf6ede0, 0x3b3128, 1.15);
const key = new THREE.DirectionalLight(0xfff0d6, 2.25);
key.position.set(5.5, 8.2, 6.4);
if (!phoneMode) {
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 25 });
  key.shadow.bias = -0.0006;
}
const rim = new THREE.DirectionalLight(0xbfd4ee, 0.92);
rim.position.set(-6.0, 5.2, -5.5);
scene.add(hemi, key, rim);

// Procedural micro-bump textures cached by family (wood grain, fabric weave, leather pebble, brushed metal)
const bumpCache = new Map<string, THREE.CanvasTexture>();
function getBump(kind: 'wood' | 'fabric' | 'metal' | 'stone'): THREE.CanvasTexture {
  if (bumpCache.has(kind)) return bumpCache.get(kind)!;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  let s = kind.length * 9137 + 17;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  if (kind === 'wood') {
    for (let y = 0; y < 256; y += 2) {
      const v = Math.round(105 + Math.sin(y * 0.22 + Math.sin(y * 0.05) * 3) * 26 + rn() * 20);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 256, 2);
    }
  } else if (kind === 'fabric') {
    for (let y = 0; y < 256; y += 4) for (let x = 0; x < 256; x += 4) {
      const v = ((x + y) / 4) % 2 === 0 ? 150 : 108;
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 3, 3);
    }
  } else if (kind === 'metal') {
    for (let y = 0; y < 256; y++) {
      const v = Math.round(118 + rn() * 22);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 256, 1);
    }
  } else {
    for (let i = 0; i < 1600; i++) {
      const v = Math.round(100 + rn() * 55);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rn() * 256, rn() * 256, 4, 4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  bumpCache.set(kind, t);
  return t;
}

// Warm planked oak studio floor + seamless dark backdrop wall
function makeFloorTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5c4632'; g.fillRect(0, 0, 512, 512);
  let s = 4129;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let p = 0; p < 8; p++) {
    const shade = 0.85 + rn() * 0.28;
    g.fillStyle = `rgb(${Math.round(92 * shade)},${Math.round(70 * shade)},${Math.round(50 * shade)})`;
    g.fillRect(0, p * 64 + 2, 512, 60);
    g.fillStyle = 'rgba(20,14,10,0.5)'; g.fillRect(0, p * 64, 512, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(46, 46),
  new THREE.MeshStandardMaterial({ map: makeFloorTex(), roughness: 0.62, metalness: 0.04 }),
);
floor.rotation.x = -Math.PI * 0.5;
floor.receiveShadow = true;
scene.add(floor);

const backWall = new THREE.Mesh(
  new THREE.PlaneGeometry(46, 12),
  new THREE.MeshStandardMaterial({ color: 0x3a342e, roughness: 0.90 }),
);
backWall.position.set(0, 6, -3.4);
backWall.receiveShadow = true;
scene.add(backWall);

// Material builder honoring exact `src/experimental/materialsShelf/recipes.ts` PBR properties!
const matCache = new Map<string, THREE.Material>();
function partMaterial(p: FurnishPart): THREE.Material {
  const keyStr = `${p.recipeId}|${p.colorHex ?? ''}|${p.roughnessOverride ?? ''}|${p.metalnessOverride ?? ''}|${p.emissiveHex ?? ''}|${p.transparent ? p.opacity : ''}`;
  if (matCache.has(keyStr)) return matCache.get(keyStr)!;
  const r = getMaterialRecipe(p.recipeId);
  const fam = r.family === 'wood' ? 'wood' : r.family === 'fabric' ? 'fabric' : r.family === 'metal' ? 'metal' : 'stone';
  const mat = new THREE.MeshPhysicalMaterial({
    color: p.colorHex ?? r.baseColor,
    roughness: p.roughnessOverride ?? r.roughness,
    metalness: p.metalnessOverride ?? r.metalness,
    clearcoat: r.clearcoat,
    clearcoatRoughness: r.clearcoatRoughness,
    sheen: r.sheen,
    sheenRoughness: 0.65,
    bumpMap: r.family === 'glass' ? undefined : getBump(fam),
    bumpScale: r.family === 'glass' ? 0 : Math.min(0.015, r.relief * 0.018),
    emissive: p.emissiveHex ? new THREE.Color(p.emissiveHex) : new THREE.Color(0x000000),
    emissiveIntensity: p.emissiveIntensity ?? 0,
    transparent: !!p.transparent,
    opacity: p.opacity ?? 1.0,
    depthWrite: !p.transparent,
    side: p.transparent || p.recipeId === 'canvas' || p.id === 'shade' ? THREE.DoubleSide : THREE.FrontSide,
  });
  matCache.set(keyStr, mat);
  return mat;
}

function buildGroup(kind: FurnishingKind, seed: number): { grp: THREE.Group; tris: number; dims: [number, number, number]; style: string } {
  const gen = buildFurnishing({ kind, seed, lod: phoneMode ? 'mid' : 'close' });
  const grp = new THREE.Group();
  for (const p of gen.parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.arrays.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(p.arrays.normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(p.arrays.uvs, 2));
    g.setIndex(new THREE.BufferAttribute(p.arrays.indices, 1));
    const mesh = new THREE.Mesh(g, partMaterial(p));
    mesh.castShadow = !p.transparent && !phoneMode;
    mesh.receiveShadow = !p.transparent;
    grp.add(mesh);
  }
  return { grp, tris: gen.totalTriangles, dims: gen.dimensions, style: gen.styleName };
}

const stageGroup = new THREE.Group();
scene.add(stageGroup);
const statsEl = document.getElementById('stats')!;
const kindSel = document.getElementById('kindSel') as HTMLSelectElement;
for (const k of FURNISHING_KINDS) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k.replace('_', ' ');
  kindSel.appendChild(o);
}

let stageTris = 0;
function showStage(target: FurnishingKind | 'rooms'): void {
  activeKind = target;
  for (const child of [...stageGroup.children]) {
    child.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
    stageGroup.remove(child);
  }
  stageTris = 0;

  if (target === 'rooms') {
    // Cohesive diner + motel room vignette showing furnishings scaled together in context!
    const items: [FurnishingKind, number, number, number, number, number][] = [
      ['counter', 11, -2.6, 0, -1.6, 0],
      ['stool', 11, -3.3, 0, -0.82, 0],
      ['stool', 29, -2.6, 0, -0.82, 0],
      ['stool', 53, -1.9, 0, -0.82, 0],
      ['coffee_machine', 11, -3.1, 1.06, -1.62, 0],
      ['pie_case', 29, -2.0, 1.06, -1.55, 0],
      ['menu_board', 11, -2.6, 2.35, -3.28, 0],
      ['booth', 11, -2.6, 0, 1.15, Math.PI * 0.5],
      ['table', 11, 0.0, 0, 0.9, 0],
      ['chair', 11, -0.58, 0, 0.9, Math.PI * 0.5],
      ['chair', 29, 0.58, 0, 0.9, -Math.PI * 0.5],
      ['rug', 11, 2.7, 0, 0.0, 0],
      ['bed', 29, 2.7, 0, -0.9, 0],
      ['night_table', 11, 3.85, 0, -1.62, 0],
      ['lamp', 11, 3.85, 0.59, -1.62, 0],
      ['television', 29, 2.7, 0.0, 1.75, 0.35],
      ['curtain', 11, 2.7, 0.35, -3.28, 0],
      ['bath', 11, 5.2, 0, -0.6, Math.PI * 0.5],
    ];
    for (const [k, s, x, y, z, ry] of items) {
      const built = buildGroup(k, s);
      built.grp.position.set(x, y, z);
      built.grp.rotation.y = ry;
      stageGroup.add(built.grp);
      stageTris += built.tris;
    }
    camera.position.set(0.6, 3.3, 9.2);
    controls.target.set(0.7, 0.78, -0.6);
    // Add the new Job 171 fixtures & small props into the rooms vignette!
    const extra: [FurnishingKind, number, number, number, number, number][] = [
      ['till', 11, -3.7, 1.06, -1.55, 0],
      ['bottles', 11, -2.5, 1.06, -1.78, 0],
      ['plates_and_cups', 11, 0.0, 0.758, 0.9, 0],
      ['stove', 11, -4.4, 0, -2.8, 0],
      ['refrigerator', 11, -5.3, 0, -2.8, 0],
      ['sink', 11, 4.9, 0, -2.9, 0],
      ['toilet', 11, 6.2, 0, -2.9, 0],
      ['shelves', 11, -1.0, 0, -3.0, 0],
      ['cupboard', 11, 0.4, 0, -3.0, 0],
      ['wardrobe', 11, 1.8, 0, -3.0, 0],
      ['sofa', 11, -0.2, 0, 2.7, Math.PI],
      ['desk', 11, 2.7, 0, 2.6, Math.PI],
      ['boxes', 11, -4.8, 0, 1.2, 0.3],
      ['plants', 11, -1.0, 0, 1.4, 0],
      ['pictures', 11, 0.4, 2.08, -3.28, 0],
    ];
    for (const [k, s, x, y, z, ry] of extra) {
      const built = buildGroup(k, s);
      built.grp.position.set(x, y, z);
      built.grp.rotation.y = ry;
      stageGroup.add(built.grp);
      stageTris += built.tris;
    }
    controls.update();
    statsEl.textContent = `Rooms Vignette (30 kinds, 33 pieces)\ntotal tris: ${stageTris.toLocaleString()}`;
    return;
  }

  kindSel.value = target;
  // Place 3 distinct seeds side by side close up!
  const b0 = buildGroup(target, SEEDS[0]);
  const b1 = buildGroup(target, SEEDS[1]);
  const b2 = buildGroup(target, SEEDS[2]);
  const maxW = Math.max(b0.dims[0], b1.dims[0], b2.dims[0]);
  const maxH = Math.max(b0.dims[1], b1.dims[1], b2.dims[1]);
  const maxD = Math.max(b0.dims[2], b1.dims[2], b2.dims[2]);
  const gap = Math.max(0.32, maxW * 0.30);
  const stepX = maxW + gap;
  const wallMounted = target === 'menu_board' || target === 'curtain' || target === 'pictures';
  const yLift = (target === 'menu_board' || target === 'pictures') ? 0.95 : 0.0;

  [b0, b1, b2].forEach((b, i) => {
    b.grp.position.set((i - 1) * stepX, yLift, wallMounted ? -0.4 : 0);
    stageGroup.add(b.grp);
    stageTris += b.tris;
  });

  const spanW = stepX * 2.5 + maxW;
  const baseDist = Math.max(1.45, Math.max(spanW * 0.92, maxH * 2.25) + maxD * 0.45);
  const cy = yLift + (target === 'curtain' ? maxH * 0.50 : maxH * 0.48);
  let camY = cy + Math.max(0.35, maxH * 0.48);
  let dist = baseDist;
  if (target === 'rug') { camY = 3.2; dist = 2.6; }
  else if (target === 'bath') { camY = 2.15; dist = baseDist * 0.88; }
  else if (target === 'pie_case') { camY = cy + 0.38; dist = baseDist * 0.86; }
  else if (target === 'curtain') { camY = cy + 0.15; dist = baseDist * 1.12; }
  else if (target === 'booth') { dist = baseDist * 1.15; camY = cy + 0.72; }
  else if (target === 'plates_and_cups' || target === 'bottles' || target === 'till') { camY = cy + 0.38; dist = Math.max(1.15, spanW * 0.88); }
  camera.position.set(dist * 0.16, camY, dist);
  controls.target.set(0, cy, wallMounted ? -0.4 : 0);
  controls.update();
  statsEl.textContent = `${target.replace('_', ' ')} × 3 seeds (${SEEDS.join(', ')})\nstyles: ${b0.style} · ${b1.style} · ${b2.style}\ntris (3×): ${stageTris.toLocaleString()}`;
}

showStage(activeKind);
kindSel.onchange = () => showStage(kindSel.value as FurnishingKind);
document.getElementById('roomBtn')!.onclick = () => showStage('rooms');

let frames = 0;
function loop(): void {
  controls.update();
  renderer.render(scene, camera);
  frames++;
  (window as unknown as Record<string, unknown>).__furn = {
    frames,
    draws: renderer.info.render.drawCalls,
    tris: renderer.info.render.triangles,
    setKind: (k: FurnishingKind | 'rooms') => showStage(k),
  };
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
