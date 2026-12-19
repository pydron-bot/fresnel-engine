# DMS Practical Guide: Setup, Authoring & Getting Good Results

A visual, end-to-end guide to Fresnel Engine's Dynamic Motion Synthesis (DMS) system: how it is layered, how to set it up in code, how to use every Lab tool and Studio mode with screenshots, how to control lethal vs non-lethal reactions, and how to get weighty, natural results. [← index](../DMS.md)

---

## 1. Mental model: how DMS is layered

A DMS character is **four layers stacked bottom-to-top**:

```mermaid
flowchart TD
    L4["4. Motion Sources & State<br/>DmsHybridTracker (clips) · DmsRecipe (poses) · DmsCondition (R5) · Anticipation (R6)"]
    L3["3. Behavior Director (DmsSupervisor)<br/>Typed message bus · priority arbitration · body-region masks · transition table"]
    L2["2. Motor Core<br/>Procedural SIMBICON Balance & Get-Up  OR  R3 Zero-Assist Learned Policies"]
    L1["1. Physical Body (ArticulatedHumanoid)<br/>21 rigid bodies · 20 joints · R2 muscle-model PD motors · XPBD contacts & pins"]
    L4 --> L3 --> L2 --> L1
```

1. **Physical body (`ArticulatedHumanoid`)** — 21 rigid bodies and 20 joints (spine, chest, neck, head, clavicles, shoulders, elbows, wrists/hands, hips, knees, ankles, toes) solved with XPBD, Coulomb friction, and R2 muscle-model motors (directional torque caps, Hill torque-velocity curve, co-contraction, asymmetric swing cones).
2. **Motor core (`BalanceController` or R3 Learned Policies)** — keeps the character upright, takes protective steps using capture-point feedback, and runs physical get-up. Run either the **procedural SIMBICON core** (default, assisted) or the **R3 zero-assist neural core** (`useLearnedBalance` / `useLearnedGetUp`).
3. **Behavior director (`DmsSupervisor`)** — arbitrates 25+ behaviors through a typed message bus (`dms.send(...)`). Each behavior declares a **role** (`base`, `overlay`, `balanceModifier`, `request`) and a **body-region mask** (`LOWER`, `TORSO`, `LEFT_ARM`, `RIGHT_ARM`, `UPPER`, `FULL`) so orthogonal actions compose naturally (e.g., aiming a pistol or clutching a gunshot wound while the legs stumble and recover balance).
4. **Motion sources (`DmsHybridTracker`, `DmsRecipe`, `DmsCondition`, `dmsAnticipation`)** — feed animation clips, data-driven pose timelines, persistent injury/fatigue, and incoming-threat anticipation into the supervisor.

---

## 2. Touring the Active Ragdoll / DMS Lab

Open `examples/features/active-ragdoll` to test, pose, compare, and tune DMS interactively.

### Desktop Sandbox (`?view=full`)
![Active Ragdoll and DMS Lab Sandbox overview](images/lab-sandbox-overview.png)

- **Top bar:** Switch renderer (`WebGPU` / `WebGL 2`), tier (`phone`..`ultra`), toggle **Panel**, **Inspector** (Fine Motor Inspector), **Tuner** (`T`), **Mode switcher** (`Sandbox`, `Character view`, `Pose studio`, `Recipe builder`, `A/B compare`), and **Simple** phone view.
- **Status pill (top right):** Always read `DMS [...]` here to see what is running in real time — e.g. `DMS [shot+catchFall]`, `DMS [getUp] · rise`, `R3 zero-assist`, `BRACE`/`SHIELD %`, or `DMG %`.
- **Left panel:** Pick any of the 42 DMS presets (`KeyP` to trigger, `Digit0` to reset), toggle **Zero-assist learned balance + get-up (R3)**, enable hero WASD/touch control + environment reactions, or fire quick scenarios (`R6 Threat`, `R5 Leg injury`, `Car hit`, `Stairs`).

### Simplified Phone View (`?view=simple`, auto on touch phones)
![Active Ragdoll Lab Simplified phone view](images/lab-phone-simple.png)

