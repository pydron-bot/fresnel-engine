# Navigation and behaviour

A floor to walk on that is built from your level, people who find their way over it, see, hear, remember, hide, and a tree that decides what they do next. Everything runs without a renderer, in fixed steps, and gives the same result for the same calls.

It is in `fresnel-engine/experimental`, so names may still change between releases. The games don't use it: Curbside's traffic, sidewalks and police keep their own code.

## Use it

```ts
import { CollisionWorld } from 'fresnel-engine';
import {
  behaviors, BehaviorTree, buildNavTile, senseClearLine, NavAgents, navColliders,
  navHeightfield, NavMesh, Senses,
} from 'fresnel-engine/experimental';

const world = new CollisionWorld();
world.addBox('house', 24, -6, 32, 2, 'solid', 5, 0);

// The floor, tile by tile. What a tile covers: x × 16 m to (x + 1) × 16 m.
const ground = navHeightfield(2, 2, [0, 0, 0, 0], [120, 120]);
const mesh = new NavMesh();
const solid = navColliders(world.queryRadius(0, 0, 200));
for (const x of [0, 1, 2])
  for (const z of [-1, 0]) mesh.mount(buildNavTile({}, x, z, [ground, solid]));

const agents = new NavAgents(mesh);
const senses = new Senses(senseClearLine(world));
const officer = agents.add({ position: { x: 1, y: 0, z: 1 }, speed: 4 });
const eyes = senses.watcher('officer', { memory: 8 });
const runner = senses.target('runner');

const b = behaviors<{ target: string }>();
const tree = new BehaviorTree(
  b.select(
    'duty',
    b.when(
      'sees the runner',
      () => !!eyes.recall('runner')?.seen,
      b.act('chase', {
        run: () => (officer.go(eyes.recall('runner')!, 1), 'running'),
        stop: () => officer.stop(),
      }),
    ),
    b.when(
      'remembers the runner',
      () => !!eyes.recall('runner'),
      b.act('go where he was last seen', () => {
        officer.go(eyes.recall('runner')!);
        return 'running';
      }),
    ),
    b.act('patrol', () => 'running'),
  ),
  { target: 'runner' },
);

export function frame(dt: number, x: number, z: number): void {
  Object.assign(runner, { x, z });
  Object.assign(eyes, { x: officer.x, y: officer.y, z: officer.z });
  if (officer.vx || officer.vz) Object.assign(eyes, { faceX: officer.vx, faceZ: officer.vz });
  senses.update(dt);
  tree.tick(dt);
  agents.update(dt);
  const { decision, why } = tree.inspect();
  console.info(decision, why, officer.route, eyes.recall('runner'));
}
```

A test plays this chase [over a tile border until the officer loses the runner behind the house](../../tests/navigation.test.ts), and reads the target, the route, the decision and its reasons on the way.

## The floor

| Need | Use |
|---|---|
| Build from a level | `buildNavTile(settings, x, z, geometry)` with triangles, `navHeightfield` or `navColliders`. Counter-clockwise from above is floor. Several levels over each other are fine. |
| Fit it to your people | `radius`, `height`, `climb` and `slope` in the settings. One mesh serves everybody up to that size. |
| Load and unload | `mount` and `unmount` at any time, for example from [`TileStream`](streaming.md). A tile is plain data: build it in a worker, or ahead of time and store it. It needs all geometry up to `navMargin(settings)` beyond its edge. |
| Something parks or closes | `block(collider)` and `unblock(id)`. A tile is cut anew by the next `refresh`, which agents call. |
| Ask | `nearest`, `at`, `walk`, `slide`, `clear`, and `findNavPath` for a whole way at once |

## The people

`NavAgents` finds ways for everybody, `search` doors a tick shared by all, and walks them round each other. `go` may be called every tick with a goal that moves. `status` is one of `idle`, `searching`, `walking`, `waiting` and `arrived`, `why` says it in words, and `route` holds the corners ahead. Give what drives through, or the player, to `avoid`.

If no way leads to the goal they go as near as they can and wait. They look again when the floor changes.

`Senses` tries `rays` lines of sight an update and takes turns, so more watchers don't cost more, they only notice later. A memory has a place, a speed, an age and how it came about: seen, heard or told. `noise` carries half as far through walls. `senseClearLine` looks through a `CollisionWorld`. For anything else, such as hills, pass a function that says whether two points see each other.

`findCover` looks along walls, drops and parked cars for the nearest place that nobody on a list can see. `CoverSearch` does the same a few places a frame.

## Trees

`select` takes the first child that doesn't fail and asks the more important ones again every tick. `sequence` goes on where it was. There are `together`, `when`, `check`, `act`, `wait`, `not`, `optional`, `repeat`, `within` and `cooldown`. An `act` may have a `start`, a `stop` and a memory with a type. `stop` is called however it ends, and before what takes its place starts.

`inspect` gives the decision, the names down to it and the reasons: `['sees the runner: no', 'remembers the runner: yes']`. `save` and `restore` go on in the middle of an act without starting it again.

## Save and repeat

`NavAgents`, `Senses` and `BehaviorTree` have `save` and `restore`, all plain JSON. Mount the same tiles and block the same things first. A test saves in the middle of searches, restores in another world and compares the walks to the last bit.

Work is limited by counting doors, tiles, rays and places, never by the clock, because a clock would make every run different.

## Cost

`npm run bench:navigation`, in ms, on an Intel i5-8500T that other jobs share, Node 24. Not a phone. The area is 64 × 64 m with 60 houses and pillars and cells of 20 cm.

| | Mean | 95th percentile |
|---|---|---|
| Build a tile of 16 m | 13 | 20 |
| Mount one | 3.5 | 6 |
| Park a car | 1.8 | 4 |
| Find a way | 0.9 | 5 |
| A tick of 20 agents | 0.7 | 1.0 |
| A tick of 200 agents | 2.5 | 3.4 |
| 50 watchers and 20 targets | 0.14 | 0.2 |

Mount one tile a frame, and build them in a worker. The code is 18 KB (gzip).

## Limits

- An opening is always found if it is two agent radii and two cells wide (1 m with the defaults). Narrower ones depend on how they lie to the cells.
- People can come closer to a wall than their radius, by half a cell.
- Ways are the shortest through the rectangles they lead through. Round two walls, where the shortest is known, they are within 3 % of it.
- Somebody who stands still in a passage one person wide blocks it. The others say so in `why`; nobody is pushed aside.
- No ladders, jumps or doors that people open themselves.
- Repeating to the bit was checked on one machine. Heights and slopes use only operations browsers round alike, but the colliders' own rays use `Math.hypot`.
- [`tileRoute`](../../src/experimental/panel.ts) and `CrowdNavigation` stay for what they were made for: hand-drawn rooms with gates, and small level squares.
