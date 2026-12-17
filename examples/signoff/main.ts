/**
 * Fresnel Engine — Sign Off: Channel 0 (2.5D Late-Night Broadcast Fighting Game Demo)
 *
 * WebGPU-native: `GamePipeline` (WebGPURenderer + TSL, WebGL 2 fallback with `?backend=webgl`) with the broadcast
 * post as a pipeline post effect; TSL node materials throughout.
 *
 * Showcases:
 *  - Stylized Banded Lambert + Fresnel Rim + VHS Signal-Damage Wear (`applyBandedRimShader`)
 *  - Constant-Pixel Welded Screen-Space Outlines with Skeletal Skinning (`addStylizedOutline`)
 *  - Zero-RT Planar Floor & Mirror Reflections sharing live Skeletons (`addPlanarReflection`)
 *  - 4-Slot Zero-Recompile Dynamic Flash Lights (`DynamicFlashLights`) for hits, lightning & specials
 *  - Broadcast VHS / CRT / Shockwave / Negative-Impact post effect (`BroadcastPost`, a `GamePipeline` post effect)
 *  - FormantVoice 3-formant procedural fighter vocals (`dale`, `rox`) + `CHANNEL0_MUSIC_PRESETS` adaptive
 *    segment soundtrack (`MusicDirector` with automatic 1.7 kHz TV muffle filter in 3:33 a.m. Room mode!)
 *  - Live 3:33 a.m. Living Room TV (`room.glb`) rendering the live fight broadcast onto the CRT glass!
 *    (`BroadcastPost.renderToTarget` into a `RenderTarget`; the pipeline then renders the room via `setView`)
 */
import * as THREE from 'three/webgpu';
import { materialColor, texture } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EngineLoop } from '../../src/core/loop';
import { detectDevice } from '../../src/core/quality';
import { AnimationStateMachine } from '../../src/animation/stateMachine';
import { MusicDirector } from '../../src/audio/musicDirector';
import { FormantVoice, type VocalKind } from '../../src/audio/formantVoice';
import { TouchControls } from '../../src/ui/touchControls';
import {
  GamePipeline,
  type Settings,
} from '../../src/webgpu';
import {
  DynamicFlashLights,
  createStylizedRimController,
  applyBandedRimShader,
  setStylizedOutlineSize,
  addStylizedOutline,
  createReflectionPlane,
  addPlanarReflection,
  BroadcastPost,
  type BroadcastGrade,
} from '../../src/kits/stylized';
import { CHANNEL0_MUSIC_PRESETS } from './musicPresets';
import { VOICE_PROFILES } from './voices';

const params = new URLSearchParams(window.location.search);
const ASSET_BASE = new URL('../assets/signoff/', window.location.href).href;
const device = detectDevice();

// ---------- Renderer, Pipeline & Scenes ----------
const fightScene = new THREE.Scene();
fightScene.background = new THREE.Color(0x0b101b);
const fightCam = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.15, 80);

/**
 * Sign Off's look is its own: Lambert toon shading with no tone curve, and the broadcast post doing bloom + grading.
 * So the pipeline runs bare (no AO / fog / sky / grade / lens / pipeline bloom / depth pre-pass), keeps the full HDR
 * range for the broadcast bloom (`hdrClamp`), and uses SMAA in place of the old 4× MSAA scene target (none on phones).
 */
const SIGNOFF_SETTINGS: Settings = {
  toneMap: 'none', exposure: 1, grade: 'off', nightLook: 'blue moon', lens: false, bloom: 'off', localTonemap: 'off',
  ao: false, ssr: false, giMode: 'off', fog: false, froxelFog: false, volumetric: false, godrays: false, clouds: 'off',
  contactShadows: false, festoonLights: 'off', areaLights: false, dof: 'off', motionBlur: false, shadows: 'off',
  upscaler: 'browser bilinear', softwareVrs: false, dynRes: false, mobileBandwidth: true,
  aa: device.isPhone ? 'off' : 'SMAA', renderScale: device.isPhone ? 0.8 : 1, hdrClamp: 64,
};
const pipeline = await GamePipeline.create(fightScene, fightCam, {
  tier: device.isPhone ? 'phone' : 'high',
  settings: SIGNOFF_SETTINGS,
  onFatal: (m) => {
    console.error(m);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;z-index:99;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
const renderer = pipeline.renderer;

const post = new BroadcastPost();
const broadcastEffect = post.effect();
pipeline.addPostEffect('broadcast', broadcastEffect);
setStylizedOutlineSize(window.innerHeight);

// 3:33 a.m. Living Room TV Scene (`room.glb`)
const roomScene = new THREE.Scene();
roomScene.background = new THREE.Color(0x020205);
const roomCam = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.05, 40);
// The live broadcast, in linear light (half float), shown on the CRT glass.
const tvTarget = new THREE.RenderTarget(640, 480, {
  type: THREE.HalfFloatType,
  depthBuffer: false,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  generateMipmaps: false,
});

const roomGlow = new THREE.PointLight(0x88b4ff, 4.5, 7, 2);
roomScene.add(new THREE.HemisphereLight(0x283552, 0x09080c, 0.45), roomGlow);
let roomReady = false;
let tvMode = params.get('tv') === '1';

// ---------- Stylized Lighting, Flashes & Reflections ----------
const flashes = new DynamicFlashLights();
flashes.gain = 3.6;

const rimCtrl = createStylizedRimController(0xbfd8ff, 0.58, 0.72);
const floorPlane = createReflectionPlane([0, 1, 0], 0.0, 1.85, [-10, 10, -6, 6]);
const mirrorPlane = createReflectionPlane([0, 0, 1], -3.9, 0.0, [-8, 8, 0.02, 3.0]);

const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
keyLight.position.set(3.2, 6.5, 5.0);
const fillLight = new THREE.HemisphereLight(0x9bc4f8, 0x26212c, 0.72);
const rimLight = new THREE.DirectionalLight(0x7ac2ff, 1.0);
rimLight.position.set(-4.5, 3.6, -4.0);
fightScene.add(keyLight, fillLight, rimLight);

// Contact shadow discs under each fighter
function makeContactShadow(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.92)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.48)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const mat = new THREE.MeshBasicNodeMaterial({
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.85).rotateX(-Math.PI / 2), mat);
  m.position.y = 0.015;
  m.renderOrder = 1;
  fightScene.add(m);
  return m;
}
const shadows = [makeContactShadow(), makeContactShadow()];

// ---------- Audio (Channel 0 MusicDirector + FormantVoice + Hit SFX) ----------
const music = new MusicDirector(CHANNEL0_MUSIC_PRESETS);
let voice: FormantVoice | null = null;
let audioUnlocked = false;

function ensureAudio(): void {
  if (!music.enabled) music.enable(segmentMusicId());
  if (!voice && music.audioContext && music.outputNode) {
    voice = new FormantVoice(music.audioContext, music.outputNode, Math.random, VOICE_PROFILES);
  }
  audioUnlocked = music.enabled;
  music.setMuffled(tvMode);
  refreshAudioUi();
}

function speak(fighter: 'dale' | 'rox', kind: VocalKind, intensity = 0.7): void {
  if (!audioUnlocked || !voice) return;
  voice.say(fighter === 'dale' ? 0 : 1, VOICE_PROFILES[fighter], kind, intensity);
}

function playHitSfx(heavy: boolean, blocked: boolean): void {
  if (!audioUnlocked || !music.audioContext || !music.outputNode) return;
  const ctx = music.audioContext;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = blocked ? 'triangle' : 'sawtooth';
  osc.frequency.setValueAtTime(blocked ? 360 : heavy ? 170 : 250, now);
  osc.frequency.exponentialRampToValueAtTime(blocked ? 140 : 38, now + (heavy ? 0.16 : 0.09));
  gain.gain.setValueAtTime(blocked ? 0.14 : heavy ? 0.3 : 0.18, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.18 : 0.1));
  osc.connect(gain).connect(music.outputNode);
  osc.start(now);
  osc.stop(now + 0.2);
}

