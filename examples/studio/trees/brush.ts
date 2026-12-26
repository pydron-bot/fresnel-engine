import { trunkCollider } from './trunks';
import { DesignedTree } from '../../../src/experimental/trees/grow';
import { readTree } from './asset';
import { Raycaster, type Camera, type Object3D } from 'three/webgpu';
import { aimAt } from '../../../tools/editor/sceneTools';
import { box, type SceneNode } from '../../../src/experimental/scene';
import { make, button } from '../project/sheet';

interface View {
  canvas: HTMLCanvasElement;
  camera: Camera;
  terrain(): Object3D[];
}

/** Intercept the stroke before orbit and selection. Only the release writes to history. */
export function paintTrees(
  view: View,
  model: string,
  name: string,
  plant: (stroke: SceneNode[]) => void,
  bytes: ArrayBuffer,
) {
  const { canvas, camera } = view,
    host = canvas.parentElement!;
  const panel = make('div', '', 'surfacePanel'),
    count = make('output'),
    preview = make('div');
  preview.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2';
  const lifetime = new AbortController(),
    signal = lifetime.signal,
    ray = new Raycaster();
  let pointer: number | undefined,
    spacing = 4,
    stroke: SceneNode[] = [];
  function reset() {
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    pointer = undefined;
    stroke = [];
    preview.replaceChildren();
    count.textContent = 'Drag on the ground · one undo per stroke';
  }
  function off() {
    lifetime.abort();
    reset();
    panel.remove();
    preview.remove();
  }
  const distance = button(
    '4 m',
    () => {
      spacing = spacing === 8 ? 2 : spacing * 2;
      distance.textContent = spacing + ' m';
    },
    'Change spacing',
  );
  let solid = false;
  const recipe = readTree(bytes);
  const toggle = button('Solid trunks', () => {
    solid = !solid;
    toggle.setAttribute('aria-pressed', String(solid));
    toggle.textContent = solid ? 'Solid ✓' : 'Solid trunks';
  });
  toggle.setAttribute('aria-pressed', 'false');
  panel.append(button('Finish painting', off), distance);
  let collider: SceneNode['collider'];
  if (recipe) {
    const tree = DesignedTree.build(recipe);
    try {
      collider = trunkCollider(tree.shape);
      panel.append(toggle);
    } finally {
      tree.dispose();
    }
  }
  panel.append(count);
  reset();
  host.append(preview, panel);
  function sample(e: PointerEvent) {
    if (stroke.length >= 48) return;
    const at = aimAt(ray, canvas, camera, e).intersectObjects(view.terrain(), false)[0]?.point;
    if (!at || stroke.some((n) => Math.hypot(n.position[0] - at.x, n.position[2] - at.z) < spacing)) return;
    const n = box(crypto.randomUUID()),
      angle = 2.4 * stroke.length,
      scale = 0.84 + 0.16 * Math.cos(angle);
    n.position = at.toArray();
    n.rotation = [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
    n.scale = [scale, scale, scale];
    n.model = model;
    if (solid && collider) n.collider = structuredClone(collider);
    n.name = name;
    stroke.push(n);
    const dot = make('i'),
      rect = host.getBoundingClientRect();
    dot.style.cssText =
      'position:absolute;width:15px;height:15px;border-radius:50%;background:#83f2c2;border:2px solid #173a31;transform:translate(-50%,-50%)';
    dot.style.left = e.clientX - rect.left + 'px';
    dot.style.top = e.clientY - rect.top + 'px';
    preview.append(dot);
    count.textContent = stroke.length + ' planted on release · 48 per stroke';
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
    host.addEventListener(
      type,
      (e) => {
        if (e.target !== canvas) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (type === 'pointerdown') {
          if (!e.isPrimary || pointer !== undefined) {
            reset();
            return;
          }
          if (e.button !== 0) return;
          pointer = e.pointerId;
          canvas.setPointerCapture(pointer);
          sample(e);
        } else if (pointer === e.pointerId) {
          if (type === 'pointermove') {
            sample(e);
            return;
          }
          if (type === 'pointerup') {
            sample(e);
            if (stroke.length) plant(stroke);
          }
          reset();
        }
      },
      { capture: true, signal },
    );
  }
  canvas.addEventListener(
    'lostpointercapture',
    (e) => {
      if (pointer === e.pointerId) reset();
    },
    { signal },
  );
  window.addEventListener('blur', reset, { signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        off();
      }
    },
    { capture: true, signal },
  );
  document.getElementById('surface')?.addEventListener('click', off, { capture: true, signal });
  return off;
}
