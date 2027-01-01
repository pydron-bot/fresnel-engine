# Give a jump a little leeway

Walk Scout Bot towards the gap in the courtyard. Step just past the edge and press **Jump** or **Space**. Turn **Late & early jumps** off and try the same move again. With the switch on, the game remembers the edge for a tenth of a second. It can also remember a press just before you land.

## Keep one press for one jump

Give each player a separate helper. Call it on each physics step, with elapsed seconds, contact with the ground and a fresh press. When a render frame covers several physics steps, pass the press to the first step only. If there is no step yet, keep it for the next one.

```ts
import { gameFeel } from 'fresnel-engine/experimental';

const jump = new gameFeel.JumpHelp({ coyote: 0.10, buffer: 0.12 });

function verticalSpeed(dt: number, onGround: boolean, pressed: boolean, speed: number) {
  return jump.update(dt, onGround, pressed) ? 7.4 : speed;
}
```

Use the result as the upward velocity before moving. The helper forgets both the edge and the press when it accepts a jump. Call `jump.reset()` on respawn or when a spring launches the player.

Try three passes with **Slow-Mo**. Walk off the lip and press once. Jump again just before touching down. Finally, hold Jump through a whole landing. The last pass should leave the bot standing. If it bounces, check whether the input keeps sending a fresh press.

## Show a blow before it lands

Approach the wooden guard. Its raised arm, amber light and chime give you half a second to move. A `Telegraph` separates the warning, strike and recovery. Apply damage once in the strike phase. Keep the visible cue when sound is muted.

Use **Stick** or **F** at the dummy and compare **Hit pause** on and off. A short hold gives the blow weight. Use real seconds to pay for the hold and feed only the remaining time to the simulation.

```ts
import { gameFeel } from 'fresnel-engine/experimental';

const pause = new gameFeel.HitPause({ shortest: 0.03, longest: 0.08, apart: 0.12 });
function onImpact(strength: number) {
  pause.hit(strength);
}
function frame(seconds: number, simulate: (elapsed: number) => void) {
  simulate(pause.take(seconds));
}
```

Keep drawing, playing sound and reading input while the world holds still. Offer a switch for the hold and camera shake. Try **Plain numbers** alongside the backpack lights to check health without relying on colour.

## Help only when it helps

- Press **+20 s idle** and look for a glow on the ledge and gate. Walk closer to the goal. Use `LostHelp` to reward progress with a quieter screen. Use `FirstLessons` to retire a tip once the player has acted.
- Tap **Roll ×10** four times. The two strips show how long it takes to find a prize. The plain chest makes independent rolls. The fair chest raises the odds after misses. Its `atMost: 6` guarantees a prize on the seventh try after six misses, which can raise the average above 25%. Save `misses` with progress so reopening the game keeps that promise.
- Turn **Leading the eye** off and follow the path again. If it is hard to find the gate, try a brighter strip on a darker floor before adding an arrow. The courtyard uses `contrastRatio` to check the two colours.
