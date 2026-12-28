# Phones, speed and hitches · integration notes

[Current guide](../guides/phones.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 11.2 Where the frame time goes

`pipeline.stats` reports draws and triangles across **all** passes. Read it on a real device at each tier. Settings
that add whole passes:

- **A depth/normal pre-pass**, i.e. a second scene draw. It runs when AO, SSR or GI need normals, or whenever
  `mobileBandwidth` is false.
- **The water mirror**, which renders the scene again at half resolution. Use `reflections: false`, or
  `hideInReflection` for the expensive objects.
- **Shadow maps**, which draw every caster once per map.
- **`ctx.toTexture()` in a post effect**, when the input is not already a texture: one extra full-screen pass.
- **Volumetric clouds, froxel fog, SSR and SSGI**, which are ray-marching passes. Their cost scales with resolution;
  the catalogue rates them, and the presets drop them on Phone and Low.

Hitches have different causes from frame time (§11.3 shows how to find them):

- A change to a `CHAIN_KEYS` setting, `setQuality`, `setView`, `hideFromPrePass` or a post-effect change **rebuilds
  the chain** and compiles shader variants. (Window / viewport resizes do not: the chain sizes its targets per frame;
  only TAA / TAAU chains rebuild, once, 250 ms after the size settles.)
- The first draw of a material / geometry / pass combination **compiles a pipeline**: pooled objects shown for the
  first time, objects created per spawn, a material change (`needsUpdate`, `transparent`, a new map). Prewarm them.
- Adding a shaderfx feature recompiles that material.
- `GameSky` re-bakes its PMREM every `envRefreshDegrees` of sun motion, into the same target (no material rebuild), at most a step a frame, and none before the GPU has finished the last.

Make these changes at loading screens or menus, not mid-action.

### 11.3 Hitches: frame probe, prewarm and benchmark mode

On mobile WebGPU (and on iOS especially) a render or compute pipeline compiled mid-game is a freeze of hundreds of
milliseconds to seconds, and a post-chain rebuild recompiles dozens of them at once. The frame-time average hides
this. The engine has three tools for it:

**`pipeline.perf` (`PerfProbe`), always on.** `GamePipeline` attaches it to its renderer: frame intervals, main-thread
time, render / compute pipeline creations, shader stages and node-material builds (wrapping `renderer.backend`'s
`createRenderPipeline` / `createComputePipeline` / `createProgram` and `createNodeBuilder`, sync and async paths, on
WebGPU and WebGL 2), post-chain rebuilds with the settings that caused them, texture and buffer uploads, resizes,
your `perf.mark(label)` events and, where the browser has it, `PerformanceObserver('longtask')`. A frame interval
over 50 ms is a **hitch** and gets a `HitchRecord`: what that frame and the two before it did (GPU work is pipelined,
so a compile stalls the next frame or the one after), with the `material@object` names of the pipelines.
`perf.markWarm()` (called by `prewarm`, else after 120 frames) starts the "after warm-up" counters: `perf.sinceWarm()`
is what play compiled. Pass it to `EngineLoop({ probe: pipeline.perf })` to split hitch frames into JS time and
waiting. `DebugDiagnostics` shows these counts, so a normal diagnostics report already reveals mid-game compiles.
A hitch also says what was given to the GPU in it (`behindGpu` for a world got ready beside the game, `uploadBytes`),
which pipelines were being compiled beside the game and the longest of them (`compiling`), and how long the main thread
answered nothing at all (`heldMs`): `page held` is the browser or the system at work in the page, not a wait for the GPU.
Work of your own between two frames counts as built behind them once you say so: `perf.noteBehind(ms, 'what')`.

**`pipeline.prewarm()`.** Renders the real post chain with frustum culling off, objects registered with
`registerPrewarm()` (and with `includeHidden`, every hidden object in the scene) visible and in the scene, and
empty instanced meshes drawn with one instance — then restores them. `runtimeEffects` latches the runtime effects
(`setSsr`, `setMotionBlur`) the tier allows, at strength 0 (DoF has no fade: switch it at a menu).

It compiles **in parallel** (since 6.5.1): "record" frames walk the whole chain — shadow maps, pre-passes, the scene
pass's MRT targets, the post quads — preparing each object exactly as for drawing but drawing nothing, and hand every
pipeline to the backend's async creation (`createRenderPipelineAsync`; WebGL 2: `KHR_parallel_shader_compile`), so the
GPU process compiles them on its worker threads while the main thread stays free. Where WebGL 2 lacks that extension
(`pipeline.parallelCompile` is false), every program is asked for first and its result only after, so the browser can
compile while the page builds. The objects are added over
`batches` record frames (default 6) with a yield between them, which splits the main-thread part (node builds, WGSL)
into several tasks so a loading bar repaints; `onProgress(done, total, phase)` reports `'build'` then `'compile'`.
Then `frames` normal frames draw with every pipeline ready, and (`awaitGpu`, default) it waits for the GPU to finish
(on WebGL 2 by a fence). It resolves with `{ ms, pipelines, postRebuilds, buildMs, compileWaitMs }`. `parallel: false` is the old
all-synchronous path.

To warm a second world while the first is played (`pipeline.fork()`, `worldSlot.ts`), pass `pace`: a function that
resolves to the milliseconds the next slice may take (`FramePacer.next`). At most two pipelines then compile at once.
Pass `frames: 0` as well, put the waiting world's camera where play will start, and call `pipeline.rehearse({ pace })`:
it draws one triangle with each pipeline that camera sees, a few per frame, then two whole frames, all unseen, and waits
for the GPU between frames. Many drivers finish compiling only at a pipeline's first draw. The world is ready then;
`pipeline.rehearseRest({ pace })` does the same for everything out of view until it goes on screen.

Where a picture covers the screen and nothing is being played, the second world needn't wait for frames. Set
`next.alone = true` on the waiting pipeline (everything compiles at once, first draws come many at a time, the sky is lit
in one go) and call `pacer.nonstop()`: steps follow each other, and a frame is let through every 100 ms so that the
picture keeps moving. `pacer.hurry(share)` goes back to working between frames; set `alone` to false with it.
`onProgress` of `prewarm` and `rehearse` tell a loading bar how far along they are.

**Building beside a running game.** Write long work once, as a generator that yields the name of each piece it has done
(`Steps<T>`, `core/steps`), and run it either way: `allAtOnce(steps)` behind a loading screen, or
`await inSteps(steps, rest)`, which calls `rest(name)` after each piece and waits if it gets a promise back.

```ts
const pacer = new FramePacer({ share: 0.3 });
const rest = (done: string) => (pacer.hasTime ? undefined : pacer.next().then(() => {}));
await pacer.next();
const city = await inSteps(MapCityBuilder.build(scene, map, collision, opts), rest);
```

`pacer.hasTime` says whether the step under way has some of its time left, so pieces of a millisecond cost no frame
each. The large builders come in both forms: `GameSky.build`, `MapCityBuilder.build`, `PropInstancer.build`, `FoliageField.build`,
`mountainReliefSteps`, `kerbSteps`, `finishBuildingSteps`, `foliageTileSteps`. `VehicleGlbLibrary.load(…, { rest })` and
`PropInstancer.upgradeFromGlb(urls, rest)` take their models in the same way. Keep a piece under a few milliseconds, and
keep what it makes out of the running game until the last one is done: another build may run between two of them.

Why not `renderer.compileAsync(scene, camera)`: in three r186 it skips invisible and frustum-culled objects, compiles
for the canvas's render context while the game draws into the post chain's targets, and never reaches the shadow and
pre-passes (they render from node `updateBefore`, which it skips) — other pipelines. Call `prewarm` behind a loading
screen, after your assets load, and again after a tier change, and **do not render your own frames until it
resolves**: a frame rendered meanwhile skips the objects whose pipeline is still compiling (and the player would see
a half-drawn scene). Mark objects that must never be forced visible with `userData.noPrewarm = true`. Things it cannot
catch: objects or materials created after it runs (pool them, share materials), materials changed later
(`needsUpdate`, new features), and new light setups (adding or removing a light, toggling `castShadow`) — design
those out. Also design out instance buffers that change size: an `InstancedMesh` whose `instanceMatrix` is swapped for
a bigger one rebuilds its material (a compile) and, with motion blur on, crashes three r186's velocity path (it keeps a
same-size copy of the old buffer); allocate instance buffers at their maximum capacity and vary `count`.

