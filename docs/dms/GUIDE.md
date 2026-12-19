# DMS Practical Guide: Setup, Authoring & Getting Good Results

How Dynamic Motion Synthesis (DMS) is set up in code, how to use each section to get the animations and reactions you want, and how to avoid the common pitfalls that make active ragdolls look springy, stiff, or glitchy. [← index](../DMS.md)

---

## 1. Mental model: how DMS is layered

Think of a DMS character as **four layers stacked bottom-to-top**:

1. **Physical body (`ArticulatedHumanoid`)** — 21 rigid bodies and 20 joints (spine, chest, neck, head, clavicles, shoulders, elbows, wrists/hands, hips, knees, ankles, toes) solved with XPBD, Coulomb friction, and R2 muscle-model motors (directional torque caps, Hill torque-velocity curve, co-contraction, asymmetric swing cones).
2. **Motor core (`BalanceController` or R3 Learned Policies)** — keeps the character upright, takes protective steps using capture-point feedback, and runs physical get-up. You can run either the **procedural SIMBICON core** (default, assisted) or the **R3 zero-assist neural core** (`useLearnedBalance` / `useLearnedGetUp`).
3. **Behavior director (`DmsSupervisor`)** — arbitrates 25+ behaviors through a typed message bus (`dms.send(...)`). Behaviors declare a **role** (`base`, `overlay`, `balanceModifier`, `request`) and a **body-region mask** (`LOWER`, `TORSO`, `LEFT_ARM`, `RIGHT_ARM`, `UPPER`, `FULL`) so orthogonal actions compose naturally (e.g., aiming a pistol or flinching from a gunshot while the legs stumble and recover balance).
4. **Motion sources (`DmsHybridTracker`, `DmsRecipe`, `DmsCondition`, `dmsAnticipation`)** — feed incoming animation clips, data-driven pose timelines, persistent injury/fatigue, and incoming-threat anticipation into the supervisor.

---

## 2. Minimal setup in code

```ts
import * as THREE from 'three';
import {
  ArticulatedHumanoid,
  DmsSupervisor,
  ARTICULATED_BODY,
  type ArticulatedEnvironment,
} from 'fresnel-engine/characters';

// 1. Create the 21-body XPBD rig (default proportions match HumanoidRig).
const rig = new ArticulatedHumanoid();

// 2. Define the collision environment (heightfield, 3D boxes/stairs, cylinders, optional water).
//    IMPORTANT: BoxCollider3D uses center (cx, cy, cz) + HALF-extents (hx, hy, hz), not min/max!
const env: ArticulatedEnvironment = {
  heightAt: (x, z) => 0,
  boxes: [
    { cx: 0, cy: 0.45, cz: 3, hx: 1.5, hy: 0.45, hz: 0.25, yaw: 0 }, // waist-high wall
  ],
  cylinders: [],
  groundFriction: 0.9,
};

// 3. Spawn standing on the ground (or on top of a box using dmsGroundHeightAt).
rig.resetStanding(0, 0, 0, /* yaw */ 0);

// 4. Create the supervisor.
const dms = new DmsSupervisor(rig, env, {
  autoGetUp: true,
  autoGrab: true,
  autoTeeter: true,
  autoFallOverWall: true,
  autoCollisionReaction: true,
  fallingReaction: 'catchFall', // 'catchFall' | 'smartFall' | 'rollUp' | 'relax'
  motorBlend: 1,                // smooth joint hand-overs between behaviors
  fixedStep: 1 / 60,            // deterministic across 30 / 60 / 144 fps
  useLearnedBalance: false,     // set true for R3 zero-assist neural balance
  useLearnedGetUp: false,       // set true for R3 learned get-up
});

// 5. Each render frame: step fixed physics and pose your Three.js HumanoidRig.
function update(frameDt: number) {
  dms.step(frameDt);
  rig.poseHumanoidRig(humanoidRig.bones, dms.interpolationAlpha);
}
```

**Resetting between rounds / respawns:** Always call `dms.resetCharacterState()` and `rig.resetStanding(x, y, z, yaw)`. `resetCharacterState()` clears active behaviors, supervisor pins (slots 0–1, 4–9), damage/fatigue, anticipation threats, registered weapons, and restores `fallingReaction` / `autoTeeter` / `autoCollisionReaction` while **preserving** any custom `dms.tunables` tweaks.

