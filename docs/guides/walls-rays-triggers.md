# Walls, rays and triggers

`CollisionWorld` knows where things stand. It stops a walker at a wall, says what a ray hits first, and lists what is near a place. This page builds a courtyard with a door, a plate that opens it, and a searchlight to hide from.

In [the courtyard](../../examples/courtyard/index.html), tap where you want to walk, or use the keys. The code below is the example's own, and a [test](../../tests/docsCourtyard.test.ts) plays it.

## What it is

Imagine the map from above. A house is a rectangle, a tree is a circle, a parked car is a rectangle at an angle. Each has a height as well, for rays. That is all: there is no gravity, no pushing and no mesh. It is quick because each question looks only at the squares of the map nearby.

It has no picture. You draw a wall with three.js, then tell the world where it stands.

## Put up walls

```ts file=examples/courtyard/rules.ts#build
import { CollisionWorld, type Collider } from 'fresnel-engine';

export const walls = new CollisionWorld(); // what stops you
export const zones = new CollisionWorld(); // what only notices you

// Name, middle (x, z), width, depth, tag, height, and how high its foot is.
walls.addBoxCenter('north', 0, -6, 16.4, 0.4, 'wall', 3, 0);
walls.addBoxCenter('south', 0, 6, 16.4, 0.4, 'wall', 3, 0);
walls.addBoxCenter('west', -8, 0, 0.4, 12, 'wall', 3, 0);
walls.addBoxCenter('east', 8, 0, 0.4, 12, 'wall', 3, 0);
walls.addBoxCenter('middle left', -3, 0, 10, 0.4, 'wall', 3, 0);
walls.addBoxCenter('middle right', 6.5, 0, 3, 0.4, 'wall', 3, 0);
// Round things have a radius. An oriented box also takes an angle.
walls.addCircle('pillar', 0, -3, 0.7, 'wall', 3, 0);
walls.addOrientedBox('crate', -3.5, -2.2, 2.4, 1, 0.5, 'crate', 1, 0);

zones.addCircle('plate', 5.5, 4, 1);
zones.addCircle('goal', -6, -4, 1.2);
```

- **The name** finds it again, so it must be unique.
- **The tag** is a word of your own. A question can ask for some tags only.
- **The height and the foot** matter to rays. Always give both. Without a foot, `raycast3D` takes everything for at least 12 m high.

There are two worlds here on purpose. `CharacterActor` and `VehicleActor` stop at what is in the world you hand them. A trigger in there would be a wall. Only the tag `ped-only` is special: it stops people and lets cars through.

## Walk

```ts file=examples/courtyard/rules.ts#walk
export interface Place {
  x: number;
  z: number;
}
const RADIUS = 0.4; // of the one who walks, in meters

/** As far as the walls allow, and along them. Returns what it touched. */
export function walk(who: Place, dx: number, dz: number): string | null {
  const { x, z } = who;
  const to = walls.resolveSweptCircle(x, z, x + dx, z + dz, RADIUS);
  who.x = to.x;
  who.z = to.z;
  return to.hitId;
}
```

You say where you would like to go. You get back where you can go. Someone who walks at a wall at an angle slides along it.

The engine's own actors do this for you, as in [the walk of Night Round](../start/first-game/2-walk.md#walls). Hand them the world as the last argument:

```ts with=scene
import { CollisionWorld } from 'fresnel-engine';
import { CharacterActor } from 'fresnel-engine/characters';

const walls = new CollisionWorld();
const hero = new CharacterActor(scene, heightAt, new THREE.Vector3());
hero.update(dt, time, {
  moveX: 0, moveY: 1, cameraYaw: 0, sprint: false, jump: false,
}, walls);
```

**Heights do not count here.** You cannot walk over a low crate or under a bridge. Leave a crate out of the walls when you want to step on it, and give the ground its height there with `heightAt`.

**Very long moves get through.** One call splits a move into eight parts at most. With a radius of 0.4 m, up to 2 m in one step is safe. That is 120 m a second at 60 steps, so walkers and cars are fine and bullets are not. Use a ray for those.

## Move a wall

Nothing moves by itself. Add it again under the same name, in the fixed step:

```ts file=examples/courtyard/rules.ts#door
let open = 0; // 0 is shut, 1 is open

/** The same name again at another place: the old door is gone. */
export function moveDoor(dt: number, wanted: boolean): number {
  open = Math.min(1, Math.max(0, open + (wanted ? dt : -dt)));
  walls.addBoxCenter('door', 3.5 + open * 2.9, 0, 3, 0.3, 'door', 3, 0);
  return open;
}
```

If the door shuts on someone, their next `walk` pushes them out beside it. To take a thing away use `walls.remove('door')`.

