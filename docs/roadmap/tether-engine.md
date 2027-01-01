# Job 363 — TETHER with More of the Engine (`feat/tether-engine`, `?next=1`)

Adds three strictly **client-side, opt-in (`?next=1`, OFF by default)** engine integrations to TETHER (`examples/tethered`) based on `origin/main` (`ff3d88782`, `9.0.0-rc.121`). **Zero** files touched in `src/sim/`, `src/net/`, `src/client/room.ts`, `src/client/roomProtocol.ts`, or `src/client/authSession.ts` — nothing one player's screen does can reach another player or the server.

> **Hardware note:** Measured on a desktop **Quadro P1000 (`nvidia / pascal`, Chrome 153)** in headless Vulkan Chromium (`launchGpuBrowser('vulkan')`), **not** on an iPhone.

## 1. Audit: What TETHER Already Used (`origin/main` `ff3d88782`)
- **Core / Audio / Input / Offline:** `detectDevice`, `retryFetch`, `FirstPicture`, `RendererRecovery`, `recoveryStores`, `releaseGpu`, `showRendererLost`, `keepOriginal`, `yieldToPaint`, `stopQuickTapZoom`, `delegateTaps`, `suspendWhenHidden`, `FormantVoice`, `MusicDirector`, `passingPitch`, `SoundSpace`, `InstallOffer`, `installSteps`, `offlineText`, `watchOffline`.
- **WebGPU / Lighting / Post / VFX:** `GamePipeline`, `GameSky`, `agxGradeNode`, `createAgxGradeUniforms`, `ClusteredLightManager`, `addClusteredLighting`, `specularAaRoughness`, `toNodeMaterial`, `DecalSystem`, `createShieldMaterial`, `WeatherSystem`.
- **Physics / Experimental:** `ArticulatedHumanoid` + `DmsSupervisor` (`dmsRagdoll.ts`), `GhostTrack`, `ScopeCapture`, `bayWeather`, `stormFront`.

## 2. What `?next=1` Adds (`examples/tethered/src/client/nextEngine.ts`)
1. **Worn metal & layered materials (`materialsShelf` + `weathering`):**
   - Optional `overrideMaterial?: (kit: Kit, surface: string) => THREE.Material | null` hook on `dressMap()` (`examples/tethered/src/kit/dress.ts`).
   - Metal surfaces `plate`, `tank`, `grating`, and `tread` use `createShelfMaterial` (`brushed_aluminum`, `painted_chipped`, `steel`) with live `wear`, `dust`, and `wetness` layers, composing `texRgb * 0.90 + sample.col * 0.10` multiplied by `vertexColor().rgb` to preserve team tints and contact AO. Concrete floor stays on the baked kit texture for clean readability and speed.
   - `cladding` and `corrugated` use `makeWeatheredMaterial` (`phone: true` 1-octave world-space rust/rain-streak/soot/dust patina) with `metalnessOverride` (`0.45` cladding / `0.28` corrugated) and `roughnessOverride` (`0.62` / `0.58`), preserving `s.albedo`, `s.normal`, and `s.orm` AO maps.
   - Stand-in fallback boxes (`!kit`) also switch onto `createShelfMaterial`.
2. **Client-only effects system (`src/experimental/effects`):**
   - Defines schema-valid `TETHER_HIT_SPARKS` and `TETHER_SHIELD_BURST` presets (`validateEffectFile` clean).
   - Pools `createEffectRuntime` instances (`mode: 'gpu'` on WebGPU non-phone, `'cpu'` on WebGL 2 / Phone; registered with `pipeline.registerPrewarm` so combat never stalls compiling).
   - Reads only local `hit` events (`hitTriggers`) and shield delta (`p.shield < prevSh - 0.5 && shHitBefore < 0.1`). Zero writes to sim/net.
3. **Match-end film camera (`src/experimental/filmCamera`):**
   - Activates only when `world.over` is true. Cycles every `4.5 s` across `crane`, `drone`, and `shoulder` rigs (`sampleCameraRig`), applies lens-breathing FOV (`updateRackFocus`), subtle roll, asymmetric exposure adaptation (`adaptExposure`, clamped `0.84..1.22×`, restored to `baseExposure` on rematch), and thin black cinema letterbox bars.

