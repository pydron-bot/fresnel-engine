# Physics world

One interface for rigid bodies, joints, casts, sensors, water and a walking character, with two solvers behind it: the engine's own, and [Rapier](https://rapier.rs) for games that install it. Try both in the [physics playground](https://deeek.org/fresnel-engine/features/physics/index.html), or run `npm run dev` and open `/features/physics/`.

It is in `fresnel-engine/experimental`, so names may still change between releases. Curbside, TETHER, Storm Rescue and the DMS keep their own simulations: their recorded runs have to stay the same to the last bit.

## Use it

```ts
import {
  createPhysicsWorld, createPhysicsDebugView,
} from 'fresnel-engine/experimental';
import { Mesh, Scene } from 'three/webgpu';

const scene = new Scene(), mesh = new Mesh();
const world = createPhysicsWorld();
world.addBody({
  kind: 'static',
  shape: { kind: 'box', size: [40, 1, 40] }, position: [0, -0.5, 0],
});
const crate = world.addBody({
  shape: { kind: 'box', size: [1, 1, 1] }, position: [0, 4, 0], density: 300,
});

// A door on a post, with a motor that closes it.
const post = world.addBody({
  kind: 'static',
  shape: { kind: 'box', size: [0.2, 2.4, 0.2] }, position: [5, 1.2, 0],
});
const door = world.addBody({
  shape: { kind: 'box', size: [1, 2, 0.1] }, position: [5.7, 1.1, 0],
});
world.addJoint({
  kind: 'hinge', a: post, b: door, anchor: [5.15, 1.1, 0], axis: [0, 1, 0],
  limits: [-1.6, 1.6],
  motor: { target: 0, stiffness: 40, damping: 12, force: 60 },
});

// Someone who walks, and a gate that notices.
const walker = world.addCharacter({ position: [3, 0, 0] });
const gate = world.addBody({
  kind: 'static', sensor: true, shape: { kind: 'box', size: [2, 2, 1] },
  position: [0, 1, 5],
});
world.on('enter', (e) => {
  if (e.sensor === gate && e.other === walker.body) console.info('through');
});

const debug = createPhysicsDebugView(world);
scene.add(debug.object);

export function frame(dt: number): void {
  walker.walk(0, 3);
  world.step(dt); // whole fixed steps; the rest waits for the next frame
  // Where to draw it: between the last two steps.
  world.pose(crate, mesh.position, mesh.quaternion);
  debug.update();
}
```

Rapier is an optional dependency. The engine never imports it, so only a game that asks for it downloads it:

```sh
npm install @dimforge/rapier3d-deterministic-compat@0.21
```

```ts
import { createRapierWorld } from 'fresnel-engine/experimental';

const rapier = import('@dimforge/rapier3d-deterministic-compat');
const world = await createRapierWorld(rapier);
// Its memory is outside JavaScript's: nothing frees it for you.
world.dispose();
```

| Need | Use |
|---|---|
| Bodies | `addBody` with `kind` static, kinematic or dynamic. Shapes: box, sphere, capsule, convex hull, height field, triangle mesh, each with an offset and rotation; a list makes a compound. Height fields and meshes can't be dynamic. |
| Moving platforms | A kinematic body and `moveTo` in the `before` event. It carries what stands on it, characters too. |
| Joints | `fixed`, `ball` (with a `hold` that acts like a muscle), `hinge` and `slider` (limits and a motor for speed or position), `spring` |
| Thin walls and bullets | `continuous: true` on the fast body, or on one that nothing may pass through |
| Who touches whom | `layer` (0 to 15) and `mask` (`layerMask(0, 3)`). Both sides must agree. |
| Sensors | `sensor: true` on any kind of body. A dynamic one joined to a car goes where the car goes. |
| Events | `enter` and `exit` of a sensor, `hit` for bodies with a `hitImpulse`, `before` and `after` each fixed step. They come during `step`, in the same order every time. Bodies may be added and removed inside them. |
| Questions | `raycast`, `raycastAll`, `castShape`, `overlap`, `inside`, `contacts` |
| Water | `setWater({ heightAt })`: any height function, such as a `HullWater`. `flowAt` adds a current. |
| A character | `addCharacter`: slopes, steps, platforms, pushing and a jump |
| Save, replay, roll back | `snapshot` and `restore`. `encodePhysicsSnapshot` turns one into text for a save file. |
| See it | `createPhysicsDebugView`: one draw. Orange is awake, green asleep, blue moved by you, grey static, violet a sensor. |

