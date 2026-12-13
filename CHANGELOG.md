# Changelog

## Unreleased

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

