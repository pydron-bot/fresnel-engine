# DMS Realism Plan

**Baseline:** `main` @ `d6c4b02` (v7.14.0). Status: in progress: Phase 0.1-0.3 and 0.5 done (7.15.0-7.16.0), Phase 1 done (7.16.0); 0.4 and Phases 2-7 open.

Goal: DMS characters that move like people. Today they hold correctness (the
[review plan](DMS_REVIEW_AND_FIX_PLAN.md) and [tuning tools](DMS_TUNING.md) made them stable and measurable), but
several systems make them read as puppets. This plan lists those gaps, the order to close them, how each is proven,
and which open data to use.

> Figures quoted below (torques, latencies, times) are approximate literature values to start from. Each phase
> replaces them with numbers taken from the cited source before tuning.

---

## Where realism is lost today

| # | Gap | Where | What you see |
|---|-----|-------|--------------|
| G1 | **External "hand of god" forces.** Standing balance adds a pelvis uprighting torque (kp 1600, cap 520 N·m), height support (up to 950 N) and a horizontal COM pull (up to 180 N). Get-up lifts with body weight + up to 2100 N and writes pelvis `angVel` directly. | `balanceController.ts` L578, L657; `dmsSupervisor.ts` L1371-1393 | Holds impossible lean angles, shrugs off shoves, rises as if on a wire. |
| G2 | **Muscles are symmetric constant torque caps.** One `maxTorque` per joint, same in both directions, at any angle and speed. | `articulatedBody.ts` `solveJointMotor` (L1509), joint table (L590) | Ankle resists backward pushes as well as forward ones (real dorsiflexion is ~¼ of plantarflexion); fast moves are as strong as slow ones. |
| G3 | **Symmetric joint limits.** Hip swing is a 1.35 rad cone in every direction; shoulder likewise. | joint table (L590) | Legs and arms reach poses a body cannot (hip hyperextension, arm behind the back). |
| G4 | **Zero-latency, noise-free feedback.** Controllers read the exact current state. | `balanceController.ts`, behaviors | A hit and the response start on the same frame: robotic. `shotArms.reachDelay` defaults to 0. |
| G5 | **Coarse rig.** 15 bodies: no toes, no hands, no clavicles. | `articulatedBody.ts` | No heel-off/push-off or tiptoe teeter, no palm bracing or push-up during get-up, no shrug or overhead reach. |
| G6 | **No persistent damage or fatigue in reactions.** Injury/fatigue exist only as hybrid-tracker locomotion modifiers. | `dmsHybridTracking.ts` | A leg shot doesn't leave a weak leg; exertion never tires the character. |
| G7 | **No anticipation.** Characters only react, never brace for a visible threat. | supervisor | Car hits and ledge approaches look like surprises every time. |
| G8 | **Hand-authored poses as the motion source.** | `dmsRecipe.ts`, presets | Reactions are plausible but stylised; ceiling on naturalness. |
| G9 | **No realism metric.** `dms:batch` scores success, not human-likeness. Time to stand is 4.2-5.2 s median (healthy adults ≈ 2-3 s); 17-21 % of get-ups hand over by timeout. | `dmsBatch.ts`, `dms-baseline.json` | "Realistic" is judged by eye. |

---

## Phase 0 — Measure realism first (G9, and the size of G1)

Nothing else is provable without this.

1. **Assist work column.** Have `ArticulatedHumanoid` accumulate the work (J) and impulse (N·s) done by external
   assists (`applyGroundAssistSubstep`, get-up lift, direct velocity writes) per run; report it in `dms:batch`.
   Target for later phases: near zero.
   *Done in 7.15.0: `assist (J)` / `assist (N·s)` columns, `ArticulatedHumanoid.assistStats`.*
