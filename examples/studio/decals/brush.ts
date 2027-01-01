import * as T from 'three/webgpu';
import { buildDecalBasis } from '../../../src/experimental/decals/clip';
import { aimAt } from '../../../tools/editor/sceneTools';
import { scatter, type Mark } from './document';

export interface View {
  canvas: HTMLCanvasElement;
  camera: T.Camera;
  terrain(): T.Object3D[];
  items(): { object: T.Object3D }[];
  brush(on: boolean): void;
}

const pick = (ray: T.Raycaster, targets: T.Object3D[]) => {
  const hit = ray.intersectObjects(targets, true).find((h) => h.face && h.object.visible);
  if (!hit?.face) return;
  const normal = hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
  if (normal.dot(ray.ray.direction) > 0) normal.negate();
  return { position: hit.point.toArray(), normal: normal.toArray() };
};

const maxStroke = 40;

export function brush(
  view: View,
  signal: AbortSignal,
  preset: () => { mark: Mark; scatter: boolean },
  apply: (marks: Mark[]) => void,
  hint: (message: string) => void,
) {
  const { canvas, camera } = view;
  const preview = document.createElement('div');
  preview.className = 'decalTrace';
  canvas.parentElement!.append(preview);
  const ray = new T.Raycaster();
  let pointer: number | undefined, last: T.Vector3 | undefined;
  let stroke: Mark[] = [];
  function cancel() {
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    pointer = last = undefined;
    stroke = [];
    preview.replaceChildren();
  }
  signal.addEventListener('abort', () => { cancel(); preview.remove(); }, { once: true });

  function sample(event?: PointerEvent) {
    const { mark, scatter: spray } = preset();
    const targets = [...view.terrain(), ...view.items().map((item) => item.object)];
    if (event) aimAt(ray, canvas, camera, event);
    else ray.setFromCamera(new T.Vector2(), camera);
    const hit = pick(ray, targets);
    if (!hit || stroke.length >= maxStroke) return;
    const base = { ...mark, ...hit };
    const { center, right, up, outNormal } = buildDecalBasis(base);
    if (last && last.distanceTo(center) < mark.size[0] * 1.6) return;
    last = center;
    const add = (item: Mark) => {
      if (stroke.length === maxStroke) return;
      stroke.push(item);
      const p = new T.Vector3(...item.position).project(camera);
      const dot = document.createElement('i');
      dot.style.left = 50 * (p.x + 1) + '%';
      dot.style.top = 50 * (1 - p.y) + '%';
      preview.append(dot);
    };
    if (!spray) return add(base);
    const size = mark.size[0];
    const check = new T.Raycaster(undefined, undefined, 0, size * 0.5);
    for (const offset of scatter((mark.seed ?? 1) + stroke.length, size)) {
      const origin = center.clone().addScaledVector(right, offset.x).addScaledVector(up, offset.y)
        .addScaledVector(outNormal, size * 0.25);
      check.set(origin, outNormal.clone().negate());
      const surface = pick(check, targets);
      if (!surface || outNormal.dot(new T.Vector3(...surface.normal)) < 0.65) continue;
      const width = size * offset.scale;
      add({ ...base, ...surface, id: crypto.randomUUID(), seed: offset.seed, angle: (base.angle ?? 0) + offset.turn,
        size: [width, width, base.size[2]] });
    }
  }
  function finish() {
    const marks = stroke;
    cancel();
    if (marks.length) apply(marks);
    else hint('Choose a visible wall, object or patch of ground.');
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return cancel();
    if (e.button !== 0 || pointer !== undefined) return;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    sample(e);
  }, { signal });
  canvas.addEventListener('pointermove', (e) => {
    if (pointer === e.pointerId && preset().scatter) sample(e);
  }, { signal });
  canvas.addEventListener('pointerup', (e) => {
    if (pointer === e.pointerId) finish();
  }, { signal });
  for (const event of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(event, (e) => {
    if ((e as PointerEvent).pointerId === pointer) cancel();
  }, { signal });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && pointer === undefined && !e.repeat) {
      e.preventDefault();
      sample();
      finish();
    }
  }, { signal });
}
