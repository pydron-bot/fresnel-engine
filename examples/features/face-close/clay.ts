/**
 * Bare sculptor's clay verification gate for Job 175 (`feat/face-close`).
 * Renders 3 women and 2 men of Meta's MHR v1.2.2 LOD 1 close-up head
 * across front, three-quarter, and side views — NO skin shader, NO hair yet —
 * with simple matte eyeball spheres (subtle dark iris ring to verify lid height).
 */
import * as THREE from 'three/webgpu';
import { gpu } from '../../../src/index';
import { loadMhrHeadModel, type MhrHeadIdentity } from '../../../src/experimental/faceClose/mhrHead';

const query = new URLSearchParams(location.search);
const personIdx = query.get('person') !== null ? Number(query.get('person')) : -1;
const angleMode = query.get('angle') ?? 'grid'; // 'grid' | 'front' | 'qtr' | 'side'
const lidClose = Number(query.get('lid') ?? 0.14);

interface SubjectSpec {
  name: string;
  id: MhrHeadIdentity;
}

export const CLAY_SUBJECTS: readonly SubjectSpec[] = [
  {
    name: 'Woman A (baseline fem=1, wt=-0.45)',
    id: {
      feminine: 1.0,
      weight: -0.45,
      expressions: { eyesClosed_L: lidClose, eyesClosed_R: lidClose, lipCornerPuller_L: 0.06, lipCornerPuller_R: 0.06 },
    },
  },
  {
    name: 'Woman B (softer jaw, high cheek)',
    id: {
      feminine: 1.15,
      weight: -0.55,
      shape: { 20: -0.35, 21: -0.30, 22: 0.45, 24: 0.35, 28: -0.30, 30: -0.35 },
      expressions: { eyesClosed_L: lidClose, eyesClosed_R: lidClose, lipCornerPuller_L: 0.10, lipCornerPuller_R: 0.10 },
    },
  },
  {
    name: 'Woman C (slim oval, delicate nose)',
    id: {
      feminine: 1.0,
      weight: -0.75,
      shape: { 20: -0.55, 21: -0.25, 23: -0.45, 24: 0.25, 26: -0.35, 28: -0.45, 31: 0.30 },
      expressions: { eyesClosed_L: lidClose, eyesClosed_R: lidClose, lipCornerPuller_L: 0.05, lipCornerPuller_R: 0.05 },
    },
  },
  {
    name: 'Man A (baseline fem=-1, wt=0.15)',
    id: {
      feminine: -1.0,
      weight: 0.15,
      expressions: { eyesClosed_L: lidClose * 0.8, eyesClosed_R: lidClose * 0.8 },
    },
  },
  {
    name: 'Man B (lean angular, fem=-1.05)',
    id: {
      feminine: -1.05,
      weight: -0.35,
      shape: { 20: 0.35, 21: 0.35, 22: 0.40, 24: -0.25, 28: 0.30 },
      expressions: { eyesClosed_L: lidClose * 0.8, eyesClosed_R: lidClose * 0.8 },
    },
  },
];

const info = await gpu.createGpuRenderer({ antialias: true });
const renderer = info.renderer;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x23262c);

const hemi = new THREE.HemisphereLight(0xdfe6f0, 0x3b3835, 0.78);
const key = new THREE.DirectionalLight(0xfff4e6, 2.55);
key.position.set(-1.3, 1.15, 1.6);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -0.8, right: 0.8, top: 0.6, bottom: -0.6, near: 0.2, far: 6 });
key.shadow.normalBias = 0.002;
const rim = new THREE.DirectionalLight(0xc9dfff, 1.05);
rim.position.set(1.4, 0.7, -1.3);
const fill = new THREE.DirectionalLight(0xe0d8cf, 0.55);
fill.position.set(1.8, 0.3, 1.5);
scene.add(hemi, key, rim, fill);

const clayMat = new THREE.MeshStandardMaterial({
  color: 0xbbaea3,
  roughness: 0.66,
  metalness: 0.0,
  side: THREE.DoubleSide,
});
function makeClayEyeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e2dfdb';
  ctx.fillRect(0, 0, 256, 128);
  // Three.js SphereGeometry UV: u=0.25 -> +X, u=0.5 -> -Z? Actually rotate -PI/2 so u=0.5 faces +Z!
  const cx = 128, cy = 64;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 18);
  g.addColorStop(0.0, '#101012');
  g.addColorStop(0.34, '#101012');
  g.addColorStop(0.38, '#5a5047');
  g.addColorStop(0.84, '#4b4139');
  g.addColorStop(0.95, '#25211e');
  g.addColorStop(1.0, '#e2dfdb');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 18, 0, Math.PI * 2); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const eyeTex = makeClayEyeTexture();
