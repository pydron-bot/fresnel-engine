// A fixed camera, the Studio coat path and two subjects with different curvatures.
import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyCoats } from '../tools/editor/coats.ts';

const canvas = document.querySelector('canvas');
const renderer = new T.WebGPURenderer({ canvas, antialias: true, forceWebGL: location.search.includes('gl') });
await renderer.init();
renderer.setSize(660, 540);
const camera = new T.PerspectiveCamera(28, 660 / 540, 0.05, 30);
camera.position.set(0, 1.7, 4.8);
camera.lookAt(0, 1.01, 0);
const scene = new T.Scene();
const sun = new T.DirectionalLight(0xfff2d8);
sun.position.set(4, 8, 3);
const fill = new T.HemisphereLight(0xecf6ff, 0x90898d);
scene.add(sun, fill);
const ground = new T.Mesh(new T.PlaneGeometry(35, 35), new T.MeshStandardMaterial({ color: 0x344056 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const figure = new T.Group(), crate = new T.Group();
figure.position.x = -0.68;
figure.rotation.y = 0.36;
crate.position.x = 0.62;
crate.rotation.y = -0.48;
scene.add(figure, crate);
// Keep a ground reference under both subjects under either lighting setup.
const shade = document.createElement('canvas');
shade.width = shade.height = 128;
const ctx = shade.getContext('2d');
const contact = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
contact.addColorStop(0, '#000d');
contact.addColorStop(1, '#0000');
ctx.fillStyle = contact;
ctx.fillRect(0, 0, 128, 128);
const shadow = new T.MeshBasicMaterial({ transparent: true, map: new T.CanvasTexture(shade), depthWrite: false });
for (const [x, z, span] of [[-0.87, 0.12, 0.72], [-0.48, -0.03, 0.72], [0.62, 0, 1.84]]) {
  const plane = new T.Mesh(new T.PlaneGeometry(span, span), shadow);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, 0.002, z);
  scene.add(plane);
}
const base = new T.MeshStandardNodeMaterial();
function piece(group, geo, x, y, z, lean = 0) {
  const mesh = new T.Mesh(geo, base);
  mesh.position.set(x, y, z);
  mesh.rotation.z = lean;
  group.add(mesh);
}
const box = (w, h, d, r = 0.025) => new RoundedBoxGeometry(w, h, d, 4, r);
const limb = (r, len) => new T.CapsuleGeometry(r, len, 10, 24);
piece(figure, box(0.52, 0.54, 0.32, 0.13), 0, 1.23, 0);
piece(figure, box(0.42, 0.3, 0.32, 0.1), 0, 0.91, 0);
piece(figure, limb(0.12, 0.1), 0, 1.52, 0);
piece(figure, box(0.42, 0.41, 0.44, 0.17), 0, 1.75, 0);
piece(figure, box(0.37, 0.14, 0.15, 0.065), 0, 1.76, 0.165);
for (const sign of [-1, 1]) {
  piece(figure, limb(0.093, 0.21), sign * 0.32, 1.28, 0, sign * 0.23);
  piece(figure, limb(0.076, 0.22), sign * 0.37, 0.96, 0.03);
  piece(figure, limb(0.074, 0.055), sign * 0.37, 0.72, 0.05);
  piece(figure, limb(0.11, 0.22), sign * 0.145, 0.67, 0, sign * 0.13);
  piece(figure, limb(0.092, 0.27), sign * 0.19, 0.31, 0, sign * 0.09);
  piece(figure, box(0.21, 0.17, 0.35, 0.052), sign * 0.2, 0.085, 0.055);
  for (const y of [0.074, 0.92]) piece(crate, box(0.14, 0.14, 1), sign * 0.44, y, 0);
  piece(crate, box(0.115, 0.98, 1.03), sign * 0.34, 0.5, 0);
}
for (let i = 0; i < 5; i++) piece(crate, box(1.05, 0.18, 0.94), 0, 0.13 + 0.185 * i, 0);
piece(crate, box(0.24, 0.14, 0.042), 0, 0.7, 0.48);

const layers = { dust: 0, wear: 0, wetness: 0, frost: 0 };
let handles;
window.drawRim = async (night, setting) => {
  scene.background = new T.Color(night ? '#121c34' : '#b4d5e7');
  sun.intensity = night ? 0.08 : 2.4;
  fill.intensity = night ? 0.18 : 1.65;
  const rim = setting && { color: '#ffc77e', strength: setting === 1 ? 0.33 : 1.6, exponent: setting === 1 ? 3 : 1.8 };
  if (setting === 2) {
    for (const update of handles) update('', layers, rim);
  } else {
    handles = [figure, crate].map((root, i) => applyCoats(root, [{
      part: '', recipe: 'plastic_matte', layers, finish: { plain: true, color: i ? '#664737' : '#27547a' },
      ...(rim ? { rim } : {}),
    }]));
  }
  renderer.render(scene, camera);
  await new Promise(requestAnimationFrame);
  return renderer.backend.isWebGPUBackend ? 'gpu' : 'gl';
};