Most of a load is spent building shaders on the main thread, and most of those builds are of instanced meshes: three
builds one for each mesh. `GamePipeline` reuses the first one for every mesh that draws the same material alike, on both
renderers, with motion vectors too. So keep materials shared, and give meshes that share one the same settings (shadows,
colours or none). Two materials of three's own classes without nodes of their own count as one where only colours,
numbers or pictures of the same kind differ. Two materials with nodes or shader features normally do not, even if they
were made by the same code: three tells them apart by their node objects, and each has its own. That goes for
`addWorldLight` too. For such materials, one shared material is the way to save builds. (A feature's `shape` text
is a condition for sharing, but does not bring it about: the slots must also return the very same node objects. The
engine's own cars and crowds are the exception.) On WebGL 2 the matrices are then vertex attributes, 4 or with motion
vectors 8 of the 16 many devices have; a shader with no room left is built once per mesh again. The normals pre-pass is
built without lights.
`?instanceTwins=0` turns the reuse off, and `=check` also builds every shader as three does and logs any difference.

A world got ready behind another (`fork()`, `prewarm({ pace })`) has each of its shaders built in pieces, a few to a
turn, instead of one shader however long it takes. `?buildPieces=0` turns that off, and `=check` builds each once more
in one go and logs any difference (`MOVED`: the same lines, some elsewhere; three's own later builds do that to a few
materials, such as one that reads a shadow inside an `If`). Numbers that differ from world to world belong in uniforms: written into the code, they make every
pipeline that reads them a new one to compile.

**Downloads that fail.** `retryFetch()`, called once before any loader runs, tries a GET to the page's own origin again
when the server is busy or the connection is lost, and goes on with a download that broke off from the byte where it
stopped. Waits of 0.4, 1.5 and 4 s by default. A try that sends no answer and no new byte for 20 s (`stall`) counts as
failed too; a slow download that keeps coming is left alone. Textures loaded through an image element are not covered.

**Loading progress.** `LoadProgress` (core) folds weighted stages into one bar (`begin`, `set(id, fraction, detail)`,
`finish`, `onChange`); `trackFetchProgress(progress, stage, filter)` counts the bytes three's loaders fetch;
`yieldToPaint()` lets the page repaint between long synchronous steps. Curbside (`examples/curbside-city/loader.ts`)
shows its overlay from the HTML before any JS runs, advances it through the map, renderer, city build, downloads,
shader build and parallel compile, and removes it only when `prewarm` resolves — the game loop starts then.

**`GameBenchmark`, benchmark mode.** A game registers named scenarios — scripted steps on a scenario clock
(`steps: [{ at, label, run }]`, `update(ctx, t, dt)`, `setup`, `teardown`, `duration`) — and the engine runs them:
tier → setup → warm-up (`ready()`, then `prewarm()`) → settle frames → measure → teardown. The scenario clock advances
by each frame's interval capped at 100 ms, so a phone, a desktop and a 1 fps software renderer play the same script.

```ts
const bench = new GameBenchmark(pipeline, {
  ctx: game,
  appName: 'My Game',
  ready: () => assetsLoaded,
  prewarm: () => pipeline.prewarm({ includeHidden: true }),
});
bench.register({
  name: 'explosion',
  duration: 6,
  setup: (g) => g.teleport(0, 0),
  steps: [
    { at: 1, label: 'boom', run: (g) => g.spawnExplosion() },
    { at: 3, label: 'rain', run: (g) => g.setRain(true) },
  ],
  teardown: (g) => g.setRain(false),
});
const report = await bench.runFromUrl(); // null without ?bench
```

URL switches: `?bench` (all), `?bench=a,b`, `&benchTiers=phone,medium,high` (switching tiers in-page, prewarming
each), `&benchQuick` (durations × 0.4), `&benchNoWarm` (skip prewarm: measure a cold start). Per run it reports fps
avg / p50 / p95 / p99 / max, a frame-time histogram, hitches by bucket and by cause, the worst hitches with
attribution, **pipelines compiled after warm-up** (with their `material@object` names) and **post rebuilds during
play** — both should be 0 — plus draws, triangles, backend, adapter and device. An overlay shows progress (tap to
cancel); the final panel has Copy / Share / .txt / .json, and the report is on `globalThis.__fresnel.bench`
(`phase`, `done`, `report`, `text`, `run()`).

Headless: `node scripts/bench.mjs --page=curbside-city --backend=webgpu|webgl|both --tiers=phone,medium,high
[--scenarios=idle,drive] [--isolate] [--quick] [--ci --budget=0]` serves `dist-demo/`, runs the page in Chromium on
SwiftShader and prints the report (`--isolate`: one page load per scenario × tier, so no scenario inherits another's
compiles). Absolute times under SwiftShader mean nothing, but compiles after warm-up, rebuilds and the attribution
do not depend on the GPU. `npm run bench:ci` runs a short Curbside benchmark on both backends (phone tier), plus one
WebGPU `high`-tier pass (`--extra=webgpu:high:idle`: SSR, motion blur and the instancing velocity path, with a crowd
surge that grows a character batch), and fails when play compiles a pipeline or builds a node material, rebuilds the
chain, reports 0 draws or logs an error. CI runs the same, and at `high` City and Northridge on both backends, where
`--load-builds` and `--load-pipelines` also limit what is built and compiled before the first measured frame. Intervals in which the page was paused (tab
hidden; or a ≥ 5 s gap with no main-thread or compile work, `isPausedInterval`) are left out of every number and
reported as `paused (tab hidden) N s` (`paused`, `trustworthy: false` in the JSON).

Habits that keep frames fast:

1. **Instance.** Use `PropInstancer` for props, the instanced systems (foliage, particles, decals, debris, weather,
   wildlife), `CharacterBodies` (one draw per body kind) and traffic batches (one draw per archetype).
2. **Use uniforms, not recompiles.** Change values through TSL `uniform(...).value`, flash-light slots and `set()` on
   non-chain keys.
3. **Do not allocate in `onFixedUpdate` / `onRender`.** Reuse scratch vectors, and use `queryInto`, `each`, the `out`
   parameters of `CollisionWorld` queries and `SpatialHash2D.queryInto`.
4. **Keep transparent things out of the pre-pass** (`hideFromPrePass`). Otherwise AO and SSR treat them as solid.
5. **Stay inside the 16-texture / 8-buffer limits by construction** (§2.8). Test the counts in Node rather than
   finding out on a user's GPU.
6. **Respect GLB axes.** glTF assets may face +Z or −Z; check before driving limbs or wheels.
7. **Dispose.** Every engine system that owns GPU resources has an idempotent `dispose()`; scenes should call them in
   `onExit` / `dispose`.

### 11.4 Occlusion culling (WebGPU, 6.16; pooled, terrain and grass in 7.2)

`OcclusionCuller` (`src/webgpu/core/occlusion.ts`) skips instances hidden behind nearer geometry, on the GPU:

```ts
const occlusion = new OcclusionCuller(pipeline.renderer);
occlusion.register(trees, { pad: 1.2 });   // an InstancedMesh: write instanceMatrix / count as usual
occlusion.register(bigBlock);              // a plain mesh: drawn or not, as a whole
occlusion.register(grassChunk, { whole: true, pad: 1 });   // one box round every instance: all of them or none
occlusion.register(terrain.mesh, { instanceBounds: terrain.occlusionBounds });   // boxes the game writes per instance
pipeline.setDeps({ ...deps, occlusion });  // buildPost(…, { …deps, occlusion }) without GamePipeline
pipeline.set('occlusion', true);           // on by default from Medium up; Phone and Low default off
```

Each frame it works in two steps, around the depth pre-pass:

1. A compute pass picks the instances visible last frame that are inside the view now. The pre-pass draws them.
2. A farthest-depth pyramid is built from that depth. Every instance's box is tested against it, and only the
   visible ones reach the main pass (compacted on the GPU, indirect draws).

Nothing pops: the depth is this frame's real geometry from this camera. A newly visible instance is drawn the frame
it appears; it is missing only from that frame's pre-pass depth (AO / SSR, one frame).

What to know:

- **Only the culled camera's passes skip instances.** Shadow maps, mirrors, probes, other cameras and orthographic
  (top-down) views draw the whole batch. Each batch gets a twin child mesh for the culled view
  (`setRenderObjectFunction`).
- **Bounds must hold the mesh**, after the vertex shader. Three kinds:
  - default: the geometry's bounding box per instance, grown by `pad` (5 cm, 55 cm when the material moves vertices);
  - `whole: true`: one box round all the instances (recomputed when `instanceMatrix` changes), and the batch is drawn
    whole or not at all. No per-instance work: for dense batches of small things, such as Render Lab's 24 m grass
    chunks (`grass.occlusionBatches`). A plain mesh is always whole. The batch may swap its index buffer (near / far
    blades) without a rebuild;
  - `instanceBounds`: a `BufferAttribute` of 6 floats an instance (min xyz, max xyz, mesh-local) that the game writes
    with the instances, for geometry a shader places. The quadtree terrain provides one (`occlusionBounds`): each
    leaf's box with the exact height range of the baked map its vertex shader samples, skirts included.
  GPU-placed particles, skinned and morphing meshes can't be registered; multi-material meshes are skipped.
- **Cost (7.2):** batches share one pool: one decision dispatch for all of them, one copy pass per per-instance
  layout, one previous-matrix copy and one counter read-back, plus the pyramid. Render Lab's 32 batches (trees,
  flowers, reeds, the terrain, 25 grass chunks) take 19 dispatches a frame (8 of them the pyramid at 640×360); 6.16
  took 5 per batch. This needs `indirect-first-instance` (most desktop GPUs; check `occlusion.merged`): without it every
  batch is a pool of its own: 2 dispatches a frame for a whole batch, 5 for the others (93 for Render Lab). Register or unregister at
  load time: either rebuilds the culler's kernels.
