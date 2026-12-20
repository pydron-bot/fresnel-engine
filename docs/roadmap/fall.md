# Stumble, fall and assisted rise

[Try the fall](https://deeek.org/fresnel-engine/bay/index.html?stop=fall). Tap **1×** to slow the demonstration, **Replay** to repeat it and drag to orbit. To compare the same shove without a lift, open Options, turn off **Assist the rise** and tap **Stumble, fall & get up**. The displayed joules measure external assistance during this attempt.

This is a separate physical example from the [graded shove](stepRecovery.md). The actor attempts a protective step after a fixed 52 N·s forward impulse to the chest at 0.6 seconds. The same physical body runs through loss of support, ground impact, the DMS catch-fall reaction and one get-up attempt. The character never resets into a standing pose during the run. The default lift and orientation assistance can act only during the get-up. With assistance disabled the motors still try to stand, but in testing the character stayed down.

```ts
import { createFallRecovery } from 'fresnel-engine/characters';

const recovery = createFallRecovery(true);
for (let frame = 0; frame < 720; frame++) {
  recovery.update(1 / 60);
  const { phase, assistJ, recovered } = recovery.report();
  if (frame % 60 === 0) console.log(phase, assistJ, recovered);
}
```

For rendering, call `recovery.pose(rig.bones)` after each update. The character starts facing local +Z on a horizontal plane, with Y up. Frame deltas are seconds and catch-up is capped at four physics ticks. Create a new instance for each replay. After a fall, the live **Standing** label requires 30 consecutive physics ticks of two-foot contact, a standing balance state, a pelvis above 0.8 m, chest tilt below 5° and centre-of-mass speed below 0.1 m/s. The **Rise** label describes what the motors are attempting. It does not imply the character has stood up. Settlement time and work can vary across browsers.