// ---------- Stage Management (`weather.glb` & `burn.glb`) ----------
type StageId = 'weather' | 'burn';
let activeStage: StageId = (params.get('stage') as StageId) === 'burn' ? 'burn' : 'weather';
let segmentIdx = params.get('seg') ? Math.max(0, Math.min(2, Number(params.get('seg')))) : 0; // 0 Studio, 1 Storm, 2 Flood

interface StageBundle {
  root: THREE.Group;
  segNodes: [THREE.Object3D | null, THREE.Object3D | null, THREE.Object3D | null];
  fxWater: THREE.Object3D | null;
  fxLightning: THREE.Object3D | null;
}
const stages: Partial<Record<StageId, StageBundle>> = {};

const SEGMENT_GRADES: BroadcastGrade[] = [
  { lift: [0.004, 0.002, 0.0], gain: [1.02, 1.0, 0.98], saturation: 1.08, contrast: 1.06, bloom: 0.48 }, // Studio
  { lift: [-0.004, 0.002, 0.014], gain: [0.92, 0.98, 1.12], saturation: 1.02, contrast: 1.14, bloom: 0.65 }, // Storm
  { lift: [-0.005, 0.008, 0.012], gain: [0.88, 1.04, 1.14], saturation: 1.06, contrast: 1.12, bloom: 0.62 }, // Flood
];

function segmentMusicId(): 'studio' | 'storm' | 'flood' {
  return segmentIdx === 2 ? 'flood' : segmentIdx === 1 ? 'storm' : 'studio';
}

function applyStageAndSegment(): void {
  for (const [id, st] of Object.entries(stages)) {
    if (!st) continue;
    st.root.visible = id === activeStage;
    if (id !== activeStage) continue;
    if (st.segNodes[0]) st.segNodes[0].visible = segmentIdx === 0;
    if (st.segNodes[1]) st.segNodes[1].visible = segmentIdx === 1;
    if (st.segNodes[2]) st.segNodes[2].visible = segmentIdx === 2;
    if (st.fxWater) st.fxWater.visible = segmentIdx === 2;
    if (st.fxLightning) st.fxLightning.visible = false;
  }

  post.grade = { ...SEGMENT_GRADES[segmentIdx] };
  if (segmentIdx === 0) {
    keyLight.color.setHex(0xfff1dc);
    keyLight.intensity = 1.38;
    rimCtrl.setRim(0xbfd8ff, 0.56);
    floorPlane.strength.value = activeStage === 'burn' ? 0.34 : 0.22;
    floorPlane.plane.value.w = 0.0;
    mirrorPlane.strength.value = activeStage === 'burn' ? 0.52 : 0.0;
  } else if (segmentIdx === 1) {
    keyLight.color.setHex(0xb8d4ff);
    keyLight.intensity = 0.95;
    rimCtrl.setRim(0x88c8ff, 0.72);
    floorPlane.strength.value = 0.32;
    floorPlane.plane.value.w = 0.0;
    mirrorPlane.strength.value = activeStage === 'burn' ? 0.45 : 0.0;
  } else {
    keyLight.color.setHex(0x9ce2ff);
    keyLight.intensity = 1.05;
    rimCtrl.setRim(0x70f0ff, 0.78);
    floorPlane.strength.value = 0.62;
    floorPlane.plane.value.w = activeStage === 'weather' ? 0.14 : 0.0;
    mirrorPlane.strength.value = activeStage === 'burn' ? 0.56 : 0.0;
  }

  if (music.enabled) music.holdMood(segmentMusicId(), 1.2);
  updateTopButtons();
}

// ---------- Fighter Combat State Machine & Moves ----------
interface MoveSpec {
  readonly id: string;
  readonly clip: string;
  readonly startup: number; // frames at 60 Hz
  readonly active: number;
  readonly recovery: number;
  readonly dmg: number;
  readonly range: number;
  readonly height: number;
  readonly knockX: number;
  readonly knockY: number;
  readonly hitstop: number;
  readonly heavy: boolean;
  readonly projectile?: { color: number; speed: number };
  readonly superMove?: boolean;
}

const MOVES: Record<string, MoveSpec> = {
  fp: { id: 'fp', clip: 's.FP', startup: 6, active: 4, recovery: 10, dmg: 65, range: 1.55, height: 1.35, knockX: 3.2, knockY: 0, hitstop: 5, heavy: false },
  bp: { id: 'bp', clip: 's.BP', startup: 11, active: 5, recovery: 16, dmg: 115, range: 1.75, height: 1.4, knockX: 5.8, knockY: 2.2, hitstop: 9, heavy: true },
  fk: { id: 'fk', clip: 's.FK', startup: 8, active: 5, recovery: 12, dmg: 80, range: 1.85, height: 1.0, knockX: 4.0, knockY: 0, hitstop: 6, heavy: false },
  bk: { id: 'bk', clip: 's.BK', startup: 13, active: 5, recovery: 18, dmg: 135, range: 2.05, height: 1.15, knockX: 7.4, knockY: 3.4, hitstop: 11, heavy: true },
  daleSpec: { id: 'daleSpec', clip: 'Cold Front', startup: 12, active: 6, recovery: 18, dmg: 105, range: 1.8, height: 1.25, knockX: 6.2, knockY: 1.5, hitstop: 8, heavy: true, projectile: { color: 0x7fd4ff, speed: 10.5 } },
  daleBolt: { id: 'daleBolt', clip: 'Heat Lightning', startup: 10, active: 7, recovery: 18, dmg: 145, range: 2.35, height: 1.55, knockX: 7.8, knockY: 4.6, hitstop: 12, heavy: true },
  roxSpec: { id: 'roxSpec', clip: 'Leg Warmer Lariat', startup: 10, active: 9, recovery: 16, dmg: 120, range: 2.2, height: 1.3, knockX: 6.6, knockY: 3.2, hitstop: 10, heavy: true },
  roxDive: { id: 'roxDive', clip: 'Aerobic Dive', startup: 11, active: 8, recovery: 17, dmg: 130, range: 2.35, height: 1.2, knockX: 7.2, knockY: 3.8, hitstop: 11, heavy: true },
  super: { id: 'super', clip: 'td', startup: 14, active: 8, recovery: 22, dmg: 235, range: 2.75, height: 1.45, knockX: 9.8, knockY: 5.5, hitstop: 18, heavy: true, superMove: true },
};

type Mode = 'idle' | 'walk' | 'crouch' | 'jump' | 'dash' | 'block' | 'move' | 'hit' | 'down' | 'ko' | 'win';

interface Fighter {
  readonly idx: 0 | 1;
  readonly id: 'dale' | 'rox';
  readonly root: THREE.Group;
  fsm: AnimationStateMachine | null;
  wear: { value: number };
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  meter: number; // 0..300
  rounds: number;
  mode: Mode;
  modeFrame: number;
  stunFrames: number;
  move: MoveSpec | null;
  moveHitDone: boolean;
  comboCount: number;
  aiTimer: number;
  aiIntent: 'approach' | 'retreat' | 'pressure' | 'guard';
}

const fighters: Fighter[] = [
  createEmptyFighter(0, 'dale', -2.3, 1),
  createEmptyFighter(1, 'rox', 2.3, -1),
];

