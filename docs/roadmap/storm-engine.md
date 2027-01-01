# Job 362 — Storm Rescue with More of the Engine (`feat/storm-engine`, `?next=1`)

Adds three engine-driven visual upgrades to Storm Rescue (`external/storm-rescue`) strictly behind **`?next=1` (`OFF` by default)**, built and verified against the **packed `fresnel-engine` package** (`scripts/build-storm-rescue.mjs`). Rules, buoyancy heights, boarding timings, and scores remain identical (`30.017 s` headless pilot check). Zero changes to Curbside, TETHER, Mơ, Night Drive, `sharedPipelines.ts`, `shaderBook.ts`, or `shaderBeside.ts`.

> **Hardware note:** Measured on a desktop **Quadro P1000 (`nvidia / pascal`, Chrome 153)** in headless Vulkan Chromium (`launchGpuBrowser('vulkan')`), **not** on an iPhone.

## 1. Audit: What Storm Rescue Already Used (`origin/main` `ff3d88782`)
- **Core (`fresnel-engine`):** `agxGradeNode`, `createAgxGradeUniforms`, `bindViewportResize`, `delegateTaps`, `EngineLoop`, `LoadProgress`, `recoveryStores`, `releaseThenGo`, `RendererRecovery`, `retryFetch`, `trackFetchProgress`, `yieldToPaint`, `TerrainSystem`, `FlowFieldGrid`, `AssetLibrary`, `FLARES`/`LensFlares`, `GLOW`/`GlowSprites`, `ParticleSystem`, `WeatherSystem`, `SaveStore`, `MusicDirector`, `PlacedSound`, `SoundSpace`, `WeatherSound`, `WideSound`, `getNoiseBuffer`, `locate`, `eventTime`, touch/input helpers.
- **WebGPU (`fresnel-engine/webgpu`):** `GamePipeline`, `backendFromUrl`, `GameSky`, `CloudSheet`, `FoamField`, `StormSea`, `seaFoamTexture`, `buildBiomeSystem`, `buildBiomeTextureLibrary`, `buildWind`, `NO_DEPTH`.
- **Vehicles (`fresnel-engine/vehicles`):** `BuoyantHull`.
- **Characters (`fresnel-engine/characters`):** `CharacterBodies`, `HumanoidPuppet`, `HumanoidFrame`, `HumanoidStance`, `HumanoidSitter`, `HumanoidSwimmer`, `HumanoidHandover`, `dropIntoWater`, `hangOnLine`, `haulOut`, `moveAlongLine`, `sitDown`, `standUp`, `stepOver`, `stepUp`.
- **Offline (`fresnel-engine/offline`):** `drawLaunchImages`, `fillHomeScreen`, `installOffline`, `InstallOffer`, `installSteps`, `offlineText`.
- **Experimental (`fresnel-engine/experimental`):** `weathering` (`WEATHER_CLIMATES.coastal`), `glass` (`GLASS_PRESETS`), `FftWaveCascades`, `applyShorePhysics`, `applyBreakerFoam`, `shadeWaterOptics`, `WATER_TYPES` (already active on `high`/`ultra` WebGPU when `?waterPro !== '0'`).

## 2. What `?next=1` Adds (Strictly OFF by Default)
1. **Open water (`world.ts` + `boat.ts`) — filling gaps vs `OpenWaterPro`:**
   - Keeps Storm Rescue's `±2.5 cm` clamped `StormSea` + `FftWaveCascades` shared CPU/GPU height so boat buoyancy and boarding never drift.
   - Adds **`KelvinWakeField`** (`120 m`, `128×128`) on High/Ultra WebGPU, feeding Rescue Seven's speed/heading into both `vertexOffset` (`+0.65 × height`) and `fragmentSurface` (`slope` + `0.85 × foam`).
   - Adds **`ShoreSprayEmitter`** (`160` High / `80` Phone particles, 1 instanced draw) along `SprayBarrier` entries built from `L.BREAKWATERS` seawall segments and offshore `L.STACKS`, driven by `sea.sample(...)`.
   - *OpenWaterPro difference left out on purpose:* full-screen `refraction` (`viewportTexture` copy pass) is omitted to keep Phone/High light and preserve exact hull height parity; `applyWetRockAlbedo` stays separate from `kit.ts`'s existing coastal `weathering`.
2. **Hanging & pulling ropes (`external/storm-rescue/src/rigging.ts`):**
   - One `RopeSim` (`17` pts High / `11` pts Phone) + `RopeView` (`1` draw for ropes, `1` draw for festoon bulbs):
     - **2 harbour mooring lines (`mooring`)** from Rescue Seven's bow/stern cleats to the jetty bollards at `L.START` (automatically stowed once `>= 10.5 m` from berth).
     - **1 bright-orange rescue hauling line (`tow`)** from Rescue Seven's port/starboard davit to any active swimmer/climber (`< 20 m`): hangs in a wet catenary while swimming, pulls taut during `hang`/`move` hauling.
     - **2 harbour festoon light cables (`lights`)** strung between the jetty's real lamp posts (`L.LAMPS[0..2]`) with warm dusk-glowing bulbs.
3. **Wind-whipped & storm-tearing cloth (`src/experimental/cloth/view.ts` + `rigging.ts`):**
   - Added opt-in `tear?: number` on `ClothLook` and `ClothView.setTear(id, tear)` (`HEAD = 6`, ragged downwind slits/notches via `alphaTest: 0.45` with darkened fray edge; `tear = 0` keeps default cloth untouched).
   - One `ClothSim` + `ClothView` (`1` instanced draw) flying **Rescue Seven's Nordic-cross mast flag** (`tear = 0 → 0.82` as `sea` rises), a **jetty storm warning flag** (`tear = 0.12 → 0.75`), and the **Solveig wreck's battered stay-sail** (`tear = 0.72 → 0.92`).
