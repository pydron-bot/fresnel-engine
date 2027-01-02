# HDR on screen — Job 272 status (`feat/hdr-screen`)

Built on **`origin/feat/three-188` (`1fd03a0e3`, three.js r188)**. **Default: Off** until the owner judges it on a real HDR screen (`hdr-check.html` and `?hdrsplit=1`).

## What was built

- **`src/webgpu/post/hdrOutput.ts`** (exported from `src/webgpu/index.ts`):
  - Log HDR headroom in the alpha channel (`HDR_START_DEFAULT = 1.25`, `HDR_TOP_DEFAULT = 10.0`, `HDR_PEAK_DAY_DEFAULT = 4.0`, `HDR_PEAK_NIGHT_DEFAULT = 2.5`, `HDR_REDUCED_MOTION_PEAK = 1.5`, `HDR_AREA_TARGET_MEAN = 0.08`, `HDR_AREA_RECOVER_SECONDS = 0.5`).
  - Pure CPU twins (`hdrPeakK`, `hdrGainCpu`, `hdrExpandCpu`, `resolveHdrPeak`, `hdrPresetStrength`) and TSL nodes (`hdrGainNode`, `hdrExpandNode`, `hdrExposureViewNode`).
  - Flash-safety area limiter (`HdrAreaLimiter`): drops immediately in the same frame when mean HDR area exceeds 8%, recovers smoothly with a `0.5 s` time constant.
  - Isolated WebGPU canvas toggle (`configureHdrCanvas` + `probeHdrSupport`): switches both `toneMapping.mode` (`'extended'` / `'standard'`) and canvas `format` (`'rgba16float'` / preferred SDR format via `WeakMap` fallback), updates `backend.parameters.outputType`, and always restores `'standard'` SDR immediately after probing so default Off stays SDR.
- **`src/webgpu/post/cameraOptics.ts`**: optional `keepAlpha = false` parameter on `Fsr1Node` (both EASU and RCAS paths); default `false` leaves SDR shaders unchanged.
- **`src/webgpu/post/post.ts`**: opt-in `hdr?: PostHdrOptions | null` in `PostOutputOptions`. Computes `hdrGain` outside `renderOutput` (because r188 `RenderOutputNode` premultiplies RGB by alpha), carries gain in `.a` through display grade/Purkinje, `dither8Bit`, `FXAA`/`SMAA`, and `Fsr1Node(..., keepAlpha: true)`, and applies `hdrExpandNode` at the end. When `hdr` is absent or unsupported, zero nodes change.
- **`src/webgpu/game/gamePipeline.ts`**: `hdr?: HdrPipelineOptions` in `GamePipelineOptions` and `ForkOptions`, `hdrLift` uniform getter, `hdr` state getter, and zero-recompile `setHdr(strength, opts)` method.
- **`examples/public/hdr-check.html`**: side-by-side SDR vs `5×` HDR sun verification page (`dynamic-range-limit: no-limit`).
- **`examples/features/hdr/`** (*"Brighter than white"*, Job 481): calm side-by-side feature page using `GamePipeline`'s own `hdr` options and `setHdr(...)` (`Off` / `Soft` / `Full`, `Day` / `Night`, draggable `splitX` divider, `View > 1.0` exposure heatmap, `?force=1` test path, link to `hdr-check.html`, plain-English capability banner, and the three questions below with a copy button). Wires `pipeline.hdrLift` into the page's own sun, water glints, lamp cores, headlights, neon, and fire materials only — no shared engine or Curbside shader changes. Awaiting P1000 readback and owner judgment on a real HDR screen.
- **Curbside City**:
  - `examples/curbside-city/parityUi.ts`: `hdr?: 'off' | 'soft' | 'full'` (default `'off'`).
  - `examples/curbside-city/ui/settingsSections.ts`: `"Brighter lights (HDR)"` (`Off` / `Soft` / `Full`), shown only when `port.hdrPossible?.()` is true.
  - `examples/curbside-city/island/sky.ts`: optional `hdrLift` sun/moon disc lift after the inverse LUT (`0` when Off / absent).
  - `examples/curbside-city/game.ts`: `?hdr=off|soft|full|1|force`, `?hdrview=1`, `?hdrsplit=1`, flash-free `expNoFlash` passed to `pipeline.setHdr(...)`.
  - `examples/curbside-city/main.ts` & `examples/curbside-city/travel/nextPlace.ts`: forward `hdr` through `createPipeline` and `fork` so HDR persists across town crossings.