function createEmptyFighter(idx: 0 | 1, id: 'dale' | 'rox', x: number, facing: 1 | -1): Fighter {
  const root = new THREE.Group();
  root.position.set(x, 0, 0);
  fightScene.add(root);
  return {
    idx,
    id,
    root,
    fsm: null,
    wear: { value: 0 },
    x,
    y: 0,
    vx: 0,
    vy: 0,
    facing,
    hp: 1000,
    maxHp: 1000,
    meter: 100,
    rounds: 0,
    mode: 'idle',
    modeFrame: 0,
    stunFrames: 0,
    move: null,
    moveHitDone: false,
    comboCount: 0,
    aiTimer: 0,
    aiIntent: 'approach',
  };
}

interface BroadcastProjectile {
  owner: 0 | 1;
  x: number;
  y: number;
  vx: number;
  dmg: number;
  color: number;
  life: number;
  mesh: THREE.Mesh;
}
const projs: BroadcastProjectile[] = [];

// Broken-Video Signal Spray Cubes (Sign Off signature hit sparks!)
interface SignalSpark {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}
const sparks: SignalSpark[] = [];
const SPARK_GEO = new THREE.BoxGeometry(0.11, 0.055, 0.055);
const SPARK_PALETTE = [0x00ffff, 0xff00ff, 0xffff00, 0xffffff, 0xff4455];

function spawnSignalSpray(x: number, y: number, dir: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const col = SPARK_PALETTE[i % SPARK_PALETTE.length];
    const m = new THREE.Mesh(SPARK_GEO, new THREE.MeshBasicNodeMaterial({ color: col }));
    m.position.set(x, y, (Math.random() - 0.5) * 0.25);
    fightScene.add(m);
    sparks.push({
      mesh: m,
      vx: dir * (2.5 + Math.random() * 6.5) + (Math.random() - 0.5) * 2,
      vy: 1.0 + Math.random() * 5.2,
      vz: (Math.random() - 0.5) * 2.2,
      life: 0.28 + Math.random() * 0.24,
    });
  }
}

// ---------- Asset Loading (Fighters, Stages + Lightmaps, 3:33 a.m. Living Room) ----------
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

function toLambertStage(root: THREE.Object3D, lightMap: THREE.Texture | null): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const conv = (src: THREE.Material): THREE.Material => {
      const s = src as THREE.MeshStandardMaterial;
      if (s.emissive && s.emissive.getHex() > 0x333333 && s.emissiveIntensity >= 1) {
        return new THREE.MeshBasicNodeMaterial({ color: s.emissive, map: s.map ?? null });
      }
      const lm = new THREE.MeshLambertNodeMaterial({
        color: s.color ? s.color.clone() : new THREE.Color(0xffffff),
        map: s.map ?? null,
        vertexColors: !!s.vertexColors,
        transparent: !!s.transparent,
        opacity: s.opacity ?? 1,
        side: s.side,
      });
      if (lightMap && m.geometry.hasAttribute('uv1')) {
        lm.lightMap = lightMap;
        lm.lightMapIntensity = 1.25;
      }
      flashes.injectMaterial(lm);
      return lm;
    };
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
}

async function loadLightmap(name: string): Promise<THREE.Texture | null> {
  try {
    const tex = await texLoader.loadAsync(ASSET_BASE + name);
    tex.flipY = false;
    tex.channel = 1;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  } catch {
    return null;
  }
}

async function loadFighterGlb(f: Fighter): Promise<void> {
  const gltf = await gltfLoader.loadAsync(`${ASSET_BASE}${f.id}.glb`);
  const model = gltf.scene;
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name.toLowerCase().startsWith('fx_')) {
      m.visible = false;
      return;
    }
    const conv = (src: THREE.Material): THREE.Material => {
      const s = src as THREE.MeshStandardMaterial;
      const lm = new THREE.MeshLambertNodeMaterial({
        color: s.color ? s.color.clone() : new THREE.Color(0xffffff),
        map: s.map ?? null,
        vertexColors: !!s.vertexColors,
      });
      applyBandedRimShader(lm, rimCtrl, { wear: f.wear, flashes });
      return lm;
    };
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
    m.frustumCulled = false;
  });

  // Add Sign Off welded screen-space outline + zero-RT floor & mirror reflections!
  addStylizedOutline(model, 0x07060c);
  addPlanarReflection(model, floorPlane);
  addPlanarReflection(model, mirrorPlane);

  f.root.add(model);
  f.fsm = new AnimationStateMachine(model, gltf.animations);
  playClip(f, 'idle', true);
}

async function loadStageGlb(id: StageId): Promise<void> {
  const [gltf, lm] = await Promise.all([
    gltfLoader.loadAsync(`${ASSET_BASE}${id}.glb`),
    loadLightmap(`${id}-light.png`),
  ]);
  const root = gltf.scene;
  toLambertStage(root, lm);
  for (const fxName of ['fx_puddle', 'fx_spark', 'fx_scorch', 'fx_paper', 'fx_shard', 'fx_shatter', 'fx_mark']) {
    const fx = root.getObjectByName(fxName);
    if (fx) fx.visible = false;
  }
  fightScene.add(root);

  const find = (names: string[]) => {
    for (const n of names) {
      const o = root.getObjectByName(n);
      if (o) return o;
    }
    return null;
  };
  stages[id] = {
    root,
    segNodes: [
      find(['seg_warmup']),
      find(['seg_storm', 'seg_double']),
      find(['seg_flood', 'seg_burnout']),
    ],
    fxWater: find(['fx_water']),
    fxLightning: find(['fx_lightning']),
  };
}

async function loadRoomGlb(): Promise<void> {
  const [gltf, lm] = await Promise.all([
    gltfLoader.loadAsync(`${ASSET_BASE}room.glb`),
    loadLightmap('room-light.png'),
  ]);
  const root = gltf.scene;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'screen') {
      const screenMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.22, 1.22, 1.24) });
      // No `repeat (1, -1)` flip as with WebGLRenderTarget: node materials sample render targets upright on both backends.
      screenMat.colorNode = texture(tvTarget.texture).mul(materialColor);
      m.material = screenMat;
      const pos = new THREE.Vector3();
      m.getWorldPosition(pos);
      roomGlow.position.set(pos.x, pos.y + 0.1, pos.z + 0.65);
      return;
    }
    const s = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshLambertNodeMaterial({
      color: s?.color ? s.color.clone() : new THREE.Color(0xffffff),
      map: s?.map ?? null,
      vertexColors: !!s?.vertexColors,
    });
    if (lm && m.geometry.hasAttribute('uv1')) {
      mat.lightMap = lm;
      mat.lightMapIntensity = 1.15;
    }
    m.material = mat;
  });
  roomScene.add(root);

  // Position living-room camera cleanly facing the CRT screen center + 3:33 VCR clock below it!
  const cStart = root.getObjectByName('camera_start');
  const cEnd = root.getObjectByName('camera_end');
  const screenObj = root.getObjectByName('screen');
  if (cStart && cEnd && screenObj) {
    root.updateMatrixWorld(true);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    cStart.getWorldPosition(p0);
    cEnd.getWorldPosition(p1);
    const screenBox = new THREE.Box3().setFromObject(screenObj);
    const screenCenter = screenBox.getCenter(new THREE.Vector3());
    roomGlow.position.set(screenCenter.x, screenCenter.y, screenCenter.z + 0.65);

    roomCam.position.lerpVectors(p0, p1, 0.42);
    // Aim just slightly below screen center so full CRT screen + glowing 3:33 VCR clock + TV Guide sit in frame!
    roomCam.lookAt(screenCenter.x, screenCenter.y - 0.12, screenCenter.z);
    roomReady = true;
  }
}

