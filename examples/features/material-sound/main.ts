import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Things That Sound Like What They Are (Job 150).
 * 12 real recipes from `src/experimental/materialsShelf/` in 3 sizes (`small`, `medium`, `large`)
 * and 4 shapes (`plate`, `bar`, `drum`, `block`) to tap, drop, scrape, roll, crumple, break, or
 * cut in half (`Half Plank`). Web Audio synthesizes up to 24 simultaneous sounds.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createShelfMaterial } from '../../../src/experimental/materialsShelf';
import {
  computeModalSpec,
  MATERIAL_ACOUSTICS,
  MaterialSoundEngine,
  MAX_MATERIAL_VOICES,
  measurePeakHz,
  renderHitToPcm,
  type ExcitationKind,
  type MaterialSize,
  type ObjectShape,
  type OutputProfile,
} from '../../../src/experimental/materialSound';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let currentSize: MaterialSize = (params.get('size') as MaterialSize) || 'medium';
let currentAction: ExcitationKind = 'hit';
let materialAware = params.get('before') !== '1';
let outputProfile: OutputProfile = params.get('output') === 'speaker' ? 'speaker' : 'headphones';
let halfPlank = false;

const backendEl = document.getElementById('backend')!;
const statsEl = document.getElementById('stats')!;
const labelsEl = document.getElementById('labels')!;
const scopeCanvas = document.getElementById('scope') as HTMLCanvasElement;
const scopeCtx = scopeCanvas.getContext('2d')!;

let audio: MaterialSoundEngine | undefined;
function startSound() {
  audio ??= new MaterialSoundEngine();
  audio.setMaterialAware(materialAware);
  audio.setOutputProfile(outputProfile);
  void audio.ensureRunning();
  return audio;
}
const phone = params.get('tier') === 'phone' || matchMedia('(pointer: coarse)').matches;
if (phone && !params.has('output')) outputProfile = 'speaker';

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.25 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = !phone;
await renderer.init();
watchGraphics(renderer);
document.body.appendChild(renderer.domElement);
const isWebGPU = !(renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend;
backendEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL2';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141b26);
scene.fog = new THREE.Fog(0x141b26, 16, 42);
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 80);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
function fitBench() {
  const w = innerWidth,
    h = innerHeight;
  const narrow = w <= 600;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.clearViewOffset();
  if (narrow) {
    const distance = Math.max(16, (13.7 * h) / w);
    camera.position.set(0, distance * 0.68, distance * 0.78);
    camera.setViewOffset(w, h, 0, h * 0.215, w, h);
  } else {
    camera.position.set(0.0, 4.1, 8.2);
  }
  controls.target.set(narrow ? 0 : 0.0, 0.25, 0.0);
  controls.update();
}
fitBench();
window.addEventListener('resize', fitBench);

// Crisp workshop studio lighting
scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x334155, 1.45));
const key = new THREE.DirectionalLight(0xfff4e0, 2.5);
key.position.set(6, 10, 8);
key.castShadow = true;
key.shadow.autoUpdate = false;
key.shadow.needsUpdate = true;
key.shadow.mapSize.set(1024, 1024);
scene.add(key);
const rim = new THREE.DirectionalLight(0x9ec5ff, 1.1);
rim.position.set(-8, 6, -6);
scene.add(rim);

// Generate procedural studio PMREM env map so chrome/glass/copper shine crisply!
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x3a4a62);
const ePanel1 = new THREE.Mesh(
  new THREE.PlaneGeometry(18, 8),
  new THREE.MeshBasicMaterial({ color: 0xffffff }),
);
ePanel1.position.set(0, 7, 10);
ePanel1.lookAt(0, 0, 0);
envScene.add(ePanel1);
const ePanel2 = new THREE.Mesh(
  new THREE.PlaneGeometry(16, 6),
  new THREE.MeshBasicMaterial({ color: 0xffe4c4 }),
);
ePanel2.position.set(10, 5, -6);
ePanel2.lookAt(0, 0, 0);
envScene.add(ePanel2);
scene.environment = pmrem.fromScene(envScene, 0.04).texture;
pmrem.dispose();

// Studio oak/slate workbench
const benchMat = new THREE.MeshStandardMaterial({ color: 0x262f3d, roughness: 0.72, metalness: 0.08 });
const bench = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.3, 6.2), benchMat);
bench.position.set(0, -0.15, 0);
bench.receiveShadow = true;
scene.add(bench);
const grid = new THREE.GridHelper(11.4, 24, 0x475569, 0x334155);
grid.position.y = 0.005;
scene.add(grid);

