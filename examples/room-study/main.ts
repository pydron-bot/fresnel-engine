import { interior } from './interior';
import * as T from 'three/webgpu';
import {
  approach,
  floorPlan,
  walkable,
  type Interior,
  type Rectangle,
  type Item,
} from '../../src/experimental/buildings/rooms';

const one = <T extends HTMLElement = HTMLButtonElement>(selector: string) => document.querySelector<T>(selector)!;
const stage = one('main'),
  plan = one<HTMLCanvasElement>('#plan'),
  pad = one('#pad'),
  status = one('#status');
const params = new URLSearchParams(location.search);
let kind: Interior = params.has('motel') ? 'motel' : 'diner';
let seed = Number(params.get('seed') ?? 17) >>> 0;
let p = floorPlan(kind, seed),
  walking = false;
const colors: Record<Item['kind'], string> = {
  counter: '#c86d45',
  booth: '#378f84',
  stool: '#e29757',
  bed: '#449f99',
  television: '#214a50',
  night_table: '#c78247',
  bath: '#9bc9c8',
  toilet: '#bddbce',
  sink: '#68b2b8',
  stove: '#526664',
};

function drawPlan() {
  const w = stage.clientWidth,
    h = stage.clientHeight,
    ratio = Math.min(devicePixelRatio, 2);
  if (!w || !h) return;
  plan.width = w * ratio;
  plan.height = h * ratio;
  const c = plan.getContext('2d')!;
  const rotate = w < h && kind === 'diner';
  const width = rotate ? h : w,
    height = rotate ? w : h;
  const scale = Math.min((width - 36) / p.width, (height - 58) / p.depth);
  c.scale(ratio, ratio);
  c.translate(w / 2, h / 2);
  if (rotate) c.rotate(Math.PI / 2);
  c.translate((-p.width * scale) / 2, (p.depth * scale) / 2 - 6);
  function rect(a: Rectangle, color: string) {
    c.fillStyle = color;
    c.fillRect((a.x - a.w / 2) * scale, (-a.z - a.d / 2) * scale, a.w * scale, a.d * scale);
  }
  function text(s: string, x: number, z: number, size: number, color: string, angle = 0) {
    c.save();
    c.translate(x * scale, -z * scale);
    c.rotate(angle);
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '600 ' + size + 'px system-ui';
    c.fillText(s, 0, 0);
    c.restore();
  }
  for (const room of p.rooms)
    rect(room.bounds, room.name.startsWith('Restroom') || room.name === 'Bathroom' ? '#dce8e2' : '#ebe1ce');
  c.fillStyle = '#293c3721';
  for (let x = 0; x < p.width; x++) for (let z = 0; z < p.depth; z++) c.fillRect(x * scale, -z * scale, 1.7, 1.7);
  for (const a of p.items) {
    rect(approach(a), '#2d7a6621');
    c.shadowColor = '#33352743';
    c.shadowOffsetY = 3;
    c.shadowBlur = 4;
    rect(a, colors[a.kind]);
    c.shadowColor = 'transparent';
    const name = a.kind === 'television' ? 'TV' : a.kind.replace('_', ' ');
    const side = a.d > a.w;
    const length = Math.max(a.d, a.w) * scale;
    if (length > name.length * 5 + 6)
      text(
        name,
        a.x,
        a.z,
        Math.min(13, (length / name.length) * 1.38),
        ['bath', 'toilet', 'sink'].includes(a.kind) ? '#143d3a' : '#fff',
        side ? -Math.PI / 2 : 0,
      );
  }
  for (const a of p.walls) rect(a, '#233d3a');
  for (const a of p.windows) rect({ ...a, w: a.width, d: 0.078 }, '#72d9ed');
  for (const a of p.doors) {
    const x = (a.x - a.width / 2) * scale,
      z = -a.z * scale;
    c.strokeStyle = '#486e63';
    c.beginPath();
    c.moveTo(x, z);
    c.lineTo(x, z - a.width * scale);
    c.stroke();
    c.setLineDash([3, 3]);
    c.beginPath();
    c.arc(x, z, a.width * scale, -Math.PI / 2, 0);
    c.stroke();
    c.setLineDash([]);
  }
  for (const a of p.rooms) {
    const cw = Math.min(16, Math.max(9, scale * 0.22));
    text(
      a.name,
      a.x,
      a.z,
      cw,
      '#1d3736',
      kind === 'motel' && a.name === 'Bedroom' ? -Math.PI / 2 : rotate ? -Math.PI / 2 : 0,
    );
  }
  text('↑   ENTRY', p.entry.x, -18 / scale, 12, '#9f4627');
}
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(72, 1, 0.025, 120);
const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: params.has('webgl') });
scene.background = new T.Color(0xc6e4ed);
// A small strip of soft window reflections keeps chrome legible on both backends.
const sky = document.createElement('canvas');
sky.width = 256;
sky.height = 128;
const env = sky.getContext('2d')!;
env.fillStyle = '#544236';
env.fillRect(0, 0, 256, 128);
env.fillStyle = '#cab8a2';
env.fillRect(0, 0, 256, 48);
env.fillStyle = '#f8f9eb';
for (let i = 0; i < 7; i++) env.fillRect(i * 17, 38, 14, 30);
env.fillRect(158, 22, 80, 11);
const windows = new T.CanvasTexture(sky);
windows.colorSpace = T.SRGBColorSpace;
windows.mapping = T.EquirectangularReflectionMapping;
scene.environment = windows;
scene.environmentIntensity = 0.46;
scene.add(new T.HemisphereLight(0xfff9ef, 0xdbc5ad, 1.85));
const light = new T.DirectionalLight(0xffedd6, 1.45);
light.position.set(-5, 7, 4);
scene.add(light);
const boxes = new T.Group(),
  cube = new T.BoxGeometry();