2. **`assist=0` baseline.** Run `--all --runs 48` with `balance.assist=0` and get-up assist 0; record which
   scenarios collapse. This sizes Phase 3.
   *Done in 7.16.0 (with Phase 1 sensorimotor delay on; seeds 1-48, same pattern on 1001-1048). Numbers in
   [`dms-assist0-baseline.json`](dms-assist0-baseline.json) (`--set balance.assist=0 --set supervisor.getUpAssist=0`).
   **Every scenario collapses (0 % success, 100 % fell).***

   | Scenario | Default: success / stand (med) / assist | `assist=0` | `balance.assist=0` only | `getUpAssist=0` only |
   |----------|------------------------------------------|------------|-------------------------|----------------------|
   | shove     | 98 % / — / 556 J, 87 N·s          | 0 %, fell 100 % | 0 %, re-fell 17 % | 98 % |
   | knockdown | 100 % / 5.00 s / 1651 J, 1872 N·s | 0 %, gave up 100 % | 0 %, re-fell 100 % | 0 %, gave up 100 % |
   | shot      | 100 % / 4.35 s / 1029 J, 608 N·s  | 0 %, gave up 100 % | 0 %, re-fell 100 % | 63 % (35 % gave up) |
   | dropped   | 100 % / 4.78 s / 1566 J, 1741 N·s | 0 %, gave up 100 % | 0 %, re-fell 100 % | 0 %, gave up 100 % |
   | ledge     | 98 % / — / 173 J, 44 N·s          | 0 %, fell 100 % | 0 %, fell 100 % | 98 % |

   What collapses, and why:
   - **Quiet standing.** With `balance.assist=0` the character cannot stand still: with no push at all it leaves
     balance after a median 3.2 s (12/12 seeds). Pushes of 10-20 N·s only bring that forward (median 2.5-2.6 s).
     So shove and ledge failures are not push failures, and Phase 3 item 1 starts from zero, not from "weak pushes".
   - **Get-up.** With `supervisor.getUpAssist=0` no get-up ever finishes: every attempt times out in the `rise`
     stage after 3.2 s and the supervisor gives up after 3 attempts. Joint torques alone never lift the pelvis.
   - With balance assist off but get-up assist on, the lift does stand the character (median 3.8-24.6 s), but it
     falls again (re-fell 100 % after knockdown, shot, dropped), and assist work rises 2.5-5.5× (e.g. knockdown
     1651 → 5035 J) from repeated get-ups.
   - `fallOverWallConfig.assist=0` on top changes nothing: no built-in scenario uses fall-over-wall.
3. **Realism score** (`dms:batch --realism`), each metric compared with a reference range from the data below:
   - push magnitude (N·s, by direction) at which a person steps, and at which they fall;
   - step onset latency after a push; first-step length vs push size;
   - quiet-standing sway (COP/COM path length and RMS) vs Santos & Duarte;
   - time to stand from supine / prone; phases used;
   - fall duration and peak head-impact speed;
   - assist work (item 1).
   Each metric reports value, reference range and an in-range flag; the score is the share in range.
   *Done (first cut): `dms:batch --realism`, `src/physics/dmsRealism.ts`. All but the phases used in a get-up;
   supine / prone not yet split. Ranges are still the approximate ones; see `docs/DMS_TUNING.md`.*
4. **Reference clips.** Load BVH (three.js `BVHLoader`) retargeted onto the 18-bone humanoid, and add a compare view
   to the Studio A/B mode: sim vs clip, with per-joint angle error over time. Start with fall-and-get-up and
   push-recovery clips.
5. Commit the new numbers to `docs/dms-realism-baseline.json`; `--baseline` fails on regressions as today.
   *Done: `--realism --baseline docs/dms-realism-baseline.json`.*

**Done when:** the score runs in CI-style batch mode and the current engine has a recorded realism baseline.

## Phase 1 — Sensorimotor delay and noise (G4)

Cheapest visible win.

- A per-character ring buffer of sensed state (COM, COM velocity, ICP, pelvis/torso orientation, contacts). Controllers
  read delayed views:
  - reflex stiffening (stretch reflex): ≈ 30-50 ms;
  - corrective balance torques: ≈ 100-150 ms;
  - protective step initiation: ≈ 200-300 ms;
  - arm protective reach / wound reach: ≈ 150-300 ms (raise `shotArms.reachDelay` default).
- Small sensory noise (seeded, so batch runs stay deterministic).
- Tunables: `sense.reflexDelay`, `sense.voluntaryDelay`, `sense.stepDelay`, `sense.noise`.
- Expect stability to drop; retune via `--sweep` and validate on unseen seeds (`--seed 1001`, `2001`).

**Done when:** step onset latency in the realism score is in range, shove success stays ≥ baseline − 1 run.

