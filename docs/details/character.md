# Bring in your character · integration notes

[Current guide](../guides/character.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 5.2 Actors

> **7.0 Split Note:** `CharacterActor` (and humanoid rigs) moved to **`fresnel-engine/characters`**; `VehicleActor` and `BoatActor` moved to **`fresnel-engine/vehicles`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

```ts
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0), /* waterLevel */ 0);
const boat = new BoatActor(scene, (x, z, t, w) => water.waveHeightAt(x, z, t, w), heightAt, new THREE.Vector3(30, 0, 30), 0);
const hiker = new CharacterActor(scene, heightAt, new THREE.Vector3(4, 0, 4));

// Fixed step:
const crashed = car.update(dt, { throttle: 1, steer: 0, handbrake: false, boost: false }, sky.sunDir, sky.sunColor, sky.night, [], collision);
boat.update(dt, time, wind.strength, sky.night, { throttle: 0.6, steer: 0.1, boost: false });
hiker.update(dt, time, { moveX: 0, moveY: 1, cameraYaw: rig.yaw, sprint: false, jump: false }, collision);
if (crashed) hiker.triggerRagdoll(new THREE.Vector3(0, 0.7, 1), 9);
car.setPaintMode('retro-rally white');
```

`cameraYaw` is where the camera looks, so that "forward" on the stick is forward on the screen: give it `rig.yaw` of your
`GameCameraRig`. Don't give it the yaw of a person or a car. At yaw 0 a body faces +Z, but a camera looks toward −Z, and
the walk would go the wrong way.

**`VehicleActor`** is arcade handling, not a rigid-body model:

- **Driving:** speed, acceleration and turn rate are tunable fields; the boost raises the top speed.
- **Terrain:** terrain-following suspension, ramp jumps, and wall sliding against `CollisionWorld`.
- **Paint:** a clearcoat/iridescent `MeshPhysicalNodeMaterial`. `setPaintMode()` selects the metamaterial or
  retroreflective finish; `setPaintColor(hex)` sets a custom colour.
- **Return value:** `update()` returns true on impact.

**`BoatActor`** floats on 4-point buoyancy over a wave function you supply.

**`CharacterActor`** is a 17-joint procedural explorer:

- **IK:** analytic 2-bone leg IK.
- **Ragdoll:** a Verlet ragdoll started with `triggerRagdoll(dir, strength)`; `standUp()` ends it.
- **GLB rig:** `attachSkinnedModel(root, clips)` drives a skinned model, with `setAimClip` and `playActionClip`.

**`DebrisSystem`** spawns instanced rigid chunks that bounce off the terrain and off `CollisionWorld` walls. Their
motion does not depend on the frame rate.

```ts
const rng = new SeededRandom(99);
const debris = new DebrisSystem(scene, { maxChunks: 256, heightAt, rng });
debris.spawnExplosion({ x: 0, y: 1, z: 0, count: 16, color: 0x626c76 });
debris.update(dt, collision); // chunks bounce off CollisionWorld walls
```

`FluidSmokeSim` (a 3D Stam solver), `ClothSimulation` (Verlet) and `DeformableMudField` (a stamped height texture)
are **CPU** simulations. Their cost grows with grid or mesh size; keep grids small. The WebGPU compute fluid is
`buildFluid3D` in the TSL library, which falls back to the CPU on WebGL 2 and iOS.

### 13.5 Humanoid Rig and People LODs (`kit:characters`)

`src/assets/humanoid/` provides a standard 18-bone articulated rig (`rig.ts`, `HUMANOID_RAGDOLL` mapping every bone
to the 17 ragdoll particles), procedural body & clothing geometry with near/far LODs (`body.ts`, `shapes.ts`),
26 procedural clips (`clips.ts`), IK/FK posing (`pose.ts`), and deterministic GLB export (`humanoidGlb`,
`scripts/build-people.ts`). Crowds draw in one GPU-skinned instanced batch per body type via `CharacterBatch`
(`src/assets/characterBatch.ts`). Compiled snippet: [`tests/docs/humanoidAndInput.ts`](../../tests/docs/humanoidAndInput.ts).

## Hands and feet on things that move

A baked clip knows nothing of the rail a hand is on. For climbing into a boat, sitting in one that heaves or stepping
up onto a quay, say where hands, feet and hips are instead, on what, and when:

- **`HumanoidStance`** is one moment: hips, back, head and gaze, and each hand (`armL`, `armR`) and foot (`legL`,
  `legR`) in the world, with a `hold` of 0 to 1. Two stances blend (`mix`), and one can be `carry`-ed by something that
  moves.
- **`HumanoidPuppet(rig, size)`** bends a rig to a stance: `pose(stance, dt)`. With `hold` 1 the hand is exactly there, and
  the body gives way to keep it so (`gave` says how far). `read(bone, stance)` takes the pose over from a clip.
- **`CharacterActor.poseAs(rig)`** shows a player's own model as a puppet's rig stands, for one rendered frame: call it after
  `interpolate`. The next `update` gives the body back to its clips.
- **`HumanoidFrame`** is a thing to hold on to: `from(object)` or `set(position, quaternion)`, every frame.
- **`HumanoidMove`** is a timed movement. `body`, `back`, `hand`, `foot`, `look` and `rest` write keys, each in a named
  frame, and `walk` plants steps through a list of `HumanoidWalkPoint`s. `sample(t, frames, puppet, stance)` works the stance out
  from where the frames are now, so a hand stays on a rail that heaves. Points are `HumanoidPoint`s, in metres; bones go by
  their `HumanoidBone` names.
- **Passages** write the keys for you, for any size of person and for a `ClimbRail`, `ClimbLedge` or `ClimbSeat` you
  describe: `hangOnLine` (on a grab line in the water), `moveAlongLine` (hand over hand), `haulOut` (out of the water, over the
  rail, onto the feet), `stepOver`, `stepUp`, `sitDown`, `standUp` and `dropIntoWater` (a jump, or sitting on the edge first with
  `careful`). `tempo`, `lead` and `breath` make two people do the same thing differently.
- **`HumanoidSwimmer`** swims, treads water and waves; **`HumanoidSitter`** sits on a seat that moves, leans against it,
  takes hold when it gets rough and looks about.
- **`HumanoidHandover`** goes from what the body was doing to the next stance without a jump: `start(stance, frame,
  seconds, drift)`, then `apply(dt, frame, stance)` before `pose`.

```ts
import { haulOut, HumanoidFrame, HumanoidMove, HumanoidPuppet, HumanoidStance } from 'fresnel-engine/characters';

const puppet = new HumanoidPuppet(model.cloneRig()!, 1), stance = new HumanoidStance(), move = new HumanoidMove();
const frames = { rail: new HumanoidFrame(), water: new HumanoidFrame() };
haulOut(move, 0, puppet, { on: 'rail', water: 'water', floor: 0.45, top: 0.37, radius: 0.28, grips: { L: [0.25, 0, -0.27], R: [-0.25, 0, -0.27] } });
model.followRig(puppet.rig);
// Every frame: +Z of both frames leads inboard, the rail's origin is on the floor under the rail.
frames.rail.from(railObject);
frames.water.from(waterObject);
move.sample(t, frames, puppet, stance);
puppet.pose(stance, dt);
```

Nothing here allocates per frame. Storm Rescue's `external/storm-rescue/src/boarding.ts` uses all of it for eight people
and a boat in a storm; `tests/stormRescueBoarding.test.ts` measures that no hip, hand or foot jumps and no hold slips.

### 13.6 Active Ragdolls and `RagdollBudgetPool` (`kit:characters`)

`CharacterActor` (`src/physics/character.ts`) drives the 18-bone humanoid skeleton with 2-bone leg IK during locomotion
and a 17-particle Verlet ragdoll on knockdown (`triggerRagdoll`, `RAGDOLL_REST_HEIGHT` so bodies never sink into the
road). `ActiveRagdollController` (`src/physics/activeRagdoll.ts`) layers PD posture drives, soft joint limits, impact
whip, muscle weakening/recovery, airborne bracing/head-tuck, hand/foot/head twist, and self-collision on top.

To keep crowds affordable, share one `RagdollBudgetPool` across the player (highest priority) and pedestrians, capped
by `RAGDOLL_ACTIVE_LIMIT` (`phone: 2`, `low: 3`, `medium: 4`, `high: 6`, `ultra: 8`). Bodies past the active cap fall
back to simple Verlet ragdolls (and then fall clips), and resting bodies release their slot automatically. Compiled
snippet: [`tests/docs/release6100.ts`](../../tests/docs/release6100.ts).

```ts
const pool = new RagdollBudgetPool(tier);
pool.acquire(playerOwner, playerCtrl, 100);
pool.acquire(pedOwner, pedCtrl, 1);
```
