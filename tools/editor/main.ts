import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SceneHistory, box, type SceneNode } from '../../src/experimental/scene';
import { ScopeCapture } from '../../src/experimental/capture';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { duplicateSubtree, exportProject, importProject } from '../../src/experimental/project';
import { ModelCatalog } from './models';
let models = new ModelCatalog();
let busy = false;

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
const meshes = new Map<string, T.Object3D>();
const gizmo = new TransformControls(camera, canvas);
gizmo.setSize(0.8);
world.add(gizmo.getHelper());
let manipulating = false,
  cancelled = false;
gizmo.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
});
gizmo.addEventListener('mouseDown', () => {
  manipulating = true;
  cancelled = false;
});
gizmo.addEventListener('objectChange', () => {
  if (gizmo.object) selection.box.setFromObject(gizmo.object);
});
gizmo.addEventListener('mouseUp', () => {
  const obj = gizmo.object;
  if (!obj || cancelled) {
    refresh();
    return;
  }
  guard(() =>
    history.edit((doc) => {
      const n = doc.nodes.find((n) => n.id === selected)!;
      obj.position.toArray(n.position);
      obj.quaternion.toArray(n.rotation);
      obj.scale.toArray(n.scale);
    }),
  );
});
for (const mode of ['translate', 'rotate', 'scale'] as const) {
  el(mode).onclick = () => {
    gizmo.setMode(mode);
    for (const button of ['translate', 'rotate', 'scale'])
      el(button).setAttribute('aria-pressed', String(button === mode));
  };
}
el('translate').click();
function frame() {
  const obj = meshes.get(selected);
  if (!obj) return;
  const sphere = new T.Box3().setFromObject(obj).getBoundingSphere(new T.Sphere());
  const radius = Math.max(0.01, sphere.radius);
  const dir = camera.position.clone().sub(orbit.target).normalize();
  const distance =
    (1.3 * radius) / Math.sin(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect)));
  orbit.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(dir, distance);
  camera.near = Math.min(0.05, distance / 100);
  camera.far = Math.max(500, distance * 10);
  camera.updateProjectionMatrix();
  orbit.update();
}
el('focus').onclick = frame;
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && gizmo.dragging) {
    cancelled = true;
    gizmo.reset();
    return;
  }
  if (
    busy ||
    preview ||
    gizmo.dragging ||
    e.target instanceof HTMLInputElement ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey
  )
    return;
  const action = ({ w: 'translate', e: 'rotate', r: 'scale', f: 'focus' } as Record<string, string>)[
    e.key.toLowerCase()
  ];
  if (action) el(action).click();
});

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
  gizmo.detach();
  for (const obj of meshes.values()) obj.removeFromParent();
  for (const obj of meshes.values()) {
    if (obj instanceof T.Mesh) obj.material.dispose();
    else
      obj.traverse((child) => {
        if ((child as T.SkinnedMesh).isSkinnedMesh) (child as T.SkinnedMesh).skeleton.dispose();
      });
  }
  meshes.clear();
  const tree = el('nodes'),
    panel = el('props');
  tree.replaceChildren();
  panel.replaceChildren();
  for (const n of nodes) {
    const mesh = n.model ? models.instance(n.model) : new T.Mesh(geo, new T.MeshStandardMaterial(n.surface));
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
  gizmo.attach(meshes.get(selected)!);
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
  heading('Rotation °');
  const euler = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(node.rotation));
  for (const axis of ['x', 'y', 'z'] as const)
    field(axis.toUpperCase(), Number(T.MathUtils.radToDeg(euler[axis]).toFixed(3)), (n, i) => {
      euler[axis] = T.MathUtils.degToRad(i.valueAsNumber);
      new T.Quaternion().setFromEuler(euler).toArray(n.rotation);
    });
  if (node.model) {
    heading('Source GLB');
    panel.append(models.assets.get(node.model)!.name);
    return;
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
el('duplicate').onclick = () => {
  if (!selected) return;
  guard(() =>
    history.edit((d) => {
      selected = duplicateSubtree(d, selected);
    }),
  );
  frame();
};
el('undo').onclick = () => guard(() => history.undo());
el('redo').onclick = () => guard(() => history.redo());
el('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([exportProject({ scene: history.read(), models: models.assets })], { type: 'application/json' }),
  );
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
    if (!file || preview || busy) return;
    busy = true;
    for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = true;
    notify('Reading ' + file.name);
    try {
      if (id === 'file') {
        const project = importProject(await file.text());
        const next = new ModelCatalog();
        try {
          for (const [key, asset] of project.models) await next.add(key, asset);
        } catch (error) {
          next.dispose();
          throw error;
        }
        const previous = models;
        history = new SceneHistory(project.scene);
        models = next;
        refresh();
        previous.dispose();
        el('meta').textContent = models.assets.size + ' embedded models';
        notify('Opened ' + file.name);
      } else {
        const key = crypto.randomUUID();
        const info = await models.add(key, { name: file.name, data: await file.arrayBuffer() });
        const base = file.name.replace(/\.glb$/i, '').trim() || 'Model';
        let name = base,
          i = 2;
        while (meshes.has(name)) name = base + ' ' + i++;
        const n = box(name);
        n.model = key;
        n.position[0] = meshes.size * 1.4;
        history.edit((doc) => doc.nodes.push(n));
        selected = name;
        refresh();
        frame();
        el('meta').textContent =
          info.meshes + ' meshes · ' + info.materials + ' materials · ' + info.clips + ' clips';
        notify('Imported ' + file.name);
      }
    } catch (e) {
      notify(e);
    } finally {
      input.value = '';
      busy = false;
      for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = false;
    }
  };
}
const ray = new T.Raycaster();
let down = new T.Vector2();
canvas.addEventListener(
  'pointerdown',
  (e) => {
    manipulating = false;
    down.set(e.clientX, e.clientY);
  },
  true,
);
canvas.onpointerup = (e) => {
  if (preview || manipulating || busy) return;
  if (down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 4) return;
  const b = canvas.getBoundingClientRect();
  ray.setFromCamera(
    new T.Vector2(((e.clientX - b.left) * 2) / b.width - 1, 1 - ((e.clientY - b.top) * 2) / b.height),
    camera,
  );
  const hit = ray.intersectObjects(
    [...meshes.values()].filter((o) => o.parent === world),
    true,
  )[0];
  if (hit) {
    let owner = hit.object;
    while (owner.parent && meshes.get(owner.name) !== owner) owner = owner.parent;
    if (!meshes.has(owner.name)) return;
    selected = owner.name;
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
  for (const id of ['undo', 'redo', 'open', 'add', 'inspect', 'duplicate'])
    (el(id) as HTMLButtonElement).disabled = !!preview;
  if (preview) gizmo.detach();
  document.querySelector('nav')!.inert = !!preview;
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