## Triggers

A trigger tells you that someone came in. There is no event for it: you ask who is there in each step, and remember the last answer. For a few round places a distance is enough: that is how [the beacons of Night Round](../start/first-game/3-goal.md#beacons) are lit.

```ts file=examples/courtyard/rules.ts#zones
const inside = new Set<string>();
const found: Collider[] = []; // filled again each time

type Tell = (id: string) => void;

/** Says once that you came in, and once that you went out. */
export function notice(who: Place, came: Tell, went: Tell): void {
  zones.queryRadius(who.x, who.z, RADIUS, undefined, found);
  for (const id of inside) {
    if (found.some((zone) => zone.id === id)) continue;
    inside.delete(id);
    went(id);
  }
  for (const { id } of found) {
    if (inside.has(id)) continue;
    inside.add(id);
    came(id);
  }
}
```

Call it once per step for each person who can set something off:

```ts in=examples/courtyard
import { notice } from './rules';

const you = { x: 0, z: 0 };
let doorWanted = false;
notice(
  you,
  (id) => { if (id === 'plate') doorWanted = true; },
  (id) => { if (id === 'plate') doorWanted = false; },
);
```

`queryRadius` measures from the edge of the zone, so a foot on the plate is enough. For the middle of the body, ask with a radius of 0.

This `notice` remembers one person. For several, keep one `Set` each.

## Rays

```ts file=examples/courtyard/rules.ts#light
export const LAMP = { x: 6.4, z: -4.6, height: 2.4 };
// Meters, and radians to each side.
export const BEAM = { length: 18, half: 0.16 };

/** How far the light gets in a direction before something stops it. */
export function reach(dx: number, dz: number): number {
  const solid = ['wall', 'door'];
  const hit = walls.raycast(LAMP.x, LAMP.z, dx, dz, BEAM.length, solid);
  return hit ? hit.dist : BEAM.length;
}

/** Are you near, in the beam, and is nothing between? */
export function shinesOn(who: Place, angle: number): boolean {
  const dx = who.x - LAMP.x, dz = who.z - LAMP.z;
  const far = Math.hypot(dx, dz);
  if (far > BEAM.length) return false;
  const beamX = Math.cos(angle), beamZ = Math.sin(angle);
  if (dx * beamX + dz * beamZ < far * Math.cos(BEAM.half)) return false;
  return !walls.blocks(LAMP.x, LAMP.height, LAMP.z, who.x, 1.5, who.z);
}
```

There are three questions, from the cheapest to the most exact:

| Ask | You get |
| --- | --- |
| `blocks(ax, ay, az, bx, by, bz, tags, minHeight)` | Only yes or no: does something stand between two points? It makes no objects, so ask as often as you like. For sight and for muffled sound. |
| `raycast(x, z, dx, dz, far, tags)` | The first thing on the flat map, whatever its height. For a robot's feelers. |
| `raycast3D(x, y, z, dx, dy, dz, far, tags)` | The first thing in space, tops included. For shots, which may pass over a low wall. |

Both rays return `null` or a hit with `dist`, `x`, `z`, the direction the surface faces, `hitId` and `hitTag`.

- **A ray that starts inside a thing hits it at once,** at distance 0. Keep the shooter's own body out of the world, or filter by tag.
- **Hills do not stop rays.** The ground is not in this world. Compare the ray with `heightAt` yourself. In `fresnel-engine/combat`, `stepProjectile` lands a rocket on the ground, but `resolveHitscan` knows only walls and people.

## See what you built

Walls you cannot see are hard to find when they are wrong. The example builds its picture from the colliders themselves: `walls.get(id)` returns the numbers you put in. Do the same with a wireframe over your own models.

## What it costs

A question looks at the squares it touches, not at the whole map. A square is 16 m wide unless you say otherwise: `new CollisionWorld(8)` suits a town full of small things. Nobody has timed it for this page, so measure your own map.

Each call makes a small result object. In code that runs hundreds of times a step, hand in an object to fill again, as `found` is above.

## When to take rigid bodies instead

Take [rigid bodies](../roadmap/physics-world.md) when things must fall, roll, stack, hang on a hinge, or push each other. They also have bodies that move by themselves, real trigger events and slopes to climb. They are experimental, and cost more.

You can use both. Many games need nothing but walls and rays for everybody who walks and drives, with rigid bodies for a few crates.

## Limits

- One floor. Two rooms above each other need two worlds, and you choose by height.
- Boxes and circles only. Build an L from two boxes, and a curved wall from several.
- `VehicleActor` takes your car for a circle with a radius of 1.32 m. Its corners can stick into a wall.
