import { Vector3, type Camera } from 'three/webgpu';

// The handles move in screen space even when the user has orbited around the lot.
type Axis = 'width' | 'depth' | 'floors';
interface Shape {
  width: number;
  depth: number;
  floors: number;
  storey?: number;
  floorHeight?: number;
}
/** `line`: where the front wall stands; null for a house that stands round the middle. */
export function handles(
  camera: Camera,
  read: () => Shape,
  line: number | null,
  set: (key: Axis, delta: number, initial: number) => void,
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
  const axes = ['width', 'depth', 'floors'] as const;
  const buttons = axes.map((key) => {
    const b = document.createElement('button');
    b.className = 'handle';
    b.hidden = true;
    b.textContent = key === 'width' ? '↔' : key === 'depth' ? '↗' : '↕';
    b.setAttribute('aria-label', 'Drag ' + key);
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      const initial = read()[key];
      b.onpointermove = (p) => {
        if (p.pointerId !== e.pointerId) return;
        const delta = key === 'width' ? p.clientX - e.clientX : e.clientY - p.clientY;
        set(key, delta, initial);
      };
    };
    b.onlostpointercapture = () => (b.onpointermove = null);
    b.onkeydown = (e) => {
      if (e.key.startsWith('Arrow'))
        set(
          key,
          (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1) * (key === 'floors' ? 34 : 12),
          read()[key],
        );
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
      storey = s.storey ?? s.floorHeight!,
      z = line === null ? 0 : line - s.depth / 2;
    for (let i = 0; i < 3; i++) {
      const b = buttons[i];
      b.hidden = false;
      at.set(
        i === 0 ? s.width / 2 : i === 1 ? -s.width / 2 : 0,
        i === 2 ? s.floors * storey : storey * 0.65,
        z + (i === 0 ? s.depth / 2 : i === 1 ? -s.depth / 2 : 0),
      ).project(camera);
      b.style.left = Math.max(25, Math.min(innerWidth - 25, ((at.x + 1) * innerWidth) / 2)) + 'px';
      b.style.top = Math.max(78, Math.min(innerHeight - 150, ((1 - at.y) * innerHeight) / 2)) + 'px';
    }
  };
}