*Done (first cut, `feat/dms-sense-delay`): `sense.stepDelay` 0.15 s, `sense.voluntaryDelay` 0.05 s, `sense.noise`
0.001 m, `shotArms.reachDelay` 0.2 s. Step onset 0.05 → 0.21 s; realism score 50 → 80 %; shove 96 % (seed 1). Pooled
over seeds 1 / 1001 / 2001, shove + ledge success is 567 vs 588 (sum of six percentages), ≈ 0.8 run per suite below
no delay; seed 1001 alone loses 4 shove runs. Not done: `voluntaryDelay` in the human 0.10–0.15 s range (needs Phase 3:
the assist and foot placement depend on fresh state), and `reflexDelay` (no reflex stiffening to delay until Phase 2's
co-contraction). A forward model (extrapolating the delayed state) was tried and made shove success worse.*

## Phase 2 — Muscle model (G2, G3)

In `solveJointMotor` and the joint table:

- **Per-axis, per-direction torque caps.** Starting values (peak isometric, adult male, approximate):
  ankle plantarflexion 150-200 / dorsiflexion 40-50 N·m; knee extension ≈ 250 / flexion ≈ 120; hip extension
  ≈ 250 / flexion ≈ 180; shoulder and elbow similarly split. Replace with Anderson et al. 2007 fits.
- **Torque-angle and torque-velocity scaling** (Hill-type): torque falls toward zero at high shortening speed and
  rises ≈ 1.3-1.5× when the muscle is lengthening. Cheap closed form per joint direction.
- **Stiffness from co-contraction:** separate "activation" (net torque) from "co-contraction" (stiffness) so
  anticipation and fear can stiffen without moving the joint.
- **Asymmetric joint limits:** elliptical/asymmetric swing cones (hip flexion ≈ 2.1 rad, extension ≈ 0.35 rad,
  abduction ≈ 0.8 rad) from normative ROM tables (Soucie 2011) and the OpenSim model.
- Keep `motorLoad` meaning "share of the cap available *in that direction at that speed*".

**Done when:** realism score push thresholds show the forward/backward asymmetry; no regression in stability
suites. Coordinate with `fix/xpbd-motor-damping` (in progress in the main checkout) — same solver function.

## Phase 3 — Remove the hand of god (G1)

Using the Phase 0 `assist=0` results:

1. **Standing strategies driven only by joint torques:** ankle strategy (small sway), hip strategy (larger), stepping
   (existing ICP stepping), then arm windmill / grab / brace. Ankle torque must respect Phase 2's weak dorsiflexion,
   which naturally triggers earlier backward steps.
2. **Contact-driven get-up** as a phase machine, chosen by body orientation:
   - prone: push-up → hands and knees → kneel → half-kneel → stand;
   - supine: roll to side, or sit-up → hand plant → squat → stand;
   - side: elbow/hand push → kneel → stand.
   Each phase is a recipe (pose targets + "until grounded/settled" conditions, as in `dmsRecipe.ts`) with hand and
   knee contacts carrying load. Phase 4's hands make this far easier.
3. **Assist becomes a capped residual**, default `balance.assist` ≤ 0.2 and get-up assist ≤ 0.2, kept as a tunable
   for arcade feel. Report assist work in every batch run.

**Done when:** default assist work is ≥ 80 % lower than the Phase 0 baseline; time to stand in range (≈ 2-3 s);
success rates within one run of baseline.

## Phase 4 — Rig fidelity (G5)

- **Toes** (2 bodies, hinge): heel-off and push-off in steps, tiptoe on ledges, better teeter.
- **Hands** (2 bodies, wrist swing-twist): palm contacts for bracing, push-ups, grab targets; wrist injury risk
  later.
- **Clavicles** (2 bodies, small swing): shrug, overhead reach, more natural arm-raise.
- Masses and inertias from de Leva (already used); limits from Phase 2 sources. Update `HumanoidRig` posing,
  presets, recipes, pin slots, learned-policy observation size (retrain/distil), and the inspector.

**Done when:** 21-body rig passes all DMS suites; frame cost measured per character (budget: ≤ 1.4× today).

## Phase 5 — Persistent damage and fatigue (G6)

- Per-region condition (head, torso, each arm, each leg): health and fatigue in [0..1], owned by the supervisor,
  surviving behavior changes until healed/reset.
- Damage lowers that region's torque caps (Phase 2) and changes reactions: a leg hit buckles that knee and biases
  steps onto the good leg; an arm hit drops the arm and adds guarding (hold wound).
- Fatigue accumulates from `motorLoad` saturation over time and recovers at rest; it lowers caps and slows
  reactions.
