# Jobs 205 b follow-ups + 207 a + 208 — Proof & Measurements (`feat/mo`)

Executed together before moving Mơ to `pydron-bot/mo-game` (per `wip/tether-notes` `80dde387` / `c05fc08f`).

## Engine mends (separate pure `src/` commits)
- **`bb7b08c8`** — `engine: safe SPFA FlowFieldGrid, OverheadCameraRig, floating TouchControls stick`
  - `src/ai/flowField.ts`: replaced bounded FIFO `Int32Array(n * 2)` queue with circular SPFA ring buffer + `inQueue` flag so weighted soft margins (`cost = 4`) can never overflow or drop reachable cells. Added `distanceAt(x, z)` and `isReachable(x, z)`.
  - `src/core/overheadCamera.ts` (exported from `src/index.ts`): added `OverheadCameraRig` beside `GameCameraRig` with strictly level horizon (`up = (0,1,0)`, `lookAt.x === camera.position.x`), soft velocity lead (`1.75 m`, still when standing), strict room-bounds clamping, zero jump on wave start, `getVisibleBounds()`, and `projectToEdge()` for off-screen markers.
  - `src/ui/touchControls.ts`: added optional `floatingStick?: boolean` mode reusing `followThumb` from `src/input/stick.ts` (default `false`, preserving existing fixed-stick games unchanged).
- **`d487128c`** — `engine: hoist FlowFieldGrid neighbor arrays and avoid modulo in SPFA loop` (`0.2936 -> 0.2765 ms/step` with 10 enemies on `0.5 m` × `44 × 28 m` grid).

## Job 208 — Engine integration map
| Before (`54cfd121`) | After (`feat/mo`) |
| --- | --- |
| Raw `WebGPURenderer` & manual compile | `GamePipeline` (`src/webgpu/game/gamePipeline.ts`: tiers, `prewarm()`, subtle energy-conserving bloom, `skyDither`, `onLost` recovery) |
| Custom touch stick/buttons & key listeners | `TouchControls` (`floatingStick: true`, `HIT`/`DASH`/`HAT`/`GIFT`) + `InputManager` (physical codes, mouse buttons, focus-loss `releaseAll()`) |
| Fixed skewed camera | `OverheadCameraRig` (level horizon, soft `1.75 m` lead, room-clamped, `getVisibleBounds()`, `projectToEdge()`) |
| Custom PRNG (`rng.ts`) | Wraps `SeededRandom` (`src/core/random.ts`) |
| No pathfinding | `FlowFieldGrid` (`0.5 m` coarse grid, rebuilt only when Mơ changes cell) |
| Hand-rolled `localStorage` | `SaveStore` (`src/core/storage.ts`, fresh `mo_night` v1 key) |
| Raw `AudioContext` + beeps | `Mixer` (`sfx`/`music`/`ui` + `-4 dB` limiter), `ProceduralMusicEngine` (quiet pentatonic night bed, `lite` on phone), `suspendWhenHidden`, `getNoiseBuffer` |
| No app shell | `examples/mo/manifest.webmanifest` + generated icons (`180`/`192`/`512`/`maskable-512`) + `fillHomeScreen()`, `drawLaunchImages()`, `installOffline()` |
| Monolithic `examples/mo/lacquer.ts` | Standalone `examples/mo/lacquer/{arrival,textures,pond,index}.ts` (**zero imports from game/rules**, ready to move to `src/`) |

## Start time — BEFORE (`54cfd121`) vs AFTER (`GamePipeline`) on Quadro P1000
| Config | BEFORE cold | BEFORE warm | AFTER cold | AFTER warm | Gate (`≤ 4,000 ms`) |
| --- | ---: | ---: | ---: | ---: | :---: |
| Desktop WebGPU (`1280×720`) | `2,487 ms` | `1,771 ms` | **`2,344 ms`** | **`1,749 ms`** | PASS (faster) |
| Phone WebGPU (`844×390`) | `1,903 ms` | `1,548 ms` | **`1,904 ms`** | **`1,689 ms`** | PASS |
| Desktop WebGL 2 (`1280×720`) | `871 ms` | `492 ms` | **`1,453 ms`** | **`950 ms`** | PASS |
| Phone WebGL 2 (`844×390`) | `760 ms` | `599 ms` | **`1,083 ms`** | **`982 ms`** | PASS |

