import { Vector3, type Camera } from 'three/webgpu';

// The handles move in screen space even when the user has orbited around the lot.
type Axis = 'width' | 'depth' | 'floors';
export function handles(
  camera: Camera,
  read: () => { width: number; depth: number; floors: number; storey: number; z: number },
  set: (key: Axis, delta: number, initial: number) => void,
) {
  let active = false;
  const toggle = document.createElement('button');
  toggle.textContent = 'Shape';
  toggle.setAttribute('aria-pressed', 'false');
  document.querySelector('nav')!.insertBefore(toggle, document.querySelector('#home'));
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
    toggle.hidden = !enabled;
    const { width, depth, z, storey, floors } = read();
    buttons.forEach((b, i) => {
      b.hidden = !active || !enabled;
      if (b.hidden) return;
      const p = new Vector3(
        i === 0 ? width / 2 : i === 1 ? -width / 2 : 0,
        i === 2 ? floors * storey : storey * 0.65,
        z + (i === 0 ? depth / 2 : i === 1 ? -depth / 2 : 0),
      ).project(camera);
      b.style.left = Math.max(25, Math.min(innerWidth - 25, ((p.x + 1) * innerWidth) / 2)) + 'px';
      b.style.top = Math.max(78, Math.min(innerHeight - 115, ((1 - p.y) * innerHeight) / 2)) + 'px';
    });
  };
}