function playClip(f: Fighter, name: string, loop = true): void {
  if (!f.fsm) return;
  const target = f.fsm.hasState(name) ? name : 'idle';
  // Smooth 90ms cross-fade for movement/idle/block; instant 0ms snap for attacks & hits!
  f.fsm.fadeTo(target, { loop, fadeSec: loop ? 0.09 : 0 });
}

// ---------- Combat & Match State ----------
const STAGE_WALL = 6.2;
let simTime = 0;
let hitstopFrames = 0;
let roundClock = 99;
let roundNum = 1;
let roundOverTimer = 0;
let autoMatch = params.get('auto') === '1' || params.get('tv') === '1';
/** Round-start distance between the fighters (`?gap=` for tests: e.g. 1.5 starts in striking range). */
const START_GAP = params.get('gap') ? THREE.MathUtils.clamp(Number(params.get('gap')) || 4.4, 0.9, 8) : 4.4;
let showHitboxes = false;
let vhsOn = true;
let lightningTimer = 5.5;
let camTrauma = 0;
let camLean = 0;
let camPush = 0;
let smpteTimer = 0;
const keys = new Set<string>();
const edgeKeys = new Set<string>();

function showCallout(title: string, sub = '', ms = 1400): void {
  const el = document.getElementById('callout')!;
  el.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
  el.classList.add('show');
  window.clearTimeout((el as unknown as { _t?: number })._t);
  (el as unknown as { _t?: number })._t = window.setTimeout(() => el.classList.remove('show'), ms);
}

function resetRound(fullMatch = false): void {
  if (fullMatch) {
    fighters[0].rounds = 0;
    fighters[1].rounds = 0;
    roundNum = 1;
    segmentIdx = 0;
    applyStageAndSegment();
  }
  const xs = [-START_GAP / 2, START_GAP / 2];
  for (let i = 0; i < 2; i++) {
    const f = fighters[i];
    f.x = xs[i];
    f.y = 0;
    f.vx = 0;
    f.vy = 0;
    f.facing = i === 0 ? 1 : -1;
    f.hp = f.maxHp;
    f.wear.value = 0;
    f.mode = 'idle';
    f.modeFrame = 0;
    f.stunFrames = 0;
    f.move = null;
    f.comboCount = 0;
    if (fullMatch) f.meter = 100;
    playClip(f, 'idle', true);
  }
  roundClock = 99;
  roundOverTimer = 0;
  smpteTimer = 0;
  document.getElementById('smpte')!.classList.remove('show');
  showCallout(`ROUND ${roundNum}`, ['STUDIO BROADCAST', 'SEVERE STORM WARNING', 'CHANNEL 0 FLOOD'][segmentIdx], 1500);
}

function startMove(f: Fighter, m: MoveSpec): void {
  if (m.superMove && f.meter < 200) return;
  if (m.superMove) {
    f.meter -= 200;
    post.focus = 0.85;
    post.speed = 0.9;
    smpteTimer = 0.26;
    document.getElementById('smpte')!.classList.add('show');
    showCallout('TECHNICAL DIFFICULTIES', `${f.id.toUpperCase()} SUPER!`, 1100);
  }
  f.mode = 'move';
  f.modeFrame = 0;
  f.move = m;
  f.moveHitDone = false;
  playClip(f, m.clip, false);
  speak(f.id, m.heavy ? 'shout' : 'effort', m.heavy ? 0.85 : 0.55);
  if (m.id === 'daleBolt') {
    flashes.flash(f.x + f.facing * 0.9, 1.5, 0.4, 0xfff0a0, 2.6, 6, 0.25, 'electric');
  }
}

function applyHit(att: Fighter, def: Fighter, dmg: number, knockX: number, knockY: number, hitstop: number, heavy: boolean, superHit = false): void {
  const blocked = def.mode === 'block' && !superHit;
  const hitX = (att.x + def.x) * 0.5;
  const hitY = Math.max(0.8, def.y + 1.15);

  if (blocked) {
    def.hp = Math.max(1, def.hp - Math.round(dmg * 0.14));
    def.vx = -def.facing * knockX * 0.48;
    def.stunFrames = 10;
    att.meter = Math.min(300, att.meter + 12);
    def.meter = Math.min(300, def.meter + 18);
    hitstopFrames = Math.max(hitstopFrames, 4);
    flashes.flash(hitX, hitY, 0.5, 0xa8d4ff, 1.0, 3.0, 0.12);
    spawnSignalSpray(hitX, hitY, -def.facing, 5);
    playHitSfx(false, true);
    return;
  }

  def.hp = Math.max(0, def.hp - dmg);
  statHits++;
  if (heavy) statHeavyHits++;
  def.wear.value = Math.min(1, 1 - def.hp / def.maxHp);
  def.vx = att.facing * knockX;
  def.vy = knockY;
  def.mode = def.hp <= 0 ? 'ko' : knockY > 2.8 ? 'down' : 'hit';
  def.modeFrame = 0;
  def.stunFrames = heavy ? 22 : 13;
  def.move = null;
  att.comboCount++;
  att.meter = Math.min(300, att.meter + (heavy ? 36 : 20));
  def.meter = Math.min(300, def.meter + 26);

  hitstopFrames = Math.max(hitstopFrames, hitstop);
  camTrauma = Math.min(1, camTrauma + (superHit ? 0.85 : heavy ? 0.48 : 0.22));
  camLean = att.facing * (heavy ? 0.14 : 0.05);
  if (heavy) camPush = Math.max(camPush, superHit ? 0.55 : 0.22);

  // Project contact point into screen UV for shockwave & negative impact frame!
  const v = new THREE.Vector3(hitX, hitY, 0).project(fightCam);
  post.shockX = v.x * 0.5 + 0.5;
  post.shockY = v.y * 0.5 + 0.5;
  if (heavy) {
    post.shockR = 0.02;
    post.shock = superHit ? 0.95 : 0.55;
    post.split = superHit ? 1.0 : 0.55;
    post.tear = superHit ? 0.9 : 0.42;
    post.impact = superHit ? 0.95 : 0.45;
    if (superHit) {
      post.zoom = 0.85;
      post.drainX = post.shockX;
      post.drainY = post.shockY;
      post.drain = 0.9;
    }
  } else {
    post.split = Math.max(post.split, 0.22);
  }

  flashes.flash(hitX, hitY, 0.5, superHit ? 0xffffff : heavy ? 0xffbb44 : 0xffe4b0, superHit ? 3.2 : heavy ? 2.1 : 1.1, heavy ? 5.5 : 3.2, heavy ? 0.25 : 0.14);
  spawnSignalSpray(hitX, hitY, att.facing, superHit ? 22 : heavy ? 14 : 7);
  playHitSfx(heavy, false);
  speak(def.id, def.hp <= 0 ? 'scream' : heavy ? 'pain' : 'oof', heavy ? 0.9 : 0.6);

  if (def.hp <= 0) {
    playClip(def, 'ko', false);
    att.rounds++;
    roundOverTimer = 3.2;
    showCallout('SIGN OFF!', `${att.id === 'dale' ? 'DALE STORM' : 'ROX VEGA'} WINS ROUND ${roundNum}`, 2600);
    playClip(att, 'win', false);
  } else {
    playClip(def, knockY > 2.8 ? 'down' : heavy ? 'hit_head_heavy' : 'hit_body', false);
  }
}

// ---------- AI Controller (used for P2, and P1 in Auto Match!) ----------
interface FighterInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  fp: boolean;
  bp: boolean;
  fk: boolean;
  bk: boolean;
  spec: boolean;
  block: boolean;
  dash: boolean;
  superBtn: boolean;
}

