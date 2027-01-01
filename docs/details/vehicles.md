# Which vehicle to use · integration notes

[Current guide](../guides/vehicles.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 5.3 Arcade vehicle physics and hybrid traffic

> **7.0 Split Note:** Arcade vehicle physics (`arcadeVehicle`, `vehicleContacts`, `vehicleDamage`, `twoWheelers`, `ramps`, `stunts`, `nitro`, `stinger`) moved to **`fresnel-engine/vehicles`**; urban traffic/crowd modules moved to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

`src/physics/arcadeVehicle.ts` is one vehicle integrator for the player, police, scene cars and woken traffic, ported
from Curbside's `stepVehicle`: speed-sensitive steering capped by the cornering limit (`latAccel / speed`) with
understeer scrub, handbrake drifts with forward carry, burnout launches, nitro (`BOOST_ACCEL`, `BOOST_TOP_SPEED`),
burst tyres and spin-outs, loose-ground grip, airborne arcs, and bikes that lean and throw their rider.
`src/physics/vehicleContacts.ts` resolves collisions for the multi-circle `CarBody`: `collideVehicleStatic` against
`CollisionWorld` (wall scrub and bounce, glancing alignment, a sub-stepped sweep for fast moves) and `collideVehicles`
(mass-weighted impulse with twist; a rear-quarter hit that spins the other car reports a PIT through `contact.spinB`,
and `PitCredit` scores them). Handling tables per archetype are game data: Curbside's live in
`examples/curbside-city/vehicles.ts` and spread `ARCADE_SEDAN`.

```ts
const truck = { ...ARCADE_SEDAN, maxSpeed: 25, accel: 8, latAccel: 13, mass: 3 };
const s = createVehicleState(0, 0, 0);
s.body = makeBody(1.28, -3.36, 3.44, 5, 1.31); // five 1.28 m circles along the chassis

// Each fixed step: integrate, then resolve against static colliders and other cars.
const from = { x: s.x, z: s.z };
stepVehicle(s, controls, truck, dt);
const wallImpact = collideVehicleStatic(s, collision, undefined, from);
const contact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };
const carImpact = collideVehicles(s, other, contact, truck.mass, ARCADE_SEDAN.mass);
```

**Hybrid traffic.** `TrafficSystem` cars follow their lanes kinematically (cheap) but carry a persistent `agent.sim`
(`VehicleState`) mirrored every frame. After a collision moves or shoves `agent.sim`, call `traffic.wake(agent)`: the
car runs `stepVehicle` with its archetype's handling (pass `physics: { specFor, bodyFor, healthFor }` to the
constructor; archetypes missing from those tables fall back to a generic sedan), slides on what the hit gave it, then
a recovery driver steers it back and it rejoins its lane once settled. Empty, parked and wrecked cars come to rest where
they were shoved; woken cars collide with the rest of the traffic and wake what they hit.

```ts
agent.sim.vx += impulseX;
agent.sim.vz += impulseZ;
traffic.wake(agent);
```

#### Cars' headlights

`HeadlightSlots` (`fresnel-engine/urban`) lights the world with up to six cars' headlights: the player's and the nearest
others'. Moving, switching and swapping them only writes uniforms, so nothing compiles.

```ts
import { HeadlightShadow, HeadlightSlots, addWorldLightTo, deferredHeadlightsNode, headlightMode, setHeadlightMode, worldLight } from 'fresnel-engine/urban';

setHeadlightMode(tier === 'high' || tier === 'ultra' ? 'deferred' : 'surface'); // before the materials are made
addWorldLightTo(scene);

const lights = new HeadlightSlots();
lights.setCap(tier === 'phone' ? 3 : 6);
// each frame, with worldLight.night above 0:
lights.begin(player.x, player.z);
lights.offer({ key: player, x, y, z, fx, fy, fz, rx, rz, strength: 1, mode: 1, priority: true }); // mode 1: high beams
for (const car of traffic) lights.offer({ key: car, ... });
lights.end(dt);
```

