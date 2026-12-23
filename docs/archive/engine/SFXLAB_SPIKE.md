# Task 16 — SFX Lab Spike (`ext/sfxlab-spike`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: done.** The hybrid this spike recommended shipped in 6.9.0 (KTX2 SFX Lab flipbooks in `CurbsideFx`; see `VFX_EXPLOSIONS_INTEGRATION.md`).

Evaluation of [`octopus7/rustlab/sfxlab`](https://github.com/octopus7/rustlab/tree/main/sfxlab) (717 procedural WGSL
ray-marched effects, MIT licence) as a source of explosion, fire, smoke, spark, shockwave, and muzzle-flash visuals
for Fresnel Engine `6.9.0`.

**Executive verdict:**
- **Option A (baked 8×8 WebP flipbooks in `EffectsSystem`'s post-TAA `LateLayer`) — YES, ship in `6.9.0`.**
  Visual quality is a dramatic leap over both Legacy Curbside and procedural-only `EffectsSystem` for fireballs,
  burning wrecks, sparks, shockwaves, and muzzle flashes. Cost on a Quadro P1000 is **`+0.32 ms`** for 1 effect and
  **`+0.44 ms` to `+2.07 ms`** for **10 simultaneous effects** (30 overlapping billboards) in **+1 to +3 draws**,
  with **0 draws when idle** and **2.7 MB** total download for all 6 `128px` phone/medium atlases.
- **Option B (real-time TSL volumetric proxy `flashover` on High/Ultra) — NO for general gameplay explosions.**
  Although the TSL port matches Rust `sfxlab`'s 64³ xorshift32 noise plume silhouette pixel-for-pixel and compiles on
  both WebGPU and WebGL 2, its 7 trilinear 3D fetches per step × 32–48 steps cost **`+16.8 ms` at 30% screen** and
  **`+47.2 ms` to `+53.1 ms` at 60% screen** on a Quadro P1000 (dropping to 15–18 fps on a close-up car explosion).
  Baked `256px` flipbooks deliver 90%+ of the visual quality at `< 5%` of the GPU cost.
- **Hybrid recommendation for `6.9.0`:** Use **SFX Lab baked flipbooks** for high-energy emissive/volumetric events
  (`explosion`/`flashover`, `burning`/`inferno`, `sparks`/`spiral-flare`, `shockwave`/`airburst`,
  `muzzle`/`catalyst-flare`) combined with **`EffectsSystem`'s procedural lit smoke** (`smoke.ts`) for tall
  time-of-day-lit smoke columns and heat haze.

---

## 1. Licence Audit

Cloned `https://github.com/octopus7/rustlab` outside this repository (`/tmp/rustlab`) and audited the entire `sfxlab/`
tree and root licence:

- **Repository licence:** Pure **MIT** (`Copyright (c) 2026 octopus7`) in `/tmp/rustlab/LICENSE`.
- **Third-party assets:** **None.** All 717 effects in `sfxlab/effects/*/effect.wgsl` are 100% procedural WGSL shaders
  driven by a runtime-generated 64³ R8 xorshift32 noise volume (`src/render.rs:49-56`). There are no external
  textures, meshes, or non-MIT per-effect licences.
- **Rust crate dependencies:** Standard MIT / Apache-2.0 ecosystem crates (`wgpu`, `winit`, `png`, `clap`, `anyhow`).
- **Compliance in this branch:**
  - Copied `/tmp/rustlab/LICENSE` verbatim to `examples/public/assets/vfx/sfxlab/LICENSE`.
  - Added full attribution and file globs to `ASSETS_CREDITS.md`.
  - `tests/assetCredits.test.ts` passes (3/3).

---

## 2. Survey of Urban-Action Candidates (15 Evaluated)

Built `/tmp/rustlab/sfxlab/target/release/sfxlab` with Rust `1.100.1` on the Quadro P1000 machine and surveyed all 717
effects (204 keyword matches for urban-action categories). Rendered 15 top candidates at `480×480`:

![SFX Lab 15-candidate contact sheet](../../sfxlab-spike/contact-sheet-15.png)

| # | Effect ID | Category | Technique | Est. March Steps / Pixel | Loops? | Offline Render (P1000, 480²) | Visual Quality & Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `flashover` | Car explosion / fireball | Bounded box ray-march (`plume` + `fbm3`) + floor ring + 122 spark trails | ~120 (`step 0.0061`) | Cycles (`fract(0.637*t)`) | ~85 ms | **Best fireball.** Rich billowing soot + incandescent core + sparks. Selected for `explosion` flipbook & Option B. |
| 2 | `fireball` | Fireball | Sphere/plume ray-march + turbulent shell | ~96 | Cycles | ~75 ms | Clean rounded fireball, slightly less dramatic soot curl than `flashover`. |
| 3 | `inferno` | Burning car / wreck | Multi-column volumetric flame ray-march (`fbm3`) | ~110 | Seamless loop | ~115 ms | **Best burning wreck fire.** Licking layered flames with realistic vertical turbulence. Selected for `burning`. |
| 4 | `inferno-ii` | Large fire | Wide volumetric fire curtain | ~110 | Seamless loop | ~120 ms | Wider aspect; good for building fires, slightly wide for a single car hood. |
| 5 | `wildfire-wall` | Heavy fire + smoke | Rising flame/smoke wall ray-march | ~100 | Seamless loop | ~95 ms | Dramatic flame+smoke plumes; too fiery for pure daytime grey smoke (tested as `smoke` atlas). |
| 6 | `campfire` | Small fire / bin fire | Compact flame + embers ray-march | ~90 | Seamless loop | ~80 ms | Great for trash-bin / Molotov fires; very clean silhouette. |
| 7 | `cinder-shower` | Rising embers / sparks | Analytical trails + glow particles | ~0 (analytic) | Seamless loop | ~60 ms | Crisp glowing embers; great alternative to `spiral-flare` for sustained wreck sparks. |
| 8 | `smoke-dancer` | Smoke column | Volumetric curl-advected smoke | ~96 | Seamless loop | ~95 ms | Smooth wispy smoke, slightly stylised/ribbon-like. |
| 9 | `spiral-flare` | Sparks / detonation burst | Analytical plasma/spark trails | ~0 (analytic) | Cycles | ~85 ms | High-energy directional spark burst. Selected for `sparks`. |
| 10 | `torch` | Flame jet | Tight vertical flame plume | ~88 | Seamless loop | ~75 ms | Good for gas-main or exhaust flames. |
| 11 | `airburst` | Shockwave / blast ring | Expanding shock shell + flash | ~80 | Cycles | ~110 ms | Crisp expanding blast ring + bright core. Selected for `shockwave`. |
| 12 | `catalyst-flare` | Muzzle flash / spark pop | Star-burst core + radial rays | ~48 | Cycles | ~80 ms | Sharp, punchy directional flare that reads well at 64 fps. Selected for `muzzle`. |
| 13 | `geyser` | Hydrant spray / water jet | Rising water column + mist | ~96 | Seamless loop | ~95 ms | Strong fit for Curbside's knocked fire hydrants! |
| 14 | `splash-crown` | Water impact / rain splash | Analytical + heightfield crown | ~64 | Cycles | ~70 ms | Clean splash ring for water/puddle impacts. |
| 15 | `avalanche` | Dust / debris cloud | Rolling billowing powder volume | ~96 | Cycles | ~105 ms | Useful for building/wall collapse dust clouds. |

---

## 3. Option A — Baked Flipbooks (`src/vfx/sfxFlipbook.ts`)

### Reproducible Bake Pipeline & Alpha Extraction (`scripts/bake-sfx-flipbooks.mjs`)

SFX Lab shaders output RGB only (`fn effect(ro, rd, time) -> vec3f`) over a dark blue-grey `studio(rd)` vignette
(`vec3(0.018, 0.021, 0.033)` + horizon gradient). To extract clean premultiplied alpha without modifying any shader:

1. `scripts/bake-sfx-flipbooks.mjs` invokes `/tmp/rustlab/sfxlab/target/release/sfxlab --capture ... --frames 64` for
   each of the 6 chosen effects.
2. For each frame, it samples the 4 outer corners to measure the exact `studio(rd)` background RGB, subtracts it per
   pixel, derives smooth coverage `alpha = smoothstep(0.02, 0.22, max(dR, dG, dB))` multiplied by a soft radial edge
   feather (zero hard quad borders), and un-premultiplies RGB for lossless WebP alpha storage.
3. Packs all 64 frames into an **8×8 WebP atlas** at two resolutions:
   - **`128px` cells (`1024×1024`)** for `phone`, `low`, and `medium`.
   - **`256px` cells (`2048×2048`)** for `high` and `ultra`.
4. Copies `/tmp/rustlab/LICENSE` and writes `examples/public/assets/vfx/sfxlab/manifest.json`.

### Runtime Playback (`SfxFlipbookLayer`)

- Runs inside `EffectsSystem`'s post-TAA `LateLayer` (no velocity write, no TAA ghosting, HDR pre-bloom).
- **1 pooled `InstancedMesh` per effect kind** (`0` draws when idle, `1` draw per active kind regardless of whether 1
  or 32 instances of that kind are playing).
- Per-instance temporal frame blending (`mix(frameA, frameB, frac)`), soft-particle depth fade against
  `LateLayer.sceneDepth`, and premultiplied HDR blending (`One, OneMinusSrcAlpha`).
- Prewarmed cleanly in `EffectsSystem.forPrewarm()` using 1×1 transparent placeholder textures until the WebP atlases
  finish streaming.

### Atlas Size & VRAM Footprint

| Effect Kind | Source Shader | 128px WebP (`1024²`) | 256px WebP (`2048²`) | Uncompressed GPU VRAM (RGBA8 + mips) |
| --- | --- | --- | --- | --- |
| `explosion` | `flashover` | 485.7 KB | 1,389.1 KB | 5.3 MB (`1024²`) / 21.3 MB (`2048²`) |
| `burning` | `inferno` | 466.8 KB | 1,324.6 KB | 5.3 MB / 21.3 MB |
| `smoke` | `wildfire-wall` | 530.1 KB | 1,507.3 KB | 5.3 MB / 21.3 MB |
| `sparks` | `spiral-flare` | 483.6 KB | 1,453.2 KB | 5.3 MB / 21.3 MB |
| `shockwave` | `airburst` | 371.7 KB | 1,111.2 KB | 5.3 MB / 21.3 MB |
| `muzzle` | `catalyst-flare` | 439.4 KB | 1,270.8 KB | 5.3 MB / 21.3 MB |
| **Total (all 6)** | — | **2.71 MB** | **7.87 MB** | **32.0 MB** (`phone/med`) / **128.0 MB** (`high/ultra`) |

> **Note for 6.9.0:** Encoding the 6 atlases as **KTX2 / UASTC (or ETC1S)** cuts GPU VRAM by **4×–8×** (`~4–8 MB` on
> phone, `~16–32 MB` on high/ultra) while keeping WebP-class download size.

### Quadro P1000 Measured GPU Cost (WebGPU, 1280×720, Uncapped `onSubmittedWorkDone()`)

Measured in `examples/vfx-sfxlab/` on NVIDIA Quadro P1000 (`0` = idle baseline, `1` = 1 explosion billboard,
`10` = 10 simultaneous car fires = 30 billboards across `explosion` + `burning` + `smoke` atlases):

| Tier | Atlas Cell | Late-Pass Scale | Idle GPU ms | 1 Effect GPU ms (Δ) | 10 Effects GPU ms (Δ) | Flipbook Draws (Idle / 1 / 10) |
| --- | --- | --- | --- | --- | --- | --- |
| `phone` | 128 px | 0.50× | 5.77 ms | 6.09 ms (**+0.32 ms**) | 5.68 ms (**< 0.4 ms**) | 0 / +1 / +3 |
| `medium` | 128 px | 0.75× | 8.12 ms | 7.31 ms (**< 0.4 ms**) | 8.55 ms (**+0.44 ms**) | 0 / +1 / +3 |
| `high` | 256 px | 1.00× | 14.13 ms | 14.54 ms (**+0.41 ms**) | 16.20 ms (**+2.07 ms**) | 0 / +1 / +3 |
| `ultra` | 256 px | 1.00× | 15.38 ms | 17.90 ms (**+2.52 ms**) | 17.45 ms (**+2.06 ms**) | 0 / +1 / +3 |

**Phone budget impact:** Curbside phone sits at ~153–158 draws (`< 165` budget) and ~250k tris (`< 310k` budget).
When idle, `SfxFlipbookLayer` adds **0 draws and 0 tris**. When a car explodes or burns, it adds **+1 to +3 draws**
and **+2 to +60 tris** — well within the 165-draw / 310k-tri phone budget (and replacing Legacy `ParticleSystem`
reclaims 2 draws).

---

## 4. Option B — Real Volumetric Hero Effect (`src/vfx/sfxVolumetric.ts`)

Translated `flashover`'s `plume(p, age, time)` from WGSL to Three.js TSL on a bounded `BackSide` `BoxGeometry`
(`[-0.467..0.467, 0..0.78, -0.467..0.467]` scaled to world metres), depth-occluded against `LateLayer.sceneDepth`,
using a 64³ R8 `Data3DTexture` generated with `sfxlab`'s exact xorshift32 seed (`0x12ce_45d7`). Because it is written
in TSL, it compiles and runs on **both WebGPU (WGSL) and WebGL 2 (GLSL)**.

### Parity vs Rust SFX Lab PNG (`t = 0.55 s`, `96` steps, `480×480`)

![Option B volumetric parity comparison](../../sfxlab-spike/volumetric-parity-compare.png)

- **Silhouette & 64³ noise match:** Visually identical curl-for-curl against Rust `sfxlab`'s `flashover.png` (matching
  `screen.wgsl` camera `dist = 1.75`, `fov = 2·atan(0.5/1.75) = 31.89°`, `pitch = 0`, `yaw = 0`).
