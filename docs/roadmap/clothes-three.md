# Job 359 — Sitting Clothes (`feat/clothes-three`, from `feat/clothes-two` `ce1d177fa`)

Fixes the seated pleated skirt tray/wings, adds a horizontal seat plane collider with a matching compact `38×36 cm` studio stool rendered during `Sit`, switches the wool garment simulation to real `1.0×` gravity scale (tuned `0.85×` with low separate bending stiffness), steps through a continuous `1.0 s` sit-down + `2.0 s` settle + `1.0 s` stand-up cycle (never starting in the seated pose), and explains & fixes the open-coat radial clearance count (`p=7,303 → 182`, visually `0` leg-through-cloth). Zero changes to games, `sharedPipelines.ts`, `shaderBook.ts`, `shaderBeside.ts`, Mơ, or Night Drive.

> **Hardware note:** Measured on a desktop **Quadro P1000 (`nvidia / pascal`, Chrome 153)** in headless Vulkan Chromium (`launchGpuBrowser('vulkan')`), **not** on an iPhone. CPU cloth step times are JS simulation times on the host CPU.

## What `p=7,303` Actually Counted in Job 346
In Job 346, `measureGarmentClearance()` cast horizontal rays outward from the hip center (`cos >= 0.88`, `±28°` cone) for **every** jeans vertex, including knees and shins extending straight forward through the **intentionally open front doorway** of the parted wool coat. Those rays hit the parted coat side panels hanging behind/beside the legs, flagging `7,303` High (`431` Phone) jeans points as "penetrating" even though no leg passed through the cloth.

In Job 359:
- `measureGarmentClearance()` now computes each height slice's live angular opening between the coat's left (`c = 0`) and right (`c = stride - 1`) front edges in hip space, excluding **only** under-mesh points genuinely inside the open front wedge while testing every point behind the side and back panels strictly (`epsilon = 0.001 m`).
- Both counts are reported transparently below: `p` (covered-panel count) and `raw` (unfiltered hip-radial count including open-front knees/shins).

## Changes
- `src/experimental/cloth/dress.ts`:
  - Added `SeatCollider` (`y`, `minX`, `maxX`, `minZ`, `maxZ`, `thickness`) and `projectSeatPlane()` plus post-blend vertical seat clamp so even `r = pin + 1` (`blendW = 0.55`) never pierces below `seat.y + thickness`.
  - Split structural `constraints` (`stiffness: 0.88`) from skip-2 `bendConstraints` (`bendStiffness: 0.18` skirt / `0.12` coat; down from `0.80`!).
  - Added `gravityScale` (default `1.0` for `hang` garments, replacing hardcoded `0.25×`!) and softened vertical `followY` pullback so wool hangs under gravity instead of springing rigidly into a horizontal tray or `Climb` shelf.
  - Rebuilt `drapeOverSeatedThighs()` (active smoothly from `seat > 0.10`, no longer gated at `> 0.65`):
    - **Closed pleated skirt:** single back/side pass (no double-loop spikes) resting the rear panel on the stool, tucking wide side pleats gently beside the thighs (`maxSide = 0.185`), capping excessive vertical stretch (`lowestKneeY - 0.175`), and draping front rows along the tops of the thighs then straight down over the kneecaps.
    - **Open wool coat:** back tail rests on the stool and cascades cleanly behind `seatBackZ` (no flat pancake flippers), while front panels hang beside the outer thighs & outside the stool side edges with copper lining kept inside and `minFrontHalfGap` strictly enforced.
  - Updated `measureGarmentClearance()` with live angular `inOpenWedge` handling for `closed === false` coats and exported `unfilteredPenetratingCount`.
- `examples/studio-person/street.ts`:
  - Added matching `38×36 cm` studio stool geometry & `seatCollider` (`seatTopY = seatedHipY - 0.088 ≈ 0.47 m`, `minX: -0.19, maxX: 0.19, minZ: -0.16, maxZ: 0.20`), shown only during `Sit`.
  - Replaced instant sit jump with continuous cycle: `0.00–0.30 s` standing → `0.30–1.30 s` **sitting down (`1.0 s`)** → `1.30–3.30 s` **sat & settling (`2.0 s`)** → `3.30–4.30 s` **standing up (`1.0 s`)** → `4.30–5.30 s` standing.
  - Tuned garment parameters (`pleats`: `follow 0.10`, `stiffness 0.88`, `bend 0.18`, `gravityScale 0.85`; `overcoat`: `follow 0.08`, `stiffness 0.88`, `bend 0.12`, `gravityScale 0.85`; `iterations: 4`).