4. **Better bodies (deferred — kept clean):**
   - Initially tried wiring `createHandGuard` onto rescued passengers behind `?next=1`, but removed it because `tests/train120OffByDefault.test.ts` explicitly enforces zero occurrences of `createHandGuard` anywhere in `external/storm-rescue/src`. Helper-joint skinning (`CharacterBatch`) lived on Job 361's unmerged branch `feat/curbside-bodies` (ended by owner). Both `actors.ts` and existing character rigs remain untouched on `origin/main`.

## 3. Real-GPU Measurements (`nvidia / pascal`, WebGPU, `governor=0`)
| Tier | OFF med / p95 | `?next=1` med / p95 | OFF draws / tris | `?next=1` draws / tris | Errors / `pipeline creation failed` |
|---|---:|---:|---:|---:|---:|
| **High (`1280×720`)** | `21.1 / 44.9 ms` | **`17.5 / 25.5 ms`** | `163 / 849,285` | `173 / 880,091` (`+10` draws) | **`0 / 0`** |
| **Phone (`844×390`)** | `16.7 / 19.3 ms` | **`16.9 / 18.5 ms`** | `87 / 243,932` | `94 / 254,464` (`+7` draws) | **`0 / 0`** |

- **30.017 s headless rule/score parity (`pilot=true`):** `stage: 'ida'`, `route: null`, `saved: 0`, `aboard: []`, `hull: 1.0`, `elapsed: 30.017`, `x/z`: `171.63, 446.39` (`OFF`) vs `171.64, 446.40` (`?next=1`) — 1 cm difference from initial rAF tick timing before `begin()`, zero rule/score divergence.
- **Rigging state:** harbour berth `ropes: 4, moored: true, cloths: 3, tearBoat: 0, tearJetty: 0.12, tearWreck: 0.72` → underway gale `ropes: 2, moored: false, tearBoat: 0.82, tearJetty: 0.75, tearWreck: 0.87`.

## 4. Visual Proofs (Inspected at Full Size) & 10 s H.264 Clips
- Sheets: [`j362_high_compare.jpg`](../proof/j362/j362_high_compare.jpg) · [`j362_phone_compare.jpg`](../proof/j362/j362_phone_compare.jpg)
- 10 s H.264 clips (`video/mp4;codecs=avc1.42E01E`): `j362_high_off.mp4`, `j362_high_next.mp4`, `j362_phone_off.mp4`, `j362_phone_next.mp4`
- Stats JSON: [`j362_stats.json`](../proof/j362/j362_stats.json)

### Honest Visual Critique
- **What clearly reads at first glance:** on High, **`KelvinWakeField`** adds crisp diverging emerald/white V-wake waves flanking Rescue Seven's stern wash; on both High and Phone, the **mooring catenaries**, **jetty festoon light string**, **jetty storm flag**, and **Nordic-cross mast flag** read unmistakably right from the start berth and underway.
- **Honest leftovers / notes:**
  1. In `j362_high_compare.jpg` Row 3 (`Storm Gale — ?next=1`), the Kelvin wake foam overlay creates a faint stippled/darkened-ring texture inside the bottom-right trough (`w.foam * 0.85` interacting with `StormSea`'s foam alpha) — worth smoothing later.
  2. Dead-astern camera framing during the gale shows the mast flag edge-on; the shredded ribbons (`tearBoat = 0.82`) read more clearly from a side-quarter view (also visible in the initial harbour gale proof).
  3. On Phone, `j362_phone_compare.jpg` Row 2 caught slightly different camera-orbit angles between the two boots during the start transition; Phone deliberately skips `KelvinWakeField` (`usePro` is High/Ultra WebGPU only).
  4. The bright-orange `tow` rescue line is wired and compiles cleanly, but the first `10 s` departing harbour doesn't reach Ida (`d > 20 m`), so active hauling wasn't in the 10 s clip frame.

## 5. Verification
- Packed Storm Rescue build (`npm run build && node scripts/build-storm-rescue.mjs --out=dist-j362`): **PASS (`21 files, 6.7 MB`)**, including strict `tsc --noEmit` inside `external/storm-rescue`.
- `tests/stormEngine.test.ts`: **1/1 PASS**.
- `tests/cloth.test.ts`: **39/39 PASS** (updated two header-layout assertions for the new `tear`/`tearSeed` texel `HEAD = 5 → 6`, keeping `expect(row[3]).toBe(0)` intact).
- Full `vitest run --maxWorkers=4 --testTimeout=15000` (`711` files, `7,204` tests): **`708/711` files passed (`7,199/7,204` tests)** initially. The 3 failures were:
  - `tests/stormRescue.test.ts` (`HandGuard`, `SprayBarrier` missing from `docs/`) & `tests/train120OffByDefault.test.ts` (`createHandGuard` found in `external/storm-rescue/src/actors.ts`) — fixed by reverting `actors.ts` and documenting `SprayBarrier` above; both re-verified PASS.
  - `tests/tethered/landing.test.ts` — environment failure (`ERR_UNKNOWN_FILE_EXTENSION` for `.ts` under local Node `v20.20.2`, unrelated to this branch).
- Note on GPU capture above: the proof run captured `Rigging` + `KelvinWakeField` + `ShoreSprayEmitter` while `createHandGuard` was still wired on rescued passengers (never reached in the first `10 s` departing harbour, so visual frames & metrics are unaffected).
- Real-GPU WebGPU proof (`High` & `Phone`, `OFF` & `?next=1`): **0 errors**, **0 `pipeline creation failed`**.