The same inputs give the same result to the last bit, and so does going on from a snapshot. Tests check both on both solvers. Inputs include the order in which bodies are added and the calls between steps, so change the world in the `before` event or between calls to `advance`, never by the length of a frame. On Rapier `snapshot` counts as one of those calls once the world has had a joint: two machines that must stay the same take theirs at the same ticks.

## Which solver

**New projects start with the built-in solver.** Pick Rapier when a scene keeps hundreds of bodies moving at once.

| | Built-in | Rapier |
|---|---|---|
| Download | Under 50 KB | 1.6 MB more, and its start-up |
| Up to about a hundred moving bodies | Under a millisecond a step | Between half of that and twice as much |
| Hundreds moving at once | 5.4 ms a step for 400 in a pile, 12 ms for a wall in 672 pieces | **3.1 ms** and 9.5 ms |
| Straight stacks | **Stay exactly where they were put** | Creep, by 20 mm at 30 boxes |
| Tall towers of 20 or more boxes placed carelessly | Fall over at 4 substeps, stand at 12 | **Stand** |
| Heavy loads on chains and bridges | **Joints open up to 77 mm** | Up to 289 mm |
| Fast things and thin walls | **Nothing gets through** | A few bullets do |
| Same result on another machine | By construction: it uses only operations every browser must round alike | Its makers promise it for this build |

The reasons for the default:

1. Few games keep hundreds of bodies awake, and every game pays for a download.
2. It has no start-up to wait for and nothing to free. Its errors and stack traces are in TypeScript.
3. It needs no WebAssembly, so it runs under a strict content security policy.
4. Moving on later is one line. Both pass the same tests, and a game that follows the interface runs on either.

Snapshots are the exception to that last point: one made with one solver can't be restored on the other.

## The comparison

`npm run bench:physics` runs these scenes on both in about a minute, and `-- --write` puts the result here. **Times are of the build machine named below, which other jobs share, not of a phone.** Compare the two columns with each other. Everything that isn't a time or a memory size comes out the same each time.

<!-- bench:physics -->
Measured on Intel(R) Core(TM) i5-8500T CPU @ 2.10GHz, 6 threads, Node v24.22.2, by `npm run bench:physics` in 58 s.