## Budgets & performance (Quadro P1000, Vulkan WebGPU + WebGL 2)
| Scene | Backend | Draws (`≤ 120`) | Tris (`≤ 180k`) | Mats (`≤ 40`) | Compiled in play | Hero height frac | Frame ms | Errors / Warns |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| Pond (`44 × 28 m`) | WebGPU | `66` | `8,796` | `37` | **`0`** | `0.146–0.150` (~1/6.7) | `17.4 ms` | `0 / 0` |
| Classroom (`40 × 26 m`) | WebGPU | `24` | `7,131` | `37` | **`0`** | `0.162` (~1/6.2) | `16.7 ms` | `0 / 0` |
| 10 Whispers + RC + PS swarm | WebGPU | `86` | `9,262` | `37` | **`0`** | `0.150` | `16.7 ms` | `0 / 0` |
| Phone pond | WebGPU | `62` | `7,777` | `37` | **`0`** | `0.148` | `17.0 ms` | `0 / 0` |
| Phone pond | WebGL 2 | `62` | `7,777` | `37` | **`0`** | `0.146` | `16.9 ms` | `0 / 0` |

## Job 207 a — 300-seed & FlowFieldGrid tests (`tests/moRooms.test.ts`)
- **`10`** handcrafted pond pieces (≥ 8 required), **4–6** joined per night on **`44 × 28 m`**.
- **Gray fight rooms** (`lantern_street`, `giant_kitchen`, `classroom`, `motorbike_river`, `morning_market`): **`40 × 26 m`**, 2–3 pieces each. (`chapel`, `laughing_pavilion`, `mirror_stage` stay `22 × 15 m`.)
- `300 seeds × 6 fight rooms`: **PASS** (`239` distinct pond layouts, minimum solid gap **`3.00 m`** ≥ `2.5 m`, central `12 × 9 m` open court clear, all sampled cells & off-path pickups reachable via `FlowFieldGrid`, exact seed determinism).
- `10-enemy FlowFieldGrid` (`0.5 m` cells, rebuilt only when Mơ changes cell): **`0.2765 ms/step`** (budget `≤ 0.5 ms/step`), `72` rebuilds over 300 ticks, `minMoved = 12.13 m` (0 stuck!).
- Wave spawns **`7–11 m`** from Mơ on reachable cells; off-screen enemies cannot strike (`setViewBounds()` from `OverheadCameraRig.getVisibleBounds()`) and display **gold edge markers**.
- **20-seed balance spot-check (`44 × 28 m` / `40 × 26 m`, zero combat numbers changed):**
  - `0.35s / 40%`: `0/20` won, `0` stuck, `avgRoom=71 s`
  - `0.27s / 65%`: `4/20` won, `0` stuck, `avgWon=416 s (6.9 min)`, `maxWon=448 s (7.5 min)`, `avgKills=209` (≥ 120), `avgBoss=65 s`
  - `0.22s / 85%`: `8/20` won, `0` stuck, `avgWon=442 s (7.4 min)`, `maxWon=536 s (8.9 min)`, `avgKills=222` (≥ 120), `avgRoom=90 s`, `avgBoss=79 s`

## Job 205 b follow-ups verified visually
- `j207a-pond.png` & `j207a-side-by-side.png`: Moon, eggshell clouds, *thủy đình* pavilion + banana fronds, unobstructed pale stone Phát Diệm church + bell tower + cross on grounded dark shore bank, lifted olive-jade lacquer water + stone curb, full-diagonal reveal clearing every corner (`0` leftover yellow blobs), airy painted trees with larger leaves / sky gaps / dark branches, Mơ with thin warm moonlight rim (`toNodeMaterial` + `silhouetteRimFeature`), and all 3 real school enemies (`whispers()`, `rollCall()`, `perfectScore()` from `examples/mo-person/` @ `9ac88e9b`).
- `j207a-reveal.png`: beloved gold-first rubbed-in arrival preserved.
- `j207a-follow-edge.png`: soft follow camera clamped at pond edge with 3 gold screen-edge markers pointing to off-screen enemies.
- `j207a-classroom.png`: strictly level horizon (`x = -10.5`), plain black lacquer floor with thin gold lines.
- `j207a-swarm.png`: 10 Whispers (1 `InstancedMesh` draw) + Roll Call + Perfect Score simultaneously (`86` draws).
- `j207a-phone-webgpu.png` & `j207a-phone-webgl.png`: WebGPU & WebGL 2 parity on sideways phone (`844×390`) with floating-stick `TouchControls`.
- `j207a-gameplay.webm`: recorded phone WebGPU clip.

## Honest remaining limitations (queued for `mo-game` Job 209+)
- `Mirror Girl` is still a gold-rimmed capsule placeholder awaiting the Studio agent's dressed mirror figure and `girl.move()` animations.
- Room piece props (`timber_jetty`, `sunken_wall`, `bridge_pier`) are clean low dark-wood/stone curbs awaiting bespoke painted textures.
- `examples/mo/manifest.webmanifest` + icons + `src/offline/` hooks are ready; standalone `sw.js` generation via `offlineApp()` runs once `mo-game` uses its own standalone `vite.config.ts`.
