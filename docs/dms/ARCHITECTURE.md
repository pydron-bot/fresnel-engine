# DMS architecture

How the system is put together: layers, files, supervisor rules, pin slots. [← index](../DMS.md)

```mermaid
flowchart TD
    ENV["Environment and spatial probes<br/>(heightfield, boxes/stairs, cylinders, water, grab edges)"] --> SENS["Body sensors<br/>COM, momentum L, foot contacts, capture point"]
    SENS --> DELAY["Sensorimotor delay and noise<br/>(sense.*)"]
    DELAY --> SUP["DmsSupervisor<br/>priority arbitration, body-region masks, transition table"]
    SUP --> BAL["Balance and stumble<br/>SIMBICON or R3 learned policy"]
    SUP --> REACT["Reactions<br/>shot, threat, catchFall, smartFall, teeter, grab, writhe, get-up ..."]
    SUP --> REC["Recipes<br/>poses as data"]
    SUP --> HYB["Hybrid tracking<br/>clip + low-gain FEL, learned policy"]
    BAL & REACT & REC & HYB --> BLEND["Joint hand-over blending"]
    BLEND --> MOT["Force-limited, R2 muscle-model PD motors"]
    MOT --> SOLV["XPBD solver<br/>21 bodies, 20 joints, friction contacts"]
    SOLV --> POSE["18-bone HumanoidRig<br/>interpolated between fixed steps"]
```

## Files

| Layer | File | Role |
|---|---|---|
| Solver | `src/physics/articulatedBody.ts` | 21 bodies, 20 joints (swing-twist / hinge + hands, toes, clavicles), R2 muscle-model motors, Coulomb + static friction, box / cylinder / heightfield contacts, pins, water, `assistStats`, `motorLoad` |
| Balance | `src/physics/balanceController.ts` | SIMBICON 4-state stepping, capture point, lean / hips / crouch / block / leg-damage requests, sensorimotor delay |
| Learned Core | `src/physics/dmsBalancePolicy.ts`, `dmsGetUpPolicy.ts` | R3 zero-assist `TinyMlpPolicy` neural balance (`2.95 KB`) and get-up (`3.9 KB`) controllers wired into `DmsSupervisor` |
| Supervisor | `src/physics/dmsSupervisor.ts`, `dmsCore.ts` | behavior arbitration, transition table (`DMS_BEHAVIOR_RULES`), fixed timestep, joint blending (`dmsMotorBlend.ts`), pin ownership |
| Behaviors | `src/physics/dmsExtendedBehaviors.ts` | lean, headLook, pointArm/Gun, teeter, collision reaction, windmill, fallOverWall, smartFall, rollUp, relax, grab, carried, underwater, status effects |
| Anticipation | `src/physics/dmsAnticipation.ts` | `threat` message → time to impact → co-contraction, defensive crouch, lean/hips shift, step-blocking, arm guard (R6); `DmsSupervisor.anticipation` |
| Condition | `src/physics/dmsCondition.ts` | per-region health and fatigue (R5); `DmsSupervisor.condition` scales motor strength, drives `setLegDamage()`, feeds `LocomotionModifiers` |
| Data & BVH | `dmsRecipe.ts`, `dmsPresets.ts`, `bvhRetarget.ts` | poses and recipes (`playRecipe`); preset library; BVH clip parsing, 21-body retargeting & joint-angle comparison |
| Tracking | `dmsHybridTracking.ts`, `dmsLearnedPolicy.ts` | clip tracking + FEL + locomotion modifiers (`syncCondition`); tiny MLP maneuver policy |
| Tools & Training | `dmsTune.ts`, `dmsEvents.ts`, `dmsRecorder.ts`, `dmsBatch.ts`, `dmsRealism.ts`, `scripts/dms-batch.ts`, `scripts/dms-train*.mjs`, `scripts/dms-optimize*.mjs` | see [TOOLS.md](TOOLS.md) |
| World | `environmentReaction.ts`, `character.ts` | walk-up-stairs, hand-out-at-wall, hop-over-low-things, stand-up |
| Lab | `examples/features/active-ragdoll/` (`main.ts`, `fineMotorInspector.ts`, `dmsTuner.ts`, `studio.ts`) | sandbox, Fine Motor Inspector, Tuner, Studio |

## Supervisor rules worth knowing

- **Roles.** Every behavior is a `base`, `overlay`, `balanceModifier` or `request`. Exactly one base behavior runs at
  a time; the supervisor derives all transitions from the table, not per-message exit lists.
  `tests/dmsTransitions.test.ts` sends every ordered pair of 24 messages and checks the invariants each frame.
- **Order.** A `prepare()` pre-pass issues balance modifiers (lean, hips, block) before `balance.update()`, so they act
  the same frame. Every motor's `worldSpace` / `driveParentWorld` is reset at the start of each step.
- **Fixed timestep.** `DmsSupervisor.step(frameDt)` runs whole fixed steps (1/60 s, at most 4 per frame). The same
  reaction plays out identically at 30, 60 or 144 fps. Render between steps with `interpolationAlpha`.
- **Joint blending.** When a different behavior takes over a joint, its target eases over from the last value instead
  of jumping (reflexes fast, balance within 0.06 s). `motorBlend: 0` turns it off.
- **Motors.** `solveJointMotor` is an implicitly damped PD constraint (`MOTOR_DAMPING_TAU`) capped at
  `maxTorque·h²`; `motorLoad` reports the share of the cap used (≥ 1 = saturated).

## XPBD pin slots (`ARTICULATED_PIN_SLOTS = 10`)

| Slot | Owner |
|---|---|
| 0–1 | `GrabBehavior` left / right hand |
| 2 | `DmsLearnedTracker` vault hand-plant |
| 3 | Fine Motor Inspector drag / tether |
| 4–5 | hand restraints (`configureConstraints`) |
| 6–7 | `CarriedBehavior` pelvis / chest |
| 8–9 | ankle restraints |

`clearSupervisorPins()` clears only 0, 1 and 4–9. `resetCharacterState()` restores `fallingReaction`, `autoTeeter` and
`autoCollisionReaction` to the values the supervisor was created with.
