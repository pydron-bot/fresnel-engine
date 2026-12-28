# Ropes and cables

Mooring lines on a boat that rocks, power lines, lamps on a string, a hook on a crane, and a tow rope that pulls.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/ropes/index.html): a quay in the evening.

## Hang one up

```ts
import { type PerspectiveCamera, type Object3D, Scene, type WebGPURenderer } from 'three/webgpu';
import { RopeSim, RopeView } from 'fresnel-engine/experimental';

declare const scene: Scene, camera: PerspectiveCamera, renderer: WebGPURenderer, boat: Object3D;
declare function groundHeight(x: number, z: number): number;

const ropes = new RopeSim({ ground: groundHeight, water: () => 0 });
const view = new RopeView(ropes);
scene.add(view.object);

// From a bollard to a spot on the boat, in the boat's own frame. It follows by itself.
const line = ropes.add({ from: { x: 2, y: 1.4, z: 0 }, to: { on: boat, at: [4, 1.1, 0] }, length: 5 });
ropes.add({ kind: 'power', from: { x: 0, y: 9, z: -8 }, to: { x: 30, y: 9, z: -8 }, length: 30.4 });
const party = ropes.add({ kind: 'lights', from: { x: 0, y: 4, z: -3 }, to: { x: 9, y: 4, z: -3 } });
view.dress(party, { lamps: 12, lampColours: [0xffb050] });
view.glow.value = 2.6; // 0 by day
ropes.settle(); // behind the loading screen

export function frame(dt: number): void {
  ropes.setWind(4, 0);
  ropes.update(dt);
  view.update(dt, camera, renderer.domElement.height);
}
export function castOff(): void {
  ropes.tie(line, 'to', null);
}
```

The boat's `position` and `quaternion` are read as they are, so it must stand directly in the scene. Move it before `ropes.update`, and the rope sits on it in the same picture.

| Call | What it does |
| --- | --- |
| `tie(id, end, anchor)` | Ties `'from'` or `'to'` somewhere else. `null` lets it hang free, with `load` kilograms on `to` |
| `rehang(id)` | Lets it hang anew after its ends jumped somewhere else, such as a car put back on the road |
| `setLength(id, m)` | Hauls in or pays out |
| `knock(id, at, x, y, z)` | Pushes it at a place, from 0 at `from` to 1 at `to` |
| `at(id, along, out)` | Where a place on it is, as it is drawn |
| `tight(id)` | How far its ends are apart against its length. 1 and more is taut |
| `save()`, `restore(save)` | Everything but what the ends are tied to. An end that was cut since is tied again where it was |
| `remove(id)` | Takes it away. The view follows by itself |

`view.dispose()` frees what the view holds. A number that is not finite is refused with an error that says which one.

## Pull something

The rope you see and the rope that pulls are two things tied to the same places.

```ts
import { type PhysicsWorld, type RopeSim, TowRope } from 'fresnel-engine/experimental';

declare const world: PhysicsWorld, ropes: RopeSim, tractor: number, crate: number;

const tow = new TowRope(world, {
  a: tractor, atA: [-1.2, 0, 0], b: crate, atB: [0.7, 0, 0], length: 3.4, strength: 40000,
  onBreak: () => ropes.tie(seen, 'to', null),
});
const seen = ropes.add({ kind: 'tow', from: tow.from, to: tow.to, length: tow.length });

export function frame(dt: number): void {
  world.step(dt);
  tow.follow();
  ropes.update(dt);
}
export function unhitch(): void {
  tow.dispose();
  ropes.remove(seen);
}
```

It is slack until it is stretched, never pushes, and gives a little, so a light load is not flung and a heavy one doesn't tear at the tractor. That also holds where it is tied far from a body's middle, as on a mast or a drawbar. `pull` is the force now, in newtons, for a sound or a dial.

## How it works

- A rope is a chain of 17 points that keep their distance, in steps of 1/60 s with six small ones in each. Only + − × ÷ and √ are used and no random numbers, so the same steps give the same rope on every machine. `save` and `restore` go on from the middle.
- The steps are not in time with the screen. The rope is drawn between two of them and moved on to where its ends are now, so it stays on its hook at any speed and any refresh rate.
- A point that runs into the side of a step or a quay stops there. A slope lifts it.
- One that hangs still for 0.4 s sleeps. It is not worked out, and nothing is sent to the graphics chip. An end that moves, a change in the wind of more than 0.75 m/s, a knock or a new length wakes it.
- The small sway you see in a sleeping line is drawn by the graphics chip and changes nothing in the numbers.
- All ropes are one draw and all lamps another. A line thinner than a pixel is drawn a pixel wide and fainter, so far power lines don't flicker.

## What it costs

Measured on the page: 15 ropes and 56 lamps on a desktop with a Quadro P1000, 1280 × 720, settings for phones.

| What | Cost |
| --- | --- |
| Processor, 3 ropes awake and 12 asleep | 0.05 ms a frame |
| Processor, all 15 awake | 0.16 ms a frame |
| Graphics chip, ropes and lamps with their shadows | about 0.07 ms |
| Draws | 2, and 2 more in the shadow map |

## Limits

- Ropes lie on the ground and float slowly down in water. They go through walls, bodies and each other. Only the 17 points feel the ground, so over a sharp edge, such as a quay's, a line cuts the corner by a few centimeters.
- A rope more than twice as long as the way between its ends lies in a heap. It can whip as it falls there. On stairs and steep slopes such a heap can tremble and stay awake.
- A mooring line doesn't hold the boat. Use a `TowRope` where something must be held.
- A taut line sags by 3 to 4% of its span, because it gives a little.
- Lamps glow but light nothing around them.
- `npx vitest run tests/ropes.test.ts` checks how ropes hang, sleep, pull and fall off the quay. `node scripts/smoke.mjs --only=feature-ropes` opens the built page on both backends.
