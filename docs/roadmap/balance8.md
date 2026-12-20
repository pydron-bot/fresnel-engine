# DMS standing trials in 8.9.1

Try [Stand for 60 seconds](https://deeek.org/fresnel-engine/bay/index.html?stop=idle) to check the resting posture. Then choose **Options → Balance shove** or [open the lateral test](https://deeek.org/fresnel-engine/bay/index.html?stop=planted). Look at the angle between the chest and vertical. Repeat with [Damped](https://deeek.org/fresnel-engine/bay/index.html?stop=damped) to see why the old three-second result could look like a permanent lean.

Trials use a dedicated actor on the east jetty. The floor is flat. The actor faces the camera and the default short test applies a single 25 N·s lateral chest impulse after 0.6 seconds. Change direction and strength in **Options** before selecting a trial. Drag to orbit. Choose **Replay** for the same input or a travel mode to leave.

Planted keeps simulating after the score. The HUD shows the result at the scoring boundary. Stock and Damped freeze there for comparison. The [walk and jog sequence](movement.md) is separate from the physics tests. Regular game defaults and trained weights are unchanged.

## Profiles

- **Planted** uses relative joint motors to counter sway. The hip and ankle motors track the midpoint of both feet on level ground. Switching the target instantly to one foot when its partner unloaded caused abrupt corrections in 8.9.0. The current controller also damps torso roll using angular velocity, flexes both knees under load and spreads the arms. Contact sensors still determine actual support for scoring. This controller has no corrective step or get-up behavior. It can fall.
- **Damped** runs the shipped neural balance policy with 20% additional damping. Planted uses the same damping scale.
- **Stock** runs the same neural policy as Damped at default damping.

Use `createBalanceTrial()` for Planted. The old default can be selected explicitly with `createBalanceTrial('learned')`. For a character outside the trial, configure `DmsSupervisor` with `usePlantedBalance: true` and leave `useLearnedBalance` off. Enabling the learned controller takes priority. Use a 60 Hz fixed step and an articulated rig with `dampingScale: 1.2` to reproduce the trial. The supervisor may still enable other reactions in a game.

## Scoring

- The trial runs at 60 Hz and accepts whole durations from 3 to 60 seconds. Updates after a stall advance up to four ticks. It disables root assistance, get-up, grabbing, automatic collision and wall reactions.
- Any invalid, negative or above-tolerance assist counter (work, linear impulse or angular impulse over 1e−9 in its unit) scores **assisted**. The HUD rounds work. The report exposes all three counters.
- A pelvis below 0.50 m or a supervisor fall at any tick latches **fell**.
- **Held** requires the pelvis to stay above 0.60 m throughout. For every tick of the final half second both feet must contact the ground, the supervisor must report standing, chest tilt must stay below 5°, center-of-mass speed below 0.10 m/s and horizontal capture point offset below 0.08 m. Other clean runs score **unstable**.
- The 8.4 rule allowed a slow lean with a stumbling state. Its historical hold counts cannot be compared directly with 8.9.

## Replay and live motion

`update(dt)` stops at the scoring boundary. Pass `true` as the second argument on each call for live motion. The immutable scoring interval allows direct comparison with finite runs. For example, the following loop advances five seconds and scores only the first three.

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';

const trial = createBalanceTrial('planted', 25, Math.PI / 2);
for (let i = 0; i < 300; i++) trial.update(1 / 60, true);
console.log(trial.report().elapsed, trial.simulatedSeconds); // 3, 5
```

`rollReversals` counts changes of direction in chest roll after the push. Changes of 0.15° per tick or less are ignored. `supportTransitions` counts changes into or out of two-foot contact. Neither counter affects the hold result. The default shove produced 14 reversals in 8.9.0 and 3 in 8.9.1 with the same measurement code. The opposite direction changed from 16 to 3. The peak chest angle remains near 20° during impact.

## Reproduce the measurements

Run `npm test -- tests/balanceTrial.test.ts tests/bayPeople.test.ts`. The minute-long checks sample every physics tick while idle, or from second 3 onward after a shove. On Node 24, quiet lean peaked at 3.07° rounded. After either lateral shove, lean stayed below 5° from second 3 to 60 with no assistance. Small angle differences between runtimes are expected.

| Chest impulse | Stock | Damped | Planted |
|---|---|---|---|
| None | Unstable | Unstable | Held |
| 25 N·s toward +X | Fell | Unstable | Held |
| 25 N·s toward −X | Unstable | Unstable | Held |
| 25 N·s toward +Z | Fell | Fell | Fell |
| 25 N·s toward −Z | Unstable | Unstable | Fell |

The lateral example is favorable. Here are results from a wider sweep with the same 8.9 rules applied to every profile. Planted held all 16 directions at both 12 and 16 N·s. At 25 N·s, the two cardinal lateral shoves held but the forward and backward pushes fell. At 30, 34 and 38 N·s the whole sweep fell. Its higher fall count makes it unsuitable as a general replacement for locomotion or protective stepping.

| Profile | Held | Fell | Unstable | Assisted |
|---|---:|---:|---:|---:|
| Stock | 0 | 54 | 74 | 0 |
| Damped | 0 | 51 | 77 | 0 |
| Planted | 47 | 76 | 5 | 0 |

Run this example in a consumer of the built package. Angles start at +Z and increase toward +X. The sweep starts halfway between cardinal and adjacent test directions.

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';

for (const mode of ['baseline', 'learned', 'planted'] as const) {
  const counts = { held: 0, fell: 0, unstable: 0, assisted: 0 };
  for (const strength of [12, 16, 20, 24, 28, 30, 34, 38]) {
    for (let i = 0; i < 16; i++) {
      const run = createBalanceTrial(mode, strength, (i + 0.5) * Math.PI / 8);
      for (let tick = 0; tick < 180; tick++) run.update(1 / 60);
      const result = run.report();
      if (result.status === 'running') throw Error('Incomplete trial');
      counts[result.status]++;
    }
  }
  console.log(mode, counts);
}
```

See [trial source](../../src/kits/characters/balanceTrial.ts), [Bay integration](../../examples/bay/people.ts) and [Workbench evaluation](workbench.md).
