# DMS standing trials in 8.4

Open [Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html) and use the two motor trials in Options. Both start the same pedestrian standing on flat ground, facing the camera. At 0.6 seconds a 25 N·s impulse strikes the chest from the side. The trial runs for three simulated seconds and freezes the final pose. Run the other profile to compare. Starting a trial resets the pose before scoring. Choosing the regular assisted reaction leaves the trial.

Both profiles use the shipped neural balance weights. The stock profile (`baseline`) uses the default joint damping. The damped profile (`learned`) increases internal damping by 20%. Extra damping resists rapid joint movement. It can also slow corrective steps. This setting is local to the trial. The game controller and policy weights stay unchanged.

## How to interpret the result

- The simulation uses 180 fixed ticks at 60 Hz. After a stall, each update runs up to four ticks. The push is a single external disturbance. The character's response uses joint motors, gravity and ground contact. Root assistance and automatic get-up, grab and wall reactions are disabled.
- Every tick checks accumulated assist work, linear impulse and angular impulse. A nonfinite, negative or above-tolerance reading (greater than 1e−9 in the corresponding unit) invalidates the result as **assisted**. The label shows rounded work. Use the report for all three measurements.
- A pelvis below 0.50 m or a supervisor fall at any point latches **fell**. A trial can only score **held** if the pelvis stays above 0.60 m throughout. During the final half second, the center of mass must stay below 0.32 m/s, the chest up vector's vertical component must exceed 0.80, and the horizontal capture point must stay within 0.15 m of the support center. At least one foot must touch ground on 27 of 30 ticks. Other clean runs score **unstable**.
- A character leaning with physical support can meet the hold criteria while DMS still reports `stumbling`. The two labels answer different questions. This test has no ground recovery, walking handoff or obstacle interaction.

## Reproduce the measurements

From the repository root run `npm test -- tests/balanceTrial.test.ts tests/bayPeople.test.ts`. The lateral case repeats at different display rates. The tests also cover mirrored and fore-aft pushes, quiet standing, a stalled frame and the frozen pose in Bay.

| Chest impulse | Stock | Damped |
|---|---|---|
| None | Held | Held |
| 25 N·s toward +X | Fell | Held |
| 25 N·s toward −X | Held | Held |
| 25 N·s toward +Z | Fell | Fell |
| 25 N·s toward −Z | Unstable | Unstable |

The showcased push illustrates a favorable case selected during tuning. A separate deterministic sweep of eight impulse sizes and 16 headings produced the following results on Node 24. All three assist counters stayed at zero. The modest difference is specific to this rig, floor and time window. It does not establish general recovery success.

| Profile | Held | Fell | Unstable | Assisted |
|---|---:|---:|---:|---:|
| Stock | 58 | 54 | 16 | 0 |
| Damped | 62 | 51 | 15 | 0 |

Run this example in a consumer of the built package. Angles start at +Z and increase toward +X. The sweep starts halfway between cardinal and adjacent test directions.

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';

for (const mode of ['baseline', 'learned'] as const) {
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