- Feed the same state into the hybrid tracker's existing `injury` / `fatigue` modifiers so locomotion and reactions
  agree.

## Phase 6 — Anticipation and bracing (G7)

- A `threat` input (position, velocity, kind) from the game or environment probes.
- Responses scaled by time to impact: co-contraction (Phase 2), wider stance, lower COM, turn away / protect head,
  step back from edges early. Hooks: `blockStepsToward`, `addLean`, `addHipsOffset`.
- Unseen hits get no bracing — the contrast is the point.

## Phase 7 — Mocap as the motion source (G8)

- Make hybrid tracking of captured animation the default for idle and locomotion; physics reactions deviate from
  it and blend back.
- Recipes and get-up phases sourced from clips (key poses extracted from mocap, not hand-set).
- Only shippable-licence data goes into the game (see below).

---

## Open data

Licences must be re-read before use; entries marked *verify* are from memory.

### Motion capture

| Source | Use | Licence |
|--------|-----|---------|
| CMU Graphics Lab Motion Capture Database (BVH conversions available) | Locomotion, jumps, some stumbles/falls; shippable reactions | Free incl. in commercial products; raw data may not be resold |
| Ubisoft La Forge LAFAN1 | Fall-and-get-up and other high-quality clips; **get-up reference** | CC BY-NC-ND 4.0 — reference/validation only unless non-commercial |
| Mixamo (Adobe) | Falls, hit reactions, get-ups, stumbles | Free to use in projects; no redistribution of raw files; account download |
| 100STYLE | 100 locomotion styles (tired, injured, crouched) for Phase 5 gaits | CC BY 4.0 (*verify*) |
| AMASS, Bandai Namco Research Motion Dataset | Large variety | Non-commercial / research only |

### Human measurement data (realism score)

| Source | Use | Licence |
|--------|-----|---------|
| Moore, Hnat & van den Bogert 2015, PeerJ — gait with mechanical perturbations (mocap + force plates) | Push response, step onset, step length | CC0 (*verify*) |
| Santos & Duarte 2016, PeerJ — public data set of human balance evaluations | Quiet-standing sway (Phase 1 noise/stiffness) | CC BY 4.0 (*verify*) |
| Fukuchi et al. 2018, PeerJ — overground and treadmill walking | Normal gait reference | CC BY 4.0 (*verify*) |
| Published reactive-stepping and floor-rise studies | Push thresholds, latencies, time to stand, fall duration, head impact speed | Facts/figures usable with citation |

### Muscle and joint parameters

| Source | Use | Licence |
|--------|-----|---------|
| Anderson et al. 2007 — joint torque-angle-velocity surfaces (hip, knee, ankle) | Phase 2 cap curves | Published parameters, cite |
| OpenSim models (e.g. Rajagopal 2016 full-body) | Strength, ROM, segment data | Software Apache 2.0; models mostly CC BY (*verify per model*) |
| Soucie et al. 2011 — normative joint ROM | Phase 2 asymmetric limits | Published figures, cite |
| de Leva 1996 | Segment masses/inertia (already used) | Published figures |
| MyoSuite (Meta), LocoMuJoCo | Musculoskeletal models and mocap-driven humanoid tasks to compare against | Open source (Apache 2.0 / MIT, *verify*) |

**Known gap:** real, unplanned fall kinematics are essentially unavailable (ethics). Falls are validated against
staged-fall clips (LAFAN1, Mixamo, CMU) plus published fall-duration and impact numbers.

---

## Order and dependencies

```
Phase 0 (measure) ─┬─> Phase 1 (delay)
                   ├─> Phase 2 (muscles) ──> Phase 3 (no hand of god) ──> Phase 7 (mocap source)
                   └─> Phase 4 (rig) ───────┘        │
                                    Phase 5 (damage) ┘   Phase 6 (anticipation, needs Phase 2 co-contraction)
```

Run big phases one at a time (quota), each on its own branch with the usual version bump, CHANGELOG entry and tag.
Every phase: tune with `dms:batch --sweep` on seeds 1-48, validate on unseen seeds, update both baselines.

## Open questions

1. Will a game built on this be sold? Decides whether LAFAN1/AMASS can be more than validation references.
2. Per-character cost budget for the 21-body rig (crowds in Curbside?).
3. Should assist stay available as an "arcade" profile per game, or be removed outright once Phase 3 lands?