| Scene | | Built-in | Rapier |
| --- | --- | --- | --- |
| **stacks: 10 boxes** | ms per step (95th percentile, slowest) | 0.11 (0.13, 0.21) | 0.09 (0.11, 0.27) |
| | stands | yes | yes |
| | moved sideways | 0 mm | 0.9 mm |
| | pressed together by | 26 mm | 26 mm |
| | memory | 209 KB | 28 KB |
| **stacks: 30 boxes** | ms per step (95th percentile, slowest) | 0.30 (0.31, 0.41) | 0.17 (0.18, 0.46) |
| | stands | yes | yes |
| | moved sideways | 0 mm | 20 mm |
| | pressed together by | 242 mm | 242 mm |
| | memory | 222 KB | 73 KB |
| **stacks: 10 boxes, placed roughly** | ms per step (95th percentile, slowest) | 0.10 (0.11, 0.13) | 0.08 (0.08, 0.16) |
| | stands | yes | yes |
| | moved sideways | 22 mm | 13 mm |
| | pressed together by | 24 mm | 24 mm |
| | memory | 209 KB | 24 KB |
| **stacks: 20 boxes, placed roughly** | ms per step (95th percentile, slowest) | 0.22 (0.25, 0.43) | 0.13 (0.13, 0.22) |
| | stands | no | yes |
| | moved sideways | 46.3 m | 41 mm |
| | pressed together by | 19.0 m | 101 mm |
| | memory | 218 KB | 46 KB |
| **stacks: 20 boxes, placed roughly, 12 substeps** | ms per step (95th percentile, slowest) | 0.38 (0.40, 0.43) | 0.26 (0.27, 0.29) |
| | stands | yes | yes |
| | moved sideways | 9.3 mm | 39 mm |
| | pressed together by | 11 mm | 102 mm |
| | memory | 218 KB | 46 KB |
| **piles: pyramid of 120 boxes** | ms per step (95th percentile, slowest) | 0.16 (2.20, 2.96) | 0.11 (0.93, 1.98) |
| | top moved | 14 mm | 16 mm |
| | asleep after | 0.6 s | 0.7 s |
| | memory | 923 KB | 346 KB |
| **piles: 400 mixed shapes in a pit** | ms per step (95th percentile, slowest) | 5.35 (10.28, 12.99) | 3.05 (5.95, 7.66) |
| | deepest overlap | 28 mm | 27 mm |
| | fastest after 10 s | 0.000 m/s | 0.000 m/s |
| | all asleep after | 10 s | 10 s |
| | memory | 6.4 MB | 1.7 MB |
| **bullets: thin wall** | ms per step (95th percentile, slowest) | 0.82 (1.60, 1.68) | 0.37 (0.61, 0.74) |
| | went through | 0 of 60 | 2 of 60 |
| | momentum lost | 0.00 % | 0.00 % |
| | memory | 315 KB | 142 KB |
| **joints: 1 t on a 12-link chain** | ms per step (95th percentile, slowest) | 0.16 (0.17, 0.22) | 0.07 (0.08, 0.22) |
| | most a joint opened | 77 mm | 289 mm |
| | at the end | 12 mm | 69 mm |
| | memory | 205 KB | 25 KB |
| **joints: plank bridge** | ms per step (95th percentile, slowest) | 0.22 (0.32, 0.56) | 0.12 (0.13, 0.22) |
| | most a joint opened | 25 mm | 61 mm |
| | crates still on it | 4 of 4 | 4 of 4 |
| | fastest at the end | 0.000 m/s | 0.157 m/s |
| | memory | 219 KB | 40 KB |
| **vehicle: bumpy road** | ms per step (95th percentile, slowest) | 0.17 (0.18, 0.27) | 0.17 (0.18, 0.40) |
| | height off a 4× finer run | 1.0 mm (most 1.8 mm) | 1.0 mm (most 1.8 mm) |
| | distance off | 1.6 mm | 57 mm |
| | most tilt | 0.6° | 0.6° |
| | memory | 3.5 MB | 154 KB |
| | today’s own: `WheelDynamics` (flat ground plan, tyre slip) | 0.01 ms | |
| **figure: pushed over** | ms per step (95th percentile, slowest) | 0.09 (0.49, 0.61) | 0.20 (0.22, 0.33) |
| | most a joint opened | 16 mm | 18 mm |
| | lies still after | 1.2 s | never |
| | deepest overlap | 0.5 mm | 0.6 mm |
| | asleep | yes | no |
| | memory | 222 KB | 49 KB |
| | today’s own: `ArticulatedHumanoid` | 0.13 ms | |
| **breakables: wall hit by a ball** | ms per step (95th percentile, slowest) | 12.41 (24.26, 34.27) | 9.53 (11.34, 14.36) |
| | bricks broken | 84 | 78 |
| | fastest piece after 0.5 s | 10.3 m/s | 10.2 m/s |
| | deepest overlap | 9.7 mm | 33 mm |
| | memory | 12.7 MB | 3.0 MB |
| | today’s own: `RigidFragments` (at most 64 boxes) | 0.20 ms | |
| **water: 100 boxes in waves** | ms per step (95th percentile, slowest) | 0.66 (0.74, 3.10) | 0.69 (0.76, 0.93) |
| | most off Archimedes’ depth | 13 mm | 13 mm |
| | still afloat after 10 s of waves | 100 of 100 | 100 of 100 |
| | memory | 312 KB | 116 KB |

