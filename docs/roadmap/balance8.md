# DMS standing trials in 8.9

Try [Stand for 60 seconds](https://deeek.org/fresnel-engine/bay/index.html?stop=idle) to check the resting posture. Then choose **Options → Balance shove** or [open the lateral test](https://deeek.org/fresnel-engine/bay/index.html?stop=planted). Look at the angle between the chest and vertical. Repeat with [Damped](https://deeek.org/fresnel-engine/bay/index.html?stop=damped) to see why the old three-second result could look like a permanent lean.

Trials use a dedicated actor on the east jetty. The floor is flat. The actor faces the camera and the short test applies a single 25 N·s lateral chest impulse after 0.6 seconds. The trial freezes the measured pose at the end. Select another travel mode to leave or choose the same trial to replay it. Regular game defaults and trained weights are unchanged.

## Profiles

- **Planted** uses relative joint motors to counter sway. It projects center-of-mass displacement and velocity into the stance frame, adjusts hip roll and ankle pitch and roll, and keeps the knees slightly flexed. This controller has no corrective step or get-up behavior. It can fall.
- **Damped** runs the shipped neural balance policy with 20% additional damping. Planted uses the same damping scale.
- **Stock** runs the same neural policy as Damped at default damping.

Use `createBalanceTrial()` for Planted. The old default can be selected explicitly with `createBalanceTrial('learned')`. For a character outside the trial, configure `DmsSupervisor` with `usePlantedBalance: true` and leave `useLearnedBalance` off. Enabling the learned controller takes priority. Use a 60 Hz fixed step and an articulated rig with `dampingScale: 1.2` to reproduce the trial. The supervisor may still enable other reactions in a game.

## Scoring

- The trial runs at 60 Hz and accepts whole durations from 3 to 60 seconds. Updates after a stall advance up to four ticks. It disables root assistance, get-up, grabbing, automatic collision and wall reactions.
- Any invalid, negative or above-tolerance assist counter (work, linear impulse or angular impulse over 1e−9 in its unit) scores **assisted**. The HUD rounds work. The report exposes all three counters.
- A pelvis below 0.50 m or a supervisor fall at any tick latches **fell**.
- **Held** requires the pelvis to stay above 0.60 m throughout. For every tick of the final half second both feet must contact the ground, the supervisor must report standing, chest tilt must stay below 5°, center-of-mass speed below 0.10 m/s and horizontal capture point offset below 0.08 m. Other clean runs score **unstable**.
- The 8.4 rule allowed a slow lean with a stumbling state. Its historical hold counts cannot be compared directly with 8.9.

## Reproduce the measurements

Run `npm test -- tests/balanceTrial.test.ts tests/bayPeople.test.ts`. The minute-long checks sample every physics tick while idle, or from second 3 onward after a shove. On Node 24, quiet lean peaked at 2.83° rounded. After either lateral shove, lean stayed below 5° from second 3 to 60 with no assistance. Small angle differences between runtimes are expected.

| Chest impulse | Stock | Damped | Planted |
|---|---|---|---|
| None | Unstable | Unstable | Held |
| 25 N·s toward +X | Fell | Unstable | Held |
| 25 N·s toward −X | Unstable | Unstable | Held |
| 25 N·s toward +Z | Fell | Fell | Fell |
| 25 N·s toward −Z | Unstable | Unstable | Fell |

The lateral example is favorable. Here are results from a wider sweep with the same 8.9 rules applied to every profile. Planted held all 16 directions at 12 N·s and fell in every direction at 34 and 38 N·s. Its higher fall count makes it unsuitable as a general replacement for locomotion or protective stepping.

| Profile | Held | Fell | Unstable | Assisted |
|---|---:|---:|---:|---:|
| Stock | 0 | 54 | 74 | 0 |
| Damped | 0 | 51 | 77 | 0 |
| Planted | 33 | 83 | 12 | 0 |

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