interface ItemRec {
  recipeId: string;
  label: string;
  shape: ObjectShape;
  mesh: THREE.Mesh;
  baseY: number;
  basePos: THREE.Vector3;
  pan: number;
  labelEl: HTMLDivElement;
  wobble: number;
  dropVel: number;
  dropY: number;
  brokenTimer: number;
  shardGroup: THREE.Group | null;
}

const items: ItemRec[] = [];
const shelfMats = new Map<string, ReturnType<typeof createShelfMaterial>>();
const itemGroup = new THREE.Group();
scene.add(itemGroup);

function buildShapeGeo(
  shape: ObjectShape,
  size: MaterialSize,
  cutHalf: boolean,
): { geo: THREE.BufferGeometry; h: number } {
  const s = size === 'small' ? 0.56 : size === 'large' ? 1.38 : 1.0;
  if (shape === 'drum') {
    const h = 0.85 * s;
    return { geo: new THREE.CylinderGeometry(0.32 * s, 0.32 * s, h, 24), h };
  }
  if (shape === 'bar') {
    const len = 1.05 * s * (cutHalf ? 0.5 : 1.0);
    return { geo: new THREE.BoxGeometry(len, 0.14 * s, 0.32 * s), h: 0.14 * s };
  }
  if (shape === 'plate') {
    const h = 0.72 * s;
    return { geo: new THREE.BoxGeometry(0.72 * s, h, 0.075 * s), h };
  }
  const h = 0.44 * s;
  return { geo: new THREE.BoxGeometry(0.62 * s, h, 0.42 * s), h };
}

const shardShape = new THREE.BoxGeometry(0.16, 0.08, 0.14);
let scopeKey = '';
function rebuildItems(): void {
  for (const item of items) item.mesh.geometry.dispose();
  while (itemGroup.children.length) itemGroup.remove(itemGroup.children[0]);
  items.length = 0;
  labelsEl.innerHTML = '';
  key.shadow.needsUpdate = true;
  scopeKey = '';

  const cols = 4;
  for (let i = 0; i < MATERIAL_ACOUSTICS.length; i++) {
    const prof = MATERIAL_ACOUSTICS[i];
    let inst = shelfMats.get(prof.recipeId);
    if (!inst) {
      inst = createShelfMaterial(prof.recipeId);
      shelfMats.set(prof.recipeId, inst);
    }
    const { geo, h } = buildShapeGeo(
      prof.defaultShape,
      currentSize,
      halfPlank && prof.defaultShape === 'bar',
    );
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = (col - 1.5) * 2.55;
    const z = (row - 1.0) * 1.95;
    const m = new THREE.Mesh(geo, inst.material);
    m.position.set(x, h * 0.5, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.itemIdx = i;
    itemGroup.add(m);

    const lbl = document.createElement('div');
    lbl.className = 'lbl';
    lbl.textContent = prof.label;
    labelsEl.appendChild(lbl);

    items.push({
      recipeId: prof.recipeId,
      label: prof.label,
      shape: prof.defaultShape,
      mesh: m,
      baseY: h * 0.5,
      basePos: new THREE.Vector3(x, h * 0.5, z),
      pan: Math.max(-0.85, Math.min(0.85, x / 4.2)),
      labelEl: lbl,
      wobble: 0,
      dropVel: 0,
      dropY: 0,
      brokenTimer: 0,
      shardGroup: null,
    });
  }
}

let lastStats = 'Tap an object to hear it. Try cutting the oak plank in half.';
let lastPeakHz = 0;
let lastCpuMs = 0;
let lastActionSpec = {
  recipeId: 'glass_clear',
  size: 'medium' as MaterialSize,
  shape: 'plate' as ObjectShape,
  kind: 'hit' as ExcitationKind,
};

function triggerItem(rec: ItemRec, kind: ExcitationKind = currentAction, hitPos = 0.35): void {
  const engine = startSound();
  if (kind === 'drop') {
    rec.dropY = 1.65;
    rec.dropVel = 0;
    statsEl.textContent = 'Dropping ' + rec.label + '…';
    return;
  }
  const lenScale = halfPlank && rec.shape === 'bar' ? 0.5 : 1.0;
  const tel = engine.trigger({
    recipeId: rec.recipeId,
    size: currentSize,
    shape: rec.shape,
    kind,
    velocity: kind === 'break' ? 1.0 : 0.85,
    hitPos,
    pan: rec.pan,
    lengthScale: lenScale,
  });
  const measuredHz = tel.peakHz;
  lastPeakHz = measuredHz;
  lastCpuMs = tel.cpuMs;
  lastActionSpec = { recipeId: rec.recipeId, size: currentSize, shape: rec.shape, kind };

  if (kind === 'break') {
    rec.brokenTimer = 2.4;
    if (rec.shardGroup) itemGroup.remove(rec.shardGroup);
    const sg = new THREE.Group();
    sg.position.set(rec.basePos.x, 0.12, rec.basePos.z);
    const mat = shelfMats.get(rec.recipeId)!.material;
    const sGeo = shardShape;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const sh = new THREE.Mesh(sGeo, mat);
      sh.position.set(Math.cos(a) * 0.28, 0.04, Math.sin(a) * 0.28);
      sh.rotation.set(a, k * 1.1, k * 0.5);
      sg.add(sh);
    }
    rec.shardGroup = sg;
    rec.mesh.visible = false;
    itemGroup.add(sg);
    key.shadow.needsUpdate = true;
  }
  rec.wobble = 1.0;
  lastStats = `${rec.label} (${currentSize}${lenScale < 1 ? ' half' : ''}, ${kind}) · ${materialAware ? 'AFTER' : 'BEFORE'} · ${outputProfile} · f₀=${tel.fundamentalHz} Hz · mode=${measuredHz} Hz · voices ${tel.activeVoices}/${MAX_MATERIAL_VOICES} · CPU ${tel.cpuMs} ms`;
  statsEl.textContent = lastStats;
}