On touch phones the lab automatically switches to a compact 2-row bottom dock (tap **⚙ Full** in the top bar anytime to return to the full desktop panels):
- **Row 1:** Preset dropdown, **▶ Run**, and **↺ Reset**.
- **Row 2:** One-tap **Shove**, **Shot**, **Threat** (R6), **Stairs**, **R3 0-Assist**, and **Stick** (on-screen movement pad).

---

## 3. Minimal setup in code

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
  autoGetUp: true,              // set false if you want fallen/dead characters to stay down
  autoGrab: true,               // reach for nearby 3D box/stair edges when falling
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

**Resetting between rounds / respawns:** Always call `dms.resetCharacterState()` and `rig.resetStanding(x, y, z, yaw)`. `resetCharacterState()` clears active behaviors, supervisor pins (slots `0–1`, `4–9`), damage/fatigue, anticipation threats, registered weapons, and restores `fallingReaction` / `autoTeeter` / `autoCollisionReaction` while **preserving** any custom `dms.tunables` tweaks.

---

## 4. Choosing your motor mode

| Mode | How to enable | Best for | Trade-offs |
|---|---|---|---|
| **Procedural DMS (default)** | `useLearnedBalance: false` | Gameplay NPCs that must reliably survive shoves (92–100%), recover from knockdowns, climb/grab, and obey `lean`/`crouch`/`blockStepsToward`. | Uses external pelvis/get-up assist (`~65 J/s`), so characters shrug off heavier hits unless you trigger `catchFall` or lower `balance.assist`. |
| **R3 Zero-Assist Learned** | `useLearnedBalance: true`, `useLearnedGetUp: true` (or `dms.setLearnedBalance(true)` live) | Realistic weight, zero external "hand of god" force (`0.00 J` standing & squat-to-stand), physically honest push limits. | Survives pushes up to ~40 N·s (~75% on unseen seeds); falls naturally on harder hits. Upper-body overlays (`shot`, `pointGun`, `headLook`, `playRecipe`, `grab`) still compose on top. |
| **Hybrid Clip Tracking (`partialUpper`)** | `new DmsHybridTracker(rig, { mode: 'partialUpper' })` | Everyday walking/running/cutscene locomotion where feet must stay 100% crisp and on-navmesh, while torso, head, and arms react physically to bumps, recoil, or wind. | Legs are kinematic; hand off to full `DmsSupervisor` on a knockdown, explosion, or heavy shove. |
| **Hybrid Clip Tracking (`fullActive`)** | `new DmsHybridTracker(rig, { mode: 'fullActive' })` | Full-body physicalized locomotion with Feedback Error Learning (FEL) and terrain/injury/fatigue modifiers. | Requires low-gain tuning (`trackingStrength ~0.45`) and yields more on uneven obstacles. |

### R3 Zero-Assist mode in action
Enable **Zero-assist learned balance + get-up (R3)** in the left panel (or tap **R3 0-Assist** on phones) and trigger a shot or shove — the HUD displays `R3 zero-assist` while upper-body overlays like `shot` compose on top of the zero-assist neural balance core:

![R3 Zero-Assist learned balance composing with shot overlay](images/reaction-r3-zero-assist.png)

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

## 5. Authoring custom animations without code: Poses & Recipes

When you want a **specific choreographed reaction or gesture** (a flinch, a guard stance, a stagger-back, a dramatic collapse) that still obeys gravity, collisions, and balance, author it visually as a **Pose + Recipe** instead of writing custom solver code.

### Step 1: Create poses in Pose Studio (`?mode=pose`)
![Pose Studio with guard pose loaded](images/studio-pose-editor.png)

1. Switch the top-bar mode dropdown to **Pose studio** (`?mode=pose`). The character is held upright by the hips so you can pose any joint freely.
2. Pick a joint from the dropdown (or click a joint marker on the character). The **Pitch / Yaw / Roll** sliders are automatically clamped to each joint's real R2 asymmetric limits, with locked axes disabled.
3. Use **Mirror L↔R** for symmetric stances, **Zero joint** to reset one joint, or load a built-in starting pose (`guard`, `flinchRight`, `reachForward`, `curl`, `archBack`, `crouch`) from the **LIBRARY** section.
4. Enter a name, click **Save**, and use **Export** to copy your pose JSON.