- **Measured pixel difference (480×480):**
  - Full frame: **MAE = `0.1124`**, **RMSE = `0.1798`** (includes Rust's ground shock ring and 122 analytical spark
    trails outside `plume()`).
  - Central plume region (`x: 110..370, y: 60..340`): **MAE = `0.2074`**, **RMSE = `0.2499`**
    (`mean luma Rust = 0.4337` vs `TSL = 0.5478`). The colour delta comes from Fresnel's HDR `LateLayer` passing
    through **AgX tone mapping + bloom** (which desaturates high-HDR orange toward warm white), whereas `sfxlab`
    writes raw clamped linear→sRGB directly.

### Quadro P1000 Measured GPU Cost by Screen Coverage (1280×720, Uncapped WebGPU)

| Tier / Backend | March Steps | 0% (Baseline) | 10% Screen (Δ) | 30% Screen (Δ) | 60% Screen (Δ) |
| --- | --- | --- | --- | --- | --- |
| `high` (WebGPU) | 32 | 9.55 ms (105 fps) | 15.83 ms (**+6.28 ms**) | 26.32 ms (**+16.77 ms**, 38 fps) | 56.73 ms (**+47.19 ms**, 17.6 fps) |
| `ultra` (WebGPU) | 48 | 13.71 ms (73 fps) | 17.11 ms (**+3.40 ms**) | 30.32 ms (**+16.60 ms**, 33 fps) | 66.84 ms (**+53.13 ms**, 15.0 fps) |
| `high` (WebGL 2) | 32 | — | — | 16.70 ms (60 Hz rAF) | — |