- **Draws don't go down:** each batch still issues its indirect draw (empty when everything is culled). Triangles
  and vertex/shading work do.
- **A depth pre-pass is required.** With `occlusion` on, the chain keeps the pre-pass even where `mobileBandwidth`
  would drop it. That's why Phone and Low default off.
- **WebGL 2:** off. There are no compute shaders, storage buffers or indirect draws there.
- **Debug:** Show → `occlusion culling` draws the culled instances in pink through everything. `occlusion.stats`
  holds the live counters (instances culled by frustum vs occlusion, drawn, triangles occluded), read back every 30
  frames. Render Lab prints them in its stats line.
- **Where it pays:** dense, layered scenes. In Render Lab's forest it removes 700+ hidden trees and flowers (~130k
  triangles) and 1.3–2.4 ms of ~20 ms in the densest views. Curbside's City is open streets with props in front of
  façades: occlusion saves nothing measurable there (`docs/OCCLUSION_STUDY.md`), so Curbside doesn't register its
  batches.
- **Check it** with `scripts/occlusion-check.mjs` (real GPU). It compares screenshots with culling on and off,
  standing and along a moving path, and times both. `scripts/occlusion-headless-check.mjs` runs the same comparison
  and the counters on SwiftShader, on any box (no timings). To measure a new scene first, use
  `scripts/occlusion-probe.mjs`.

