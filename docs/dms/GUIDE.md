# DMS Complete Practical Guide (Setup, Authoring, Tuning & Realism)

A comprehensive, beginner-friendly manual for Fresnel Engine's **Dynamic Motion Synthesis (DMS)** system. Written so a junior developer can go from zero to building, tuning, and shipping realistic GTA IV / RDR2-style physical characters — with screenshots, plain-English explanations, and **4 full start-to-finish worked examples**. [← index](../DMS.md)

---

## Table of contents

1. [Plain-English Glossary (read this first!)](#1-plain-english-glossary-read-this-first)
2. [Mental Model & "Which Tool Should I Use?"](#2-mental-model--which-tool-should-i-use)
3. [Touring the Active Ragdoll / DMS Lab](#3-touring-the-active-ragdoll--dms-lab)
4. [Hello DMS: Minimal Setup in Code (Line by Line)](#4-hello-dms-minimal-setup-in-code-line-by-line)
5. [Choosing Your Motor Mode](#5-choosing-your-motor-mode-game-ready-dmsbvhdriver-vs-procedural-vs-zero-wrench-vs-r3-vs-hybrid)
6. [Using Each DMS System (Cookbook Reference)](#6-using-each-dms-system-cookbook-reference)
7. [Worked Example 1: Authoring & Tuning a Custom "Chest Shove & Guard" Animation](#7-worked-example-1-authoring--tuning-a-custom-chest-shove--guard-animation)
8. [Worked Example 2: Tuning a Gunshot from "Cartoonish Recovery" to "Gritty Limp or Fatal Collapse"](#8-worked-example-2-tuning-a-gunshot-from-cartoonish-recovery-to-gritty-limp-or-fatal-collapse)
9. [Worked Example 3: Car Near-Miss vs Blindside Hit (Hybrid + R6 Anticipation + R5 Damage)](#9-worked-example-3-car-near-miss-vs-blindside-hit-hybrid--r6-anticipation--r5-damage)
10. [Worked Example 4: Training a Custom Style-Guided Zero-Assist Neural Policy (R3 + BVH)](#10-worked-example-4-training-a-custom-style-guided-zero-assist-neural-policy-r3--bvh)
11. [Inspecting, Debugging & Tuning Tools](#11-inspecting-debugging--tuning-tools)
12. [Making Animations as Realistic as Possible (The 5 Levers)](#12-making-animations-as-realistic-as-possible-the-5-levers)
13. [How to Automate Making Animations & Behaviors](#13-how-to-automate-making-animations--behaviors)
14. [Quick Troubleshooting Reference](#14-quick-troubleshooting-reference)

---

## 1. Plain-English Glossary (read this first!)

If you're new to physics-driven animation, here is every term you'll see in DMS translated into plain English:

| Term | Plain-English meaning |
|---|---|
| **XPBD (`ArticulatedHumanoid`)** | The physics solver that moves the character's **21 rigid body parts** (pelvis, spine, chest, neck, head, clavicles, upper/lower arms, hands, thighs, shins, feet, toes) and keeps the **20 joints** connected without exploding or stretching. |
| **PD Motor** | A virtual muscle at each joint. You give it a **target angle** (where you want the joint to bend), **strength / tone** (how hard it tries), and **damping** (how much it resists bouncing). Every motor has a real **torque cap** (`maxTorque`) so heavy impacts can overpower it naturally. |
| **Tone (`0..1`)** | How strongly a character's muscles hold a pose. `1.0` = tense/stiff, `0.6` = relaxed/natural, `0.0` = completely limp ragdoll. |
| **Co-contraction (`0..1`)** | Tensing opposing muscles at the same time (like bracing your abs and neck before a punch). It makes joints **stiffer against outside hits** without pulling them into a different pose. |
| **R2 Muscle Model** | Realistic human joint limits and strength asymmetry: e.g., your knee extends harder than it flexes, your ankle pushes down (plantarflexion) much harder than it lifts up (dorsiflexion), and fast-moving muscles lose torque (Hill curve). |
| **Capture Point (ICP)** | The spot on the floor where the character **must place a foot** to stop themselves from falling, given their current center-of-mass position and velocity. When ICP moves past the foot edge, DMS triggers a protective step. |
| **"Hand of God" Assist** | Invisible external forces on the pelvis (uprighting torque + upward lift) that help procedural ragdolls stand and get up reliably. Great for forgiving arcade gameplay; turning it off (`R3 Zero-Assist`) makes motion much more realistic. |
| **`base` vs `overlay` vs `request`** | **Roles** in `DmsSupervisor`. Only **one `base`** runs at a time (`balance`, `catchFall`, `getUp`, `writhe`, `bodyRelax`). **`overlay`** behaviors (`shot`, `pointGun`, `headLook`, `grab`, `recipe`) layer on top of the base using **body-region masks** (`UPPER`, `ARMS`, `LOWER`, `FULL`). **`request`** behaviors (`lean`, `anticipate`) steer balance on the same frame. |
| **`fixedStep` & `interpolationAlpha`** | Physics always runs in fixed `1/60 s` ticks so a reaction plays out identically at 30, 60, or 144 fps. `interpolationAlpha` smoothly blends the visual skeleton between the last two physics ticks so rendering looks silky smooth at any refresh rate. |
| **`registerBehavior()`** | Plug your own custom `DmsBehavior` directly into `DmsSupervisor` at runtime without modifying engine files — it gets full priority arbitration, `motorBlend`, `activeMask`, and event logging automatically. |

---

## 2. Mental Model & "Which Tool Should I Use?"

Think of a DMS character as **four layers stacked bottom-to-top**:

```mermaid
flowchart TD
    L4["4. Motion Sources & State<br/>DmsHybridTracker (clips) · DmsRecipe (poses) · DmsCondition (R5) · Anticipation (R6)"]
    L3["3. Behavior Director (DmsSupervisor)<br/>Typed message bus · 25 built-in + registerBehavior() plugins · body-region masks · transition table"]
    L2["2. Motor Core<br/>Procedural SIMBICON Balance & Get-Up  ·  Zero-Wrench (assist=0)  ·  R3 Learned Policies"]
    L1["1. Physical Body (ArticulatedHumanoid)<br/>21 rigid bodies · 20 joints · R2 muscle-model PD motors · XPBD contacts, HAND_L/R pins & pair collision"]
    L4 --> L3 --> L2 --> L1
```

- **Why layers matter:** You almost never write joint math directly. Instead, you tell **Layer 3 (`DmsSupervisor`)** *what happened* (`dms.send('shot', ...)`, `dms.send('threat', ...)`, `dms.send('playRecipe', ...)`), and the supervisor combines it with **Layer 2** (balance / stepping) and drives **Layer 1** (XPBD muscles) automatically.

### Quick decision chart: "I want to make X — which tool do I open?"

```mermaid
flowchart LR
    Q{"What are you trying to do?"}
    Q -->|"A new flinch, guard, stagger, or salute"| A["Pose Studio + Recipe Builder<br/>(?mode=pose → ?mode=recipe)"]
    Q -->|"A realistic walk/run/idle from mocap"| B["Bundled CMU BVH clips +<br/>DmsHybridTracker"]
    Q -->|"Tweak how an existing reaction feels"| C["DMS Tuner (T) +<br/>A/B Compare (?mode=compare)"]
    Q -->|"Auto-find best numbers for stability/realism"| D["npm run dms:optimize<br/>(--groups ...)"]
    Q -->|"Custom physics logic (new sensor/state)"| E["dms.registerBehavior()<br/>(zero edits to engine)"]
    Q -->|"A zero-assist balance style from mocap"| F["npm run dms:train --bvh ..."]
```

---

## 3. Touring the Active Ragdoll / DMS Lab

Before writing a line of code, open `examples/features/active-ragdoll` in your browser. Every feature in DMS can be tested, inspected, and exported from here.

### Desktop Sandbox (`?view=full`)
![Active Ragdoll and DMS Lab Sandbox overview](images/lab-sandbox-overview.png)

- **Top bar:** Switch renderer (`WebGPU` / `WebGL 2`), quality tier (`phone`..`ultra`), toggle **Panel**, **Inspector** (Fine Motor Inspector), **Tuner** (`T`), **Mode switcher** (`Sandbox`, `Character view`, `Pose studio`, `Recipe builder`, `A/B compare`), and **Simple** phone view.
- **Status pill (top right):** Your live X-ray into DMS. It always prints `DMS [...]` showing the exact active behaviors right now (e.g. `DMS [shot+catchFall]`, `DMS [getUp] · rise`, `R3 zero-assist`, `BRACE`/`SHIELD %`, `DMG %`).
- **Left panel:** Pick any of the 42 built-in DMS presets (`KeyP` to trigger, `Digit0` to reset), toggle **Auto get-up after falls** (off = stay down / fatal), toggle **Zero-assist learned balance (R3)** and **Zero-assist learned get-up (R3)** independently, enable hero WASD/touch control + environment reactions, or fire quick scenarios (`R6 Threat`, `R5 Leg injury`, `Car hit`, `Stairs`). The Verlet hero hides automatically while the XPBD dummy is active so characters never overlap.

### Simplified Phone View (`?view=simple`, auto on touch phones)
![Active Ragdoll Lab Simplified phone view](images/lab-phone-simple.png)

On touch phones the lab automatically switches to a compact 2-row bottom dock (tap **⚙ Full** in the top bar anytime to return to the full desktop panels):
- **Row 1:** Preset dropdown, **▶ Run**, and **↺ Reset**.
- **Row 2:** One-tap **Shove**, **Shot**, **Threat** (R6), **Stairs**, **R3 0-Assist**, and **Stick** (on-screen movement pad).

---

## 4. Hello DMS: Minimal Setup in Code (Line by Line)

Here is the complete, minimal setup to put a physical DMS character into any Fresnel / Three.js scene:

```ts
import * as THREE from 'three';
import {
  ArticulatedHumanoid,
  DmsSupervisor,
  ARTICULATED_BODY,
  dmsGroundHeightAt,
  type ArticulatedEnvironment,
} from 'fresnel-engine/characters';

// 1. Create the 21-body XPBD physical skeleton.
//    Default proportions match HumanoidRig (~1.75 m tall, ~75 kg anthropometric masses).
const rig = new ArticulatedHumanoid();

// 2. Describe the physical world the character can touch or grab.
//    IMPORTANT: BoxCollider3D takes CENTER (cx, cy, cz) + HALF-EXTENTS (hx, hy, hz).
//    A 3 m wide, 0.9 m tall, 0.5 m thick waist-high wall sitting on y = 0 has:
//    cy = 0.45, hy = 0.45 (NOT min/max corners!).
const env: ArticulatedEnvironment = {
  heightAt: (x, z) => 0, // flat floor at y = 0 (or sample your terrain heightfield)
  boxes: [
    { cx: 0, cy: 0.45, cz: 3, hx: 1.5, hy: 0.45, hz: 0.25, yaw: 0 },
  ],
  cylinders: [],
  groundFriction: 0.9,
};

// 3. Spawn the character standing on top of whatever surface is at (x, z).
//    Using dmsGroundHeightAt() ensures you never spawn inside a stair step or platform.
const spawnY = dmsGroundHeightAt(env, 0, 0);
rig.resetStanding(0, spawnY, 0, /* facing yaw in radians */ 0);

// 4. Create the supervisor (the "brain" that runs balance, reactions, and get-up).
//    Note: `env` is passed to `dms.step(frameDt, env)` each frame (so you can swap levels/water live).
const dms = new DmsSupervisor(rig, {
  autoGetUp: true,              // true = recover after falling; false = stay down (e.g. dead)
  autoGrab: true,               // reach for nearby 3D box/stair edges while falling (pins on HAND_L/R)
  autoTeeter: true,             // lean back & windmill at ledges instead of stepping off
  autoFallOverWall: true,       // tip over waist-high walls when pushed into them (supports box.yaw)
  autoCollisionReaction: true,  // brace/react when bumping into obstacles
  fallingReaction: 'catchFall', // 'catchFall' | 'smartFall' | 'rollUp' | 'relax'
  motorBlend: 1,                // smooth joint hand-overs (never set 0 unless debugging)
  fixedStep: 1 / 60,            // deterministic physics across 30 / 60 / 144 fps
  useLearnedBalance: false,     // set true for R3 zero-assist neural balance
  useLearnedGetUp: false,       // set true for R3 learned get-up
});

// 5. Each render frame: step physics (passing `env`), then copy the interpolated pose onto your 3D mesh rig.
//    For two or more DMS characters in the same scene, call `ArticulatedHumanoid.solvePairCollisions(rigA, rigB, 0.6)`.
function onFrame(frameDt: number) {
  dms.step(frameDt, env);
  rig.poseHumanoidRig(humanoidRig.bones, dms.interpolationAlpha);
}
```

### Resetting cleanly between rounds / respawns
Always call **both** of these together:
```ts
dms.resetCharacterState();
rig.resetStanding(spawnX, dmsGroundHeightAt(env, spawnX, spawnZ), spawnZ, spawnYaw);
```
`resetCharacterState()` clears active behaviors, hand/body pins (slots `0–1`, `4–9`), R5 damage/fatigue, R6 threats, and registered weapons — while **keeping** any `dms.tunables` tweaks you applied.

---

## 5. Choosing Your Motor Mode (Game-Ready `DmsBvhDriver` vs Procedural vs Zero-Wrench vs R3 vs Hybrid)

For **shipping a game today**, start with **`DmsBvhDriver`** (PuppetMaster / Euphoria-style active-ragdoll BVH locomotion + automatic ragdoll recovery):

```ts
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DmsBvhDriver,
  DmsSupervisor,
  bakeBvhDriverCycle,
  parseBvhClip,
} from 'fresnel-engine/characters';

const rig = new ArticulatedHumanoid();
const dms = new DmsSupervisor(rig);
const walkClip = parseBvhClip(walkBvhText, { facingYaw: 0, restHipsY: rig.dims.hipY });
const walkCycle = bakeBvhDriverCycle({ name: 'walk', clip: walkClip, startSec: 0.3, endSec: 1.4, loop: true });
const driver = new DmsBvhDriver(walkCycle);
driver.resetRigToStart(rig, 0, 0, 0, 0, 0);

// Each fixed 60 Hz step:
driver.step(rig, dms, 1 / 60, desiredYaw, env);

// Smoothly cross-fade clips anytime:
driver.setClip(runCycle, 0.25);

// Real impacts — light bump stumbles & recovers; heavy hit / gunshot ragdolls, gets back up & resumes walking!
driver.applyImpact(rig, dms, ARTICULATED_BODY.CHEST, new THREE.Vector3(24, 0, -10));
driver.applyImpact(rig, dms, ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 0, -56));
driver.applyImpact(rig, dms, ARTICULATED_BODY.CHEST, new THREE.Vector3(6, 0, -45), { shot: true, damage: 0.35 });
```

DMS supports five operating modes. You can switch between them live at runtime:

| Mode | How to enable | Best for | Trade-offs |
|---|---|---|---|
| **Procedural DMS (default)** | `useLearnedBalance: false`, `balance.assist: 1` | Gameplay NPCs that must reliably survive shoves (**100%** across all 5 batch scenarios), recover from knockdowns, climb/grab, and obey `lean`/`crouch`/`blockStepsToward`. | Uses external pelvis/get-up assist (`~69 J/s`; **60% realism**). |
| **Procedural Zero-Wrench** | `balance.assist: 0` | Quiet standing & small pushes with **0.00 J external pelvis wrench** via internal `driveParentWorld` hip torso control + `160 N·m` CoP ankle feedback (real forward/backward asymmetry: `0.44` vs `0.19 m/s`). | Multi-step internal-only recovery for large shoves (10–60 N·s) isn't solved yet (`4%` on full `shove` suite). |
| **R3 Zero-Assist Learned** | `useLearnedBalance: true`, `useLearnedGetUp: true` (or `dms.setLearnedBalance(true)`) | Experimental neural balance core (`2.95 KB` / `3.9 KB` policies) that runs strictly internal joint torques on standing and squat-to-stand. | Upper-body overlays (`shot`, `pointGun`, `headLook`, `playRecipe`, `grab`) compose on top; current linear `36→18` policy scores `4%` on full `shove` suite. |
| **Hybrid (`partialUpper`)** | `new DmsHybridTracker({ mode: 'partialUpper' })` | Everyday walking, jogging, and cutscenes where feet must stay 100% crisp and on-navmesh, while torso, head, clavicles, arms, and wrists react physically. | Legs are kinematic; hand off to full `DmsSupervisor` on a knockdown, car hit, or explosion. |
| **Hybrid (`fullActive`)** | `new DmsHybridTracker({ mode: 'fullActive' })` | Full-body physicalized locomotion across all 20 joints with Feedback Error Learning (FEL) and slope/mud/injury/fatigue modifiers. | Requires lower motor gains (`trackingStrength ~0.45`) and yields more on uneven obstacles. |

### R3 Zero-Assist mode in action
Check **Zero-assist learned balance + get-up (R3)** in the left panel (or tap **R3 0-Assist** on phones) and press `P` to trigger a shot — the HUD displays `R3 zero-assist` while the `shot` overlay composes on top of the zero-assist neural balance core:

![R3 Zero-Assist learned balance composing with shot overlay](images/reaction-r3-zero-assist.png)

---

## 6. Using Each DMS System (Cookbook Reference)

### 6.1 Poses & Recipes (custom physical animations without code)
Use **Pose Studio** + **Recipe Builder** whenever you want a custom choreographed reaction (flinch, salute, stagger, guard, dramatic slump) that still obeys gravity and balance.

- **Joint angle sign conventions** (`DmsPose`, parent-relative YXZ Euler `[pitch, yaw, roll]` in radians):
  - `SPINE` / `CHEST` / `NECK` / `HEAD`: **+pitch** curls forward, **−pitch** arches back.
  - `SHOULDER_L` / `SHOULDER_R`: **−pitch** raises arm forward; **+roll** (left) / **−roll** (right) lifts arm sideways.
  - `ELBOW_L` / `ELBOW_R`: **−pitch** bends the elbow.
  - `HIP_L` / `HIP_R`: **−pitch** lifts the thigh forward.
  - `KNEE_L` / `KNEE_R`: **+pitch** bends the knee.
- **Built-in poses** always available by name: `'rest'`, `'guard'`, `'armsOut'`, `'reachForward'`, `'flinchRight'`, `'flinchLeft'`, `'curl'`, `'archBack'`, `'crouch'`.

### 6.2 Gunshots, persistent injury (R5) & lethal vs non-lethal hits
![R5 Leg injury reaction showing DMG 15% in the HUD](images/reaction-shot-damage.png)

- **Non-lethal hit (gets knocked down, then stands back up limping):**
  ```ts
  dms.send('shot', {
    bodyIndex: ARTICULATED_BODY.THIGH_R,
    dir: new THREE.Vector3(0, -0.05, -1).normalize(),
    impulse: 32,          // N·s (~15–20 pistol, ~30–45 rifle/shotgun)
    worldPoint: hitPoint, // optional exact point for realistic spin/whip
    reachForWound: true,  // free hand reaches toward the hit body part
    duration: 1.4,
    damage: 0.55,         // R5 persistent damage [0..1] to the struck region
  });
  ```
- **Burst fire (up to 4 overlapping delayed-impulse bullets):**
  ```ts
  dms.send('shotNewBullet', { bodyIndex: ARTICULATED_BODY.CHEST, dir, impulse: 18, damage: 0.2 });
  ```
- **Lethal hit (muscles fade out & character stays down):**
  ```ts
  dms.config.autoGetUp = false; // stop automatic get-up
  dms.send('shot', { bodyIndex: ARTICULATED_BODY.SPINE, dir, impulse: 38, damage: 1.0 });
  dms.send('shotRelax', { relaxPeriodLower: 1.0, relaxPeriodUpper: 1.8, finalStrength: 0.04 });
  // Alternatives: dms.send('writhe', { duration: 10 }) or dms.send('bodyRelax')
  ```
- **Direct R5 condition control (`dms.condition`):**
  - `dms.condition.applyDamage('rightLeg', 0.85)` — weakens right-leg motors, automatically biases `BalanceController` stepping onto the healthy left leg, and adds subtle injured-knee flexion (shown as `DMG 15%` in the HUD above).
  - `dms.condition.heal('rightLeg', 1)` or `dms.condition.reset()` — restores full health and clears fatigue.

### 6.3 Anticipation & bracing against incoming threats (R6)
![R6 Anticipation bracing against incoming red bumper prop](images/reaction-threat-brace.png)

```ts
dms.send('threat', {
  id: 'car-1',
  pos: carPos,     // THREE.Vector3
  vel: carVel,     // THREE.Vector3 (m/s)
  kind: 'vehicle', // 'impact' | 'projectile' | 'vehicle' | 'blast'
  radius: 0.9,     // hazard radius (m)
  // Omit `seen` to auto-check front hemisphere; pass `seen: false` for a blindside hit!
  ttl: 3.0,
});
```
- **Seen threats** ramp smoothly over the last `1.0 s` before impact: stiffens torso/neck/legs via `coContraction`, drops into a `0.10 m` defensive crouch, leans and shifts hips away from the impact, blocks steps *toward* the hazard (`blockStepsToward`), and raises both arms to guard the head inside `0.45 s` (except `'blast'`, which braces without raising hands).
- **Unseen threats** (`seen: false` or approaching from behind) produce **zero bracing**.

### 6.4 Aiming, looking, leaning, grabbing, falls & water
- **Look at target:** `dms.send('headLook', { target: targetVec3, stiffness: 0.85 })` (pauses automatically during `getUp`).
- **Point arm:** `dms.send('pointArm', { right: targetVec3, stiffness: 0.8 })` (or `left`). Both `pointArm` and `pointGun` automatically yield to arm bracing during `catchFall`, `smartFall`, `bodyRollUp`, `bodyRelax`, `getUp`, `electrocute`, and `writhe`.
- **Aim & fire weapon** (weapon mass & recoil attach to `HAND_L` / `HAND_R`):
  ```ts
  dms.send('registerWeapon', { id: 'pistol', hand: 'right', mass: 0.9, recoil: 3.5 });
  dms.send('setWeaponMode', { mode: 'pistol', weaponId: 'pistol' }); // 'none' | 'pistol' | 'dual' | 'rifle'
  dms.send('pointGunExtra', { lookAtTarget: true, supportHand: true });
  dms.send('pointGun', { target: aimPos });
  dms.send('fireWeapon', { hand: 'right' });
  ```
- **Leaning:** `leanInDirection`, `hipsLeanInDirection`, `forceLeanInDirection` (plus `*ToPosition`, `*TowardsObject`, `*Random`, and `stopLean`). All lean requests run in the `prepare()` pre-pass so they act on the **same frame**.
- **Grabbing & restraints** (pins attach to `HAND_L` / `HAND_R`): `autoGrab: true` grabs nearby 3D box/stair edges while falling (rotated `box.yaw` supported); trigger manually with `dms.send('grab', { targetPoint, maxForce: 650, duration: 2.2 })` (pins `0–1`, breaks as `yanked` if overloaded; refused while handcuffed). Restraints: `dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true })` (pins `4–5`, ankles `8–9`). Carrying: `dms.send('carried', { pelvis: holdTarget, chest: chestTarget, tone: 0.15 })` (pins `6–7`).
- **Falls, damage & status:**
  - `dms.send('setFallingReaction', { reaction: 'smartFall' })` (`'catchFall' | 'smartFall' | 'rollUp' | 'relax'`).
  - `dms.applyRegionDamage('leftLeg', 0.4)` lowers `DmsCondition` region health *and* whole-body `health` proportionally (head `0.7×`, torso `0.55×`, limbs `0.35×`), eventually collapsing the character below `minStandHealth`. Built-in shot presets already pass `damage`.
  - `canGetUp()` automatically waits until `shot` or `onFire` finishes before lifting the character.
  - Status reactions: `electrocute`, `onFire`, `writhe`.
- **Water:** `env.water = { level: 0 }` (or wave function `(x, z) => y`) + `dms.send('buoyancy', { level: 0 })` / `dms.send('setCharacterUnderwater', { underwater: true, water: { level: 0 } })`.

---

## 7. Worked Example 1: Authoring & Tuning a Custom "Chest Shove & Guard" Animation

**Goal:** Build a realistic physical reaction where a bouncer gets shoved hard in the chest, arches back with the impact, catches their balance with a step, raises their hands into a boxing guard, and then relaxes back to idle — **without writing any custom physics code**.

### Step 1: Author two poses in Pose Studio (`?mode=pose`)
![Pose Studio with guard pose loaded](images/studio-pose-editor.png)

1. Open `examples/features/active-ragdoll/?mode=pose`.
2. Let's build **`chestRecoil`** (the moment of impact):
   - Select `spine` → set **Pitch** to `-18°` (`-0.31 rad`, arches backward).
   - Select `chest` → set **Pitch** to `-15°` (`-0.26 rad`).
   - Select `neck` → set **Pitch** to `+14°` (`+0.24 rad`, chin tucks slightly so the head doesn't whiplash awkwardly).
   - Select `shoulder (left)` → **Pitch** `-25°`, **Roll** `+30°` (arms fling slightly out/up). Click **Mirror L↔R** to copy symmetrically to the right arm!
   - Type `chestRecoil` in the **LIBRARY** box and click **Save**.
3. Next, load the built-in **`guard`** pose from the library dropdown (click **Load**) to inspect it (shown in the screenshot above: `SHOULDER_L: pitch -69° yaw 0° roll 14°`, elbows bent, hands up near chin). Tweak if desired and click **Export** to save your poses JSON.

### Step 2: Assemble & tune the timeline in Recipe Builder (`?mode=recipe`)
![Recipe Builder showing phase timeline and Copy code](images/studio-recipe-builder.png)

1. Switch the top-bar dropdown to **Recipe builder** (`?mode=recipe`).
2. Set **region** to **`upper`** (critical! If you pick `full`, the recipe overrides the legs and the character will collapse instead of taking a protective step).
3. Under **START PUSH (OPTIONAL)**, choose `CHEST`, direction `from front (push back)`, amount `24 N·s`.
4. Add 3 phases:
   - **Phase 1:** `chestRecoil`, duration `0.28 s`, **tone `0.65`** (NOT `1.0`! Lower tone lets the 24 N·s push deform the torso organically), **blend `0.06 s`** (snappy impact reflex).
   - **Phase 2:** `guard`, duration `1.10 s`, **tone `0.82`**, **blend `0.22 s`** (deliberate recovery into guard while the legs finish stepping).
   - **Phase 3:** `rest`, duration `0.50 s`, **tone `0.55`**, **blend `0.40 s`** (relaxed ease back to standing).
5. Click **▶ Play** and watch carefully:
   - *Too stiff / robotic?* Drop Phase 1 `tone` from `0.65` to `0.50` and raise Phase 2 `blend` to `0.28 s`.
   - *Arms snap when returning to idle?* Increase Phase 3 `blend` to `0.45 s`.

### Step 3: Verify in code
Click **Copy code** in Recipe Builder and paste it straight into your game:

```ts
dms.send('playRecipe', {
  recipe: {
    name: 'chest shove & guard',
    region: 'upper',
    impulse: { body: 'CHEST', dir: [0, 0.08, -1], amount: 24 },
    phases: [
      { pose: 'chestRecoil', duration: 0.28, tone: 0.55, blend: 0.06 },
      { pose: 'guard',       duration: 1.10, tone: 0.82, blend: 0.25 },
      { pose: 'rest',        duration: 0.50, tone: 0.55, blend: 0.45 },
    ],
  },
  poses: [
    {
      name: 'chestRecoil',
      joints: {
        SPINE: [-0.31, 0, 0],
        CHEST: [-0.26, 0, 0],
        NECK: [0.24, 0, 0],
        SHOULDER_L: [-0.44, 0, 0.52],
        SHOULDER_R: [-0.44, 0, -0.52],
        ELBOW_L: [-0.5, 0, 0],
        ELBOW_R: [-0.5, 0, 0],
      },
    },
  ],
});
```

---

## 8. Worked Example 2: Tuning a Gunshot from "Cartoonish Recovery" to "Gritty Limp or Fatal Collapse"

**Problem:** You trigger `Shot — Gut curl (shotInGuts)`. The character folds over, falls down, and 3 seconds later pops back up at 100% strength like nothing happened. Let's diagnose *why* and tune both a **gritty non-lethal limp** and a **realistic fatal collapse**.

### Step 1: Diagnose why they got back up (Tuner → Events)
![DMS Tuner Events tab showing exact transition reasons](images/tuner-events.png)

1. Open the Lab, press **`T`** to open the **DMS Tuner**, click the **Events** tab, and trigger the shot (`KeyP`).
2. Read the log from bottom to top:
   - `start shot – message 'shot'`
   - `balance → stepping – capture point 0.25 m > step trigger 0.24 m`
   - `balance → stumbling – step 2 not captured`
   - `start catchFall` → `end catchFall – settled` → **`start getUp`** (because `autoGetUp: true` is on by default!).

### Step 2: Tune the shot feel live in Tuner (`T`)
![DMS Tuner panel showing live sliders](images/tuner-panel.png)

1. Switch to the **Tune** tab and select the **`shot`** and **`shotArms`** groups on the left:
   - Increase **`shotArms.reachDelay`** to `0.22 s` so the hand reacts after a realistic human nerve delay instead of teleporting to the wound on frame 1.
   - Adjust **`shot.torsoCurl`** (higher = deeper gut fold) and **`blend.shot`** (`0.06–0.08 s` for sharp impact without snapping).
2. Switch to **A/B Compare** (`?mode=compare`), click **Pin current as A** before your edits, apply your edits to **B**, and click **▶ Run both** to see the exact difference side-by-side!
3. Click **Export** in the Tuner to save your overrides JSON, or click **Copy batch command** to verify them across 24 random seeds:
   ```sh
   npm run dms:batch -- --scenario shot --runs 24 --seed 1001 --tune my-shot-tune.json
   ```

### Step 3: Wire the non-lethal vs fatal behavior in your game

```ts
function onBulletHit(dms: DmsSupervisor, bodyIndex: number, dir: THREE.Vector3, hpRemaining: number) {
  if (hpRemaining > 0) {
    // NON-LETHAL: stagger/fall, keep persistent R5 injury so they limp when they get back up!
    dms.config.autoGetUp = true;
    dms.send('setCharacterHealth', { health: Math.max(0.35, hpRemaining / 100) });
    dms.send('shot', {
      bodyIndex,
      dir,
      impulse: 28,
      reachForWound: true,
      duration: 1.6,
      damage: 0.65, // weakens that limb; leg hits bias steps onto the healthy leg
    });
  } else {
    // LETHAL: disable autoGetUp and let muscles fade out into a natural collapse!
    dms.config.autoGetUp = false;
    dms.send('shot', { bodyIndex, dir, impulse: 38, reachForWound: true, duration: 1.2, damage: 1.0 });
    dms.send('shotRelax', {
      relaxPeriodLower: 0.9,  // legs buckle first
      relaxPeriodUpper: 1.7,  // upper body clutches wound briefly before going limp
      finalStrength: 0.04,
    });
  }
}
```

---

## 9. Worked Example 3: Car Near-Miss vs Blindside Hit (Hybrid + R6 Anticipation + R5 Damage)

**Goal:** An NPC is walking down a sidewalk using a normal walk clip. A car speeds toward them. If the NPC **sees** it coming, they crouch, tense up, and throw their arms up to guard their head before impact. If the car hits them from **behind**, they never brace and take a full blindside ragdoll hit.

```ts
import * as THREE from 'three';
import {
  ArticulatedHumanoid,
  DmsSupervisor,
  DmsHybridTracker,
  ARTICULATED_BODY,
  type ArticulatedEnvironment,
  type HumanoidBone,
} from 'fresnel-engine/characters';

type Bones = Record<HumanoidBone, THREE.Object3D>;
declare const npcBones: Bones; // the bones of your character's model
const env: ArticulatedEnvironment = { heightAt: () => 0 };
const rig = new ArticulatedHumanoid();
const dms = new DmsSupervisor(rig, { useLearnedBalance: false, autoGetUp: true });
const hybrid = new DmsHybridTracker({ mode: 'partialUpper', enableFel: true });

let mode: 'walking' | 'fullPhysics' = 'walking';

// Called by your AI / perception system when a fast vehicle enters danger range:
function onCarApproaching(carPos: THREE.Vector3, carVel: THREE.Vector3, npcSeesCar: boolean) {
  if (npcSeesCar && mode === 'walking') {
    // Hand over to full DMS so the character can crouch, lean away, and block steps into the car!
    mode = 'fullPhysics';
  }
  dms.send('threat', {
    id: 'oncoming-car',
    pos: carPos,
    vel: carVel,
    kind: 'vehicle',
    radius: 0.95,
    seen: npcSeesCar, // true -> full R6 brace + crouch + arm guard; false -> zero bracing!
    ttl: 2.5,
  });
}

// Called on actual bumper contact:
function onCarImpact(impactDir: THREE.Vector3, speedMps: number) {
  mode = 'fullPhysics';
  const impulse = Math.min(85, speedMps * 7.5);
  dms.send('shot', {
    bodyIndex: ARTICULATED_BODY.PELVIS,
    dir: impactDir,
    impulse,
    reachForWound: false,
    damage: Math.min(1, speedMps / 12),
  });
}

// Per-frame update:
function updateNpc(dt: number, clipBones: Bones, gaitPhase: number, rootPos: THREE.Vector3, yaw: number) {
  if (mode === 'walking') {
    // Sync any lingering R5 injury/fatigue so a previously hurt NPC visibly limps while walking!
    hybrid.syncCondition(dms.condition);
    hybrid.step(rig, dt, gaitPhase, clipBones, env);
    hybrid.poseBlendedHumanoidRig(rig, clipBones, npcBones, 1.0);
  } else {
    dms.step(dt, env);
    rig.poseHumanoidRig(npcBones, dms.interpolationAlpha);
  }
}
```

---

## 10. Worked Example 4: Training a Custom Style-Guided Zero-Assist Neural Policy (R3 + BVH)

**Goal:** You have a `.bvh` mocap clip (for example, an athletic fighter stance or a slouched zombie idle) and you want a **zero-assist neural balance policy** (`0.00 J` external assist) that holds that exact style while surviving real physical shoves.

### Step 1: Preview your `.bvh` clip in A/B Compare (`?mode=compare`)
![A/B Compare side-by-side characters and BVH Reference Clip panel](images/studio-ab-compare.png)

1. Open `examples/features/active-ragdoll/?mode=compare`.
2. Pick any of the **6 bundled reference clips** straight from the **Load bundled clip…** dropdown (works in one tap on desktop **and iPhone** — no manual download needed!): 5 real CMU mocap clips (`cmu-02_01-walk.bvh`, `cmu-02_03-run.bvh`, `cmu-02_04-jump-balance.bvh`, `cmu-07_01-walk.bvh`, `cmu-49_04-balance.bvh`) plus `athletic-stand.bvh`. Or drop/open your own `.bvh` via **Open .bvh…** (iOS-safe DOM-attached file picker).
3. Verify the clip plays cleanly on character **A** (feet grounded on `y = 0` while preserving jumps, and aligned beside **B**). Toggle **Collide A & B** when you want to test two-character inter-rig collisions. If the clip faces sideways or backward, adjust **facing** (`+0°`, `+90°`, `±180°`) and note the angle for `--bvh-facing-yaw`.

### Step 2: Run the multi-core ARS trainer with BVH style rewards
```sh
npm run dms:train -- \
  --gens 50 \
  --bvh docs/dms/references/athletic-stand.bvh \
  --style-weight 0.35 \
  --bvh-facing-yaw 0
```
- The trainer uses all CPU cores to evolve a tiny `2.95 KB` deterministic neural network (`TinyMlpPolicy`, `< 0.01 ms`/frame) directly on the 21-body XPBD rig with **`assist = 0`**.
- Watch the output metrics:
  - **`survival`**: fraction of random multi-directional pushes (`≤ 40 N·s`) the character survives without falling.
  - **`styleRms`**: average joint-angle error (rad) against your `.bvh` clip (lower = closer to your mocap stance).
  - **Unseen seed validation (`seed 1001` & `2001`)**: printed at the end so you know the policy generalizes instead of memorizing seed 1.

### Step 3: Load your trained policy at runtime
```ts
const dms = new DmsSupervisor(rig, {
  useLearnedBalance: true,
  useLearnedGetUp: true,
});
// Or toggle on an existing supervisor:
dms.setLearnedBalance(true);
dms.setLearnedGetUp(true);
```

---

## 11. Inspecting, Debugging & Tuning Tools

### Character View (`?mode=character`) — Torque-Load Markers & Slow-Mo
![Character View with live torque-load joint markers](images/studio-character-view.png)

- Switch **Markers** between **torque load** (green → red as joints hit their R2 muscle caps) and **target error** to see immediately which joint is overloaded or lagging.
- Drag **Speed** down to `0.25×` and check **Auto-repeat** to study a split-second reaction frame by frame.
- Click **Snapshot pose** at any frame to freeze that physical pose and save it straight into your Pose Studio library.

### Fine Motor & Limb Inspector — Per-Joint Limits, Drag & Rotate Gizmo
![Fine Motor Inspector with interactive 3D Rotate gizmo](images/fine-motor-inspector.png)

Click **Inspector** in the top bar to take manual control of any joint on the 21-body XPBD rig (or Verlet ragdolls):
1. Click **Spawn puppet** (or move any slider) to take the rig over from DMS.
2. Pick any joint (`Joint 4: shoulderL (swingTwist) → upperArmL`) to test its target pitch/yaw/roll, motor strength, damping, torque cap, and angular limits.
3. Use **Drag** (optionally with **Sticky pin** or **Hold pose after drag**) or toggle **Rotate gizmo** to pose limbs directly in 3D space.

### CLI Batch Runner & Auto-Optimizer
| Goal | Command |
|---|---|
| Verify no regressions across 5 scenarios × 24 runs | `npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json` |
| Validate on unseen seeds (never tune only on seed 1!) | `npm run dms:batch -- --all --runs 24 --seed 1001` |
| Score against the 10 human biomechanics ranges | `npm run dms:batch -- --realism --runs 24` |
| List every tunable key name and group | `npm run dms:batch -- --list` |
| Auto-optimize a group of tunables across all CPU cores | `npm run dms:optimize -- --groups balance,getUp --gens 20 --out tuned.json` |

---

## 12. Making Animations as Realistic as Possible (The 5 Levers)

The biggest difference between "active ragdoll" and **GTA IV / RDR2-level realism** comes down to **5 concrete levers**:

1. **Remove the "hand of god" (`R3 Zero-Assist`):** External pelvis torque/lift (`~65 J/s` in default procedural mode) makes characters shrug off impossible pushes and rise like they're on wires. Enable `useLearnedBalance: true` and `useLearnedGetUp: true` so weight shifts and falls obey real momentum.
2. **Drive everyday motion from real mocap (`.bvh`), not hand-authored poses:** Use `DmsHybridTracker` (`partialUpper` or `fullActive` + Feedback Error Learning) for idle/walk/run, compare live physics against `.bvh` clips in **A/B Compare**, and train R3 policies with `--bvh` style rewards.
3. **Layer human imperfections (`R1 + R2 + R5 + R6`):**
   - Keep **R1** sensorimotor delay & sway (`sense.stepDelay = 0.15 s`, `sense.sway = 0.003 m`, `shotArms.reachDelay = 0.2 s`).
   - Keep **R2** `muscleModel: true` (asymmetric torque caps, Hill torque-velocity curve, asymmetric joint cones).
   - Always send **R6 `threat`** for *seen* hazards and `seen: false` for blindside hits — the visual contrast between bracing and getting blindsided sells realism immediately.
   - Pass **R5 `damage`** on hits and call `hybrid.syncCondition(dms.condition)` so injured NPCs visibly limp and favor their healthy leg.
4. **Use lower muscle tone (`0.55–0.80`) and real blends in Recipes:**
   - **Common junior-dev mistake:** setting `tone: 1.0` and `blend: 0`. That creates a stiff, snapping puppet.
   - Drop `tone` to `0.55–0.80` so gravity and momentum naturally deform the pose, use `0.06–0.10 s` blends for reflexes and `0.25–0.45 s` for recovery, and use `coContraction` (not raw stiffness) when you want tension/fear.
5. **Measure against human biomechanics instead of eyeballing one run:**
   - Run `npm run dms:batch -- --realism` to check the 10 literature-sourced human ranges (quiet sway, step onset, first step length, step/fall thresholds, fall duration, rise time, head impact speed, assist power).
   - Always validate any tuning on unseen seeds (`--seed 1001`, `--seed 2001`).

---

## 13. How to Automate Making Animations & Behaviors

You don't have to hand-key every pose or guess every slider. DMS is designed around **4 automation loops** that let scripts, mocap data, and evolution do the heavy lifting:

### Pipeline A: Auto-generate `DmsPose` / `DmsRecipe` JSON from any `.bvh` mocap clip
Every `.bvh` file (CMU, Mixamo, Rokoko, Move.ai / phone video-to-BVH) can be parsed headlessly in Node via `parseBvhClip()` ([`bvhRetarget.ts`](../../src/physics/bvhRetarget.ts)) and sampled straight into DMS poses:

```ts
import { readFileSync } from 'node:fs';
import { parseBvhClip } from 'fresnel-engine/characters';

const clip = parseBvhClip(readFileSync('docs/dms/references/cmu/cmu-02_01-walk.bvh', 'utf8'));
const keyTimes = [0, 0.35, 0.7, 1.05];
const poses = keyTimes.map((t, i) => ({
  name: `walk_k${i}`,
  joints: clip.samplePose(t), // exact YXZ [pitch, yaw, roll] triples for all 20 joints!
}));
const recipe = {
  name: 'auto-walk-upper',
  region: 'upper' as const,
  phases: poses.map((p, i) => ({
    pose: p.name,
    duration: i === poses.length - 1 ? 0.35 : keyTimes[i + 1] - keyTimes[i],
    tone: 0.65,
    blend: 0.12,
  })),
};
```
Because `clip.samplePose(t)` outputs the **exact** format `RecipeBehavior` plays, you can turn any real-world video → mocap `.bvh` → ready-to-play physical `DmsRecipe` in seconds, then tweak `tone` / `blend` live in **Recipe Builder** (`?mode=recipe`).

### Pipeline B: Auto-tune existing behaviors with `npm run dms:optimize`
Instead of dragging 20 sliders by hand, write down *what success looks like* as a scenario in `dmsBatch.ts` and let **Augmented Random Search (ARS)** evolve all tunable values across every CPU core:

```sh
npm run build   # dms:optimize checks that dist/ is newer than src/physics/*.ts
npm run dms:optimize -- --groups balance,getUp --scenarios shove,knockdown --realism --gens 20 --out tuned.json
npm run dms:batch -- --all --runs 24 --seed 1001 --tune tuned.json
```
- Writes the unified **`fresnel-dms-tune` v1 JSON** format — import it directly into the **DMS Tuner** (`T` → **Import**, merges cleanly without wiping your other tweaks) or load it in code via `readDmsTuneJson()` + `dms.tunables.load(...)`.
- Always validate on unseen seeds (`--seed 1001`, `--seed 2001`) so the optimizer doesn't overfit seed 1.

### Pipeline C: Auto-train zero-assist neural behaviors (`dms:train` / `dms:train:getup` / `dms:train:walk`)
When you want a physically grounded motor skill that uses **zero external assist**, train it directly against the 21-body XPBD rig with optional **BVH imitation/style rewards**:

```sh
npm run dms:train -- --gens 80 --bvh docs/dms/references/cmu/cmu-49_04-balance.bvh --style-weight 0.4 --out style-balance.json
npm run dms:train:getup -- --gens 80 --out getup-policy.json
npm run dms:train:walk -- --gens 100 --pairs 48 --elite 12 --max-sec 8 --curriculum --scaffold --out walk-v2.json
```
You get a tiny deterministic JSON checkpoint (`< 10 KB`, `< 0.02 ms`/frame) with unseen-seed/phase metrics printed automatically.

**Using a trained walk checkpoint in your game:**
- **Make it the built-in default:** Click **Promote** in the DMS Workbench **Runs** tab (or pass `--write-default`), then rebuild `dist/`. Both Studio A/B Compare (**▶ Neural walk**) and `createDefaultWalkPolicy()` use it immediately.
- **Load multiple gaits at runtime:** Call `decodePolicyBase64(ckpt.weightsB64)` + `bakeWalkReferenceCycle(clip, startSec, endSec)` + `new DmsWalkPolicyController(cycle, policy, { enabled: ckpt.useScaffold })`, then step `ctrl.update(rig, 1 / 60, desiredYaw, env.heightAt)` before `rig.step(1 / 60, env)`.

*(Note: `DmsWalkPolicyController` is currently a standalone / Studio / Workbench experimental controller — `2.49 s / 2.76 m` mean on 8 unseen phases at `0.00 J` assist — not yet `DmsSupervisor`'s default locomotion loop.)*

**No CLI required — use the DMS Workbench:**
Start `HOST=<tailnet-ip> PORT=4310 npm run dms:workbench` to upload `.bvh` files, inspect stride speed & loop closure, kick off `walk`/`balance`/`getup`/`optimize` runs, watch auto-recorded 3D clips side-by-side against the BVH reference, edit all 213 tunables, run batch/realism evals, and promote winning checkpoints from a browser on desktop, iPad, or phone. See [`TOOLS.md`](TOOLS.md#self-hosted-dms-workbench-npm-run-dmsworkbench).

### Pipeline D: Ship custom behaviors as isolated plugins (`dms.registerBehavior`)
When a reaction needs custom sensors or logic that a `DmsRecipe` can't express (e.g. "shield eyes from flashbang", "stagger sideways holding a briefcase", "panic flee arm pump"), plug it straight into `DmsSupervisor` without editing engine code:

```ts
dms.registerBehavior(myCustomBehavior, {
  role: 'overlay',            // 'base' | 'overlay' | 'balanceModifier' | 'request'
  pausedBy: ['catchFall', 'smartFall', 'getUp', 'electrocute', 'writhe'],
  blendIn: 0.08,
  blendOut: 0.2,
});
```
Pair that with a small headless test + `dms:batch` scenario, and you (or an AI coding agent) can iterate in a tight **generate → simulate → score → keep/revert** loop with zero browser rendering needed!

---

## 14. Quick Troubleshooting Reference

| Symptom | What to check first | Likely cause & fix |
|---|---|---|
| Character gets shot, falls, and immediately gets back up | Status bar shows `DMS [getUp]` | `autoGetUp: true` is the default, and `shot` is non-lethal. Set `dms.config.autoGetUp = false` and send `shotRelax`, `writhe`, or `bodyRelax` on fatal hits. |
| Character bounces or pogo-sticks on landing | Character View (`0.25×` speed) | `muscleModel` disabled, `kdHeight` lowered, or `motorBlend: 0` with harsh pose snaps. Keep `muscleModel: true`, default `kdHeight` (`64/56`), and `blend >= 0.08 s`. |
| Character collapses immediately when a recipe plays | Recipe `region` field | Recipe uses `region: 'full'` or `'lower'`, overriding `balance` on the legs. Switch to `region: 'upper'` or `'arms'`. |
| Character teleports or explodes on spawn | `env.boxes` definition | Spawned inside a `BoxCollider3D`, or passed min/max instead of center + half-extents. Use `cx/cy/cz` + `hx/hy/hz` and spawn at `dmsGroundHeightAt(env, x, z)`. |
| Character won't auto-get-up on a raised platform | Tuner → Events tab | `sensors.pelvisHeight` measures from `heightAt`, not box tops (known parked limit). Call `dms.send('getUp')` explicitly when settled on a box/platform; `getUp` itself is box-aware. |
| Character doesn't brace for an incoming threat | Status bar (missing `BRACE` / `SHIELD`) | Threat is behind the character (unseen by default), misses the body cylinder, or `ttl` expired. Pass `seen: true` if aware, or aim `vel` through the character's COM. |
| Character shrugs off huge pushes unnaturally | Status bar (no `R3 zero-assist`) | Default procedural `balance.assist` (`1.0`) is active. Enable `useLearnedBalance: true` for `0.00 J` assist, or lower `balance.assist` / trigger `catchFall`. |
| Arms snap when switching from aiming/recipe back to balance | `DmsSupervisorConfig.motorBlend` | `motorBlend` set to `0`. Keep `motorBlend: 1` (supervisor resets `worldSpace` every step). |
| Physics behaves differently at 144 Hz vs 60 Hz | `DmsSupervisorConfig.fixedStep` | `fixedStep` set to `0`. Keep `fixedStep: 1 / 60` and render with `dms.interpolationAlpha`. |