**Joint angle sign conventions** (`DmsPose`, parent-relative YXZ Euler `[pitch, yaw, roll]` in radians):
- `SPINE` / `CHEST` / `NECK` / `HEAD`: **+pitch** curls forward, **−pitch** arches back.
- `SHOULDER_L` / `SHOULDER_R`: **−pitch** raises arm forward; **+roll** (left) / **−roll** (right) lifts arm sideways.
- `ELBOW_L` / `ELBOW_R`: **−pitch** bends the elbow.
- `HIP_L` / `HIP_R`: **−pitch** lifts the thigh forward.
- `KNEE_L` / `KNEE_R`: **+pitch** bends the knee.

### Step 2: Chain poses in Recipe Builder (`?mode=recipe`)
![Recipe Builder showing phase timeline and Copy code](images/studio-recipe-builder.png)

1. Switch to **Recipe builder** (`?mode=recipe`).
2. Pick a **region** (`upper`, `torso`, `arms`, `leftArm`, `rightArm`, `lower`, `full`).
   > [!TIP]
   > Keep `region: 'upper'` or `'arms'` whenever you want the character to **stay standing and take protective steps** while performing the animation. Setting `region: 'full'` overrides the legs and will make the character collapse unless the pose is balanced.
3. Optionally configure a **START PUSH** (body part, direction, and `N·s` impulse).
4. Add **PHASES**: choose the pose, `duration` (s), `tone` (muscle strength `0..1`), `blend` (transition time in seconds), and exit condition (`for the time`, `until grounded`, `until airborne`, `until settled`).
5. Click **▶ Play** to test live on the balancing character, then click **Copy code** to paste directly into your game:

```ts
dms.send('playRecipe', {
  recipe: {
    name: 'stagger & guard',
    region: 'upper',
    impulse: { body: 'CHEST', dir: [0, 0.1, -1], amount: 22 }, // local: +X left, +Y up, +Z forward
    phases: [
      { pose: 'archBack', duration: 0.25, tone: 0.85, blend: 0.06 },
      { pose: 'guard',    duration: 0.90, tone: 0.80, blend: 0.22 },
      { pose: 'rest',     duration: 0.45, tone: 0.55, blend: 0.35 },
    ],
  },
  // Built-in poses are always available; pass your custom exported poses here:
  poses: myCustomPoses,
});
```

---

## 6. Reactions, damage, anticipation & status behaviors

### 6.1 Gunshots, persistent injury (R5) & lethal vs non-lethal hits
![R5 Leg injury reaction showing DMG 15% in the HUD](images/reaction-shot-damage.png)

- **Non-lethal hit (stagger/fall → recover → stand back up):** By default `autoGetUp: true`, so a character knocked down by `shot` will settle and physically stand back up. Pass `damage` (`0..1`) so they stand back up visibly weakened/limping:
  ```ts
  dms.send('shot', {
    bodyIndex: ARTICULATED_BODY.THIGH_R,
    dir: new THREE.Vector3(0, -0.05, -1).normalize(),
    impulse: 32,          // N·s (~15–20 pistol, ~30–45 rifle/shotgun)
    worldPoint: hitPoint, // optional exact point for realistic spin/whip
    reachForWound: true,  // free hand reaches toward the hit body part
    duration: 1.4,
    damage: 0.55,         // persistent R5 damage to the struck region (biases steps to healthy leg)
  });

  // Rapid burst fire (up to 4 overlapping delayed-impulse bullets):
  dms.send('shotNewBullet', { bodyIndex: ARTICULATED_BODY.CHEST, dir, impulse: 18, damage: 0.2 });
  ```
- **Lethal hit (collapse & stay down):** Turn off `autoGetUp` and trigger `shotRelax` (muscles gradually give out, legs faster than torso), `writhe` (downed curl), or `bodyRelax` (instant limp ragdoll):
  ```ts
  dms.config.autoGetUp = false;
  dms.send('shot', { bodyIndex: ARTICULATED_BODY.SPINE, dir, impulse: 38, damage: 1.0 });
  dms.send('shotRelax', { relaxPeriodLower: 1.0, relaxPeriodUpper: 1.8, finalStrength: 0.04 });
  // Or keep them writhing / limp directly:
  // dms.send('writhe', { duration: 10 });
  // dms.send('bodyRelax');
  ```