### 11.5 View culling of instanced batches (6.17)

three culls whole objects against the view, not the instances of an `InstancedMesh`. A batch spread across the map
(traffic, street-light orbs, roofs, props) is drawn whole wherever the camera looks. `InstanceCuller`
(`src/webgpu/core/instanceCuller.ts`) fixes that on the CPU, on WebGPU and WebGL 2. `GamePipeline` makes one and runs
it every frame:

```ts
const cull = pipeline.instanceCuller;
cull.register(signalOrbs);                          // an InstancedMesh: write instanceMatrix / count as usual
cull.watch(city.group);                             // every batch under a subtree, as they come and go
cull.watch(scene, (m) => m.name.startsWith('traffic'), { depth: 1 });
cull.watch(props.group, () => ({ pad: 0.6 }));      // a filter can return options
cull.enabled = false;                               // A/B
```

- **Only the camera's own passes are culled** (its pre-pass and scene pass). Shadow maps, reflections, probes and
  other cameras draw the whole batch. Each batch gets a twin child mesh with the visible instances, and a
  render-object function decides which of the two a render draws.
- **Bounds:** each instance's sphere is the geometry's bounding sphere through its matrix, plus `pad` (default
  0.25 m). Leave out batches whose vertices a shader moves further (GPU-placed particles, wind on tall trees without
  a pad), skinned and morphing batches, and batches registered with the `OcclusionCuller`.
