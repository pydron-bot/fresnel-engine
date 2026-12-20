# Protective stepping

[Try a forward push](https://deeek.org/fresnel-engine/bay/index.html?stop=step). Select a direction and impulse in Options, then tap **Take a step**. Use **1×** for half speed.

The opt-in `step` trial adds one physical recovery step to the planted stance controller. It is designed for a character standing on level ground. A sudden front or back shove can move the body's centre of mass beyond the feet. The controller lifts one knee, angles the ankle for toe clearance and rotates the hips to widen the stance. The moving foot lands through ground contact. The controller then settles into the measured stance.

## Reproduce a shove

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';

const trial = createBalanceTrial('step', 25, 0);
for (let tick = 0; tick < 180; tick++) trial.update(1 / 60);
const { status, stepFoot, stepDistance, stepLanded, assistJ } = trial.report();
console.log(status, stepFoot, stepDistance, stepLanded, assistJ);
```

Use angle `0` for a forward push or `Math.PI` for a backward push. The default angle of `Math.PI / 2` is sideways, which exercises the planted response. The standard three-second score uses the [same hold criteria as planted balance](balance8.md). To keep simulating in a render loop after scoring, call `trial.update(dt, true)`. The report retains the scored interval.

- `stepFoot` identifies the leg commanded to move. A null value means the controller stayed planted.
- `stepLanded` requires at least 30 ms without contact followed by a touchdown at least 5 cm along the attempted direction during the swing window. A character can still fall after landing.
- `stepDistance` measures signed metres along the original facing axis from the start of the step to first qualifying contact. It stays zero until touchdown. The showcase displays the absolute distance in centimetres.

## Use with an existing rig

```ts
import { ArticulatedHumanoid, DmsSupervisor } from 'fresnel-engine/characters';

const rig = new ArticulatedHumanoid(undefined, { dampingScale: 1.2 });
rig.resetStanding();
const dms = new DmsSupervisor(rig, {
  usePlantedBalance: true,
  allowProtectiveStep: true,
  balance: { assist: 0 },
  autoGetUp: false,
  getUpAssist: 0,
});
dms.reset(0);

const ground = { heightAt: () => 0, groundFriction: 0.9 };
function frame(dt: number) {
  dms.step(dt, ground);
  return { ...dms.protectiveStep };
}
```

Leave learned balance off, as it takes precedence over the planted controller. The supervisor exposes live step telemetry while balance is active. Record it before exiting the behavior. Resetting the supervisor or re-entering balance starts a fresh episode.

The trigger requires both feet to be grounded on consecutive samples and a sudden change in forward velocity above 0.24 m/s that exceeds the sideways change. The response uses relative joint motors and contact friction. It has no access to the trial's push schedule, applies no root correction and sets no foot position directly. Timing and stride limits are tuned for the standard rig at a 60 Hz physics rate. Sustained pushes, obstacle avoidance, lateral steps and sequences of repeated steps remain outside this controller's scope.

## Measurements

| Chest shove | Planted at 3 s | Step at 3 s | Travel | Chest tilt |
|---|---|---|---:|---:|
| 25 N·s forward | Fell | Held | +24 cm | 2.1° |
| 25 N·s backward | Fell | Held | −18 cm | 2.8° |
| 32 N·s forward | Fell | Held | +40 cm | 1.2° |
| 32 N·s backward | Fell | Held | −23 cm | 2.5° |

All four step cases also passed a 15-second run. A 32 N·s side shove still caused a fall. In the [128-push sweep](balance8.md), adding `'step'` to the mode list gave 55 holds, 65 falls and 8 unstable results. The planted controller held 47, fell 76 times and finished unstable 5 times. Both profiles recorded zero assistance. A successful touchdown alone cannot establish a stable recovery.

Run `npm test -- tests/stepRecovery.test.ts tests/balanceTrial.test.ts` to check timing, signed displacement, physical contact, reset, limits and the existing balance modes.
