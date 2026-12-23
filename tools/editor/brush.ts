import * as T from 'three/webgpu';
import { Ground } from './ground';
import { flatPatch, groundAt, stamp, type Brush, type Landscape } from '../../src/experimental/landscape';
import { box, type SceneDocument } from '../../src/experimental/scene';
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
export function brushTools(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  api: {
    read: () => SceneDocument;
    commit: (fn: (d: SceneDocument) => void) => void;
    mode: (on: boolean) => void;
    blocked: () => boolean;
  },
) {
  const ground = new Ground(scene);
  const marker = new T.Mesh(
    new T.RingGeometry(0.95, 1, 64),
    new T.MeshBasicMaterial({ color: 0xffcc74, side: T.DoubleSide, depthTest: false }),
  );
  marker.renderOrder = 10;
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  scene.add(marker);
  const spawn = new T.ArrowHelper(new T.Vector3(0, 0, -1), new T.Vector3(), 1, 0x6bfadd, 0.4, 0.3);
  scene.add(spawn);
  const mode = el('brush') as HTMLSelectElement;
  let patch: Landscape | undefined,
    stroke: Landscape | undefined,
    last: T.Vector3 | undefined,
    pointer: number | undefined,
    place: (() => void) | undefined,
    level = 0;
  const ray = new T.Raycaster();
  function sync(doc: SceneDocument) {
    patch = doc.terrain;
    ground.terrain.mesh.visible = !!patch || !!mode.value;
    if (ground.terrain.mesh.visible) ground.sync(patch ?? flatPatch());
    const [x, z] = doc.spawn ?? [0, 5];
    spawn.position.set(x, groundAt(patch, x, z) + 0.12, z);
    spawn.visible = !!mode.value || !!doc.spawn;
  }
  function cancel() {
    stroke = undefined;
    place = undefined;
    pointer = undefined;
    last = undefined;
    marker.visible = false;
    sync(api.read());
  }
  function off() {
    mode.value = '';
    cancel();
    api.mode(false);
  }
  mode.onchange = () => {
    cancel();
    api.mode(!!mode.value);
  };
  el('done').onclick = off;
  function hit(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
      camera,
    );
    return ray.intersectObject(ground.terrain.mesh, false)[0]?.point;
  }
  function dab(p: T.Vector3) {
    if (!stroke) return;
    const radius = input('radius').valueAsNumber;
    const distance = last?.distanceTo(p) ?? 0;
    if (last && distance < 0.25) return;
    const steps = Math.max(1, Math.ceil(distance / 0.45));
    const start = last ?? p;
    for (let i = 1; i <= steps; i++) {
      const point = start.clone().lerp(p, i / steps);
      stamp(
        stroke,
        mode.value as Brush,
        point.x,
        point.z,
        radius,
        mode.value === 'paint' ? parseInt(input('pigment').value.slice(1), 16) : level,
      );
    }
    last = p.clone();
    ground.sync(stroke);
  }
  canvas.addEventListener('pointermove', (e) => {
    if (!mode.value || api.blocked()) return;
    const p = hit(e);
    marker.visible = !!p;
    if (!p) return;
    marker.position.copy(p);
    marker.scale.setScalar(['pine', 'rock', 'spawn'].includes(mode.value) ? 0.35 : input('radius').valueAsNumber);
    if (e.pointerId === pointer) dab(p);
  });
  canvas.addEventListener('pointerleave', () => (marker.visible = false));
  const fingers = new Set<number>();
  for (const type of ['pointerup', 'pointercancel'] as const)
    window.addEventListener(type, (e) => fingers.delete(e.pointerId));
  canvas.addEventListener('pointerdown', (e) => {
    fingers.add(e.pointerId);
    if (!mode.value || api.blocked()) return;
    // A second finger is a pinch: what the first one began was not meant.
    if (fingers.size > 1) return cancel();
    // With a modifier held, the left button moves the camera.
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
    const p = hit(e);
    if (!p) return;
    const tool = mode.value;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    if (tool === 'pine' || tool === 'rock' || tool === 'spawn') {
      // On release, once it is known to be a tap.
      place = () => api.commit((doc) => {
        doc.terrain ??= flatPatch();
        if (tool === 'spawn') {
          doc.spawn = [p.x, p.z];
          return;
        }
        const prop = box(T.MathUtils.generateUUID());
        prop.name = tool === 'pine' ? 'Pine' : 'Rock';
        prop.prop = tool;
        prop.position = [p.x, p.y, p.z];
        prop.surface.color = tool === 'pine' ? '#27634b' : '#878881';
        doc.nodes.push(prop);
      });
      return;
    }
    stroke = structuredClone(patch ?? flatPatch());
    level = p.y;
    dab(p);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (pointer !== e.pointerId) return;
    const final = stroke,
      put = place;
    stroke = undefined;
    place = undefined;
    last = undefined;
    pointer = undefined;
    if (put) put();
    else if (final) api.commit((d) => (d.terrain = final));
  });
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === pointer) cancel();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mode.value) off();
  });
  return {
    sync,
    off,
    active: () => !!mode.value,
    dispose() {
      ground.dispose();
      marker.geometry.dispose();
      marker.material.dispose();
      spawn.dispose();
    },
  };
}
