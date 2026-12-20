# 8.17 · Side and diagonal recovery

[Try a sideways push in Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html?stop=recover). At 32 N·s, watch the foot on the side of the push lift and land wider. The centimetres in the Recovery readout measure horizontal foot displacement at first qualifying contact. Watch the final verdict too. A touchdown can still lead to a fall.

## Run a trial

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';

const run = createBalanceTrial('recover', 32, Math.PI / 2);
for (let tick = 0; tick < 180; tick++) run.update(1 / 60);
const { status, stepFoot, stepLanded, stepDistance, stepLateral, assistJ } = run.report();
console.log(status, stepFoot, stepLanded, stepDistance, stepLateral, assistJ);
```

Angles start at local +Z and increase toward local +X. Try `-Math.PI / 4` for a forward diagonal. Both `stepDistance` (+Z) and `stepLateral` (+X) are signed metres in the original stance frame. The rig's left foot is on its +X side. Each measurement requires at least 30 ms airborne and at least 5 cm of progress projected onto the intended direction during the swing window.

For an existing rig, follow the [supervisor setup](stepRecovery.md#use-with-an-existing-rig) and set `allowProtectiveStep: 'multidirectional'`. Keep `usePlantedBalance: true` and learned balance disabled. Inspect `dms.protectiveStep.distance` and `dms.protectiveStep.lateral`. The default remains off. Boolean `true` retains the fore/aft behavior.

## What the controller does

After two consecutive samples with both feet grounded, a sudden horizontal change in centre-of-mass velocity above 0.225 m/s can trigger a widening step. The controller uses the fore/aft response for lateral changes of 0.035 m/s or less. The moving hip opens more than the supporting hip, the ankles counter-rotate to keep the feet level, and the motors blend into the measured stance width. This uses one step per balance episode, with no advance knowledge of the shove, root correction or foot placement by teleportation. It assumes level ground and the standard humanoid at 60 Hz. Repeated impacts and uneven terrain need separate evaluation.

## Measured outcomes

Use the [balance sweep](balance8.md) with `['step', 'recover'] as const`. Each profile sees the same eight strengths and sixteen directions per strength. The three-second score still requires an upright, quiet final half second with full double support. Both profiles recorded zero external work, linear impulse and angular impulse in all runs.

| Profile | Held | Fell | Unstable |
|---|---:|---:|---:|
| Fore/aft step | 55 | 65 | 8 |
| Multidirectional recovery | 116 | 6 | 6 |

For a longer check, pass `15` as the fourth argument and run 900 ticks per trial. At 25 and 32 N·s, each at 0°, ±45°, ±90°, ±135° and 180°, the original profile held 6 of 16. Recovery held all 16. The 32 N·s lateral pushes landed at +20.8 cm and −23.3 cm laterally. The strongest near-rearward shoves remain difficult. For example, a 38 N·s push at 168.75° produced a landing followed by a fall.

Run `npm test -- tests/stepRecovery.test.ts tests/balanceTrial.test.ts` for checks including rotated stance, measured touchdown, timing independence and zero assistance.