- **Direct R5 condition control (`dms.condition`):**
  - `dms.condition.applyDamage('rightLeg', 0.85)` — immediately weakens right-leg motors, biases `BalanceController` protective steps onto the healthy left leg, and adds subtle injured-knee flexion (shown as `DMG 15%` in the HUD above).
  - `dms.condition.heal('rightLeg', 1)` or `dms.condition.reset()` — restores full health and clears fatigue.
  - Fatigue builds automatically whenever a region's `motorLoad > 0.7` and recovers slowly at rest.

### 6.2 Anticipation & bracing against incoming threats (R6)
![R6 Anticipation bracing against incoming red bumper prop](images/reaction-threat-brace.png)

Send `threat` once when a hazard approaches (DMS extrapolates along `vel` each step, or resend with the same `id` to update):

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

- **Seen threats** ramp smoothly over the last `1.0 s` before impact: stiffens torso/neck/legs via `coContraction`, drops into a `0.10 m` defensive crouch, leans and shifts hips away from the impact, calls `blockStepsToward()` so the character avoids stepping *into* the hazard, and raises both arms to guard the head inside `0.45 s` (except `'blast'`, which braces without raising hands).
- **Unseen threats** (`seen: false` or approaching from behind) produce **zero bracing**, creating a stark visual contrast between an anticipated braced hit and a blindside ragdoll impact.
- Tune live via `anticipation.*` in the Tuner (`anticipation.crouch`, `anticipation.rampTime`, `anticipation.shieldTime`, `anticipation.coTorso`, etc.).

### 6.3 Aiming, looking, leaning, grabbing, falls & water
- **Look at a target:** `dms.send('headLook', { target: targetVec3, weight: 0.9 })` — pauses automatically while getting up.
- **Point an arm:** `dms.send('pointArm', { right: targetVec3 })` (or `left`).
- **Aim & fire a weapon:**
  ```ts
  dms.send('registerWeapon', { id: 'pistol', hand: 'right', mass: 0.9, recoilImpulse: 3.5 });
  dms.send('setWeaponMode', { mode: 'oneHanded', weaponId: 'pistol' }); // or 'twoHanded'
  dms.send('pointGun', { target: aimPos, lookAtTarget: true, supportHand: true });
  dms.send('fireWeapon', { hand: 'right' });
  ```
- **Leaning:** `leanInDirection`, `hipsLeanInDirection`, `forceLeanInDirection` (plus `*ToPosition`, `*TowardsObject`, `*Random`, and `stopLean`). All lean requests run in the supervisor's `prepare()` pre-pass so they act on the **same frame**.
- **Grabbing & restraints:** `autoGrab: true` reaches for nearby 3D box/stair edges while falling; trigger manually with `dms.send('grab', { targetPoint, maxForce: 650, duration: 2.2 })` (pins `0–1`, breaks cleanly as `yanked` if force exceeds `maxForce`). Restraints use `dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true })` (pins `4–5`, ankles `8–9`); carrying uses `dms.send('carried', { holderPos, holderVel })` (pins `6–7`).
- **Falls & status effects:** `dms.send('setFallingReaction', { reaction: 'smartFall' })` (`'catchFall' | 'smartFall' | 'rollUp' | 'relax'`); `electrocute` (tetanic spasm), `onFire` (frantic upper-body flail), `writhe` (downed curl).
- **Water:** Set `env.water = { level: 0 }` (or wave function `(x, z) => y`) and call `dms.send('buoyancy', { level: 0 })` / `dms.send('setCharacterUnderwater', { underwater: true })`.

---

## 7. Inspecting, debugging & tuning every detail

### 7.1 Character View (`?mode=character`) — isolated reaction + torque-load markers
![Character View with live torque-load joint markers](images/studio-character-view.png)

Use **Character view** to inspect a single reaction cleanly on an empty stage:
- **Markers:** Switch between **torque load** (green → red as joints saturate their R2 muscle caps) and **target error** to spot weak or overloaded joints immediately.
- **Speed slider & Auto-repeat:** Slow time down (`0.25×`) and loop a reaction while tweaking the **Settings of what is running** right below the log.
- **Snapshot pose:** Freeze any moment of a physics reaction and save it straight into your Pose Studio library.

