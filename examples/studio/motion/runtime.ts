import { Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { span } from '../../../src/experimental/landscape';
import type { CollisionWorld } from '../../../src/physics/collision';
import type { Item } from '../shell/document';
import { dress, prepareUniforms } from '../guards/person';
import { person, restPerson } from './actor';
import { stance, seatHeight, type MotionFile } from './document';

/** How wide a character is, as a radius in metres. */
const WIDTH = 0.28;
type Point = { x: number; z: number };
type Spot = { x: number; y: number; z: number; yaw: number };
export function seats(items: Item[], object: (id: string) => Object3D | undefined) {
  const result: Spot[] = [];
  for (const part of items) {
    if (!part.seat) continue;
    const model = object(part.id);
    if (!model) continue;
    model.traverse((node) => {
      if (node.userData.fresnel_point?.name !== 'seat') return;
      const at = node.getWorldPosition(new Vector3()),
        dir = node.getWorldDirection(new Vector3());
      result.push({ x: at.x, y: at.y - seatHeight, z: at.z, yaw: Math.atan2(dir.x, dir.z) });
    });
  }
  return result;
}

/** E or the action button takes the last steps, aligns to the point, then asks the graph to sit. */
export function walker(file: MotionFile, from: Spot, places: Spot[], room: (to: Point) => Point = (to) => to) {
  const actor = person(file),
    { body } = actor;

  let mode: 'free' | 'approach' | 'align' | 'rest' | 'rise' = 'free',
    remaining = 0;
  let seat: Spot | undefined;
  const distance = (spot: Spot) => Math.hypot(spot.x - body.x, spot.z - body.z);
  const nearest = () =>
    places.reduce<Spot | undefined>((a, b) => (!a || distance(a) > distance(b) ? b : a), undefined);
  const sit =
    typeof file.params.seated === 'boolean' && file.layers[0].transitions.some((t) => 'seated' in t.when);
  const speed = typeof file.params.speed === 'number';
  body.groundAt = () => (mode === 'align' || mode === 'rest' || mode === 'rise' ? seat!.y : from.y);
  body.place(from);
  if (sit) actor.set('seated', false);
  if (speed) actor.set('speed', 0);
  actor.step(0);
  function action() {
    if (!sit) return '';
    if (mode === 'rest') return remaining > 0 ? 'Sitting…' : 'Get up';
    if (mode === 'rise') return 'Standing…';
    if (mode === 'align') return 'Turning…';
    if (mode === 'approach') return 'Stop walk';
    const place = nearest();
    return !place ? '' : distance(place) < 1.5 ? 'Sit down' : 'Walk to seat';
  }
  function align() {
    mode = 'align';
    remaining = 0.56;
    const { x, y, z, yaw } = seat!;
    body.glide({ x: x + Math.sin(yaw) * stance, y, z: z + Math.cos(yaw) * stance, yaw }, remaining);
  }
  function use() {
    if (!sit) return;
    if (mode === 'rest' && remaining <= 0) {
      mode = 'rise';
      remaining = 1.15;
      actor.set('seated', false);
    } else if (mode === 'approach') {
      mode = 'free';
      seat = undefined;
    } else if (mode === 'free') {
      seat = nearest();
      if (!seat) return;
      if (distance(seat) < 1.5) align();
      else mode = 'approach';
    }
  }
  const held = (keys: Set<string>, a: string, b: string) => Number(keys.has(a) || keys.has(b));
  function step(dt: number, keys: Set<string>) {
    let pace = 0;
    remaining = Math.max(0, remaining - dt);
    if (mode === 'align' && !remaining) {
      mode = 'rest';
      remaining = 1.12;
      body.feet = false;
      actor.set('seated', true);
    } else if (mode === 'rise' && !remaining) {
      mode = 'free';
      seat = undefined;
      body.feet = true;
    }
    if (mode === 'free') {
      const turn = held(keys, 'ArrowLeft', 'KeyA') - held(keys, 'ArrowRight', 'KeyD');
      body.yaw += turn * dt * 2.2;
      if (keys.has('KeyW')) {
        pace = keys.has('ShiftLeft') ? 5.5 : 1.6;
        // The motion carries the character. Where something is in the way, its place is given instead.
        const to = { x: body.x + Math.sin(body.yaw) * pace * dt, z: body.z + Math.cos(body.yaw) * pace * dt },
          free = room(to);
        if (Math.hypot(free.x - to.x, free.z - to.z) > 1e-4) body.glide({ ...free, yaw: body.yaw }, dt);
      }
      if (keys.has('KeyS')) {
        // Backsteps have no forward root motion.
        body.glide(
          { ...room({ x: body.x - Math.sin(body.yaw) * dt, z: body.z - Math.cos(body.yaw) * dt }), yaw: body.yaw },
          dt,
        );
        pace = 0.95;
      }
    }
    if (mode === 'approach') {
      const x = seat!.x + Math.sin(seat!.yaw) * 0.52 - body.x,
        z = seat!.z + Math.cos(seat!.yaw) * 0.52 - body.z;
      if (Math.hypot(x, z) < 0.15) align();
      else {
        body.yaw = Math.atan2(x, z);
        pace = 1.6;
        // Match the path speed even with a borrowed walk that has no root travel.
        const fraction = Math.min(1, (pace * dt) / Math.hypot(x, z));
        body.glide({ ...room({ x: body.x + x * fraction, z: body.z + z * fraction }), yaw: body.yaw }, dt);
      }
    }
    if (speed) actor.set('speed', pace);
    actor.step(dt);
  }
  return {
    ...actor,
    step,
    use,
    action,
    get mode() {
      return mode;
    },
  };
}

export const cast = {
  dress,
  prepareUniforms,
  rest: restPerson,
  play(
    items: Item[],
    object: (id: string) => Object3D | undefined,
    scene: Object3D,
    camera: PerspectiveCamera,
    collision?: CollisionWorld,
  ) {
    const people = items.filter((n) => n.person);
    if (!people.length) return;
    const spots = seats(items, object);
    const team = people.map((n) => {
      const node = object(n.id)!;
      const pos = node.getWorldPosition(new Vector3()),
        dir = node.getWorldDirection(new Vector3());
      // Inside the ground of the scene, unless it was placed outside, and not through what blocks a player.
      const edge = (start: number) => Math.max(span / 2 - WIDTH, Math.abs(start)),
        [ex, ez] = [edge(pos.x), edge(pos.z)];
      const room = ({ x, z }: Point) => {
        const at = collision?.resolveCircle(x, z, WIDTH) ?? { x, z };
        return { x: Math.max(-ex, Math.min(ex, at.x)), z: Math.max(-ez, Math.min(ez, at.z)) };
      };
      const actor = walker(n.person!, { x: pos.x, y: pos.y, z: pos.z, yaw: Math.atan2(dir.x, dir.z) }, spots, room);
      scene.add(actor.model);
      return actor;
    });
    const lead = team[0],
      empty = new Set<string>();
    const control = document.createElement('button');
    control.type = 'button';
    control.style.cssText =
      'position:absolute;z-index:5;right:max(14px,env(safe-area-inset-right));bottom:calc(100px + env(safe-area-inset-bottom));background:#0c252ced;color:#a5ffe9;border:1px solid #7edbc9;padding:10px 16px;border-radius:24px;min-height:44px;font:600 15px system-ui;white-space:nowrap';
    control.onclick = lead.use;
    (document.getElementById('pad')?.parentElement ?? document.body).append(control);
    const offset = new Vector3(),
      target = new Vector3();
    let first = true,
      paused = false;
    function step(keys: Set<string>) {
      for (const person of team) person.step(1 / 60, person === lead ? keys : empty);
      const label = lead.action();
      if (control.textContent !== label) control.textContent = label;
      control.hidden = !label || paused;
      control.disabled = label.endsWith('…');
      const b = lead.body,
        side = lead.mode === 'free' || lead.mode === 'approach' ? 0 : 1;
      const angle = b.yaw + side * 2.35;
      const r = camera.aspect < 0.8 ? 3.7 : 3.05;
      offset.set(-Math.sin(angle) * r, side ? 1.34 : 1.79, -Math.cos(angle) * r);
      target.set(b.x, b.y, b.z);
      camera.position.lerp(offset.add(target), first ? 1 : 0.085);
      camera.lookAt(b.x, b.y + (side ? 0.83 : 0.99), b.z);
      first = false;
    }
    step(empty);
    return {
      step,
      body: lead.body,
      use: lead.use,
      pause(value: boolean) {
        paused = value;
        control.hidden = value || !lead.action();
      },
      dispose() {
        control.remove();
        for (const person of team) person.dispose();
      },
    };
  },
};
