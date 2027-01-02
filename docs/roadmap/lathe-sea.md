# Job 429 — Sea Creatures (`feat/lathe-sea-1`)

Three swimming sea species carved from `feat/lathe-drawings-5` (`docs/lathe/`), processed with `scripts/lathe/flat.py` (horizontal tail flukes for dolphin and humpback; shark keeps its vertical crescent tail fin), `scripts/lathe/sea_belly.py` (uniform neutral-pale belly lift without touching dark slate flanks, throat grooves, or pectoral flippers), and `scripts/lathe/pack.py` (`2048` color / `1024` normal & ORM WebP, `Swim` clip preserved).

No game model was replaced. All renders were captured on NVIDIA Quadro P1000 (`vendor: "nvidia", architecture: "pascal", fallback: false`, WebGPU) with `0` console errors.

## Summary

| Species | Spin Flags | Mean Match | Eyes | Tris | Packed GLB | P1000 Bench | Clips |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| `dolphin` | `--straight --level` | `88.22%` | `2` (`z: 1.273 / 1.302`) | `30,384` | `1.56 MB` | `0.5 ms` p50 / `0.6 ms` p95 (`2,308 fps`) | `Swim` |
| `humpback` | `--straight --unturned --level` | `82.55%` | `2` (`z: 1.225 / 1.206`) | `30,384` | `1.62 MB` | `0.5 ms` p50 / `0.6 ms` p95 (`2,113 fps`) | `Swim` |
| `shark` | `--straight --unturned --level` (no `body-normal.png` slanted cut) | `85.32%` | `2` (`z: 1.743 / 1.729`) | `28,800` | `1.42 MB` | `0.5 ms` p50 / `0.6 ms` p95 (`2,190 fps`) | `Swim` |

- **Royal blue backdrops** checked clean (`[24,63,191]`, `[27,69,189]`, `[19,65,195]`) — zero keying loss.
- **`flat.py` horizontal flukes:**
  - `dolphin`: `span=0.24 droop=0.05 thick=0.13 root=0.05` → `0.62 m` wide, `0.07 m` stem, `1,584` tris (`0.13 m` before tail tip).
  - `humpback`: `span=0.33 droop=0.05 thick=0.13 root=0.05` → `4.62 m` wide, `0.50 m` stem, `1,584` tris (`1.71 m` before tail tip).
  - `shark`: skipped `flat.py` (vertical crescent tail fin already in `body.png`).
- **Gutter fill:** `pack.py` bled UV islands across the ~33% black gutters in Bloodlathe's raw albedo and ORM textures, removing the faint dark UV seam lines visible on pre-pack `dolphin`.

## Key Carving Fixes Discovered

1. **Always keep `--level` on long bodies.** Omitting `--level` (`--straight --unturned` alone) caused fit errors of `3.33%` (`dolphin`), `4.80%` (`humpback`), and `1.05%` (`shark`), plus `4` misdetected eyes on `dolphin` and `shark` (`50.6 cm` Z mismatch on `shark`!). Restoring `--level` brought all three to `2` aligned eyes and jumped `humpback` from `79.00% → 82.55%` (removing the mid-back dorsal crease) and `dolphin` from `82.67% → 88.22%`.
2. **`shark` rear-left box cutout root cause:** Even with `--straight --level` (`0.10%` fit error, `87.33%` mean match), `shark` had a `~20 cm` flat vertical step on its rear-left torso (`z = -0.54 → -0.68`). Checking `body.png` confirmed the drawing itself is symmetric (`0°` IoU `0.905`, `180°` IoU `0.869`, side widths `411` vs `410 px`). Running `out/spin` without `body-normal.png` (bypassing `made.blood`'s `second is .Some(twin)` → `solid.within(room)` slanted-view cut pass) eliminated the cutout completely, yielding a smooth, streamlined torso (`0°: 93.89%`, `90°: 95.25%`, `180°: 95.84%`, `270°: 96.15%`).

## Honest Defects Seen in Proofs

### `dolphin` (`docs/proof/j429/dolphin/`)
- **Cleanest of the three** from all 8 angles, overhead, and swimming above water; zero zebra stripes, zero UV seam lines, crisp crescent flukes, aligned eyes.
- **Defects:** In `Belly (below)`, the underside of the rear tail peduncle right before the flukes remains darker charcoal-slate (baked in Bloodlathe's spin texture) and pectoral flipper undersides are dark gray. Slight crease right under the pectoral flipper roots.

### `humpback` (`docs/proof/j429/humpback/`)
- Strong whale silhouette, clear barnacle/tubercle ridge, bright pleated white throat without zebra stripes, scalloped white-underneath flukes, smooth back above water.
- **Defects:** One **thin white phantom twig** sticks out just ahead of each pectoral flipper root (visible in `Mod 45°/90°/135°/225°/270°/315°` and `Top / flukes` — far-side flipper overlap from the `90°`/`270°` silhouettes). A dark charcoal patch sits between the flipper roots on `Belly (below)`.

### `shark` (`docs/proof/j429/shark/`)
- Streamlined symmetric torpedo body from overhead and all swimming phases, crisp dorsal/secondary-dorsal fins, aligned eyes, zero box cutout, zero zebra stripes.
- **Defects:** Because `body-normal.png` was skipped, the very bottom lobe of the vertical caudal tail fin splits slightly into two tiny tips (`Mod 180°` / `Belly (below)`), pectoral fin edges read slightly bumpy/scalloped (`Mod 45°/90°/270°`, `Top / flukes`), and two dark gray blotches remain around the pelvic/anal fin roots on `Belly (below)`.

## Proofs

- `docs/proof/j429/dolphin/dolphin_eight_vs_drawing.jpg`
- `docs/proof/j429/dolphin/dolphin_swim_above_belly.jpg`
- `docs/proof/j429/humpback/humpback_eight_vs_drawing.jpg`
- `docs/proof/j429/humpback/humpback_swim_above_belly.jpg`
- `docs/proof/j429/shark/shark_eight_vs_drawing.jpg`
- `docs/proof/j429/shark/shark_swim_above_belly.jpg`
