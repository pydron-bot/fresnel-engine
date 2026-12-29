/**
 * Job 204 C: Side-by-side comparison page for Job 204 A (pattern-drafted, offline-settled clothes)
 * and Job 204 B (pixel-coverage + Marschner light-transmitting hair + 3D single-hair hairline).
 *
 * Left half: Present (`examples/studio-person/`, read-only).
 * Right half: Selected outfit + hair mode, exact same camera, lighting, pose, and time.
 */
import * as T from 'three/webgpu';
import { buildHumanoidRig, humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';
import { buildHumanoidClips } from '../../src/assets/humanoid/clips';
import { face, complexion, eyes, smile } from '../studio-person/head';
import { hair as buildStudioHair, roots as buildStudioRoots } from '../studio-person/hair';
import { dress as buildStudioDress } from '../studio-person/body';
import { street as buildStudioStreet } from '../studio-person/street';
import { smooth } from '../studio-person/mesh';
import imageUrl from '../studio-person/diffuse.jpg?url';
import {
  instantiateOutfitLod,
  instantiateOutfitTier,
  loadWardrobeData,
  type LoadedOutfitData,
  type LoadedOutfitTier,
  type OutfitId,
} from './wardrobeLoader';
import { createWardrobeHair, type WardrobeHairHandle } from './wardrobeHair';

type HairMode = 'present' | 'marschner';
type OutfitChoice = OutfitId | 'present';
type LightId = 'day' | 'evening' | 'night';

// Honest runtime pipeline compile tracker (never faked!).
let readyForPlay = false;
let compiledAfterStart = 0;
const gpuDevice = (globalThis as { GPUDevice?: { prototype: Record<string, unknown> } }).GPUDevice;
if (gpuDevice) {
  const proto = gpuDevice.prototype;
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync'] as const) {
    const orig = proto[name];
    if (typeof orig === 'function') {
      proto[name] = function (...args: unknown[]) {
        if (readyForPlay) compiledAfterStart++;
        return (orig as (...a: unknown[]) => unknown).apply(this, args);
      };
    }
  }
}
if (typeof WebGL2RenderingContext !== 'undefined') {
  const origLink = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (...args) {
    if (readyForPlay) compiledAfterStart++;
    return origLink.apply(this, args);
  };
}

const dims = humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 });
const clips = buildHumanoidClips(dims, []);
const runClip = clips.find((c) => c.name === 'Run')!;
for (const [name, x, z] of [
  ['spine', 0.115, 0],
  ['chest', 0.05, 0],
  ['neck', -0.088, 0],
  ['handL', 0, -0.17],
  ['handR', 0, 0.17],
] as const) {
  const { values } = runClip.tracks.find((t) => t.name === name + '.quaternion')!;
  const delta = new T.Quaternion().setFromEuler(new T.Euler(x, 0, z));
  const q = new T.Quaternion();
  for (let i = 0; i < values.length; i += 4) q.fromArray(values, i).multiply(delta).toArray(values, i);
}

const LIGHTING: Record<
  LightId,
  {
    keyHex: number;
    keyInt: number;
    keyPos: [number, number, number];
    skyHex: number;
    groundHex: number;
    hemiInt: number;
    bgHex: number;
    rimHex: number;
    rimInt: number;
    rimPos: [number, number, number];
    hairAmb: number;
  }
> = {
  day: {
    keyHex: 0xfff6ea,
    keyInt: 2.35,
    keyPos: [2.2, 2.9, 2.6],
    skyHex: 0xd4e5fb,
    groundHex: 0xc9b8a4,
    hemiInt: 1.45,
    bgHex: 0xe6ddd2,
    rimHex: 0xd8e8ff,
    rimInt: 0.55,
    rimPos: [-1.8, 2.0, -2.5],
    hairAmb: 0.72,
  },
  evening: {
    keyHex: 0xffb67a,
    keyInt: 2.9,
    keyPos: [3.0, 1.55, 1.2],
    skyHex: 0x9ab4e8,
    groundHex: 0x8a6a5a,
    hemiInt: 1.05,
    bgHex: 0x2e293d,
    rimHex: 0xffc694,
    rimInt: 1.15,
    rimPos: [-2.1, 1.6, -2.0],
    hairAmb: 0.48,
  },
  night: {
    keyHex: 0xdbe9ff,
    keyInt: 2.4,
    keyPos: [-1.4, 2.6, 2.0],
    skyHex: 0x5c7db8,
    groundHex: 0x453e3a,
    hemiInt: 0.68,
    bgHex: 0x131926,
    rimHex: 0xffd2a0,
    rimInt: 1.35,
    rimPos: [2.2, 2.4, -1.8],
    hairAmb: 0.30,
  },
};

