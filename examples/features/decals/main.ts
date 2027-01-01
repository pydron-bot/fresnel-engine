import { measuring, meter } from '../compare/measure';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  backendFromUrl,
  bindViewportResize,
  gpu,
  tierFromUrlOrDevice,
} from '../../../src/index';
import { placedDecals } from 'fresnel-engine/experimental';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { watchGraphics } from '../graphicsStopped';
import { buildStreetDecalTextures, STREET_DECAL_ATLAS } from './atlas';

const load = startLoading('decals', [STAGE.renderer, STAGE.assets, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  antialias: true,
  onFatal: load.fail,
});
const renderer = info.renderer;
watchGraphics(renderer);
const canvas = renderer.domElement;
const tier = tierFromUrlOrDevice();
const small = ['phone', 'low'].includes(tier);
document.body.prepend(canvas);
renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new T.Scene();
scene.background = new T.Color(0x9fbcd8);
scene.fog = new T.Fog(0xa8bfd4, 18, 56);

const camera = new T.PerspectiveCamera(48, 1, 0.1, 100);
camera.position.set(5.4, 3.3, 6.2);
const controls = new OrbitControls(camera, canvas);
controls.target.set(-0.5, 1.0, -1.2);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();

await load.step('assets');

// Lighting: Day / Dusk / Night lamp
const hemi = new T.HemisphereLight(0xd2e4fa, 0x625a4e, 0.9);
scene.add(hemi);
const sun = new T.DirectionalLight(0xfff0d0, 2.4);
sun.position.set(9, 14, 10);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
sun.shadow.camera.left = -10;
sun.shadow.camera.right = 10;
sun.shadow.camera.top = 10;
sun.shadow.camera.bottom = -10;
sun.shadow.bias = -0.0004;
scene.add(sun);

const lampLight = new T.PointLight(0xffb85e, 0, 14, 2);
lampLight.position.set(1.8, 3.4, 0.4);
lampLight.castShadow = false;
scene.add(lampLight);

// Cohesive street corner geometry (road, stepped curb, sidewalk, 90° brick & plaster building corner, lamp post, parked box car marked isMover=true)
const targets = new T.Group();
scene.add(targets);