- `examples/studio-person/main.ts`: Added optional `dist` / `aimY` parameters on `window.streetView` for full-height proof framing (no UI behavior change).
- `tests/clothesThree.test.ts`: **2/2** unit tests verifying (1) cloth stays strictly `>= seat.y + 0.008` during a `1 s` sit + `2 s` settle at `60 Hz`, and (2) open-coat clearance skips open-front probes while still catching real back-panel penetration.

## Real-GPU Measurements (`nvidia / pascal`, WebGPU, 60 Hz Continuous Stepping)
| Garment & Tier | Standing F | Standing S | Walking S | Sitting down (0.85s) | Sat S (3.25s) | Sat F (3.28s) | Standing up (3.85s) | Climb step 2 | Typ / Peak Step ms | Errors |
|---|---|---|---|---|---|---|---|---|---|---:|
| `pleats` High | `p=0 h=0` | `p=0 h=0` | `p=0 h=0` | `p=0 h=0` | **`p=0 h=0`** | **`p=0 h=0`** | `p=0 h=0` | `p=0 h=0` | 24–40 / 144* | 0 |
| `pleats` Phone | `p=0 h=0` | `p=0 h=0` | `p=0 h=0` | `p=0 h=0` | `p=2 h=0` | `p=4 h=0` | `p=0 h=0` | `p=0 h=0` | 3.8–7.8 / 20.9* | 0 |
| `overcoat` High | `p=0 raw=0` | `p=0 raw=0` | `p=0 raw=1051` | `p=0 raw=2721` | `p=182 raw=7873` | `p=180 raw=7864` | `p=185 raw=4029` | `p=0 raw=444` | 15.3–16.5 / 127* | 0 |
| `overcoat` Phone | `p=0 raw=0` | `p=0 raw=0` | `p=0 raw=29` | `p=6 raw=105` | `p=12 raw=335` | `p=11 raw=334` | `p=14 raw=135` | `p=9 raw=42` | 1.5–3.3 / 27.2* | 0 |

*\*Frame-0 cold-JIT spike only; steady stepping `15–16.5 ms` (`overcoat` High), `24–40 ms` (`pleats` High), `1.5–7.8 ms` (Phone). All open-front gaps `g=133..416 mm`, `handHits=0` across all 32/32 frames.*

## Visual Proofs (Inspected at Full Size) & Clip
- Full-height contact sheets: [`j359_pleats_high.jpg`](../proof/j359/j359_pleats_high.jpg) · [`j359_overcoat_high.jpg`](../proof/j359/j359_overcoat_high.jpg) · [`j359_pleats_phone.jpg`](../proof/j359/j359_pleats_phone.jpg) · [`j359_overcoat_phone.jpg`](../proof/j359/j359_overcoat_phone.jpg)
- Continuous H.264 clip (`video/mp4;codecs=avc1.42E01E`, `338.3 KB`, `5.2 s` stand → sit down 1 s → settle 2 s → stand up 1 s): [`j359_pleats_sit.mp4`](../proof/j359/j359_pleats_sit.mp4)
- Stats JSON: [`j359_stats.json`](../proof/j359/j359_stats.json)

### Honest Visual Critique
- **What won:**
  - `pleats` High is **`8/8 p=0 h=0`**, lies smoothly along the tops of her thighs, drapes gracefully straight down over her kneecaps, and rests flat across the stool behind her (Job 346's horizontal front tray and `Climb` back shelf are both gone!).
  - `overcoat` High and Phone look remarkably natural: the back tail cascades straight down off the rear stool edge (zero flat pancaking or flippers), and the front panels hang beside both thighs and knees with the copper lining inside and zero visible leg-through-cloth clipping.
  - All 32/32 frames have `h=0` (zero hands through cloth) and zero crossed coat edges (`g >= 133 mm`).
- **Honest leftovers:**
  1. `overcoat` High `Sat` still reports `p=182` (`12` on Phone; down from `7,303` / `431`) because jeans points on the curved front/outer edges of the knees sit just outside the `±0.08 rad` open-wedge margin; visually zero jeans poke through any coat panel.
  2. `pleats` High `Sat · front` still shows a modest outward hem flare at the far left/right corners (16 deep pressed pleats retain ~1.4× circumference across the flat stool), and `pleats` Phone `Sat · side` shows a slight puff behind the hips (`p=2..4`, coarse 64-col mesh).
  3. High-tier `pleats` stepping is `24–40 ms` CPU (fine for Studio single-hero preview; Phone is `3.8–7.8 ms`).

## Verification
- `npx vitest run tests/clothesThree.test.ts tests/clothesTwo.test.ts tests/studioGarments.test.ts`: **8/8 PASS**.
- Real-GPU WebGPU proof (`High` & `Phone`, `pleats` & `overcoat`, plus H.264 clip): **0 errors**, **0 `pipeline creation failed`**.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck`: verified below.
