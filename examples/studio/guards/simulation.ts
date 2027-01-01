import {
  BehaviorTree,
  behaviors,
  NavAgents,
  NavMesh,
  buildNavTile,
  navHeightfield,
  navColliders,
  senseClearLine,
  Senses,
  type NavPoint,
} from '../../../src/ai/navigation';
import type { CollisionWorld } from '../../../src/physics/collision';
import { collisionScene } from '../../../src/experimental/hierarchy';
import type { Item } from '../shell/document';

export interface Guard {
  uniform?: import('./styles').GuardStyle;
  patrol: [number, number][];
  sight: number;
  angle: number;
  hearing: number;
  memory: number;
  speed: number;
  notice: 'chase' | 'watch';
  lost: 'search' | 'return';
  catch: 'reset' | 'signal';
}
const dt = 1 / 60;
export const home = (item: Item) => ({ x: item.position[0], y: -0.5, z: item.position[2] });
export function stops(item: Item) {
  const p = home(item);
  return [p, ...item.guard!.patrol.map(([dx, dz]) => ({ x: p.x + dx, y: p.y, z: p.z + dz }))];
}

export function checkGuards(items: Item[]) {
  const guards = items.filter((n) => n.guard);
  if (!guards.length) return;
  if (guards.length > 64) throw Error('Use up to 64 guards per scene.');
  if (items.some((n) => n.drive || n.person))
    throw Error('Guards need a walking scene. Remove Vehicle or Character before Play.');
  for (const g of guards) {
    if (g.parent !== null || g.barrier || g.platform) throw Error('Put Guard on a separate top-level object.');
    if (stops(g).some((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) > 19.5))
      throw Error('Keep ' + g.name + ' and all patrol stops within 19.5 m of the center on each axis.');
  }
}
/** What solid thing stands on this patrol stop, if one does. */
export function coverAt(items: Item[], x: number, z: number) {
  const { world } = collisionScene({ version: 1, nodes: items });
  const id = world.queryRadius(x, z, 0).find((c) => (c.baseY ?? -0.5) < 0.5)?.id;
  const cover = items.find((n) => n.id === id);
  return cover && (items.find((n) => n.id === cover.visualOf) ?? cover);
}
const distance = (a: NavPoint, b: NavPoint) => Math.hypot(a.x - b.x, a.z - b.z);
export function simulation(items: Item[], collision: CollisionWorld) {
  checkGuards(items);
  const rules = { cell: 0.32, cells: 50 };
  const floor = navHeightfield(2, 2, [-0.5, -0.5, -0.5, -0.5], [40, 40]);
  const mesh = new NavMesh(rules);
  // Gates lift during play. Keep them out of the permanent floor bake.
  const gates = new Set(items.filter(n => n.opensAt && collision.get(n.id)).map(n => n.id));
  const obstacles = navColliders(collision.queryRadius(0, 0, 40).filter(c => !gates.has(c.id)));
  for (let x = -2; x < 2; x++)
    for (let z = -2; z < 2; z++) mesh.mount(buildNavTile(rules, x, z, [floor, obstacles]));
  for (const id of gates) mesh.block(collision.get(id)!);
  if (gates.size) mesh.refresh();
  const agents = new NavAgents(mesh),
    clear = senseClearLine(collision);
  const senses = new Senses(clear, { rays: 256 });
  const target = senses.target('player');
  let previous: NavPoint | undefined,
    stepLength = 0,
    grace = 0;
  const guards = items
    .filter((n) => n.guard)
    .map((item, index) => {
      const config = item.guard!,
        points = stops(item),
        start = points[0];
      const agent = agents.add({ position: start, speed: config.speed });
      const eyes = senses.watcher('guard-' + index, {
        range: config.sight,
        close: Math.min(config.sight, 1),
        fov: config.angle,
        hearing: config.hearing,
        memory: config.memory,
      });
      const [, y, , w] = item.rotation;
      const angle = 2 * Math.atan2(y, w);
      const state = {
        item,
        agent,
        eyes,
        angle,
        seen: false,
        waypoint: points.length > 1 ? 1 : 0,
        destination: start,
        target: 'Home',
        returning: false,
        caught: false,
      };
      const move = (goal: NavPoint, label: string, speed = config.speed) => {
        state.destination = { x: goal.x, y: -0.5, z: goal.z };
        state.target = label;
        agent.speed = speed;
        agent.go(state.destination, 0.16);
      };
      /** At this stop, or as near to it as the way goes when it lies in or behind something solid. */
      const reached = (stop: NavPoint) =>
        distance(agent, stop) < 0.25 ||
        (agent.goal?.x === stop.x &&
          agent.goal.z === stop.z &&
          (agent.status === 'arrived' ||
            (agent.status === 'waiting' && agent.why === 'no way leads there; this is as near as it gets')));
      const recall = () => eyes.recall(target.id);
      const b = behaviors<null>();
      const tree = new BehaviorTree(
        b.select(
          'Watch',
          b.when(
            'within reach',
            () =>
              state.seen &&
              distance(agent, target) < 0.95 &&
              Math.abs(agent.y - target.y) < 1.2 &&
              clear(agent.x, agent.y + 1, agent.z, target.x, target.y + 1, target.z),
            b.act('Caught', () => {
              state.caught = true;
              state.returning = true;
              state.target = 'Player';
              agent.stop();
              return 'running';
            }),
          ),
          b.when(
            'in sight',
            () => state.seen,
            b.act(config.notice === 'chase' ? 'Chase' : 'Watch', () => {
              state.returning = true;
              if (config.notice === 'chase') move(target, 'Player', Math.max(3, config.speed * 1.7));
              else {
                agent.stop();
                state.target = 'Player';
                state.angle = Math.atan2(target.x - agent.x, target.z - agent.z);
              }
              return 'running';
            }),
          ),
          b.when(
            'heard footsteps',
            () => recall()?.by === 'sound',
            b.act('Investigate', () => {
              state.returning = true;
              move(recall()!, 'Footsteps');
              return 'running';
            }),
          ),
          b.when(
            'last seen',
            () => config.lost === 'search' && !!recall(),
            b.act('Search', () => {
              move(recall()!, 'Last sighting');
              return 'running';
            }),
          ),
          b.when(
            'away from patrol',
            () => state.returning,
            b.act('Return', () => {
              move(start, 'Home');
              if (reached(start)) {
                state.returning = false;
                state.angle = angle;
                state.waypoint = points.length > 1 ? 1 : 0;
              }
              return 'running';
            }),
          ),
          b.act('Patrol', () => {
            if (points.length > 1 && reached(points[state.waypoint]))
              state.waypoint = (state.waypoint + 1) % points.length;
            move(points[state.waypoint], state.waypoint ? 'Stop ' + state.waypoint : 'Home');
            return 'running';
          }),
        ),
        null,
      );
      return {
        state,
        tree,
        inspect: () => {
          const { decision, why } = tree.inspect();
          return { decision, why, target: state.target, route: agent.route, reason: agent.why, seen: state.seen };
        },
      };
    });
  const byId = new Map(guards.map((g) => [g.state.item.id, g.state]));
  return {
    guards,
    sees: (id: string) => byId.get(id)?.seen ?? false,
    step(player: NavPoint) {
      for (const id of gates) if (!collision.get(id)) {
        mesh.unblock(id);
        gates.delete(id);
      }
      const travelled = previous ? distance(previous, player) : 0;
      previous = { x: player.x, y: player.y, z: player.z };
      Object.assign(target, previous);
      if (travelled < 1 && grace === 0) stepLength += travelled;
      if (stepLength > 0.65) {
        senses.noise(target.id, previous, 1);
        stepLength = 0;
      }
      for (const { state: s } of guards)
        Object.assign(s.eyes, {
          x: s.agent.x,
          y: s.agent.y,
          z: s.agent.z,
          faceX: Math.sin(s.angle),
          faceZ: Math.cos(s.angle),
        });
      senses.update(dt);
      grace = Math.max(0, grace - dt);
      let caught: Guard['catch'] | undefined;
      for (const { state: s, tree } of guards) {
        const memory = s.eyes.recall(target.id);
        if (
          grace > 0 ||
          (s.item.guard!.sight === 0 && memory?.seen) ||
          (s.item.guard!.hearing === 0 && memory?.by === 'sound')
        )
          s.eyes.forget(target.id);
        s.seen = !!s.eyes.recall(target.id)?.seen;
        s.caught = false;
        tree.tick(dt);
        if (s.caught && caught !== 'reset') caught = s.item.guard!.catch;
      }
      if (caught) {
        grace = 2;
        stepLength = 0;
        previous = undefined;
      }
      agents.update(dt);
      for (const { state: s } of guards)
        if (Math.hypot(s.agent.vx, s.agent.vz) > 0.02) s.angle = Math.atan2(s.agent.vx, s.agent.vz);
      return caught;
    },
  };
}
