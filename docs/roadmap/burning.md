# Burning Sheet (Jobs 306 & 310)

Branch: `feat/burning` (branched from `feat/engine-train-gpu-4` @ `6b64a5320`).

Algorithmic inspiration: [`nk412/burn`](https://github.com/nk412/burn) at commit `402c3caf` (MIT, `"Copyright (c) 2026 Nagarjuna Kumarappan"`). Full license text is recorded under `## Code attributions` in [`ASSETS_CREDITS.md`](../../ASSETS_CREDITS.md). Zero `three.js` vendor files, fonts, images, or page design were copied; all demo artwork is procedural (`examples/features/burning/artwork.ts`). Because everything lives under `src/experimental/burning/`, games that do not import it download **0 extra bytes**.

## Part B removed (Job 310)

The experimental folded-flame-skin switch in `FireVolume` (`src/experimental/fireVolume/`, `examples/features/fire-volume/main.ts`) from Job 306B was **reverted on `feat/burning`** per Job 310 review (it looked like lightning at the candle and thin wires at the hearth; today's `FireVolume` stays untouched). `ASSETS_CREDITS.md` now attributes only `src/experimental/burning/`.

## Second-pass visual fixes (Job 310)

- **Narrow matte black char + crumbling behind the front:** lowered `charLimitShare` from `0.06–0.085` down to `0.022–0.024` (~`5 mm` on a `0.216 m` letter), raised `crumble` from `3.2–7.2` to `10–15`, let cooling burnt cells continue crumbling (`t > 0.05 || D[k] > limit[k]`), darkened `scorchRgb` and `charRgb` (`0.014–0.020`), and moved `charredFactor` to `smoothstep(0.96, 0.52, fuel)` with dead-matte ash roughness.
- **Razor-thin glowing ember rim:** replaced the wide glow band with `smoothstep(0.68, 0.24, fuel) * smoothstep(0.02, 0.20, fuel) * smoothstep(0.22, 0.70, heat)` (`glowColor * 4.2`), broken along the perimeter so only the active burning line glows.
- **Light from the flames alone:** darkened dark-mode studio ambient/key (`0.08 / 0.10`), shortened `fireLight` distance (`4.5 → 2.2 × max(w, h)`) and intensity (`1.45 → 0.62`), and tightened shader fill falloff (`d2 * 380 + 1` with `smoothstep(0.055, 0.0, d2)`) so unburnt areas far from the flames stay dark.
- **Taller, organic curling yellow-orange flames with blue root:** reshaped `createFlameSkinMaterial` with curved swaying tongues tapering cleanly to jagged tips (no vertical streaks), yellow-orange body with dark gaps and restrained blue strictly below `y < 0.11`, semi-sheer lower opacity so the black char and glowing rim stay readable behind the flame, and darker charcoal scraps (`0x110e0c`, soft ember tint `0.75`).

## Measurements (Quadro P1000, Chrome 153, Linux Vulkan)

| Configuration | Frame median / p95 | Worker sim | Grid & buffer | JS heap | Errors |
| --- | --- | --- | --- | --- | --- |
| 720p High (WebGPU, worker) | — | **`1.5 ms`** | `99 × 128` (`169 KB`) | `45 MB` | **`0`** |
| Phone (WebGPU, worker) | **`16.1 / 22.5 ms`** | **`0.5 ms`** | `59 × 76` (`64 KB`) | `43 MB` | **`0`** |
| 720p High (WebGL 2) | visual match | worker | `99 × 128` | — | **`0`** |

### Phone budget (`≤ 3 ms` inside a full game on P1000)

The standalone Phone tier runs at **`~60 fps` (`16.1 ms` median / `22.5 ms` p95)** with **`0.5 ms`** off-main-thread worker sim (`64 KB`). To fit inside a `≤ 3 ms` budget alongside a full 3D game on P1000: cut flame shells `3 → 1–2`, smoke ribbons `2 → 0–1`, disable `castShadow` on the sheet, skip the `16`-scrap pool, and keep the `59 × 76` worker grid.

## Proof sheets (`docs/proof/j310/`, visually inspected)

1. **`j310_burning_strip.jpg` (`79 KB`)** — 6 moments of the paper letter (`t=0.5s 2%`, `2.0s 6%`, `4.0s 13%`, `6.0s 28%`, `9.0s 51%`, `12.0s 70%`): curling yellow-orange flames standing taller than the burning edge, blue strictly at the root, narrow matte black char crumbling cleanly behind the glowing ember filament, falling charred scraps.
2. **`j310_edge_closeup.jpg` (`63 KB`)** — Real close-up of the burning edge at `t = 4.0 s` (`z = 0.21 m`) beside the full frame: jagged curling black-grey char rim, narrow glowing ember edge, blue pyrolysis root at the base.
3. **`j310_presets_and_tiers.jpg` (`73 KB`)** — `Paper` (`10%`), `Cloth` (`17%`), `Dry Leaf` (`41%`), `Cloth Flag (2.0 m)` (`16%` — unburnt far corners genuinely dark), `WebGL 2 High` (`10%`, matching WebGPU High), and `Phone WebGPU` (`16.1 / 22.5 ms`).

*(Prior Job 306 sheets remain under `docs/proof/j306/` only for before/after comparison.)*

## Verification

- `npx vitest run tests/burningSheet.test.ts`
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit`
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json`