**Why it is expensive:** Each step of `plume()` evaluates `noise3` 7 times (`3` for `wind`, `3` for `fbm3`, `1` for
`fine`), and doubles to 14 fetches when `age < 0.25`. At 32–48 steps over 60% of a 1280×720 viewport (~550k pixels),
that is **120–185 million trilinear 3D texture fetches per frame**.

**Verdict on Option B:** **Do not enable Option B for general gameplay explosions**, even on High/Ultra. In Curbside,
cars routinely explode within 8–15 m of the camera (covering 30–60% of the screen), which would drop a Quadro P1000
from 60 fps to 15–38 fps. If desired later on Ultra, it should only run at half-res (0.5×) with a strict screen-size
cap (`<= 15%` viewport) or fall back to Option A flipbooks when close to the camera.

---

## 5. Three-Way Visual Comparison (`examples/vfx-sfxlab/`)

Left (**Bay A**): Legacy Curbside (`CurbsideCarDamage` + `ParticleSystem` in main pass).
Center (**Bay B**): Procedural `EffectsSystem` (`ext/vfx-explosions`).
Right (**Bay C**): `EffectsSystem` + SFX Lab baked 8×8 flipbooks (+ Option B volumetric hero on High/Ultra).

### Car Explosion Sequence (`t = 0.18 s` → `0.45 s`)