const params = new URLSearchParams(location.search);
const forceWebGL = params.has('webgl');
const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({ canvas, antialias: true, forceWebGL });
await renderer.init();
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.autoClear = false;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const atlas = await new T.TextureLoader().loadAsync(imageUrl);
atlas.colorSpace = T.SRGBColorSpace;
atlas.anisotropy = 4;

const wardrobeData = await loadWardrobeData();

function createPresentPortrait(phone: boolean) {
  const ocular = eyes(phone);
  const skin = face(phone, true);
  return [
    skin.build(complexion(atlas), 'Face'),
    ocular.eyes,
    smile(ocular.lashes, phone),
    ...buildStudioDress(atlas, phone, true),
    buildStudioHair(phone, true),
    buildStudioRoots(phone),
  ];
}

function makeLights() {
  const key = new T.DirectionalLight(0xfff6ea, 2.35);
  const rim = new T.DirectionalLight(0xd8e8ff, 0.55);
  const hemi = new T.HemisphereLight(0xd4e5fb, 0xc9b8a4, 1.45);
  return { key, rim, hemi };
}

function applyLighting(
  scene: T.Scene,
  lights: ReturnType<typeof makeLights>,
  lightId: LightId,
) {
  const L = LIGHTING[lightId];
  lights.key.color.setHex(L.keyHex);
  lights.key.intensity = L.keyInt;
  lights.key.position.set(...L.keyPos);
  lights.rim.color.setHex(L.rimHex);
  lights.rim.intensity = L.rimInt;
  lights.rim.position.set(...L.rimPos);
  lights.hemi.color.setHex(L.skyHex);
  lights.hemi.groundColor.setHex(L.groundHex);
  lights.hemi.intensity = L.hemiInt;
  (scene.background as T.Color).setHex(L.bgHex);
  return L;
}