function computeAiInput(me: Fighter, opp: Fighter, dt: number): FighterInput {
  const inp: FighterInput = {
    left: false, right: false, up: false, down: false,
    fp: false, bp: false, fk: false, bk: false, spec: false, block: false, dash: false, superBtn: false,
  };
  me.aiTimer -= dt;
  const dist = Math.abs(opp.x - me.x);
  if (me.aiTimer <= 0) {
    me.aiTimer = 0.22 + Math.random() * 0.35;
    if (opp.mode === 'move' && dist < 2.6 && Math.random() < 0.55) me.aiIntent = 'guard';
    else if (dist > 3.1) me.aiIntent = 'approach';
    else if (Math.random() < 0.22) me.aiIntent = 'retreat';
    else me.aiIntent = 'pressure';
  }

  if (me.aiIntent === 'guard') {
    inp.block = true;
    return inp;
  }
  const towardsLeft = opp.x < me.x;
  if (me.aiIntent === 'approach') {
    if (towardsLeft) inp.left = true;
    else inp.right = true;
    if (dist > 4.2 && Math.random() < 0.04) inp.dash = true;
    if (dist > 3.6 && me.id === 'dale' && Math.random() < 0.03) inp.spec = true;
  } else if (me.aiIntent === 'retreat') {
    if (towardsLeft) inp.right = true;
    else inp.left = true;
  } else {
    if (dist > 1.9) {
      if (towardsLeft) inp.left = true;
      else inp.right = true;
    }
    const r = Math.random();
    if (dist < 2.5 && me.meter >= 200 && r < 0.025) inp.superBtn = true;
    else if (dist < 2.25 && r < 0.045) inp.spec = true;
    else if (dist < 1.95 && r < 0.095) inp.bk = true;
    else if (dist < 1.8 && r < 0.15) inp.bp = true;
    else if (dist < 1.65 && r < 0.22) inp.fp = true;
    else if (dist < 1.85 && r < 0.27) inp.fk = true;
    else if (r < 0.015) inp.up = true;
  }
  return inp;
}

// Virtual Touch Controls for Mobile Fight Play
const touchHolds: Record<string, boolean> = {};
const touchTaps = new Set<string>();
const touch = new TouchControls(
  [
    { id: 'fp', label: 'P', onPress: () => touchTaps.add('fp') },
    { id: 'fk', label: 'K', onPress: () => touchTaps.add('fk') },
    { id: 'spec', label: '⚡', accent: true, onPress: () => touchTaps.add('spec') },
    { id: 'block', label: '🛡', hold: true },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 18 },
);

function pollPlayerInput(): FighterInput {
  const tx = touch.state.moveX;
  const ty = touch.state.moveY;
  touchHolds.block = !!touch.state.holds.block;
  const inp: FighterInput = {
    left: keys.has('KeyA') || keys.has('ArrowLeft') || tx < -0.35,
    right: keys.has('KeyD') || keys.has('ArrowRight') || tx > 0.35,
    up: keys.has('KeyW') || keys.has('ArrowUp') || ty > 0.55,
    down: keys.has('KeyS') || keys.has('ArrowDown') || ty < -0.55,
    fp: edgeKeys.has('KeyJ') || touchTaps.has('fp'),
    bp: edgeKeys.has('KeyK'),
    fk: edgeKeys.has('KeyU') || touchTaps.has('fk'),
    bk: edgeKeys.has('KeyI'),
    spec: edgeKeys.has('KeyO') || touchTaps.has('spec'),
    block: keys.has('KeyL') || touchHolds.block,
    dash: edgeKeys.has('Space'),
    superBtn: edgeKeys.has('KeyP'),
  };
  edgeKeys.clear();
  touchTaps.clear();
  return inp;
}

// ---------- Fixed 60 Hz Simulation Step ----------
function stepFighter(f: Fighter, opp: Fighter, inp: FighterInput, dt: number): void {
  f.modeFrame++;
  if (f.y <= 0 && (f.mode === 'idle' || f.mode === 'walk' || f.mode === 'crouch' || f.mode === 'block')) {
    f.facing = opp.x >= f.x ? 1 : -1;
  }

  if (f.mode === 'ko' || f.mode === 'win') {
    f.vx *= 0.86;
  } else if (f.mode === 'hit' || f.mode === 'down') {
    f.stunFrames--;
    f.vx *= 0.88;
    if (f.stunFrames <= 0 && f.y <= 0) {
      f.mode = 'idle';
      f.comboCount = 0;
      playClip(f, 'idle', true);
    }
  } else if (f.mode === 'move' && f.move) {
    const m = f.move;
    f.vx *= 0.84;
    if (f.modeFrame === m.startup && m.projectile) {
      const pm = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 1),
        new THREE.MeshBasicNodeMaterial({ color: m.projectile.color }),
      );
      pm.position.set(f.x + f.facing * 0.8, f.y + 1.25, 0);
      fightScene.add(pm);
      projs.push({
        owner: f.idx,
        x: pm.position.x,
        y: pm.position.y,
        vx: f.facing * m.projectile.speed,
        dmg: m.dmg,
        color: m.projectile.color,
        life: 1.5,
        mesh: pm,
      });
      flashes.flash(pm.position.x, pm.position.y, 0.4, m.projectile.color, 1.8, 4.5, 0.16);
    }
    if (!f.moveHitDone && !m.projectile && f.modeFrame >= m.startup && f.modeFrame < m.startup + m.active) {
      const dx = (opp.x - f.x) * f.facing;
      const dy = Math.abs(opp.y - f.y);
      if (dx >= -0.3 && dx <= m.range && dy < 1.35) {
        f.moveHitDone = true;
        applyHit(f, opp, m.dmg, m.knockX, m.knockY, m.hitstop, m.heavy, !!m.superMove);
      }
    }
    if (f.modeFrame >= m.startup + m.active + m.recovery) {
      f.mode = 'idle';
      f.move = null;
      playClip(f, 'idle', true);
    }
  } else if (f.mode === 'dash') {
    if (f.modeFrame > 11) {
      f.mode = 'idle';
      playClip(f, 'idle', true);
    }
  } else {
    // Neutral / Actionable
    if (inp.superBtn && f.meter >= 200) {
      startMove(f, MOVES.super);
    } else if (inp.spec) {
      if (f.id === 'dale') startMove(f, Math.abs(opp.x - f.x) > 2.6 ? MOVES.daleSpec : MOVES.daleBolt);
      else startMove(f, Math.abs(opp.x - f.x) > 2.3 ? MOVES.roxDive : MOVES.roxSpec);
    } else if (inp.bk) {
      startMove(f, MOVES.bk);
    } else if (inp.bp) {
      startMove(f, MOVES.bp);
    } else if (inp.fk) {
      startMove(f, MOVES.fk);
    } else if (inp.fp) {
      startMove(f, MOVES.fp);
    } else if (inp.dash && f.y <= 0) {
      f.mode = 'dash';
      f.modeFrame = 0;
      f.vx = f.facing * 9.5;
      playClip(f, 'tape_skip', false);
      post.tear = Math.max(post.tear, 0.25);
    } else if (inp.block && f.y <= 0) {
      f.mode = 'block';
      f.vx = 0;
      playClip(f, inp.down ? 'block_crouch' : 'block_stand', true);
    } else if (inp.up && f.y <= 0) {
      f.mode = 'jump';
      f.vy = 9.4;
      f.vx = (inp.right ? 1 : inp.left ? -1 : 0) * 4.2;
      playClip(f, 'jump_up', false);
      speak(f.id, 'effort', 0.35);
    } else if (inp.down && f.y <= 0) {
      f.mode = 'crouch';
      f.vx = 0;
      playClip(f, 'crouch_idle', true);
    } else if (f.y <= 0) {
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (dir !== 0) {
        f.mode = 'walk';
        f.vx = dir * (dir === f.facing ? 4.4 : 3.4);
        playClip(f, dir === f.facing ? 'walk_fwd' : 'walk_back', true);
      } else {
        f.mode = 'idle';
        f.vx = 0;
        playClip(f, 'idle', true);
      }
    }
  }

  // Gravity & Stage Bounds
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  if (f.y > 0) {
    f.vy -= 26.5 * dt;
  } else {
    f.y = 0;
    f.vy = 0;
    if (f.mode === 'jump') {
      f.mode = 'idle';
      playClip(f, 'idle', true);
    }
  }
  f.x = THREE.MathUtils.clamp(f.x, -STAGE_WALL, STAGE_WALL);

  // Sync 3D transform & shadow disc
  f.root.position.set(f.x, f.y, 0);
  f.root.rotation.y = f.facing === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;
  const s = Math.max(0.38, 1 - f.y / 2.6);
  shadows[f.idx].position.set(f.x, 0.015, 0);
  shadows[f.idx].scale.setScalar(s);
  (shadows[f.idx].material as THREE.MeshBasicNodeMaterial).opacity = 0.62 * s;
}

