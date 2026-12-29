import * as T from 'three/webgpu';
import { rollCall } from './rollCall';
import { whispers } from './whisper';
import { perfectScore } from './score';
const canvas = document.querySelector('canvas')!,
  output = document.querySelector('output')!;
const params = new URLSearchParams(location.search);
const renderer = new T.WebGPURenderer({ canvas, forceWebGL: params.has('webgl'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
await renderer.init();
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
const camera = new T.OrthographicCamera(-3, 3, 2, -2, 0.1, 30);
const scene = new T.Scene();
const key = new T.DirectionalLight(0xffe5bd, 2.18),
  edge = new T.DirectionalLight(0xffb64d, 2.3);
key.position.set(4, 6, 4);
edge.position.set(-3, 2, -4);
scene.add(new T.HemisphereLight(0xfff6eb, 0xffbfab, 1.65), key, edge);
const flock = whispers(),
  book = rollCall(),
  stamp = perfectScore();
const trio = { whisper: flock.mesh, book, stamp };
const gallery = new T.Group();
gallery.add(...Object.values(trio));
scene.add(gallery);
let selected = 'all',
  yaw = 0,
  above = true,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let seconds = 0,
  frame = 0,
  last = 0;
function render() {
  flock.setTime(seconds);
  gallery.rotation.y = yaw;
  renderer.info.reset();
  renderer.render(scene, camera);
}
function step(now: number) {
  if (last) seconds += Math.min(0.08, (now - last) / 1000);
  last = now;
  render();
  frame = requestAnimationFrame(step);
}
function update() {
  const all = selected === 'all',
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  if (
    canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
    canvas.height !== Math.floor(h * renderer.getPixelRatio())
  )
    renderer.setSize(w, h, false);
  for (const [name, mesh] of Object.entries(trio)) mesh.visible = all || selected === name;
  stamp.position.set(all ? 1.83 : 0, -0.72, 0);
  stamp.rotation.set(above ? 0 : -0.35, -0.32, 0);
  book.position.set(all ? 0.12 : 0.34, -1.05, 0);
  book.rotation.y = -0.24;
  const matrix = new T.Matrix4();
  flock.mesh.count = all ? 10 : 1;
  flock.mesh.position.x = all ? -2.02 : 0;
  for (let i = 0; i < flock.mesh.count; i++) {
    const a = i * 2.4,
      row = i < 3 ? 1 : i < 7 ? 0 : -1,
      col = i < 3 ? i - 1 : i < 7 ? i - 4.5 : i - 8;
    matrix.makeRotationY(Math.sin(a) * 0.65).scale(new T.Vector3().setScalar(all ? 0.42 : 1.86));
    if (all)
      matrix.setPosition(col * 0.48, 0.07 + row * 0.47 + 0.067 * Math.sin(a), -0.26 * row + 0.04 * Math.cos(a));
    else matrix.setPosition(0, 0, 0);
    flock.mesh.setMatrixAt(i, matrix);
  }
  flock.mesh.instanceMatrix.needsUpdate = true;
  flock.mesh.computeBoundingSphere();
  const top = w < 600 ? 75 : 18,
    bottom = document.querySelector('footer')!.getBoundingClientRect().top;
  const size = Math.max(((all ? 6.45 : 2.86) * h) / w, (2.63 * h) / Math.max(100, bottom - top));
  const up = (size * (top + bottom)) / (2 * h);
  Object.assign(camera, { left: (-size * w) / (2 * h), right: (size * w) / (2 * h), top: up, bottom: up - size });
  camera.position.set(0, above ? 5.75 : 0, 7.5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  for (const b of document.querySelectorAll('button')) {
    if (b.id === 'pause') b.textContent = playing ? 'Pause' : 'Play';
    else if (b.id !== 'turn') b.setAttribute('aria-pressed', String(b.id === 'above' ? above : b.id === selected));
  }
  cancelAnimationFrame(frame);
  last = 0;
  render();
  if (playing && flock.mesh.visible) frame = requestAnimationFrame(step);
  const { triangles, drawCalls } = renderer.info.render;
  output.value = backend + '  ·  ' + drawCalls + ' draws\n' + triangles.toLocaleString('en-US') + ' triangles';
}
for (const b of document.querySelectorAll('button'))
  b.onclick = () => {
    if (b.id === 'turn') yaw += Math.PI / 4;
    else if (b.id === 'above') above = !above;
    else if (b.id === 'pause') playing = !playing;
    else {
      selected = b.id;
      yaw = 0;
    }
    update();
  };
let x = 0;
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  x = e.clientX;
};
canvas.onpointermove = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    yaw += (e.clientX - x) * 0.01;
    x = e.clientX;
    render();
  }
};
new ResizeObserver(update).observe(canvas);
update();
if (params.has('inspect')) {
  Object.assign(window, {
    school: (t: number) => {
      playing = false;
      seconds = t;
      update();
      const { triangles, drawCalls } = renderer.info.render;
      return { triangles, drawCalls, backend };
    },
  });
}
