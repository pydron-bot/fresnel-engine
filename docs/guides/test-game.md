# Test your game

Pick a short route in Night Round. Write down the start, what you do at the first gate and what proves you finished. Use that same route for three kinds of check.

## Run the rules without a renderer

Give each run a seed and the same fixed inputs. Assert on the outcome. Record a failure before changing the rules. This small example checks that a restored generator repeats the next event.

```ts
import { SeededRandom } from 'fresnel-engine';

const events = new SeededRandom(36);
const checkpoint = events.getState();
const expected = events.next();
events.setState(checkpoint);
if (events.next() !== expected) throw Error('Event stream diverged');
```

Save positions, velocities, timers and pending actions as well as the generator state. Split decoration onto a separate random stream so adding a tree cannot move an enemy.

## Run the built game

Start a fresh browser context. Capture exceptions and failed assets. Wait for a drawn frame and an input that changes game state. A visible timer alone can hide a black canvas. Drive the route, save and reopen. Test WebGL 2 and WebGPU separately and record which one actually started.

In this repository run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:package`. Build the site before running its browser checks. [What is checked](../roadmap/support.md) covers the engine checks.

## Repeat by hand

On the phone, start in portrait, rotate and return. Hold two controls at once. Lock the device during a round. Verify the save, sound and view when you resume. Repeat the route after a few minutes. Record the device and browser with the result. Automated Chromium cannot verify Safari or physical touch comfort.