- **Storm Rescue** (`external/storm-rescue/`):
  - `save.ts`, `index.html`, `ui.ts`: `"Brighter lights (HDR)"` (`Off` / `Soft` / `Full`, default `'off'`), hidden when `!pipe.hdr.possible`.
  - `world.ts`, `game.ts`, `main.ts`: flash-free `exposureNoFlash`, `?hdr=`, `?hdrview=1`, `?hdrsplit=1`, `stormRescue.hdr` getter.
- **`docs/roadmap/requested-features.md`**: updated line 46 to reflect r188 build awaiting owner HDR-screen judgment.

## Verification & measured results (Quadro P1000, WebGPU Vulkan)

### GPU swapchain float readback (`copyTextureToBuffer` on `rgba16float`)

| Scene / page | Format / toneMapping | `maxEnc` | `maxLin` | `% > 1.0` | `% > 1.25` | `min(HDR, 1)` vs SDR same-frame delta |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `hdr-check.html` | `rgba16float` / `extended` | `2.0078` | **`4.9992`** (`L=0.999`, `R=4.999`) | `2.956%` | `2.933%` | — |
| City Noon High (overhead) | `rgba16float` / `extended` | `1.0000` | **`1.0000`** | **`0.000%`** | `0.000%` | — |
| City Noon High (chase sky) | `rgba16float` / `extended` | `1.1230` | **`1.3031`** | **`0.003%`** | `0.000%` | — |
| City Night High (overhead) | `rgba16float` / `extended` | `1.3281` | **`1.9154`** | **`0.416%`** | `0.107%` | `mean 0.001/255`, `max 1/255` |
| City Noon Phone (overhead) | `rgba16float` / `extended` | `1.0000` | **`1.0000`** | **`0.000%`** | `0.000%` | `mean 0.031/255`, `max 1/255` |
| City Night Phone (overhead) | `rgba16float` / `extended` | `1.0088` | **`1.0201`** | **`0.003%`** | `0.000%` | — |

Observations:
- Calm whites confirmed: noon walls, roads, and crosswalks stay strictly at or below `1.0×` (`0.000% > 1.0` overhead; `?hdrview=1` stays uniform muted grey).
- Night headlights and bright neon naturally lift to `1.92×` linear on High (`0.416% > 1.0`).
- On Phone Night, painted headlights without flare cores only reach `1.02×` linear — confirming `hdr-on-screen.md` §4.3 step 5 (follow-up: wire `pipeline.hdrLift` into headlight/lighthouse flare cores if the owner approves HDR).

### Frame time (Quadro P1000, vsync 60 fps cap) & stability

| Mode | SDR (`hdr` omitted) | HDR (`?hdr=force`, `rgba16float`) |
| --- | --- | --- |
| Curbside City Phone Noon (`844×390`) | `16.7 ms` med, `33.2 ms` p95 (141 f) | `16.7 ms` med, `16.7 ms` p95 (147 f) |
| Curbside City Phone Night (`844×390`) | — | `16.7 ms` med, `16.8 ms` p95 (147 f) |
| Curbside City High Noon (`960×540`) | `16.7 ms` med, `33.3 ms` p95 (141 f) | `16.7 ms` med, `16.8 ms` p95 (146 f) |

- **20× live toggle (`setHdr(0)` ↔ `setHdr(1)` + `render`)**: alternated `rgba8unorm` ↔ `rgba16float` cleanly, textures `98 → 98`, 0 console/validation errors.
- **Shader book check (`curbside-shader-book.mjs --check --one`)**: `city 118/118`, `sterling 109/109` exact match (`phone.json` untouched).
- **Tests & build**: `tsc --noEmit` + `tsc -p tsconfig.examples.json` OK; `vitest run tests/hdrOutput.test.ts` `7/7`; `npm run build`, `npm run api`, `npm run test:package` OK; `npm run build:storm-rescue` OK (`Storm Rescue 1.5.0: 21 files, 6.6 MB`).
- **Proof sheet**: [`docs/proof/j272/j272_hdr_proof.jpg`](../proof/j272/j272_hdr_proof.jpg)

## What only a real HDR screen can judge

Open `hdr-check.html` at ~50% brightness first, then test Curbside with `?hdrsplit=1` (left half SDR, right half HDR):
1. Is the road or a white wall too bright anywhere?
2. Does the sun look like a light?
3. Would you leave it on at night in bed (peak `2.5×`, HUD readability, battery/heat on iOS)?

Follow-ups after owner judgment:
- Step 5: wire `pipeline.hdrLift` into headlight/searchlight/lighthouse flare cores (so Phone Night reaches `1.5–2.2×` like High) and into Tethered.
- Evaluate dynamic `canvas` memory/thermal behavior on an actual iPhone under extended play and Low Power Mode.