---

## 3. Choosing your motor mode

Pick the mode that matches what your character is doing in the game:

| Mode | How to enable | Best for | Trade-offs |
|---|---|---|---|
| **Procedural DMS (default)** | `useLearnedBalance: false` | Gameplay NPCs that must reliably survive shoves (92–100%), recover from knockdowns, climb/grab, and obey `lean`/`crouch`/`blockStepsToward`. | Uses external pelvis/get-up assist (`~65 J/s`), so characters can shrug off heavier hits than a real human unless you trigger `catchFall` or lower `balance.assist`. |
| **R3 Zero-Assist Learned** | `useLearnedBalance: true`, `useLearnedGetUp: true` (or `dms.setLearnedBalance(true)` live) | Realistic weight, zero external "hand of god" force (`0.00 J` standing & squat-to-stand), physically honest push limits. | Survives pushes up to ~40 N·s (~75% on unseen seeds); falls naturally on harder hits. Upper-body overlays (`shot`, `pointGun`, `headLook`, `playRecipe`, `grab`) still compose on top. |
| **Hybrid Clip Tracking (`partialUpper`)** | `new DmsHybridTracker(rig, { mode: 'partialUpper' })` | Everyday walking/running/cutscene locomotion where feet must stay 100% crisp and on-navmesh, while the torso, head, and arms react physically to bumps, recoil, or wind. | Legs are kinematic; switch to full `DmsSupervisor` on a knockdown, explosion, or heavy shove. |
| **Hybrid Clip Tracking (`fullActive`)** | `new DmsHybridTracker(rig, { mode: 'fullActive' })` | Full-body physicalized locomotion with Feedback Error Learning (FEL) and terrain/injury/fatigue modifiers. | Requires low-gain tuning (`trackingStrength ~0.45`) and yields more on uneven obstacles. |

### Connecting `DmsHybridTracker` to `DmsCondition`

```ts
import { DmsHybridTracker, poseBlendedHumanoidRig } from 'fresnel-engine/characters';

const hybrid = new DmsHybridTracker(rig, { mode: 'partialUpper', enableFel: true });

// Each frame while walking:
hybrid.modifiers.slopeRad = groundSlopeRad;
hybrid.modifiers.surfaceDrag = inMud ? 0.6 : 0;
hybrid.modifiers.turnRate = yawRate;
hybrid.syncCondition(dms.condition); // copies R5 injury, injuredLeg, and fatigue (zero-alloc)

hybrid.step(clipBones, frameDt, gaitPhase01, env, /* pelvisWorldPos */ rootPos, /* pelvisYaw */ yaw);
poseBlendedHumanoidRig(clipBones, rig, outputBones, { upper: 1, lower: 0 });
```

---

## 4. Using each section to get desired animations & behaviors

### 4.1 Custom physical animations without code: Poses & Recipes

When you want a **specific choreographed reaction or gesture** (a flinch, a cheer, a stumble-back, a karate guard, a dramatic collapse) that still obeys gravity, collisions, and balance, author it as a **Pose + Recipe** instead of hand-coding a behavior:

