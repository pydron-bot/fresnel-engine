# Job 490 — TETHER large-scale dirt (`?dirt=new`) & break shapes (`?breaks=1`)

Two separate commits, both switches **OFF** by default. Sim, net, scores, and hit rules untouched (`tests/tetherEngine.test.ts` green).

- Commit 1 (`?dirt=new`): `0b76e46d4` (`examples/tethered/src/kit/dress.ts`)
- Commit 2 (`?breaks=1`): `2a167ea07` (`examples/tethered/src/client/breakShapes.ts`, `examples/tethered/src/client/render.ts`)

![Job 490 proof sheet](../proof/j490/tether_dirt_breaks_sheet.jpg)

## `?dirt=new` (High tier only; Phone/Low/Medium unchanged; `?next=1` has no macro dirt)

- Seamless periodic 3-octave value noise (`4/8/16` cells/tile, weights `0.60/0.28/0.12`), mipmaps enabled (`generateMipmaps = true`, trilinear).
- Noise stats: legacy `mean 127.40`, `r(1 px) = -0.003`; new `mean 128.10` (**`0.56%`** delta), `r(1 px) = 0.986`, half-value correlation length **`1.125 m` (`9 m` tile) / `3.875 m` (`31 m` tile)** (`1/e`: `1.266 m` / `4.359 m`).
- Rift Crossing concrete wall crop: `mean_luma 79.82 → 81.28` (`+1.83%`), high-freq `|dx| 1.87 → 1.79`.
- **P1000 WebGPU timing (`1280×720`, 3 rounds):** Rift High OFF `10.707 ms` → `?dirt=new` **`10.691 ms`** (**`−0.016 ms`**), `?dirtStrength=1.4` `10.676 ms`; `0` errors on WebGPU & WebGL 2.

## `?breaks=1` (tell shield break from armour break without colour)

- Single instanced batch for up to **4 simultaneous breaks** (`aBreakRgba` per-instance colour & opacity): segmented camera-facing ring (`shield`, `0.62 s`) vs chunky falling plates on both sides (`armour`, `0.82 s`), both `<= 0.85 s`.
- Capped at `72` pieces (Phone) / `144` (High); `0` draws idle / `1` active; interior + `>= 0.8°` crosshair clear; minimum `~2 px` screen size; self-hits skipped; replaces `triggerShield` when combined with `?next=1`.
- **P1000 WebGPU (`1280×720`):** High `?breaks=1` `11.194 ms` (`midMatchPipes = 0`, `0` errors); Phone `?breaks=1` `5.023 ms` (`midMatchPipes = 0`, `0` errors); High `?next=1&breaks=1` `11.262 ms` (`midMatchPipes = 0`, `0` errors).

## Honest notes

- In the automated `smelter` run, `smelter` fell back to the default `Ore Terminal` menu/load transition before settling, so the dirt sheet compares **Rift Crossing** directly.
- In `breaks_phone_breaks_t8.png`, the watched bot had `PLATING 0 / INTEGRITY 63 / CLOAK 15s`, triggering TETHER's existing low-integrity/EMP screen glitch overlay.

## Checks

- **Vitest:** **4/4 files, 27/27 tests passed** (`tests/j490TetherDirtBreaks.test.ts` 10/10, `tetherEngine` 7/7, `tetherArenaWebgpu` 6/6, `tetherTrials` 4/4).
- **Typecheck:** `npm run typecheck` exit 0 across all 3 projects.
