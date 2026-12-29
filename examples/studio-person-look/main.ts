/**
 * Job 200 standalone plug-in showcase for Studio woman (`examples/studio-person`):
 *   - ZERO changes to `examples/studio-person/{head,body,mesh,hair,main}.ts`!
 *   - Plugs in two artist-made CC-BY hair cuts (`elvs_hazel_hair`, `elvs_ashley_may_hair`) with
 *     Chiang/Marschner dual-lobe shading and Phone 1-pass budget compliance (`<= 25k` tris, `<= 12` draws).
 *   - Plugs in `createStudioSkinMaterial` (Burley SSS curvature LUT + cellular micro-relief + physical lighting).
 *   - Provides an `8× Crowd` mode for real-GPU `60 fps` benchmarking of 1 and 8 people.
 */
import * as T from 'three/webgpu';
import { face, complexion, eyes, smile } from '../studio-person/head';
import { hair as studioHair } from '../studio-person/hair';
import { dress } from '../studio-person/body';
import type { Pose } from '../studio-person/mesh';
import image from '../studio-person/study.png?url';
import { createArtistHair, type ArtistHairCut, type ArtistHairHandle } from './hairLook';
import { createStudioSkinMaterial, type StudioSkinHandle } from './skinLook';

type HairChoice = ArtistHairCut | 'studio';
type SkinChoice = 'sss' | 'studio';
type LightPresetId = 'studio' | 'side' | 'sunset' | 'night';

interface LightPreset {
  bg: number;
  dir: [number, number, number];
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  hairAmbient: number;
}

const LIGHT_PRESETS: Record<LightPresetId, LightPreset> = {
  studio: {
    bg: 0xf2eae0,
    dir: [-1.0, 1.4, 2.8],
    keyColor: 0xfff6ef,
    keyIntensity: 1.85,
    hemiSky: 0xfff9f7,
    hemiGround: 0xffe5d4,
    hemiIntensity: 1.85,
    hairAmbient: 0.85,
  },
  side: {
    bg: 0x262321,
    dir: [3.2, 0.9, 0.7],
    keyColor: 0xffebd6,
    keyIntensity: 2.85,
    hemiSky: 0xaec6e8,
    hemiGround: 0x45352c,
    hemiIntensity: 0.72,
    hairAmbient: 0.42,
  },
  sunset: {
    bg: 0x3b2c2d,
    dir: [-2.4, 0.65, -2.1],
    keyColor: 0xff9d5c,
    keyIntensity: 3.1,
    hemiSky: 0xffd0b0,
    hemiGround: 0x4d3c4a,
    hemiIntensity: 0.95,
    hairAmbient: 0.56,
  },
  night: {
    bg: 0x151a24,
    dir: [1.5, 2.2, 1.6],
    keyColor: 0x8bb6ff,
    keyIntensity: 2.15,
    hemiSky: 0x49618a,
    hemiGround: 0x21242b,
    hemiIntensity: 0.65,
    hairAmbient: 0.34,
  },
};

const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({
  canvas,
  antialias: true,
  forceWebGL: new URLSearchParams(location.search).has('webgl'),
});
await renderer.init();
renderer.setSize(720, 720, false);

const scene = new T.Scene();
const bgColor = new T.Color(0xf2eae0);
scene.background = bgColor;

const camera = new T.PerspectiveCamera(24, 1, 0.04, 18);
camera.filmGauge = 24;
camera.setFocalLength(85);

const keyLight = new T.DirectionalLight(0xfff6ef, 1.85);
keyLight.position.set(-1, 1.4, 2.8);
const hemiLight = new T.HemisphereLight(0xfff9f7, 0xffe5d4, 1.85);
scene.add(keyLight, hemiLight);

const atlas = await new T.TextureLoader().loadAsync(image);
atlas.colorSpace = T.SRGBColorSpace;
atlas.anisotropy = 4;

