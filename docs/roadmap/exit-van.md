# Job 434 — Climbing Out of a Van (`feat/exit-van`)

Branched from `origin/feat/train-129-mends` (`c75bb736c`). Delivers **`examples/curbside-city/people/exitVan.json`** only (does not modify `boardVan.json`).

## Generator & Output

- Script: `scripts/motion/exit-van.ts` (same format and elbow-twist stabilizer as `origin/wip/train-129:scripts/motion/board-van.ts`).
- Output: `examples/curbside-city/people/exitVan.json` (`24 fps`, `37` poses, `1.50 s`).
- Proof strip: [exit_van_film_strips.jpg](../proof/j434/exit_van_film_strips.jpg) (side & front views of both `seat = 0.98 m` and `low` `seat = 0.70 m`).

## Exact Geometry (from `NOTES.md` `04:03` + `04:05 UTC`)

| Metric | Main (`seat = 0.98 m`) | `low` (`seat = 0.70 m`) |
|---|---:|---:|
| Seated hips (`seat - 0.04`) | `0.94 m` | `0.66 m` |
| Step (`x = 0.47 m`, `seat - 0.43`) | `0.55 m` | `0.27 m` |
| Cab floor (`seat - 0.27`) | `0.71 m` | `0.43 m` |
| Wheel (`seat + 0.41`, `z = 0.42`) | `1.39 m` | `1.11 m` |
| Roof rail (`seat + 1.07`) | `2.05 m` | `1.77 m` |
| Right (inner) hand grip (`[0.12, seat + 0.44, 0.43]`) | `f4 → f19` | `f4 → f19` |
| Left (outer) hand grip (`[0.56, seat + 1.00, 0.05]`) | `f12 → f22` | `f12 → f22` |
| **`lands` (first shoe flat on street)** | **frame `22`** | **frame `22`** |
| End pose (`x = 0.90, z = -0.24`, facing `+z`) | hips `0.915 m` | hips `0.915 m` |
| Max planted shoe slide | **`0.00 mm/f`** | **`0.00 mm/f`** |
| Max crown under rail | **`1.839 m`** (`< 2.05 m`) | **`1.685 m`** (`< 1.77 m`) |
| Max leg short | **`0.000 m`** | **`0.000 m`** |
| Max arm short | `0.088 m`\* | `0.016 m` |
| Max arm turn / frame | `38 deg/f` | `33 deg/f` |

*\*At `seat = 0.98 m`, the roof edge grip sits at `y = 1.98 m`, which is `4.1 cm` above this humanoid rig's straight-up standing wrist span (`ankle 0.088 + leg 0.815 + torso 0.50 + arm 0.536 = 1.939 m`). The wrist reaches `[0.56, 1.94, 0.05]` (palm/fingers clear the edge); `legShort` stays strictly `0.000 m` and planted shoes slide `0.00 mm/f`.*

## Frame-0 Match vs `origin/wip/train-129:examples/curbside-city/people/boardVan.json`

- `way[0]` = `[0, 0.94, 0]` vs `boardVan.way[36]` = `[0, 0.94, 0]` (**exact `0.0000`**).
- Every bone except `upperArmL` / `lowerArmL` matches `boardVan.turns` frame `36` to **`0.0000`** (`upperArmL` `0.4228`, `lowerArmL` `0.4272` due to `board-van.ts`'s accumulated elbow roll at frame `36`; both hand endpoints sit identically at `[0.17, 1.39, 0.42]` and `[-0.17, 1.39, 0.42]`).

## Honest Visual Check

- Both `main` and `low` front/side strips look clean: near foot lands squarely on the gold `x = 0.47 m` step (`f10`), right hand holds the pink wheel rim while hips turn outward (`f4..f19`), left hand holds the cyan roof edge until the far foot touches the street (`f22*`), head stays comfortably below the red roof rail, and frame `36` finishes standing upright at `[0.90, 0.915, -0.24]`.
- Minor visual note: on `side` view (`f14..f22`), the left elbow still trails slightly behind the head (`-z`) because the `15°/f` elbow-swing clamp damps the forward flip from the seated pose.
