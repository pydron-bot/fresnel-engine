import * as T from 'three/webgpu';
import { garageTrack } from '../../../src/experimental/buildings/garage';
import type { Design } from '../../../src/experimental/buildings/parcel';

/** A throttle and reversing control for the guided route. Follow the front
 * and rear axle contacts so the driver's eye pitches through each landing. */
export function garageRide(scene: T.Scene, camera: T.PerspectiveCamera, get: () => Design, home: () => void) {
  const body = new T.Group();
  const box = (w: number, h: number, d: number, y: number, z: number, color: number) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color }));
    m.position.set(0, y, z);
    body.add(m);
  };
  box(1.8, 0.6, 4, 0.59, 0, 0xd4522d);
  box(1.78, 0.06, 1.5, 0.91, 1.2, 0xfa8245);
  box(1.78, 0.09, 0.12, 1, 0.59, 0x192331);
  scene.add(body);
  let s = 0,
    throttle = 0,
    speed = 0,
    last = 0;
  const eye = new T.Vector3();
  const label = (id: string, text: string, on: boolean) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.textContent = text;
    b.setAttribute('aria-pressed', String(on));
  };
  function set(dir: number) {
    throttle = dir;
    label('compare', dir === 1 ? 'Brake' : 'Drive up', dir === 1);
    label('village', dir === -1 ? 'Brake' : 'Reverse', dir === -1);
  }
  function stop() {
    set(0);
    body.visible = false;
    s = speed = 0;
    camera.fov = 45;
    camera.updateProjectionMatrix();
  }
  stop();
  function go(direction: number) {
    if (!body.visible) {
      last = performance.now();
      body.visible = true;
      camera.fov = 76;
      camera.updateProjectionMatrix();
      if (direction < 0) s = garageTrack(get(), 0).total;
    }
    set(throttle === direction ? 0 : direction);
  }
  const leave = () => {
    stop();
    home();
  };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === 'ArrowUp') go(1);
    if (e.key === 'ArrowDown') go(-1);
    if (e.key === 'Escape' && body.visible) leave();
  });
  return {
    /** The car, hidden until it drives. */
    body,
    stop,
    leave,
    up: () => go(1),
    down: () => go(-1),
    get active() {
      return body.visible;
    },
    get distance() {
      return s;
    },
    draw() {
      if (!body.visible) return;
      const now = performance.now(),
        dt = Math.min(0.15, (now - last) / 1000);
      last = now;
      speed += Math.min(1, dt * 6) * (throttle * 7.5 - speed);
      const r = get(),
        total = garageTrack(r, 0).total;
      s = T.MathUtils.clamp(s + speed * dt, 0, total);
      if (s === 0 || s === total) {
        speed = 0;
        set(0);
      }
      const q = garageTrack(r, s);
      const axle = (d: number) => garageTrack(r, s + d);
      const f = axle(1.3),
        b = axle(-1.3);
      const slope = Math.atan2(f.y - b.y, Math.max(0.01, Math.hypot(f.x - b.x, f.z - b.z)));
      body.position.set(q.x, q.y, -8 - r.depth / 2 + q.z);
      body.rotation.set(-slope, q.heading, 0, 'YXZ');
      camera.position.copy(body.position).add(eye.set(0, 1.66, -0.14).applyQuaternion(body.quaternion));
      const ahead = axle(throttle < 0 ? -3 : 3);
      const angle =
        Math.abs(ahead.z - q.z) + Math.abs(ahead.x - q.x) > 0.05
          ? Math.atan2(ahead.x - q.x, ahead.z - q.z)
          : q.heading;
      camera.lookAt(
        camera.position.x + Math.sin(angle),
        camera.position.y + (throttle < 0 ? -1 : 1) * Math.tan(slope) - 0.04,
        camera.position.z + Math.cos(angle),
      );
    },
  };
}