// Raycast clicking on any 3D object
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let drag: { id: number; rec: ItemRec; time: number; x: number; y: number; kind: ExcitationKind } | undefined;
renderer.domElement.addEventListener(
  'pointerdown',
  (e) => {
    if (drag) return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(
      items.map((it) => it.mesh),
      false,
    );
    if (hits.length > 0) {
      const idx = hits[0].object.userData.itemIdx as number;
      const rec = items[idx];
      const hp = hits[0].point;
      const hitPos = Math.max(0.08, Math.min(0.92, (hp.y - (rec.basePos.y - 0.35)) / 0.7));
      triggerItem(rec, currentAction, hitPos);
      if (currentAction === 'scrape' || currentAction === 'roll') {
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        drag = { id: e.pointerId, rec, time: e.timeStamp, x: e.clientX, y: e.clientY, kind: currentAction };
      }
    }
  },
  true,
);
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id || e.timeStamp - drag.time < 135 || !items.includes(drag.rec)) return;
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
  triggerItem(drag.rec, drag.kind);
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.time = e.timeStamp;
});
renderer.domElement.addEventListener('lostpointercapture', (e) => {
  if (drag?.id !== e.pointerId) return;
  drag = undefined;
  controls.enabled = true;
});

// UI wiring
const syncUI = () => {
  document.getElementById('mAfter')?.classList.toggle('active', materialAware);
  document.getElementById('mBefore')?.classList.toggle('active', !materialAware);
  document.getElementById('oHP')?.classList.toggle('active', outputProfile === 'headphones');
  document.getElementById('oSP')?.classList.toggle('active', outputProfile === 'speaker');
  document.getElementById('sSmall')?.classList.toggle('active', currentSize === 'small');
  document.getElementById('sMed')?.classList.toggle('active', currentSize === 'medium');
  document.getElementById('sLarge')?.classList.toggle('active', currentSize === 'large');
  document.getElementById('halfBtn')?.classList.toggle('active', halfPlank);
  for (const [id, k] of [
    ['actHit', 'hit'],
    ['actDrop', 'drop'],
    ['actScrape', 'scrape'],
    ['actRoll', 'roll'],
    ['actCrumple', 'crumple'],
    ['actBreak', 'break'],
  ] as const) {
    document.getElementById(id)?.classList.toggle('active', currentAction === k);
  }
};

