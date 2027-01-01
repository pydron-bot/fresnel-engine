# How TETHER runs a match

[Play TETHER](../../examples/tethered/index.html)

A bot match can finish without drawing a single frame. The [Balance Lab](tether-tuning.md) depends on that separation. Here is where a trigger press goes in the game. File names below start in [TETHER’s source](../../examples/tethered/src/main.ts).

## From a button to a hit

The lobby in `main.ts` chooses a map and mode. `sim/match.ts` owns the match and prepares the map. The arena supplies collision, spawns and objectives. A changed spawn belongs in the [arena editor](make-an-arena.md).

Each simulation step lasts 1/60 second. `sim/world.ts` takes an input for each player. Human controls and bot decisions meet here. Pressing fire can consume a round, start a delay and send a shot. A carbine hit uses a ray. An airborne projectile needs state that lasts across ticks. Both can change the world and leave events.

`client/render.ts` draws a view of that world. The HUD reads the ammunition left and `client/audio.ts` gives the shot a sound. A bigger flash belongs on this side of the boundary. A change to damage belongs in the simulation or a dedicated server and the browser may disagree.

## Three ways to run the same rules

| Where | Who decides | What this can tell you |
| --- | --- | --- |
| A local match | The browser runs the simulation | How controls, sound and the picture feel together |
| Balance Lab | Workers run batches with bots and collect reports | How two sets of numbers behave over the same map and seeds |
| An authoritative room | `AuthRoom` in `net/authServer.ts` advances the match. `net/netClient.ts` follows it | How a real connection affects play |

The [room guide](../roadmap/tether-quick.md) covers hosting. Keep the client and server on matching builds. A Lab override only travels to the workers in that experiment.

## What a change costs

Adding work to the simulation costs time every tick, including on a server with no screen. Additional effects cost drawing time on each device. A fast batch says nothing about a phone’s frame rate. [Vehicles, roles and music](tether-systems.md) shows where those costs split.
