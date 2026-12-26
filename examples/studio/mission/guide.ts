import { NavMesh, NavAgents, buildNavTile, navHeightfield, navColliders } from '../../../src/ai/navigation';
import type { CollisionWorld } from '../../../src/physics/collision';
import { person } from '../motion/actor';
import type { StoryGame } from './story';
import type { GuideSpot } from './journey';
import type { Object3D } from 'three';

type Point = { x: number; z: number };
type Height = (x: number, z: number) => number;
type Loaded = (x: number, z: number) => boolean;
const rules = { cell: 0.32, cells: 50 };

/** A rolling 32 m square. Leave actual holes where the game has no floor. */
export function navigation(ground: Height, loaded: Loaded, collision: CollisionWorld) {
  const mesh = new NavMesh(rules);
  const keep = new Map<string, [number, number]>();
  let window = '';
  function mount(tx: number, tz: number) {
    const x = tx * 16 + 8,
      z = tz * 16 + 8;
    const samples = Array.from({ length: 441 }, (_, i) => {
      const a = x + (i % 21) - 10,
        b = z + Math.floor(i / 21) - 10;
      return loaded(a, b) ? ground(a, b) : undefined;
    });
    const floor = navHeightfield(
      21,
      21,
      samples.map((y) => y ?? 0),
      [20, 20],
      [x, 0, z],
    );
    const indices: number[] = [];
    for (let i = 0; i < floor.indices.length; i += 3) {
      const a = floor.indices[i],
        b = floor.indices[i + 1],
        c = floor.indices[i + 2];
      if (samples[a] !== undefined && samples[b] !== undefined && samples[c] !== undefined) indices.push(a, b, c);
    }
    const walls = navColliders(collision.queryRadius(x, z, 16));
    mesh.mount(buildNavTile(rules, tx, tz, [{ vertices: floor.vertices, indices }, walls]));
  }
  function center(p: Point, force = false) {
    const a = Math.round(p.x / 16),
      b = Math.round(p.z / 16),
      key = a + ',' + b;
    if (window === key && !force) return;
    window = key;
    for (const [id, [u, v]] of keep)
      if (force || u < a - 1 || u > a || v < b - 1 || v > b) {
        mesh.unmount(u, v);
        keep.delete(id);
      }
    for (const x of [a - 1, a])
      for (const z of [b - 1, b]) {
        const id = x + ',' + z;
        if (!keep.has(id)) {
          mount(x, z);
          keep.set(id, [x, z]);
        }
      }
  }
  return { center, mesh };
}

export function escort(
  config: NonNullable<StoryGame['guide']>,
  scene: Object3D,
  ground: Height,
  loaded: Loaded,
  collision: CollisionWorld,
  player: Point,
  saved?: GuideSpot,
) {
  const actor = person(config.graph);
  const { body, model } = actor;
  model.name = config.name;
  body.groundAt = ground;
  const nav = navigation(ground, loaded, collision),
    agents = new NavAgents(nav.mesh);
  const start = saved ?? { x: player.x + 0.48, z: player.z - Math.min(2.45, config.wait - 0.32), yaw: 0 };
  let target: Point | undefined,
    shoulder: Point = { x: 0, z: 0 };
  const avoid = agents.avoid({ x: player.x, y: ground(player.x, player.z), z: player.z, radius: 0.4 });
  const agent = agents.add({ position: { x: start.x, y: ground(start.x, start.z), z: start.z }, speed: 2.2 });
  body.place({ ...start, y: agent.y });
  scene.add(model);
  let waiting = false,
    elapsed = 0;
  function step(dt: number, goal?: Point) {
    elapsed += dt;
    const dx = player.x - agent.x,
      dz = player.z - agent.z;
    const distance = Math.hypot(dx, dz);
    // Keep the player’s sight line clear as they pass or catch up.
    model.visible = distance > 0.68;
    Object.assign(avoid, { x: player.x, y: ground(player.x, player.z), z: player.z });
    if (goal && goal !== target) {
      target = goal;
      const x = goal.x - player.x,
        z = goal.z - player.z;
      const k = 0.7 / Math.max(0.01, Math.hypot(x, z));
      shoulder = { x: -z * k, z: x * k };
    }
    waiting = distance > config.wait - (waiting ? 0.55 : 0);
    // Do not outrun a slower player. When overtaken, catch up instead of waiting behind.
    const ahead = goal && (goal.x - agent.x) * dx + (goal.z - agent.z) * dz > 0;
    const hold = !goal || (waiting && !ahead);
    if (hold) agent.stop();
    else {
      const retry = elapsed >= 1 && agent.status === 'waiting';
      nav.center(agent, retry);
      if (retry) elapsed = 0;
      const side = loaded(goal.x + shoulder.x, goal.z + shoulder.z);
      const x = goal.x + (side ? shoulder.x : 0) - agent.x,
        z = goal.z + (side ? shoulder.z : 0) - agent.z,
        k = Math.min(1, 6 / Math.max(0.01, Math.hypot(x, z)));
      const tx = agent.x + x * k,
        tz = agent.z + z * k;
      agent.speed = ahead ? 5.5 : 2.2;
      agent.go({ x: tx, z: tz, y: ground(tx, tz) }, k < 1 ? 0.3 : 0.25);
    }
    if (!hold) agents.update(dt);
    const v = hold ? 0 : Math.hypot(agent.vx, agent.vz);
    const yaw = v > 0.05 ? Math.atan2(agent.vx, agent.vz) : Math.atan2(dx, dz);
    body.glide({ x: agent.x, z: agent.z, yaw }, dt);
    actor.set('speed', v);
    actor.step(dt);
    return hold ? 'waiting' : v > 0.05 ? 'walking' : agent.status;
  }
  step(1 / 60);
  return { step, spot: () => ({ x: body.x, z: body.z, yaw: body.yaw }), dispose: actor.dispose };
}
