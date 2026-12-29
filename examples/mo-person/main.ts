import * as T from 'three/webgpu';
import { createMoGirl } from './model';

const canvas = document.querySelector('canvas')!;
const output = document.querySelector('output')!;
const params = new URLSearchParams(location.search);
const renderer = new T.WebGPURenderer({ canvas, forceWebGL: params.has('webgl'), antialias: true, alpha: true });
try {
  await renderer.init();
} catch (error) {
  output.value = 'Graphics unavailable';
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
const key = new T.DirectionalLight(0xffedcf, 1.9),
  rim = new T.DirectionalLight(0xffe7ad, 2.3);
key.position.set(-2, 4, 5);
rim.position.set(3, 2, -3);
scene.add(key, rim, new T.HemisphereLight(0xfff5ee, 0xffd6bd, 1.53));
const street = createMoGirl(),
  kitchen = createMoGirl(true);
scene.add(street.group, kitchen.group);
type View = 'game' | 'close' | 'full';
let night = params.has('night'),
  view: View = params.has('game') ? 'game' : 'full',
  angle = -0.34,
  spin = false;
function render() {
  const model = view === 'close' ? kitchen : street;
  model.group.rotation.y = angle;
  renderer.info.reset();
  renderer.render(scene, camera);
}
function update() {
  street.group.visible = view !== 'close';
  kitchen.group.visible = !street.group.visible;
  const stats = (street.group.visible ? street : kitchen).dress(night);
  document.body.classList.toggle('night', night);
  output.value =
    backend +
    '  ·  ' +
    stats.draws +
    (stats.draws === 1 ? ' draw' : ' draws') +
    '\n' +
    stats.triangles.toLocaleString('en-US') +
    ' triangles';
  for (const b of document.querySelectorAll('button')) {
    if (b.id !== 'front')
      b.setAttribute(
        'aria-pressed',
        String(b.id === view || b.id === (night ? 'night' : 'day') || (b.id === 'spin' && spin)),
      );
  }
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  if (
    canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
    canvas.height !== Math.floor(h * renderer.getPixelRatio())
  )
    renderer.setSize(w, h, false);
  const space = document.querySelector('footer')!.getBoundingClientRect().top;
  const top = w < 590 ? 84 : 10;
  const aspect = w / h;
  const span = view === 'close' ? 0.81 : view === 'game' ? 6.05 : 1.78;
  const size = Math.max((span * h) / Math.max(120, space - top), (span * 0.64) / aspect);
  const up = (size * (top + space)) / (2 * h);
  Object.assign(camera, { left: (-size * aspect) / 2, right: (size * aspect) / 2, top: up, bottom: up - size });
  const focus = view === 'close' ? 1.245 : 0.792;
  camera.position.set(0, focus + (view === 'game' ? 5 : 0.16), view === 'game' ? 5 : 4);
  camera.lookAt(0, focus, 0);
  camera.updateProjectionMatrix();
  render();
  // Settle the new camera and skeleton on the next presented frame
  // without running a continuous loop on a stationary phone.
  requestAnimationFrame(render);
}
let last = 0,
  frame = 0;
function turn(t: number) {
  if (!spin) return;
  if (last) angle += Math.min(60, t - last) * 0.00082;
  last = t;
  render();
  frame = requestAnimationFrame(turn);
}
function stop() {
  spin = false;
  last = 0;
  cancelAnimationFrame(frame);
}
for (const b of document.querySelectorAll('button'))
  b.onclick = () => {
    switch (b.id) {
      case 'front':
        stop();
        angle = 0;
        break;
      case 'spin':
        if (spin) stop();
        else {
          spin = true;
          frame = requestAnimationFrame(turn);
        }
        break;
      case 'night':
      case 'day':
        night = b.id === 'night';
        break;
      case 'full':
      case 'game':
      case 'close':
        view = b.id;
        break;
    }
    update();
  };
let x = 0;
canvas.onpointerdown = (e) => {
  stop();
  canvas.setPointerCapture(e.pointerId);
  x = e.clientX;
  update();
};
canvas.onpointermove = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    angle += (e.clientX - x) * 0.012;
    x = e.clientX;
    render();
  }
};
const observer = new ResizeObserver(update);
observer.observe(canvas);
update();
if (params.has('inspect')) {
  // Subtract the renderer's fullscreen output pass, measured without the model.
  renderer.info.reset();
  renderer.render(new T.Scene(), camera);
  const { triangles, drawCalls } = renderer.info.render;
  render();
  Object.assign(window, {
    study: (yaw: number) => {
      stop();
      angle = yaw;
      update();
      return [backend, renderer.info.render.triangles - triangles, renderer.info.render.drawCalls - drawCalls];
    },
  });
}
