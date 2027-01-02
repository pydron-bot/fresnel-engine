# Job 441 — One More Try at the Doe (`feat/lathe-doe-2`)

**Honest verdict: STOP after one carving — keep the old doe model.** Do **not** run the other three deer heads (`buck`, `elk`, `moose`) through this same 8-view `head.png` carve recipe.

- **Input sheet:** [`docs/lathe/doe/source/head.png`](../lathe/doe/source/head.png) — exact **`2048×1024` (`2:1`)** on solid `#0000e6` (`[0, 0, 230]`), dead-flat horizontal neck cut across all 8 cells (`y = 488`), thick sculpted toy-figure ears joined broadly at the base, wide-open alert `#ff00ff` eye sockets, stale `head-normal.png` removed for the build.
- **`drawings.py` check:** `bad: []`, `mind: []` (zero warnings of any kind).
- **`animal.sh doe look`:** `body: 1.14 %`, `head: 2.70 %`.
- **Single Bloodlathe carve (`animal.sh doe`, `158 s` `spin`, `17 s` `light`, `3 s` `stand`):**
  - `mean match 81.34 %`, `28,800` triangles, `46` bones, `13` clips.
  - `2 eyes; side 3, 31.2 mm at (0.0886, 1.6457, 0.8107); side 7, 31.1 mm at (-0.1183, 1.6454, 0.8137)` (`0.3 mm` Y level diff, `0.1 mm` size diff, `1.48 cm` leftward X shift).
  - `seen.txt`: `note: no ear found on its right`.
- **Proof sheet (Quadro P1000 WebGPU, 8 sides + close-up front / 3/4 / side + input reference):** [doe_v2_sheet.jpg](../proof/j441/doe_v2_sheet.jpg) (`0` shader/app errors, 1 benign `/favicon.ico` 404, `pf = false`).
- **Backups restored cleanly:** original `doe` studio drawings and `out/beast/doe/` restored immediately after copying proof artifacts. Zero game models replaced.

## What Improved vs What Still Failed

- **Improved:**
  - Eyes are now **wide-open, alert, symmetric in size (`31.2 / 31.1 mm`), and dead level (`0.3 mm` Y difference)** — a major jump over Job 432.
  - Upright neck silhouette attaches smoothly above the shoulders.
- **Still failed (why we stop here):**
  1. **Shredded spiky fringes remain** along **both ear rims, the muzzle/nose tip, and the crown** (`CLOSE-UP FRONT`, `CLOSE-UP 3/4`, `CLOSE-UP SIDE`). Even thick sculpted figurine ears shred in `spin`.
  2. **Warped/blocky cheek-neck texture seam** and warmer orange-tawny head tone mismatching the cooler grayish-taupe `body.png` (`CLOSE-UP SIDE`).
  3. **Muzzle skew (`1.48 cm` leftward eye X shift)** remains visible in `CLOSE-UP FRONT`.
  4. `seen.txt` still reports `note: no ear found on its right`.

## Conclusion & Recommendation

Exact `2:1` framing, dead-flat neck cuts, and thicker sculpted ears passed `drawings.py` cleanly (`bad: []`, `mind: []`, `2.70%` mismatch) and fixed eye levelness, **yet Bloodlathe's 8-view `spin` carving still shredded protruding ear rims and narrow muzzle contours.** Stopping here after one carving as instructed. If deer heads are ever revisited, carve an **earless rounded skull** and attach ears as separate `flat.py`-style sheets (matching whale flukes and the shark tail fin), and color-match the head fur tone to `body.png` before projecting.
