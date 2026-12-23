# Quadro P1000 Real-GPU Re-Test — Fresnel Engine `6.10.0` (`b24b665`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Hardware & environment:** NVIDIA Quadro P1000 (Pascal, Vulkan via ANGLE), Chromium under `xvfb-run` at `1280×720`, `dist-demo/` built from `origin/main` (`6.10.0`, `b24b665`). Both **WebGPU** and **WebGL 2** backends tested.

---

## (a) Cost of the `6.9.0` Effects (`CurbsideFx` + Active Ragdolls)

Measured on `city` in chase view (1.4 s windows after each trigger):

| Backend | Tier | Scenario | Avg ms | p50 ms | p95 ms | FPS | Draws | Tris |
|---|---|---|---:|---:|---:|---:|---:|---:|
| WebGPU | `phone` | Idle baseline | 16.51 | 16.7 | 16.8 | 60.6 | 100 | 200k |
| WebGPU | `phone` | 1 car explosion | 16.67 | 16.7 | 16.7 | 60.0 | 103 | 203k |
| WebGPU | `phone` | Chain of 3 explosions | 16.70 | 16.7 | 16.8 | 59.9 | 110 | 216k |
| WebGPU | `phone` | Burning wreck at night (`22:30`) | 16.52 | 16.7 | 16.7 | 60.5 | 115 | 261k |
| WebGPU | `phone` | Grenade among 16 people | 16.52 | 16.7 | 16.7 | 60.5 | 107 | 229k |
| WebGPU | `high` | Idle baseline | 23.89 | 16.7 | 33.4 | 41.9 | 293 | 1,094k |
| WebGPU | `high` | 1 car explosion | 25.76 | 33.3 | 33.4 | 38.8 | 298 | 1,106k |
| WebGPU | `high` | Chain of 3 explosions | 26.73 | 33.3 | 33.4 | 37.4 | 306 | 1,145k |
| WebGPU | `high` | Burning wreck at night (`22:30`) | 25.29 | 33.2 | 33.4 | 39.5 | 314 | 1,237k |
| WebGPU | `high` | Grenade among 16 people | 24.29 | 16.7 | 33.4 | 41.2 | 304 | 1,162k |
| WebGL 2 | `phone` | Idle baseline | 16.52 | 16.7 | 16.7 | 60.5 | 100 | 200k |
| WebGL 2 | `phone` | 1 car explosion | 16.70 | 16.7 | 16.7 | 59.9 | 102 | 205k |
| WebGL 2 | `phone` | Chain of 3 explosions | 16.72 | 16.7 | 16.8 | 59.8 | 108 | 217k |
| WebGL 2 | `phone` | Burning wreck at night (`22:30`) | 16.51 | 16.7 | 16.7 | 60.6 | 113 | 258k |
| WebGL 2 | `phone` | Grenade among 16 people | 16.51 | 16.7 | 16.7 | 60.6 | 104 | 222k |
| WebGL 2 | `high` | Idle baseline | 27.56 | 33.3 | 33.4 | 36.3 | 293 | 1,093k |
| WebGL 2 | `high` | 1 car explosion | 28.33 | 33.3 | 33.4 | 35.3 | 297 | 1,103k |
| WebGL 2 | `high` | Chain of 3 explosions | 32.94 | 33.3 | 49.9 | 30.4 | 305 | 1,141k |
| WebGL 2 | `high` | Burning wreck at night (`22:30`) | 29.51 | 33.3 | 50.0 | 33.9 | 313 | 1,231k |
| WebGL 2 | `high` | Grenade among 16 people | 28.10 | 33.3 | 33.4 | 35.6 | 305 | 1,164k |

**Key takeaways:**
- On **`phone`**, both WebGPU and WebGL 2 hold a locked **60 fps** (`16.5–16.7 ms`) through every `6.9.0` effect (including 3-car chains and burning night wrecks), adding only **+2 to +15 draws** (peak `115` draws / `261k` tris — well under the `165` draw / `310k` tri budget).
- On **`high`**, WebGPU is consistently faster than WebGL 2 (`41.9` vs `36.3` fps idle; `37.4` vs `30.4` fps on a 3-car chain). A 3-car chain adds `+2.84 ms` / `+13` draws on WebGPU and `+5.38 ms` / `+12` draws on WebGL 2.

### Active Ragdoll CPU Time at Per-Tier Caps (`PedRagdolls.lastStepMs` / `peakStepMs`)

Knocking down `cap + 2` pedestrians around the player simultaneously (`RAGDOLL_ACTIVE_LIMIT`: `phone 2`, `low 3`, `medium 4`, `high 6`, `ultra 8`):

| Tier | Active Cap | Knocked | Avg CPU ms/frame | p95 CPU ms | Peak CPU ms |
|---|---:|---:|---:|---:|---:|
| `phone` | 2 | 4 | 0.500 ms | 0.50 ms | 0.50 ms |
| `low` | 3 | 5 | 0.500 ms | 0.50 ms | 0.50 ms |
| `medium` | 4 | 6 | 0.350 ms | 0.60 ms | 0.60 ms |
| `high` | 6 | 8 | 0.200 ms | 0.40 ms | 0.40 ms |
| `ultra` | 8 | 10 | 0.600 ms | 0.60 ms | 0.60 ms |

Active ragdoll stepping stays well under **0.6 ms/frame** across all five tiers (and peaks under `4.5 ms` only on the initial blast knock-down frame when `CharacterActor` poses are initialized).

