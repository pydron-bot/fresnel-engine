import type { Hold } from './hands';
import * as T from 'three/webgpu';
import { face, complexion, eyes, smile } from './head';
import { createStudioSkinMaterial, type StudioSkinHandle } from './skinLook';
import { street } from './street';
import { fitPiece, people, type Adult } from './cast';
import { hair, roots, crop } from './hair';
import { dress, type OutfitPreset } from './body';
import { smooth, type Pose } from './mesh';
import { createChestnutStrandHair, type ChestnutHairRig } from './strandHairFit';
import {
  buildHairShadowSkinMultiplier, createHairDepthShadowPass,
  type HairDepthShadowPass, type HairPresetId,
} from '../../src/experimental/strandHair';
import image from './diffuse.jpg?url';

const url = new URL(location.href);
const reqSize = Math.max(256, Math.min(2048, Number(url.searchParams.get('size')) || 720));
const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({
  canvas,
  antialias: true,
  forceWebGL: url.searchParams.has('webgl'),
});
await renderer.init();
// Several controls can render before the next animation frame. Give
// every new pose its own frame so Three refreshes the skeleton as well.
renderer.frameAutoUpdate = false;
renderer.setSize(reqSize, reqSize, false);
const scene = new T.Scene();
scene.background = new T.Color(0xf2eae0);
const camera = new T.PerspectiveCamera(24, 1, 0.04, 60);
camera.filmGauge = 24;
camera.setFocalLength(85);
const light = new T.DirectionalLight(0xfff6ef, 1.75);
light.position.set(-1, 1.4, 2.8);
const sky = new T.HemisphereLight();
scene.add(light, sky);
const rig = document.querySelector<HTMLSelectElement>('#rig')!;
const lighting = [
  [0xfff8f3, 1.29, -1, 1.4, 3.6, 0xfff9f8, 0xfff0e7, 1.87, 0xf2eae0],
  [0xffe4bf, 3.5, 3, 0.9, 0.85, 0xc5defd, 0xffdebd, 1.3, 0xd9e2ed],
  [0xffba70, 4.7, 0, 3, 1.1, 0x8cafff, 0xa8867b, 0.65, 0x161628],
  [0xabc8ff, 1.35, -1, 1, -0.25, 0x8aabff, 0xae9299, 1.45, 0x506895],
  [0xf0f7ff, 3.7, -0.35, -1.3, 1.05, 0x6587d2, 0x6c5a53, 0.5, 0x10121e],
  // Matched white sources for checking which highlights move with the key.
  ...[
    [-3, 0.75, 0.95],
    [3, 0.75, 0.95],
    [0, 0.75, -3],
  ].map((p) => [0xffffff, 3.35, ...p, 0xffffff, 0xffffff, 0.68, 0x858993]),
];
const picker = document.querySelector<HTMLSelectElement>('#person')!;
const hairModeSel = document.querySelector<HTMLSelectElement>('#hairMode');
const presetSel = document.querySelector<HTMLSelectElement>('#hairPreset');
if (hairModeSel && url.searchParams.get('hair')) hairModeSel.value = url.searchParams.get('hair')!;
if (presetSel && url.searchParams.get('preset')) presetSel.value = url.searchParams.get('preset')!;
const melaninParam = url.searchParams.get('melanin');
const melaninOverride = melaninParam
  ? (melaninParam.split(',').map(Number) as [number, number])
  : undefined;
