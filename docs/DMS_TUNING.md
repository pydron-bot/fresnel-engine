# Tuning DMS

How to change how DMS characters move and prove the change is better. Everything here works on one
`DmsSupervisor` (one character); settings are per character.

## 1. Find the setting

Every feel constant is a named setting with a range, unit and description:

```ts
dms.tunables.keys();                 // 'getUp.timeout', 'shot.torsoCurl', 'balance.stepTriggerDist', 'blend.shot.in', …
dms.tunables.spec('getUp.timeout');  // { label, min, max, unit, description }
dms.tunables.set('getUp.timeout', 4); // clamped to the range, applies on the next step
dms.tunables.reset('getUp');          // a key, a group, or everything
dms.tunables.toJSON();                // only what you changed
```

`npm run dms:batch -- --list` prints every key with its default, range and description.

Groups: the behavior settings (`general`, `windmill`, `arms`, `lean`, `headLook`, `shot`, `catchFall`, `electrocute`,
`onFire`, `writhe`, `getUp`, `rollUp`, `relax`, `smartFall`, `teeter`, `collision`, `fallOverWall`, `grab`, `carried`,
`underwater`), plus `supervisor`, `balance`, `bullets`, `bulletsExtra`, `shotArms`, `injuredArm`, `pointGun`,
`fallOverWallConfig`, `collisionReaction` and `blend.<behavior>` (joint hand-over times). Changed settings survive
`resetCharacterState()`.

## 2. Try it live in the lab

`examples/features/active-ragdoll` → **Tuner** (or `T`):

- **Tune** — sliders for every setting; hover a name for what it does, double-click to reset; `•` = changed.
  Export / Import saves the changed settings as JSON.
- **Graphs** — the last seconds of the run: which behaviors were active, balance state, two plots (capture-point
  offset against the step trigger, pelvis height against the fall height, …) and a joint heatmap of how far each joint
  is from its target or how much of its torque it needs (red = saturated). Hover for values and the events at that
  moment; Freeze to hold still.
- **Events** — what started and ended and why, e.g.
  `end getUp — timed out upright after 3.2 s, handed over unsettled (capture point 0.31 m, 1 foot/feet down)`.

The same log is on the supervisor in code: `dms.events.all()`, `formatDmsEvent(e)`, `dms.events.onEvent(fn)`.

## 2b. Studio modes (the mode pill in the lab bar, or `?mode=`)

Each clears the arena and puts the DMS character on an empty stage, close up:

- **Character view** (`?mode=character`) — trigger a preset (auto-repeat, speed), joint markers coloured by torque
  load (green → red = maxed out) or target error, and the settings of whatever is running listed right there.
  *Snapshot pose* copies the body's current pose into the Pose studio.
- **Pose studio** (`?mode=pose`) — the character is held by the hips; set each joint's pitch / yaw / roll, mirror
  left ↔ right, and save named poses (kept in the browser; Export / Import JSON).
- **Recipe builder** (`?mode=recipe`) — a reaction as data: phases of poses with tone, blend, duration and "until
  grounded / airborne / settled", plus an optional start push, played on the balancing character. *Copy code* gives
  the `dms.send('playRecipe', { recipe, poses })` line to use in a game — no supervisor code needed for a new flinch or
  stagger. Engine side: `src/physics/dmsRecipe.ts` (`DmsPose`, `DmsRecipe`, `RecipeBehavior`, built-in poses and
  recipes).
- **A/B compare** (`?mode=compare`) — two characters run the same preset at the same moment: A with pinned settings,
  B with the current ones (the Tuner edits B). Runs are deterministic, so any difference is the settings; the panel
  lists what differs and how each run ended.

Two-finger drag (right-drag on desktop) pans the view and stops the camera following; **◎ Recentre** resumes.

## 3. Prove it at scale

One run proves nothing: these characters are chaotic, and a tweak that fixes the run you watched breaks another.
The batch runner plays a scenario many times with seeded variation and scores every run:

```sh
npm run dms:batch -- --scenario knockdown --runs 48
npm run dms:batch -- --all --runs 24 --tune dms-tune.json          # the lab's Export
npm run dms:batch -- --all --runs 24 --set getUp.timeout=4         # or individual settings
npm run dms:batch -- --scenario knockdown --sweep getUp.timeout=2.4,3.2,4.5
npm run dms:batch -- --scenario dropped --failures                 # each failed seed and why
```

