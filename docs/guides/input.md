# Input and touch

In Night Round hold a movement control and use your other thumb for a second action. A jump or a menu press belongs to one step. Movement lasts until the finger lifts.

## Bind once per game

Here `renderer` is the game's renderer. Attach to its canvas after it exists. The separate button is a game action layered over the view.

```ts with=scene
import { InputManager, onTap } from 'fresnel-engine';

const input = new InputManager();
input.attach(renderer.domElement);
let queued = false;
const use = document.createElement('button');
use.textContent = 'Use';
document.body.append(use);
const unbind = onTap(use, () => { queued = true; }, { hud: true });

function read(seconds: number) {
  const state = input.poll(seconds);
  const key = input.consumeEdge('KeyE');
  const interact = queued || key;
  queued = false;
  return { state, interact };
}
```

Read before the simulation consumes actions. If there is no simulation step this frame, keep the press queued. If there are several, give the press to only the first. Do not bind both a click listener and `onTap` to the same command.

## Change input devices

`ActionInput` maps device controls to game commands. A `VirtualController` gives touch its own layout. Leave a gap between a moving stick and single taps. Track contacts by pointer ID and release held actions on cancellation or blur. Check steering with the other thumb holding the accelerator, then rotate while holding both.

Call `unbind()`, `use.remove()` and `input.dispose()` on teardown. Extra bindings make one tap fire twice. A touch layout still needs testing with actual hands.