- **Cost:** one sphere test per instance per frame. The visible instances are copied and uploaded only when the
  visible set or the game's data changed. In Curbside it is ~0.2 ms of CPU for ~56 batches and ~4,200 instances,
  less than three saves by issuing fewer draws.
- **Without `GamePipeline`:** call `cull.begin(camera)` right before the frame renders (after the game has written
  its batches and placed the camera) and `cull.end()` after it. Outside that window every camera draws the originals.
- **Prewarm:** `GamePipeline.prewarm` draws the twins as well, so their pipelines compile behind the loading screen.
- `cull.stats` holds the last frame's counters: batches, instances, drawn, culled, triangles culled, uploads and CPU
  ms. `scripts/view-cull-check.mjs` checks Curbside on a real GPU: GPU and CPU time on and off, and frozen screenshots.
- A plain mesh doesn't need this: give it a bounding sphere that fits and leave `frustumCulled` on. `GroundRibbons`
  now does that for its live marks.

### 11.6 Uniform uploads (6.17.1)

`createGpuRenderer` merges each uniform buffer's dirty ranges that lie up to 1 KB apart into one upload, on both
backends (`src/webgpu/core/uniformUploads.ts`). three would otherwise make one `writeBuffer` / `bufferSubData` call
per gap between changed uniforms: ~1,500 calls a frame in Render Lab, ~300 after. `mergeUniformUploads: false` in
the renderer options turns it off; `uniformUploadMerge.enabled` switches it live. `scripts/uniform-upload-check.mjs`
measures it. Measure at a canvas size the GPU keeps up with: when the GPU is the bottleneck, the main thread waits
inside these calls and their time is the GPU's.

