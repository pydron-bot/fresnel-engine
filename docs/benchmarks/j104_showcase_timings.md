# Job 104 — Showcase Pages P1000 Timings (Measure Only)

Measured untouched branches on Quadro P1000 (Vulkan / ANGLE, headless Chromium WebGPU, `1920×1080`). No branch files were modified.

## `feat/flocks` (`c012f317`, `ERRS []`)

| Tier | Scene | Count | Draws | Frame Med (ms) | Frame P95 (ms) | Est. FPS | HUD Reading |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `high` | Starlings over lake | 60,000 birds | 8 | 3.7 | 5.9 | 270.3 | `288 fps` |
| `high` | Falcon hunt | 60,000 birds | 9 | 3.3 | 6.6 | 303.0 | `404 fps` |
| `high` | Sardines + shark | 36,000 fish | 4 | 3.7 | 7.8 | 270.3 | `318 fps` |
| `ultra` | Starlings over lake | 100,000 birds | 8 | 5.6 | 7.2 | 178.6 | `190 fps` |
| `ultra` | Falcon hunt | 100,000 birds | 9 | 3.0 | 5.0 | 333.3 | `371 fps` |
| `ultra` | Sardines + shark | 60,000 fish | 4 | 5.3 | 34.0 | 188.7 | `189 fps` |

*(Note: `ultra` `sea` had one `34.0 ms` p95 spike during the initial sample window; steady-state HUD stayed around `186–189 fps`. Note that the screenshot-capture HUD reads lower `106–174 fps` only on the single frame stalled by CDP PNG readback.)*

### Full-Size Proof Images (`1920×1080`)

- **High:** [lake](./j104_proof/j104_flocks_high_lake.webp) · [hunt](./j104_proof/j104_flocks_high_hunt.webp) · [sea](./j104_proof/j104_flocks_high_sea.webp)
- **Ultra:** [lake](./j104_proof/j104_flocks_ultra_lake.webp) · [hunt](./j104_proof/j104_flocks_ultra_hunt.webp) · [sea](./j104_proof/j104_flocks_ultra_sea.webp)

### Visual Verdict

Gorgeous on every shot: sweeping dusk starling murmurations reflected cleanly across the reed lake (`8–9 draws`), and a silver sardine bait ball parting cleanly around the lunging shark under volumetric godrays (`4 draws`), running at `180–300+ fps` at `1080p` on a Quadro P1000 with zero console or WebGPU errors.

## Pending Branches (Waiting for `"ready to measure"`)

Checked at `2026-12-27 08:22 UTC`:
- `wip/wow-splats` (`7c1e5707`): *"Scans: the tour of an own scan stays inside its walls; opening again works after a lost device"*
- `wip/wow-planet` (`08aee5f2`): *"Planet: the shader's deserts lie as high as the CPU's, forests the colour of their trees"*
- `wip/wow-fur` (`35957ff8`): *"Fur: a smoke check that doesn't wait for a slow renderer"*