| `HeadlightMode` | Where the light is worked out | For |
|---|---|---|
| `off` (default) | Nowhere. No shader has any code for it | Games without them |
| `surface` | In every material with `addWorldLight` | Tiers without the normals pre-pass |
| `deferred` | Once for the whole picture, at half size | `high` and `ultra` |

`deferred` needs the pipeline's help. The callback is asked again whenever the post chain is built, and returns null when
the materials have the light:

```ts
const shadow = new HeadlightShadow(scene); // optional: what stands in slot 0's beams throws a shadow
await GamePipeline.create(scene, camera, {
  deferredLightNode: (depth, normal, projInv, camWorld, camPos) =>
    headlightMode() === 'deferred' ? { light: deferredHeadlightsNode(depth, normal, projInv, camWorld, camPos, { shadow }), white } : null,
});
```

`white` (optional) is a colour uniform: what a white wall looks like in the scene's own light. The surface's colour is
guessed from the picture, and without it a green tree under a blue night sky turns grey in the beam. Changing the mode
later gives every lit material new code, so do it with the quality tier, behind a card. Curbside's
`carHeadlights.ts` is a whole example.

### 7.2 Vehicle GLBs and character batches

> **7.0 Split Note:** `VehicleGlbLibrary` / `carWear` / `carShading` moved to **`fresnel-engine/vehicles`**; `CharacterBatch` and `humanoid/*` moved to **`fresnel-engine/characters`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

`VehicleGlbLibrary.load(url, decalsUrl?)` loads a pack of several vehicles. If the file is missing it resolves to an
empty library (`isEmpty`, `loadError`) instead of rejecting, so the game keeps its procedural cars. The library
provides:

- `instancedGeometries`: one geometry per archetype, with part tags interleaved in a single vertex buffer.
  `TrafficSystem.attachVehicleArchetypes` takes these.
- `createInstance(archetype, paintHex)`: a hero car instance with steerable wheels.

`CharacterBodies(scene, assetBaseUrl, opts)` draws GPU-skinned crowds, **one draw per body kind** (two with a split
distance LOD):

- **Data texture.** The vertex shader reads bone matrices, palette, look bits and the instance transform from a data
  texture, indexed by `instanceIndex`.
- **Shared batches.** Held weapons and contact shadows are one batch each.
- **Game data.** Body ids, outfits and held weapons come from `CharacterBodiesOptions`; Curbside's are in
  `examples/curbside-city/characterProfile.ts`.
- **Per frame:** `model.update(dt, speed, down, downLeft, visible)` per character, then one
  `bodies.flushAll(viewBounds, undefined, camera.position)` (the eye drives the LOD).
- **Bodies.** Any GLB of rigid parts parented to bones works; the engine's own person is `src/assets/humanoid`: the
  18-bone `HUMANOID_BONES` rig (knees, elbows, spine, neck, hands, feet; held items on its `gripR` node), a low-poly
  body with near / far LOD parts and crowd-variety parts, the 26 standard clips authored with IK, and a GLB writer.
  `buildHumanoid(name, spec)` + `humanoidGlb(asset, spec)` make a file; Curbside's script is `npm run build:people`.
- **LOD.** `opts.lod` / `setLod({ distance, split })`: near people draw the near model, far ones the far model;
  `split: false` keeps one draw per body (all near while anyone is within `distance`).
- **Player model.** `CharacterActor.attachSkinnedModel` takes a cloned humanoid GLB (`keepHumanoidLod(root, 0)`,
  `mergeRigidParts(root)` for a draw per material); its ragdoll then bends every joint of the skeleton.
- **One of them by hand.** `model.cloneRig()` gives a rig to pose yourself and `model.followRig(rig, fade)` draws the
  person as that rig stands, still in the batch's one draw; `followRig(null)` goes back to the clips.
  `model.boneMatrix(name, out)` says where a clip has a bone, to start from there. See
  [Hands and feet on things that move](character.md#hands-and-feet-on-things-that-move).
