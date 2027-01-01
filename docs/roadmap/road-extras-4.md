# Job 369 — Headlight-Lit Rain, Second Pass (`feat/road-extras-4`)

Branched from `origin/feat/road-extras-3` (`0be3edf7f`), keeping **`?shimmer=1`** (already taken) intact. **`?beamRain=1` stays strictly OFF by default**, and is **completely omitted on the Phone tier** so Phone keeps the exact same shader and pipeline layout.

## What Changed vs Job 360

Job 360 used a separate `BeamLitRain` pool whose streaks fell straight down (clashing with the game's wind-slanted rain), clumped left of the oncoming car, and missed the player's own beams. It also indexed `headlights.slots` by first slot instead of nearest car.

In Job 369:
1. **`src/vfx/weather.ts` (`WeatherSystem`):**
   - Added opt-in `headlightCones?: number` (default `0` — byte-for-byte identical shader & pipeline layout when omitted) and `beamDropsPerCone?: number` (default `110`).
   - Lights **Curbside's own rain streaks** directly inside `rainMat.colorNode` via `headlightScatterNode(positionWorld, this.scatter, { twinHalfWidth: 0.72 })` (warm halogen white `[1.0, 0.94, 0.80]`, distance falloff, soft angular falloff, fog anti-whiteout clamp).
   - **Empirical check on existing `560` drops alone:** first `1,600×900` capture showed almost no streaks inside the cones (`560` drops across `44×44×26 m` = `0.011 drops/m³`, only ~2 drops per car cone). Per Job 369's fallback rule, `beamDropsPerCone: 110` wraps corridor drops **inside the exact same `rainMesh` `InstancedMesh`, sharing the exact same `rainMat` shader, `uRainStreak` wind slant, `driftX/Z`, `rainFall`, length, and width** — **0 extra draw calls, 0 extra shaders**.
   - Corridor drops carry `head.w = -1`, which selects `beamOnlyA` in `rainMat.colorNode` so drops vanish smoothly to zero outside either left/right headlamp cone (no floating box edges, no second rain).
   - Final balance after inspecting `240`/cone full-size: dialed back to **`110`/cone**, `0.62` alpha boost, and `1.05` additive glow so overlapping oncoming beams stay crisp and natural instead of forming a bright white sheet.
2. **`examples/curbside-city/game.ts`:**
   - Removed `BeamLitRain` creation/update from Curbside and kept `ParticleSystem` unmodified (**dust left out on purpose**: no dust puffs sit in the quiet rainy-night headlight beams on this test road).
   - Wired `new WeatherSystem(..., beamRainSwitch && !isPhoneTier ? { headlightCones: 2 } : undefined)` and fed the player car + **nearest** active other car (`car.position.x`/`z` distance sort — fixing an earlier `car.x`/`z` typo caught by `typecheck` that skipped the second car).

## Verification & Measurements (`nvidia / pascal`, Quadro P1000, Chrome 153, `1600×900`, WebGPU — not an iPhone)

Captured with `scripts/visual/still.mjs` (`holdStill`, `held`, `reseed(369)`, `step(60)`) so **every OFF/ON pair shares the exact same clock, RNG, people, sky, traffic, puddles, and wind**.

| Pair (`docs/proof/j369/`, clean canvas) | `rainCount` OFF → ON | Draws OFF → ON | Tris OFF → ON | `meanDiff` / `maxDiff` / `pxWarm18` | Stepped ms med / p95 OFF → ON | Errors |
|---|---:|---:|---:|---|---:|---:|
| `high` (front, facing player) | `560 → 780` | `346 → 346` | `1,169,421 → 1,169,861` | `1.258 / 243 / 17,741` | `40.0/51.9 → 43.4/60.6` | `0` |
| `high_chase` (behind player) | `560 → 780` | `352 → 352` | `1,203,612 → 1,204,052` | `1.103 / 234 / 15,374` | `35.5/61.6 → 38.0/128.7` | `0` |
| `phone` (front, Phone tier) | `179 → 179` | `101 → 101` | `176,586 → 176,586` | `0 / 0 / 0` (bit-identical) | `26.3/41.5 → 24.8/35.4` | `0` |

Console errors: **`0`**. Page errors: **`0`**. `pipeline creation failed`: **`0`**.

## Honest Full-Size Visual Critique

- **`beamrain_high_off/on.jpg` (front):** **Clear win.** Warm-white slanted rain fans directly out of **both** the player car's beams across the crosswalk and the oncoming yellow taxi's beams behind it, matching the storm's exact wind slant, length, width, and speed — one rain, zero clumps, exact same people/sky/puddles.
- **`beamrain_high_chase_off/on.jpg` (chase):** **Clear win.** Natural balanced slanted streaks light up down the wet avenue inside **both** facing headlight cones without washing out the road or cars.
- **`beamrain_phone_off/on.jpg` (Phone):** **Bit-identical (`meanDiff: 0`).** Phone omits `headlightCones` completely so its shader and pipeline layout stay unchanged.
- **Honest leftover:** On `high_chase_on`, the oncoming taxi sits ~20 m straight ahead aiming right toward the camera, so its wide lit cone spans slightly across both lanes around the player's car (physically true to facing beams in rain, though slightly busier than a single-car country road). **Dust** is intentionally left out here because no dust puffs appear inside the rainy-night headlight cones.

## Checks

- `npx vitest run tests/roadExtras.test.ts tests/beamLitRain.test.ts tests/apiSurface.test.ts` — `22/22` PASS
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` — PASS (3 tsconfigs, prior to the 3-constant visual dial-back)
- `j369_proof.mjs` (`nvidia / pascal`, `1600×900`, `still.mjs` locked) — `0` errors, `0` `pipeline creation failed`.
