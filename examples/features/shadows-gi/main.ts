import { measuring, meter } from '../compare/measure';
/**
 * Feature page: virtual shadow maps (`buildVirtualShadowMap`) and probe + screen-space global illumination
 * (`buildGiSystem` with a scene-specific `GlobalSdf`), wired through `GamePipeline`'s `deps`.
 * A courtyard of coloured walls under a slatted pergola, with an avenue of obelisks running 180 m north so the paged
 * shadow tiers have something to cover. URL: `?az=`, `?el=`, `?fill=`, `?shadows=`, `?gi=`, `?strength=`, `?view=`,
 * `?split=1`, `?cam=`, `?drift=0`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { abs, float, Fn, length, max, min, vec3 } from 'three/tsl';
import { EngineLoop } from '../../../src/index';
import {
  buildGiSystem, buildVirtualShadowMap, GamePipeline, GameSky, tierFromUrlOrDevice,
  type GiMode, type GlobalSdf, type SdfSample,
} from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('shadows-gi', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---- initial chain settings come from the URL so the prewarm compiles the chain the page opens with
const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const GI_MODES: GiMode[] = ['SSGI + probes', 'probes only', 'sky visibility', 'off'];
const SHADOW_MODES = ['virtual (paged)', 'soft (PCF)', 'hard', 'off'];
const VIEWS = ['final', 'VSM shadow pages', 'GI source', 'GI probes', 'GI volumes'];
const defaultGi: GiMode = tier === 'high' || tier === 'ultra' ? 'SSGI + probes' : 'probes only';
const pick = <T extends string>(key: string, options: readonly T[], def: T): T => {
  const v = params.get(key);
  return v !== null && (options as readonly string[]).includes(v) ? v as T : def;
};
const initGi = pick('gi', GI_MODES, defaultGi);
const initShadows = pick('shadows', SHADOW_MODES, 'virtual (paged)');
const initView = pick('view', VIEWS, 'final');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.3, 600);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  tier,
  settings: { giMode: initGi, shadows: initShadows, view: initView === 'GI probes' ? 'final' : initView },
  onFatal: (m) => {
    load.fail(m);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
await load.step('scene');
const sky = new GameSky(scene, pipeline, { clouds: false });
sky.sunOverride = { azimuth: 140, elevation: 55 };

// ---- the courtyard (inside the GI probe grid, x −21…21, z −18…24) and its analytic SDF twin for the probes
interface Block { c: [number, number, number]; h: [number, number, number]; col: number; rough?: number }
const CX = 6;
const CZ = -6;
const blocks: Block[] = [
  { c: [CX - 5, 3, CZ - 1], h: [0.35, 3, 7.35], col: 0xc22a22 }, // west wall: red
  { c: [CX + 5, 0.7, CZ - 1], h: [0.35, 0.7, 7.35], col: 0x2a9d4a }, // east wall: low, green (lets the morning sun in)
  { c: [CX, 3, CZ - 8], h: [5.35, 3, 0.35], col: 0xe8e2d4 }, // north wall: cream
  { c: [CX - 3.2, 1, CZ - 5], h: [0.9, 1, 0.9], col: 0xf2f0ea }, // white plinth by the red wall
  { c: [CX + 3, 0.45, CZ + 1.5], h: [0.6, 0.45, 2], col: 0x2f5fd0 }, // blue bench by the green wall
  { c: [CX, 0.03, CZ - 1], h: [4.65, 0.03, 7], col: 0xd2642c }, // terracotta paving: the big sunlit bounce source
];
// pergola slats (shadow stripes); kept out of the GI SDF, which is a coarse proxy
const slats: Block[] = [];
for (let i = 0; i < 8; i++) slats.push({ c: [CX, 6.25, CZ - 7 + i * 1.75], h: [4.65, 0.12, 0.22], col: 0xd9d2c3 });
const SPHERE = { c: [CX + 0.5, 1.25, CZ - 3] as [number, number, number], r: 1.25 };

const floorCol = new THREE.Color(0x9c978f);
const albedo = (hex: number): [number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

const floorMat = new THREE.MeshStandardNodeMaterial({ color: floorCol, roughness: 0.85 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const boxGeo = new THREE.BoxGeometry(2, 2, 2);
for (const b of [...blocks, ...slats]) {
  const m = new THREE.Mesh(boxGeo, new THREE.MeshStandardNodeMaterial({ color: b.col, roughness: b.rough ?? 0.8 }));
  m.position.set(...b.c);
  m.scale.set(...b.h);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
}
const ball = new THREE.Mesh(new THREE.SphereGeometry(SPHERE.r, 48, 32), new THREE.MeshStandardNodeMaterial({ color: 0xf4f2ee, roughness: 0.6 }));
ball.position.set(...SPHERE.c);
ball.castShadow = ball.receiveShadow = true;
scene.add(ball);

// the avenue: 2 × 11 obelisks running north to z ≈ −190, one instanced draw, far beyond a 58 m shadow box
const obeliskGeo = new THREE.CylinderGeometry(0.35, 0.8, 12, 4, 1);
obeliskGeo.rotateY(Math.PI / 4);
obeliskGeo.translate(0, 6, 0);
const obelisks = new THREE.InstancedMesh(obeliskGeo, new THREE.MeshStandardNodeMaterial({ color: 0xcfc6b4, roughness: 0.75, flatShading: true }), 22);
{
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < 11; i++) {
    for (let s = 0; s < 2; s++) {
      mtx.makeTranslation(CX - 6 + s * 12, 0, CZ - 22 - i * 16);
      obelisks.setMatrixAt(i * 2 + s, mtx);
    }
  }
  obelisks.instanceMatrix.needsUpdate = true;
  obelisks.computeBoundingSphere();
  obelisks.castShadow = obelisks.receiveShadow = true;
}
scene.add(obelisks);

function sdBox(px: number, py: number, pz: number, b: Block): number {
  const qx = Math.abs(px - b.c[0]) - b.h[0];
  const qy = Math.abs(py - b.c[1]) - b.h[1];
  const qz = Math.abs(pz - b.c[2]) - b.h[2];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, Math.max(qy, qz)), 0);
}
const blockAlbedo = blocks.map((b) => albedo(b.col));
const floorAlb: [number, number, number] = [floorCol.r, floorCol.g, floorCol.b];
const ballAlb = albedo(0xf4f2ee);

/** The courtyard as a Global SDF: what the GI probes trace against (CPU) and the screen-space GI falls back to (TSL). */
const courtyardSdf: GlobalSdf = {
  evalCpu(px, py, pz): SdfSample {
    let d = py;
    let a = floorAlb;
    blocks.forEach((b, i) => {
      const db = sdBox(px, py, pz, b);
      if (db < d) { d = db; a = blockAlbedo[i]; }
    });
    const ds = Math.hypot(px - SPHERE.c[0], py - SPHERE.c[1], pz - SPHERE.c[2]) - SPHERE.r;
    if (ds < d) { d = ds; a = ballAlb; }
    return { d, ar: a[0], ag: a[1], ab: a[2], emR: 0, emG: 0, emB: 0 };
  },
  evalTsl: Fn(([p]: [N]) => {
    let d: N = p.y;
    for (const b of blocks) {
      const q = abs(p.sub(vec3(...b.c))).sub(vec3(...b.h));
      d = min(d, length(max(q, vec3(0))).add(min(max(q.x, max(q.y, q.z)), 0)));
    }
    return min(d, length(p.sub(vec3(...SPHERE.c))).sub(SPHERE.r));
  }) as unknown as (p: N) => N,
  // no covered interiors here (the pergola is open slats), so no leak-control volumes
  interiorTsl: Fn(() => float(0)) as unknown as (p: N) => N,
};