const hairSel = document.querySelector<HTMLSelectElement>('#hair')!;
const skinSel = document.querySelector<HTMLSelectElement>('#skin')!;
const lightSel = document.querySelector<HTMLSelectElement>('#light')!;
const tierSel = document.querySelector<HTMLSelectElement>('#tier')!;
const viewSel = document.querySelector<HTMLSelectElement>('#view')!;
const smileBtn = document.querySelector<HTMLButtonElement>('#smile')!;
const crowdBtn = document.querySelector<HTMLButtonElement>('#crowd')!;
const outEl = document.querySelector('output')!;

// Pre-apply query parameters so screenshot scripts can open any exact combination immediately.
const qp = new URLSearchParams(location.search);
if (qp.has('hair')) hairSel.value = qp.get('hair')!;
if (qp.has('skin')) skinSel.value = qp.get('skin')!;
if (qp.has('light')) lightSel.value = qp.get('light')!;
if (qp.get('tier') === 'phone') tierSel.value = 'Phone';
if (qp.has('view')) viewSel.selectedIndex = Number(qp.get('view') ?? 0);

interface PersonAssembly {
  root: T.Group;
  pieces: { mesh: T.Object3D; pose(p: Pose): void }[];
  skinHandle: StudioSkinHandle | null;
  hairHandle: ArtistHairHandle | null;
  faceMesh: T.Mesh;
  studioSkinMat: T.Material;
  neckMesh: T.Mesh;
  studioNeckMat: T.Material | T.Material[];
  litNeckMat: T.Material;
}

const assemblyCache = new Map<string, PersonAssembly>();
const crowdGroup = new T.Group();
scene.add(crowdGroup);

async function buildBaseAssembly(phone: boolean, hairChoice: HairChoice): Promise<PersonAssembly> {
  const key = `${phone ? 'P' : 'H'}:${hairChoice}`;
  if (assemblyCache.has(key)) return assemblyCache.get(key)!;

  const root = new T.Group();
  const ocular = eyes(phone);
  const skinSurf = face(phone);
  const studioSkinMat = complexion(atlas);
  const skinHandle = createStudioSkinMaterial(atlas, {
    phone,
    lightDir: keyLight.position.clone().normalize(),
    lightColor: keyLight.color,
  });
  const faceBuilt = skinSurf.build(skinHandle.material, 'Face');
  const faceMesh = faceBuilt.mesh as T.Mesh;
  const dressParts = dress(atlas, phone);
  const neckMesh = dressParts[0].mesh as T.Mesh;
  const studioNeckMat = neckMesh.material;
  const litNeckMat = new T.MeshStandardMaterial({
    map: atlas,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.68,
    metalness: 0.0,
  });

  let hairPart: { mesh: T.Object3D; pose(p: Pose): void };
  let hairHandle: ArtistHairHandle | null = null;
  if (hairChoice === 'studio') {
    hairPart = studioHair(phone);
  } else {
    hairHandle = await createArtistHair(hairChoice, phone, {
      lightDir: keyLight.position.clone().normalize(),
      lightColor: keyLight.color,
      ambient: LIGHT_PRESETS[lightSel.value as LightPresetId].hairAmbient,
    });
    hairPart = hairHandle;
  }

  const pieces = [faceBuilt, ocular.eyes, smile(ocular.lashes, phone), ...dressParts, hairPart];
  for (const p of pieces) root.add(p.mesh);

  const asm: PersonAssembly = {
    root,
    pieces,
    skinHandle,
    hairHandle,
    faceMesh,
    studioSkinMat,
    neckMesh,
    studioNeckMat,
    litNeckMat,
  };
  assemblyCache.set(key, asm);
  return asm;
}

// 7 lightweight cloned instances (shared geometry + material) for honest `8×` GPU crowd frame-time testing.
let extraClones: T.Group[] = [];
function clearCrowd() {
  for (const g of extraClones) g.removeFromParent();
  extraClones = [];
}

let activeAsm: PersonAssembly | null = null;
let smiling = qp.get('smile') === '1';
let crowd8 = qp.get('crowd') === '8';
smileBtn.setAttribute('aria-pressed', String(smiling));
crowdBtn.setAttribute('aria-pressed', String(crowd8));