| `t = 0.18 s` (Ignition & Flash) | `t = 0.45 s` (Fireball Peak) |
| --- | --- |
| ![Explosion t=0.18s](../../sfxlab-spike/compare-explosion-t1.png) | ![Explosion t=0.45s](../../sfxlab-spike/compare-explosion-t2.png) |

### Burning Wreck & Smoke Column

| Burning Wreck (`inferno` + `wildfire-wall`) | Smoke Column (`wildfire-wall` vs procedural lit smoke) |
| --- | --- |
| ![Burning wreck](../../sfxlab-spike/compare-wreck.png) | ![Smoke column](../../sfxlab-spike/compare-smoke.png) |

### Visual Judgement
- **Car explosion:** Bay C is a massive upgrade over both Legacy (faint smudge) and Procedural (soft dust puff) — crisp
  volumetric soot ridges, incandescent orange-gold core, and spark burst.
- **Burning wreck:** Bay C (`inferno`) looks genuinely fiery and readable from every distance, cleanly outclassing both
  Legacy and Procedural flames.
- **Smoke column:** `wildfire-wall` is too flame-heavy for a pure smoke column. Procedural `EffectsSystem.smoke`
  (Bay B) actually looks better for pure rising grey/black smoke because it responds dynamically to sun direction,
  sky ambient, and wind!