function updateSimulation(dt: number): void {
  simTime += dt;
  rimCtrl.setSignal(simTime, vhsOn ? 1 : 0);

  if (smpteTimer > 0) {
    smpteTimer -= dt;
    if (smpteTimer <= 0) document.getElementById('smpte')!.classList.remove('show');
  }

  // Decay broadcast post effects
  post.tear = Math.max(0, post.tear - dt * 2.4);
  post.split = Math.max(0, post.split - dt * 3.0);
  post.impact = Math.max(0, post.impact - dt * 8.5);
  post.zoom = Math.max(0, post.zoom - dt * 4.2);
  post.focus = Math.max(0, post.focus - dt * 2.2);
  post.drain = Math.max(0, post.drain - dt * 2.6);
  post.speed = Math.max(0, post.speed - dt * 2.5);
  if (post.shock > 0) {
    post.shockR += dt * 1.45;
    post.shock = Math.max(0, post.shock - dt * 2.6);
  }
  camTrauma = Math.max(0, camTrauma - dt * 2.4);
  camLean *= 0.85;
  camPush *= 0.88;

  // Storm segment ambient lightning strikes via DynamicFlashLights!
  if (segmentIdx === 1) {
    lightningTimer -= dt;
    if (lightningTimer <= 0) {
      lightningTimer = 4.2 + Math.random() * 5.0;
      const lx = (Math.random() - 0.5) * 8;
      flashes.flash(lx, 3.6, 0.2, 0xcfe4ff, 3.4, 14, 0.32, 'electric');
      post.tear = Math.max(post.tear, 0.35);
      const st = stages[activeStage];
      if (st?.fxLightning) {
        st.fxLightning.visible = true;
        window.setTimeout(() => {
          if (st.fxLightning) st.fxLightning.visible = false;
        }, 120);
      }
    }
  }

  // Hitstop freezes simulation + mixers crisply for impact weight!
  if (hitstopFrames > 0) {
    hitstopFrames--;
  } else {
    if (roundOverTimer > 0) {
      roundOverTimer -= dt;
      if (roundOverTimer <= 0) {
        const matchDone = fighters[0].rounds >= 2 || fighters[1].rounds >= 2;
        if (!matchDone) {
          roundNum++;
          segmentIdx = Math.min(2, segmentIdx + 1);
          applyStageAndSegment();
        }
        resetRound(matchDone);
      }
    } else {
      roundClock = Math.max(0, roundClock - dt);
      const inp1 = autoMatch ? computeAiInput(fighters[0], fighters[1], dt) : pollPlayerInput();
      const inp2 = computeAiInput(fighters[1], fighters[0], dt);
      stepFighter(fighters[0], fighters[1], inp1, dt);
      stepFighter(fighters[1], fighters[0], inp2, dt);

      // Pushbox separation
      const sep = fighters[1].x - fighters[0].x;
      const minSep = 0.88;
      if (Math.abs(sep) < minSep) {
        const push = (minSep - Math.abs(sep)) * 0.5;
        const dir = sep >= 0 ? 1 : -1;
        fighters[0].x = THREE.MathUtils.clamp(fighters[0].x - dir * push, -STAGE_WALL, STAGE_WALL);
        fighters[1].x = THREE.MathUtils.clamp(fighters[1].x + dir * push, -STAGE_WALL, STAGE_WALL);
      }

      if (roundClock <= 0) {
        const winner = fighters[0].hp >= fighters[1].hp ? fighters[0] : fighters[1];
        winner.rounds++;
        roundOverTimer = 2.6;
        showCallout('TIME OVER', `${winner.id.toUpperCase()} TAKES THE SEGMENT`, 2200);
      }
    }

    for (const f of fighters) f.fsm?.update(dt);
  }

  // Projectiles
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.mesh.position.set(p.x, p.y, 0);
    p.mesh.rotation.z += dt * 12;
    flashes.addFrameLight(p.x, p.y, 0.4, p.color, 1.5, 4.2, 'electric', i + 1);

    const opp = fighters[p.owner === 0 ? 1 : 0];
    const hit = Math.abs(opp.x - p.x) < 0.65 && Math.abs(opp.y + 1.0 - p.y) < 0.95;
    if (hit || p.life <= 0 || Math.abs(p.x) > STAGE_WALL + 2) {
      if (hit) applyHit(fighters[p.owner], opp, p.dmg, 5.2, 1.2, 8, true);
      fightScene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
      projs.splice(i, 1);
    }
  }

  // Signal spray sparks
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    s.mesh.position.x += s.vx * dt;
    s.mesh.position.y += s.vy * dt;
    s.mesh.position.z += s.vz * dt;
    s.vy -= 14 * dt;
    if (s.life <= 0) {
      fightScene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
      sparks.splice(i, 1);
    }
  }

  updateFightCamera();
  flashes.update(fightCam, dt, simTime);
  updateHud();
  if (showHitboxes) drawHitboxOverlay();
}

// Dynamic 2.5D Fight Camera (tracks midpoint + distance + hit trauma shake!)
function updateFightCamera(): void {
  const midX = (fighters[0].x + fighters[1].x) * 0.5;
  const gap = Math.abs(fighters[1].x - fighters[0].x);
  const dist = THREE.MathUtils.clamp(gap * 1.15 + 3.6, 6.4, 12.2) - camPush;
  const shake = camTrauma * camTrauma;
  const sx = (Math.sin(simTime * 87) * 0.22) * shake;
  const sy = (Math.cos(simTime * 103) * 0.16) * shake;
  const targetY = 1.12 + Math.max(fighters[0].y, fighters[1].y) * 0.35;
  fightCam.position.set(midX + camLean + sx, targetY + dist * 0.065 + sy, dist);
  fightCam.lookAt(midX, targetY, 0);
  fightCam.rotation.z += Math.sin(simTime * 71) * 0.035 * shake;
}

// ---------- HUD & Hitbox Overlay ----------
const p1Hp = document.getElementById('p1-hp')!;
const p1Trail = document.getElementById('p1-trail')!;
const p1Meter = document.getElementById('p1-meter')!;
const p2Hp = document.getElementById('p2-hp')!;
const p2Trail = document.getElementById('p2-trail')!;
const p2Meter = document.getElementById('p2-meter')!;
const clockNum = document.getElementById('clock-num')!;
const segTag = document.getElementById('seg-tag')!;
const fightHud = document.getElementById('fight-hud')!;
const hitboxCanvas = document.getElementById('hitbox-canvas') as HTMLCanvasElement;
const hitboxCtx = hitboxCanvas.getContext('2d')!;

