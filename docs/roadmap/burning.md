# Burning Sheet & Folded Flame Skin (Job 306)

Branch: `feat/burning` (branched from `feat/engine-train-gpu-4` @ `6b64a5320`).

Algorithmic inspiration: [`nk412/burn`](https://github.com/nk412/burn) at commit `402c3caf` (MIT, `"Copyright (c) 2026 Nagarjuna Kumarappan"`). Full license text is recorded under `## Code attributions` in [`ASSETS_CREDITS.md`](../../ASSETS_CREDITS.md). Zero `three.js` vendor files, fonts, images, or page design were copied; all demo artwork is procedural (`examples/features/burning/artwork.ts`). Because everything lives under `src/experimental/burning/` (and `flameSkin` is an opt-in switch in `FireVolume`), games that do not import it download **0 extra bytes**.

## Part A — Scale-free burning sheet (`src/experimental/burning/`)

- **Modules:** `presets.ts`, `burnNoise.ts`, `burnField.ts`, `burnSheet.ts`, `burnWorker.ts`, `burnMaterial.ts`, `burningSheet.ts`, `index.ts`.
- **Feature page:** `examples/features/burning/` (registered in `examples/features/catalog.ts`), supporting WebGPU and WebGL 2 plus Phone tier (`?preset=paper|cloth|dryLeaf`, `?size=letter|poster|flag`, `?tier=phone|high`, `?backend=webgpu|webgl`, `?autoBurn=1`, `?dark=0..1`, `?worker=0|1`).
- **Physics & visuals:**
  - Normalized scale-free combustion field (`T`/`F`/`C`/`S`/`Y`/`D`, crack growth, coarse `PLUME_BLOCK = 4` rising plume, 8 flickering firelight blocks, smoke emission spots) running off the main thread in a Web Worker with transferable ping-pong buffers and a synchronous fallback (guarded so fallback cannot steal `pendingHeat` before `workerReady`).
  - Arbitrary physical sizes (`letter` `0.216 × 0.279 m`, `poster` `0.61 × 0.91 m`, `flag` `2.0 × 1.25 m`) and three presets (`paper`, `cloth`, `dryLeaf`).
  - PBD sheet deformation: limp scorching, drying buckle, curling rim, structural tear, and a 16-mesh detached falling burning scrap pool.
  - TSL material (WebGPU + WebGL 2): `alphaTest: 0.08` holes, yellow→brown→char→soot progression, coat-gloss blister roughness, glowing ember rim, measured flickering `PointLight`, `NormalBlending` folded flame skin shells (`6` High / `3` Phone), and wispy smoke ribbons (`5` High / `2` Phone).

## Part B — Folded flame skin switch in `FireVolume`

- **Files:** `src/experimental/fireVolume/engine/shaders/volumeMarch.ts`, `library/SceneVolumeRenderer.ts`, `library/FireSimulation.ts`, `fireVolume.ts`, `examples/features/fire-volume/main.ts` (`?flameSkin=1`, `?scene=car|candle|torch|hearth`).
- **Zero-overhead packing:** packs the boolean switch in the sign bit of `sootGlow` (`< 0.0`) inside `SceneVolumeRenderer`, avoiding any change to uniform structs, bind-group layouts, or `options.ts` validation. When off (`flameSkin: false`), the path is bit-for-bit identical to before.
- **Shader change:** modulates active hot flame samples (`activeMask = smoothstep(0.32, 0.95, heat) * smoothstep(0.08, 0.35, life)`, gated by `glowPeak`) with a thin glowing shell, domain-warped vertical ribbon folds, dark gaps, and a faint blue pyrolysis root strictly at the burning base.

## Measurements (Quadro P1000, Chrome 153, Linux Vulkan)

| Configuration | Frame median / p95 | Worker sim | Grid & buffer | JS heap | Errors |
| --- | --- | --- | --- | --- | --- |
| Burning Sheet · 720p High (WebGPU, worker) | `23.2 / 45.8 ms` | `1.6 ms` | `99 × 128` (`169 KB`) | `45 MB` | `0` |
| Burning Sheet · Phone (WebGPU, worker) | `16.8 / 24.0 ms` | `0.6 ms` | `59 × 76` (`64 KB`) | `43 MB` | `0` |
| Burning Sheet · 720p High (WebGL 2) | visual match | worker | `99 × 128` | — | `0` |
| `FireVolume` Ultra · `960 × 540` (WebGPU) | `scene` presets | — | `0.06–0.12 m` vox | — | `0` |

### Phone budget (`≤ 3 ms` inside a full game on P1000)

The standalone Phone tier already runs at ~`60 fps` (`16.8 ms` median frame) with only **`0.6 ms`** spent off-thread in the worker. To keep total GPU + main-thread cost inside a `≤ 3 ms` budget alongside a full 3D game on P1000:
1. Cut curved flame shells from `3 → 1–2` (largest fragment overdraw saver).
2. Drop smoke ribbons from `2 → 0–1`.
3. Disable `castShadow` on the sheet mesh and skip the `16`-mesh falling scrap pool.
4. Keep the `59 × 76` (`64 KB`) worker simulation grid unchanged.

## Proof sheets (`docs/proof/j306/`)

1. **`j306_burning_strip.jpg` (`57 KB`)** — 6 moments of the paper letter on WebGPU High 720p (`t=0.5s 2%`, `2.0s 14%`, `4.0s 35%`, `6.0s 57%`, `9.0s 84%`, `12.0s 100%`): upward flame creep, glowing cracked char rim, amber/gold folded flames (no white clip), falling ember scraps, warm firelight on the dark wall, and rising smoke.
2. **`j306_presets_and_tiers.jpg` (`59 KB`)** — `Paper` (`20%`), `Cloth` (`39%`), `Dry Leaf` (`88%`), `Cloth Flag (2.0 m)` (`32%`), `WebGL 2 High` (`23%`, matching WebGPU), and `Phone WebGPU` (`16.8 / 24 ms`).
3. **`j306_fire_volume_skin.jpg` (`67 KB`)** — `TODAY` vs `FOLDED SKIN` at exact same camera and emitter (`candle @ 0.5 m`, `torch @ 2 m`, `hearth @ 6 m`, WebGPU Ultra `960 × 540`, `0` errors):
   - **`hearth @ 6 m`:** crisp folded golden ribbons and darker wispy smoke instead of the cotton-ball look.
   - **`torch @ 2 m`:** sharper vertical flame ribbons and cleaner dark smoke plume.
   - **Honest flaw — `candle @ 0.5 m`:** a faint wide swirling golden-grey mist still fills the `0.5 m` close-up box because `f.y` (heat) stays above `0.32` across the broad plume above the `0.06 m` voxel emitter. Follow-up if keeping `flameSkin` for close-up candles: raise `activeMask`'s heat threshold for small emitters or use a finer candle voxel size. (Note also that the HUD voxel occupancy readout differed between the `TODAY` and `FOLDED SKIN` captures — e.g. `40,080` vs `128,000` on candle — because the two runs reached different sim occupancy at screenshot time.)

## Verification

- `npx vitest run tests/burningSheet.test.ts`: **passed** (`3 × 3 = 9` preset × size combinations, climbs faster upward than sideways, peak firelight `> 0`, no `NaN`).
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit`: **passed**.
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json`: **passed**.
