import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SceneHistory, box, decodeScene, encodeScene, type SceneNode } from '../../src/experimental/scene';
import { ScopeCapture } from '../../src/experimental/capture';
import { inspectGlb } from '../../src/experimental/glb';
const el = (id: string) => document.getElementById(id)!;
const view = document.querySelector('main')!;
let history = new SceneHistory({ version: 1, nodes: [box('Box 1')] });
let selected = 'Box 1';
const world = new T.Scene(),
  camera = new T.PerspectiveCamera(48, 1, 0.05, 500);
camera.position.set(5, 4, 6);
const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: location.search.includes('webgl') });
const canvas = renderer.domElement;
view.append(canvas);
const orbit = new OrbitControls(camera, canvas);
const key = new T.DirectionalLight(0xffffff, 3);
key.position.set(4, 7, 3);
const grid = new T.GridHelper(40, 40, 0x596574, 0x313a48);
grid.position.y = -0.51;
world.background = new T.Color(0x11161e);
world.add(grid, key, new T.HemisphereLight(0xeaf3ff, 0x8392a6, 1.6));
const geo = new T.BoxGeometry();
const meshes = new Map<string, T.Mesh<T.BoxGeometry, T.MeshStandardMaterial>>();
const selection = new T.Box3Helper(new T.Box3(), 0x71e9ce);
world.add(selection);
function notify(message: unknown) {
  el('msg').textContent = String(message);
}
function guard(fn: () => void) {
  try {
    fn();
  } catch (e) {
    notify(e);
  }
  refresh();
}
function refresh() {
  const { nodes } = history.read();
  if (!nodes.some((n) => n.id === selected)) selected = nodes[0]?.id ?? '';
  for (const mesh of meshes.values()) {
    mesh.removeFromParent();
    mesh.material.dispose();
  }
  meshes.clear();
  const tree = el('nodes'),
    panel = el('props');
  tree.replaceChildren();
  panel.replaceChildren();
  for (const n of nodes) {
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial(n.surface));
    mesh.name = n.id;
    mesh.position.fromArray(n.position);
    mesh.scale.fromArray(n.scale);
    mesh.quaternion.fromArray(n.rotation);
    meshes.set(n.id, mesh);
    const button = document.createElement('button');
    button.textContent = n.id;
    button.setAttribute('aria-pressed', String(n.id === selected));
    button.onclick = () => {
      selected = n.id;
      refresh();
    };
    tree.append(button);
  }
  for (const n of nodes) (n.parent === null ? world : meshes.get(n.parent)!).add(meshes.get(n.id)!);
  selection.visible = !!selected;
  if (!selected) return;
  world.updateMatrixWorld();
  selection.box.setFromObject(meshes.get(selected)!);
  const node = nodes.find((n) => n.id === selected)!;
  function heading(text: string) {
    const h = document.createElement('h2');
    h.textContent = text;
    panel.append(h);
  }
  function field(name: string, value: number | string, write: (n: SceneNode, input: HTMLInputElement) => void) {
    const label = document.createElement('label'),
      input = document.createElement('input');
    input.type = typeof value === 'number' ? 'number' : 'color';
    input.value = String(value);
    input.step = '0.1';
    label.append(name, input);
    panel.append(label);
    input.onchange = () =>
      guard(() =>
        history.edit((d) =>
          write(
            d.nodes.find((n) => n.id === selected)!,
            input,
          ),
        ),
      );
  }
  for (const prop of ['position', 'scale'] as const) {
    heading(prop);
    node[prop].forEach((v, i) => field('XYZ'[i], v, (n, input) => (n[prop][i] = input.valueAsNumber)));
  }
  heading('Material');
  field('Color', node.surface.color, (n, i) => (n.surface.color = i.value));
  for (const k of ['metalness', 'roughness'] as const)
    field(k, node.surface[k], (n, i) => (n.surface[k] = i.valueAsNumber));
}
el('add').onclick = () =>
  guard(() =>
    history.edit((d) => {
      let i = d.nodes.length + 1;
      while (meshes.has('Box ' + i)) i++;
      const n = box('Box ' + i);
      n.position[0] = d.nodes.length * 1.4;
      d.nodes.push(n);
      selected = n.id;
    }),
  );