function updateHud(): void {
  const w1 = `${(fighters[0].hp / fighters[0].maxHp) * 100}%`;
  const w2 = `${(fighters[1].hp / fighters[1].maxHp) * 100}%`;
  p1Hp.style.width = w1;
  p1Trail.style.width = w1;
  p2Hp.style.width = w2;
  p2Trail.style.width = w2;
  p1Meter.style.width = `${(fighters[0].meter / 300) * 100}%`;
  p2Meter.style.width = `${(fighters[1].meter / 300) * 100}%`;
  document.getElementById('p1-r1')!.classList.toggle('won', fighters[0].rounds >= 1);
  document.getElementById('p1-r2')!.classList.toggle('won', fighters[0].rounds >= 2);
  document.getElementById('p2-r1')!.classList.toggle('won', fighters[1].rounds >= 1);
  document.getElementById('p2-r2')!.classList.toggle('won', fighters[1].rounds >= 2);
  clockNum.textContent = String(Math.ceil(roundClock)).padStart(2, '0');
  segTag.textContent = `${['STUDIO', 'STORM', 'FLOOD'][segmentIdx]} · R${roundNum}`;
  fightHud.classList.toggle('hidden', tvMode);
}

function drawHitboxOverlay(): void {
  if (hitboxCanvas.width !== window.innerWidth || hitboxCanvas.height !== window.innerHeight) {
    hitboxCanvas.width = window.innerWidth;
    hitboxCanvas.height = window.innerHeight;
  }
  hitboxCtx.clearRect(0, 0, hitboxCanvas.width, hitboxCanvas.height);
  if (tvMode) return;

  const projectBox = (x0: number, y0: number, x1: number, y1: number, color: string) => {
    const a = new THREE.Vector3(x0, y0, 0).project(fightCam);
    const b = new THREE.Vector3(x1, y1, 0).project(fightCam);
    const sx = (Math.min(a.x, b.x) * 0.5 + 0.5) * hitboxCanvas.width;
    const sy = (-Math.max(a.y, b.y) * 0.5 + 0.5) * hitboxCanvas.height;
    const sw = Math.abs(b.x - a.x) * 0.5 * hitboxCanvas.width;
    const sh = Math.abs(b.y - a.y) * 0.5 * hitboxCanvas.height;
    hitboxCtx.strokeStyle = color;
    hitboxCtx.lineWidth = 2;
    hitboxCtx.strokeRect(sx, sy, sw, sh);
    hitboxCtx.fillStyle = color.replace('1)', '0.18)');
    hitboxCtx.fillRect(sx, sy, sw, sh);
  };

  for (const f of fighters) {
    // Hurtbox (cyan)
    projectBox(f.x - 0.42, f.y, f.x + 0.42, f.y + (f.mode === 'crouch' ? 1.15 : 1.85), 'rgba(70, 220, 255, 1)');
    // Active Hitbox (red)
    if (f.mode === 'move' && f.move && f.modeFrame >= f.move.startup && f.modeFrame < f.move.startup + f.move.active) {
      const m = f.move;
      projectBox(f.x, f.y + m.height - 0.35, f.x + f.facing * m.range, f.y + m.height + 0.35, 'rgba(255, 70, 90, 1)');
    }
  }
}

// ---------- UI Wiring ----------
const btnMenu = document.getElementById('btn-menu')!;
const drawer = document.getElementById('drawer')!;
const btnMusic = document.getElementById('btn-music')!;
const btnAuto = document.getElementById('btn-auto')!;
const btnTv = document.getElementById('btn-tv')!;
const btnStage = document.getElementById('btn-stage')!;
const btnSeg = document.getElementById('btn-seg')!;
const btnPad = document.getElementById('btn-pad')!;
const btnVhs = document.getElementById('btn-vhs')!;
const btnBoxes = document.getElementById('btn-boxes')!;
const scanlines = document.getElementById('scanlines')!;
const statFps = document.getElementById('stat-fps')!;

function refreshAudioUi(): void {
  btnMusic.classList.toggle('active', music.enabled);
  btnMusic.textContent = music.enabled ? `♫ ${tvMode ? 'TV Muffled' : 'Ch. 0 On'}` : '♫ Audio: Off';
}

function updateTopButtons(): void {
  btnStage.textContent = `🎬 Stage: ${activeStage === 'weather' ? 'Weather' : 'Burn'}`;
  btnSeg.textContent = `⛈ Seg: ${['Studio', 'Storm', 'Flood'][segmentIdx]}`;
  btnTv.classList.toggle('active', tvMode);
  btnAuto.classList.toggle('active', autoMatch);
  btnAuto.textContent = autoMatch ? '■ Stop Auto' : '▶ Auto Match';
  document.querySelectorAll<HTMLButtonElement>('[data-st]').forEach((b) => b.classList.toggle('on', b.dataset.st === activeStage));
  document.querySelectorAll<HTMLButtonElement>('[data-sg]').forEach((b) => b.classList.toggle('on', Number(b.dataset.sg) === segmentIdx));
}

