# Job 48 — Lights Out on the Quadro P1000 (`rc.69` vs `origin/main` `rc.67`)

- **GPU / browser:** Quadro P1000 (Vulkan / ANGLE), headless Chromium, WebGPU, `1280×720` (`high` / `ultra`), `844×390` (`phone`).
- **Baseline:** `origin/main` @ `09e6dbf7` (`9.0.0-rc.67`) vs `origin/wip/rc69` @ `5effced2` (`9.0.0-rc.69`, Curbside `0.101.0`).
- **Fix on `feat/curbside-night-gpu`:** `src/world/headlightShadow.ts` — cone-cull non-frustum-culled `castShadow` `InstancedMesh` batches during `BeamShadowNode.updateBefore` (1 s cached list, generous `CONE_TAN = 1.25`, `CONE_MARGIN = 10 m` + geometry bounding radius, restored in `finally`), initialize `light.shadow.camera.far = reach`, and add an `active` uniform so `shadow.on = false` returns `1` instead of sampling stale depth.

## Sheets
- `j48_main_vs_after.webp` — `origin/main` (`rc.67`) vs `feat/curbside-night-gpu` on `city`, `northpass`, and `northridge` at night (`high`).
- `j48_mission_and_beams.webp` — Lights Out phases (`failing`, `chase`, `restore`, `finale`) and blackout wet-road low/high beams.
- `j48_wall_bleed.webp` — Building wall test (`shadow.on = true` vs `false`): `378,055` pixels differ (`maxDiff 98/255`, `meanDiff 3.26/255`), confirming player beams are occluded by solid walls.