### 7.2 A/B Compare (`?mode=compare`) — side-by-side tuning & BVH mocap comparison
![A/B Compare side-by-side characters and BVH Reference Clip panel](images/studio-ab-compare.png)

- **Compare two parameter sets:** Click **Pin current as A**, change any settings in the Tuner (`T`), and click **▶ Run both** — both characters receive the exact same impulse at the exact same tick so every visual difference comes purely from your tuning.
- **Compare against a `.bvh` mocap clip:** Drop or pick any CMU / Mixamo / OpenSim `.bvh` file under **REFERENCE CLIP (BVH)**. The clip plays as character **A**, and character **B** reports live per-joint geodesic angle error (rad) and RMS against the clip.

### 7.3 DMS Tuner (`T`) — live sliders, timeline graphs & Event Log
![DMS Tuner panel showing live sliders](images/tuner-panel.png)

Press **`T`** (or click **Tuner** in the top bar) from any mode to open the full ~130-key tuning drawer:
- **Tune tab:** Search or browse by group (`getUp`, `balance`, `shot`, `anticipation`, `sense`, `blend.*`, …). Double-click any slider to reset it, click **Export** to save your changed JSON, or click **Copy batch command** to test your exact settings across 24–48 random pushes in the CLI.
- **Graphs tab:** Live timeline of active behaviors, balance state, capture point vs step trigger, pelvis height, and per-joint load/error heatmaps.
- **Events tab (best way to diagnose "why did it do that?"):**

![DMS Tuner Events tab showing exact transition reasons](images/tuner-events.png)

Every behavior start, end, and balance state transition logs its timestamp and exact physical cause (e.g. `0.25s balance → stepping – capture point 0.25 m > step trigger 0.24 m`, `0.45s balance → stumbling – step 2 not captured`).

### 7.4 Fine Motor & Limb Inspector — per-joint limits, drag & rotate gizmo
![Fine Motor Inspector with interactive 3D Rotate gizmo](images/fine-motor-inspector.png)

Click **Inspector** in the top bar to take direct manual control of any joint on the 21-body XPBD rig (or any Verlet ragdoll):
1. Click **Spawn puppet** (or edit any slider) to take ownership of the XPBD rig from DMS.
2. Pick any joint (`Joint 4: shoulderL (swingTwist) → upperArmL`) to adjust its live target pitch/yaw/roll, motor strength, damping, torque cap, and angular limits.
3. Switch between **Orbit**, **Select**, and **Drag** (with optional **Sticky pin** or **Hold pose after drag**), or toggle **Rotate gizmo** to manipulate joint orientations directly in 3D space.

### 7.5 CLI verification, auto-optimization & neural training

| Goal | Command |
|---|---|
| Prove a tuning change didn't break recovery across 24 random seeds | `npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json` |
| Validate on unseen seeds (avoid overfitting seed 1) | `npm run dms:batch -- --all --runs 24 --seed 1001` |
| Auto-tune any subset of tunables across all CPU cores | `npm run dms:optimize -- --groups balance,getUp --gens 20 --out tuned.json` |
| Train/restyle R3 zero-assist balance (optionally guided by a `.bvh` clip) | `npm run dms:train -- --gens 50 --bvh docs/dms/references/athletic-stand.bvh --style-weight 0.35` |
| Train R3 zero-assist learned get-up | `npm run dms:train:getup -- --gens 40` |

---

## 8. How to get good results (best practices)

### Make motion feel weighty, not springy
- **Keep `muscleModel: true`** (default on `ArticulatedHumanoid`). Asymmetric directional torque caps and Hill torque-velocity roll-off stop limbs from snapping with robotic speed.
- **Use `coContraction` for tension, not raw stiffness.** If you want a character to look braced or afraid, raise `motor.coContraction` (or use `dms.send('threat', ...)`). Cranking raw motor stiffness or `MOTOR_DAMPING_TAU` introduces oscillation and breaks quiet-sway realism.
- **Respect implicit vs explicit damping.** Vertical pelvis damping (`kdHeight = 64/56`) and joint motor damping (`MOTOR_DAMPING_TAU = 0.06`) are implicit and tuned together. Avoid raising explicit horizontal balance gains; they excite resonance on landings.
- **Give transitions a real blend time.** Keep `motorBlend: 1` and give recipe phases `0.06–0.10 s` blends for reflexes and `0.20–0.40 s` for recovery/idle poses. Zero-second snaps look mechanical and inject artificial impulse.

