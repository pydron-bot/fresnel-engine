import { Plane, Ray, Vector3, type Camera, type Object3D } from 'three';
import { SlowSurface, snapSurface, type SnapPose } from './surfaceSnap';
import { placement, type SurfaceItem } from './surfacePlacement';
import { EditorRaycaster } from './picking';
import { aimAt } from './sceneTools';
import './surfaceTool.css';

/** How long one picture of a drag may take to work out. Letting go has all the time it needs. */
const PREVIEW_MS = 250;

interface Editor {
  camera: Camera;
  canvas: HTMLCanvasElement;
  items: () => SurfaceItem[];
  terrain: () => Object3D[];
  selection: () => string[];
  choose: (ids: string[]) => void;
  /** Leave a batch before capturing live objects and return after the preview. */
  editing?: (ids: string[]) => void;
  grid?: () => number;
  /** Whether the panel can be open at all. */
  openable?: () => boolean;
  /** Whether something can be placed right now. */
  allowed: () => boolean;
  toggle: (on: boolean) => void;
  show: () => void;
  commit: (poses: SnapPose[]) => void;
  tiled?: boolean;
}

/** The document stays untouched until release. A cancelled drag restores the view from the same snapshot. */
export function surfaceTool(editor: Editor) {
  const { camera, canvas } = editor;
  const trigger = document.querySelector<HTMLButtonElement>('#surface')!;
  const panel = document.createElement('div');
  panel.className = 'surfacePanel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Surface placement');
  panel.hidden = true;
  canvas.parentElement!.append(panel);
  const message = document.createElement('output');
  const hint = 'Drag an object · D drops · Esc cancels';
  message.textContent = hint;
  function button(label: string, action: (e: MouseEvent) => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = action;
    panel.append(b);
    return b;
  }
  function flag(label: string, off = label) {
    let on = false;
    const b = button(off, () => set(!on));
    function set(v: boolean) {
      on = v;
      b.setAttribute('aria-pressed', String(v));
      b.textContent = v ? label : off;
    }
    set(false);
    return { get: () => on, set };
  }
  const drop = button('Drop', (e) => {
    if (enabled() && e.detail === 0 && !drag && begin()) {
      preview();
      finish();
    }
  });
  drop.dataset.hold = 'true';
  drop.title = 'Drop to surface (D)';
  const lean = flag('Lean'),
    together = flag('Group', 'Each'),
    edges = flag('Edges'),
    multi = flag('Multi'),
    once = flag('Free once');
  const gridToggle = editor.grid ? undefined : flag('Grid');
  const grid = editor.grid ?? (() => (gridToggle?.get() ? 0.25 : 0));
  panel.append(message);
  const raycaster = new EditorRaycaster();
  type Drag = ReturnType<typeof placement> & {
    pointer?: number;
    startX: number;
    startY: number;
    free: boolean;
    poses?: SnapPose[];
    moved: boolean;
    offset: Vector3;
    deselect?: string;
  };
  let drag: Drag | undefined;
  const enabled = () => !panel.hidden && editor.allowed();
  function toggle(on: boolean) {
    cancel();
    panel.hidden = !on;
    trigger.setAttribute('aria-pressed', String(on));
    canvas.parentElement!.classList.toggle('placing', on);
    editor.toggle(on);
    message.textContent = hint;
  }
  trigger.onclick = () => {
    if (!panel.hidden || (editor.openable ?? editor.allowed)()) toggle(panel.hidden);
  };
  function begin(e?: PointerEvent, id?: string, deselect?: string) {
    try {
      const ids = editor.selection();
      if (id) ids.sort((a, b) => Number(b === id) - Number(a === id));
      if (!ids.length) throw Error('Select an object first.');
      editor.editing?.(ids);
      drag = {
        ...placement(editor.items(), editor.terrain(), ids),
        pointer: e?.pointerId,
        startX: e?.clientX ?? 0,
        startY: e?.clientY ?? 0,
        free: !!e && (e.altKey || once.get()),
        moved: false,
        offset: new Vector3(),
        deselect,
      };
      return true;
    } catch (error) {
      editor.editing?.([]);
      message.textContent = (error as Error).message;
      return false;
    }
  }
  function reset(d: Drag) {
    for (const b of d.bodies) {
      const item = d.byId.get(b.id)!;
      item.object.position.fromArray(item.node.position);
      item.object.quaternion.fromArray(item.node.rotation);
    }
    editor.show();
  }
  function cancel() {
    if (!drag) return;
    const d = drag;
    drag = undefined;
    reset(d);
    editor.editing?.([]);
    message.textContent = 'Cancelled';
  }
  function preview(ray?: Ray, moving = false) {
    if (!drag) return;
    const d = drag;
    d.moved = true;
    try {
      const { index, bodies, byId } = d;
      let poses: SnapPose[];
      if (d.free && ray) {
        const origin = new Vector3().setFromMatrixPosition(bodies[0].world);
        const point = ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -origin.y), new Vector3());
        if (!point) throw Error('Aim toward the floor.');
        const offset = point.sub(origin);
        poses = bodies.map((b) => {
          const position = new Vector3().setFromMatrixPosition(b.world).add(offset);
          if (b.parent) position.applyMatrix4(b.parent.clone().invert());
          return {
            id: b.id,
            position,
            rotation: byId.get(b.id)!.object.quaternion.clone(),
            point: origin,
            normal: new Vector3(0, 1, 0),
            join: 'face',
          };
        });
        message.textContent = 'Free move · release to place';
      } else {
        poses = snapSurface(index, {
          bodies,
          ray,
          shift: d.offset,
          budgetMs: moving ? PREVIEW_MS : undefined,
          grid: grid(),
          edges: edges.get() ? 0.14 : 0,
          lean: lean.get(),
          together: together.get(),
          floor: editor.tiled || editor.terrain().length ? undefined : -0.5,
        }).poses;
        const p = poses[0],
          label = p.support ? (byId.get(p.support)?.node.name ?? 'Object') : 'Ground';
        message.textContent =
          poses.length +
          ' on ' +
          label +
          ' · ' +
          p.join +
          ' · ' +
          (d.pointer === undefined ? 'Enter to place' : 'Release to place');
      }
      for (const p of poses) {
        const obj = byId.get(p.id)!.object;
        obj.position.copy(p.position);
        obj.quaternion.copy(p.rotation);
      }
      d.poses = poses;
      editor.show();
    } catch (error) {
      if (error instanceof SlowSurface) {
        message.textContent = 'Large selection · Release to place';
        return;
      }
      d.poses = undefined;
      reset(d);
      message.textContent = (error as Error).message;
    }
  }
  function finish() {
    if (!drag) return;
    const d = drag;
    drag = undefined;
    reset(d);
    editor.editing?.([]);
    if (!d.moved) {
      if (d.deselect) editor.choose(editor.selection().filter((id) => id !== d.deselect));
      return;
    }
    if (d.free) once.set(false);
    if (!d.poses) return;
    try {
      editor.commit(d.poses);
      message.textContent = 'Placed ' + d.poses.length + ' · Undo to restore';
    } catch (e) {
      message.textContent = (e as Error).message;
    }
  }
  const ray = (e: PointerEvent) => aimAt(raycaster, canvas, camera, e).ray;
  // Intercept only actual object drags. Empty space still belongs to the orbit controls.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (drag) {
        if (!e.isPrimary || e.target !== drop) cancel();
        if (!e.isPrimary) return;
      }
      if (!enabled() || e.target !== canvas || e.button !== 0 || !e.isPrimary) return;
      const items = editor.items();
      const ids = new Map(items.map(({ node, object }) => [object, node]));
      ray(e);
      const roots = items.filter(({ node }) => !node.parent).map(({ object }) => object);
      const hit = raycaster.intersectObjects(roots, true)[0];
      if (!hit) return;
      let o: Object3D | null = hit.object;
      const selected = editor.selection();
      let id: string | undefined;
      while (o) {
        const node = ids.get(o);
        if (node && (!id || editor.tiled || selected.includes(node.id))) id = node.id;
        o = o.parent;
      }
      if (!id) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const extend = multi.get() || e.shiftKey || e.metaKey || e.ctrlKey;
      const was = selected.includes(id);
      if (!was) editor.choose(extend ? [...selected, id] : [id]);
      if (begin(e, id, was && extend ? id : undefined)) canvas.setPointerCapture(e.pointerId);
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (drag?.pointer !== e.pointerId) return;
      e.stopImmediatePropagation();
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
      preview(ray(e), true);
    },
    true,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (drag?.pointer !== e.pointerId) return;
      e.stopImmediatePropagation();
      if (drag.moved) preview(ray(e));
      finish();
    },
    true,
  );
  for (const event of ['pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, (e) => {
      if (drag?.pointer === e.pointerId) cancel();
    });
  window.addEventListener('blur', cancel);
  // Press and hold Drop to judge the fit before committing.
  drop.onpointerdown = (e) => {
    if (enabled() && begin()) {
      drop.setPointerCapture(e.pointerId);
      preview();
    }
  };
  drop.onpointerup = () => {
    if (drag) finish();
  };
  drop.onpointercancel = cancel;
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        !editor.allowed() ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))
      )
        return;
      if (e.code === 'Escape' && (!panel.hidden || drag)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (drag) cancel();
        else toggle(false);
        return;
      }
      if (e.code === 'KeyD' && !e.repeat && !drag) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (panel.hidden) toggle(true);
        if (begin()) preview();
        return;
      }
      if (!enabled() || drag?.pointer !== undefined) return;
      const key = e.code;
      if (key === 'Enter' && drag) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!drag && !begin()) return;
      const d = drag!;
      const step = grid() || 0.25;
      d.offset.x += step * (Number(key === 'ArrowRight') - Number(key === 'ArrowLeft'));
      d.offset.z += step * (Number(key === 'ArrowDown') - Number(key === 'ArrowUp'));
      preview();
    },
    true,
  );
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyD' && drag && drag.pointer === undefined) finish();
  });
  return {
    off() {
      if (!panel.hidden) toggle(false);
    },
    active: () => !panel.hidden,
    cancel,
  };
}
