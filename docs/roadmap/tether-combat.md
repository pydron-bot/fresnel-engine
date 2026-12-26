# TETHER · Weapon handling and combat feedback

[Deploy on Nightfall Array](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) · [Installable edition](https://deeek.org/fresnel-engine/tether/index.html)

## Try it

1. Open **Options** and set **Combat motion** and **Volume**. Motion defaults to zero for browsers requesting reduced motion. These controls persist in the existing local settings. Start with headphones at a low volume.
2. Select Support and the Duplex Carbine. Fire one burst, then hold Fire. Tap Aim on a phone or hold the right mouse button to steady the weapon. Aiming leaves 32% of the kick. The weapon lifts and twists. Camera roll keeps the centre ray aligned with your aim.
3. Swap to the Coil Pistol. Fire a round and tap Load or press R. The grip rotates, the cell seats with a click and the reticle fills amber over the 1.1 second reload. Switch away and return to see the remaining time. Only this weapon has a magazine. The existing pickup and reserve rules remain in effect.
4. Try the Scatter Cannon in the Range. Its slower action pulls back and cycles with a two-part mechanical sound. A charged Rail Rifle has more recoil than a tap, even though the scope hides the barrel. The reticle shows violet charge for the Rail Rifle and cyan load segments for the Hydra.
5. Compare a shot at the concrete floor with a shot at a steel crate. Stone scatters chips and a dust puff. Metal rings and throws sparks. Move behind cover to hear incoming fire lose high frequencies. A passing tracer whistles on the side it passes.
6. Watch another frame take a heavy hit. Its knees yield as the shoulders turn. A hit on your own frame pushes the held weapon away from the attacker. **Combat motion** at zero turns off local kick, reload flourish, flinch and explosion shake. Locomotion, weapon swaps, blade swings and the feedback on other frames remain visible.

## Integration

The client reads the same fixed-step events as the match and private rooms. [CombatFeel](../../examples/tethered/src/client/combatFeel.ts) keeps bounded, critically damped springs for kick, torque and incoming impacts. Each update uses the closed-form displacement and velocity at the new time. The loaded weapon controls spring rate and recovery. Changing weapons clears the old gun's action. Changing views or respawning resets feedback. This layer writes only viewmodel transforms and camera roll. It leaves player angles, ammunition, bloom, damage, cooldowns and hit detection to the simulation.

```ts
import { CombatFeel } from './client/combatFeel.ts';
import { W } from './sim/weapons.ts';

const feedback = new CombatFeel();
feedback.fire(W.Scatter, false);
feedback.hit(25, false, 0, 5, 0); // incoming from the right
const gun = { weapon: W.Scatter, ads: 0, reloadT: 0, switchT: 0, railCharge: 0, load: 0 };
feedback.update(gun, 1 / 60, 1);
console.log(feedback.z, feedback.roll, feedback.cameraRoll);
```

Pass seconds to `update` and metres to the hit source offsets. The audio and renderer share the same per-event impact classification. Static surfaces come from a local collider lookup. Moving armour uses the metallic response. The audio layer plays through the engine's [3D sound](../GUIDE.md#3d-sound): every remote sound has a side, a height with headphones on a computer, and a line to it that walls block, looked at again while a long one plays. The helmet and distance filters approximate occlusion. They do not simulate sound propagation through doors, diffraction or reflections.

Only impacts within 30 metres play a new impact sound. Tracer passes require a segment within 1.5 metres of the listener, at least two metres beyond the muzzle and a metre short of the hit. The audio clock limits new impact sounds to one every 52 ms and flybys to one every 115 ms across the scene. One local confirmation and one hurt cue can play per simulation tick, even if several pellets land together.

## Checks

From the repository root run `npm test -- tests/tethered/combatFeel.test.ts tests/tethered/reactions.test.ts`. These cover frame-rate agreement, weapon switching, shot strengths, ADS, motion control, impact direction, surface selection and audio scheduling using a mock Web Audio context. Perform a listening check with a real browser and headphones to assess the mix, stereo placement and latency.
