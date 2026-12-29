import { diner, windows } from './diner';
import { makeStudioEnvironment } from '../night-drive/vehicles/headstart/envAndTex';
import * as T from 'three/webgpu';
import { dog } from './dog';
import { currentSedan, sedan } from './sedan';
import type { Model, Detail } from './forms';
const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({
  canvas,
  antialias: true,
  forceWebGL: new URLSearchParams(location.search).has('webgl'),
});
await renderer.init();
renderer.setSize(960, 540, false);
const scene = new T.Scene();
scene.environment = makeStudioEnvironment(renderer);
const sky = new T.HemisphereLight(),
  key = new T.DirectionalLight(),
  rim = new T.DirectionalLight(0xfbe8cb, 1);
scene.add(sky, key, rim);
rim.position.set(-3, 5, -4);
const camera = new T.OrthographicCamera(-2.76, 2.76, 1.5525, -1.5525, 0.1, 200);
const pick = (id: string) => document.querySelector<HTMLSelectElement>('#' + id)!;
const subject = pick('subject'),
  version = pick('version'),
  tier = pick('quality'),
  lighting = pick('lighting');
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
const open = button('open'),
  play = button('play');
const lights = [
  [0xe4e3e4, 0xfffafa, 1.9, 3, 5, 3, 0xf9ffff, 0xc8bfae, 2.1],
  [0xd2deee, 0xffe1ad, 3.12, -4, 3, 2, 0xe2f3ff, 0xe2d4bf, 1.6],
  [0x172335, 0xffbc75, 4.8, 0, 5, 0.8, 0x9eb4f6, 0x8492a3, 0.8],
  [0x555879, 0xf8a492, 1.42, -1, 0.4, -4, 0xa6c2ff, 0x918194, 1.33],
];
let current: Model, prior: Model | undefined;
let angle = 0.82,
  tilt = 0.14,
  opened = false,
  playing = false,
  t = 0;
function load() {
  for (const item of [current, prior]) {
    if (!item) continue;
    scene.remove(item.root);
    item.dispose?.();
    const mats = new Set<T.Material>();
    item.root.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat()) mats.add(m);
        o.dispatchEvent({ type: 'dispose' } as never);
      }
    });
    for (const m of mats) m.dispose();
  }
  const detail = tier.value as Detail;
  const create = (old: boolean) =>
    subject.selectedIndex >= 2
      ? diner(detail, old, subject.selectedIndex - 3)
      : subject.selectedIndex === 1
        ? dog(detail, old, camera, renderer)
        : (old ? currentSedan : sedan)(detail);
  current = create(version.selectedIndex === 1);
  prior = version.selectedIndex === 2 ? create(true) : undefined;
  if (prior) scene.add(prior.root);
  t = 0;
  scene.add(current.root);
  opened = false;
  open.hidden = subject.selectedIndex !== 0 || version.selectedIndex === 1;
}
function render() {
  const [bg, k, intensity, x, y, z, h, g, ambient] = lights[lighting.selectedIndex];
  scene.environmentIntensity = [0.88, 0.52, 0.15, 0.33][lighting.selectedIndex];
  scene.background = new T.Color(bg);
  key.color.setHex(k);
  key.intensity = intensity;
  key.position.set(x, y, z);
  sky.color.setHex(h);
  sky.groundColor.setHex(g);
  sky.intensity = ambient;
  rim.intensity = lighting.selectedIndex >= 2 ? 0.22 : 1;
  const [target, zoom] = [[0.78, 1], [0.46, 3], ...windows][subject.selectedIndex];
  camera.zoom = prior ? zoom * 0.495 : zoom;
  camera.updateProjectionMatrix();
  camera.position.set(10 * Math.sin(angle), target + 10 * tilt, 10 * Math.cos(angle));
  camera.lookAt(0, target, 0);
  camera.updateMatrixWorld();
  if (prior) {
    const axis = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    current.root.position.copy(axis).multiplyScalar(2.76 / zoom);
    prior.root.position.copy(current.root.position).negate();
    prior.update(t, false);
  }
  current.update(t, opened);
  open.setAttribute('aria-pressed', String(opened));
  play.setAttribute('aria-pressed', String(playing));
  renderer.info.reset();
  renderer.render(scene, camera);
  const { triangles, drawCalls } = renderer.info.render;
  const gpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  document.querySelector('output')!.textContent =
    (gpu ? 'WebGPU' : 'WebGL 2') + ' · ' + triangles.toLocaleString() + ' triangles · ' + drawCalls + ' draws';
  return { gpu, triangles, drawCalls };
}
function frame() {
  if (!playing) return;
  t = performance.now() * 0.001;
  render();
  requestAnimationFrame(frame);
}
subject.onchange =
  version.onchange =
  tier.onchange =
    () => {
      load();
      render();
    };
lighting.onchange = () => render();
for (const [id, a] of Object.entries({ front: 0, side: Math.PI / 2, three: 0.82, back: Math.PI }))
  button(id).onclick = () => {
    angle = a;
    tilt = id === 'three' ? 0.14 : 0;
    render();
  };
open.onclick = () => {
  opened = !opened;
  render();
};
play.onclick = () => {
  playing = !playing;
  if (playing) frame();
  else render();
};
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    angle -= e.movementX * 0.008;
    tilt = T.MathUtils.clamp(tilt + e.movementY * 0.004, -0.3, 1.5);
    render();
  }
};
load();
render();
Object.assign(window, {
  study: (
    index: number,
    old: number,
    quality: number,
    light: number,
    a: number,
    elevation: number,
    seconds: number,
    doors: boolean,
  ) => {
    if (index !== subject.selectedIndex || old !== version.selectedIndex || quality !== tier.selectedIndex) {
      subject.selectedIndex = index;
      version.selectedIndex = old;
      tier.selectedIndex = quality;
      load();
    }
    lighting.selectedIndex = light;
    angle = a;
    tilt = elevation;
    t = seconds;
    opened = doors;
    return render();
  },
});
