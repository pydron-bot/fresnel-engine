# Mơ · Movement book

[Character design](README.md) · [Standing turn](turn.md) · [Model](../../../examples/mo-person/model.ts) · [Pose source](../../../examples/mo-person/moves.ts)

Run `npm run dev` and open `/mo-person/moves.html`. Choose a move, switch between Game, Side and Front, or tap **1×** for quarter speed. Drag the time slider to pause on a pose. Add `?webgl` for WebGL 2. The review page runs from the development server.

## Films

These WebM clips show the model in place. Game uses a crop of the normal room camera at the center of the arena. Side uses a lower camera, with kitchen detail for the day clothes. The bench, floor shadow and first stretch of hat flight are review props. The game supplies the projectile, facing, travel and collision.

| Action | Move | Review seconds | Views |
| --- | --- | ---: | --- |
| Night stance | `ready` | 2.2 | [Game](moves/ready-game.webm) · [Side](moves/ready-side.webm) |
| Run | `run` | 0.44 | [Game](moves/run-game.webm) · [Side](moves/run-side.webm) |
| Slide | `dash` | 0.22 | [Game](moves/dash-game.webm) · [Side](moves/dash-side.webm) |
| Left swing | `left` | 0.23 | [Game](moves/left-game.webm) · [Side](moves/left-side.webm) |
| Right swing | `right` | 0.23 | [Game](moves/right-game.webm) · [Side](moves/right-side.webm) |
| Full turn | `spin` | 0.2875 | [Game](moves/spin-game.webm) · [Side](moves/spin-side.webm) |
| Wind up | `charge` | 0.46 | [Game](moves/charge-game.webm) · [Side](moves/charge-side.webm) |
| Release | `sweep` | 0.22 | [Game](moves/sweep-game.webm) · [Side](moves/sweep-side.webm) |
| Fore! | `fore` | 0.22 | [Game](moves/fore-game.webm) · [Side](moves/fore-side.webm) |
| Throw | `throw` | 0.4 | [Game](moves/throw-game.webm) · [Side](moves/throw-side.webm) |
| Catch | `catch` | 0.34 | [Game](moves/catch-game.webm) · [Side](moves/catch-side.webm) |
| Recoil | `hit` | 0.48 | [Game](moves/hit-game.webm) · [Side](moves/hit-side.webm) |
| Curl up | `beaten` | 2.34 | [Game](moves/beaten-game.webm) · [Side](moves/beaten-side.webm) |
| Offer a hand | `offer` | 2.5 | [Game](moves/offer-game.webm) · [Side](moves/offer-side.webm) |
| Take a seat | `chapel` | 1.85 | [Game](moves/chapel-game.webm) · [Side](moves/chapel-side.webm) |
| Morning stance | `pocket` | 2.1 | [Game](moves/pocket-game.webm) · [Side](moves/pocket-side.webm) |
| Walk | `walk` | 0.94 | [Game](moves/walk-game.webm) · [Side](moves/walk-side.webm) |
| Sit at the table | `table` | 1.45 | [Game](moves/table-game.webm) · [Side](moves/table-side.webm) |
| Laugh | `laugh` | 1.6 | [Game](moves/laugh-game.webm) · [Side](moves/laugh-side.webm) |
| Wake | `wake` | 2.2 | [Game](moves/wake-game.webm) · [Side](moves/wake-side.webm) |

## Drive it from the simulation

```ts
import { createMoGirl } from '../mo-person/model';

const girl = createMoGirl(); // pass true for the kitchen close-up
scene.add(girl.group);
// At dash start, even in the middle of a swing
girl.move('dash', 1 - state.dashTimer / tuning.dashDuration, state.hatOut);
// When leaving the scene
scene.remove(girl.group);
girl.dispose();
```

The move function samples the skeleton directly. Progress is clamped to 0…1. Supply a looping phase for ready, run, pocket and walk. Every call replaces the previous pose immediately, with no internal animation timer, queued transition or blend delay. Pass the optional third argument whenever the simulation owns a flying hat, including during a dash. Throw defaults to a hidden hat. The review page briefly shows its flight.

The reference rules are `examples/mo/rules/sim.ts` and `tuning.ts` at `54cfd121` on `feat/mo`. Always advance with live game time and hold the pose during hitstop.

- Damage resolves when a swing starts. Sample frame zero on that tick and follow through from there. The first two swings use `staffSwingDuration`. Each reaches the next contact pose at 92%, when the next input can take effect. The full turn lasts 1.25 times the base duration. The rule increments `comboStep` when the attack starts, so the active steps read 1, 2, 0.
- Use `chargeTime / chargeTimeSec` during wind-up, then start sweep or fore on the damage tick. Both releases follow the 0.22 s attack timer. The hat leaves on the throw event. Start catch on the actual catch event. The book uses cooldown and catch-window lengths as review clocks.
- The hand offer is a 2.5 s study. The current game ends the encounter in 2 s. Feed `1 - bossEndingTimer / bossEndingBeatSec` for the live ending. The other story poses use review timings where the simulation has no timer.

## Cost and checks

The sampler and joint setup together use under 20 KB of TypeScript. Both outfits, hand props, eyelids, expression, ponytail, side locks and split panels use one skeleton. The phone version draws 4,850 triangles in one draw by day and 5,910 in two by night. The closer kitchen model uses 11,006 and 13,014. No film data ships with the character.

Warm both outfits in the target scene before play. The review script counts backend pipeline creation after warming the two outfits, bench and two detail levels. The result applies to that lighting and material setup. Run the following checks locally.

```sh
npx vitest run tests/moPerson.test.ts tests/moMoves.test.ts
node scripts/mo-moves.mjs
node scripts/mo-moves.mjs --webgl
ROADMAP_SHOTS=/tmp/mo-reels node scripts/mo-moves.mjs --webgl --film
```

For film capture, set `FFMPEG` to a local FFmpeg with MJPEG input and VP8 output if it is outside the shell path. The script samples the full normalized range and adjusts the encoding rate to preserve each duration. The tests cover direct dash cancellation, swing joins, hat visibility and the floor through the sleeping curl. Cloth follows authored joint angles. It has no collision solver and small intersections with the legs and bench are possible.
