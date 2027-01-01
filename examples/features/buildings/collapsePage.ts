import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { collapseFrame, type Member } from '../../../src/experimental/buildings/collapse';
import { fallAt, rubbleFor } from '../../../src/experimental/buildings/rubble';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { apartment } from '../../../src/experimental/buildings/city';
import { garage } from '../../../src/experimental/buildings/garage';
import { kindOf, query, phone, setNav, ui } from './page';
import { splitSpans } from './spans';
import { watchGraphics } from '../graphicsStopped';

const brick = kindOf() === 'brick';
const seed = /^\d+$/.test(query.get('seed') ?? '') ? Math.min(4294967295, Number(query.get('seed'))) : 17;
const building = brick ? apartment({ kind: 'brick', seed }) : garage({ seed }, true);
const r = building.recipe,
  frame = collapseFrame(r),
  fracture = rubbleFor(seed, brick);
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(45, 1, 0.08, 520);
const title = brick ? 'Walk-up' : 'Garage';
ui('place').textContent = title + ' · Collapse';
document.title = title + ' · Collapse';
ui('edit').hidden = true;
ui('day').textContent = 'Exit';
ui('day').onclick = () => {
  query.delete('collapse');
  location.search = query.toString();
};
const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: query.get('backend') === 'webgl' });
await renderer.init();
watchGraphics(renderer);
renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.3 : 1.8));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const canvas = renderer.domElement;
document.body.prepend(canvas);
const orbit = new OrbitControls(camera, canvas);
orbit.maxPolarAngle = 1.545;
orbit.enablePan = false;
orbit.maxDistance = 260;
orbit.minDistance = 3;
const sky = 0xc0dbeb;
scene.background = new T.Color(sky);
scene.fog = new T.Fog(sky, 210, 330);
const sun = new T.DirectionalLight(0xffedd3, 2.35);
sun.position.set(-28, 46, 31);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 36, bottom: -36, near: 0.1, far: 130 });
sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
sun.shadow.normalBias = 0.041;
sun.shadow.bias = -0.00045;
scene.add(sun, new T.HemisphereLight(0xcbe4ff, 0xe4cdb2, 1.55));
const ground = new T.Mesh(new T.PlaneGeometry(600, 600), new T.MeshStandardMaterial({ color: 0x797c7a }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
ground.receiveShadow = true;
scene.add(ground);
const grid = new T.GridHelper(144, 72, 0x848885, 0x8b8f8e);
grid.position.y = -0.014;
scene.add(grid);
const district = await inSteps(districtSteps([{ building, x: 0, z: 0 }]));
district.update(camera, 0);
const spans = splitSpans(district.mesh.geometry, r);
const objects = new Map<string, T.Group>();
const normal = new T.MeshStandardMaterial({ color: brick ? 0x934a31 : 0xbcb9ad });
const concrete = new T.MeshStandardMaterial({ color: 0x918779 });
const marker = new T.MeshBasicMaterial({ color: 0xffa02a });
const cube = new T.BoxGeometry();
function block(group: T.Group, w: number, h: number, d: number, x: number, y: number, z: number, mat: T.Material) {
  const mesh = new T.Mesh(cube, mat);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}
const markers = new Map<string, T.Mesh>();
for (const p of frame.members.values()) {
  const group = new T.Group();
  scene.add(group);
  objects.set(p.id, group);
  const [x, y, z] = p.center,
    [w, h, d] = p.size;
  if (p.kind === 'post') {
    block(group, w, h, d, x, y, z, normal);
    if (!p.floor) markers.set(p.id, block(group, w + 0.09, 0.65, d + 0.09, x, 1.25, z, marker));
  } else {
    const mesh = new T.Mesh(spans.get(p.id)!, district.mesh.material);
    mesh.castShadow = true;
    group.add(mesh);
    if (brick) block(group, w, 0.21, d, x, y + h / 2 - 0.13, z, concrete);
  }
}
const debris = new T.Group();
scene.add(debris);
const rubbleMaterial = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
const hot = new T.MeshBasicMaterial({ color: 0xffef74 });
let selected = frame.posts[0],
  cuts = 0,
  lost = 0,
  walking = false;
const falling = new Map<Member, number>();
const bursts = new Map<T.Mesh, { start: number; end: Float32Array; from: Float32Array }>();
function settle(p: Member, time: number) {
  const to: number[] = [],
    from: number[] = [],
    colors: number[] = [];
  for (const piece of fracture(p)) {
    const col = new T.Color(piece.brick ? 0xa44d30 : 0xa49b8e).multiplyScalar(piece.tint);
    const [cx, cy, cz] = piece.center;
    const c = Math.cos(piece.spin),
      s = Math.sin(piece.spin);
    for (let i = 0; i < piece.points.length; i += 3) {
      const x = piece.points[i],
        y = piece.points[i + 1],
        z = piece.points[i + 2];
      to.push(cx + x * c - z * s, cy + y, cz + z * c + x * s);
      const limit = p.kind === 'bay' ? p.size[2] / 2 : 0;
      const edge = T.MathUtils.clamp(cz - p.center[2], -limit, limit) + p.center[2];
      from.push(cx + x, cy + y + Math.abs(cz - edge) * 0.44, edge + z * 0.4);
      colors.push(col.r, col.g, col.b);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(from, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, rubbleMaterial);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  debris.add(mesh);
  bursts.set(mesh, { start: time, end: Float32Array.from(to), from: Float32Array.from(from) });
}
// Work along the visible front first. Orbit to select a rear pier directly.
const standing = () => frame.posts.filter((p) => frame.standing(p.id)).sort((a, b) => b.center[2] - a.center[2]);
function update() {
  const count = standing().length;
  for (const [id, band] of markers) band.material = id === selected?.id ? hot : marker;
  ui('busy').textContent = walking
    ? 'Drag to look · Hold to walk'
    : cuts
      ? `${count} piers left · ${lost} spans down`
      : 'Tap a pier or cut the yellow one';
  ui('cut').disabled = !count || !!falling.size || !!bursts.size;
  ui('walk').disabled = !!falling.size || !!bursts.size;
  ui('cut').hidden = walking;
  ui('go').hidden = !walking;
  ui('walk').textContent = walking ? 'Orbit' : 'Walk';
}
let time = 0;
function cut() {
  if (walking || !standing().length || falling.size || bursts.size) return;
  const list = frame.cut(selected.id);
  for (const member of list) falling.set(member, time);
  cuts++;
  lost += list.filter((m) => m.kind === 'bay').length;
  selected = standing()[0];
  update();
}
function reset() {
  for (const obj of objects.values()) {
    obj.visible = true;
    obj.position.y = 0;
  }
  for (const obj of [...debris.children] as T.Mesh[]) {
    obj.geometry.dispose();
    obj.removeFromParent();
  }
  bursts.clear();
  falling.clear();
  frame.reset();
  cuts = lost = 0;
  selected = frame.posts[0];
  home();
  update();
}
function home() {
  walking = false;
  orbit.enabled = true;
  const radius = Math.hypot(r.width, r.depth) * (brick ? 0.5 : 0.42);
  const distance =
    radius + Math.max((radius * 1.25) / camera.aspect, r.floors * r.storey * 0.72) / Math.tan(Math.PI / 8);
  orbit.target.set(0, r.floors * r.storey * 0.4, 0);
  camera.position.set(-0.55, 0.39, 1).setLength(distance).add(orbit.target);
  orbit.update();
}
function fit() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (!walking) home();
}
addEventListener('resize', fit);
fit();
let heading = 0,
  pitch = 0,
  moving = false;
const ray = new T.Raycaster();
const down = new T.Vector3(0, -1, 0);
function advance(dt: number) {
  const x = camera.position.x - Math.sin(heading) * dt * 3,
    z = camera.position.z - Math.cos(heading) * dt * 3;
  if (Math.abs(x) > r.width / 2 + 14 || Math.abs(z) > r.depth / 2 + 14) return;
  const col = Math.floor((x / r.width + 0.5) * r.bays);
  if (Math.abs(z) < r.depth / 2 + 0.24 && col >= 0 && col < r.bays && frame.standing('bay:0:' + col)) return;
  ray.set(new T.Vector3(x, 8, z), down);
  const y = ray.intersectObjects(debris.children, false)[0]?.point.y ?? 0;
  camera.position.set(x, T.MathUtils.lerp(camera.position.y, 1.62 + y, 1 - Math.exp(-dt * 13)), z);
  ui('busy').textContent = 'Hold to walk · ' + y.toFixed(2) + ' m up';
}
function walk() {
  if (walking) home();
  else {
    const span = [...frame.members.values()].find((m) => m.kind === 'bay' && !m.floor && !frame.standing(m.id));
    walking = true;
    orbit.enabled = false;
    camera.position.set(span?.center[0] ?? 0, 1.62, r.depth / 2 + 10);
    heading = 0;
    pitch = -0.19;
    camera.rotation.set(pitch, heading, 0, 'YXZ');
  }
  moving = false;
  update();
}
let press: T.Vector2 | undefined,
  drag = false;
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) {
    drag = true;
    return;
  }
  press = new T.Vector2(e.clientX, e.clientY);
  drag = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!press || !e.isPrimary) return;
  const dx = e.clientX - press.x,
    dy = e.clientY - press.y;
  if (Math.hypot(dx, dy) > 6) drag = true;
  if (walking) {
    heading -= dx * 0.006;
    pitch = T.MathUtils.clamp(pitch - dy * 0.006, -1.38, 1.38);
    camera.rotation.set(pitch, heading, 0, 'YXZ');
    press.set(e.clientX, e.clientY);
  }
});
canvas.addEventListener('pointercancel', () => {
  press = undefined;
});
canvas.addEventListener('pointerup', (e) => {
  if (!e.isPrimary || !press) return;
  press = undefined;
  if (walking || drag || falling.size || bursts.size) return;
  let best = 28;
  for (const p of standing()) {
    if (camera.position.z * p.center[2] <= 0) continue;
    const pt = new T.Vector3(p.center[0], 1.25, p.center[2]).project(camera);
    const dist = Math.hypot(e.clientX - ((pt.x + 1) * innerWidth) / 2, e.clientY - ((1 - pt.y) * innerHeight) / 2);
    if (dist < best) {
      selected = p;
      best = dist;
    }
  }
  update();
});
setNav([
  { id: 'cut', label: 'Cut pier', run: cut },
  { id: 'go', label: 'Forward', run: () => advance(0.12) },
  { id: 'walk', label: 'Walk', run: walk },
  { id: 'restore', label: 'Rebuild', run: reset },
]);
ui('go').style.touchAction = 'none';
ui('go').onpointerdown = (e) => {
  ui('go').setPointerCapture(e.pointerId);
  moving = true;
};
ui('go').onlostpointercapture = () => {
  moving = false;
};
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'w') moving = true;
});
addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'w') moving = false;
});
addEventListener('blur', () => {
  moving = false;
});
update();
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(),
    dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;
  if (walking && moving) advance(dt);
  for (const [m, start] of falling) {
    const f = fallAt(m, time - start),
      obj = objects.get(m.id)!;
    obj.position.y = -f.distance;
    if (f.broken) {
      obj.visible = false;
      falling.delete(m);
      settle(m, time);
    }
  }
  for (const [mesh, b] of bursts) {
    const a = Math.min(1, (time - b.start) / 0.58);
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < b.end.length; i++)
      pos.array[i] = b.from[i] + (b.end[i] - b.from[i]) * a + (i % 3 === 1 ? 1.4 * a * (1 - a) : 0);
    pos.needsUpdate = true;
    if (a === 1) {
      pos.array.set(b.end);
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      bursts.delete(mesh);
      update();
    }
  }
  renderer.render(scene, camera);
  ui('cover').classList.add('gone');
});
