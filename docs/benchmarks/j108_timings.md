# Job 108 — Release-Candidate Timings (`origin/wip/pages-land` @ `319d4774`)

Measured read-only on Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU. Nothing was modified on `origin/wip/pages-land`. High & Ultra at `1920×1080`, Phone at `390×844` (`deviceScaleFactor: 1`).

## 1. Storm Rescue (`external/storm-rescue`) — `waterPro=1` vs `waterPro=0`

Matched scene & locked camera (`stage = 'teeth'`, `sea = 0.48`, `rain = 0.18`, `hour = 17.55`, `boat.place({ x: 190, z: 440 }, 0.35)`, chase camera cut immediately to `[188.6–188.7, 4.7, 427.7]`, `governor=0&benchGpu=1`).

| Tier | `waterPro` | `renderScale` | GPU Med (ms) | GPU p95 (ms) | Frame Med (ms) | Frame p95 (ms) | Draws | Tris | Console Errors* |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `high` | **`1` (new FFT)** | 1.0 | **25.91** | 25.93 | 16.7 | 16.8 | 82 | 221,545 | 0* |
| `high` | `0` (plain) | 1.0 | **25.15** | 25.15 | 16.7 | 33.4 | 82 | 221,543 | 0* |
| `ultra` | **`1` (new FFT)** | 0.9 | **28.38** | 28.40 | 16.7 | 33.4 | 89 | 221,548 | 0* |
| `ultra` | `0` (plain) | 0.9 | **29.97** | 30.31 | 16.7 | 33.4 | 109 | 354,663 | 0* |

*\*Each Storm Rescue run logged one expected `404` for `/sw.js` because the standalone Vite benchmark build omits the `offlineApp` service-worker plugin. Zero JS, shader, WebGPU, or asset errors.*

**Recommendation:** **Ship `waterPro=1` live in Storm Rescue.** At identical `1920×1080` High (`renderScale 1.0`, `82` draws, `221.5k` tris), the new FFT water adds only **`+0.76 ms` GPU** (`25.15 → 25.91 ms`) and delivers a dramatic visual upgrade: crisp directional wavelets, realistic troughs/crests catching the low sun, and detailed coastal foam instead of soft blurry swells. On Ultra (`renderScale 0.9`), both modes sit in the same `28–30 ms` GPU range (`pro0` happened to capture `109` draws / `354.7k` tris due to moving gulls/clouds/rain framing). Minor pre-existing visual note in both modes: a thin bright peach horizon haze line sits just under the dusk clouds.

### Storm Rescue Proof Images

- High: [waterPro=1](./j108_proof/j108_sr2_high_pro1.webp) · [waterPro=0](./j108_proof/j108_sr2_high_pro0.webp)
- Ultra: [waterPro=1](./j108_proof/j108_sr2_ultra_pro1.webp) · [waterPro=0](./j108_proof/j108_sr2_ultra_pro0.webp)

---

## 2. Open Water (`examples/features/open-water/`)

All 4 places (`sea`, `boat`, `beach`, `below`) at sunset (`dusk`) and noon (`noon`), plus one storm (`sea`, `dusk`, `sea=storm`). Frame timings are rAF frame delta (`dtMed` / `dtP95`, vsync-quantized to 16.7 ms steps); `gpuTimer` is not enabled by default on this page. **Zero console or page errors across all 27 runs.**

| Tier | Place | Time | Sea | Frame Med (ms) | Frame p95 (ms) | HUD FPS | Draws | Tris | Errors |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `high` | `sea` | `dusk` | place | 16.7 | 16.8 | 60 | 90 | 868,273 | 0 |
| `high` | `sea` | `noon` | place | 16.8 | 33.4 | 38 | 89 | 858,511 | 0 |
| `high` | `boat` | `dusk` | place | 16.7 | 33.3 | 56 | 65 | 875,377 | 0 |
| `high` | `boat` | `noon` | place | 16.7 | 16.8 | 59 | 82 | 920,611 | 0 |
| `high` | `beach` | `dusk` | place | 16.7 | 16.8 | 60 | 66 | 927,954 | 0 |
| `high` | `beach` | `noon` | place | 16.7 | 16.7 | 60 | 65 | 918,792 | 0 |
| `high` | `below` | `dusk` | place | 16.7 | 16.8 | 60 | 61 | 1,045,464 | 0 |
| `high` | `below` | `noon` | place | 16.7 | 16.7 | 60 | 59 | 1,036,294 | 0 |
| `high` | `sea` | `dusk` | **storm** | 16.7 | 16.7 | 60 | 91 | 979,587 | 0 |
| `ultra` | `sea` | `dusk` | place | 16.7 | 33.4 | 41 | 97 | 905,842 | 0 |
| `ultra` | `sea` | `noon` | place | 33.3 | 33.4 | 42 | 88 | 896,670 | 0 |
| `ultra` | `boat` | `dusk` | place | 16.7 | 16.8 | 56 | 68 | 908,356 | 0 |
| `ultra` | `boat` | `noon` | place | 16.7 | 33.4 | 47 | 98 | 1,359,053 | 0 |
| `ultra` | `beach` | `dusk` | place | 16.7 | 16.7 | 60 | 66 | 959,853 | 0 |
| `ultra` | `beach` | `noon` | place | 16.7 | 33.3 | 48 | 64 | 950,635 | 0 |
| `ultra` | `below` | `dusk` | place | 16.7 | 33.4 | 46 | 60 | 1,125,751 | 0 |
| `ultra` | `below` | `noon` | place | 16.7 | 16.7 | 59 | 58 | 1,116,581 | 0 |
| `ultra` | `sea` | `dusk` | **storm** | 16.7 | 16.8 | 60 | 90 | 1,059,894 | 0 |
| `phone` | `sea` | `dusk` | place | 16.7 | 16.8 | 60 | 49 | 240,039 | 0 |
| `phone` | `sea` | `noon` | place | 16.7 | 16.8 | 60 | 48 | 230,893 | 0 |
| `phone` | `boat` | `dusk` | place | 16.7 | 16.8 | 59 | 42 | 185,211 | 0 |
| `phone` | `boat` | `noon` | place | 16.7 | 16.7 | 59 | 36 | 175,225 | 0 |
| `phone` | `beach` | `dusk` | place | 16.7 | 16.8 | 60 | 40 | 216,222 | 0 |
| `phone` | `beach` | `noon` | place | 16.7 | 16.8 | 60 | 38 | 207,050 | 0 |
| `phone` | `below` | `dusk` | place | 16.7 | 16.8 | 60 | 38 | 254,545 | 0 |
| `phone` | `below` | `noon` | place | 16.7 | 16.8 | 60 | 34 | 243,949 | 0 |
| `phone` | `sea` | `dusk` | **storm** | 16.7 | 16.8 | 60 | 50 | 240,053 | 0 |