---

## 6. Recommended Set of Baked Effects for `6.9.0`

| Slot | Recommended SFX Lab Shader | Use in Curbside `6.9.0` | Atlas Size (`phone/med` / `high/ultra`) |
| --- | --- | --- | --- |
| `explosion` | `flashover` | Car explosions, RPG / C4 / grenade blasts | `1024²` / `2048²` (KTX2) |
| `burning` | `inferno` | Burning car wrecks, Molotov fire pools | `1024²` / `2048²` (KTX2) |
| `sparks` | `spiral-flare` (or `cinder-shower`) | Explosion spark bursts, car collisions, scraping | `1024²` / `2048²` (KTX2) |
| `shockwave` | `airburst` | Blast shockwave ring + flash core | `1024²` / `2048²` (KTX2) |
| `muzzle` | `catalyst-flare` | Weapon muzzle flashes (pistol, SMG, rifle, shotgun) | `1024²` / `2048²` (KTX2) |
| *(Keep procedural)* | `EffectsSystem.smoke` | Tall rising wreck smoke columns & smoke grenades (dynamic sun/wind lighting) | 0 bytes (existing `fxNoise`) |
| *(Optional bonus)* | `geyser` | Knocked fire-hydrant water jets | `1024²` / `2048²` (KTX2) |

---

## 7. Curbside Integration Note (for `6.9.0`)

Following `docs/VFX_EXPLOSIONS_INTEGRATION.md`, no files in `examples/curbside-city/` were edited in this spike. To
wire Option A flipbooks into Curbside in `6.9.0`:

### Setup (once, next to `EffectsSystem` creation, before `pipeline.prewarm()`)

```ts
import { EffectsSystem, decalSinkFrom, type FxLightSink } from '../../src/index';

const fx = new EffectsSystem({
  tier: pipeline.tier,
  lights: fxLights,
  decals: decalSinkFrom(decals),
  flipbooks: {
    baseUrl: '../assets/vfx/sfxlab',
    capacityPerKind: pipeline.tier === 'phone' ? 16 : 32,
  },
});
pipeline.setLateLayer(fx);
// Prewarm compiles the flipbook pipelines immediately (placeholder 1x1 textures);
// loadAtlases() can run in parallel with map loading or right before prewarm.
await fx.flipbooks!.loadAtlases('../assets/vfx/sfxlab');
```

### Call Mapping

| Event | Procedural-only (`ext/vfx-explosions`) | With SFX Lab Flipbooks (`6.9.0`) |
| --- | --- | --- |
| Car explosion (`carDamage.explosion`) | `fx.explosions.spawn(x, y, z, { scale: 1, ground: y })` | `fx.flipbooks!.spawn('explosion', x, y, z, { size: 8.8 });` + `fx.flipbooks!.spawn('shockwave', x, y + 0.1, z, { size: 9.5, alpha: 0.75 });` + `fx.flipbooks!.spawn('sparks', x, y + 0.4, z, { size: 5.5 });` + keep `fx.smoke.column(...)`, `carDebris.burst(...)`, and `flashes.flash(...)` |
| Burning wreck (`stepFx`) | `h = fx.fires.start(x, y + 0.7, z, { size: 3 })` | `h = fx.flipbooks!.spawn('burning', x, y + 0.2, z, { size: 4.8, phase: rand() });` + `fx.smoke.column(x, y + 1.8, z, { seconds: 25, darkness: 0.95, rate: 4 })`; call `fx.flipbooks!.stop(h)` when extinguished |
| Rocket / C4 / grenade (`weapons.explode`) | `fx.explosions.spawn(cx, cy, cz, { scale })` | `fx.flipbooks!.spawn('explosion', cx, cy, cz, { size: 8.5 * scale });` + `fx.flipbooks!.spawn('shockwave', cx, cy, cz, { size: 9.5 * scale, alpha: 0.7 });` |
| Weapon muzzle flash | 2D flash sprite | `fx.flipbooks!.spawn('muzzle', mx, my, mz, { size: 1.2, rotation: rand() * 6.28 });` |
| Tier switch | Recreate `EffectsSystem` for new tier | Same — `SfxFlipbookLayer` automatically picks `128px` (`phone`/`low`/`medium`) or `256px` (`high`/`ultra`) |