### 11.7 Textures the lighting depends on

Every standard and physical material is lit through two textures: `scene.environment`, and a 16 × 16 table (`DFG_LUT`)
three sends to the GPU once per page. If either holds nothing usable, those materials are drawn black, with no error.
Safari can drop GPU work without saying so, so the engine looks:

- `createGpuRenderer` reads the table back after it was sent and sends it again if it isn't there. Until then the
  shaders use the table's average (`src/webgpu/core/dfgGuard.ts`).
- `GameSky` and `buildProbe` bake each new environment into a spare target, read it back without waiting, and only then
  copy it over the one in use (`src/webgpu/core/checkedEnvironment.ts`). So a re-bake shows a few frames after it was
  asked for. A bad one is refused and made again. The very first is used at once, and wiped if it was bad.

`pipeline.lighting` has the counts. The debug panel and a saved session show them, with each fault and when it
happened. `npm run test:lighting` breaks both on purpose, on both renderers.

### 13.10 Tier-Sized Pools (`core` + `kit:urban`)

`QualityManager` (`src/core/qualityManager.ts`) selects and adapts `QualityTier` (`phone` → `ultra`). Games size
their instanced pools per tier (for example, Curbside has fewer cars, people and effects on `phone` than on
`high`/`ultra`, set in `examples/curbside-city/tierSizes.ts`, and scales `PropInstancer`, `CharacterBatch`, and shadow/bloom passes) so every tier stays inside
its draw and triangle budget without mid-game reallocations. Compiled snippet: [`tests/docs/perfAndBench.ts`](../../tests/docs/perfAndBench.ts).