const gi = buildGiSystem(pipeline.world, scene, courtyardSdf);
const vsm = buildVirtualShadowMap();
pipeline.setDeps({ gi, vsmPages: vsm });
pipeline.hideFromPrePass(gi.probeVis);

// ---- cameras
const CAMS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  courtyard: { pos: [CX + 1.5, 4, CZ + 11], look: [CX - 0.8, 1.8, CZ - 4] },
  avenue: { pos: [CX - 22, 20, CZ + 18], look: [CX + 2, 0, CZ - 55] },
  top: { pos: [CX, 70, CZ - 34], look: [CX, 0, CZ - 35] },
};
let camKey = 'courtyard';
/** Camera drift: a slow orbit around the view's look point, so the shadow pages are exercised by a moving camera. */
let drift = true;
let driftT = 0;
const driftLook = new THREE.Vector3();
const driftOff = new THREE.Vector3();
/** Portrait screens get a wider vertical field of view, so the courtyard still fits side to side. */
function fitFov(): void {
  camera.fov = innerWidth < innerHeight ? 72 : 52;
  camera.updateProjectionMatrix();
}
function placeCamera(): void {
  fitFov();
  const c = CAMS[camKey];
  driftLook.set(...c.look);
  driftOff.set(...c.pos).sub(driftLook);
  driftT = 0;
  poseCamera();
}
/** Swing the camera ±25° around its look point (a pendulum, 40 s a period); `driftT = 0` is the preset pose. */
function poseCamera(): void {
  const a = Math.sin((driftT / 40) * Math.PI * 2) * THREE.MathUtils.degToRad(25);
  camera.position.copy(driftOff).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a).add(driftLook);
  camera.lookAt(driftLook);
}