| | Built-in | Rapier |
| --- | --- | --- |
| Download, gzip (unpacked) | 48 KB (123 KB), adapter and debug view included | 1.6 MB (4.2 MB) more |
| Ready to use after loading | at once | 83 ms (module 29, WebAssembly 54) |
| Same run twice, same bits | 14 of 14 | 14 of 14 |
| Goes on from a snapshot to the bit | 14 of 14 | 14 of 14 |
<!-- /bench:physics -->

How to read it:

- **Today's own** is what the engine's specialised simulation of the same thing costs. `WheelDynamics` and `RigidFragments` do less than a general solver and cost far less. `ArticulatedHumanoid` costs about as much as the same figure here, and has the DMS's muscles and recovery built round it. That is why cars, rubble and DMS characters stay on them.
- **Vehicle** measures against the same car at a quarter of the step on the same solver. Both follow the road equally well, and the built-in solver keeps the distance better.
- A sliding box and bouncing balls give the same figures on both, within 4 % of theory.
- **Memory** is what the solver holds for the scene. For Rapier it is the size of its saved state, because its real use can't be asked for.

## Where they differ

The interface hides most differences. These are left:

| | Built-in | Rapier |
|---|---|---|
| Fastest a body can go | No limit | 400 m/s, for bodies and what hits them |
| Fastest it can turn | Half a radian a substep: 120 rad/s at the default 4 | No limit |
| Triangle meshes | Solid from the front only: triangles are counter-clockwise seen from outside | Rays stop from both sides |
| Two `continuous` bodies meeting | Stop each other | Usually stop each other, by looking 10 m ahead |
| Falling asleep | When its corners move under 0.12 m/s for half a second | At a higher speed, so sooner |
| Taking a snapshot | Changes nothing | With joints, the world goes on from the snapshot itself, which costs a restore (3 ms with 200 bodies on the build machine) |

## How the built-in solver works

It is new code in `src/physics/world/`. The simulations the engine already had were looked at first, and none could be it:

- `RigidFragments` keeps one contact per pair of boxes, checks every pair and stops at 64 boxes. Stacks can't stand on one contact.
- The rubble solver treats everything as spheres.
- `ArticulatedHumanoid` is tied to one skeleton.
- `CollisionWorld` works on a ground plan with heights.

What was sound is kept: separating-axis tests for boxes, floating by probes, water as a height function, fixed steps with a remainder for drawing.

Each step finds pairs with a bounding volume tree, builds up to four contacts a pair, and solves in four substeps with soft constraints followed by a pass without them, so that being pushed apart adds no speed. A body that carries ten times its own weight or more gets a second pass. Resting groups sleep together. A `continuous` body, and any body that moves more than its own size in a step, is swept against what lies ahead. Only `+ − × ÷` and square roots are used, never `Math.sin`, `**` and the like, which browsers may round differently.

A character is a kinematic capsule moved by casts. Its body ends 12 cm above its feet, so it doesn't pin down what it stands on, and its weight presses there instead.

## Limits

- Nothing here has been timed on a phone, a tablet or a real GPU.
- The same bits on every run were checked in Node on one machine. The rule about operations should carry that to other browsers, but nobody has compared two yet.
- Something heavy sinks into something light that carries it: 35 mm at 100 times the weight, 0.1 m at 300 times, on both solvers. More `substeps` help on the built-in one: with 12 it is 12 mm at 300 times and 38 mm at 1000 times.
- `continuous` follows the way a body goes, not how it turns: the end of a long bar that spins fast can jump over something thin.
- No cylinders or cones: use a convex hull. A hull keeps at most 64 corners.
- One thread, for both.
- A snapshot fits only the version of the solver that made it, and the same `step` and `substeps`: `restore` refuses another one and leaves the world as it is. Going back takes IDs back too, so forget those of anything added since.
- `RigidFragments` and `WheelDynamics` do less and cost far less than either solver. For a car or a burst of rubble that nobody stands on, they remain the better tool.

## Licence

Rapier is by Dimforge and its contributors, under the [Apache License 2.0](https://github.com/dimforge/rapier/blob/master/LICENSE). A game that ships it must ship that licence. The playground links to [its copy](../../examples/public/licenses/rapier.txt).
