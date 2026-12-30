import * as T from 'three/webgpu';
import { promenade, type Doorway } from './doorway';
import { datum } from './landscape';
import { interior } from '../room-study/interior';
import { roomFloor, windowLight } from '../room-study/shell';

export function openRooms(scene: T.Scene, doors: Doorway[], phone: boolean) {
  windowLight(scene);
  return doors.map((d) => {
    const room = interior(d.plan, phone, 'town');
    const floor = roomFloor();
    floor.paint(d.plan);
    room.group.add(floor.surface);
    room.group.position.set(d.origin.x, d.lot.y - datum + 0.052, -d.origin.z);
    room.group.rotation.y = d.lot.turn;
    scene.add(room.group);
    return { door: d, group: room.group };
  });
}

export function walk(
  doors: Doorway[],
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  height: (x: number, z: number) => number,
  request: () => void,
) {
  const route = promenade(doors);
  const state = document.querySelector<HTMLElement>('#walk-state')!;
  const held = new Map<string, string>();
  let pos = { x: 0, z: 0 },
    yaw = 0,
    pitch = 0,
    active = false,
    frame = 0,
    last = 0;
  function pose() {
    const inside = route.at(pos);
    const label = inside?.name ?? 'Main Street';
    if (state.textContent !== label) state.textContent = label;
    camera.position.set(pos.x, height(pos.x, pos.z) + 1.63, -pos.z);
    camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    request();
  }
  function tick(time: number) {
    frame = 0;
    if (!active || !held.size) return;
    const dt = Math.min(0.1, (time - last) / 1000);
    last = time;
    const has = (k: string) => Number([...held.values()].includes(k));
    yaw += (has('right') - has('left')) * 1.45 * dt;
    const distance = (has('up') - has('down')) * 3.6 * dt;
    route.move(pos, Math.sin(yaw) * distance, Math.cos(yaw) * distance);
    pose();
    frame = requestAnimationFrame(tick);
  }
  function hold(id: string, command: string) {
    if (!active) return;
    held.set(id, command);
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  const key: Record<string, string> = {
    w: 'up',
    s: 'down',
    a: 'left',
    d: 'right',
    arrowup: 'up',
    arrowdown: 'down',
    arrowleft: 'left',
    arrowright: 'right',
  };
  window.addEventListener('keydown', (e) => {
    if (!active || e.altKey || e.metaKey || e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (key[k]) {
      e.preventDefault();
      hold(k, key[k]);
    }
    if (k === 'escape') document.querySelector<HTMLButtonElement>('[data-place=main]')!.click();
  });
  window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => held.clear());
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-move]')) {
    button.onpointerdown = (e) => {
      button.setPointerCapture(e.pointerId);
      hold(String(e.pointerId), button.dataset.move!);
    };
    button.onlostpointercapture =
      button.onpointerup =
      button.onpointercancel =
        (e) => held.delete(String(e.pointerId));
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (!active) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const h = yaw,
      v = pitch;
    canvas.setPointerCapture(id);
    canvas.onpointermove = (e) => {
      if (!active || e.pointerId !== id) return;
      yaw = h - (e.clientX - x) * 0.005;
      pitch = T.MathUtils.clamp(v + (e.clientY - y) * 0.004, -1.15, 1.15);
      pose();
    };
    canvas.onlostpointercapture = () => (canvas.onpointermove = null);
  });
  return function enter(name: string) {
    const door = doors.find((d) => d.kind === name);
    active = Boolean(door);
    held.clear();
    document.body.classList.toggle('walking', active);
    if (door) {
      pos = { ...door.start };
      yaw = -door.lot.turn;
      pitch = 0;
      camera.near = 0.04;
      camera.fov = innerWidth < innerHeight ? 82 : 68;
      camera.updateProjectionMatrix();
      pose();
    } else camera.near = 0.2;
  };
}