Scenarios: `shove` (10–60 N·s push, should stay up), `knockdown` (should get up and stay up), `shot`, `dropped`
(carried, then dropped), `ledge` (pushed toward a 1 m drop, should stay on it), and `preset:<id>` for any DMS preset.
Columns: success, fell, re-fell (fell again after standing up), time to stand (median / p90), get-up timeouts (share of
get-ups handed over by the timeout instead of settling), gave up, max capture-point offset, end jitter (≈ 0 at rest,
thrashing ≫ 1), leg torque saturation.

The Tuner's **Copy batch command** gives you this command with your current changes.

### Baseline

`docs/dms-baseline.json` holds the current numbers (24 runs per scenario, seed 1). Check a change against it — exit
code 1 and a list of what got worse if success, re-fall or give-up rates moved by more than one run, the median time to
stand grew by more than 15 %, or end jitter by more than 50 %:

```sh
npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json
```

When a change is an improvement, rewrite it with `--write-baseline docs/dms-baseline.json` and commit it with the
change.

### Realism score

Success rates say a character copes; they don't say it moves like a person. `--realism` runs three probes (quiet
standing, a 0–150 N·s chest push in a random direction, the `knockdown` scenario) and compares measurements with
human reference ranges ([plan](DMS_REALISM_PLAN.md), Phase 0):

```sh
npm run dms:batch -- --realism                                     # 24 runs per probe (48 pushes), ~8 s
npm run dms:batch -- --realism --set balance.assist=0.5            # tunables apply as usual
npm run dms:batch -- --realism --baseline docs/dms-realism-baseline.json
```

| metric | what is measured |
|---|---|
| quiet sway RMS / speed | horizontal COM sway after 2 s of standing (median of runs) |
| step onset | push start to first foot-off (a foot out of contact for 3 frames) |
| first step length | that foot's horizontal travel from liftoff to touchdown |
| step / fall threshold | push Δv (impulse ÷ body mass) that best separates runs that did / didn't step (fall); also split forward / backward, for information |
| fall duration | falling reaction start to first pelvis / spine / chest contact |
| head impact speed | p90 of the head's speed at its first ground contact, over falls |
| rise time | get-up start to standing, in `knockdown` |
| assist power | external assist work (`rig.assistStats`) per simulated second |

A metric scores when it has a range and a value; the score is the share in range. **The ranges in
`DMS_REALISM_REFERENCES` (`src/physics/dmsRealism.ts`) are approximate literature values**: each names the source to
take the real figures from, and should be replaced from it before you tune against that metric.

### Sensorimotor delay (`sense.*`)

Balance acts on what it sensed a moment ago, not on the current frame (`BalanceSenseConfig`, realism plan Phase 1):

| tunable | default | what it delays |
|---|---|---|
| `sense.stepDelay` | 0.15 s | the protective-step decision (human step initiation ≈ 0.2–0.3 s to foot-off) |
| `sense.voluntaryDelay` | 0.05 s | stepping decisions, foot placement and standing correction (human ≈ 0.1–0.15 s) |
| `sense.noise` | 0.001 m | noise on the sensed COM (velocity 4× per second); seeded, so batch runs stay deterministic |
| `shotArms.reachDelay` | 0.2 s | the hand reaching for a wound |

Foot contacts and fall detection are never delayed. A step is judged only once the delayed view includes its
landing (otherwise a mid-swing view orders a needless next step). Set all three `sense.*` to `0` for the old
instant sensing. `voluntaryDelay` above ~0.05 s still costs too many shoves (0.1 s: shove 88 %) while the pelvis
assist and SIMBICON foot placement need fresh state; raising it to the human range is part of Phase 3.

`--baseline` fails (exit 1) when the score drops or a metric that was in range leaves it. Rewrite the baseline with
`--realism --write-baseline docs/dms-realism-baseline.json` when a change improves realism.

## Recording a run yourself

`new DmsRecorder(seconds * 60).attach(dms)` records every step (no allocation): `value(series, k)`, `mask(k)`,
`jointError(k, j)`, `jointLoad(k, j)`, `spans()`, `toCSV()`. `rig.motorLoad[j]` is the torque-cap load of the last step.