const strandHairRigs = new Map<string, ChestnutHairRig>();
let activeHairRig: ChestnutHairRig | null = null;
let pageShadowPass: HairDepthShadowPass | null = null;
let lastTickMs: number | null = null;
let motionStartMs: number | null = null;
let lastMotionKey = '';
const MOTION_CYCLES: Record<string, number> = { Stop: 2.0, Climb: 2.4, Sit: 5.3 };
const tmpHairLightDir = new T.Vector3();
const tmpHeadMeshes: T.Mesh[] = [];
const hairWindVec: [number, number, number] = [Number(url.searchParams.get('wind') ?? 0), 0, 0];
let hairYawOverride = url.searchParams.has('yaw') ? Number(url.searchParams.get('yaw')) : null;
let hairPitchOverride = url.searchParams.has('pitch') ? Number(url.searchParams.get('pitch')) : null;
let hairDistOverride = url.searchParams.has('dist') ? Number(url.searchParams.get('dist')) : null;
let hairCyOverride = url.searchParams.has('cy') ? Number(url.searchParams.get('cy')) : null;
const hairHeadTurn = Number(url.searchParams.get('headTurn') ?? 0);
picker.value = url.searchParams.get('person') ?? '';
if (picker.selectedIndex < 0) picker.selectedIndex = 0;
const id = picker.value as Adult | '';
const adult = id ? people[id] : undefined;
const atlases = import.meta.glob<string>(
  ['./brick.jpg', './indigo.jpg', './sage.jpg', './sienna.jpg', './petrol.jpg', './cornflower.jpg'],
  {
    query: '?url',
    import: 'default',
  },
);
const atlas = await new T.TextureLoader().loadAsync(id ? await atlases['./' + id + '.jpg']() : image);
atlas.colorSpace = T.SRGBColorSpace;
atlas.anisotropy = 4;
const tier = document.querySelector<HTMLSelectElement>('#tier')!;
const view = document.querySelector<HTMLSelectElement>('#view')!;
const smileButton = document.querySelector<HTMLButtonElement>('#smile')!;
const outfitPicker = document.querySelector<HTMLSelectElement>('#outfit')!;
const windSlider = document.querySelector<HTMLInputElement>('#wind')!;
const bareButton = document.querySelector<HTMLButtonElement>('#bare')!;
bareButton.onclick = () => {
  bareButton.setAttribute('aria-pressed', String(bareButton.getAttribute('aria-pressed') !== 'true'));
  render();
};
const fitting = document.querySelector<HTMLSelectElement>('#fitting')!;
const arm = document.querySelector<HTMLSelectElement>('#arm')!;
if (id && id !== 'sienna' && id !== 'petrol' && id !== 'cornflower') {
  for (const item of outfitPicker.querySelectorAll('option[value=overcoat],option[value=pleats]')) item.remove();
} else {
  const choice = url.searchParams.get('garment');
  if (choice === 'overcoat' || choice === 'pleats') outfitPicker.value = choice;
}
const live = document.querySelector<HTMLButtonElement>('#live')!;
const closeSkin = new Map<boolean, StudioSkinHandle>();
// Paint the short growth into the rest surface, so the hairline follows
// the same skin through a head turn and through the walking animation.
function nape(mesh: T.Mesh<T.BufferGeometry, T.Material>) {
  const pos = mesh.geometry.attributes.position;
  const color = new T.Float32BufferAttribute(new Float32Array(3 * pos.count), 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 3200,
      y = 425 - pos.getY(i) * 3200;
    const rear = -pos.getZ(i) * 3200;
    const edge = 733 - 0.0029 * x * x + 6 * Math.sin(x * 0.13);
    const amount = smooth(rear, 10, 114) * (1 - smooth(y, edge - 93, edge + 14));
    color.setXYZ(i, 1 - amount * 0.957, 1 - amount * 0.939, 1 - amount * 0.908);
  }
  mesh.geometry.setAttribute('color', color);
  mesh.material.vertexColors = true;
}
function create(phone: boolean, street = false, outfit: OutfitPreset = 'default') {
  const cropped = id === 'brick' || id === 'sienna';
  const ocular = eyes(phone, adult?.iris, adult?.brows);
  const skin = face(phone, street, id === 'sienna');
  // Reserve the close skin shader for portrait distances. The walking
  // model keeps its simpler material, including the two near levels.
  const handle = street
    ? undefined
    : createStudioSkinMaterial(atlas, {
        phone,
        sculpted: id === 'sienna',
        delight: 0,
        relief: id === 'sage' || id === 'petrol' ? 0.88 : 0.65,
        crease: id === 'sage' ? 1.2 : id === 'petrol' ? 0.65 : 0,
      });
  const head = skin.build(handle?.material ?? complexion(atlas, false, id === 'sienna'), 'Face');
  const pieces = [
    head,
    ocular.eyes,
    smile(ocular.lashes, phone),
    ...dress(
      atlas,
      phone,
      street,
      cropped || id === 'cornflower',
      outfit,
      outfit === 'default' && (id === 'sienna' || id === 'petrol' || id === 'cornflower') ? id : undefined,
    ),
    cropped
      ? crop(phone, people[id].hair, id === 'sienna')
      : hair(phone, street, adult?.hair, id === 'petrol' ? 'silver' : id === 'cornflower' ? 'curl' : 'bob'),
    roots(phone, adult?.brows, !cropped),
  ];
  if (id === 'cornflower') {
    for (const { mesh } of pieces) if (mesh.name === 'Face' || mesh.name === 'Neck') nape(mesh);
  }
  if (id) for (const part of pieces) fitPiece(part, id, street);
  if (handle) {
    closeSkin.set(phone, handle);
    const geo = head.mesh.geometry;
    geo.setAttribute('portraitRest', geo.attributes.position.clone());
  }
  return pieces;
}
const builds = new Map<string, ReturnType<typeof create>>();
const hairRests = new WeakMap<T.BufferGeometry, Float32Array>();
const hairDirty = new WeakSet<T.BufferGeometry>();
let current: ReturnType<typeof create> = [];
let frame = 0;
let lastTime = 0.25;
let lastAngle = 0.17;
let smiling = false,
  playing = false;
