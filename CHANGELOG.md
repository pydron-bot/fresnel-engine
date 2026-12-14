# Changelog

## 6.2.1

### Fixed: player health (1:1 original)
- **`src/combat/playerHealth.ts`** (1:1 original `game/player.ts`): `PlayerHealth` with `MAX_HEALTH` 100 (`maxHealth`
  raised per life: `setMaxHealth(max, fresh)`, the original's `applyUpgrades`), body armour to `MAX_ARMOUR` 100
  (none at the start of a life) soaking every hit first (`hurt`, `onHurt` with what it absorbed), the slow regen
  (after `REGEN_DELAY` 6 s out of the fight, `REGEN_RATE` 4 / s up to `REGEN_TO` 40, never past it), death once
  (`onDied`), `respawn` (full `maxHealth`, no armour), `addArmour`, `heal` (a crate, to `maxHealth`), `helpedUp`,
  `ownCarExploded` (`OWN_CAR_BLAST_DAMAGE` 35 once; thrown clear at `OWN_CAR_THROW_SPEED` 4 m/s, down
  `OWN_CAR_STUN` 2.5 s), god mode (`invulnerable`: the hit lands, health doesn't move) and `arrested`. The damage
  amounts with it: `NPC_PUNCH_DAMAGE` 9, `NPC_SHOT_DAMAGE` 8 (`NPC_FAR_DAMAGE` 6 beyond `NPC_FAR` 14 m:
  `npcShotDamage`), `NPC_VEHICLE_SHARE` 0.45 (a round into a car), `HELI_FOOT_DAMAGE` 6, `HELI_CAR_DAMAGE` 4,
  `FIRE_PLAYER_DPS` 14 in `FIRE_PLAYER_TICK` 0.3 s ticks, `HEALTH_PICKUP` / `ARMOUR_PICKUP` 50, `blastDamage`,
  `LETHAL`.
- **Curbside** ("I die so quickly compared to the original"): the port had no player health: on foot the armour
  counter was the player's life (50 + 25 per TOUGH rank on the first life, only 25 + 25 per KEVLAR rank after a
  respawn), police fire on foot hit × 1.35, and in a car the car's health was the player's too (armour soaking 65%
  of every crash, WASTED the instant the car reached 0). Now the player has the original's health and armour, on
  foot and driving: police and crowd rounds 8 (6 from beyond 14 m), crowd punches 9, the door gunner 6, a bike
  throw-off 1.4 per m/s of impact, the shark's bite `LETHAL`; WASTED only at 0 health. In a car every hit goes to the
  car (police and crowd rounds 8 × 0.45, the door gunner 4; crashes, landings and animals as before) and never to
  the player; a car at 0 HP blows up under them at the next step: thrown clear by the driver's door, down 2.5 s,
  hurt 35 (armour first), the car left a charred wreck nobody gets back into until another ride, a respawn or the
  Auto Demo (`blowUpOwnCar`, the seam for Phase 2's smoke → fire → burn-down → blast). Max health per life is 100
  + 50 TOUGH SKIN (shop; topped up at purchase) + 15 per TOUGH rank (no longer extra car HP); a life starts with
  KEVLAR's 25 armour per rank and nothing else; BODY ARMOUR (shop) puts on 100. The 🛡️ crate is the original's
  health crate (+50 to max) plus, driving, Fresnel's +35 car repair. BODYWORK takes 10% per rank off the car's
  damage, as its card says (it took 20%). The Auto Demo plays in god mode. HUD: the speedo panel shows nitro, the
  car's health (driving only), the player's health (share of this life's max; pulsing red under 30%) and a cyan
  armour strip (when there is armour). `curbsideDemo.playerHealth`, `carHealth`; the debug panel's `hp` / `armour`.
  From a fresh respawn, police pistol fire on foot now takes 13 hits to kill (17 from beyond 14 m), was 3.
- `tests/playerHealth1to1.test.ts` against the original run headlessly (`tests/fixtures/curbsidePlayerHealth1to1.json`:
  ten scripted sequences of hits, armour, regen, death, respawn, own-car blasts, god mode, TOUGH SKIN, crates and a
  hand up, state for state), plus soak, regen timing and cap, death, respawn, own-car blast, god mode, custody,
  shot and blast falloff, and Curbside reaching WASTED only through player health.

## 6.2.0

### Curbside Phase 1c: loose-ground and snow grip, two-wheelers
- **`src/world/looseGround.ts`** (1:1 original `world/looseGround.ts`): `GROUND_GRIP` per surface (grip, top speed:
  paved 1 / 1, gravel 0.8 / 0.92, dirt 0.75 / 0.85, forest floor 0.7 / 0.55, meadow 0.85 / 0.8), `MUD` 0.6 / 0.6 on
  dirt and forest floor past 0.45 wetness, snow past 0.25 cover (× 0.82 / × 0.95) and 0.6 (× 0.66 / × 0.86) beating
  mud; `rideGrip` for what it runs on (`GroundRide`: `tyres`; a `quad`'s knobblies, at home off the tarmac, its own
  mud 0.8 / 0.85; a `sled`, 1 / 1 anywhere on snow, 0.7 / 0.5 on bare tarmac); `isLoose`, `crunchOf`. The surface
  under a car (`surfaceSampler`): the road's style kerb to kerb (a junction loose only if every road meeting there
  is), else the country's ground. Ported with it, as the original builds it: the rural layer of `bakeIslandField`
  (`bakeRuralField`, `fillPolygon`, `ruralAt`, 4 m cells), `stampCountryGround` (lawns round lots, 4.5 m verges
  along roads, over forest floor and open woods only) and the road graph's `nearest` (`SurfaceRoads`: spatial hash,
  junction discs, decks within 2.5 m of the floor). Its `GroundGrip` is `stepVehicle`'s `ground`.
- **`src/physics/twoWheelers.ts`** (1:1 `game/streetLife.ts`, `main.ts` `throwRider`): `followLean` (toward
  `leanOf × share` at 10 / s; a wreck sits up) and `drawnLean` (capped at 0.62 rad), `RIDE_HIP` 0.75 m (the Ride
  clip's hips over its root), `TIPPED_ROLL` 1.38 rad raised `TIPPED_LIFT` 0.28 m, `stepTipped` (`slideOnSide`:
  speed × e^−2.4dt, yaw × e^−5dt, then the integrator with no controls), `throwPush` (min(9, 3 + 0.4 × impact)),
  `BIKE_THROW_STUN` 1.6 s, `BIKE_THROW_HURT` 1.4 per m/s.
- **`CharacterActor.mount(parent, x, y, z)` / `dismount()`**: a skinned character rides a vehicle (under its model,
  so it leans and tips with it), playing its `Ride` clip and casting no shadow, as the original's riders.
- **`TrafficSystem`**: `TrafficArchetypeDef.leanShare` (ridden astride: the original's lean in lane and on physics,
  replacing `twoWheeler`'s for them); `tipOver(agent)` (on its side, nobody aboard, scraping to a stop on physics,
  drawn rolled and raised); physics hooks `groundFor(agent)` (woken cars on the ground under them) and
  `onCrash(agent, impact)` (walls and car-on-car); `ParkingSpotDef.archetype` / `paint` (a map's own vehicle at its own
  spot only) and `takeParked` (taken, a map-owned one leaves the world). `VehicleGlbLibrary.seatOf(archetype)`.
- **Curbside** (`examples/curbside-city/looseGround.ts`): Northridge bakes its ground field over the island's bounds
  as the original does; the City, Low Key and the test lake have no country ground and drive as before. The player,
  police and woken traffic get their grip each step from the surface under them (cached until a car has moved
  0.25 m, as the original's `vehicleSurface`), what they run on (snowmobile `sled`, quad `quad`, else `tyres`) and the
  weather's `wetness` / `snowCover` (Fresnel's `WeatherSystem` until the original's weather cycle, Phase 6:
  Northridge starts in snow, so its cover passes 0.25 after ~2.5 s and 0.6 after ~8 s of play). Fresnel draws map
  roads straight from junction to junction (Phase 1b), so in game the lookup reads those straight roads (the 1:1
  tests read the original's curved centrelines). The player on a scooter, police bike, quad or snowmobile rides it as
  their own character on its `<arch>_seat` in the Ride pose; bikes lean (scooter and police bike 1, snowmobile 0.4,
  quad 0.12; police bikes and traffic riders too, replacing the invented roll); a crash over 8 m/s (wall, traffic,
  police) throws the rider off over the bars by the driver's side (the player ragdolls 1.6 s and loses 1.4 armour
  per m/s; a traffic rider is knocked flat 2.5 s, picking a fight if the player rammed them; a police officer lies
  2.5 s, then goes on foot without a unit) and leaves the bike on its side sliding to a stop until someone gets back
  on (replacing the invented 4.2 m/s eject). Traffic riders sit on the seat (they stood at the bike's origin).
  Northridge's two parked snowmobiles (`parking[].archetype`, red `#c8342b`) are there to take.
  `curbsideDemo.applyArchetypeVehicle`, `groundUnder`, `playerTipped`, `playerLean`.
- `tests/looseGroundAndTwoWheelers1to1.test.ts` against the original run headlessly
  (`tests/fixtures/curbsideLooseGround1to1.json`): every ride × surface × wetness × snow threshold; Northridge's ground
  field byte for byte before and after the lawns and verges; the surface on a 3.7 m grid over the whole map
  (328,329 points) and on the bridges; trajectories and lean on eight ride / ground pairs and two tipped slides to
  1e-9; the traffic lean, `tipOver`, hooks, map-owned parking and the police bike going down. The seeded traffic
  snapshot's one scooter now rolls the original's way.

## 6.1.0

### Curbside Phase 1b: ramps, kickers, stunts and style-only nitro
- **`src/physics/ramps.ts`** (1:1 original `world/ramps.ts`): `RAMP_SIZES` (`ramp` 6 × 3.2 m, 1.6 m lip, kick 0.36;
  `kicker` 2.5 × 2.2 m, 0.6 m lip, kick 0.24), `rideRamps` (up the slope only from the front, then over the lip a
  launch of `kick · speed · k`, `k` easing in from 0.55 to 1.0 × `LAUNCH_SPEED 14`: a drop at a crawl; off a side,
  a drop), `rampSolids` / `addRampSolids` (all but the 2 m entry is solid, a rotated box for an angled ramp) and
  `enteringRamp` (a car lined up on the front skips them), `rampHeight`, `jumpAirtime`, `rampBodyPitch` (nose up the
  slope, along the arc in flight) and `rampSurfaceHeight`.
- **`src/physics/stunts.ts`** (1:1 `systems/stunts.ts`, `damage.ts`): `StuntTracker` (airtime, distance, spin from
  take-off to landing; hops under 0.45 s don't count), `stuntPoints` (1000 / s, 20 / m, 500 per half-turn with 30°
  grace) and `stuntLabel` (`STUNT` / `GREAT STUNT` from 2000 / `INSANE STUNT` from 3500, `180` / `360` / … for
  spins); `landingDamage` (3 HP per m/s over 10 m/s down); `NearMissTracker` (2.05–3.4 m, ≥ 10 m/s, once per car per
  2.5 s).
- **`src/physics/nitro.ts`** (1:1 `game/nitro.ts`): `Nitro` starts at 0.5, burns a full tank in 3.2 s, lights from
  0.12 and burns on below it once lit, and never recharges by itself: drifting +0.14 / s, near misses +0.15 and
  stunts +0.30, times the NITRO JUNKIE `fill`; `nitroDriftFill`.
- **Airborne lock-out** was already in the 1:1 `stepVehicle` (`stepAir`: no engine, steering, handbrake or nitro;
  crooked landings slide); it now drives the player's car height and pitch, replacing the demo's own jump physics.
- **`TrafficSystem` physics hooks** `afterStep(agent, landed)` / `collideExtra(agent, from)`: a woken car rides a
  game's ramps and meets their solid sides; it is drawn at `sim.y`, pitched by `rampBodyPitch`.
- `PropInstancer.hasGlbKind(kind)`; `ramp`, `kicker` and `pier_ramp` props cast shadows.
- **Curbside**: the original's placement (`examples/curbside-city/ramps.ts`: six ramps then six kickers on straight
  open road with clear run-ups, seeded, on the original's own Catmull–Rom centrelines; the map's own ramp props; the
  pier jump), pinned against the original's output on all four maps — the City has none (its 64 m blocks are too
  short), Low Key 13, Northridge 15, the test lake 8. Fresnel draws map roads straight from junction to junction
  (not along the original's curves), so the placed ones are then fitted onto the drawn centreline they run along
  (moved ≤ 6.5 m, squared to it; the map's own and the pier jump stay put). Drawn as props.glb's `ramp` / `kicker` /
  `pier_ramp` models through the prop instancer (the painted, night-glowing wedge until they load, `rampMesh.ts`)
  with pulsing amber approach chevrons (one instanced draw, only near a ramp; nothing on a map without ramps).
  Player, police and woken traffic ride them,
  hit their sides and take landing damage; landings kick dust, sparks over 10 m/s, camera trauma and haptics; jumps
  punch the FOV. Stunts score on the combo chain under their own label (`540 INSANE STUNT`), refill nitro and get
  talked about from 2000 points; near misses score 100 and refill nitro. The old invented ramps (four on the City),
  the passive nitro recharge and the refills from resprays and deliveries are gone; ⚡ nitro pickups still fill the
  tank. The auto demo drives without nitro (the original's attract mode).
- `tests/rampsAndStunts1to1.test.ts`: launches, kicker hop, drop, spin jump and an angled ramp against trajectories
  recorded from the original; solids, entry, air lock-out, landing damage and slide, scoring, nitro, near misses,
  placement on every map, the fit to Fresnel's roads, the traffic hooks; the ramp materials compile on both backends
  (`curbsideNodeMaterials.test.ts`).

### Stutters: frame probe, prewarm and benchmark mode
- **`PerfProbe` (`pipeline.perf`), always on**: per-frame interval and main-thread time; render / compute pipeline,
  shader-stage and node-material-build counts and durations (hooks on `renderer.backend` /
  `renderer._nodes`, WebGPU and WebGL 2, sync and `compileAsync` paths) with `material@object` labels; post-chain
  rebuilds with the settings that caused them; texture / buffer uploads; resizes; game `mark(label)`s; long tasks
  where supported. Frames over 50 ms are **hitches** with a record of what that frame and the two before it did
  (`describeHitch`, `hitchCause`); counters since start and since `markWarm()` ("after warm-up").
  `EngineLoop({ probe })` reports frame boundaries to it.
- **`DebugDiagnostics`** reads raw frame intervals from the probe (the smoothed frame time hid multi-second
  freezes; frames over 2 s were dropped) and reports hitches > 50 / 250 / 1000 ms, pipelines compiled and post
  rebuilds since start and after warm-up, and the worst hitches with attribution.
- **`GamePipeline.prewarm()` / `registerPrewarm()`**: compiles what play would compile mid-game by rendering the real
  post chain once with frustum culling off, registered (and optionally all hidden) objects visible and empty instanced
  meshes drawn, and the tier's faded runtime effects (SSR, motion blur) latched at strength 0. (`renderer.compileAsync` skips hidden
  and culled objects and compiles for the canvas, not the chain's targets.)
- **Benchmark mode, `GameBenchmark`**: games register scripted scenarios (steps on a scenario clock, setup /
  teardown, per-frame update); the engine runs tier → setup → warm-up / prewarm → settle → measure, and reports fps
  avg / p50 / p95 / p99 / max, a frame-time histogram, hitches by bucket and cause, **pipelines compiled after
  warm-up**, post rebuilds during play, draws / triangles and device info — overlay while running, report panel with
  Copy / Share / .txt / .json, `globalThis.__fresnel.bench`, `?bench`, `?bench=a,b`, `&benchTiers=`, `&benchQuick`,
  `&benchNoWarm`. The pure parts (`core/frameStats`, `core/benchRunner`) are exported and unit-tested; the legacy
  `BenchmarkRunner` and Render Lab's suite now share `core/frameStats`, and the guide says which tool is for what.
- **`scripts/bench.mjs`** runs a demo's benchmark headlessly (WebGPU / WebGL 2 on SwiftShader, `--isolate`,
  `--ci --budget`); **`npm run bench:ci`** (in CI after the smoke test) fails when Curbside compiles a pipeline or
  rebuilds the post chain during play.
- `QualityManager({ canChange })` defers automatic tier changes (a chain rebuild) while the game says it would hurt.

### Fixed: long stutters in Curbside on mobile
- **Resizes rebuilt the whole post chain**: `GamePipeline.resize` set the chain dirty on every `resize` /
  `visualViewport` event, even with an unchanged size (iOS fires them during play) — a full recompile each time. It is
  now a no-op for an unchanged size and DPR, never rebuilds a non-temporal chain (every pass sizes its targets per
  frame), and rebuilds a TAA / TAAU chain once, 250 ms after the size settles.
- **The sky's IBL re-bake recompiled every lit material**: `GameSky` re-baked its PMREM into a new render target
  every 2° of sun motion (every few seconds with Curbside's day cycle); the new `scene.environment` texture changed
  every lit render object's cache key — ~65 pipelines and ~80 node builds at once. It now re-bakes into the same
  target.
- **Curbside compiled most of its pipelines mid-game** (police cars, helicopter, rain and snow, weapons, tracers,
  shock rings, rockets, C4, the on-foot player, FX pools): it now prewarms after its GLBs load (and after a tier
  change), with one of every combat FX object registered (`CurbsideWeapons.prewarmGroup`).
- `scripts/smoke.mjs` left its `vite preview` server running (it killed `npx`, not vite).
- Curbside: benchmark scenarios `idle`, `drive`, `rain`, `night`, `combat`, `chase` (`examples/curbside-city/bench.ts`).

### Input: the virtual-controller system (`src/input/`)
- **Original Curbside's control system, generalised and exported**: `ActionInput` (a per-device action layer:
  keyboard / mouse / touch / gamepad sources merged, game-declared held and press actions with default bindings,
  contexts such as foot / car, presses counted once, `lastDevice`, menu navigation with hold-to-repeat, reset hooks),
  `VirtualController` (floating move stick, twin-stick aim stick with drag-to-throw, the pedal pad with the GAS + HAND
  chord band, hold / press / drag-aim buttons, modes, left-handed mirroring, safe-area insets, pointer capture and
  `pointercancel`, multi-touch by pointerId), point-to-steer over the arcade `VehicleState` (`directionalControls`),
  stick math (`shapeStick`, `followThumb`, `footScale`, …), pedal hit-testing (`pedalsAt`, `chordBetween`),
  `TuningRegistry` / `createTouchTuning` (ranged, persisted, enable-gated tuning with a changed-values report),
  `Haptics`, `blockBrowserGestures`, `safeInsets`, a neutral skin and a tuning panel. `InputManager` and
  `TouchControls` are unchanged.
- **Curbside demo: the original's controls.** Its touch layout and look (the original CSS and icons: pedal pad, car
  FIRE / service tool, NOS, BOOM, the door button, ❚❚ top centre, the radio's now-playing card) and every keyboard /
  mouse / gamepad binding of the original's controls table (`examples/curbside-city/controls/`), with Settings →
  touch steering Point / Classic and a left-handed layout. Grenades land at the mouse cursor or as far as the aim
  stick is pushed. The demo's jump and ragdoll moved to C and X (Space and F belong to fire and enter/exit); the wheel
  no longer zooms the chase camera (it switches weapon, as in the original).
- The original's `stick`, `steering`, `pedalZones`, `touchTuning`, `input` and `inputProbes` tests are ported
  (`tests/controls*.test.ts`) with their expected values unchanged.

## 6.0.0

Fresnel Engine 6 is **WebGPU-native**. Every demo renders with `WebGPURenderer` + TSL node materials, with three's WebGL 2
backend of the same renderer as the automatic fallback (`?backend=webgl` forces it). It is also a hardening release:
a review found real runtime bugs hidden by gaps in CI, stub implementations presented as features, and game content
mixed into the engine. All of that is fixed below. This is a breaking release; see *Migrating from 4.x / 5.0*. It includes everything from 5.0.0 below.

### WebGPU-native rendering
- **Render Lab techniques ported in full** (`src/webgpu/**`, also `fresnel-engine/webgpu` and the `gpu` namespace):
  Hillaire atmosphere LUTs, Nubis volumetric clouds + cirrus, tiled-atlas froxel fog, volumetric light, Crest
  4-cascade water with wake sim, stream, underwater Snell's window and caustics, 3D Stam fluid (WebGPU compute),
  CDLOD terrain + 3-tier clipmap virtual texture, hex-tiling/POM surfaces, KTX2 PBR arrays, forests with octahedral
  impostors, curved grass, curl-noise wind, Nanite-style cluster LOD, 192-probe SH GI + global SDF + SSGI, LTC area
  lights, ReSTIR DI / clustered festoon lights, virtual shadow maps, reflection probes, Hi-Z SSR, multiscattering GGX,
  Substrate layers, Burley SSS, Marschner fur, GPU cloth, IK character, metamaterial car paint, software VRS, OIT,
  binned-SAH BVH path tracer (WebGPU compute), TRAA/TAAU, FSR 1 (EASU + RCAS), SMAA, physical bokeh DoF, local
  tonemapping, energy-conserving bloom, GPU timing, diagnostics and a benchmark suite. Scene coupling is removed via
  `WorldQuery` and options. `examples/render-lab` reproduces Render Lab on these modules and was checked frame-by-frame
  against the original on WebGPU and WebGL 2.
- **`GamePipeline`** (`src/webgpu/game`): the game-facing renderer — WebGPU with WebGL 2 fallback, the full post chain
  behind engine quality tiers (`phone`…`ultra`) with game-safe overrides, `set()` for any setting (only chain-shaping
  keys rebuild; explicit settings survive tier changes), `addPostEffect()` for custom TSL stages, `setView()`, `bloomStrength`, DPR re-detection, full
  `dispose()`. Defaults reuse the scene depth instead of a depth pre-pass when no effect needs normals.
- **`GameSky`**: physical day/night sky, sun/moon key light with light-space texel-snapped shadows, PMREM IBL with a
  ground-aware capture and sun-height-aware fill, volumetric clouds + cloud shadows, post-chain fog. Same field names
  as the old `SkyAtmosphere`.
- **Engine features converted to TSL**: terrain, foliage, Gerstner water (CPU/GPU parity from one wave table), decals,
  particles, weather, vehicle paint, GLB silhouette rim, GPU-skinned crowd batches, traffic/vehicle GLB shading, city
  map materials, Crest ocean, Sign Off toolkit (banded rim, skinned outlines, planar reflections, `BroadcastPost` VHS/CRT,
  `DynamicFlashLights`), `PrintedConstruction`, `ShieldDomes`, the instanced swarm field (CPU-simulated). Stackable
  material effects use the `shaderfx` feature layer (copied onto clones with `cloneFeatures`, which `AssetLibrary`
  does for you) instead of `onBeforeCompile` string patches.
- **`examples/gpu-starter`**: the minimal end-to-end setup.
- **Removed**: `RenderPipeline` and the GLSL passes, `SkyAtmosphere`, `VolumetricCloudLayer`, `CrestWaveField`,
  the GLSL "Render Lab" stubs (CSM that rendered one cascade, an FSR without EASU, a TAA that dropped history every 16
  frames, CPU-only Hi-Z/VRS, a "clustered" loop over all lights, a midpoint-split "SAH" tracer), and the old Render
  Showcase demo.

### Correctness fixes
- **Curbside**: radio threw on every station start; two City Life scenes called missing methods; citizen police cues
  were no-ops; several outfit looks were silently ignored; GLB cars rendered near-black after conversion (swapped
  `mix` arguments).
- **Physics/gameplay**: render interpolation (actors and cameras draw between fixed steps); hitscan respects collider
  heights; rockets are swept and splash damage needs line of sight; raycasts no longer report NaN-driven hits; car/boat
  roll sign; reversing into walls; ragdoll impulse; mid-air jumps off ledges; frame-rate independent debris, smoke
  and cloth.
- **Input**: physical key codes (layout-independent, Shift-safe), mouse-button chording, `pointercancel`, focus/visibility
  loss clears everything, dt-scaled gamepad look with a radial deadzone.
- **AI**: overtaking speeders no longer drive head-on into oncoming traffic; junction right-of-way; pedestrian
  separation (spatial hash); dead ends; empty graphs; A* binary heap.
- **Audio/animation/assets**: music scheduler no longer bursts after main-thread stalls; animation events fire once;
  rim patch survives clones; dispose/cancellation everywhere (instanced meshes, wildlife, asset libraries, async loads).
- **WebGPU**: WGSL compile error in froxel fog for worlds without a lake; shadow-map initialisation before pre-passes;
  vertex-buffer (8) and sampler (16) limits respected by construction and checked in tests.

### Core runtime
- `GameWorld` typed components (`defineComponent<T>`), allocation-free `queryInto`/`each`, system management.
- `SceneManager` atomic, re-entrancy-safe transitions with async `transitionTo()`/`load()`.
- `SaveStore` deep copies, per-field validation, `migrate()` across schema versions, reported write failures.
- `QualityManager` (new): device-based initial tier + hysteretic runtime adaptation.
- `SeededRandom` (new) for reproducible simulations.

### Engine vs. games
- Game content moved out of `src/` into `examples/<game>/` behind neutral, data-driven APIs (`SidewalkCrowdSim` +
  `CrowdProfile`, `TrafficProfile`, `WildlifeHerdSystem` species tables, music presets, arsenals, map styles).
  Seeded golden-snapshot tests prove the Curbside simulation is unchanged.

### Build, packaging, CI
- `npm run typecheck` covers engine, demos and tests (it had hidden 29 errors); CI also runs the library build, demo
  build and a headless smoke test that drives every demo on WebGPU and WebGL 2 and fails on any console error.
- The npm package is valid ESM (Vite library build with `.js` specifiers), ships `dist/` (it shipped none) and no demo
  assets (811 kB vs 9.2 MB), with a `fresnel-engine/webgpu` subpath.
- One version source (`package.json` → `ENGINE_VERSION`, `%VITE_APP_VERSION%`), checked by a test.

### Migrating from 4.x / 5.0
- Replace `new RenderPipeline(scene, camera, opts)` with `await GamePipeline.create(scene, camera, opts)` and
  `new SkyAtmosphere(scene, renderer, opts)` with `new GameSky(scene, pipeline, opts)`; call `sky.update(cameraPos, dt)`
  then `pipeline.render(dt)` each frame.
- Use node materials (`MeshStandardNodeMaterial`, …) where you need engine material features (cloud shadows, flash
  lights, wetness). Classic materials still render (three converts them) and accept `emissiveNode`.
- Replace `onBeforeCompile` patches with `fx(material).add({ id, slots: { … } })` from `fresnel-engine/webgpu`.
- Renamed: `CurbsideCrowdSim` → `SidewalkCrowdSim`, `CurbsidePed` → `SidewalkPed`, `NorthridgeWildlifeSystem` →
  `WildlifeHerdSystem`, `OffshoreSharkSystem` → `OffshorePredatorSystem`; game data tables now live with your game.
- Input: key queries accept `KeyboardEvent.code` (`'KeyW'`) as well as the old names (`'w'`).
- Traffic physics tables (`TrafficSystem` `opts.physics`): an archetype a table doesn't cover now falls back to a
  generic sedan instead of crashing.

## 5.0.0

- **One arcade vehicle model** (`physics/arcadeVehicle.ts`, ported from Curbside's `stepVehicle`) for the player,
  police and hybrid traffic: cornering limit and understeer scrub, handbrake drifts, burnouts, nitro, burst tyres,
  spin-outs, loose ground, airborne arcs, bike lean and rider throws.
- **Vehicle contacts** (`physics/vehicleContacts.ts`): multi-circle car bodies against `CollisionWorld` and each other
  (mass-weighted impulses, twist), PIT detection and `PitCredit` scoring.
- **Hybrid traffic**: lane-following cars carry a mirrored `VehicleState`; `traffic.wake(agent)` hands a hit car to the
  integrator until a recovery driver returns it to its lane.
- All 25 Curbside archetypes with their handling tables (`examples/curbside-city/vehicles.ts`); collision fixes; PIT credit.