btnMenu.addEventListener('click', () => {
  drawer.classList.toggle('collapsed');
  btnMenu.classList.toggle('active', !drawer.classList.contains('collapsed'));
});
btnMusic.addEventListener('click', () => {
  if (music.enabled) {
    music.disable();
    audioUnlocked = false;
  } else {
    ensureAudio();
  }
  refreshAudioUi();
});
btnAuto.addEventListener('click', () => {
  autoMatch = !autoMatch;
  updateTopButtons();
});
function toggleTvMode(): void {
  tvMode = !tvMode;
  statTvToggles++;
  music.setMuffled(tvMode);
  refreshAudioUi();
  updateTopButtons();
}
btnTv.addEventListener('click', toggleTvMode);
btnStage.addEventListener('click', () => {
  activeStage = activeStage === 'weather' ? 'burn' : 'weather';
  applyStageAndSegment();
});
btnSeg.addEventListener('click', () => {
  segmentIdx = (segmentIdx + 1) % 3;
  applyStageAndSegment();
});
btnPad.classList.toggle('active', touch.visible);
btnPad.addEventListener('click', () => {
  touch.setVisible(!touch.visible);
  btnPad.classList.toggle('active', touch.visible);
});
btnVhs.addEventListener('click', () => {
  vhsOn = !vhsOn;
  post.vhs = vhsOn ? 0.85 : 0;
  scanlines.classList.toggle('off', !vhsOn);
  btnVhs.classList.toggle('on', vhsOn);
});
btnBoxes.addEventListener('click', () => {
  showHitboxes = !showHitboxes;
  btnBoxes.classList.toggle('on', showHitboxes);
  if (!showHitboxes) hitboxCtx.clearRect(0, 0, hitboxCanvas.width, hitboxCanvas.height);
});
document.getElementById('btn-reset')!.addEventListener('click', () => resetRound(true));
document.querySelectorAll<HTMLButtonElement>('[data-st]').forEach((b) =>
  b.addEventListener('click', () => {
    activeStage = b.dataset.st as StageId;
    applyStageAndSegment();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-sg]').forEach((b) =>
  b.addEventListener('click', () => {
    segmentIdx = Number(b.dataset.sg);
    applyStageAndSegment();
  }),
);

window.addEventListener('keydown', (e) => {
  if (!keys.has(e.code)) edgeKeys.add(e.code);
  keys.add(e.code);
  if (e.code === 'KeyV') toggleTvMode();
  else if (e.code === 'KeyB') {
    showHitboxes = !showHitboxes;
    btnBoxes.classList.toggle('on', showHitboxes);
    if (!showHitboxes) hitboxCtx.clearRect(0, 0, hitboxCanvas.width, hitboxCanvas.height);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('resize', () => {
  // The pipeline resizes the canvas and its current camera; keep the other view's camera and the outlines in step.
  const w = window.innerWidth;
  const h = window.innerHeight;
  fightCam.aspect = w / h;
  fightCam.updateProjectionMatrix();
  roomCam.aspect = w / h;
  roomCam.updateProjectionMatrix();
  setStylizedOutlineSize(h);
});

// ---------- Debug hook (`globalThis.__fresnel`): deterministic stills for before/after captures & smoke tests ----------
let debugFrozen = false;
/** Counters for smoke tests (`__fresnel.stats()`): clean hits, heavy hits (impact frame + shockwave), TV toggles. */
let statHits = 0;
let statHeavyHits = 0;
let statTvToggles = 0;
/** Debug: show the CRT-tube framing on the fight view (what TV mode shows until `room.glb` has loaded). */
let debugCrt = false;
let renderedFrames = 0;
type DebugImpact = 'none' | 'light' | 'heavy' | 'super';
/** Freeze the simulation in a reproducible pose (`clips` sampled at `t` s), optionally mid-impact `age` s after a hit. */
function debugStill(opts: { t?: number; clips?: [string, string]; gap?: number; impact?: DebugImpact; age?: number; wear?: [number, number] } = {}): void {
  debugFrozen = true;
  post.stillGrain = true;
  document.getElementById('callout')!.classList.remove('show');
  simTime = 1;
  hitstopFrames = 0;
  camTrauma = 0;
  camLean = 0;
  camPush = 0;
  const gap = opts.gap ?? 2.1;
  for (const f of fighters) {
    f.x = f.idx === 0 ? -gap / 2 : gap / 2;
    f.y = 0;
    f.vx = f.vy = 0;
    f.facing = f.idx === 0 ? 1 : -1;
    f.wear.value = opts.wear?.[f.idx] ?? 0;
    f.root.position.set(f.x, 0, 0);
    f.root.rotation.y = f.facing === 1 ? Math.PI * 0.5 : -Math.PI * 0.5;
    shadows[f.idx].position.set(f.x, 0.015, 0);
    shadows[f.idx].scale.setScalar(1);
    (shadows[f.idx].material as THREE.MeshBasicNodeMaterial).opacity = 0.62;
    if (f.fsm) {
      const want = opts.clips?.[f.idx] ?? 'idle';
      f.fsm.fadeTo(f.fsm.hasState(want) ? want : 'idle', { loop: true, fadeSec: 0 });
      f.fsm.update(opts.t ?? 0.6);
    }
  }
  post.tear = post.split = post.impact = post.zoom = post.focus = post.drain = post.speed = post.shock = 0;
  post.shockR = 0;
  flashes.clear();
  const kind = opts.impact ?? 'none';
  if (kind !== 'none') {
    const heavy = kind !== 'light';
    const superHit = kind === 'super';
    const age = opts.age ?? 0;
    const hitX = 0;
    const hitY = 1.15;
    updateFightCamera();
    fightCam.updateMatrixWorld();
    const v = new THREE.Vector3(hitX, hitY, 0).project(fightCam);
    post.shockX = v.x * 0.5 + 0.5;
    post.shockY = v.y * 0.5 + 0.5;
    if (heavy) {
      post.shockR = 0.02 + age * 1.45;
      post.shock = Math.max(0, (superHit ? 0.95 : 0.55) - age * 2.6);
      post.split = Math.max(0, (superHit ? 1.0 : 0.55) - age * 3.0);
      post.tear = Math.max(0, (superHit ? 0.9 : 0.42) - age * 2.4);
      post.impact = Math.max(0, (superHit ? 0.95 : 0.45) - age * 8.5);
      if (superHit) {
        post.zoom = Math.max(0, 0.85 - age * 4.2);
        post.drainX = post.shockX;
        post.drainY = post.shockY;
        post.drain = Math.max(0, 0.9 - age * 2.6);
      }
    } else {
      post.split = Math.max(0, 0.22 - age * 3.0);
    }
    flashes.flash(hitX, hitY, 0.5, superHit ? 0xffffff : heavy ? 0xffbb44 : 0xffe4b0, superHit ? 3.2 : heavy ? 2.1 : 1.1, heavy ? 5.5 : 3.2, heavy ? 0.25 : 0.14);
    flashes.update(fightCam, age, simTime);
  }
  rimCtrl.setSignal(simTime, vhsOn ? 1 : 0);
  updateFightCamera();
  if (kind === 'none') flashes.update(fightCam, 0, simTime);
  updateHud();
}
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: pipeline.backendName,
    frames: renderedFrames,
    tvMode,
    roomReady,
    stage: activeStage,
    seg: segmentIdx,
    hits: statHits,
    heavyHits: statHeavyHits,
    tvToggles: statTvToggles,
    ...pipeline.stats,
  }),
  still: debugStill,
  resume: () => {
    debugFrozen = false;
    post.stillGrain = false;
  },
  setCrt: (on: boolean) => {
    debugCrt = on;
  },
  setTv: (on: boolean) => {
    if (tvMode !== on) toggleTvMode();
    updateHud();
  },
  setStage: (stage: StageId, seg: number) => {
    activeStage = stage;
    segmentIdx = seg;
    applyStageAndSegment();
  },
};

// ---------- Main Render Loop ----------
const loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: (dt) => {
    if (!debugFrozen) updateSimulation(dt);
  },
  onRender: (dt, _alpha, emaMs) => {
    const nowMs = performance.now();
    const roomView = tvMode && roomReady;
    syncView(roomView);
    if (roomView) {
      // Render live 4:3 fight broadcast onto the CRT TV screen inside the 3:33 a.m. living room!
      fightCam.aspect = 4 / 3;
      fightCam.updateProjectionMatrix();
      post.crt = 0;
      post.update(nowMs);
      post.renderToTarget(renderer, fightScene, fightCam, tvTarget, tvPassScale());

      // Subtle CRT screen flicker illuminating the dark living room
      roomGlow.intensity = 4.2 + Math.sin(nowMs * 0.023) * 0.55 + post.impact * 4.5;
    } else {
      fightCam.aspect = window.innerWidth / window.innerHeight;
      fightCam.updateProjectionMatrix();
      post.crt = tvMode || debugCrt ? 1 : 0;
      post.update(nowMs);
    }
    pipeline.render(dt);
    const fps = emaMs > 0.1 ? Math.round(1000 / emaMs) : 60;
    statFps.textContent = `${fps} fps`;
    renderedFrames++;
  },
});

/** Fight view: fight scene + broadcast post effect. Room view: the living room, plain (the TV carries the broadcast). */
let viewIsRoom = false;
function syncView(room: boolean): void {
  if (room === viewIsRoom) return;
  viewIsRoom = room;
  pipeline.setView(room ? roomScene : fightScene, room ? roomCam : fightCam);
  if (room) pipeline.removePostEffect('broadcast');
  else pipeline.addPostEffect('broadcast', broadcastEffect);
}

/** The TV's fight pass: up to ~960 px tall (2× the 480-line target) rather than the full drawing buffer. */
const tvSize = new THREE.Vector2();
function tvPassScale(): number {
  renderer.getDrawingBufferSize(tvSize);
  return Math.min(1, 960 / Math.max(1, tvSize.y));
}

Promise.all([
  loadFighterGlb(fighters[0]),
  loadFighterGlb(fighters[1]),
  loadStageGlb('weather'),
  loadStageGlb('burn'),
  loadRoomGlb(),
]).then(() => {
  applyStageAndSegment();
  resetRound(false);
  updateTopButtons();
  loop.start();
});

window.addEventListener('beforeunload', () => {
  loop.stop();
  music.dispose();
  touch.dispose();
  post.dispose();
  tvTarget.dispose();
  pipeline.dispose();
});