const motion = document.querySelector<HTMLSelectElement>('#motion')!;
// A fresh page frees all GPU resources from the previous cast member.
// Preserve the framing so the same pose can be compared across people.
const selectors = [tier, view, rig, motion, fitting, arm];
for (const s of selectors) {
  const raw = url.searchParams.get(s.id);
  if (raw === null) continue;
  const i = Number(raw);
  if (Number.isInteger(i) && i >= 0 && i < s.length) s.selectedIndex = i;
  else {
    const byVal = [...s.options].findIndex((o) => o.value.toLowerCase() === raw.toLowerCase() || o.text.toLowerCase() === raw.toLowerCase());
    if (byVal >= 0) s.selectedIndex = byVal;
  }
}
picker.onchange = () => {
  url.searchParams.set('person', picker.value);
  if (fitting.hidden) url.searchParams.delete('garment');
  else url.searchParams.set('garment', outfitPicker.value);
  for (const s of selectors) url.searchParams.set(s.id, String(s.selectedIndex));
  location.assign(url);
};
const levels = new Map<string, ReturnType<typeof street>>();
let visible: ReturnType<typeof street> | undefined;
function ensureBrowsPiece(pieces: ReturnType<typeof create>) {
  const existing = pieces.find((p) => p.mesh.name === 'Brows');
  if (existing) return existing;
  const rootsPart = pieces.find((p) => p.mesh.name === 'Roots');
  if (!rootsPart) return null;
  const srcGeo = rootsPart.mesh.geometry;
  const uv = srcGeo.attributes.uv;
  const idx = srcGeo.index;
  if (!uv || !idx) return null;
  const browIndices: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    if (uv.getY(a) <= 0.245 && uv.getY(b) <= 0.245 && uv.getY(c) <= 0.245) browIndices.push(a, b, c);
  }
  const browGeo = new T.BufferGeometry();
  for (const [k, attr] of Object.entries(srcGeo.attributes)) browGeo.setAttribute(k, attr);
  browGeo.setIndex(browIndices);
  browGeo.computeBoundingSphere();
  const mesh = new T.Mesh(browGeo, rootsPart.mesh.material);
  mesh.name = 'Brows';
  mesh.visible = false;
  const piece: ReturnType<typeof create>[number] = {
    mesh,
    vertices: [],
    pose() {
      mesh.position.copy(rootsPart.mesh.position);
      mesh.rotation.copy(rootsPart.mesh.rotation);
    },
  };
  pieces.push(piece);
  scene.add(mesh);
  return piece;
}
function render(
  extra: Partial<Pose> = {},
  time = lastTime,
  angle = lastAngle,
  inspection?: { distance: number; azimuth: number; bare: boolean; aimY?: number },
  dt = 1 / 60,
) {
  lastTime = time;
  lastAngle = angle;
  const [key, power, x, y, z, fill, bounce, strength, bg] = lighting[rig.selectedIndex];
  light.color.setHex(key);
  light.position.set(x, y, z);
  light.intensity = power;
  sky.color.setHex(fill);
  sky.groundColor.setHex(bounce);
  sky.intensity = strength;
  (scene.background as T.Color).setHex(bg);
  const phone = tier.value === 'Phone';
  const outfit = (outfitPicker.value || 'default') as OutfitPreset;
  const tailoring = outfit === 'overcoat' || outfit === 'pleats';
  const liveGarment = tailoring && (url.searchParams.has('motion') || playing || motion.value !== 'Idle');
  if (tailoring && !liveGarment) {
    angle = Number(fitting.value);
    inspection = undefined;
  }
  arm.hidden = !tailoring || liveGarment;
  fitting.hidden = !tailoring || liveGarment;
  view.hidden = tailoring && !liveGarment;
  const wind = Number(windSlider.value) / 100;
  const close = !tailoring && view.selectedIndex >= 9;
  const distance = tailoring || close ? 0 : view.selectedIndex - 5;
  const thumb = view.selectedIndex >= 14;
  const hold = !tailoring && view.selectedIndex >= 11
    ? (view.options[thumb ? view.selectedIndex - 3 : view.selectedIndex].value as Hold)
    : undefined;
  motion.hidden = distance < 0 || (tailoring && !liveGarment) || !!hold;
  bareButton.hidden = distance >= 0;
  visible?.group.removeFromParent();
  if (distance >= 0) {
    for (const p of current) p.mesh.removeFromParent();
    current = [];
    const level = distance === 0 ? Number(phone) : distance;
    const lk = `${level}:${outfit}:${hold ?? ''}`;
    if (!levels.has(lk))
      levels.set(lk, street(level, level < 2 ? create(level === 1, true, outfit) : [], id || undefined, outfit, hold));
    visible = levels.get(lk)!;
    scene.add(visible.group);
    visible.play(tailoring && !liveGarment ? arm.value : hold ? 'Rest' : motion.value, time, { turn: 0, blink: 0, look: 0, smile: Number(smiling), ...extra }, wind);
    const height = adult?.height ?? 1;
    const radius = inspection?.distance ?? (tailoring ? 2.45 : [2, 5, 15, 40][distance]);
    camera.setFocalLength(distance === 0 ? 24 / Math.max(1, height) : 31);
    const aim = (inspection?.aimY ?? (inspection ? 1.32 : motion.value === 'Climb' && liveGarment ? visible.hipWorldY() - 0.05 : 0.865)) * height;
    camera.position.set(radius * Math.sin(angle), aim, radius * Math.cos(angle));
    camera.lookAt(0, aim, 0);
    if (hold) {
      const point = visible.handPoint();
      if (thumb) point.add(new T.Vector3(-0.031, 0.024, 0.008));
      const offset = !thumb
        ? new T.Vector3(-0.14, 0.076, 0.25)
        : hold === 'Cup'
          ? new T.Vector3(-0.078, 0.026, 0.134)
          : new T.Vector3(-0.161, 0.049, 0.053);
      camera.position.copy(point).add(offset);
      camera.lookAt(point);
    } else if (close) {
      const shoe = view.selectedIndex === 10;
      const point = visible.focus(shoe);
      point.y -= shoe ? 0.03 : 0.045;
      if (shoe) point.z += 0.045;
      camera.position.copy(point).add(new T.Vector3(0.31, 0.075, shoe ? 0.24 : 0.12));
      camera.lookAt(point);
    }
  } else {
    camera.setFocalLength(85);
    const bk = `${phone}:${outfit}`;
    if (!builds.has(bk)) builds.set(bk, create(phone, false, outfit));
    const pieces = builds.get(bk)!;
    closeSkin.get(phone)?.setLight(light.position, light.color);
    if (pieces !== current) {
      for (const p of current) p.mesh.removeFromParent();
      current = pieces;
      for (const p of current) scene.add(p.mesh);
    }
    const pose = { turn: hairHeadTurn, blink: 0, look: 0, smile: Number(smiling), ...extra };
    const bare = inspection?.bare ?? bareButton.getAttribute('aria-pressed') === 'true';
    const useNewHair = !id && (hairModeSel ? hairModeSel.value === 'new' : url.searchParams.get('hair') === 'new');
    const hairTier = tier.value === 'Ultra' ? 'ultra' : phone ? 'phone' : 'high';
    const presetId = (presetSel?.value || url.searchParams.get('preset') || 'bob') as HairPresetId | 'bob';
    const radius = inspection?.distance ?? hairDistOverride ?? (view.value === 'Waist' ? 2.38 : view.selectedIndex === 4 ? 0.5 : 1.3);
    pageShadowPass?.disable();
    let fade = 1.0;
    if (useNewHair && !bare) {
      ensureBrowsPiece(current);
      if (hairTier !== 'phone' && !pageShadowPass) pageShadowPass = createHairDepthShadowPass(256);
      const key = `${presetId}:${hairTier}`;
      if (!strandHairRigs.has(key)) {
        for (const [oldKey, oldRig] of strandHairRigs) {
          oldRig.group.removeFromParent();
          oldRig.dispose();
          strandHairRigs.delete(oldKey);
        }
        strandHairRigs.set(key, createChestnutStrandHair(presetId, hairTier, melaninOverride, undefined, hairTier === 'phone' ? null : pageShadowPass));
      }
      const nextRig = strandHairRigs.get(key)!;
      if (activeHairRig && activeHairRig !== nextRig) activeHairRig.group.removeFromParent();
      activeHairRig = nextRig;
      scene.add(activeHairRig.group);
      fade = activeHairRig.mesh.setLodDistance(radius, 3.5, 5.5);
      activeHairRig.setViewport(camera.fov, reqSize);
      activeHairRig.step(dt, pose.turn, [hairWindVec[0] || wind * 6, 0, hairWindVec[2]], 0, time);
      const skinH = closeSkin.get(phone);
      if (skinH && activeHairRig.shadowPass && !(skinH.material.userData as { hairShadowAttached?: boolean }).hairShadowAttached) {
        const prevColorNode = skinH.material.colorNode;
        if (prevColorNode) {
          skinH.material.colorNode = (prevColorNode as never as { mul: (x: unknown) => typeof prevColorNode }).mul(buildHairShadowSkinMultiplier(activeHairRig.shadowPass));
          skinH.material.needsUpdate = true;
        }
        (skinH.material.userData as { hairShadowAttached?: boolean }).hairShadowAttached = true;
      }
    } else if (activeHairRig) {
      activeHairRig.group.removeFromParent();
      activeHairRig = null;
    }
    for (const p of current) {
      if (p.mesh.name === 'Chestnut waves' && useNewHair) {
        p.mesh.visible = !bare && fade < 0.85;
      } else if (p.mesh.name === 'Roots' && useNewHair) {
        // Real strand hair replaces the painted hairline/ear-seam patch; keep `Brows` visible!
        p.mesh.visible = false;
      } else if (p.mesh.name === 'Brows') {
        p.mesh.visible = useNewHair && !bare;
      } else {
        p.mesh.visible = !bare || !['Crop', 'Chestnut waves', 'Lashes and smile', 'Roots'].includes(p.mesh.name);
      }
      p.pose(pose);
      if (p.mesh.name === 'Chestnut waves' && !useNewHair) {
        const geo = p.mesh.geometry;
        let basePos = hairRests.get(geo);
        if (!basePos) {
          basePos = new Float32Array(geo.attributes.position.array);
          hairRests.set(geo, basePos);
        }
        const pos = geo.attributes.position;
        if (wind > 0) {
          for (let i = 0; i < pos.count; i++) {
            const rx = basePos[i * 3],
              ry = basePos[i * 3 + 1],
              rz = basePos[i * 3 + 2];
            const t = Math.max(0, Math.min(1, -ry / 0.16));
            const flex = t * t;
            const ph = time * 3.1 + rx * 14 + rz * 9;
            pos.setXYZ(
              i,
              rx + flex * wind * (0.036 + 0.02 * Math.sin(ph)),
              ry,
              rz + flex * wind * (-0.015 + 0.011 * Math.cos(ph)),
            );
          }
          pos.needsUpdate = true;
          hairDirty.add(geo);
        } else if (hairDirty.has(geo)) {
          (pos.array as Float32Array).set(basePos);
          pos.needsUpdate = true;
          hairDirty.delete(geo);
        }
      }
    }
    const waist = view.value === 'Waist';
    const a = inspection?.azimuth ?? hairYawOverride ?? [0, 0.69, Math.PI / 2, 0.19, 0][view.selectedIndex];
    const pitch = hairPitchOverride ?? 0;
    const cy = hairCyOverride ?? (inspection?.distance === 0.5 ? 0.047 : waist ? -0.158 : view.selectedIndex === 4 ? 0.009 : -0.014);
    const horiz = Math.cos(pitch) * radius;
    camera.position.set(Math.sin(a) * horiz, cy + Math.sin(pitch) * radius, 0.015 + Math.cos(a) * horiz);
    camera.lookAt(0, cy, 0.015);
    if (activeHairRig && activeHairRig.shadowPass) {
      tmpHeadMeshes.length = 0;
      for (let i = 0; i < current.length; i++) {
        const m = current[i].mesh;
        if (m.name === 'Face' || m.name === 'Neck') tmpHeadMeshes.push(m);
      }
      tmpHairLightDir.copy(light.position).normalize();
      activeHairRig.updateShadow(renderer, scene, camera, tmpHairLightDir, tmpHeadMeshes);
    }
  }
  renderer.updateFrame();
  renderer.info.reset();
  renderer.render(scene, camera);
  const { drawCalls, triangles } = renderer.info.render;
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  document.querySelector('output')!.textContent =
    backend + ' · ' + triangles.toLocaleString() + ' triangles · ' + drawCalls + ' draws';
  return { drawCalls, triangles, backend };
}
function tick(ms: number) {
  if (!playing) return;
  const t = ms / 1000;
  const dt = lastTickMs === null ? 1 / 60 : Math.min(0.05, Math.max(0, (ms - lastTickMs) * 0.001));
  lastTickMs = ms;
  const mKey = `${outfitPicker.value}:${motion.value}`;
  if (motionStartMs === null || lastMotionKey !== mKey) {
    motionStartMs = ms;
    lastMotionKey = mKey;
  }
  const cycle = MOTION_CYCLES[motion.value];
  const mTime = cycle ? ((ms - motionStartMs) / 1000) % cycle : t;
  render(
    {
      turn: Math.sin(t * 1.14) * 0.51,
      look: 0.76 * Math.sin(t * 1.39),
      blink: Math.max(0, 1 - Math.abs((t % 3) - 1.4) * 9),
      smile: smiling ? 1 : 0.5 - 0.5 * Math.cos(t * 1.85),
    },
    mTime,
    lastAngle,
    undefined,
    dt,
  );
  frame = requestAnimationFrame(tick);
}
motion.onchange =
  rig.onchange =
  view.onchange =
  tier.onchange =
  arm.onchange =
  fitting.onchange =
  outfitPicker.onchange =
  windSlider.oninput =
    () => render();
