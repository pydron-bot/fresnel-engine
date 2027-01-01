import { aimKeys } from '../viewKeys';
import { savedTree } from './asset';
import { Raycaster, type Camera, type Object3D } from 'three/webgpu';
import { aimAt } from '../../../tools/editor/sceneTools';
import { box, type SceneNode } from '../../../src/experimental/scene';
import { make, button } from '../project/sheet';

interface View {
  canvas: HTMLCanvasElement;
  camera: Camera;
  terrain(): Object3D[];
  /** While it is on, one finger or the left button paints. Two fingers, the other buttons and the wheel move the view. */
  brush(on: boolean, spacing?: number): void;
}
/** The last choices, for the next time the brush is taken up. */
let spacing = 4,
  solid = false;
/** So many trees, which the editor draws one by one, are slow to edit on a phone. */
const many = 150;

/** The brush. Only the release writes to history. */
export function paintTrees(
  view: View,
  model: string,
  name: string,
  bytes: ArrayBuffer,
  plant: (stroke: SceneNode[]) => void,
  trees: () => number,
  ended: () => void,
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
    stroke: SceneNode[] = [];
  function reset() {
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    pointer = undefined;
    stroke = [];
    preview.replaceChildren();
    count.textContent =
      (matchMedia('(pointer: coarse)').matches
        ? 'Drag on the ground · two fingers move the view'
        : 'Drag on the ground · the right button moves the view') +
      (trees() > many ? ' · So many trees slow the editor, not Play' : '');
  }
  function off() {
    if (signal.aborted) return;
    lifetime.abort();
    view.brush(false);
    ended();
    reset();
    panel.remove();
    preview.remove();
  }
  const distance = button(
    spacing + ' m',
    () => {
      spacing = spacing === 8 ? 2 : spacing * 2;
      distance.textContent = spacing + ' m';
    },
    'Change spacing',
  );
  const collider = savedTree(bytes)?.trunk;
  const toggle = button('', () => {
    solid = !solid;
    mark();
  });
  function mark() {
    toggle.setAttribute('aria-pressed', String(solid));
    toggle.textContent = solid ? 'Solid ✓' : 'Solid trunks';
  }
  mark();
  panel.append(button('Finish painting', off), distance);
  if (collider) panel.append(toggle);
  panel.append(count);
  reset();
  host.append(preview, panel);
  view.brush(true, spacing);
  aimKeys(canvas, signal, point => {
    if (pointer !== undefined) return;
    sample(point);
    if (stroke.length) plant(stroke);
    reset();
  });
  function sample(e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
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
        if (type === 'pointerdown') {
          // A second finger moves the view instead, as does any other button.
          if (!e.isPrimary || pointer !== undefined || e.button !== 0) {
            reset();
            return;
          }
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
  return off;
}