document.getElementById('mAfter')!.onclick = () => {
  materialAware = true;
  audio?.setMaterialAware(true);
  syncUI();
  triggerItem(items[0], 'hit');
};
document.getElementById('mBefore')!.onclick = () => {
  materialAware = false;
  audio?.setMaterialAware(false);
  syncUI();
  triggerItem(items[0], 'hit');
};
document.getElementById('oHP')!.onclick = () => {
  outputProfile = 'headphones';
  audio?.setOutputProfile('headphones');
  syncUI();
};
document.getElementById('oSP')!.onclick = () => {
  outputProfile = 'speaker';
  audio?.setOutputProfile('speaker');
  syncUI();
};
document.getElementById('sSmall')!.onclick = () => {
  currentSize = 'small';
  syncUI();
  rebuildItems();
  triggerItem(items[0], 'hit');
};
document.getElementById('sMed')!.onclick = () => {
  currentSize = 'medium';
  syncUI();
  rebuildItems();
  triggerItem(items[0], 'hit');
};
document.getElementById('sLarge')!.onclick = () => {
  currentSize = 'large';
  syncUI();
  rebuildItems();
  triggerItem(items[1], 'hit');
};
document.getElementById('halfBtn')!.onclick = () => {
  halfPlank = !halfPlank;
  syncUI();
  rebuildItems();
  triggerItem(items[5], 'hit');
};
for (const [id, k] of [
  ['actHit', 'hit'],
  ['actDrop', 'drop'],
  ['actScrape', 'scrape'],
  ['actRoll', 'roll'],
  ['actCrumple', 'crumple'],
  ['actBreak', 'break'],
] as const) {
  document.getElementById(id)!.onclick = () => {
    currentAction = k;
    syncUI();
    triggerItem(items[k === 'break' ? 0 : 1], k);
  };
}
document.getElementById('stormBtn')!.onclick = () => {
  const engine = startSound();
  let maxActive = 0;
  let totalMs = 0;
  for (let i = 0; i < 40; i++) {
    const t = engine.trigger({
      recipeId: MATERIAL_ACOUSTICS[i % 12].recipeId,
      size: i % 3 === 0 ? 'small' : i % 3 === 1 ? 'medium' : 'large',
      kind: 'hit',
      velocity: 0.35 + (i / 40) * 0.65,
      pan: ((i % 7) - 3) * 0.25,
    });
    if (t.activeVoices > maxActive) maxActive = t.activeVoices;
    totalMs += t.cpuMs;
    items[i % 12].wobble = 0.85;
  }
  statsEl.textContent = `Storm 40 hits fired → capped at ${maxActive}/${MAX_MATERIAL_VOICES} active voices · total ${totalMs.toFixed(2)} ms (${(totalMs / 40).toFixed(3)} ms/hit)`;
};

syncUI();
rebuildItems();

// Draw spectrum + waveform bar inside HUD card (uses synthetic modal preview when AudioContext is suspended headless!)
function drawScope(): void {
  const w = scopeCanvas.width,
    h = scopeCanvas.height;
  scopeCtx.fillStyle = '#040810';
  scopeCtx.fillRect(0, 0, w, h);
  const spec = computeModalSpec(
    lastActionSpec.recipeId,
    lastActionSpec.size,
    lastActionSpec.shape,
    0.35,
    halfPlank && lastActionSpec.shape === 'bar' ? 0.5 : 1.0,
  );
  // Subtle frequency grid lines (100 Hz, 1 kHz, 4 kHz)
  scopeCtx.strokeStyle = 'rgba(148,163,184,0.16)';
  for (const hz of [100, 500, 1000, 3000, 8000]) {
    const x = (Math.log(hz / 40) / Math.log(12000 / 40)) * w;
    scopeCtx.beginPath();
    scopeCtx.moveTo(x, 0);
    scopeCtx.lineTo(x, h);
    scopeCtx.stroke();
  }
  if (!materialAware) {
    // Before: single generic 165 Hz thud spike
    const x = (Math.log(165 / 40) / Math.log(12000 / 40)) * w;
    scopeCtx.fillStyle = '#f97316';
    scopeCtx.fillRect(x - 4, h * 0.25, 8, h * 0.75);
  } else {
    for (let i = 0; i < spec.freqsHz.length; i++) {
      const f = spec.freqsHz[i];
      const x = (Math.log(Math.max(45, f) / 40) / Math.log(12000 / 40)) * w;
      const bh = Math.min(1, spec.amps[i] * 1.65) * (h - 10);
      scopeCtx.fillStyle = outputProfile === 'speaker' && f < 280 ? '#64748b' : '#38bdf8';
      scopeCtx.fillRect(x - 3, h - bh - 2, 6, bh);
    }
  }
  scopeCtx.fillStyle = '#cbd5e1';
  scopeCtx.font = '9px ui-monospace, monospace';
  scopeCtx.fillText(
    `f₀ ${Math.round(materialAware ? spec.fundamentalHz : 165)} Hz · ${materialAware ? 'MODAL' : 'GENERIC'} · ${outputProfile.toUpperCase()}`,
    6,
    11,
  );
}

