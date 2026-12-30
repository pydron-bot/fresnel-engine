import { Vector3, type Camera } from 'three/webgpu';

import { measurements, projectAxis, orient, storey, type Axis, type Form } from '../../buildingHandles';

/** `line`: where the front wall stands; null for a house that stands round the middle. */
export function handles<R extends Form>(
  camera: Camera,
  read: () => R,
  line: number | null,
  set: (key: Axis, delta: number, initial: R) => void,
  finish: () => void,
  start?: () => void,
) {
  let active = false,
    ready = true;
  const at = new Vector3();
  const toggle = document.createElement('button');
  toggle.id = 'shape';
  toggle.textContent = 'Shape';
  toggle.title = 'Drag the handles to change the size';
  toggle.setAttribute('aria-pressed', 'false');
  document.getElementById('actions')!.append(toggle);
  toggle.onclick = () => {
    active = !active;
    toggle.setAttribute('aria-pressed', String(active));
  };
  const axes: Axis[] = ['factory', 'fuel', 'diner', 'church'].includes(read().kind ?? '') ? ['width', 'depth'] : ['width', 'depth', 'floors'];
  const projections = new Map<Axis, ReturnType<typeof projectAxis>>();
  const readout = document.createElement('output');
  readout.className = 'dimensions';
  readout.hidden = true;
  document.body.append(readout);
  const buttons = axes.map((key) => {
    const b = document.createElement('button');
    b.className = 'handle';
    b.hidden = true;
    b.setAttribute('aria-label', 'Drag ' + key);
    b.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      start?.();
      const initial = read(),
        axis = projections.get(key)!;
      b.setPointerCapture(e.pointerId);
      readout.hidden = false;
      readout.textContent = measurements(initial);
      b.onpointermove = (p) => {
        if (p.pointerId !== e.pointerId) return;
        const delta = axis.metres(p.clientX - e.clientX, p.clientY - e.clientY);
        set(key, key === 'floors' ? delta / storey(initial) : delta, initial);
        readout.textContent = measurements(read());
      };
      const end = (p: PointerEvent) => {
        if (p.pointerId !== e.pointerId) return;
        b.onpointermove = b.onpointerup = b.onpointercancel = b.onlostpointercapture = null;
        if (p.type === 'pointercancel') set(key, 0, initial);
        readout.hidden = true;
        finish();
      };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = end;
    };
    b.onkeydown = (e) => {
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      set(key, e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1, read());
      finish();
    };
    document.body.append(b);
    return b;
  });
  return (enabled: boolean) => {
    if (enabled !== ready) {
      ready = enabled;
      toggle.hidden = !enabled;
      if (!enabled) for (const b of buttons) b.hidden = true;
    }
    if (!enabled) return;
    if (!active) {
      if (!buttons[0].hidden) for (const b of buttons) b.hidden = true;
      return;
    }
    const s = read(),
      height = storey(s),
      z = line === null ? 0 : line - s.depth / 2 + (s.kind === 'factory' ? s.hall : 0);
    const used: number[][] = [];
    for (let i = 0; i < axes.length; i++) {
      const b = buttons[i];
      b.hidden = false;
      at.set(
        i === 0 ? s.width / 2 : i === 1 ? -s.width / 2 : 0,
        i === 2 ? s.floors * height : height * 0.65,
        z + (i === 0 ? s.depth / 2 : i === 1 ? -s.depth / 2 : 0),
      );
      const axis = projectAxis(camera, at, axes[i], innerWidth, innerHeight);
      projections.set(axes[i], axis);
      orient(b, axis);
      at.project(camera);
      // Leave room for a thumb to pull outwards, even on a narrow screen.
      const margin = Math.min(64, innerWidth * 0.16);
      const x = Math.max(margin, Math.min(innerWidth - margin, ((at.x + 1) * innerWidth) / 2));
      let y = Math.max(78, Math.min(innerHeight - 150, ((1 - at.y) * innerHeight) / 2));
      const original = y;
      const overlaps = (v: number) => used.some(([a, c]) => Math.abs(x - a) < 48 && Math.abs(v - c) < 48);
      if (overlaps(y)) {
        let best = Infinity;
        for (let v = 76; v <= innerHeight - 72; v += 6) {
          if (!overlaps(v) && Math.abs(v - original) < best) {
            y = v;
            best = Math.abs(v - original);
          }
        }
      }
      used.push([x, y]);
      b.style.left = x + 'px';
      b.style.top = y + 'px';
    }
  };
}