### Compose behaviors cleanly
- **One `base` at a time:** Starting a new `base` (`balance`, `getUp`, `catchFall`, `smartFall`, `electrocute`, `writhe`, `carried`, `underwater`, `bodyRelax`) automatically ends the previous `base`. Overlays (`shot`, `pointGun`, `pointArm`, `headLook`, `grab`, `onFire`, `recipe`) layer on top.
- **Claim only the regions you need:** In recipes, use `region: 'upper'` or `'arms'` whenever the character should keep standing or stepping.
- **Check the Tuner Events tab first:** Whenever a character falls unexpectedly, won't get up, or switches states abruptly, open **Tuner → Events** before changing any numbers.

### Keep simulations deterministic and bug-free
- **Keep `fixedStep: 1 / 60`** and render with `rig.poseHumanoidRig(bones, dms.interpolationAlpha)`. Never pass variable frame `dt` straight into XPBD.
- **Match box collider geometry:** `BoxCollider3D` takes **center** `(cx, cy, cz)` and **half-extents** `(hx, hy, hz)`, with yaw matching Three.js (`+yaw` around `+Y`). Passing min/max corners creates phantom walls.
- **Spawn on elevated geometry with `dmsGroundHeightAt(env, x, z)`:** Spawning at `y = 0` inside a staircase or platform ejects the character violently.
- **Always validate tuning on unseen seeds:** Tune on default seed `1`, then verify with `--seed 1001` and `--seed 2001` in `dms:batch` or `dms:optimize`.
- **Prewarm props & materials:** Prewarm any threat/weapon/bullet meshes during scene init so you never trigger a mid-game shader compile.

---

## 9. Quick troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Character gets shot, falls, and immediately gets back up | `autoGetUp: true` is the default, and `shot` is non-lethal | Set `dms.config.autoGetUp = false` and send `shotRelax`, `writhe`, or `bodyRelax` on fatal hits. |
| Character bounces or pogo-sticks on landing | `muscleModel` disabled, `kdHeight` lowered, or `motorBlend: 0` with harsh pose snaps | Keep `muscleModel: true`, default `kdHeight` (`64/56`), and `blend >= 0.08 s` on recipe phases. |
| Character collapses immediately when a recipe plays | Recipe uses `region: 'full'` or `'lower'`, overriding `balance` on the legs | Switch the recipe to `region: 'upper'` or `'arms'`. |
| Character teleports or explodes on spawn | Spawned inside a `BoxCollider3D`, or passed min/max instead of center + half-extents | Use `cx/cy/cz` + `hx/hy/hz` and spawn at `dmsGroundHeightAt(env, x, z)`. |
| Character won't auto-get-up on a raised platform | `sensors.pelvisHeight` measures from `heightAt`, not box tops (known parked limit) | Call `dms.send('getUp')` explicitly when settled on a box/platform; `getUp` itself is box-aware. |
| Character doesn't brace for an incoming threat | Threat is behind the character (unseen by default), misses the body cylinder, or `ttl` expired | Pass `seen: true` if the character is aware of it, or aim `vel` through the character's COM. |
| Character shrugs off huge pushes unnaturally | Default procedural `balance.assist` (`1.0`) is active | Switch to `useLearnedBalance: true` for `0.00 J` assist, or lower `balance.assist` / trigger `catchFall` on heavy impacts. |
| Arms snap when switching from aiming/recipe back to balance | `motorBlend` set to `0` | Keep `motorBlend: 1` (supervisor automatically resets `worldSpace` each step). |
| Runs differently at 144 Hz vs 60 Hz | `fixedStep` set to `0` | Keep `fixedStep: 1 / 60` and render with `dms.interpolationAlpha`. |