scene.add(boxes);
// Shade the bottoms of the shared blocks to make their contact with the floor readable.
const shades = new Float32Array(cube.attributes.position.count * 3);
for (let i = 0; i < shades.length / 3; i++)
  shades.fill(cube.attributes.position.getY(i) < 0 ? 0.58 : 1, i * 3, i * 3 + 3);
cube.setAttribute('color', new T.BufferAttribute(shades, 3));
const floor = document.createElement('canvas');
const map = new T.CanvasTexture(floor);
map.colorSpace = T.SRGBColorSpace;
const surface = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map }));
surface.rotation.x = -Math.PI / 2;
scene.add(surface);
function floorShadows() {
  // A GPU texture cannot change size in place when switching buildings.
  map.dispose();
  const scale = 48;
  floor.width = Math.ceil(scale * p.width);
  floor.height = Math.ceil(scale * p.depth);
  const c = floor.getContext('2d')!;
  const fill = (r: Rectangle, colour: string) => {
    c.fillStyle = colour;
    c.fillRect((r.x - r.w / 2) * scale, (p.depth - r.z - r.d / 2) * scale, r.w * scale, r.d * scale);
  };
  for (const a of p.rooms)
    fill(a.bounds, a.name.startsWith('Restroom') || a.name === 'Bathroom' ? '#b7c9c3' : '#d4bd99');
  if (p.kind === 'diner') {
    for (let x = 0; x < floor.width; x += 24)
      for (let y = 0; y < floor.height; y += 24) {
        c.fillStyle = (x + y) % 48 ? '#e3d4b5' : '#92ada4';
        c.fillRect(x, y, 23.5, 23.5);
      }
    const shine = c.createLinearGradient(0, floor.height, 0, floor.height - 160);
    shine.addColorStop(0, '#fff5c6b0');
    shine.addColorStop(1, '#fff1c000');
    c.fillStyle = shine;
    for (const a of p.windows.filter((a) => a.z === 0))
      c.fillRect((a.x - a.width * 0.5) * scale, floor.height - 160, a.width * scale, 160);
  }
  c.fillStyle = p.kind === 'diner' ? 'transparent' : '#765d4024';
  for (let i = 0; i < floor.width; i += 32) c.fillRect(i, 0, 1, floor.height);
  for (let i = 0; i < floor.height; i += 32) c.fillRect(0, i, floor.width, 1);
  c.shadowColor = '#21160788';
  c.shadowBlur = 13;
  for (const a of p.walls) fill(a, '#543e3270');
  for (const a of p.items) {
    if (a.kind === 'stool') {
      c.fillStyle = '#1d151177';
      c.beginPath();
      c.ellipse(a.x * scale, (p.depth - a.z) * scale, 13, 12, 0, 0, Math.PI * 2);
      c.fill();
    } else fill(a, '#35231589');
  }
  surface.scale.set(p.width, p.depth, 1);
  surface.position.set(p.width / 2, 0, -p.depth / 2);
  map.needsUpdate = true;
}
const paints = new Map<string, T.MeshStandardMaterial>();
function box(r: Rectangle, base: number, h: number, color: string) {
  if (!paints.has(color)) paints.set(color, new T.MeshStandardMaterial({ color, vertexColors: true }));
  const mesh = new T.Mesh(cube, paints.get(color));
  mesh.position.set(r.x, base + h / 2, -r.z);
  mesh.scale.set(r.w, h, r.d);
  boxes.add(mesh);
}
let contents: ReturnType<typeof interior> | undefined;
function build() {
  contents?.dispose();
  contents = interior(p, matchMedia('(pointer: coarse)').matches || stage.clientWidth < 600);
  scene.add(contents.group);
  boxes.traverse((o) => {
    if (o instanceof T.Mesh) o.dispatchEvent({ type: 'dispose' } as never);
  });
  boxes.clear();
  floorShadows();
  box({ x: p.width / 2, z: p.depth / 2, w: 95, d: p.depth + 64 }, -0.36, 0.12, '#839684');
  for (const r of p.rooms) {
    box(r.bounds, p.height, 0.1, '#f6ecda');
  }
  for (const r of p.walls) {
    const cuts = p.windows.filter((a) => a.z === r.z && Math.abs(a.x - r.x) < r.w / 2).sort((a, b) => a.x - b.x);
    let start = r.x - r.w / 2;
    const wall = (end: number) => {
      const wall = { ...r, x: (start + end) / 2, w: end - start };
      box(wall, 0, p.height, '#f8ecd4');
      box({ ...wall, w: wall.w + 0.012, d: r.d + 0.012 }, 0, 0.12, '#344d48');
    };
    for (const a of cuts) {
      wall(a.x - a.width / 2);
      const span = { ...r, x: a.x, w: a.width };
      box(span, 0, 0.92, '#f8ecd4');
      box(span, 2.23, p.height - 2.23, '#f8ecd4');
      box({ ...span, d: 0.2 }, 0.9, 0.04, '#366760');
      box({ ...span, w: 0.05 }, 0.92, 1.31, '#366760');
      start = a.x + a.width / 2;
    }
    wall(r.x + r.w / 2);
  }
  for (const a of p.doors) {
    box({ ...a, w: a.width, d: 0.12 }, 2.18, p.height - 2.18, '#f8ecd4');
    box({ ...a, w: a.width + 0.14, d: 0.18 }, 2.15, 0.08, '#315954');
    for (const sign of [-1, 1])
      box({ ...a, x: a.x + sign * (a.width / 2 + 0.035), w: 0.07, d: 0.16 }, 0, 2.18, '#315954');
  }
}
let x = 0,
  z = 0,
  yaw = 0,
  pitch = 0,
  dirty = true;
