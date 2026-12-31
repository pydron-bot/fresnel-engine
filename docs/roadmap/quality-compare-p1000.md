# Quality Compare Hardware Reference — Quadro P1000 (Job 317, Batch 1)

Branch: `feat/quality-compare-p1000` (from `origin/feat/studio-train-5` @ `abcda27c1`).
Hardware: NVIDIA Quadro P1000, Chrome 153, Linux Vulkan WebGPU (`xvfb-run -a env FRESNEL_GPU=1 node scripts/features-compare.mjs --publish --machine=P1000`).

- **Already hardware-measured on `feat/studio-train-5`:** `15` pages (`open-water`, `fur`, `liquids`, `grass`, `fire-volume`, `clustered-lighting`, `dense-scenery`, `rt-trial`, `deep-surfaces`, `film-camera`, `glass`, `live-light`, `many-shadows`, `portals`, `weathering`).
- **Added in Batch 1 (`0` errors, `18,266,459 B` / `17.42 MiB` total ≤ `25 MiB` limit):** `shadows-gi`, `hyper-foliage`, `foliage-wind`, `materials`, `subsurface`, `sky-day-night`, `weather-wet-streets`, `night-streets`, `evening-street`, `post-optics`.
- **Remaining software-only pages:** `39` (can be captured in follow-up batches within the remaining `~7.5 MiB` budget or by replacing larger unused previews).

## Features Where Two Tiers Look the Same (`same`) Yet Cost Clearly More

| Feature | Tier | Looks Like | CPU (ms) | Prev CPU | Draws | Prev Draws | Mem (MiB) | Prev Mem | Takeaway |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **`evening-street`** | `high` | `medium` | `7.08` | `5.40` (`+31%`) | **`443`** | **`221`** (`2×`) | `49.3` | `42.4` | Biggest draw/CPU saving candidate |
| **`evening-street`** | `ultra` | `high` | `8.37` | `7.08` (`+18%`) | `443` | `443` | `49.3` | `49.3` | Higher cost, same visual |
| **`sky-day-night`** | `ultra` | `high` | `4.91` | `3.42` (`+44%`) | `50` | `43` | **`113.5`** | **`91.4`** (`+22.1`) | Expensive `ultra` bump for no visible gain |
| **`subsurface`** | `ultra` | `high` | `4.79` | `3.81` (`+26%`) | `128` | `121` | **`98.6`** | **`74.5`** (`+24.1`) | Same look, `+24 MiB` VRAM |
| **`subsurface`** | `low` | `phone` | `1.83` | `2.14` | `74` | `84` | **`61.3`** | **`32.8`** (`+28.5`) | Nearly double VRAM on `low` |
| **`materials`** | `ultra` | `high` | `3.30` | `3.37` | `130` | `123` | **`90.9`** | **`66.8`** (`+24.1`) | `+24 MiB` VRAM, same look |
| **`shadows-gi`** | `ultra` | `high` | `3.28` | `2.70` (`+21%`) | `70` | `63` | **`129.0`** | **`107.3`** (`+21.7`) | `+22 MiB` / `+21%` CPU |
| **`post-optics`** | `ultra` | `high` | `6.20` | `5.12` (`+21%`) | `159` | `160` | `98.5` | `94.7` | `+1.1 ms` CPU, same look |
| `materials` | `medium` | `low` | `2.42` | `1.81` | `93` | `77` | `59.5` | `48.8` | `+11 MiB` / `+0.6 ms` |
| `materials` | `low` | `phone` | `1.81` | `3.27` | `77` | `89` | `48.8` | `38.2` | `+10.6 MiB` VRAM |

*(Features where all measured tiers have near-identical cost and look: `hyper-foliage` `medium–ultra`, `foliage-wind` `low–ultra`, `weather-wet-streets` `phone–ultra`, `night-streets` `phone–ultra`.)*
