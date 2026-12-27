# Animation

Motions for people and anything else with bones: a state machine, blends, the way over the ground, hands and feet that hold on, motions of other skeletons, and a way into physics and back. A change never jumps, everything runs without a renderer, and the same calls give the same poses to the last bit.

It is in `fresnel-engine/experimental`, and what is only for the engine's standard person (`AnimPhysics`, `HUMANOID_BODY`, `humanoidSkeleton`, `humanoidRetarget`) in `fresnel-engine/characters`. All of it is experimental: names may still change between releases. Curbside's player moves on it, and so do the people and police officers near the camera (`examples/curbside-city/people`); TETHER and Bay keep their own characters. [See it](https://deeek.org/fresnel-engine/features/animation/index.html): somebody walks to a car, gets in and out, and is pushed.

For an editable graph, a character and a replaceable seat, try [Park walk in Studio](studio-motion.md).

## Use it

```ts
import { Group } from 'three';
import {
  AnimPhysics, buildHumanoid, buildHumanoidRig,
  HUMANOID_BODY, humanoidSkeleton,
} from 'fresnel-engine/characters';
import {
  AnimCharacter, AnimLibrary, Animator,
} from 'fresnel-engine/experimental';

const { dims, clips } = buildHumanoid('Ada', { palette: {}, walkSpeed: 1.3 });
const model = new Group().add(buildHumanoidRig(dims).root);

// Once for all people of this build: what the clips are made for.
const library = new AnimLibrary(humanoidSkeleton(dims), clips, {
  Walk: {
    speed: 1.3,
    marks: [{ at: 0, name: 'left foot' }, { at: 0.5, name: 'right foot' }],
  },
  Run: { speed: 5.5 },
  Punch: { loop: false },
});

const animator = new Animator(library, {
  params: { speed: 0, punch: false, aiming: false },
  triggers: ['punch'],
  layers: [
    {
      name: 'body', start: 'ground',
      states: {
        ground: {
          motion: { by: 'speed', at: [[0, 'Idle'], [1.3, 'Walk'], [5.5, 'Run']] },
        },
        punch: { motion: 'Punch', next: 'ground' },
      },
      transitions: [
        { from: 'ground', to: 'punch', when: { punch: true }, fade: 0.1 },
      ],
    },
    {
      name: 'arms', start: 'none', bones: ['upperArmL', 'upperArmR'],
      states: { none: { motion: null }, aim: { motion: 'Aim' } },
      transitions: [
        { from: 'none', to: 'aim', when: { aiming: true } },
        { from: 'aim', to: 'none', when: { aiming: false } },
      ],
    },
  ],
});
animator.onEvent = (e) => console.info(e.name);

const ada = new AnimCharacter(animator, { body: HUMANOID_BODY });
const body = new AnimPhysics(ada, { standing: 'ground' });
const bones = animator.skeleton.bind(model);

export function frame(dt: number, speed: number): void {
  animator.set('speed', speed);
  ada.update(dt);
  ada.write(model, bones);
}
export const hit = (): void => body.push({ x: 20, y: 0, z: 0 });
```

## The graph

| Need | Use |
|---|---|
| Between gaits | `{ by: 'speed', at: [[0, 'Idle'], [1.3, 'Walk'], …] }`. Motions with a `speed` keep step with each other, and the pace fits the length of the blended step, so feet stay on their spot. |
| Ahead and to the side | `{ by: ['ahead', 'side'], at: [[0, 0, 'Idle'], [1.3, 0, 'Walk'], …] }`, any places in any order |
| Faster, slower, backwards | `{ play: 'Board', rate: -1 }`, or a parameter's name. Enter it with `at: 1`. |
| Another state | `transitions`: all of `when`, and `after` a share of the motion. `next` once a motion is over. |
| Now, whatever the conditions | `animator.go('state', { fade: 0.2 })` |
| Only the arms, or on top | A layer with `bones`; `add: true` puts the difference to the motion's first pose on top; `weight` may be a parameter |
| What happened | `marks` of a motion, `onEvent`. Called once a round at any frame rate. In a blend the heavier motion's count. |
| Many people | One library, one graph: `new Animator(library, first.shared)` |

A graph is plain data. Wrong names, transitions without a condition and a `next` after a motion that goes round are errors when it is made, not in play.

A transition doesn't fade between two motions. The new one starts at once and takes over the pose and speed of what was shown; the difference dies away over `fade` seconds. So only one state is ever worked out, and a change may be interrupted by the next at any moment.

## The way over the ground

A clip that walks on the spot has a `speed`. A captured one that moves gets `travel: 'path'`, which takes its way and heading out of the pose (`'place'` leaves the heading in, for a roll). `animator.travel` is the way of the last update; `AnimCharacter` adds it up in `x`, `y`, `z` and `yaw`.

`glide(spot, seconds)` ends exactly on a spot and bends the motion's own way for it: the last steps to a door, into a seat. `ride(frame)` carries the character with a car or a boat, also a tilting one, and `ride(null)` lets it off with the speed it had.

## Over a crowd

A crowd is posed from a few clips by `CharacterModel` (`fresnel-engine/characters`), for 2.7 µs a person. An `AnimCharacter` can go over that pose for the few who are near:

```ts
import type { Object3D } from 'three';
import {
  type CharacterModel, type CharacterPoser, HUMANOID_BODY, type Pose,
} from 'fresnel-engine/characters';
import {
  AnimCharacter, type AnimSkeleton, type AnimSource,
} from 'fresnel-engine/experimental';

export class Near implements CharacterPoser {
  private readonly source: AnimSource;
  private readonly body: AnimCharacter<AnimSource>;

  constructor(
    readonly who: CharacterModel, private readonly skeleton: AnimSkeleton,
  ) {
    const still = { x: 0, z: 0, yaw: 0 };
    this.source = {
      skeleton, pose: skeleton.pose(), travel: still, update: () => {},
      timeLeft: () => Infinity, travelLeft: (out) => Object.assign(out, still),
    };
    this.body = new AnimCharacter(this.source, { body: HUMANOID_BODY });
    who.poser = this;
  }

  /** The clips have posed them; what is in `clips` afterwards is drawn. */
  pose(dt: number, clips: Pose, _rig: Object3D): void {
    const { root, clips: bank } = this.who, { x, z } = root.position, { pose } = this.source;
    const bones = bank!.bones.map((name) => this.skeleton.indexOf(name) * 7 + 3);
    bones.forEach((o, i) => { for (let k = 0; k < 4; k++) pose[o + k] = clips.q[i * 4 + k]; });
    this.body.carry({ x, z, yaw: root.rotation.y });
    this.body.update(dt);
    bones.forEach((o, i) => {
      for (let k = 0; k < 4; k++) clips.q[i * 4 + k] = this.body.pose[o + k];
    });
  }
}
```

This is the idea. `people/near.ts` in Curbside also moves the hips, leans, and makes no garbage.

- `AnimSource` is what a character needs of its motion. An `Animator` is one. Yours can be a pose you copy from somewhere else every update.
- `CharacterModel.poser` gets the clips' pose in every update, before it is drawn, and may change it. `null` gives the clips the body back.
- `renew(spot)` hands an `AnimCharacter` to the next person: nothing of the one before is left. With `feet` off at that moment, and on afterwards, the feet come in from the clips' own pose, so nobody jumps.
- `CharacterModel.perform('Bow', { rate: -1 })` plays one motion once, also backwards. `moreClips` of `CharacterBodies` adds motions that are not in the model's file.

How Curbside uses it: the nearest people in view, from 12 m, until 14 m away. At most 4 on a phone, 6, 8, 12 and 16 on the tiers above, besides the player. They hold their feet, look where they turn before the body follows, and catch themselves when pushed. Everybody else keeps the clips. When somebody changes over, a knee is up to 1° and everything else less than 2 mm off, in the test of it. Bodies are made while the game loads and lent to one person after another.

Curbside's police climb out of the front doors of their cars (`people/wayOut.ts`), go round the open door and not through it, and two of them hold whom they arrest (`people/crew.ts`). All of this is only the picture. The game has an officer running from the first moment, and the picture catches up within 1.6 s of the car.

## Hands, feet and eyes

`reach('right', target)` brings a hand to a place, on something that moves if `on` says what, with the body bowing as far as it must. The place is that of the wrist. `reachError` says by how much it falls short. `look` turns chest, neck and head.

`carry(spot)` is for a game that moves the body by its own rules: call it before every `update`, and the root is exactly there. Give the graph the speed that is, and feet that stand still hold their spot. `tipAhead` and `tipLeft` lean the body over its feet, `twist` turns the chest away from the legs, for somebody who aims one way and goes another. Curbside's player is moved like this.

Feet hold on to the ground and to uneven `groundAt`, lift over an edge just before they get to it, and step when the body turns or glides on without them. Set `feet = false` in a seat, in water and in the air. With `shoe` in `body`, how far a shoe goes behind and ahead of its ankle, neither end sinks into the ground where two motions mix.

For a planned walk over stairs with every step on its tread, `createRouteLocomotion` in `fresnel-engine/characters` is still the better tool.

## Other skeletons

```ts
import type { AnimationClip, Object3D } from 'three';
import { humanoidRetarget } from 'fresnel-engine/characters';
import {
  AnimLibrary, AnimSkeleton, retargetClip,
} from 'fresnel-engine/experimental';

export function borrow(
  theirs: Object3D, clip: AnimationClip, ours: AnimSkeleton,
): AnimLibrary {
  const source = AnimSkeleton.from(theirs);
  const walk = retargetClip(source, clip, ours, humanoidRetarget(source));
  return new AnimLibrary(ours, [walk], { [walk.name]: { travel: 'path' } });
}
```

`humanoidRetarget` knows the names CMU, Mixamo, Biped and OpenSim use; write `bones` yourself for others. Rest poses may differ, arms out or hanging. Feet stay where the source has them, scaled to the leg. Both must stand on Y and face +Z. Do it when loading: the result is an ordinary clip.

Bought people often hang under a node that turns them and shrinks centimetres to metres. As a source such a skeleton works as it is. To play motions on one, apply its scale in Blender first: distances in clips and `AnimCharacter` are metres.

`AnimSkeleton.from` takes any model with bones, not only people. `AnimCharacter` then needs a `body` of its own that says which bones are legs, arms and head, and `AnimPhysics` works only for the engine's standard person.

## Into physics and back

`push`, or `take` without one, gives the DMS body every bone's place and speed. It steps, falls and gets up by itself; `body.dms` takes its usual messages and `body.world` its walls. When it has stood quietly for `quiet` seconds, the character is put under it and the state `standing` goes on. Until then the animator rests.

By default DMS helps a little from outside, as everywhere in the engine. Of 12 pushes of 30 N·s from all sides on somebody standing, none fell; on somebody walking, 2 did and got up again. `dms: { balance: { assist: 0 } }` takes the help away.

For a flinch that leaves the legs to the animation, use `DmsHybridTracker`.

## Save

`AnimCharacter.save` and `Animator.save` give plain JSON, also in the middle of a change, a step or a reach. What it rides on, holds and looks at belongs to your game: hand it to `restore`. Somebody in the air under physics is saved as they lie and fly; call `take` after the restore. The balance starts afresh then, so what follows is alike but not the same.

A save fits only a graph and skeleton with the same names. One that doesn't, or is damaged, throws and changes nothing.

## What it costs

`npm run bench:animation`, on an Intel i5-8500T from 2018 with Node 24, for 18 bones. Per person and update:

| | 1 | 20 | 100 | Garbage |
|---|---|---|---|---|
| Idle | 2.7 µs | 2.6 µs | 2.6 µs | 0 B |
| Between walking and running | 5.1 µs | 4.9 µs | 4.9 µs | 32 B |
| The same, waving, in the middle of a change | 6.2 µs | 6.4 µs | 6.6 µs | 88 B |
| Walking, with feet, eyes and a hand on something | 10.9 µs | 10.8 µs | 11.7 µs | 71 B |
| Under forces (DMS) | 156 µs | 152 µs | – | 8.6 KB |

On a 2.3 GHz Xeon, where the row with feet, eyes and a hand takes 8.5 µs, somebody moved by the game over uneven ground takes 8.6 µs.

And over a crowd, measured on that Xeon with Node 22, per person and update:

| | 1 | 20 | 100 |
|---|---|---|---|
| Curbside: somebody in the crowd | 3.6 µs | 2.7 µs | 5.6 µs |
| Curbside: the same near the camera | 7.7 µs | 8.7 µs | 16.0 µs |

So 100 people with everything take about 1.2 ms. The bytes are single numbers V8 puts on the heap, not objects. DMS makes its own garbage. Not measured on a phone.

## Limits

- Scale in clips is left out. Bones turn and move only.
- One hand doesn't know of the other, and neither knows of the body: an arm may pass through a chest.
- A hand keeps hold of what you gave it, also when the body has run past. Let go (`reach(side, null)`) before it is behind the back: the elbow may flip there.
- `place` ends physics. `ride` throws while physics moves the body: call `AnimPhysics.release` first.
- Feet know the ground's height, not its slope. They look ahead for an edge 0.09 s, at most half a metre.
- Stepping onto something that moves takes its speed at once. Stepping off keeps it for half a second.
- Several characters don't share an action. Two people shaking hands are two `reach` calls.
- The page and the numbers were checked in software rendering and on one processor. Two kinds of processor have not been compared bit by bit.