// ---- controls
let giMode: GiMode = initGi;
let lastOnMode: GiMode = initGi === 'off' ? defaultGi : initGi;
let skyFill = 0.4;
let debugView = initView;
let split = false;
let splitX = 0.5;
const GI_UNIFORM: Record<GiMode, number> = { off: 0, 'sky visibility': 1, 'probes only': 2, 'SSGI + probes': 3 };

const captureFrames=meter(pipeline);
const lab = createLab('shadows-gi', [
  { kind: 'section', label: 'Sun' },
  { kind: 'slider', id: 'az', label: 'Sun azimuth', min: 0, max: 360, step: 1, value: 140, unit: '°', onInput: (v) => { sky.sunOverride = { azimuth: v, elevation: sky.sunOverride?.elevation ?? 55 }; } },
  { kind: 'slider', id: 'el', label: 'Sun elevation', min: 4, max: 85, step: 1, value: 55, unit: '°', onInput: (v) => { sky.sunOverride = { azimuth: sky.sunOverride?.azimuth ?? 140, elevation: v }; } },
  {
    kind: 'slider', id: 'fill', label: 'Sky fill light', min: 0, max: 1.5, step: 0.05, value: 0.4, unit: '×',
    onInput: (v) => { skyFill = v; sky.envIntensity = v; sky.hemiIntensity = v; },
  },
  { kind: 'section', label: 'Shadows' },
  {
    kind: 'select', id: 'shadows', label: 'Sun shadows', value: 'virtual (paged)',
    options: [
      { value: 'virtual (paged)', label: 'Virtual shadow map (4 paged tiers)' },
      { value: 'soft (PCF)', label: 'Plain shadow map, PCF (58 m box)' },
      { value: 'hard', label: 'Plain shadow map, hard' },
      { value: 'off', label: 'Off' },
    ],
    onChange: (v) => pipeline.set('shadows', v),
  },
  { kind: 'section', label: 'Global illumination' },
  {
    kind: 'select', id: 'gi', label: 'GI mode', value: defaultGi,
    options: GI_MODES.map((m) => ({ value: m, label: m === 'off' ? 'Off' : m })),
    onChange: (v) => {
      giMode = v as GiMode;
      if (giMode !== 'off') lastOnMode = giMode;
      gi.uniforms.uGiMode.value = GI_UNIFORM[giMode];
      pipeline.set('giMode', giMode);
    },
  },
  {
    kind: 'buttons', buttons: [{
      id: 'flip', label: 'Flip GI on / off', hotkey: 'KeyG',
      onClick: () => lab.set('gi', giMode === 'off' ? lastOnMode : 'off'),
    }],
  },
  { kind: 'slider', id: 'strength', label: 'Bounce strength', min: 0, max: 2, step: 0.05, value: 1, unit: '×', onInput: (v) => { gi.uniforms.uStrength.value = v; } },
  { kind: 'toggle', id: 'split', label: 'Before / after wipe (B)', value: false, hotkey: 'KeyB', onChange: (v) => { split = v; } },
  { kind: 'slider', id: 'splitx', label: 'Wipe position', min: 0.05, max: 0.95, step: 0.01, value: 0.5, onInput: (v) => { splitX = v; } },
  { kind: 'section', label: 'View' },
  {
    kind: 'select', id: 'view', label: 'Debug view', value: 'final',
    options: [
      { value: 'final', label: 'Final image' },
      { value: 'VSM shadow pages', label: 'VSM pages (green → red = tier 0 → 3)' },
      { value: 'GI source', label: 'GI source (screen / SDF / probe / sky)' },
      { value: 'GI probes', label: 'GI probes (192 spheres)' },
      { value: 'GI volumes', label: 'GI SDF distance rings' },
    ],
    onChange: (v) => { debugView = v; pipeline.set('view', v === 'GI probes' ? 'final' : v); },
  },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: 'courtyard',
    options: [
      { value: 'courtyard', label: 'Courtyard' },
      { value: 'avenue', label: 'Avenue (180 m of obelisks)' },
      { value: 'top', label: 'Top down' },
    ],
    onChange: (v) => { if (v !== camKey) { camKey = v; placeCamera(); } },
  },
  { kind: 'toggle', id: 'drift', label: 'Camera drift (D)', value: true, hotkey: 'KeyD', onChange: (v) => { drift = v; } },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

placeCamera();
gi.uniforms.uGiMode.value = GI_UNIFORM[giMode];
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
lab.apply();

const zen = new THREE.Color();
const hor = new THREE.Color();
let frames = 0;
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    if (drift) {
      driftT += dt;
      poseCamera();
    }
    sky.update(camera.position, dt);
    const s = pipeline.settings;
    vsm.update(pipeline.renderer, scene, camera, sky.sunDir, {
      enabled: s.shadows === 'virtual (paged)' || s.view === 'VSM shadow pages',
      night: sky.night,
      hide: [gi.probeVis],
    });
    gi.update({
      sunDir: sky.sunDir,
      sunColor: sky.sunColor,
      skyZenith: zen.copy(sky.skyZenith).multiplyScalar(skyFill),
      skyHorizon: hor.copy(sky.skyHorizon).multiplyScalar(skyFill),
      night: sky.night,
      lampsOn: false,
      fireIntensity: 0,
      mode: giMode,
      frozen: false,
      debugView,
    });
    pipeline.render(dt, undefined, { splitWipe: split, splitX });
    frames++;
    if (frames === 1 || frames % 10 === 0) {
      const st = pipeline.stats;
      const vsmOn = s.shadows === 'virtual (paged)';
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${st.draws} draws${vsmOn ? ` · ${vsm.pagesBakedThisFrame} VSM pages baked` : ''} · GI ${giMode}`);
    }
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

addEventListener('resize', () => {
  pipeline.resize();
  fitFov();
});

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline, sky, gi, vsm, lab,
  stats: () => ({ frames, ...pipeline.stats, vsmPagesBaked: vsm.pagesBakedThisFrame, shadows: pipeline.settings.shadows, giMode }),
};