## 3. What One Sees First & Honest Critique (Inspected at Full Size)
- **Clean exact-frame comparison:** [`j363_high_alive_compare.jpg`](../proof/j363/j363_high_alive_compare.jpg) (`9:59`, `INTEGRITY 100`, `PLATING 50`, `dressed: true`, all 5 `tether-next-*` materials active).
- **What clearly improved:** the left corrugated refinery wall (`cladding`) gains a richer cool metallic sheen, crisp rib depth, and subtle vertical rain-streak patina compared with `OFF`'s flatter beige tone. The right-hand stair side & deck (`plate`) show clean metallic sheen without the `14 cm` non-mipmapped macro-variation squares seen on `OFF` under WebGPU. Match-end `FilmCam` adds crisp letterbox framing and smooth camera motion.
- **Honest leftovers / defects:**
  1. The yellow-ochre shipping crate (`corrugated`) darkens noticeably under `weatherPack` + `vertexColor` into burnt brown-rust compared with `OFF`'s mustard-yellow.
  2. On the right tower wall (`plate`), `createShelfMaterial` replaces `mat.normalNode` instead of blending `s.normal`, softening the baked panel seams and leaving mild cloudy wear patches.
  3. Match-end `sampleCameraRig` targets `[fx[0], 0.95, fx[2] - 1.2]` (calibrated for a car in the film-camera demo), so `crane` clips the top of a standing frame's head near the letterbox edge and `drone` aims slightly low around the legs/pad.
  4. `shieldTriggers` stayed `0` across all 5 short `watch=1&seed=7` samples (bots took hull damage rather than draining shield past threshold in those 5–7 s windows); the `TETHER_SHIELD_BURST` preset is schema-validated and compiles cleanly with zero errors.
  5. In `j363_high_compare.jpg` and `j363_phone_gl_compare.jpg`, panels caught while the watched player was low-HP / `LINK SEVERED` show TETHER's own death-screen mosaic distortion (unrelated to Job 363; bottom-right `FilmCam` watching `ASSET-492` at 95 HP is sharp).

## 4. Real-GPU Measurements (`nvidia / pascal`, Chrome 153, `0` errors / `0` `pipeline creation failed`)
| Config | Backend | `med / p95` ms | `hitTriggers` | `effects.mode` | Notes |
|---|---|---:|---:|---|---|
| **High OFF** (`1280×720`) | WebGPU | `16.6 / 19.1 ms` | — | — | `dressed: true`, alive check `16.9 / 22.6 ms` |
| **High `?next=1`** (`1280×720`) | WebGPU | `21.9 / 26.6 ms` | `69` | `gpu` | alive check `18.2 / 26.2 ms` (`+1.3 ms`), `endRig: crane (0.84×)` |
| **Low/Phone OFF** (`844×390`) | WebGPU | `16.6 / 18.8 ms` | — | — | `dressed: true` |
| **Low/Phone `?next=1`** (`844×390`) | WebGPU | `16.5 / 19.2 ms` | `50` | `gpu` | `endRig: crane (0.84×)` |
| **High `?next=1`** (`1280×720`) | WebGL 2 | `18.0 / 25.5 ms` | `38` | `cpu` | `0` errors |

- Proof assets: [`j363_high_alive_compare.jpg`](../proof/j363/j363_high_alive_compare.jpg), [`j363_high_compare.jpg`](../proof/j363/j363_high_compare.jpg), [`j363_phone_gl_compare.jpg`](../proof/j363/j363_phone_gl_compare.jpg), `j363_high_next.mp4` (native H.264), [`j363_stats.json`](../proof/j363/j363_stats.json).

## 5. Verification
- `tests/tetherEngine.test.ts`: **4/4 PASS** (off-by-default URL parsing, mood weathering/shelf profiles, `validateEffectFile` clean on both presets, match-end film camera activation & exposure restore).
- `npx vite build --config vite.tether.config.ts --outDir dist-j363`: **PASS (`7.60 s`)**.
- Full `typecheck` (3 tsconfigs, 4 GB heap): **PASS**.
- Full `vitest run --maxWorkers=4 --testTimeout=15000` (`711` files, `7,207` tests): **`709/711` files passed (`7,203/7,207` tests)** (`2` skipped). Only 2 failures:
  - `tests/modelCommand.test.ts` (`120 s` timeout under 4-worker load; verified solo below).
  - `tests/tethered/landing.test.ts` (local Node `v20.20.2` lacks Node 22.18+ native `.ts` execution; passes on GitHub).
- **Network test note:** `npm run test:tether:room` (`scripts/tether-room-test.mjs`) requires Node 22.18+ native `.ts` execution; local environment is Node `v20.20.2` (`ERR_UNKNOWN_FILE_EXTENSION` on `scripts/tether-room-version.ts`), same as `tests/tethered/landing.test.ts`. Zero sim/net files were modified.
