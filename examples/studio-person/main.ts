import * as T from 'three/webgpu';
import { face, complexion, eyes, smile } from './head';
import { hair } from './hair';
import { dress } from './body';
import type { Pose } from './mesh';
import image from './study.png?url';

const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({
  canvas,
  antialias: true,
  forceWebGL: new URLSearchParams(location.search).has('webgl'),
});
await renderer.init();
renderer.setSize(720, 720, false);
const scene = new T.Scene();
scene.background = new T.Color(0xf2eae0);
const camera = new T.PerspectiveCamera(24, 1, 0.04, 9);
camera.filmGauge = 24;
camera.setFocalLength(85);
const light = new T.DirectionalLight(0xfff6ef, 1.75);
light.position.set(-1, 1.4, 2.8);
scene.add(light, new T.HemisphereLight(0xfff9f7, 0xffe5d4, 1.95));
const atlas = await new T.TextureLoader().loadAsync(image);
atlas.colorSpace = T.SRGBColorSpace;
atlas.anisotropy = 4;
const tier = document.querySelector<HTMLSelectElement>('#tier')!;
const view = document.querySelector<HTMLSelectElement>('#view')!;
const smileButton = document.querySelector<HTMLButtonElement>('#smile')!;
const live = document.querySelector<HTMLButtonElement>('#live')!;
function create(phone: boolean) {
  const ocular = eyes(phone);
  const skin = face(phone);
  return [
    skin.build(complexion(atlas), 'Face'),
    ocular.eyes,
    smile(ocular.lashes, phone),
    ...dress(atlas, phone),
    hair(phone),
  ];
}
const builds = new Map<boolean, ReturnType<typeof create>>();
let current: ReturnType<typeof create> = [];
let frame = 0;
let smiling = false,
  playing = false;
function render(extra: Partial<Pose> = {}) {
  const phone = tier.value === 'Phone';
  if (!builds.has(phone)) builds.set(phone, create(phone));
  const pieces = builds.get(phone)!;
  if (pieces !== current) {
    for (const p of current) p.mesh.removeFromParent();
    current = pieces;
    for (const p of current) scene.add(p.mesh);
  }
  const pose = { turn: 0, blink: 0, look: 0, smile: Number(smiling), ...extra };
  for (const p of current) p.pose(pose);
  const waist = view.value === 'Waist';
  const a = [0, 0.69, Math.PI / 2, 0.19][view.selectedIndex];
  const radius = waist ? 2.38 : 1.3;
  const cy = waist ? -0.158 : -0.014;
  camera.position.set(Math.sin(a) * radius, cy, 0.015 + Math.cos(a) * radius);
  camera.lookAt(0, cy, 0.015);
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
  render({
    turn: Math.sin(t * 1.14) * 0.51,
    look: 0.76 * Math.sin(t * 1.39),
    blink: Math.max(0, 1 - Math.abs((t % 3) - 1.4) * 9),
    smile: smiling ? 1 : 0.5 - 0.5 * Math.cos(t * 1.85),
  });
  frame = requestAnimationFrame(tick);
}
view.onchange = tier.onchange = () => render();
smileButton.onclick = () => {
  smiling = !smiling;
  smileButton.setAttribute('aria-pressed', String(smiling));
  render();
};
live.onclick = () => {
  playing = !playing;
  live.setAttribute('aria-pressed', String(playing));
  cancelAnimationFrame(frame);
  if (playing) frame = requestAnimationFrame(tick);
  else render();
};
render();
Object.assign(window, {
  portrait: (phone: boolean, angle: number, pose: Partial<Pose>) => {
    tier.selectedIndex = Number(phone);
    view.selectedIndex = angle;
    return render(pose);
  },
});