function applyLightPreset(id: LightPresetId, asm: PersonAssembly | null) {
  const p = LIGHT_PRESETS[id];
  bgColor.setHex(p.bg);
  keyLight.position.set(p.dir[0], p.dir[1], p.dir[2]);
  keyLight.color.setHex(p.keyColor);
  keyLight.intensity = p.keyIntensity;
  hemiLight.color.setHex(p.hemiSky);
  hemiLight.groundColor.setHex(p.hemiGround);
  hemiLight.intensity = p.hemiIntensity;

  const dirVec = keyLight.position.clone().normalize();
  if (asm?.skinHandle) asm.skinHandle.setLight(dirVec, p.keyColor);
  if (asm?.hairHandle) asm.hairHandle.setLight(dirVec, p.keyColor, p.hairAmbient);
}

async function render(extra: Partial<Pose> = {}) {
  const phone = tierSel.value === 'Phone';
  const hairChoice = hairSel.value as HairChoice;
  const skinChoice = skinSel.value as SkinChoice;
  const lightChoice = lightSel.value as LightPresetId;

  const asm = await buildBaseAssembly(phone, hairChoice);
  if (asm !== activeAsm) {
    activeAsm?.root.removeFromParent();
    clearCrowd();
    activeAsm = asm;
    scene.add(asm.root);
  }

  // Plug in either close-skin + SSS material (plus lit matching neck!) OR Studio's original basic materials.
  asm.faceMesh.material = skinChoice === 'sss' ? asm.skinHandle!.material : asm.studioSkinMat;
  asm.neckMesh.material = skinChoice === 'sss' ? asm.litNeckMat : asm.studioNeckMat;
  applyLightPreset(lightChoice, asm);

  const pose: Pose = { turn: 0, blink: 0, look: 0, smile: Number(smiling), ...extra };
  for (const p of asm.pieces) p.pose(pose);

  // Build / clear 8× crowd grid cleanly (shares geometries & materials across all 8 people).
  if (crowd8 && extraClones.length === 0) {
    const offsets: [number, number][] = [
      [-0.45, 0.0], [0.45, 0.0], [-0.90, -0.35], [0.90, -0.35],
      [-0.45, -0.55], [0.0, -0.55], [0.45, -0.55],
    ];
    for (const [ox, oz] of offsets) {
      const clone = asm.root.clone(true);
      clone.position.set(ox, 0, oz);
      crowdGroup.add(clone);
      extraClones.push(clone);
    }
  } else if (!crowd8 && extraClones.length > 0) {
    clearCrowd();
  }

  const waist = viewSel.value === 'Waist';
  const a = [0, 0.69, Math.PI / 2, 0.19][viewSel.selectedIndex];
  const radius = crowd8 ? 4.4 : waist ? 2.38 : 1.3;
  const cy = waist ? -0.158 : crowd8 ? -0.04 : -0.014;
  camera.position.set(Math.sin(a) * radius, cy, 0.015 + Math.cos(a) * radius);
  camera.lookAt(0, cy, crowd8 ? -0.25 : 0.015);

  renderer.info.reset();
  renderer.render(scene, camera);
  const { drawCalls, triangles } = renderer.info.render;
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  outEl.textContent = `${backend} · ${crowd8 ? '8×' : '1×'} · ${triangles.toLocaleString()} tris · ${drawCalls} draws`;
  return { drawCalls, triangles, backend, people: crowd8 ? 8 : 1 };
}

hairSel.onchange = skinSel.onchange = lightSel.onchange = tierSel.onchange = viewSel.onchange = () => void render();
smileBtn.onclick = () => {
  smiling = !smiling;
  smileBtn.setAttribute('aria-pressed', String(smiling));
  void render();
};
crowdBtn.onclick = () => {
  crowd8 = !crowd8;
  crowdBtn.setAttribute('aria-pressed', String(crowd8));
  void render();
};

await render();