Screenshots (`high`, WebGPU):
- `docs/gpu-retest-6100/a_car_explosion_high_webgpu.png`
- `docs/gpu-retest-6100/a_chain3_high_webgpu.png`
- `docs/gpu-retest-6100/a_burning_wreck_night_high_webgpu.png`
- `docs/gpu-retest-6100/a_grenade_16peds_high_webgpu.png`

---

## (b) Map Fidelity — All 4 Maps × Chase / Hood / 1P (`phone` Tier)

| Map | View | WebGPU Draws | WebGPU Tris | WebGPU FPS | WebGL 2 Draws | WebGL 2 Tris | WebGL 2 FPS |
|---|---|---:|---:|---:|---:|---:|---:|
| `city` | Chase | 100 | 200k | 59.8 | 100 | 200k | 59.2 |
| `city` | Hood | 91 | 198k | 60.8 | 91 | 197k | 60.0 |
| `city` | 1P | 101 | 207k | 60.7 | 101 | 206k | 60.0 |
| `lowkey` | Chase | 73 | 154k | 59.8 | 73 | 155k | 59.0 |
| `lowkey` | Hood | 71 | 166k | 59.7 | 71 | 165k | 60.8 |
| `lowkey` | 1P | 77 | 166k | 60.8 | 77 | 166k | 60.8 |
| `northridge` | Chase | 95 | 161k | 59.9 | 95 | 161k | 60.0 |
| `northridge` | Hood | 77 | 156k | 60.5 | 78 | 156k | 60.8 |
| `northridge` | 1P | 86 | 159k | 60.7 | 85 | 159k | 60.8 |
| `testlake` | Chase | 57 | 114k | 60.7 | 57 | 114k | 60.6 |
| `testlake` | Hood | 51 | 119k | 60.7 | 51 | 119k | 60.7 |
| `testlake` | 1P | 58 | 125k | 60.0 | 58 | 124k | 60.7 |

Every single map × camera × backend combination at `phone` tier holds **~60 fps** and stays far below the **`165` draw / `310k` tri** budget (peak `101` draws / `207k` tris on `city` 1P; `lowkey` is `71–77` draws / `154k–166k` tris).

Screenshots (`phone`, WebGPU): `docs/gpu-retest-6100/b_{city,lowkey,northridge,testlake}_phone_{chase,1p}.png`.

---

## (c) First-Person Firing Pale Wedge — Root Cause & Suggested Fix (Not Fixed)

**Visual proof:** `docs/gpu-retest-6100/c_fp_firing_wedge.png` clearly shows the pale yellow-cream wedge down the center of the viewport while the `CurbsideFx` muzzle flash renders at the SMG barrel on the right.

- **Offending mesh:** Unnamed `THREE.Mesh(this.tracerGeo, mat)` created by `makeTracer(color)` in **`examples/curbside-city/weapons.ts:676–679`**, using **`this.tracerGeo = new THREE.BoxGeometry(0.055, 0.055, 1)` (`examples/curbside-city/weapons.ts:420`)** and `THREE.MeshBasicMaterial({ color: spec.tracerColor, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })` (`0xffe49a` pistol / `0xffd166` SMG).
- **Root cause:** In `doGunShot` (`examples/curbside-city/weapons.ts:913–916`), the **muzzle flash** checks `this.fpRoot.visible && this.fpMesh` and spawns at the 1P viewmodel barrel tip `fpMuzzleAt`. However, on **`examples/curbside-city/weapons.ts:1064`**, the **tracer** calls:
  ```ts
  this.spawnTracer(origin.x, origin.y, origin.z, endX, endY, endZ, spec.tracerColor, 0.075);
  ```
  In first-person mode, `origin` is the camera eye position. Stretching a `5.5 cm × 5.5 cm` additive box from the camera eye straight down the view axis causes the near plane (`0.15 m`) to slice right through the box's cross-section in the center of the screen, projecting as a wide pale wedge into the crosshair.
- **Suggested fix (not applied here):** In `examples/curbside-city/weapons.ts:1064`, when `this.fpRoot.visible && this.fpMesh` is true, start the tracer at the world-space viewmodel muzzle `fpMuzzleAt` (already computed on lines `913–915`) — or offset the tracer start `~0.6–0.9 m` ahead of `origin` along `(rx, ry, rz)` — so the tracer geometry never intersects the camera near plane.

---

## (d) High → Phone Switch from the HUD Pill

| Backend | Pill Found | `"Applying graphics settings…"` Shown | Synchronous Click Block | Total Time to `tier === 'phone'` |
|---|---|---|---:|---:|
| WebGPU | Yes | **Yes** | **3,212.7 ms** | 3,214.9 ms |
| WebGL 2 | Yes | **Yes** | **3,698.5 ms** | 3,699.3 ms |

**Finding:** Although `applyTier()` in `examples/curbside-city/main.ts:4034` routes the pipeline switch through `pipeline.setQualityAsync(t, tierLook(t))` (which shows the `"Applying graphics settings…"` notice), the lines **immediately before it (`main.ts:4025–4029`)** synchronously execute `swapFxTier(t)`, `pedRagdolls.setTier(t)`, `applyLoadSizes(t)` (`traffic.setDensity`, `crowd.setDensity`, `weather.setDensity`), and `sky.setShadowMapSize(...)` on the click handler's main thread. That blocks the browser for **3.2–3.7 s** before `setQualityAsync` can even paint the notice. Deferring those 4 calls into the `setQualityAsync` callback (or after a `requestAnimationFrame` yield once the notice is shown) will eliminate the click freeze.
