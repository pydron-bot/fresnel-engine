# Test your game · integration notes

[Current guide](../guides/test-game.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 11.1 Verifying a game

Run these steps in order before you ship or merge. CI runs all of them.

1. **`npm run typecheck`.** This checks `src/` with `tsconfig.json`, then `src + examples + tests` with
   `tsconfig.examples.json`. Demo code and the samples in this guide are type-checked, not only the engine.
2. **`npm test`.** The Vitest suite runs in Node:
   - Unit tests.
   - Seeded golden snapshots: the Curbside simulation is checked against recorded traces in
     `tests/examples/__fixtures__`.
   - Node-material compilation to WGSL and GLSL, with limit checks (§2.8).
3. **`npm run build`.** The library build: ESM with `.js` specifiers, all ten entry points, and declarations.
4. **`npm run build:demo`.** Runs typecheck again, then builds every page listed in `vite.config.ts` `input`.
5. **`npm run test:smoke`.** Needs `npx playwright install chromium` once, and runs after `build:demo`. It serves
   `dist-demo/` with `vite preview` and opens each page in headless Chromium, on WebGPU (SwiftShader) and on
   WebGL 2. It drives a short scripted key sequence and **fails on any console error, uncaught exception, failed
   request or WebGPU validation error**. Options:
   - `--backend=webgpu|webgl|both`
   - `--only=<name>`
   - `--seconds=10`
   - `--shots=DIR` (screenshots per page and backend)

   SwiftShader is slow; WEBGPU_MODULES.md cites about 0.1 fps. Pages that need warm-up set `waitFrames`.
6. **The games and the editors.** The [support matrix](../roadmap/support.md) lists a command for each claim: touch, sound,
   offline play, updates, Studio, worlds, Director and Curbside's maps. They need `build:demo` too, except the Scenes
   and Worlds editors, and draw in software. Options:
   - `FRESNEL_GPU=1` opens a window on the machine's own Vulkan GPU instead.
   - `CHECK_RESULTS=DIR` saves a picture of each page as the check ends (not the offline checks). CI keeps them when a
     job fails.
   - `ROADMAP_SHOTS=DIR` saves the pictures a check takes on the way, at full resolution. Without it the checks draw
     at half the resolution, which is much quicker.

   In your own check, use `launchGpuBrowser()` from `scripts/headless-gpu.mjs`, and `checkScale` as the
   page's `deviceScaleFactor`.

6. **`npm run test:external`.** After `npm run build`. Packs the library, installs it in a copy of Storm Rescue outside
   the repository and builds, plays, updates and rolls back that game
   ([what it checks](../roadmap/external-game.md)).

To put a new game under the smoke test:

1. Add its `index.html` to `build.rollupOptions.input` in `vite.config.ts`.
2. Add an entry to `PAGES` in `scripts/smoke.mjs` with `name`, `path`, an optional `query` and `keys`, plus
   `vulkan: true, waitFrames: 2` for WebGPU pages. With `--use-angle=swiftshader`, SwiftShader WebGPU only presents
   one frame; the Vulkan ANGLE launch is needed for anything more.
3. Expose the hook the script waits on:

```ts
// scripts/smoke.mjs waits for `stats().frames` to reach `waitFrames` and logs the object.
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames: frameCounter(), tier: pipeline.tier, ...pipeline.stats }),
};
```

A clean smoke run proves only that the page runs without errors on both backends. It does not check that the output
looks right. Check screenshots (`--shots`) and real hardware for visual changes, and for 1:1 ports follow
`docs/PORTING_1TO1_GUIDELINES.md`.

### 13.12 Asset-Credits Rules and `bench:ci` Budgets (`core`)

- **Asset credits (`ASSETS_CREDITS.md` + `tests/assetCredits.test.ts`):** Every file under `examples/public/assets/`
  must be listed (by exact path or glob in backticks) in [`ASSETS_CREDITS.md`](../../ASSETS_CREDITS.md) with author,
  licence, and source or generator script. `npm test` fails if any asset is undocumented or any backticked asset path
  does not exist.
- **`bench:ci` budgets (`scripts/bench.mjs` + `BenchScenarioRunner`):** `npm run bench:ci` runs Curbside across
  `idle`, `combat`, `chase`, `fpview`, `hoodview`, `chaseview`, `fpboom` and `eventview` on `phone` (WebGPU + WebGL 2) plus
  `webgpu:high:idle`, enforcing:
  - **Phone draw budget:** `<= 165` draws (`--draw-budget=165`).
  - **Phone triangle budget:** `<= 310,000` tris (`--tri-budget=310000`).
  - **Zero mid-game compiles:** `0` pipelines, `0` node builds, `0` post rebuilds after warm-up (`--budget=0`).
  - **What a load builds** (at `high`, in CI): shaders written and pipelines compiled before the first measured frame
    (`--load-builds`, `--load-pipelines`). Counts, so the same on a slow machine.
- **Adding a scenario:** Define a `BenchScenarioDef<Ctx>` (`name`, `duration`, `setup`, `steps`, `update`, `teardown`),
  register it with `BenchScenarioRunner`, and include its name in `--scenarios=...` in `package.json`. Compiled
  snippet: [`tests/docs/perfAndBench.ts`](../../tests/docs/perfAndBench.ts).
