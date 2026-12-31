# A street that thinks

Open [Market Street](../../examples/features/street-minds/index.html). Walk by tapping the ground, using WASD or the arrows. The green ring is yours. With **Thoughts** lit, select a walker or their label to see the cue, decision and current task. Tap ground again to release the selection. Small screens show the action above the head and the rest below so that passers-by stay visible.

- **Honk** behind somebody. Watch people nearby turn before people across the street. The ring illustrates the event. This is a silent demonstration.
- **Bump** walks to a neighbour. Repeat it to provoke them or back off and let them settle. The page only uses gestures.
- **Park car** brings in a coupe. People looking the wrong way can miss it. Some close observers reach for a photo. **Try door** lets the driver decide whether to leave the seat or drive off. **Send off** clears the parked car.
- **Drop crate** starts a fall. The impact is the cue. Some people hurry away and others watch or raise an arm to film. These gestures don't capture anything.
- Move the clock to 21 to close daytime meeting points. **Rain** sends people to cover in batches. At 05 all stops are shut.

## How the example works

`Street` in [street.ts](../../examples/features/street-minds/street.ts) owns no scene or DOM. It rebuilds the spatial index when an event occurs. Sight, sound and distance are sampled at that instant. Event rules and reactions use the engine's pedestrian utilities. The local rules here belong to this example only. No changes to Curbside.

```ts
import { ShockEventBus } from 'fresnel-engine/urban';

const bus = new ShockEventBus(78, { honk: { propagationSpeed: 5 } });
bus.rebuildIndex([{ id: 0, x: 5, z: 0, yaw: 0 }]);
bus.emit('honk', 0, 0);
const heard = bus.tick(2);
```

Propagation is measured in metres per second and adds distance divided by speed to each listener's reaction delay. Omit it for the original timing. Five metres per second makes the sequence easy to see. It is a demonstration speed. A decision with zero probability now stays disabled when the random source returns zero.

The market uses local separation, direct paths, a single passing car and a fixed pool of 24 people. It doesn't simulate road traffic or occlusion behind buildings. People use the engine's existing animation clips. No recording, dialogue or combat.

## Check the result

Run `npm test -- tests/pedestrianAI.test.ts tests/streetMinds.test.ts tests/grassPage.test.ts` and `node scripts/street-minds.mjs --shots=/tmp/street`. The browser test checks the actual renderer, visible models and draw limits, then drives the controls on two viewport profiles. Simulation timings are 120 batches of 30 ticks in Chromium with periodic events. They exclude drawing, DOM updates and skeletal animation. The phone profile uses a desktop CPU. Measure on a real phone before deciding on game use.

| Chromium, SwiftShader | Opening draws | Opening triangles | Mean simulation ms | p95 batch ms per tick |
| --- | ---: | ---: | ---: | ---: |
| Phone 390 × 844, WebGL 2 | 11 | 44,164 | 0.044 | 0.140 |
| High 910 × 570, WebGPU | 11 | 93,152 | 0.044 | 0.187 |

[After impact on phone](street-minds/phone-impact.png) · [Rain at night](street-minds/phone-night.png) · [The crowd on High](street-minds/high-impact.png)

Use the shared lab bar to change tier. In Panel, switch **Walker decisions and reactions** off, or press T. The 24 walkers stay present for a baseline and the visitor can still move. With decisions off, walkers stop navigating, new events do not enter their queue and the thought labels disappear. Switch back on to resume the same street. The comparison starts at the same seed and camera on each reload.