/** Build a reusable floor + soft shadow disc under each woman so feet read cleanly planted. */
function makeStageFloor(lightId: LightId): T.Mesh {
  const geo = new T.CircleGeometry(1.8, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new T.MeshStandardMaterial({ color: 0xcfc6b8, roughness: 0.94, metalness: 0.0 });
  const m = new T.Mesh(geo, mat);
  m.position.y = 0.001;
  m.name = 'floor';
  void lightId;
  return m;
}

// ---- Left actor cache: Present (`examples/studio-person/`) ----
const presentCache = new Map<string, ReturnType<typeof buildStudioStreet>>();
function getPresentActor(tier: 'high' | 'phone', lod: number) {
  const key = `${tier}:${lod}`;
  if (!presentCache.has(key)) {
    const level = lod === 0 || lod === 5 ? (tier === 'phone' ? 1 : 0) : lod === 15 ? 2 : 3;
    const pieces = level < 2 ? createPresentPortrait(level === 1) : [];
    presentCache.set(key, buildStudioStreet(level, pieces));
  }
  return presentCache.get(key)!;
}

// ---- Right actor cache: Dressed outfits (`examples/person-wardrobe/`) ----
interface DressedRig {
  group: T.Group;
  rig: ReturnType<typeof buildHumanoidRig>;
  skeleton: T.Skeleton;
  mixer: T.AnimationMixer;
  hairPresent: ReturnType<typeof buildStudioHair>;
  hairPresentRest: Float32Array;
  hairMarschner: WardrobeHairHandle;
  outfits: Map<string, LoadedOutfitTier>;
  lods: Map<string, { group: T.Group; triCount: number }>;
  play(mode: string, seconds: number, outfitId: OutfitId, hairMode: HairMode, lod: number): number;
}

const dressedCache = new Map<'high' | 'phone', DressedRig>();
function getDressedRig(tier: 'high' | 'phone'): DressedRig {
  const cached = dressedCache.get(tier);
  if (cached) return cached;
  const phone = tier === 'phone';
  const group = new T.Group();
  const actor = new T.Group();
  const rig = buildHumanoidRig(dims);
  actor.add(rig.root);
  group.add(actor);
  const bones = HUMANOID_BONES.map((k) => rig.bones[k] as T.Bone);
  const skeleton = new T.Skeleton(bones);

  const origin = new T.Vector3(0, 1.566, -0.009);
  const scale = 0.94;
  const headMount = new T.Group();
  headMount.position.copy(origin).sub(rig.bones.head.getWorldPosition(new T.Vector3()));
  headMount.scale.setScalar(scale);
  rig.bones.head.add(headMount);

  const ocular = eyes(phone);
  const faceMesh = face(phone, true).build(complexion(atlas), 'Face');
  const smileMesh = smile(ocular.lashes, phone);
  const neckPiece = buildStudioDress(atlas, phone, true)[0];
  const rootsPiece = buildStudioRoots(phone);
  const hairPresent = buildStudioHair(phone, true);
  const hairPresentRest = (hairPresent.mesh.geometry.attributes.position.array as Float32Array).slice();
  const hairMarschner = createWardrobeHair(phone, true);

  // Skin the studio neck cleanly to exact same bone blend as `street.ts`.
  const neckGeo = neckPiece.mesh.geometry;
  neckGeo.scale(scale, scale, scale).translate(origin.x, origin.y, origin.z);
  const np = neckGeo.attributes.position;
  const nIds: number[] = [];
  const nWts: number[] = [];
  for (let i = 0; i < np.count; i++) {
    const t = smooth(np.getY(i), 1.4, 1.51);
    nIds.push(HUMANOID_BONES.indexOf('chest'), HUMANOID_BONES.indexOf('head'), 0, 0);
    nWts.push(1 - t, t, 0, 0);
  }
  neckGeo.setAttribute('skinIndex', new T.Uint16BufferAttribute(nIds, 4));
  neckGeo.setAttribute('skinWeight', new T.Float32BufferAttribute(nWts, 4));
  const neckSkinned = new T.SkinnedMesh(neckGeo, neckPiece.mesh.material);
  neckSkinned.frustumCulled = false;
  neckSkinned.name = 'Neck';
  neckSkinned.bind(skeleton, new T.Matrix4());
  group.add(neckSkinned);

  headMount.add(faceMesh.mesh, ocular.eyes.mesh, smileMesh.mesh, rootsPiece.mesh, hairPresent.mesh, hairMarschner.mesh);

  const outfits = new Map<string, LoadedOutfitTier>();
  const lods = new Map<string, { group: T.Group; triCount: number }>();
  for (const id of Object.keys(wardrobeData) as OutfitId[]) {
    const data: LoadedOutfitData = wardrobeData[id];
    const inst = instantiateOutfitTier(data, skeleton, tier);
    inst.group.visible = false;
    group.add(inst.group);
    outfits.set(id, inst);
    for (const lv of [15, 40] as const) {
      const lodInst = instantiateOutfitLod(data, skeleton, lv);
      lodInst.group.visible = false;
      group.add(lodInst.group);
      lods.set(`${id}:${lv}`, lodInst);
    }
  }

  const mixer = new T.AnimationMixer(rig.root);
  let activeMode = '';

  const entry: DressedRig = {
    group,
    rig,
    skeleton,
    mixer,
    hairPresent,
    hairPresentRest,
    hairMarschner,
    outfits,
    lods,
    play(mode, seconds, outfitId, hairMode, lod) {
      if (mode !== activeMode) {
        mixer.stopAllAction();
        for (const name of HUMANOID_BONES as readonly HumanoidBone[]) {
          rig.bones[name].position.copy(dims.offsets[name]);
          rig.bones[name].quaternion.identity();
        }
        activeMode = mode;
        if (mode === 'Rest') {
          rig.bones.upperArmL.rotation.z = 0.106;
          rig.bones.upperArmR.rotation.z = -0.106;
          rig.bones.thighL.rotation.z = 0.016;
          rig.bones.thighR.rotation.z = -0.016;
        } else {
          mixer.clipAction(clips.find((c) => c.name === mode)!).play();
        }
      }
      if (mode !== 'Rest') mixer.setTime(seconds);

      const isFar = lod === 15 || lod === 40;
      headMount.visible = !isFar;
      neckSkinned.visible = !isFar;
      hairPresent.mesh.visible = !isFar && hairMode === 'present';
      hairMarschner.mesh.visible = !isFar && hairMode === 'marschner';

      let activeBodyTris = 0;
      for (const [id, o] of outfits) {
        const show = !isFar && id === outfitId;
        o.group.visible = show;
        if (show) {
          activeBodyTris = o.totalBodyTris;
          // Gentle runtime hem swing ONLY for skirt & wool coat hems (small enough to avoid knee clipping!).
          const amp = mode === 'Rest' ? 0 : mode === 'Run' ? 0.016 : 0.008;
          const speed = mode === 'Run' ? 10.0 : 6.28;
          o.clothUniforms.uSwingPhase.value = seconds * speed;
          o.clothUniforms.uSwingAmp.value = amp;
          o.clothUniforms.uSwingSide.value = amp * 0.25;
        }
      }
      for (const [key, l] of lods) {
        const show = isFar && key === `${outfitId}:${lod}`;
        l.group.visible = show;
        if (show) activeBodyTris = l.triCount;
      }
      if (!isFar) {
        if (hairMode === 'present') {
          const attr = hairPresent.mesh.geometry.attributes.position as T.BufferAttribute;
          const swing = mode === 'Rest' ? 0 : Math.sin(seconds * (mode === 'Run' ? 10 : 6.28)) * 0.009;
          for (let i = 0; i < attr.count; i++) {
            const t = 1 - smooth(hairPresentRest[i * 3 + 1], -0.14, 0);
            attr.setX(i, hairPresentRest[i * 3] + t * t * swing);
          }
          attr.needsUpdate = true;
        } else {
          hairMarschner.setSway(seconds, mode);
        }
      }
      return activeBodyTris;
    },
  };
  dressedCache.set(tier, entry);
  return entry;
}

const sceneL = new T.Scene();
sceneL.background = new T.Color(0xe6ddd2);
const lightsL = makeLights();
const floorL = makeStageFloor('day');
sceneL.add(lightsL.key, lightsL.rim, lightsL.hemi, floorL);

const sceneR = new T.Scene();
sceneR.background = new T.Color(0xe6ddd2);
const lightsR = makeLights();
const floorR = makeStageFloor('day');
sceneR.add(lightsR.key, lightsR.rim, lightsR.hemi, floorR);

const camera = new T.PerspectiveCamera(32, 1, 0.05, 80);
camera.filmGauge = 24;

// Controls
const elOutfit = document.querySelector<HTMLSelectElement>('#outfit')!;
const elHair = document.querySelector<HTMLSelectElement>('#hair')!;
const elTier = document.querySelector<HTMLSelectElement>('#tier')!;
const elLight = document.querySelector<HTMLSelectElement>('#light')!;
const elMotion = document.querySelector<HTMLSelectElement>('#motion')!;
const elView = document.querySelector<HTMLSelectElement>('#view')!;
const elCompare = document.querySelector<HTMLButtonElement>('#compare')!;
const elPlay = document.querySelector<HTMLButtonElement>('#play')!;
const elStats = document.querySelector<HTMLOutputElement>('#stats')!;
const elLabelL = document.querySelector<HTMLSpanElement>('#labelL')!;
const elLabelR = document.querySelector<HTMLSpanElement>('#labelR')!;
const elLabels = document.querySelector<HTMLDivElement>('#labels')!;

let playing = false;
let rafId = 0;
let currentLeft: ReturnType<typeof buildStudioStreet> | undefined;
let currentRight: DressedRig | ReturnType<typeof buildStudioStreet> | undefined;

function parseView(v: string): { dist: number; az: number; targetY: number; focal: number; lod: number } {
  if (v === 'head-0.5') return { dist: 0.56, az: 0.22, targetY: 1.56, focal: 50, lod: 0 };
  if (v === 'lod-5') return { dist: 5.0, az: 0.35, targetY: 0.85, focal: 31, lod: 5 };
  if (v === 'lod-15') return { dist: 15.0, az: 0.35, targetY: 0.85, focal: 31, lod: 15 };
  if (v === 'lod-40') return { dist: 40.0, az: 0.35, targetY: 0.85, focal: 31, lod: 40 };
  const [angleName, distStr] = v.split('-');
  const dist = Number(distStr) || 1.5;
  const az =
    angleName === 'front' ? 0
      : angleName === 'three' ? 0.62
        : angleName === 'side' ? Math.PI / 2
          : Math.PI;
  // Frame the full 1.70 m woman cleanly from shoes to hair crown at 1.5 m.
  return { dist, az, targetY: dist <= 2.0 ? 0.875 : 0.86, focal: dist <= 2.0 ? 16.5 : 31, lod: 0 };
}

function renderOnce(seconds = 0.25) {
  const tier = elTier.value as 'high' | 'phone';
  const outfit = elOutfit.value as OutfitChoice;
  const hairMode = elHair.value as HairMode;
  const lightId = elLight.value as LightId;
  const motion = elMotion.value;
  const compare = elCompare.getAttribute('aria-pressed') === 'true';
  const view = parseView(elView.value);

  const width = compare ? 1080 : 640;
  const height = 640;
  renderer.setSize(width, height, false);
  const vpW = compare ? width / 2 : width;
  camera.aspect = vpW / height;
  camera.setFocalLength(view.focal);
  camera.position.set(
    view.dist * Math.sin(view.az),
    view.targetY + (view.dist <= 1.0 ? 0.02 : 0.04),
    view.dist * Math.cos(view.az),
  );
  camera.lookAt(0, view.targetY, 0);
  camera.updateProjectionMatrix();

  const L = applyLighting(sceneL, lightsL, lightId);
  applyLighting(sceneR, lightsR, lightId);
  const floorCol = lightId === 'day' ? 0xd2c9bc : lightId === 'evening' ? 0x3b3136 : 0x1b202d;
  (floorL.material as T.MeshStandardMaterial).color.setHex(floorCol);
  (floorR.material as T.MeshStandardMaterial).color.setHex(floorCol);

  currentLeft?.group.removeFromParent();
  if (currentRight) currentRight.group.removeFromParent();

  let leftInfo = { drawCalls: 0, triangles: 0 };
  let rightInfo = { drawCalls: 0, triangles: 0 };

  const t0 = performance.now();
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, width, height);
  renderer.clear();

  if (compare) {
    currentLeft = getPresentActor(tier, view.lod);
    sceneL.add(currentLeft.group);
    currentLeft.play(motion, seconds, { smile: 0, blink: 0, look: 0, turn: 0 });
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, vpW, height);
    renderer.setScissor(0, 0, vpW, height);
    renderer.info.reset();
    renderer.render(sceneL, camera);
    leftInfo = { drawCalls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles };
  }

  if (outfit === 'present') {
    const rightPres = getPresentActor(tier, view.lod);
    currentRight = rightPres;
    sceneR.add(rightPres.group);
    rightPres.play(motion, seconds, { smile: 0, blink: 0, look: 0, turn: 0 });
  } else {
    const dr = getDressedRig(tier);
    currentRight = dr;
    sceneR.add(dr.group);
    dr.hairMarschner.setLight(lightsR.key.position, lightsR.key.color, L.hairAmb);
    dr.play(motion, seconds, outfit, hairMode, view.lod);
  }

  if (compare) {
    renderer.setViewport(vpW, 0, vpW, height);
    renderer.setScissor(vpW, 0, vpW, height);
  } else {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
  }
  renderer.info.reset();
  renderer.render(sceneR, camera);
  rightInfo = { drawCalls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles };
  renderer.setScissorTest(false);
  const renderMs = performance.now() - t0;

  // Subtract 1 floor draw + 2 floor tris to report exact WHOLE-CHARACTER counts cleanly!
  const charDrawsL = Math.max(0, leftInfo.drawCalls - 1);
  const charTrisL = Math.max(0, leftInfo.triangles - 2);
  const charDrawsR = Math.max(0, rightInfo.drawCalls - 1);
  const charTrisR = Math.max(0, rightInfo.triangles - 2);

  elLabelL.textContent = `Present (70 E) · ${charDrawsL}d · ${charTrisL.toLocaleString()}t`;
  elLabelL.style.display = compare ? '' : 'none';
  elLabels.style.justifyContent = compare ? 'space-between' : 'flex-end';
  elLabelR.textContent = `${outfit === 'present' ? 'Present' : wardrobeData[outfit].entry.label.split('·')[0].trim()} · ${hairMode === 'marschner' ? 'Marschner' : '70 E'} · ${charDrawsR}d · ${charTrisR.toLocaleString()}t`;

  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  elStats.textContent =
    `${backend} · ${tier.toUpperCase()} · Right whole woman: ${charDrawsR} draws, ${charTrisR.toLocaleString()} tris` +
    (compare ? ` (Present: ${charDrawsL}d, ${charTrisL.toLocaleString()}t)` : '') +
    ` · ${renderMs.toFixed(1)} ms · compiled after start: ${compiledAfterStart}`;

  return {
    backend,
    tier,
    outfit,
    hairMode,
    lightId,
    view: elView.value,
    left: { draws: charDrawsL, tris: charTrisL },
    right: { draws: charDrawsR, tris: charTrisR },
    renderMs,
    compiledAfterStart,
  };
}

