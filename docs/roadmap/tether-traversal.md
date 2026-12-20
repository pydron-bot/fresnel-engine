# TETHER movement course

[Open the movement course](https://deeek.org/fresnel-engine/tethered/index.html?drill=course). On a desktop, click Resume to capture the mouse. From the lobby, choose Firing Range, open the practice menu with P or the controller's Back button, then select Movement course. On touch, open the pause menu to reach practice settings.

Keep the stick straight ahead or hold W. The timer starts as you leave the starting area. The center lane offers a short route through the obstacles. The outer slalom lanes are still open.

| Obstacle | Touch | Keyboard | Controller |
| --- | --- | --- | --- |
| Low rail | Tap Jump when it reads **Vault** | Space | A |
| Low gate | Tap **Slide** about a stride before the opening | C | B |
| Crate stack | Tap **Climb** at each of the three tiers | Space, release between presses | A, release between presses |
| Deck gap | Tap **Jump** near the edge | Space | A |

Keep moving over the launch pad, across the tower and through the finish. If you stop at the low gate, hold Slide to crouch and walk through. To skip a climb and jump in place, release forward first. Use **Back to start** to try again. The new obstacles start a fresh set of local course times.

## How movement works

[The simulation](../../examples/tethered/src/sim/world.ts) reads the existing Jump and Crouch controls at 60 Hz. A crouch press above 6 m/s starts a slide. A tap lasts about 0.32 seconds and holding extends it to 0.7 seconds. Jump cancels a slide. A 0.85-second cooldown between boosts prevents repeated taps from building speed. The standing collision hull returns only when there is room overhead.

[The traversal planner](../../examples/tethered/src/sim/traversal.ts) checks the direction of travel while standing on the ground and moving forward. It considers box faces within 1.55 m of the player center. Obstacles up to 0.55 m use ordinary stepping.

- A vault crosses a low face up to 1.45 m high and 2.35 m deep along the travel direction. It needs ground within one step of the starting height on the far side.
- A mantle ends on the top face. The maximum rise is 2.35 m and both feet must fit. This also handles wide low boxes.
- A blocked path leaves Jump available for an ordinary jump. A conservative swept standing hull can reject tight diagonal approaches. Face the obstacle more directly if the prompt stays on Jump.

Motion is checked again each tick so a closing shield can interrupt a climb. Room peers compute each trajectory from the same map and inputs. The existing room rules hash includes the new simulation file. Deploy the relay and clients from the same revision.

[Third-person motion](../../examples/tethered/src/client/frameanim.ts) blends a support-arm reach, knee tuck and torso tilt into the normal airborne pose. In first person the camera dips and rolls slightly while the weapon moves aside. These render effects leave the simulated aim direction unchanged.

## Reproduce the checks

```sh
npm test -- tests/tethered/traversal.test.ts tests/tethered/movement.test.ts
node scripts/tether-room-test.mjs
node scripts/tether-course.mjs  # after npm run build:tether, requires Chromium and a display
```

[The course test](../../tests/tethered/traversal.test.ts) drives a practice match using control inputs through all three checkpoints and the finish. The reference run takes about 13.02 seconds with immediate reactions to each prompt. It also checks hull clearance every tick. Other tests cover narrow rails, voids, closing gates, respawn, touch taps and repeatable Nightfall movement. The room test separately exercises two clients and six bots on the local relay.