const scleraMat = new THREE.MeshStandardMaterial({ map: eyeTex, roughness: 0.14, metalness: 0.0 });

const model = await loadMhrHeadModel(new URL('../../../src/experimental/faceClose/mhr-head.body', import.meta.url));
const eyeGeo = new THREE.SphereGeometry(1, 32, 24);
eyeGeo.rotateY(-Math.PI / 2);

function makeClayHead(spec: SubjectSpec): THREE.Group {
  const bundle = model.buildHeadBundle(spec.id, { clay: true });
  const g = new THREE.Group();
  const head = new THREE.Mesh(bundle.data.skinGeometry, clayMat);
  head.castShadow = true;
  head.receiveShadow = true;
  g.add(head);

  for (const eye of [bundle.data.leftEye, bundle.data.rightEye]) {
    const s = new THREE.Mesh(eyeGeo, scleraMat);
    s.position.copy(eye.center);
    s.scale.setScalar(eye.radius);
    g.add(s);
  }
  return g;
}

const heads = CLAY_SUBJECTS.map((s) => makeClayHead(s));
for (const h of heads) { h.visible = false; scene.add(h); }

const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 0.05, 5);

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener('resize', resize);

function renderGrid(): void {
  const w = window.innerWidth, h = window.innerHeight;
  const cols = 3; // front, 3/4, side
  const rows = heads.length;
  const cw = w / cols, ch = h / rows;
  const prevAuto = renderer.autoClear;
  renderer.setScissorTest(true);
  renderer.autoClear = false;
  const angles = [0, 36 * Math.PI / 180, 90 * Math.PI / 180];
  camera.aspect = cw / ch;
  camera.updateProjectionMatrix();
  for (let r = 0; r < rows; r++) {
    for (const hh of heads) hh.visible = false;
    heads[r].visible = true;
    for (let c = 0; c < cols; c++) {
      const x = Math.round(c * cw), y = Math.round((rows - 1 - r) * ch);
      const pw = Math.round((c + 1) * cw) - x, ph = Math.round((rows - r) * ch) - y;
      renderer.setViewport(x, y, pw, ph);
      renderer.setScissor(x, y, pw, ph);
      const ang = angles[c];
      const dist = 0.68;
      const targetY = -0.025;
      camera.position.set(Math.sin(ang) * dist, targetY + 0.015, Math.cos(ang) * dist);
      camera.lookAt(0, targetY, 0.02);
      renderer.clear();
      renderer.render(scene, camera);
    }
  }
  renderer.setScissorTest(false);
  renderer.autoClear = prevAuto;
}

function renderSingle(): void {
  const idx = Math.max(0, Math.min(heads.length - 1, personIdx));
  for (const hh of heads) hh.visible = false;
  heads[idx].visible = true;
  const ang = angleMode === 'side' ? Math.PI / 2 : angleMode === 'qtr' ? 35 * Math.PI / 180 : 0;
  const dist = idx >= 3 ? 0.72 : 0.65;
  const targetY = idx >= 3 ? -0.012 : -0.022;
  camera.position.set(Math.sin(ang) * dist, targetY + 0.012, Math.cos(ang) * dist);
  camera.lookAt(0, targetY, 0.02);
  renderer.render(scene, camera);
}

const hud = document.getElementById('hud')!;
hud.textContent = `MHR LOD 1 clay gate · ${model.vertexCount} verts / ${model.faceCount} tris · ${(model.byteLength / 1024).toFixed(1)} KB raw · ${info.backendName} · lid=${lidClose}`;
if (personIdx >= 0) renderSingle();
else renderGrid();

(window as unknown as Record<string, unknown>).__clayReady = {
  verts: model.vertexCount,
  faces: model.faceCount,
  bytes: model.byteLength,
  backend: info.backendName,
  subjects: CLAY_SUBJECTS.map((s) => s.name),
};