const tmpV = new THREE.Vector3();
let frames = 0;
let prevT = measuring ? 0 : performance.now();
function loop(stamp: number): void {
  const now = measuring ? stamp : performance.now();
  const dt = Math.min(0.05, (now - prevT) / 1000);
  prevT = now;

  for (const rec of items) {
    if (rec.dropY > 0 || rec.dropVel !== 0) {
      rec.dropVel -= 14 * dt;
      rec.dropY += rec.dropVel * dt;
      if (rec.dropY <= 0) {
        if (rec.dropVel < -4) triggerItem(rec, 'hit');
        rec.dropY = 0;
        rec.dropVel = Math.abs(rec.dropVel) > 1.8 ? Math.abs(rec.dropVel) * 0.36 : 0;
        rec.wobble = 0.7;
      }
    }
    if (rec.wobble > 0.01) {
      rec.wobble *= Math.pow(0.04, dt);
      rec.mesh.rotation.z = Math.sin(now * 0.045) * rec.wobble * 0.08;
      rec.mesh.scale.setScalar(1 + Math.sin(now * 0.06) * rec.wobble * 0.04);
    } else {
      rec.mesh.rotation.z = 0;
      rec.mesh.scale.setScalar(1);
    }
    rec.mesh.position.y = rec.baseY + rec.dropY;
    if (rec.brokenTimer > 0) {
      rec.brokenTimer -= dt;
      if (rec.brokenTimer <= 0) {
        rec.mesh.visible = true;
        if (rec.shardGroup) {
          itemGroup.remove(rec.shardGroup);
          rec.shardGroup = null;
        }
        key.shadow.needsUpdate = true;
      }
    }
    tmpV.set(rec.basePos.x, rec.baseY + rec.dropY + 0.56, rec.basePos.z).project(camera);
    const vis = tmpV.z > -1 && tmpV.z < 1;
    rec.labelEl.style.display = vis ? 'block' : 'none';
    if (vis) {
      rec.labelEl.style.left = `${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px`;
      rec.labelEl.style.top = `${(-tmpV.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  }

  const nextScopeKey = `${materialAware}|${outputProfile}|${halfPlank}|${lastActionSpec.recipeId}|${lastActionSpec.size}|${lastActionSpec.shape}`;
  if (nextScopeKey !== scopeKey) {
    scopeKey = nextScopeKey;
    drawScope();
  }
  if (items.some((r) => r.dropY > 0 || r.dropVel !== 0 || r.wobble > 0.01)) {
    key.shadow.needsUpdate = true;
  }
  controls.update();
  renderer.render(scene, camera);
  frames++;

  const w = window as unknown as Record<string, unknown>;
  w.__ms = {
    frames,
    activeVoices: audio?.activeVoiceCount ?? 0,
    lastPeakHz,
    lastCpuMs,
    set: (cfg: {
      size?: MaterialSize;
      action?: ExcitationKind;
      aware?: boolean;
      output?: OutputProfile;
      half?: boolean;
      triggerIdx?: number;
      storm?: boolean;
    }) => {
      if (cfg.size) {
        currentSize = cfg.size;
        rebuildItems();
      }
      if (cfg.action) currentAction = cfg.action;
      if (typeof cfg.aware === 'boolean') {
        materialAware = cfg.aware;
        audio?.setMaterialAware(cfg.aware);
      }
      if (cfg.output) {
        outputProfile = cfg.output;
        audio?.setOutputProfile(cfg.output);
      }
      if (typeof cfg.half === 'boolean') {
        halfPlank = cfg.half;
        rebuildItems();
      }
      syncUI();
      if (typeof cfg.triggerIdx === 'number' && items[cfg.triggerIdx])
        triggerItem(items[cfg.triggerIdx], currentAction);
      if (cfg.storm) document.getElementById('stormBtn')?.click();
    },
    stats: () => statsEl.textContent,
    measureAll: () =>
      MATERIAL_ACOUSTICS.map((a) => ({
        id: a.recipeId,
        smallHz: Math.round(
          measurePeakHz(
            renderHitToPcm(computeModalSpec(a.recipeId, 'small', a.defaultShape), 48000, 0.3, true),
          ),
        ),
        medHz: Math.round(
          measurePeakHz(
            renderHitToPcm(computeModalSpec(a.recipeId, 'medium', a.defaultShape), 48000, 0.3, true),
          ),
        ),
        largeHz: Math.round(
          measurePeakHz(
            renderHitToPcm(computeModalSpec(a.recipeId, 'large', a.defaultShape), 48000, 0.3, true),
          ),
        ),
      })),
  };
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
