# DMS Implementation Review & Remediation Plan

**Baseline:** `main` @ `9c6ed2f` (v7.10.0) — all 68 existing DMS unit tests pass (`11` test files, `8.26 s`).

This review audits the full Dynamic Motion Synthesis stack across four layers:
1. Core XPBD solver & SIMBICON balance ([articulatedBody.ts](../src/physics/articulatedBody.ts), [balanceController.ts](../src/physics/balanceController.ts), [dmsCore.ts](../src/physics/dmsCore.ts))
2. DMS supervisor & 36 behaviors ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts), [dmsExtendedBehaviors.ts](../src/physics/dmsExtendedBehaviors.ts))
3. Presets, hybrid tracking & learned policy ([dmsPresets.ts](../src/physics/dmsPresets.ts), [dmsHybridTracking.ts](../src/physics/dmsHybridTracking.ts), [dmsLearnedPolicy.ts](../src/physics/dmsLearnedPolicy.ts))
4. Active-ragdoll lab, environment reactions & fine motor inspector ([main.ts](../examples/features/active-ragdoll/main.ts), [fineMotorInspector.ts](../examples/features/active-ragdoll/fineMotorInspector.ts), [environmentReaction.ts](../src/physics/environmentReaction.ts), [character.ts](../src/physics/character.ts))

> **Note:** No mid-game shader compile issues or XPBD pin-slot index collisions with the inspector (slot `3`) were found. However, several physics math bugs, behavior transition conflicts, and lab wiring gaps explain lingering glitches in presets, stairs, hybrid walk, and reset flows.

---

## Summary of Findings by Severity

| Severity | Core Solver & Balance | Behaviors, Tracking & Presets | Lab, Env Reactions & Inspector | Total |
| :--- | :---: | :---: | :---: | :---: |
| **High** | 5 | 8 | 6 | **19** |
| **Medium** | 7 | 10 | 8 | **25** |
| **Low** | 3 | 5 | 3 | **11** |

---

## Phase 1 — Core XPBD Solver & Balance Correctness

Fix foundational physics, math, and state-hygiene bugs first so higher layers build on accurate constraints and contacts.

### 1.1 Rotated Box Colliders & Ground Sampling
- **Inverted `BoxCollider3D` yaw** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1528-L1535), [L1572-L1577](../src/physics/articulatedBody.ts#L1572-L1577)): `cos(-yaw)`/`sin(-yaw)` are combined with the 2D XY-plane rotation formula, double-negating the angle so every rotated OBB collides at `-yaw` relative to Three.js.
  - *Fix:* Use right-handed Y-up rotation (`rx = relX * c - relZ * s`, `rz = relX * s + relZ * c` with `c = cos(yaw), s = sin(yaw)` for world → local, and its transpose for local → world).
- **Ground height helpers** ([dmsCore.ts](../src/physics/dmsCore.ts#L101-L121)): `dmsGroundHeightAt()` ignores `BoxCollider3D.yaw`, and `dmsGroundUnderFeet()` computes a single `maxY = min(fl.y, fr.y) + 0.15`, clipping the higher foot's stair tread.
  - *Fix:* Rotate `(x - b.cx, z - b.cz)` into box-local XZ in `dmsGroundHeightAt()`, and query each foot with its own `foot.y + 0.15`.

### 1.2 Joint Limits & Contact Solver Math
- **Swing-twist limit bug** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1415-L1445)): `twistAngle = 2 * atan2(dot, qTwist.w)` mixes unnormalized `dot` with normalized `qTwist.w` (underestimating twist at large swing angles), and twist correction rotates `j.axis` by parent `a.quat` instead of child `b.quat` (causing sideways swing when arms/legs are raised).
  - *Fix:* Compute `twistAngle = 2 * atan2(dot, qRel.w)` (or project normalized `qTwist` onto `j.axis`) and apply twist correction about `j.axis` rotated by `b.quat`.
- **Stale contact point in friction & anchoring** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1642-L1677)): `r` and `pWorld` are not refreshed after normal penetration correction, so Coulomb friction and `setAnchor()` use the pre-correction penetrating point.
  - *Fix:* Recompute `r` and `pWorld` after applying the normal impulse before tangential friction and anchor update.