el('undo').onclick = () => guard(() => history.undo());
el('redo').onclick = () => guard(() => history.redo());
el('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([encodeScene(history.read())], { type: 'application/json' }));
  link.download = 'scene.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
for (const [action, id] of [
  ['open', 'file'],
  ['inspect', 'glb'],
]) {
  const input = el(id) as HTMLInputElement;
  el(action).onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (id === 'file') {
        const next = decodeScene(await file.text());
        if (preview) return;
        history = new SceneHistory(next);
        refresh();
        notify('Opened ' + file.name);
      } else {
        const info = inspectGlb(await file.arrayBuffer());
        el('meta').textContent =
          info.meshes + ' meshes · ' + info.materials + ' materials · ' + info.clips + ' clips';
      }
    } catch (e) {
      notify(e);
    } finally {
      input.value = '';
    }
  };
}
const ray = new T.Raycaster();
let down = new T.Vector2();
canvas.onpointerdown = (e) => down.set(e.clientX, e.clientY);
canvas.onpointerup = (e) => {
  if (preview) return;
  if (down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 4) return;
  const b = canvas.getBoundingClientRect();
  ray.setFromCamera(
    new T.Vector2(((e.clientX - b.left) * 2) / b.width - 1, 1 - ((e.clientY - b.top) * 2) / b.height),
    camera,
  );
  const hit = ray.intersectObjects([...meshes.values()], false)[0];
  if (hit) {
    selected = hit.object.name;
    refresh();
  }
};

// Isolated floor-drop preview. Root groups move as rigid units without inter-object collisions.
interface Drop {
  mesh: T.Object3D;
  floor: number;
  velocity: number;
}
let preview: { bodies: Drop[]; tick: number; paused: boolean; last: number; remainder: number } | null = null;
function updateControls() {
  for (const id of ['undo', 'redo', 'open', 'add']) (el(id) as HTMLButtonElement).disabled = !!preview;
  el('nodes').inert = el('props').inert = !!preview;
  el('play').textContent = preview ? (preview.paused ? 'Resume' : 'Pause') : 'Gravity preview';
  (el('stop') as HTMLButtonElement).disabled = !preview;
  (el('step') as HTMLButtonElement).disabled = !preview?.paused;
  selection.visible = !preview && !!selected;
  if (preview) notify('Gravity · tick ' + preview.tick);
}
function tick() {
  if (!preview) return;
  for (const b of preview.bodies) {
    b.velocity -= 9.81 / 60;
    b.mesh.position.y = Math.max(b.floor, b.mesh.position.y + b.velocity / 60);
    if (b.mesh.position.y === b.floor) b.velocity = 0;
  }
  notify('Gravity · tick ' + ++preview.tick);
}
el('play').onclick = () => {
  if (preview) {
    preview.paused = !preview.paused;
    preview.last = performance.now();
  } else {
    const bodies = Array.from(meshes.values())
      .filter((m) => m.parent === world)
      .map((mesh) => ({
        mesh,
        velocity: 0,
        floor: mesh.position.y - new T.Box3().setFromObject(mesh).min.y - 0.5,
      }));
    preview = { bodies, tick: 0, paused: false, last: performance.now(), remainder: 0 };
  }
  updateControls();
};
el('step').onclick = () => {
  if (preview?.paused) tick();
};
el('stop').onclick = () => {
  preview = null;
  refresh();
  updateControls();
  notify('Restored authored scene');
};
const capture = new ScopeCapture('submit');
async function start() {
  await renderer.init();
  new ResizeObserver(() => {
    const w = view.clientWidth,
      h = view.clientHeight;
    if (w * h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }).observe(view);
  refresh();
  notify('Orbit · drag    Zoom · scroll');
  let frame = 0;
  renderer.setAnimationLoop(() => {
    if (preview && !preview.paused) {
      const now = performance.now();
      preview.remainder += Math.min(0.1, (now - preview.last) / 1000);
      preview.last = now;
      while (preview.remainder >= 1 / 60) {
        tick();
        preview.remainder -= 1 / 60;
      }
    }
    orbit.update();
    const t = performance.now();
    renderer.render(world, camera);
    capture.record(performance.now() - t);
    if (++frame % 30 === 0) el('perf').textContent = 'CPU submit p95  ' + capture.report().p95.toFixed(2) + ' ms';
  });
}
start().catch(notify);