1. Open the lab at `examples/features/active-ragdoll/?mode=pose` (**Pose Studio**).
2. Pose the character joint-by-joint (sliders are clamped to each joint's real R2 asymmetric limits, and locked axes are disabled). Save named poses (`guard`, `flinchRight`, `recoil`, …).
3. Switch to `?mode=recipe` (**Recipe Builder**). Chain phases, set `duration`, `tone` (muscle strength `0..1`), `blend` (transition time in seconds), an optional starting `impulse`, and an `until` condition (`'time'`, `'grounded'`, `'airborne'`, `'settled'`).
4. Click **Copy code** and send it in your game:

```ts
dms.send('playRecipe', {
  recipe: {
    name: 'stagger & guard',
    region: 'upper', // 'upper' | 'torso' | 'arms' | 'leftArm' | 'rightArm' | 'lower' | 'full'
    impulse: { body: 'CHEST', dir: [0, 0.1, -1], amount: 22 }, // character-local: +X left, +Y up, +Z forward
    phases: [
      { pose: 'archBack', duration: 0.25, tone: 0.85, blend: 0.06 },
      { pose: 'guard',    duration: 0.90, tone: 0.80, blend: 0.22 },
      { pose: 'rest',     duration: 0.45, tone: 0.55, blend: 0.35 },
    ],
  },
  // Built-in poses ('rest', 'guard', 'armsOut', 'reachForward', 'flinchRight',
  // 'flinchLeft', 'curl', 'archBack', 'crouch') are always available; pass custom ones here:
  poses: myCustomPoses,
});
```

**Joint angle sign conventions** (`DmsPose`, parent-relative YXZ Euler `[pitch, yaw, roll]` in radians):
- `SPINE` / `CHEST` / `NECK` / `HEAD`: **+pitch** curls forward, **−pitch** arches back.
- `SHOULDER_L` / `SHOULDER_R`: **−pitch** raises arm forward; **+roll** (left) / **−roll** (right) lifts arm sideways.
- `ELBOW_L` / `ELBOW_R`: **−pitch** bends the elbow.
- `HIP_L` / `HIP_R`: **−pitch** lifts the thigh forward.
- `KNEE_L` / `KNEE_R`: **+pitch** bends the knee.

> [!TIP]
> Keep `region: 'upper'` or `'arms'` whenever you want the character to **stay standing and take protective steps** while performing the animation. Setting `region: 'full'` overrides the legs and will make the character collapse unless the pose is balanced.

### 4.2 Gunshots, melee hits & persistent damage (R5)

```ts
// Rifle hit to the right thigh with persistent R5 leg damage:
dms.send('shot', {
  bodyIndex: ARTICULATED_BODY.THIGH_R,
  dir: new THREE.Vector3(0, -0.05, -1).normalize(),
  impulse: 32,          // N·s (~15–20 pistol, ~30–45 rifle/shotgun)
  worldPoint: hitPoint, // optional exact point for realistic spin/whip
  reachForWound: true,  // free hand reaches toward the hit body part
  duration: 1.4,
  damage: 0.55,         // optional R5 persistent damage [0..1] to the struck region
});

// Rapid burst fire (up to 4 overlapping delayed-impulse bullets):
dms.send('shotNewBullet', { bodyIndex: ARTICULATED_BODY.CHEST, dir, impulse: 18, damage: 0.2 });

// Optional: fatal shot where muscles gradually give out (legs faster than torso):
dms.send('shotRelax', { relaxPeriodLower: 1.0, relaxPeriodUpper: 1.8, finalStrength: 0.04 });
```

**Direct R5 condition control (`dms.condition`):**
- `dms.condition.applyDamage('legR', 0.6)` — immediately weakens right-leg motors, biases `BalanceController` protective steps onto the healthy left leg, and adds subtle injured-knee flexion.
- `dms.condition.heal('legR', 1)` or `dms.condition.reset()` — restores full health and clears fatigue.
- Fatigue accumulates automatically when a region's `motorLoad > 0.7` and recovers slowly at rest.

### 4.3 Anticipation & bracing against incoming threats (R6)

Tell DMS about an approaching hazard once (it extrapolates along `vel` each step, or you can resend with the same `id` to update):

```ts
dms.send('threat', {
  id: 'car-1',
  pos: carPos,                   // THREE.Vector3
  vel: carVel,                   // THREE.Vector3 (m/s)
  kind: 'vehicle',               // 'impact' | 'projectile' | 'vehicle' | 'blast'
  radius: 0.9,                   // hazard radius (m)
  // seen omitted -> true if in front hemisphere of character's facing; set false for blindside hits!
  ttl: 3.0,
});
```

- **Seen threats** ramp smoothly over the last `1.0 s` before impact: stiffens torso/neck/legs via `coContraction`, drops into a `0.10 m` defensive crouch, leans and shifts hips away from the impact, blocks protective steps *toward* the hazard, and raises both arms to guard the head inside `0.45 s` (except for `'blast'`, which braces without raising hands).
- **Unseen threats** (`seen: false` or approaching from behind) produce **zero bracing**, giving a stark visual contrast between an anticipated braced hit and a blindside ragdoll impact.
- Tune live via `anticipation.*` keys in `dms.tunables` (`anticipation.crouch`, `anticipation.rampTime`, `anticipation.shieldTime`, `anticipation.coTorso`, etc.).

### 4.4 Aiming, looking, leaning & grabbing

- **Look at a target:** `dms.send('headLook', { target: targetVec3, weight: 0.9 })` — pauses automatically while getting up.
- **Point an arm:** `dms.send('pointArm', { right: targetVec3 })` (or `left`).
- **Aim & fire a weapon:**
  ```ts
  dms.send('registerWeapon', { id: 'pistol', hand: 'right', mass: 0.9, recoilImpulse: 3.5 });
  dms.send('setWeaponMode', { mode: 'oneHanded', weaponId: 'pistol' }); // or 'twoHanded'
  dms.send('pointGun', { target: aimPos, lookAtTarget: true, supportHand: true });
  dms.send('fireWeapon', { hand: 'right' });
  ```
- **Leaning / resisting wind or slopes:** `leanInDirection`, `hipsLeanInDirection`, `forceLeanInDirection` (plus `*ToPosition`, `*TowardsObject`, `*Random`, and `stopLean`). All lean requests run in the supervisor's `prepare()` pre-pass so they act on the **same frame**.
- **Grabbing ledges / railings / hoods:** `autoGrab: true` automatically reaches for nearby 3D box top edges while falling. Trigger manually with `dms.send('grab', { targetPoint, maxForce: 650, duration: 2.2 })`. Hand pins use XPBD slots `0–1` and break cleanly (`yanked`) if force exceeds `maxForce`.
- **Restraints & carrying:** `dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true })` (pins `4–5`, ankles `8–9`); `dms.send('carried', { holderPos, holderVel })` (pins `6–7`).

### 4.5 Falls, ledges, walls, status effects & water

- **Falling style:** `dms.send('setFallingReaction', { reaction: 'smartFall' })` — choose between `'catchFall'` (windmill + brace), `'smartFall'` (adapts to height/spin and settles faster), `'rollUp'` (tuck into a ball), or `'relax'` (limp ragdoll).
- **Ledges & waist-high walls:** `autoTeeter: true` leans back and blocks steps off a drop; `autoFallOverWall: true` tips the character over waist-high boxes when shoved into them.
- **Status effects:** `dms.send('electrocute', { duration: 1.6 })` (tetanic spasm, `base`), `dms.send('onFire', { duration: 2.5 })` (frantic upper-body flail, `overlay`), `dms.send('writhe', { duration: 2.5 })` (downed curl, `base`).
- **Water:** Set `env.water = { level: 0 }` (or pass a wave function `(x, z) => y`) and/or call `dms.send('buoyancy', { level: 0 })` and `dms.send('setCharacterUnderwater', { underwater: true })`. Leaving water upright transitions cleanly back to `balance`.

---

## 5. Workflow: which tool to use when

| Goal | Use this tool |
|---|---|
| Preview built-in reactions, inspect joint load/error heatmaps | Lab **Character View** (`?mode=character`) or **Simplified phone view** (`?view=simple`) |
| Author a custom static pose within real joint limits | Lab **Pose Studio** (`?mode=pose`) |
| Chain poses + impulses into a multi-phase physical animation | Lab **Recipe Builder** (`?mode=recipe`) |
| Compare two parameter sets or compare live physics against a `.bvh` mocap clip | Lab **A/B Compare** (`?mode=compare`) |
| Tweak any of the ~130 behavior/balance/anticipation constants live & read the event log | Lab **Tuner** (`T`) |
| Debug a single joint's limits, torque cap, or drag limbs directly | Lab **Fine Motor Inspector** |
| Prove a tuning change didn't break recovery across 24–48 random pushes | `npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json` |
| Auto-optimize a group of tunables across all CPU cores | `npm run dms:optimize -- --groups balance,getUp --gens 20 --out tuned.json` |
| Train or restyle the R3 zero-assist neural balance/get-up policy (optionally guided by a `.bvh` clip) | `npm run dms:train -- --bvh docs/dms/references/athletic-stand.bvh --style-weight 0.35` |

---

## 6. How to get good results (best practices)

### Make motion feel weighty, not springy
- **Keep `muscleModel: true`** (the default on `ArticulatedHumanoid`). Asymmetric directional torque caps and Hill torque-velocity roll-off stop limbs from snapping with robotic speed.
- **Use `coContraction` for tension, not raw stiffness.** If you want a character to look braced or afraid, raise `motor.coContraction` (or use `dms.send('threat', ...)`). Cranking raw motor stiffness or `MOTOR_DAMPING_TAU` introduces oscillation and breaks quiet-sway realism.
- **Respect implicit vs explicit damping.** Vertical pelvis damping (`kdHeight = 64/56`) and joint motor damping (`MOTOR_DAMPING_TAU = 0.06`) are implicit and tuned together. Avoid raising explicit horizontal balance gains; they excite resonance on landings.
- **Give transitions a real blend time.** Keep `motorBlend: 1` and give recipe phases `0.06–0.10 s` blends for reflexes and `0.20–0.40 s` for recovery/idle poses. Zero-second snaps look mechanical and inject artificial impulse.

### Compose behaviors cleanly
- **One `base` at a time:** Starting a new `base` (`balance`, `getUp`, `catchFall`, `smartFall`, `electrocute`, `writhe`, `carried`, `underwater`) automatically ends the previous `base`. Overlays (`shot`, `pointGun`, `pointArm`, `headLook`, `grab`, `onFire`, `recipe`) layer on top.
- **Claim only the regions you need:** In recipes, use `region: 'upper'` or `'arms'` whenever the character should keep standing or stepping.
- **Use `expectedPerformance` and the Tuner event log:** If a behavior ends early or hangs, open the Tuner (`T`) and read the event log — every exit logs its exact reason (e.g. `timed out upright after 3.2 s`, `icpOffset`, `foot contacts`).

### Keep simulations deterministic and bug-free
- **Keep `fixedStep: 1 / 60`** and render with `rig.poseHumanoidRig(bones, dms.interpolationAlpha)`. Never pass variable frame `dt` straight into XPBD.
- **Match box collider geometry:** `BoxCollider3D` takes **center** `(cx, cy, cz)` and **half-extents** `(hx, hy, hz)`, with yaw matching Three.js (`+yaw` around `+Y`). Passing min/max corners creates phantom walls.
- **Spawn on elevated geometry with `dmsGroundHeightAt(env, x, z)`:** Spawning at `y = 0` inside a staircase or platform will eject the character violently.
- **Always validate tuning on unseen seeds:** Tune on default seed `1`, then verify with `--seed 1001` and `--seed 2001` in `dms:batch` or `dms:optimize`. If a tweak only wins on seed `1`, it is overfit.
- **Prewarm props & materials:** If you spawn visual props for threats, bullets, or weapons in a scene, prewarm them during scene init so you never trigger a mid-game shader compile.

---

## 7. Quick troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Character bounces or pogo-sticks on landing | `muscleModel` disabled, `kdHeight` lowered, or `motorBlend: 0` with harsh pose snaps | Keep `muscleModel: true`, default `kdHeight` (`64/56`), and `blend >= 0.08 s` on recipe phases. |
| Character collapses immediately when a recipe plays | Recipe uses `region: 'full'` or `'lower'`, overriding `balance` on the legs | Switch the recipe to `region: 'upper'` or `'arms'`. |
| Character teleports or explodes on spawn | Spawned inside a `BoxCollider3D`, or passed min/max instead of center + half-extents | Use `cx/cy/cz` + `hx/hy/hz` and spawn at `dmsGroundHeightAt(env, x, z)`. |
| Character won't auto-get-up on a raised platform | `sensors.pelvisHeight` measures from `heightAt`, not box tops (known parked limit) | Call `dms.send('getUp')` explicitly when settled on a box/platform; `getUp` itself is box-aware. |
| Character doesn't brace for an incoming threat | Threat is behind the character (unseen by default), misses the body cylinder, or has `ttl` expired | Pass `seen: true` if the character is aware of it, or aim `vel` through the character's COM. |
| Character shrugs off huge pushes unnaturally | Default procedural `balance.assist` (`1.0`) is active | Switch to `useLearnedBalance: true` for `0.00 J` assist, or lower `balance.assist` / trigger `catchFall` on heavy impacts. |
| Arms snap when switching from aiming/recipe back to balance | `motorBlend` set to `0` or custom behavior wrote `worldSpace` without resetting | Keep `motorBlend: 1` (supervisor automatically resets `worldSpace` each step). |
| Runs differently at 144 Hz vs 60 Hz | `fixedStep` set to `0` | Keep `fixedStep: 1 / 60` and render with `dms.interpolationAlpha`. |
