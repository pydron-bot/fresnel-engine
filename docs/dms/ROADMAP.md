# DMS roadmap: what is left

Gaps, realism phase status, other open work, targets and open questions. Per-phase detail is in [REALISM_PHASES.md](REALISM_PHASES.md). [← index](../DMS.md)

## Gaps the realism work closes

| # | Gap | What you see |
|---|---|---|
| G1 | **External "hand of god" forces:** pelvis uprighting torque (kp 1600, cap 520 N·m), height support up to 950 N, horizontal COM pull up to 180 N; get-up lift up to 2100 N plus direct `angVel` writes | holds impossible lean angles, shrugs off shoves, rises as if on a wire |
| G2 | **Symmetric constant torque caps:** one `maxTorque` per joint, same both ways, any angle or speed | ankle resists backward pushes as well as forward (real dorsiflexion ≈ ¼ of plantarflexion); fast moves as strong as slow |
| G3 | **Symmetric joint limits:** hip and shoulder are circular cones | hip hyperextension, arm behind the back |
| G4 | ~~Zero-latency feedback~~ — **closed in R1** (voluntary delay still below human range) | |
| G5 | **Coarse rig:** 15 bodies, no toes, hands or clavicles | no heel-off or push-off, no palm bracing, no push-up in get-up, no shrug |
| G6 | **No persistent damage or fatigue** in reactions | a leg shot leaves no weak leg; exertion never tires |
| G7 | **No anticipation** | car hits and ledge approaches look like surprises |
| G8 | **Hand-authored poses** as the motion source | plausible but stylised |
| G9 | ~~No realism metric~~ — **closed in R0** (ranges still approximate) | |

## Realism phases

| Phase | Gap | Status |
|---|---|---|
| **R0** [Measure](REALISM_PHASES.md#r0--measure-realism-first-remaining) | G9, sizes G1 | **0.1, 0.2, 0.3 (first cut), 0.5 done · 0.4 open** |
| **R1** Delay and noise | G4 | **done (first cut)** |
| **R2** Muscle model | G2, G3 | open |
| **R3** Remove the hand of god | G1 | open (needs R2) |
| **R4** Rig fidelity | G5 | open |
| **R5** Damage and fatigue | G6 | open (needs R2) |
| **R6** Anticipation | G7 | open (needs R2 co-contraction) |
| **R7** Mocap as source | G8 | open (needs R3) |

```
R0 ─┬─> R1
    ├─> R2 ──> R3 ──> R7
    └─> R4 ───┘  │
          R5 ────┘   R6 (needs R2 co-contraction)
```

## Other open work (not in the realism plan)

- **Original-plan testbed scenarios not yet built as batch scenarios:** car bumper and hood roll at 15 / 30 / 50 km/h,
  crowd domino (10 characters under `RagdollBudgetPool`, tier caps, XPBD → Verlet fallback, CPU budget), 2 m / 5 m ledge
  drops, gunshot anatomy while walking.
- **Learned policies:** rollout-trained (RL / AMP / DeepMimic-style) policies beyond the current distilled residuals, if
  ever needed for acrobatics that are tedious as state machines. Gated on < 100 KB weights, deterministic playback and
  artist-tunable style.
- **Curbside integration:** multi-character, vehicle impacts, LOD hand-off between XPBD and Verlet ragdolls.
- **Parked items** in [STATUS.md](STATUS.md): box-aware pelvis height + teeter retune, carried-preset time source,
  contact transform caching.

## Targets that must keep holding

| Metric | Target |
|---|---|
| CPU per full XPBD DMS character | < 0.35 ms |
| Phone tier (Curbside `bench:ci`) | ≤ 165 draws, ≤ 310k tris, 0 mid-game compiles |
| Max recoverable push (standing / walking) | ≥ 250 N for 0.2 s without falling |
| 10,000 randomized stress steps | 0 NaNs, 0 joint explosions, 0 floor tunneling |

## Open questions

1. Will a game built on this be sold? That decides whether LAFAN1 / AMASS can be more than validation references.
2. Per-character cost budget for the 21-body rig (crowds in Curbside?).
3. Should assist stay as an "arcade" profile per game, or be removed outright once R3 lands?
