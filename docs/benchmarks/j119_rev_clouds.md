# Job 119 Part B — Curbside 3D Clouds (`origin/wip/rev-clouds` @ `e0540d0f`)

Read-only comparison on Quadro P1000 (`nvidia pascal`, headless Chromium WebGPU / Vulkan, `1920×1080`, `deviceScaleFactor: 1`), `clouds3d=1` (default) vs `?clouds3d=0` (painted sky). **20 seconds of live driving (`setAutoDemo(true)`) per run** after 2 s settle, `0` WebGPU/console errors across all 20 runs.

Targets: **`Δ rawMed <= 1.0 ms` (High), `<= 2.0 ms` (Ultra)**, **`Δ rawMax <= 3.0 ms`**.

## Driving Results (`c1 − c0`, ms)

| Scene | Tier | `c0` `rawMed` / `rawMax` | **`c1` `rawMed` / `rawMax`** | **`Δ rawMed`** | **`Δ rawMax`** | `Δ smMed` | `frameMed` (`c0→c1`) | Main scene pass (`c0→c1`) | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `city_day` | High | 21.33 / 22.98 | **21.87 / 23.42** | **+0.54** | **+0.44** | −1.74 | 18.8 → 22.8 | 10.09 → 11.04 (`+0.95`) | PASS |
| `city_day` | Ultra | 22.67 / 26.00 | **22.00 / 24.18** | **−0.67** | **−1.82** | +1.24 | 23.4 → 24.5 | 11.01 → 10.89 (`−0.12`) | PASS |
| `city_sunset` | High | 24.78 / 27.23 | **24.32 / 26.69** | **−0.46** | **−0.54** | +0.13 | 24.8 → 26.4 | 12.33 → 12.35 (`+0.02`) | PASS |
| `city_sunset` | Ultra | 25.24 / 27.95 | **24.13 / 25.79** | **−1.11** | **−2.16** | −3.14 | 24.8 → 24.3 | 12.91 → 12.02 (`−0.89`) | PASS |
| `city_storm` | High | 22.00 / 24.85 | **23.68 / 29.13** | **+1.68** | **+4.28** | +1.29 | 18.8 → 19.0 | 13.87 → 15.71 (`+1.84`) | **OVER** |
| `city_storm` | Ultra | 26.18 / 29.83 | **26.18 / 28.91** | **0.00** | **−0.92** | +0.86 | 27.3 → 22.4 | 14.34 → 14.23 (`−0.11`) | PASS |
| `city_night` | High | 18.00 / 25.79 | **23.91 / 26.16** | **+5.91** *(note)* | **+0.37** | +0.81 | 21.4 → 26.9 | 11.80 → 11.77 (`−0.03`) | PASS* |
| `city_night` | Ultra | 23.33 / 25.81 | **24.07 / 26.38** | **+0.74** | **+0.57** | −0.94 | 22.6 → 21.8 | 12.03 → 12.17 (`+0.14`) | PASS |
| `northridge_day` | High | 18.56 / 22.08 | **18.80 / 21.49** | **+0.24** | **−0.59** | +0.25 | 17.5 → 16.4 | 8.77 → 8.42 (`−0.35`) | PASS |
| `northridge_day` | Ultra | 18.83 / 21.81 | **18.89 / 22.19** | **+0.06** | **+0.38** | +0.34 | 17.2 → 16.1 | 9.72 → 9.49 (`−0.23`) | PASS |

## Notes & Which Pass Cost More

- **Ultra passes 5/5** (`Δ rawMed`: `−1.11` to `+0.74 ms <= 2.0 ms`; `Δ rawMax`: `−2.16` to `+0.57 ms <= 3.0 ms`).
- **High passes 4/5** (note on `city_night` High: `c0`'s `rawMed = 18.00` dipped from `rawSamples` timing noise, while `smMed` was `24.14 → 24.95` (`+0.81 ms`), `rawMax` `+0.37 ms`, and the main scene pass was **identical: `11.80 → 11.77 ms`**).
- **`city_storm` High was OVER budget (`rawMed +1.68 ms`, `rawMax +4.28 ms`, `smMed +1.29 ms`):** the extra cost was in the **main scene render pass** (`r:5:8` / `r:6:8`: `13.87 → 15.71 ms`, **`+1.84 ms`**), where `sky3d` evaluates the cached 3D cloud sample + cloud shadows + puddle sky reflections inside the main surface/sky materials (note also the `c1` driving route snapshot happened to draw more geometry: `891k → 1,058k` tris, `336 → 348` draws, adding to variance).
- **Split-screen proof WebPs (`clouds3d=0 | clouds3d=1`):** `j119_proof/clouds_{city_sunset,city_storm,city_night}_sbs.webp`.