const makeTex = (bg: string, fg: string, mode: 'road' | 'slab' | 'brick' | 'plaster') => {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
  let s = mode.length * 913;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  if (mode === 'brick') {
    for (let row = 0; row < 16; row++) {
      const y = row * 32;
      const off = (row % 2) * 32;
      for (let col = -1; col < 9; col++) {
        const v = Math.round((r() - 0.5) * 26);
        g.fillStyle = `rgb(${150 + v},${82 + Math.round(v * 0.5)},${64 + Math.round(v * 0.4)})`;
        g.fillRect(col * 64 + off + 3, y + 3, 58, 26);
      }
    }
  } else if (mode === 'slab') {
    g.strokeStyle = fg; g.lineWidth = 4;
    for (let y = 0; y < 512; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    for (let x = 0; x < 512; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
    for (let i = 0; i < 600; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * 512, r() * 512, 4, 4); }
  } else {
    for (let i = 0; i < 1200; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'; g.fillRect(r() * 512, r() * 512, 3, 3); }
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(mode === 'brick' ? 2 : 3, mode === 'brick' ? 2 : 3);
  return t;
};

const roadMat = new T.MeshStandardNodeMaterial({ map: makeTex('#4a4e54', '#383b40', 'road'), roughness: 0.88 });
const slabMat = new T.MeshStandardNodeMaterial({ map: makeTex('#aba599', '#777168', 'slab'), roughness: 0.86 });
const brickMat = new T.MeshStandardNodeMaterial({ map: makeTex('#8a7e72', '#645c54', 'brick'), roughness: 0.9 });
const plasterMat = new T.MeshStandardNodeMaterial({ map: makeTex('#cfc4b0', '#b5aa96', 'plaster'), roughness: 0.9 });

const road = new T.Mesh(new T.BoxGeometry(16, 0.2, 14), roadMat);
road.name = 'road'; road.position.set(0, -0.1, 1); road.receiveShadow = true;
const walkA = new T.Mesh(new T.BoxGeometry(11, 0.22, 4.4), slabMat);
walkA.name = 'sidewalk-front'; walkA.position.set(-2.5, 0.11, -3.2); walkA.receiveShadow = true; walkA.castShadow = true;
const walkB = new T.Mesh(new T.BoxGeometry(4.4, 0.22, 9.5), slabMat);
walkB.name = 'sidewalk-side'; walkB.position.set(1.2, 0.11, -0.8); walkB.receiveShadow = true; walkB.castShadow = true;
const wallA = new T.Mesh(new T.BoxGeometry(6.8, 4.6, 0.4), brickMat);
wallA.name = 'corner-brick-wall'; wallA.position.set(-3.4, 2.3, -3.4); wallA.receiveShadow = true; wallA.castShadow = true;
const wallB = new T.Mesh(new T.BoxGeometry(0.4, 4.6, 5.2), plasterMat);
wallB.name = 'corner-plaster-wall'; wallB.position.set(-0.2, 2.3, -6.0); wallB.receiveShadow = true; wallB.castShadow = true;
targets.add(road, walkA, walkB, wallA, wallB);

// Passing mover car (marked `isMover=true` so placed decals never bleed onto it unless asked!)
const moverCar = new T.Mesh(new T.BoxGeometry(1.7, 0.85, 3.6), new T.MeshStandardNodeMaterial({ color: 0x3b7ea1, roughness: 0.28, metalness: 0.35 }));
moverCar.name = 'passing-car';
moverCar.userData.isMover = true;
moverCar.position.set(4.5, 0.52, 2.5);
moverCar.castShadow = true;
scene.add(moverCar);

// Streetlamp post
const pole = new T.Mesh(new T.CylinderGeometry(0.06, 0.08, 3.5, 8), new T.MeshStandardNodeMaterial({ color: 0x2f353b, roughness: 0.5, metalness: 0.6 }));
pole.position.set(1.8, 1.75, 0.4); pole.castShadow = true;
const bulbMat = new T.MeshStandardNodeMaterial({ color: 0xffe4ad, emissive: 0xffb84d, emissiveIntensity: 0.2, roughness: 0.2 });
const bulb = new T.Mesh(new T.BoxGeometry(0.28, 0.2, 0.28), bulbMat);
bulb.position.set(1.8, 3.55, 0.4);
scene.add(pole, bulb);

// Placed decals set (single draw call for all stamps!)
const atlasTex = buildStreetDecalTextures();
const decalSet = new placedDecals.PlacedDecalSet(STREET_DECAL_ATLAS, {
  albedo: atlasTex.albedo,
  normal: atlasTex.normal,
  roughness: atlasTex.roughness,
});
scene.add(decalSet.mesh);

const seedDecals: placedDecals.PlacedDecalSpec[] = [
  { id: 's_oil_road', kind: 'oil_stain', position: [2.4, 0.0, 2.0], normal: [0, 1, 0], angle: 0.4, size: [1.8, 2.2, 0.5], layer: 0, opacity: 0.9, wear: 0.2, seed: 11 },
  { id: 's_arrow', kind: 'arrow_stencil', position: [4.2, 0.0, 0.8], normal: [0, 1, 0], angle: Math.PI * 0.5, size: [1.4, 2.2, 0.5], layer: 2, opacity: 0.92, wear: 0.35, seed: 22 },
  // Wraps over the stepped curb from road onto sidewalk!
  { id: 's_curb_wrap', kind: 'curb_paint', position: [3.2, 0.14, -1.0], normal: [0, 0.65, 0.76], angle: 0, size: [2.6, 0.65, 1.1], layer: 2, opacity: 0.95, wear: 0.25, seed: 33 },
  // Wraps right around the protruding 90° brick & plaster building corner!
  { id: 's_corner_grime', kind: 'grime_drip', position: [0.0, 2.0, -3.2], normal: [0.707, 0, 0.707], size: [1.5, 2.4, 1.4], layer: 1, opacity: 0.9, wear: 0.15, seed: 44 },
  { id: 's_poster', kind: 'poster_a', position: [-2.0, 1.65, -3.2], normal: [0, 0, 1], size: [1.05, 1.42, 0.5], layer: 3, opacity: 0.98, wear: 0.12, seed: 55 },
  { id: 's_crack', kind: 'plaster_crack', position: [0.0, 1.65, -4.7], normal: [1, 0, 0], size: [1.4, 1.5, 0.5], layer: 1, opacity: 0.92, wear: 0.1, seed: 66 },
  { id: 's_tag', kind: 'chalk_tag', position: [-0.95, 1.15, -3.2], normal: [0, 0, 1], size: [1.15, 0.95, 0.5], layer: 4, opacity: 0.95, wear: 0.25, seed: 77 },
  { id: 's_damp', kind: 'damp_patch', position: [1.1, 0.22, -2.0], normal: [0, 1, 0], size: [2.0, 1.8, 0.5], layer: 0, opacity: 0.8, wear: 0.1, seed: 88 },
  { id: 's_curb_grime', kind: 'grime_drip', position: [-1.8, 0.16, -0.98], normal: [0, 0.65, 0.76], size: [1.8, 0.7, 0.9], layer: 1, opacity: 0.88, wear: 0.2, seed: 99 },
];
decalSet.loadJSON({ version: 1, atlas: STREET_DECAL_ATLAS, decals: seedDecals }, [targets]);

let decalsOn = true;
let lightMode: 'day' | 'dusk' | 'night' = 'day';
let wetOn = false;
let clickCount = 0;

const elStats = document.getElementById('dc-stats')!;
const elOn = document.getElementById('dc-on')!;
const elLight = document.getElementById('dc-light')!;
const elWet = document.getElementById('dc-wet')!;
const elKind = document.getElementById('dc-kind') as HTMLSelectElement;

const updateStats = () => {
  const s = decalSet.stats();
  elStats.textContent = `${s.count} decals · ${s.triangles} tris · ${s.drawCalls} draw · ${(s.geometryBytes / 1024).toFixed(0)} KB`;
};
updateStats();

const applyLight = (mode: 'day' | 'dusk' | 'night') => {
  lightMode = mode;
  elLight.textContent = mode === 'day' ? 'Day' : mode === 'dusk' ? 'Dusk' : 'Night';
  if (mode === 'day') {
    scene.background = new T.Color(0x9fbcd8);
    (scene.fog as T.Fog).color.setHex(0xa8bfd4);
    sun.intensity = 2.4; sun.color.setHex(0xfff0d0); sun.position.set(9, 14, 10);
    hemi.intensity = 0.9; lampLight.intensity = 0; bulbMat.emissiveIntensity = 0.2;
  } else if (mode === 'dusk') {
    scene.background = new T.Color(0xc98a63);
    (scene.fog as T.Fog).color.setHex(0xb47b5b);
    sun.intensity = 1.6; sun.color.setHex(0xffb46b); sun.position.set(14, 3.2, 6);
    hemi.intensity = 0.45; lampLight.intensity = 18; bulbMat.emissiveIntensity = 2.2;
  } else {
    scene.background = new T.Color(0x161d2b);
    (scene.fog as T.Fog).color.setHex(0x1a2232);
    sun.intensity = 0.25; sun.color.setHex(0x6d89c2); sun.position.set(-8, 12, 6);
    hemi.intensity = 0.24; lampLight.intensity = 34; bulbMat.emissiveIntensity = 3.2;
  }
};

const applyWet = (on: boolean) => {
  wetOn = on;
  elWet.setAttribute('aria-pressed', String(on));
  decalSet.wetness.value = on ? 1 : 0;
  roadMat.roughness = on ? 0.24 : 0.88;
  slabMat.roughness = on ? 0.34 : 0.86;
  brickMat.roughness = on ? 0.46 : 0.9;
  plasterMat.roughness = on ? 0.48 : 0.9;
};

const load200 = () => {
  const list = [...seedDecals];
  for (let i = 0; i < 191; i++) {
    const kind = STREET_DECAL_ATLAS.entries[i % STREET_DECAL_ATLAS.entries.length].id;
    const onWall = i % 3 === 0;
    list.push({
      id: `bulk_${i}`,
      kind,
      position: onWall
        ? (i % 2 === 0 ? [-6.2 + (i % 19) * 0.32, 0.6 + ((i * 7) % 34) * 0.1, -3.4] : [0.2, 0.6 + ((i * 5) % 34) * 0.1, -3.0 + (i % 21) * 0.28])
        : [-5.5 + (i % 24) * 0.52, 0.02, -0.5 + Math.floor(i / 24) * 0.72],
      normal: onWall ? (i % 2 === 0 ? [0, 0, 1] : [1, 0, 0]) : [0, 1, 0],
      angle: (i * 0.73) % (Math.PI * 2),
      size: [0.85, 0.85, 0.45],
      layer: i % 6,
      opacity: 0.72 + (i % 4) * 0.07,
      wear: (i % 8) * 0.08,
      seed: 100 + i,
    });
  }
  decalSet.loadJSON({ version: 1, atlas: STREET_DECAL_ATLAS, decals: list }, [targets]);
  updateStats();
};

const lab = createLab('decals', [
  { kind: 'toggle', id: 'on', label: 'Placed decals', value: true, onChange: (v) => { decalsOn = v; decalSet.mesh.visible = v && decalSet.stats().count > 0; elOn.setAttribute('aria-pressed', String(v)); elOn.textContent = v ? 'Decals ON' : 'Decals OFF'; } },
  { kind: 'toggle', id: 'wet', label: 'Rain / wet surfaces', value: false, onChange: applyWet },
  { kind: 'select', id: 'light', label: 'Lighting', value: 'day', options: [{ value: 'day', label: 'Day' }, { value: 'dusk', label: 'Low sun' }, { value: 'night', label: 'Night lamp' }], onChange: (v) => applyLight(v as 'day' | 'dusk' | 'night') },
], { tier });
lab.setBackend(info.backendName);
if (!new URLSearchParams(location.search).has('tab')) lab.panel.classList.add('collapsed');
lab.apply();

elOn.onclick = () => {
  decalsOn = !decalsOn;
  decalSet.mesh.visible = decalsOn && decalSet.stats().count > 0;
  elOn.setAttribute('aria-pressed', String(decalsOn));
  elOn.textContent = decalsOn ? 'Decals ON' : 'Decals OFF';
};
elLight.onclick = () => applyLight(lightMode === 'day' ? 'dusk' : lightMode === 'dusk' ? 'night' : 'day');
elWet.onclick = () => applyWet(!wetOn);
document.getElementById('dc-200')!.onclick = load200;
document.getElementById('dc-clear')!.onclick = () => { decalSet.clear(); updateStats(); };

// Click anywhere on wall, curb, or road to stick a decal live (normal-aligned, wrapping corners!)
const ray = new T.Raycaster();
let downX = 0, downY = 0;
canvas.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
canvas.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
  ray.setFromCamera(new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const hits = ray.intersectObject(targets, true);
  if (!hits.length) return;
  const h = hits[0];
  const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new T.Vector3(0, 1, 0);
  const entry = STREET_DECAL_ATLAS.entries.find((x) => x.id === elKind.value) ?? STREET_DECAL_ATLAS.entries[0];
  decalSet.place({
    id: `click_${++clickCount}`,
    kind: entry.id,
    position: [h.point.x, h.point.y, h.point.z],
    normal: [n.x, n.y, n.z],
    angle: (clickCount * 0.41) % (Math.PI * 2),
    size: entry.defaultSize ?? [1.2, 1.2, 0.5],
    layer: entry.defaultLayer ?? 2,
    opacity: 0.92,
    wear: 0.18,
    seed: 500 + clickCount,
  }, [targets]);
  decalSet.rebuild();
  updateStats();
});

await load.step('shaders');
bindViewportResize(canvas, (w, h) => {
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
});
renderer.render(scene, camera);
await load.done();

let t0 = measuring ? 0 : performance.now();
let raf = 0;
const loop = (now: number) => {
  const dt = Math.min(0.05, (now - t0) / 1000);
  t0 = now;
  moverCar.position.z = ((now * 0.0022) % 10) - 3;
  controls.update(dt);
  renderer.render(scene, camera);
  if (!measuring) raf = requestAnimationFrame(loop);
};
if (measuring) meter({ renderer })!(loop);
else raf = requestAnimationFrame(loop);

(window as unknown as Record<string, unknown>).__decals = {
  backend: info.backendName,
  setView(cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) {
    camera.position.set(cx, cy, cz);
    controls.target.set(tx, ty, tz);
    controls.update();
    renderer.render(scene, camera);
  },
  setLight: (m: 'day' | 'dusk' | 'night') => { applyLight(m); renderer.render(scene, camera); },
  setWet: (w: boolean) => { applyWet(w); renderer.render(scene, camera); },
  setOn: (on: boolean) => { decalsOn = on; decalSet.mesh.visible = on && decalSet.stats().count > 0; renderer.render(scene, camera); },
  load200: () => { load200(); renderer.render(scene, camera); },
  stats: () => decalSet.stats(),
  async measureMs(frames = 60) {
    for (let i = 0; i < 15; i++) await new Promise((r) => requestAnimationFrame(r));
    const dts: number[] = [];
    let last = performance.now();
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      dts.push(now - last);
      last = now;
    }
    dts.sort((a, b) => a - b);
    return { medMs: +dts[Math.floor(dts.length * 0.5)].toFixed(2), p95Ms: +dts[Math.floor(dts.length * 0.95)].toFixed(2) };
  },
};

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(raf);
  decalSet.dispose();
  atlasTex.dispose();
});