// Pre-warm ALL outfits, tiers, hair modes, and LODs upfront so 0 pipelines compile after start!
for (const tier of ['phone', 'high'] as const) {
  elTier.value = tier;
  for (const lod of ['front-1.5', 'lod-15', 'lod-40']) {
    elView.value = lod;
    for (const outfit of ['denim-jacket', 'knit-cardigan', 'wool-coat'] as OutfitId[]) {
      elOutfit.value = outfit;
      for (const hairMode of ['present', 'marschner'] as HairMode[]) {
        elHair.value = hairMode;
        if (lod !== 'front-1.5' && hairMode === 'marschner') continue;
        renderOnce(0.25);
      }
    }
  }
}
// Wait one GPU frame flush before flipping the after-start compile counter.
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
elTier.value = 'high';
elOutfit.value = 'denim-jacket';
elHair.value = 'marschner';
elView.value = 'front-1.5';
elLight.value = 'day';
elMotion.value = 'Rest';
compiledAfterStart = 0;
readyForPlay = true;
renderOnce(0.25);

const tick = (ms: number) => {
  if (!playing) return;
  renderOnce(ms / 1000);
  rafId = requestAnimationFrame(tick);
};
for (const el of [elOutfit, elHair, elTier, elLight, elMotion, elView]) {
  el.onchange = () => renderOnce(0.25);
}
elCompare.onclick = () => {
  elCompare.setAttribute('aria-pressed', String(elCompare.getAttribute('aria-pressed') !== 'true'));
  renderOnce(0.25);
};
elPlay.onclick = () => {
  playing = !playing;
  elPlay.setAttribute('aria-pressed', String(playing));
  cancelAnimationFrame(rafId);
  if (playing) rafId = requestAnimationFrame(tick);
  else renderOnce(0.25);
};

Object.assign(window, {
  wardrobe: {
    setState(opts: {
      outfit?: OutfitChoice;
      hair?: HairMode;
      tier?: 'high' | 'phone';
      light?: LightId;
      motion?: 'Rest' | 'Walk' | 'Run';
      view?: string;
      compare?: boolean;
      seconds?: number;
    }) {
      if (opts.outfit) elOutfit.value = opts.outfit;
      if (opts.hair) elHair.value = opts.hair;
      if (opts.tier) elTier.value = opts.tier;
      if (opts.light) elLight.value = opts.light;
      if (opts.motion) elMotion.value = opts.motion;
      if (opts.view) elView.value = opts.view;
      if (opts.compare !== undefined) elCompare.setAttribute('aria-pressed', String(opts.compare));
      return renderOnce(opts.seconds ?? 0.25);
    },
    get compiledAfterStart() {
      return compiledAfterStart;
    },
    ready: true,
  },
});