const held = new Set<string>();
function reset() {
  x = p.entry.x;
  z = p.entry.z;
  yaw = kind === 'diner' ? 0 : p.entry.x > p.width / 2 ? 0.17 : -0.17;
  pitch = -0.16;
  dirty = true;
}
function size() {
  if (!walking) {
    drawPlan();
    return;
  }
  const w = stage.clientWidth,
    h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  dirty = true;
}
function show() {
  held.clear();
  const canvas = renderer.domElement;
  canvas.hidden = !walking;
  plan.hidden = walking;
  pad.hidden = status.hidden = !walking;
  one('#walk').textContent = walking ? 'Floor plan' : 'Walk in';
  one('#next').textContent = 'Seed ' + seed + ' ↻';
  for (const k of ['diner', 'motel']) one('#' + k).setAttribute('aria-pressed', String(kind === k));
  one('strong').textContent = kind === 'diner' ? 'Diner' : 'Motel room';
  one('#info').textContent = walking
    ? 'Drag to look · W A S D to walk'
    : p.width.toFixed(2) + ' × ' + p.depth + ' m · Shaded space stays clear';
  size();
}
function change(next: Interior, n: number) {
  kind = next;
  seed = n;
  p = floorPlan(kind, n);
  reset();
  if (walking) build();
  show();
}
function step(dt: number) {
  if (!walking) return;
  const n = (k: string) => Number(held.has(k));
  const turn = n('a') - n('d');
  yaw += turn * dt * 1.8;
  const distance = (n('w') - n('s')) * dt * 2.4;
  const nx = x - Math.sin(yaw) * distance,
    nz = z + Math.cos(yaw) * distance;
  if (walkable(p, nx, z)) x = nx;
  if (walkable(p, x, nz)) z = nz;
  if (!dirty && !distance && !turn) return;
  dirty = false;
  camera.position.set(x, 1.58, -z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  const room = p.rooms.find(({ bounds: b }) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
  status.textContent = room?.name ?? 'Entrance';
  status.dataset.depth = z.toFixed(2);
  renderer.render(scene, camera);
}
async function init() {
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  const canvas = renderer.domElement;
  stage.prepend(canvas);
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    const a = yaw,
      b = pitch;
    canvas.onpointermove = (m) => {
      if (m.pointerId !== e.pointerId) return;
      yaw = a - (m.clientX - e.clientX) * 0.005;
      pitch = T.MathUtils.clamp(b - (m.clientY - e.clientY) * 0.005, -1.2, 1.2);
      dirty = true;
    };
    canvas.onlostpointercapture = () => (canvas.onpointermove = null);
  };
  for (const b of pad.querySelectorAll('button')) {
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      held.add(b.value);
    };
    b.onlostpointercapture = () => held.delete(b.value);
  }
  window.onkeydown = (e) => held.add(e.key.toLowerCase());
  window.onkeyup = (e) => held.delete(e.key.toLowerCase());
  window.onblur = () => held.clear();
  // A pan may suppress the next synthesized click on a touch browser.
  // Handle a single stationary finger directly, leaving mouse and keyboard clicks native.
  for (const button of document.querySelectorAll<HTMLButtonElement>('header button')) {
    let tap: Touch | undefined;
    button.addEventListener(
      'touchstart',
      (e) => {
        tap = e.touches.length === 1 ? e.touches[0] : undefined;
      },
      { passive: true },
    );
    button.addEventListener(
      'touchend',
      (e) => {
        const end = e.changedTouches[0];
        if (tap && end.identifier === tap.identifier && e.cancelable) {
          e.preventDefault();
          if (Math.hypot(end.clientX - tap.clientX, end.clientY - tap.clientY) < 12) button.click();
        }
        tap = undefined;
      },
      { passive: false },
    );
  }
  one('#next').onclick = () => change(kind, (seed + 1) >>> 0);
  for (const k of ['diner', 'motel'] as const) one('#' + k).onclick = () => change(k, seed);
  one('#walk').onclick = () => {
    walking = !walking;
    if (walking) {
      reset();
      build();
    } else {
      contents?.dispose();
      contents = undefined;
    }
    show();
  };
  new ResizeObserver(size).observe(stage);
  change(kind, seed);
  let last = performance.now();
  function loop(now: number) {
    step(Math.min((now - last) / 1000, 0.05));
    last = now;
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
drawPlan();
init().catch((e) => {
  status.hidden = false;
  status.textContent = String(e);
});