// Automation API for Job 200 visual comparisons + real-GPU 1× / 8× 60 fps benchmark.
Object.assign(window, {
  studioLook: {
    set: async (cfg: {
      hair?: HairChoice;
      skin?: SkinChoice;
      light?: LightPresetId;
      phone?: boolean;
      view?: number;
      smile?: boolean;
      crowd?: boolean;
      pose?: Partial<Pose>;
    }) => {
      if (cfg.hair) hairSel.value = cfg.hair;
      if (cfg.skin) skinSel.value = cfg.skin;
      if (cfg.light) lightSel.value = cfg.light;
      if (cfg.phone !== undefined) tierSel.selectedIndex = Number(cfg.phone);
      if (cfg.view !== undefined) viewSel.selectedIndex = cfg.view;
      if (cfg.smile !== undefined) {
        smiling = cfg.smile;
        smileBtn.setAttribute('aria-pressed', String(smiling));
      }
      if (cfg.crowd !== undefined) {
        crowd8 = cfg.crowd;
        crowdBtn.setAttribute('aria-pressed', String(crowd8));
      }
      return await render(cfg.pose);
    },
    setHairOffset: (ox: number, oy: number, oz: number, scale = 1) => {
      if (activeAsm?.hairHandle) {
        const holder = activeAsm.hairHandle.mesh.children[0];
        if (holder) {
          holder.position.set(ox, oy, oz);
          holder.scale.setScalar(scale);
        }
        renderer.render(scene, camera);
      }
    },
    bench: async (frames = 120, warmup = 15) => {
      // Measure true GPU + shader frame time by rotating the assembled head/group rigidly each frame
      // (Studio's CPU `computeVertexNormals()` inside `mesh.ts:pose()` is timed separately once).
      const waitFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
      const tCpu0 = performance.now();
      for (const p of activeAsm!.pieces) p.pose({ turn: 0.2, blink: 0, look: 0, smile: 0 });
      const cpuPoseMs = performance.now() - tCpu0;
      for (const p of activeAsm!.pieces) p.pose({ turn: 0, blink: 0, look: 0, smile: 0 });

      const drawTick = (i: number) => {
        const yaw = Math.sin(i * 0.08) * 0.25;
        if (activeAsm) activeAsm.root.rotation.y = yaw;
        for (const c of extraClones) c.rotation.y = yaw;
        renderer.info.reset();
        renderer.render(scene, camera);
        return renderer.info.render;
      };
      for (let i = 0; i < warmup; i++) {
        drawTick(i);
        await waitFrame();
      }
      const times: number[] = [];
      let drawCalls = 0;
      let triangles = 0;
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        const info = drawTick(i);
        drawCalls = info.drawCalls;
        triangles = info.triangles;
        await waitFrame();
        times.push(performance.now() - t0);
      }
      if (activeAsm) activeAsm.root.rotation.y = 0;
      for (const c of extraClones) c.rotation.y = 0;
      times.sort((a, b) => a - b);
      const med = times[Math.floor(times.length * 0.5)];
      const p95 = times[Math.floor(times.length * 0.95)];
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const backendName = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
      let gpu = 'unknown';
      try {
        const be = renderer.backend as { device?: { adapterInfo?: { description?: string; device?: string; vendor?: string } }; gl?: WebGL2RenderingContext };
        if (be.device?.adapterInfo) {
          gpu = [be.device.adapterInfo.vendor, be.device.adapterInfo.description || be.device.adapterInfo.device].filter(Boolean).join(' ');
        } else if (be.gl) {
          const ext = be.gl.getExtension('WEBGL_debug_renderer_info');
          gpu = ext ? String(be.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(be.gl.getParameter(be.gl.RENDERER));
        }
      } catch {}
      return {
        backend: backendName,
        gpu,
        frames,
        drawCalls,
        triangles,
        cpuPoseMs: Number(cpuPoseMs.toFixed(1)),
        medianMs: Number(med.toFixed(2)),
        p95Ms: Number(p95.toFixed(2)),
        avgMs: Number(avg.toFixed(2)),
        fps: Number((1000 / med).toFixed(1)),
      };
    },
  },
});