if (hairModeSel) hairModeSel.onchange = () => render();
if (presetSel) presetSel.onchange = () => render();
smileButton.onclick = () => {
  smiling = !smiling;
  smileButton.setAttribute('aria-pressed', String(smiling));
  render();
};
live.onclick = () => {
  playing = !playing;
  live.setAttribute('aria-pressed', String(playing));
  cancelAnimationFrame(frame);
  if (playing) {
    lastTickMs = null;
    motionStartMs = null;
    frame = requestAnimationFrame(tick);
  } else render();
};
render();
Object.assign(window, {
  streetView: (phone: boolean, lod: number, key: string, seconds: number, angle: number, measureAllOrDist: boolean | number = false, aimY?: number) => {
    tier.selectedIndex = Number(phone);
    view.selectedIndex = 5 + lod;
    motion.value = key;
    rig.selectedIndex = 0;
    const dist = typeof measureAllOrDist === 'number' ? measureAllOrDist : undefined;
    const measureAll = measureAllOrDist === true;
    const stats = render({}, seconds, angle, dist !== undefined ? { distance: dist, azimuth: angle, bare: false, aimY } : undefined);
    if (!measureAll || !visible) return stats;
    // Submit the entire figure and prop for the budget check. The renderer
    // also counts the final colour pass, which a sum of mesh indices misses.
    const culled: T.Mesh[] = [];
    visible.group.traverseVisible((part) => {
      if (part instanceof T.Mesh && part.frustumCulled) {
        culled.push(part);
        part.frustumCulled = false;
      }
    });
    try {
      renderer.info.reset();
      renderer.render(scene, camera);
      return { ...stats, fullTriangles: renderer.info.render.triangles };
    } finally {
      for (const part of culled) part.frustumCulled = true;
    }
  },
  halfFigure: (phone: boolean, angle: number) => {
    tier.selectedIndex = Number(phone);
    view.selectedIndex = 5;
    motion.value = 'Rest';
    rig.selectedIndex = 0;
    return render({}, 0, angle, { distance: 1.1, azimuth: angle, bare: false });
  },
  hairline: (phone: boolean, distance: number, azimuth: number, bare: boolean, light = 0) => {
    tier.selectedIndex = Number(phone);
    rig.selectedIndex = light;
    view.selectedIndex = 0;
    return render({}, 0, 0, { distance, azimuth, bare });
  },
  portrait: (phone: boolean, angle: number, pose: Partial<Pose>, light = 0) => {
    rig.selectedIndex = light;
    tier.selectedIndex = Number(phone);
    view.selectedIndex = angle;
    return render(pose);
  },
  setOutfit: (o: OutfitPreset) => {
    outfitPicker.value = o;
    return render();
  },
  setWind: (w: number, t = lastTime) => {
    windSlider.value = String(Math.round(w * 100));
    return render({}, t);
  },
  measureCloth: () => visible?.measureCloth?.() ?? null,
  bobAngle: (yaw: number, pitch: number, dist: number, cy: number) => {
    hairYawOverride = yaw;
    hairPitchOverride = pitch;
    hairDistOverride = dist;
    hairCyOverride = cy;
    return render();
  },
  hairState: () => activeHairRig ? {
    ...activeHairRig.counts,
    strands: activeHairRig.mesh.strandCount,
    flyaways: activeHairRig.mesh.flyawayCount,
    tris: activeHairRig.mesh.triangleCount,
    texBytes: activeHairRig.mesh.textureBytes,
    geoBytes: activeHairRig.mesh.geometryBytes,
    sleeping: activeHairRig.sim.sleeping,
    substeps: activeHairRig.sim.substepsLastCall,
    stretch: activeHairRig.sim.maxSegmentStretch(),
  } : null,
  hairStep: (_dt: number, yaw: number, windX: number, windZ: number, timeSec: number) => {
    hairWindVec[0] = windX; hairWindVec[2] = windZ;
    return render({ turn: yaw }, timeSec);
  },
  hairBench: async (frames = 24, windX = 0, shadow = true) => {
    hairWindVec[0] = windX;
    const dev = (renderer.backend as { device?: { queue?: { onSubmittedWorkDone?: () => Promise<void> } } }).device;
    const syncGpu = async () => { if (dev?.queue?.onSubmittedWorkDone) await dev.queue.onSubmittedWorkDone(); };
    const headMeshes = current.filter((p) => p.mesh.name === 'Face' || p.mesh.name === 'Neck').map((p) => p.mesh);
    // Warmup shaders + pipelines cleanly.
    for (let i = 0; i < 4; i++) {
      if (shadow && activeHairRig?.shadowPass) {
        activeHairRig.updateShadow(renderer, scene, camera, light.position.clone().normalize(), headMeshes);
      }
      renderer.render(scene, camera);
    }
    await syncGpu();
    // Batch GPU submissions across `frames` frames per single fence to eliminate Chromium IPC latency!
    if (activeHairRig) activeHairRig.group.visible = false;
    const b0 = performance.now();
    for (let i = 0; i < frames; i++) renderer.render(scene, camera);
    await syncGpu();
    const bMed = (performance.now() - b0) / frames;

    if (activeHairRig) activeHairRig.group.visible = true;
    const cpuTimes: number[] = [];
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      activeHairRig?.step(1 / 60, hairHeadTurn, hairWindVec, 0, i / 60);
      cpuTimes.push(performance.now() - t0);
    }
    const g0 = performance.now();
    for (let i = 0; i < frames; i++) {
      if (shadow && activeHairRig?.shadowPass) {
        activeHairRig.updateShadow(renderer, scene, camera, light.position.clone().normalize(), headMeshes);
      }
      renderer.render(scene, camera);
    }
    await syncGpu();
    const gMed = (performance.now() - g0) / frames;

    cpuTimes.sort((a, b) => a - b);
    return {
      cpuMedMs: +cpuTimes[cpuTimes.length >> 1].toFixed(3),
      baseGpuMedMs: +bMed.toFixed(3),
      totalGpuMedMs: +gMed.toFixed(3),
      hairGpuMs: +(gMed - bMed).toFixed(3),
      sleeping: activeHairRig?.sim.sleeping ?? false,
      tris: activeHairRig?.mesh.triangleCount ?? 0,
      strands: activeHairRig?.mesh.strandCount ?? 0,
      texBytes: activeHairRig?.mesh.textureBytes ?? 0,
      geoBytes: activeHairRig?.mesh.geometryBytes ?? 0,
    };
  },
});