### Open Water Proof Images

- High (`1920×1080`): [sea dusk](./j108_proof/j108_ow_high_sea_dusk.webp) · [sea noon](./j108_proof/j108_ow_high_sea_noon.webp) · [boat noon](./j108_proof/j108_ow_high_boat_noon.webp) · [beach noon](./j108_proof/j108_ow_high_beach_noon.webp) · [below noon](./j108_proof/j108_ow_high_below_noon.webp) · [storm](./j108_proof/j108_ow_high_storm.webp)
- Phone (`390×844`): [sea dusk](./j108_proof/j108_ow_phone_sea_dusk.webp)

---

## 3. Feature Pages (`ground-tracks`, `lens-light`, `buildings`, `fur` phone)

`fur` High & Ultra were already measured in Job 107 (`wip/wow-fur` @ `72ad640c`, now merged into `wip/pages-land`). **Zero console or page errors across all 10 runs.**

| Page | Tier | Resolution | Frame Med (ms) | Frame p95 (ms) | Draws | Tris | Notes | Errors |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| `ground-tracks` | `high` | `1920×1080` | **16.7** | 16.8 | 58 | 159,422 | Hollow/culled tire side-walls on buggy wheels | 0 |
| `ground-tracks` | `ultra` | `1920×1080` | **16.7** | 16.8 | 88 | 280,848 | — | 0 |
| `ground-tracks` | `phone` | `390×844` | **16.7** | 16.7 | 40 | 79,455 | — | 0 |
| `lens-light` | `high` | `1920×1080` | **16.7** | 16.8 | 58 | 107,968 | Crisp lighthouse flare & low-sun sea haze | 0 |
| `lens-light` | `ultra` | `1920×1080` | **16.7** | 16.7 | 60 | 107,970 | — | 0 |
| `lens-light` | `phone` | `390×844` | **16.7** | 16.7 | 34 | 42,454 | — | 0 |
| `buildings` | `high` | `1920×1080` | **16.7** | 16.8 | 27 | 58,842 | Harbour town dusk (default) | 0 |
| `buildings` | `ultra` | `1920×1080` | **16.7** | 16.8 | 27 | 58,842 | HUD displays `High` (`page.ts` splits phone vs non-phone) | 0 |
| `buildings` | `phone` | `390×844` | **16.7** | 16.8 | 18 | 58,109 | — | 0 |
| `fur` | `phone` | `390×844` | **16.7** | 16.7 | 20 | 217,069 | `8,500` strands, clean portrait framing | 0 |

### Feature Page Proof Images

- [ground-tracks high](./j108_proof/j108_ground-tracks_high.webp) (note: crisp snow ruts/boot prints, **and** missing/culled tire side-walls on the buggy wheels)
- [lens-light high](./j108_proof/j108_lens-light_high.webp)
- [buildings high](./j108_proof/j108_buildings_high.webp)
- [fur phone](./j108_proof/j108_fur_phone.webp)

### Console Errors Summary

- `open-water` (27 runs): **0** errors.
- `ground-tracks` (3 runs): **0** errors.
- `lens-light` (3 runs): **0** errors.
- `buildings` (3 runs): **0** errors.
- `fur` phone (1 run): **0** errors.
- `storm-rescue` (4 runs): **0** runtime/shader/asset errors (only 1 expected `/sw.js` `404` per run from omitting the `offlineApp` plugin in the standalone test build).
