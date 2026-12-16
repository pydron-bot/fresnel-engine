# GDC Vault Feature Ideas & Implementation Plans

A curated backlog of proven game-engine techniques from the [GDC Vault](https://gdcvault.com/browse/) that fit Fresnel Engine's architecture:

- **Dual backend:** Three.js r186 + TSL compiling cleanly to both WebGPU (WGSL) and WebGL 2 (GLSL), staying within the 16-sampler / 8-vertex-buffer limits.
- **Zero mid-game shader compiles:** Everything is prewarmed at startup or controlled via uniforms/textures.
- **Phone budget first:** Must scale gracefully under the Phone tier cap (≤ 165 draws, ≤ 310k tris).
- **7.0 split alignment:** Each item notes whether it belongs in `core` or a genre kit (`kit:characters`, `kit:urban`, `kit:combat`, etc.) per [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md).

---

## Quick-Reference Priority Table

| # | Feature | Primary GDC Reference | Layer | Size | Best First Payoff |
| :-: | :--- | :--- | :--- | :-: | :--- |
| 1 | Trauma Camera & Framing Math | *Juicing Your Cameras With Math* (Eiserloh) | `core` | **S** | Instant game-feel upgrade for every demo |
| 2 | Inertialization Transitions | *Inertialization in 'Gears of War'* (Bollo) | `kit:characters` | **S–M** | Crisp, zero-double-eval humanoid blends |
| 3 | Raycast Audio Occlusion & Quantized Stems | *GPU RT Audio in Snowdrop* / *Destiny 2 Music* | `core` | **S–M** | Muffled sirens/blasts behind walls, seamless music shifts |
| 4 | Deterministic Input Replay & Rewind | *Rewindable Instant Replay for Temporal Debugging* | `core` | **M** | 1-click bug repros, regression tests, photo/replay mode |
| 5 | Procedural Pose Layering | *An Indie Approach to Procedural Animation* (Rosen) | `kit:characters` | **M** | Lean, recoil, look-at, and foot-plant over minimal clips |
| 6 | Utility AI & Spatial Influence Maps | *Utility AI with Curvature* / *Influence Maps* | `core` / `kit:combat` | **M** | Smarter flanking police, panic crowds, tactical bots |
| 7 | Tiered Crowd Recycling | *Massive Crowd on ACU* / *Hitman: Absolution* | `kit:urban` | **M** | Denser crowds on Phone via LOD promotion/demotion |
| 8 | Smart Objects for Living Worlds | *Watch Dogs 2 Crowd AI* / *Remember to Relax!* | `kit:urban` | **M** | Emergent NPC life at benches, bus stops, shops |
| 9 | CPU Software Occlusion Culling | *Software Occlusion on Mobile ('Life After')* / Intel | `core` | **M–L** | Occlusion culling on Phone & WebGL 2 (no pre-pass) |
| 10 | Clustered Forward Local Lighting | *Advancements in Tiled-Based Compute Rendering* | `core` | **L** | Dozens of dynamic point/spot lights for any game |
| 11 | Incremental Irradiance Probe Volumes | *Scalable Real-Time GI ('Enlisted')* / *Far Cry 3* | `core` | **L** | Dynamic sky/sun/neon bounce GI without ray tracing |
| 12 | Fixed-Point Gerstner Height Lookup | *Fixed Point Iteration – A Simple, Efficient Solver* | `core` | **S** | Exact CPU buoyancy on steep displaced waves |
| 13 | Wave-Variance Roughness Filtering | *'World of Warships': High-Quality Sea 'Till Horizon* | `core` | **S** | Kills far-water specular sparkle/aliasing on Phone |
| 14 | 2D Shore & Obstacle SDF Water Field | *Distance Fields and Shader Simulation Tricks* | `core` | **M** | Automatic foam collars, shallow damping & river flow |
| 15 | Boundary-Aware Shallow-Water `WakeField` | *Fast Water Simulation Using Height Fields* (Müller-Fischer) | `core` | **M** | Wakes bounce off seawalls/docks & slow in shallows |

---

## 1. Animation & Characters

### 1.1 Inertialization Animation Transitions
- **GDC Reference:** *Inertialization: High-Performance Animation Transitions in 'Gears of War'* — David Bollo (The Coalition).
- **Summary:** Standard crossfading evaluates both the outgoing and incoming animation graphs simultaneously and blends their outputs. Inertialization snaps immediately to the new clip on transition, captures the bone-space offset $x_0$ and velocity $v_0$ between the old and new poses, and decays that offset to zero over duration $T$ using a $C^2$-continuous quintic polynomial.
- **Why it fits Fresnel:**
  - Fresnel's 18-bone procedural humanoid (`src/assets/humanoid/rig.ts`, `pose.ts`, `clips.ts`) and `src/animation/stateMachine.ts` frequently interrupt states (walk → sprint → aim → stumble → active-ragdoll stand-up).
  - Evaluates only **one** clip per character per frame, supports overlapping/interrupted transitions cleanly without blend-tree explosion, and keeps CPU cost tiny for crowds.
- **Layer:** `kit:characters` (math helpers in `core` or `src/animation/`).
- **Implementation Plan:**
  1. Add `src/animation/inertialize.ts`:
     - Pure scalar & quaternion inertialization channels (`InertialScalar`, `InertialQuat`) using Bollo's quintic decay polynomial with clamped initial velocity to avoid overshoot.
     - `InertialPoseBlender`: stores per-bone local translation/rotation offsets (`Float32Array` / `Quaternion` pool, zero per-frame allocations) for an $N$-bone rig.
     - `trigger(prevPose, prevVel, nextPose, duration)` and `apply(targetPose, dt)`.
  2. Integrate an optional `blendMode: 'crossfade' | 'inertial'` into `AnimationStateMachine` (`src/animation/stateMachine.ts`) and `HumanoidPose` playback (`src/assets/humanoid/pose.ts`).
  3. Wire ragdoll-to-animation recovery in `ActiveRagdollController` so standing up uses inertialization instead of a linear blend.
  4. **Verification:** Unit tests verifying $C^0$/$C^1$ continuity at $t = 0$, exact convergence to 0 at $t = T$, overshoot bounds, and zero allocations per step.

---

### 1.2 Procedural Pose Layering
- **GDC Reference:** *Animation Bootcamp: An Indie Approach to Procedural Animation* — David Rosen (Wolfire Games).
- **Summary:** Treat keyframe clips as coarse motion anchors and layer lightweight Newtonian/spring-damper procedural adjustments on top: torso banking into turns, head/spine aim tracking, weapon recoil kick, landing squash, and foot-plant slope matching.
- **Why it fits Fresnel:** Fresnel already generates 24 procedural clips in code (`src/assets/humanoid/clips.ts`) and has spring-damped vehicle body motion (`src/vfx/carBody.ts`). Adding a composable pose-layer stack gives characters similar weight and responsiveness without authoring dozens of new clips.
- **Layer:** `kit:characters`.
- **Implementation Plan:**
  1. Add `src/assets/humanoid/poseLayers.ts` with a lightweight `PoseLayerStack` applied after clip sampling and before bone matrix upload:
     - `TurnBankLayer`: leans pelvis/spine laterally proportional to yaw rate × speed.
     - `LookAimLayer`: distributes yaw/pitch across spine, chest, and head with angular limits and smooth damping.
     - `RecoilKickLayer`: additive shoulder/arm/spine spring impulse triggered on fire.
     - `SlopeFootLayer`: adjusts pelvis height and ankle pitch from `WorldQuery.heightAt` / surface normal.
  2. Gate per-character layers by distance / tier (full stack for player + near NPCs; disabled on far GPU-skinned crowd).
  3. **Verification:** Deterministic pose-snapshot tests in Vitest and visual check in Alpine Sandbox / Curbside.

---

### 1.3 Tiered Crowd Promotion & Demotion (AI Recycling)
- **GDC Reference:** *Massive Crowd on ACU: AI Recycling* (Ubisoft) & *Crowds in Hitman: Absolution* (IO Interactive).
- **Summary:** Partition crowds into fidelity tiers: **Bulk** (cheap path-following + GPU-skinned instancing, no per-frame obstacle avoidance or physics), **Active** (full steering, separation, reactions, collision), and **Hero/Ragdoll** (full active ragdoll + combat/interaction). Dynamically promote entities entering the camera/action radius and demote those leaving, recycling a fixed pool of full-AI slots.
- **Why it fits Fresnel:** Mirrors `RagdollBudgetPool` (`src/physics/activeRagdoll.ts`), which already caps active ragdolls per tier (`phone: 2 … ultra: 8`). Extending the same pool architecture to `SidewalkCrowdSim` (`src/ai/sidewalks.ts`) and `CharacterBatch` (`src/assets/characterBatch.ts`) lets Phone run denser streets without CPU spikes.
- **Layer:** `kit:urban` (generic `FidelityPool<T>` utility in `core`).
- **Implementation Plan:**
  1. Add a generic `FidelityPool<T>` in `src/core/` (priority-scored slot assignment with hysteresis to prevent thrashing at tier boundaries).
  2. Split `SidewalkCrowdSim` updates into:
     - **Bulk tier:** 1D parametric walk along sidewalk spline, updated at 10–15 Hz, rendered via `CharacterBatch`.
     - **Active tier:** Full 60 Hz steering, vehicle dodge, panic reactions, and `CollisionWorld` queries (capped per `QualityTier`).
  3. Add hysteresis distance bands (e.g., promote at 35 m, demote at 45 m) and smooth pose hand-off.
  4. **Verification:** Unit tests for hysteresis/slot recycling + CPU frame-time benchmark with 200+ pedestrians on Phone tier.

---

## 2. Rendering & Lighting (WebGPU + WebGL 2)

### 2.1 CPU Software Occlusion Culling (Phone & WebGL 2)
- **GDC Reference:** *Efficient Software Occlusion Culling on Mobile Platform in 'Life After'* — Wenhui Tao (NetEase) & *Why Render Hidden Objects? Cull Them With a Software Depth-Buffer Rasterizer!* (Intel).
- **Summary:** Rasterize simplified conservative bounding boxes of major static occluders (city blocks, hills) into a tiny CPU depth buffer (e.g., `128×64` or `160×90` `Float32Array`) with a 2-level coarse-Z mip, then test dynamic/instanced AABBs against the depth buffer before submitting draws.
- **Why it fits Fresnel:** Fresnel's GPU `OcclusionCuller` requires WebGPU compute + a depth pre-pass, which neither WebGL 2 nor Phone tier runs. `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`) already runs on the CPU every frame for frustum + LOD culling; adding an optional low-res software Z-buffer lets Phone and WebGL 2 cull traffic, props, and crowds hidden behind city buildings.
- **Layer:** `core` (`src/webgpu/core/softOcclusion.ts`).
- **Implementation Plan:**
  1. Create `src/webgpu/core/softOcclusion.ts`:
     - `SoftwareDepthBuffer(width = 128, height = 64)`: stores NDC depth in a `Float32Array`, plus a 16×8 coarse max-Z tile grid for fast early rejection.
     - `addStaticOccluders(boxes)`: registers conservative inner AABBs of opaque buildings (shrunk slightly so nothing pops).
     - `rasterize(viewProj)`: projects front-facing occluder faces (sorted front-to-back, capped to nearest ~64–128 buildings) into the depth buffer (< 0.4 ms CPU).
     - `isBoxVisible(minX, minY, minZ, maxX, maxY, maxZ, viewProj)`: tests screen-space rect min-Z against coarse tile max-Z, falling back to exact pixel test only when ambiguous.
  2. Hook into `InstanceCuller.update()` as an optional second stage after frustum culling (enabled on Phone/WebGL 2 or via option, toggleable with `?nosoftocc`).
  3. **Verification:** Conservative-visibility unit tests (no false culls on partially visible boxes), P1000 Phone draw/tri/ms A/B probe in Curbside City 1P & chase views.

---

### 2.2 Clustered Forward Local Lighting
- **GDC Reference:** *Advancements in Tiled-Based Compute Rendering* (Clustered / Forward+ Shading).
- **Summary:** Partition the camera view frustum into a 3D grid of clusters (e.g., `16×9×24` log-depth slices). Each frame, assign active point and spot lights to overlapping clusters and store light indices in a compact buffer/texture. Fragments compute their cluster index from screen UV + linear depth and loop only over lights in that cluster.
- **Why it fits Fresnel:** `world/lampField.ts` solves Curbside's 2D street-lamp grid nicely, but non-urban or multi-story games (interiors, tunnels, sci-fi arenas like Tether, dynamic vehicle headlights, explosions) need arbitrary 3D local lights without per-light draw calls or shader recompiles.
- **Layer:** `core` (`src/webgpu/lighting/clusteredLights.ts`).
- **Implementation Plan:**
  1. Define a fixed-budget `ClusteredLightManager` (e.g., max 128 lights on High, 32 on Phone; max 8–16 lights per cluster) packed into two `DataTexture`s (light params + cluster index list) so both WebGPU and WebGL 2 read the exact same TSL shader with **2 texture samplers total** (respecting the 16-sampler budget).
  2. Implement cluster assignment:
     - **CPU path (works everywhere):** Fast frustum-sphere / cone-AABB binning into the `16×9×16` grid (~0.2–0.4 ms for 128 lights).
     - **Optional WebGPU compute path:** Later upgrade if light counts exceed ~256.
  3. Expose a `shaderfx` feature `addClusteredLighting(material, manager)` that accumulates analytic PBR diffuse + specular into the material's lighting/emissive slot without recompiling when lights move, spawn, or die.
  4. **Verification:** WGSL + GLSL sampler/VB limit tests, unit tests for cluster frustum binning, and a multi-light showcase page.

---

### 2.3 Incremental Irradiance Probe Volumes (Dynamic Diffuse GI)
- **GDC Reference:** *Scalable Real-Time Global Illumination for Large Scenes ('Enlisted')* (Gaijin) & *Deferred Radiance Transfer Volumes: Global Illumination in 'Far Cry 3'* (Ubisoft).
- **Summary:** Place a coarse 3D grid of diffuse irradiance probes (e.g., `16×6×16` around the camera, snapping in world-space steps like a clipmap) storing L1 spherical harmonics (or 6-direction ambient cube) in a small 3D texture. Update a small time-sliced budget of probes per frame from sky, sun bounce, and major emissives/lamps.
- **Why it fits Fresnel:** Works on both WebGPU and WebGL 2 without hardware ray tracing, pairs with `GameSky`'s continuous time-of-day transitions, and gives shaded alleys, underpasses, and interiors natural bounce light instead of flat hemisphere ambient.
- **Layer:** `core` (`src/webgpu/lighting/irradianceVolume.ts`).
- **Implementation Plan:**
  1. Create `IrradianceProbeVolume` backed by a 3D `Data3DTexture` (RGBA16F or RGBM-encoded RGBA8 for WebGL 2 safety), toroidally addressed as the camera moves so moving the volume only invalidates the newly entered edge slice.
  2. Implement an incremental probe baker (time-sliced: 8–16 probes/frame) combining sky visibility, `WorldQuery` ground albedo bounce, and nearby `ClusteredLightManager` / `LampField` emission.
  3. Add a `shaderfx` feature `addIrradianceVolume(material, volume)` with normal-offset trilinear sampling (prevents light leaking through thin walls).
  4. Disable on Phone (use existing hemisphere + IBL), enable on High/Ultra.
  5. **Verification:** Toroidal wrap-around unit tests, light-leak checks, and GPU ms measurement on P1000.

---

## 3. Camera, AI, Game Feel & Audio

### 3.1 Trauma-Based Camera Shake & Framing Math
- **GDC Reference:** *Math for Game Programmers: Juicing Your Cameras With Math* — Squirrel Eiserloh & *50 Camera Mistakes*.
- **Summary:** Replace ad-hoc impulse shakes with a single clamped `trauma ∈ [0, 1]` accumulator that decays linearly over time. Compute `shake = trauma * trauma` (or `trauma³`) and drive smooth 1D value/Perlin noise (at separate seeds) for camera roll, pitch, yaw, and lateral offset. Combine with velocity-based look-ahead and sphere-cast camera boom collision with fast-in / slow-out arm recovery.
- **Why it fits Fresnel:** `src/core/camera.ts` already powers `chase`, `thirdPerson`, `firstPerson`, and `hood` modes across every demo. Adding a unified trauma + framing layer makes explosions, crashes, gunfire, and high-speed driving feel far better with minimal code.
- **Layer:** `core` (`src/core/camera.ts`).
- **Implementation Plan:**
  1. Add `CameraTrauma` helper in `src/core/camera.ts`:
     - `addTrauma(amount, maxCap = 1)`, `update(dt, time)`, returning `{ dx, dy, yaw, pitch, roll }` driven by deterministic 1D gradient noise.
     - Expose a `shakeScale` accessibility/settings multiplier (0 = off, 1 = default) wired into the UI settings model.
  2. Add damped boom-arm collision helper (`resolveCameraArm`) using `CollisionWorld` swept-sphere raycast with fast pull-in (instant) and smooth ease-out (preventing jarring pop-back when passing poles).
  3. Add subtle velocity look-ahead framing for top-down and chase cameras.
  4. **Verification:** Unit tests for trauma decay, determinism, zero-shake accessibility mode, and boom-arm pull-in/ease-out behaviour.

---

### 3.2 Utility AI & Spatial Influence Maps
- **GDC Reference:** *Winding Road Ahead: Designing Utility AI with Curvature* — Mike Lewis (ArenaNet) & *Lay of the Land: Smarter AI Through Influence Maps* — Mark / Champandard / Dill / Isla.
- **Summary:**
  - **Utility AI:** Agents evaluate candidate actions by mapping normalized world inputs through reusable response curves (linear, quadratic, logistic, logit) and combining scores (weighted average + compensation factor), picking the highest-utility action (or weighted top-K for variety).
  - **Influence Maps:** Low-resolution 2D grids (e.g., 4–8 m cells) stamped with decaying/propagated scalar fields (danger, gunfire, police presence, cover, crowd density) that agents query in $O(1)$ to flank, retreat, or avoid chaos.
- **Why it fits Fresnel:** Gives Fresnel a genuinely reusable, genre-agnostic AI layer (useful for police tactics in Curbside, bot combat in Tether, and wildlife fleeing in Alpine Sandbox) without hardcoding game-specific state machines.
- **Layer:** `core` (`src/ai/utility.ts`, `src/ai/influenceMap.ts`).
- **Implementation Plan:**
  1. Add `src/ai/utility.ts`:
     - Pure response curve functions (`linear`, `poly`, `logistic`, `logit`, `step`) with `[0, 1]` clamping.
     - `UtilitySelector<TCtx>`: evaluates considerations with Make-Up / compensation weighting, inertia bonus (prevents oscillation), and optional deterministic top-K sampling via `SeededRandom`.
  2. Add `src/ai/influenceMap.ts`:
     - `InfluenceGrid`: `Float32Array`-backed 2D grid with `stampCircle`, `decay`, `propagate` (1-pass box blur), `sample(x, z)`, and `gradient(x, z)` for steering toward/away from peaks.
     - Optional debug heatmap overlay for `?fresneldev`.
  3. **Verification:** Unit tests for curve math, compensation weighting, grid propagation/gradient accuracy, and zero-allocation per-frame updates.

---

### 3.3 Smart Objects for Living Worlds
- **GDC Reference:** *Helping It All Emerge: Managing Crowd AI in 'Watch Dogs 2'* (Ubisoft) & *Remember to Relax!* (Smart Objects++).
- **Summary:** World props (benches, shopfronts, bus stops, payphones, food carts, viewpoints) advertise typed interaction slots (`position`, `facing`, `clip`, `duration`, `maxOccupants`, `interruptPriority`). Passing NPCs reserve a free slot, walk to its entry anchor, play the contextual behavior, and release it when done or startled.
- **Why it fits Fresnel:** `PropInstancer` already knows exact world transforms of street furniture, and `SidewalkCrowdSim` already steers pedestrians. Smart Objects turn static props into emergent world life with zero bespoke level scripting.
- **Layer:** `kit:urban` (generic `SmartObjectRegistry` in `core` or `src/ai/smartObjects.ts`).
- **Implementation Plan:**
  1. Add `src/ai/smartObjects.ts`:
     - `SmartObjectSlot` & `SmartObjectRegistry` backed by `SpatialHash` for fast nearby-slot queries.
     - Atomic `reserve(slotId, agentId)` / `release(slotId, agentId)` with automatic timeout cleanup.
     - `broadcastInterrupt(x, z, radius)` so gunshots/crashes immediately evict seated or browsing NPCs into panic mode.
  2. Allow `PropInstancer` / map builders to register slot templates per prop kind (e.g., `bench` → 2 sit slots, `bus_stop` → 3 wait slots).
  3. **Verification:** Unit tests for reservation exclusivity, spatial queries, and panic eviction.

---

### 3.4 Raycast Audio Occlusion & Bar-Quantized Music Stems
- **GDC Reference:** *GPU Raytracing for Audio in Snowdrop* (Ubisoft — scaled to 2.5D CPU raycasts) & *Destiny 2: Weaving Music Between Activities and the Open World* (Bungie).
- **Summary:**
  - **Audio Occlusion:** Cast 1–3 cheap rays from the listener to high-priority 3D emitters (sirens, explosions, gunfire, engine) against `CollisionWorld`; count blocked rays to smoothly drive a Web Audio `BiquadFilterNode` low-pass cutoff and attenuation so sounds behind buildings feel muffled.
  - **Quantized Transitions:** Extend `MusicDirector` (`src/audio/musicDirector.ts`) to schedule mood/stem crossfades on musical bar or beat boundaries from `ProceduralMusicEngine`'s audio-clock lookahead, with optional short transition stingers.
- **Why it fits Fresnel:** `CollisionWorld` raycasts and `ProceduralMusicEngine` already exist and are cheap; this upgrades audio spatialization and musical polish across all demos for negligible CPU cost.
- **Layer:** `core` (`src/core/audio.ts`, `src/audio/musicDirector.ts`).
- **Implementation Plan:**
  1. Add `AudioOcclusionSolver` in `src/core/audio.ts`:
     - Time-sliced (updates 4–8 active emitters per frame, ~0.05 ms CPU).
     - Smoothly ramps each emitter's `BiquadFilterNode.frequency` (e.g., 18 kHz clear → 900 Hz occluded) and gain via `setTargetAtTime` to prevent clicks.
  2. Add bar-quantized transition scheduling to `MusicDirector` (`transitionMode: 'immediate' | 'nextBeat' | 'nextBar'`, optional stinger hook).
  3. **Verification:** Pure unit tests for occlusion factor smoothing and beat/bar quantization math.

---

## 4. Tooling & Debugging

### 4.1 Deterministic Input Replay & Temporal Rewind
- **GDC Reference:** *Implementing a Rewindable Instant Replay System for Temporal Debugging* (GDC).
- **Summary:** Record every fixed-step `EngineLoop` tick's compact input frame (buttons, analog axes, aim vector) into a ring buffer alongside periodic serialized simulation snapshots (e.g., every 2 seconds) and `SeededRandom` state. Rewinding jumps to the nearest prior snapshot and fast-forwards inputs to the target tick.
- **Why it fits Fresnel:** Fresnel already has a fixed 60 Hz `EngineLoop` (`src/core/loop.ts`), `SeededRandom` (`src/core/random.ts`), and `BenchScenarioRunner` (`src/core/benchRunner.ts`). A first-class `ReplayRecorder` unlocks:
  - Exporting a tiny JSON bug-repro file directly from the debug panel (`?fresneldev`) and replaying it deterministically in Playwright/Vitest.
  - Scrubbing backward to inspect physics/AI glitches frame-by-frame.
  - Game-facing instant replay / stunt cam / photo mode.
- **Layer:** `core` (`src/core/replay.ts`).
- **Implementation Plan:**
  1. Add `src/core/replay.ts`:
     - `InputTape`: compact ring buffer of `{ tick, bits, axes }` frames (exportable/importable as JSON or base64).
     - `ReplayController`: attaches to `EngineLoop` in `record` or `playback` mode; optionally stores user-supplied `captureSnapshot()` / `restoreSnapshot(blob)` checkpoints every $N$ ticks for fast scrubbing.
  2. Wire an optional `replay` hook into `BenchScenarioRunner` so recorded sessions can become automated regression tests.
  3. **Verification:** Bit-exact determinism tests (record 300 ticks of vehicle + character sim, rewind to tick 120, replay to tick 300, assert identical state hashes).

---

## 5. Water Rendering & Simulation

Fresnel already has a strong water foundation (`src/webgpu/water/water.ts` multi-resolution Gerstner lake + geometric refracted caustics, `ocean.ts` `CrestOcean` with CPU `sample(x, z, t)`, `ripples.ts`, `boat.ts` 256² `WakeField`, and `WaterDisturbers`). The GDC Vault talks below target the highest-leverage gaps in accuracy, anti-aliasing, shoreline realism, and interactive boundaries.

### 5.1 Fixed-Point Gerstner Height Lookup
- **GDC Reference:** *Fixed Point Iteration – A Simple, Efficient and Useful Solver* ([gdcvault.com/play/1023011](https://www.gdcvault.com/play/1023011/Fixed-Point-Iteration-A-Simple)).
- **Summary:** Gerstner and spectral ocean waves displace vertices horizontally $(x + \Delta x, z + \Delta z)$ as well as vertically. Evaluating the wave function directly at a floating object's world $(x, z)$ samples the wrong phase on steep waves. Running 2–3 fixed-point iterations ($p_{k+1} = p_{\text{target}} - \Delta_{\text{horiz}}(p_k, t)$) converges to the true displaced surface height and normal in microseconds on CPU.
- **Why it fits Fresnel:** Direct drop-in accuracy upgrade for `CrestOcean.sample(x, z, t)` (`src/webgpu/water/ocean.ts`) and `src/world/water.ts` so boats, buoys, and swimming characters sit accurately on steep crests without GPU readbacks.
- **Layer:** `core` (`src/webgpu/water/ocean.ts`, `src/world/water.ts`).
- **Implementation Plan:**
  1. Add an optional `iterations = 2` parameter to `CrestOcean.sample(x, z, t)` (and the shared CPU Gerstner sampler) that performs fixed-point horizontal inversion before computing final height and surface normal.
  2. Keep 0 allocations (inline scalar math).
  3. **Verification:** Unit test verifying that evaluating the forward Gerstner displacement at the inverted $(x', z')$ lands within $10^{-3}$ m of the target $(x, z)$ across steep chop presets.

---

### 5.2 Wave-Variance Specular Roughness Filtering & Horizon Stabilization
- **GDC Reference:** *'World of Warships': Technical Aspects of Rendering High-Quality Sea 'Till Horizon* ([gdcvault.com/play/1024346](https://www.gdcvault.com/play/1024346/-World-of-Warships-Technical)) & *Water Technology of Uncharted* (Carlos Gonzalez-Ochoa, Naughty Dog).
- **Summary:** At grazing angles and far distances, sub-pixel wave normals cause harsh specular shimmering, especially without TAA (e.g., Phone tier with FXAA). Folding unresolved high-frequency wave normal variance into the surface BRDF roughness (Toksvig / LEAN-style analytical roughness increase with distance and `fwidth`) turns aliasing sparkle into a smooth, physically plausible sun glint path. Snapping ocean mesh rings to coarse grid increments eliminates vertex swimming as the camera moves.
- **Why it fits Fresnel:** A few TSL instructions in `ocean.ts` and `water.ts` — zero extra draws, zero extra textures, and a big visual win on Low Key's sea and Test Lake at Phone resolution.
- **Layer:** `core` (`src/webgpu/water/ocean.ts`, `src/webgpu/water/water.ts`).
- **Implementation Plan:**
  1. Add a shared TSL helper `waterFilteredRoughness(baseRoughness, normal, camDist)` that computes normal-derivative variance (`dFdx`/`dFdy`) plus distance-based cascade attenuation and raises effective roughness smoothly toward the horizon.
  2. Add subtle view-dependent wave-crest subsurface scattering (sun backlit turquoise glow on steep crests, inspired by *Two Worlds 2* / *Arden's Wake*) gated to High/Ultra.
  3. Snap `CrestOcean` / lake follow-grid translation to integer vertex spacing so distant silhouettes never crawl.
  4. **Verification:** Side-by-side P1000 captures of Low Key sea & Test Lake on Phone (FXAA) and High, confirming reduced specular flicker and identical draw/tri counts.

---

### 5.3 2D Shore & Obstacle SDF Water Field
- **GDC Reference:** *Technical Artist Bootcamp: Distance Fields and Shader Simulation Tricks*, *Open-World Water Rendering and Real-Time Simulation* (Lightspeed Studios), & *Water Rendering in 'Far Cry 5'* (Branislav Grujic, Ubisoft).
- **Summary:** Bake a lightweight 2D world-space texture around each water body storing signed distance to shore/obstacles (R), water depth (G), and optional river flow vector (BA) in a single `RG8` or `RGBA8` texture. In the water fragment/vertex shader, one texture fetch drives:
  - Shallow-water wave amplitude damping (waves flatten smoothly at the beach instead of clipping through sand);
  - Automatic white-water foam collars around piers, boat slips, buoys, rocks, and bridge pylons;
  - Animated shoreline swash bands that follow curved coastlines accurately;
  - Flow-map deflection around obstacles for rivers and streams.
- **Why it fits Fresnel:** Replaces per-map ad-hoc shoreline masks with a single reusable engine primitive that works identically on WebGPU and WebGL 2, uses only **1 sampler**, and costs **0 extra draw calls**. Directly upgrades Low Key's beach/slips, Test Lake, Northridge water, and Alpine Sandbox.
- **Layer:** `core` (`src/webgpu/water/shoreField.ts`).
- **Implementation Plan:**
  1. Add `src/webgpu/water/shoreField.ts`:
     - `buildShoreSdfTexture({ bounds, resolution, isSolid, depthAt, flowAt })`: fast Jump Flooding / Chamfer 2D SDF generator on CPU (runs once at map build, e.g., 256² or 512² `RGBA8` = 256 KB–1 MB).
     - `sampleShoreField(uv)` TSL helper returning `{ shoreDist, depth, flow, foamMask, swashMask }`.
  2. Integrate optional `shoreField` input into `water.ts` and `ocean.ts` (falling back gracefully when omitted).
  3. Scale resolution per tier (`phone: 128²–256²`, `high/ultra: 512²`).
  4. **Verification:** Unit tests for SDF distance accuracy and gradient direction around box/circle obstacles + visual comparison on Low Key boat slips and Test Lake shoreline.

---

### 5.4 Boundary-Aware Shallow-Water `WakeField`
- **GDC Reference:** *Fast Water Simulation for Games Using Height Fields* — Matthias Müller-Fischer (NVIDIA / AGEIA) & *Making Waves for 'Skull and Bones'* (Ubisoft Singapore).
- **Summary:** Extend a 2D wave-equation height field with:
  - Per-cell solid boundary masks (seawalls, piers, hulls) so wakes reflect off docks and shorelines instead of passing through or vanishing abruptly;
  - Depth-dependent wave speed ($c \propto \sqrt{\text{clamp}(h, h_{\min}, h_{\max})}$) with CFL stability clamping so wakes slow down and refract in shallow water;
  - Two-way impulse coupling (boat hulls, cars plunging into water, swimming characters) with automatic foam/spray emission where wave curvature exceeds a threshold.
- **Why it fits Fresnel:** Builds directly on `WakeField` (`src/webgpu/water/boat.ts`) and `WaterDisturbers`, feeding from the same `ShoreSdfTexture` (§5.3) so wakes reflect naturally off Low Key's seawalls and boat slips.
- **Layer:** `core` (`src/webgpu/water/boat.ts`).
- **Implementation Plan:**
  1. Feed an optional `boundaryMask` / `depth` channel into `WakeField`'s ping-pong step shader (both WebGPU compute/render-target and WebGL 2 fragment path).
  2. Apply Neumann reflective boundary conditions (`h_neighbor = h_center` when neighbor is solid) and clamp local wave speed to the CFL stability bound ($c \cdot \Delta t / \Delta x \le 0.45$).
  3. Export high-curvature wake crests into the water surface's foam channel so boat wakes leave persistent trailing white-water.
  4. **Verification:** Stability unit test (10,000 steps with impulses against solid walls never produces `NaN` or energy blow-up) + visual wake reflection test in Alpine Sandbox / Curbside harbour.

---

## 6. Evaluated & Deferred (Not Recommended Yet)

| GDC Technique | Why Deferred for Fresnel |
| :--- | :--- |
| **GPU Work Graphs / Mesh Shaders / Nanite** | Not exposed in WebGPU 1.0 or WebGL 2; Fresnel's instanced + LOD + frustum/occlusion pipeline is the right fit for current browser APIs. |
| **Hardware Ray-Traced GI & Audio** | No WebGPU ray-tracing extension in browsers; probe volumes (§2.3) and 2.5D raycast audio (§3.4) deliver 80% of the visual/aural benefit on all hardware. |
| **RL / Neural Active Ragdolls** (*Ragdoll Motion Matching*, Ubisoft) | Model weights and per-agent inference overhead don't fit browser downloads or Phone CPU budgets; Fresnel's PD-driven `ActiveRagdollController` already delivers strong physical reactions. |
| **Full Motion Matching Databases** (*TLOU2* / EA) | Requires large multi-megabyte mocap pose databases; Inertialization (§1.1) + Procedural Pose Layering (§1.2) fit Fresnel's lightweight procedural rig much better. |
| **SPH / Particle Fluid Simulation** (*Fluids for Games*, *PixelJunk Shooter*) | Too expensive for open-world 3D water on mobile browsers; 2D height-field shallow water (§5.4) + Gerstner/SDF shores (§5.1–5.3) cover open-world needs at a fraction of the cost. |

---

## Suggested Implementation Order

1. **Phase A — High-Impact Quick Wins (1–2 branches):**
   - §3.1 Trauma Camera & Boom Collision (`src/core/camera.ts`)
   - §1.1 Inertialization Transitions (`src/animation/inertialize.ts`)
   - §3.4 Raycast Audio Occlusion & Bar-Quantized Music
   - §5.1 Fixed-Point Gerstner Height Lookup + §5.2 Wave-Variance Roughness Filtering
2. **Phase B — Mobile Performance, Water & Dev Velocity:**
   - §2.1 CPU Software Occlusion Culling for Phone & WebGL 2
   - §5.3 2D Shore & Obstacle SDF Water Field + §5.4 Boundary-Aware Shallow-Water `WakeField`
   - §4.1 Deterministic Input Replay & Temporal Rewind
3. **Phase C — Richer Worlds & AI Kits:**
   - §1.2 Procedural Pose Layering
   - §3.2 Utility AI & Spatial Influence Maps
   - §1.3 Tiered Crowd Recycling + §3.3 Smart Objects
4. **Phase D — Next-Gen Engine Lighting:**
   - §2.2 Clustered Forward Local Lighting
   - §2.3 Incremental Irradiance Probe Volumes