- **Cylinder collider caps** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1585-L1600)): Finite cylinders (`maxY`) push top-landing probes radially outward instead of upward, and skip centerline hits (`dSq < 1e-8`).
  - *Fix:* Compare radial vs. top/bottom cap penetration and resolve along the minimum-penetration axis; use a fallback horizontal normal when `dSq < 1e-8`.
- **Hinge limit edge cases** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1388-L1398)): Refresh `axA` after alignment correction before measuring the hinge angle, and handle the `180°` antiparallel axis case.

### 1.3 Angular Momentum Conservation & Kinematic Body Guards
- **Velocity damping conservation** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L1764-L1779)): `applyJointVelocityDamping()` applies equal `±0.5 * damp * (w_b - w_a)` regardless of inertia ratio (e.g. 50:1 chest–neck).
  - *Fix:* Weight parent/child deltas by inverse inertia (`invI_a / (invI_a + invI_b)` and `invI_b / (invI_a + invI_b)`).
- **Kinematic body guards** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L807-L827), [L922-L955](../src/physics/articulatedBody.ts#L922-L955), [L1707-L1779](../src/physics/articulatedBody.ts#L1707-L1779)): `applyJointVelocityDamping`, `solveSelfCollisions`, `solvePinConstraint`, `applyImpulseAtBody`, `applyWholeBodyImpulse`, and `applyGroundAssistSubstep` all mutate `kinematic` bodies. Also clamp velocities on pure linear impulses in `applyImpulseAtBody` / `applyWholeBodyImpulse`.

### 1.4 Solver & Balance State Hygiene
- **`resetStanding()` leaks** ([articulatedBody.ts](../src/physics/articulatedBody.ts#L629-L664)): Clear `anchorStamp`, `groundAssist.active`, and `lastSubmersion` so teleported feet are not yanked back toward pre-reset static-friction anchors.
- **Plant-phase recovery stall** ([balanceController.ts](../src/physics/balanceController.ts#L386-L420)): Line 418 zeros `this.stableTime` in the same frame line 388 increments it whenever `icpOffset` is in `[0.85 * recoverDist, recoverDist)` or `comSpeedXZ` is in `[0.30, 0.42)`.
  - *Fix:* Guard line 418 with `else if (!stableCounted && this.state !== 'standing')`.
- **`BalanceController.reset()` leaks** ([balanceController.ts](../src/physics/balanceController.ts#L208-L222)): Reset `quietTime` and all 12 modifier/request fields (`hipsX/Z`, `blockX/Z`, `extraPitch/Roll`, `reqHipsX/Z`, `reqBlockX/Z`, `reqLeanPitch/Roll`).
- **Arm `maxTorque` restoration** ([balanceController.ts](../src/physics/balanceController.ts#L701-L724)): Write `m.maxTorque` for `SHOULDER_L/R` and `ELBOW_L/R` in `applyUpperBodyMotors()`.
- **Commanded yaw drift** ([balanceController.ts](../src/physics/balanceController.ts#L288-L304)): Don't immediately ease `facingYaw` back to planted feet on the frame after `desiredYaw` changes.

---

## Phase 2 — DMS Supervisor, Behaviors & Pin Ownership

Eliminate cross-behavior clobbering, deadlocks, and stale flags across the 36 behaviors.

### 2.1 Execution Order & Transition Hygiene
- **Eliminate 1-frame balance-modifier lag** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L1865-L1870)): `BalanceBehavior` (priority `10`) currently runs *before* `Lean` (`12`), `Teeter` (`16`), `CollisionReaction` (`18`), `PointArm` (`27`), and `PointGun` (`28`), delaying `addLean`/`addHipsOffset`/`blockStepsToward` by 1 frame.
  - *Fix:* Add a lightweight `prepareBalance()` pre-pass (or run balance-modifier queries before `bBalance.step()`), and keep `BalanceController.reset()` clearing queued requests.
- **Stop stale `worldSpace = true` leaks** ([balanceController.ts](../src/physics/balanceController.ts#L634-L652), [dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L595-L601), [L966-L1037](../src/physics/dmsSupervisor.ts#L966-L1037), [dmsExtendedBehaviors.ts](../src/physics/dmsExtendedBehaviors.ts#L994-L1002), [L1233-L1300](../src/physics/dmsExtendedBehaviors.ts#L1233-L1300)):
  - *Fix:* Reset `m.worldSpace = false` across all motors at the start of `DmsSupervisor.step()` (or whenever `bBalance` is not actively stepping) so no behavior can inherit a stale `worldSpace = true` swing hip/ankle.
- **Clean message transitions** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L1573-L1593), [L1823-L1855](../src/physics/dmsSupervisor.ts#L1823-L1855)):
  - `send('electrocute')` and `send('writhe')` must exit `bBalance` so external upright assist doesn't fight full-body status behaviors.
  - `send('catchFall')` and `send('getUp')` must exit conflicting active behaviors (`bBalance`, `bCarried`, `bFallOverWall`, `bUnderwater`, `bTeeter`, `bCollision`).
  - `applyConstraints()` (`handCuffsBehindBack`, [L1946-L1959](../src/physics/dmsSupervisor.ts#L1946-L1959)) should yield when `electrocute`, `writhe`, `onFire`, `shot`, or `bodyRelax` is active.
  - Fix `UnderwaterBehavior` exit so standing upright on dry ground returns to `bBalance` instead of forcing `enterFall()`, and remove the unreachable `bGetUp` check in step 4.

### 2.2 Behavior Logic Fixes
- **`PhysicalGetUpBehavior` on boxes/stairs** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L1126)): Replace `ctx.env.heightAt(...)` with `dmsGroundHeightAt(ctx.env, pelvis.pos.x, pelvis.pos.z, pelvis.pos.y + 0.3)` so getting up on a platform or staircase doesn't drive the rig into the floor.
- **`SmartFallBehavior` brace deadlock** ([dmsExtendedBehaviors.ts](../src/physics/dmsExtendedBehaviors.ts#L1195-L1227)): Allow transition from `'brace'` → `'settle'` when any torso/limb is grounded and body speed stays low (or after a brace timeout), not solely on `PELVIS.inContact`.
- **`PointGunBehavior` head-look & arm masking** ([dmsExtendedBehaviors.ts](../src/physics/dmsExtendedBehaviors.ts#L538-L693)): Implement `extra.lookAtTarget` (driving neck/head when not overridden), and dynamically yield `ARMS` claim when `onTarget === false` or yield the off-hand when `supportHand === false`.
- **`FallOverWallBehavior` face normal & velocity overwrite** ([dmsExtendedBehaviors.ts](../src/physics/dmsExtendedBehaviors.ts#L936-L1022)): Select the closest AABB face using exterior penetration distance without dividing by `hx`/`hz`, and replace the 3.5 s hard velocity lerp on all 15 bodies with a bounded torque/angular-impulse assist that respects wall contacts.
- **`GrabBehavior` aiming & purity** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L856-L902)): Aim shoulders/elbows toward `targets[0..1]` using `reachArm` instead of a fixed overhead Euler pose; make `canHandle()` side-effect-free; reset `duration`/`maxForce` when `autoGrab` triggers.
- **`ShotReactionBehavior` overlapping bullets** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L489-L495)): Maintain a small queue (e.g. up to 4 active bullet impulse ramps) so `shotBurst` doesn't drop remaining impulse from earlier shots.
- **Minor behavior polish**: Check `settledOnGround(ctx)` before `BodyRollUp`/`BodyRelax` hand off to `getUp`; re-probe `edgeDir`/`edgeDist` in `TeeterBehavior`; reset `WindmillState.fx/fz` on entry; gate `HeadLookBehavior` while `PhysicalGetUpBehavior` is active.

### 2.3 Pin Slot Ownership & `resetCharacterState()`
- **Scoped pin clearing** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L1418-L1456), [L1842-L1844](../src/physics/dmsSupervisor.ts#L1842-L1844)): Add `clearSupervisorPins()` clearing only supervisor-owned slots (`0, 1, 4, 5, 6, 7, 8, 9`), preserving inspector slot `3`. Suppress `autoGrab` when hand restraints (`4..5`) are active.
- **Complete `resetCharacterState()`** ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L1432-L1449)): Also reset `bPointGun.extra`, `bFallOverWall.config`, `bCollision.holdTime`, `config.autoTeeter`, `config.autoCollisionReaction`, `weapons`, and `WindmillState.fx/fz`, and exit `bGrab`/`bCarried` when their pins are cleared.

---

## Phase 3 — Hybrid Tracking, Learned Policy & Presets

### 3.1 `DmsLearnedTracker` & `TinyMlpPolicy`
- **Local-space `pelvis.angVel` fix** ([dmsLearnedPolicy.ts](../src/physics/dmsLearnedPolicy.ts#L653-L669)): Rotate `pelvis.angVel` by `this.qInv` before packing `obs[8..10]` so inference matches the pelvis-local teacher frame at all yaws and during `spinRecovery`.
- **OOD safety & training coverage** ([dmsLearnedPolicy.ts](../src/physics/dmsLearnedPolicy.ts#L354), [L491](../src/physics/dmsLearnedPolicy.ts#L491)): Clamp MLP residual outputs (e.g. `±0.45 rad`) and sample `localUp.y` across `[-1, 1]` during default residual policy distillation so inverted maneuvers (`diveRoll`) stay in-distribution.
- **Vault pin safety & slot separation** ([dmsLearnedPolicy.ts](../src/physics/dmsLearnedPolicy.ts#L605-L701)): Require hand proximity to `pinTarget` before latching, scale local anchor by `-rig.dims.lowerArm * 0.55`, clear only its own pin slot on `start()/stop()` instead of `clearAllPins()`, and check `bGrab.active` in `DmsSupervisor.getTelemetry().grabbing` ([dmsSupervisor.ts](../src/physics/dmsSupervisor.ts#L2000)).
- **Deserialization hardening** ([dmsLearnedPolicy.ts](../src/physics/dmsLearnedPolicy.ts#L102-L126), [L169-L203](../src/physics/dmsLearnedPolicy.ts#L169-L203)): Validate format version, byte length, and chained layer dimensions in `deserialize()`, and zero `outAction` if `layers.length === 0`.

### 3.2 `DmsHybridTracker`
- **Fix `poseBlendedHumanoidRig()` root/hips sync** ([dmsHybridTracking.ts](../src/physics/dmsHybridTracking.ts#L392-L433)):
  - In `fullActive` mode: zero `outBones.root` (or convert `pelvis.pos/quat` into `root`'s local frame) so `animBones.root` is not applied twice.
  - In `partialUpper` mode: sync `outBones.root` (or `hips`) to the XPBD rig's world origin/yaw so the rendered humanoid stays attached to the physics bodies, camera target, and inspector gizmo.
- **Kinematic sync & FEL fixes** ([dmsHybridTracking.ts](../src/physics/dmsHybridTracking.ts#L181-L182), [L290-L317](../src/physics/dmsHybridTracking.ts#L290-L317), [L524-L529](../src/physics/dmsHybridTracking.ts#L524-L529)):
  - Compute finite-difference `b.angVel` from previous `b.quat` → `qTmp` in `syncLowerBodyFromAnim`, and skip velocity differencing on frame 0 to prevent teleport spikes.
  - Guard `partialUpper` when `animBones` is omitted (fall back to full-body motor tracking instead of zeroing legs).
  - Read `prevBin` before mutating `b0` in `FeedbackErrorLearner.learn()` to eliminate asymmetric Q-filter bias; align JSDoc defaults with `DEFAULT_HYBRID_TRACKER_CONFIG`.

### 3.3 Preset Library (`dmsPresets.ts`)
- Call `dms.stopAll()` when applying non-`dms` presets ([dmsPresets.ts](../src/physics/dmsPresets.ts#L195-L199)).
- In `pointGun` / `pointGunDual` ([L436-L448](../src/physics/dmsPresets.ts#L436-L448)), defer `fireWeapon` until arms reach target (or schedule via a `fireDelay` option on `pointGun`) instead of firing on frame 0.
- In `carried` ([L543-L557](../src/physics/dmsPresets.ts#L543-L557)), derive circular carrier motion from `ctx.rig.simTime` instead of incrementing `t += 1/60` inside the getter.
- Route `bodyFoetal` to `bodyRollUp` (or distinct foetal curl) and `bodyRelax` through `dms.send('bodyRelax')`.
- Use ground height at `ctx.vaultAnchor` (not `ctx.origin.y`) for `vault` and `fallOverWall` spawn Y ([L386](../src/physics/dmsPresets.ts#L386), [L469](../src/physics/dmsPresets.ts#L469)).

---

## Phase 4 — Active Ragdoll Lab, Environment Reactions & Fine Motor Inspector

### 4.1 Environment Reactions & Arena Collision
- **Prevent mid-staircase `lowHop`** ([environmentReaction.ts](../src/physics/environmentReaction.ts#L310-L366)): Suppress hop probing when `onStairs` is active (or when consecutive steps form a staircase ramp within `maxStepUp` increments).
- **Platform & staircase solid blocking** ([main.ts](../examples/features/active-ragdoll/main.ts#L114-L177)): Add the drop platform and staircase side/back walls to `collisionWorld` (or block non-walkable height jumps > `maxStepUp` in `character.ts`) so the hero cannot teleport 2.6 m onto the roof or ghost through stair sides.
- **`standUp()` height query order** ([character.ts](../src/physics/character.ts#L501-L508)): Query `this.heightAt(...)` *before* setting `this.ragdoll = false` so `envReactions.walkableHeightAt()` uses `supportY` instead of ragdolled pelvis Y.
- **Wall cushion & flat-edge stair detection** ([environmentReaction.ts](../src/physics/environmentReaction.ts#L293-L299), [L354](../src/physics/environmentReaction.ts#L354)): Check input alignment with the wall normal (not raw input magnitude) so backing away doesn't brake; bound `Math.abs(dhBack) <= maxStepUp + 0.05` so flat platform edges don't trigger `stairsUp`.

### 4.2 Lab Wiring & Scenario Lifecycle (`main.ts`)
- **Fix `triggerFall()` drop height** ([main.ts](../examples/features/active-ragdoll/main.ts#L419-L426), [L601-L605](../examples/features/active-ragdoll/main.ts#L601-L605)): Allow `resetActor(..., { skipGroundSnap: true })` so `Fall from height` actually drops from `4.5 m` instead of snapping to `2.6 m`.
- **Fix `KeyP` double-fire** ([main.ts](../examples/features/active-ragdoll/main.ts#L655), [L746](../examples/features/active-ragdoll/main.ts#L746)): Remove the duplicate `KeyP` branch from the manual `keydown` listener (keeping `createLab`'s hotkey), and add a `ctrlKey || metaKey || altKey` guard to the remaining manual hotkeys.
- **Clean cross-mode switching & resets** ([main.ts](../examples/features/active-ragdoll/main.ts#L428-L471), [L546-L611](../examples/features/active-ragdoll/main.ts#L546-L611), [L697](../examples/features/active-ragdoll/main.ts#L697), [L1029-L1034](../examples/features/active-ragdoll/main.ts#L1029-L1034)):
  - Call `xpbdDms.resetCharacterState()` in `resetAll()` and `triggerLearnedManeuver()`; preserve current pelvis yaw on learned handoff instead of snapping to `0`.
  - Deactivate XPBD + hide `xpbdVisual.root` and `waterMesh` in Verlet quick scenarios (`triggerCarHit`, `triggerFall`, `triggerShoulderShot`) and call `envReactions.reset()`.
  - Hide `waterMesh` in `triggerXpbdStairs`, `triggerHybridWalk`, and `triggerLearnedManeuver`.
  - Compute preset `origin.y` with `dmsGroundHeightAt(xpbdEnv, ...)` so presets triggered on stairs don't spawn inside them at `y = 0`.

### 4.3 Fine Motor Inspector (`fineMotorInspector.ts`)
- **Clear DMS pins on takeover** ([main.ts](../examples/features/active-ragdoll/main.ts#L920-L933)): Call `xpbdDms.stopAll()` / clear supervisor pin slots when entering inspector puppet mode from `carried`, `handcuffed`, or `grab`.
- **Release Verlet budget slot on Stand up** ([fineMotorInspector.ts](../examples/features/active-ragdoll/fineMotorInspector.ts#L1251)): Call `budget.release(actor)` alongside `actor.standUp()`.
- **Gizmo mid-drag hide safety** ([fineMotorInspector.ts](../examples/features/active-ragdoll/fineMotorInspector.ts#L309-L312), [L787-L793](../examples/features/active-ragdoll/fineMotorInspector.ts#L787-L793)): When disabling `rotateGizmo`, reset `this.gizmoDragging = false` and restore `opts.controls.enabled = true`.
- **World-space motor display** ([fineMotorInspector.ts](../examples/features/active-ragdoll/fineMotorInspector.ts#L732-L738), [L806](../examples/features/active-ragdoll/fineMotorInspector.ts#L806)): When `motor.worldSpace === true`, orient the gizmo and Euler readout directly from `motor.targetQuat` instead of multiplying by `parent.quat`.

### 4.4 Optional Polish (Low Priority)
- Cache per-probe world transforms and rotated box `cos`/`sin` in `solveBodyContacts()`.
- Add simple placeholder visuals in the arena for `pointGun` (pistol/rifle + target), `backpack` (chest pack box), `handcuffed` (wrist link), and `headLook`/`pointArm` target marker.

---

## Verification Strategy

Each phase should ship with targeted regression tests and full verification:
1. **Unit tests:** Add regression cases to `articulatedBody.test.ts` (rotated OBB yaw, swing-twist at 90° swing, cylinder top cap, kinematic immutability, `resetStanding` anchor clear), `balanceController.test.ts` (plant-phase recovery band, `reset()` field cleanup, arm `maxTorque` restore), `dmsExtendedBehaviors.test.ts` (`SmartFall` non-pelvis settle, `PointGun` `lookAtTarget` + off-target masking, `FallOverWall` long thin wall, `PhysicalGetUp` on elevated box), `dmsLearnedPolicy.test.ts` (non-zero yaw `angVel` frame, clamped OOD outputs), `dmsHybridTracking.test.ts` (`partialUpper` world sync & `fullActive` non-zero root), `environmentReaction.test.ts` (staircase no-hop, flat-edge no-stairs, wall back-away), and `fineMotorInspector.test.ts` (DMS pin clear on takeover, gizmo hide mid-drag).
2. **Suite & builds:** `npm run typecheck`, all 11 DMS test suites (`npx vitest run ...`), `npm run build`, `npm run build:demo`.
3. **Browser smoke test:** `feature-active-ragdoll` on WebGPU and WebGL 2.
