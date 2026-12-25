# Job 36 — Wake & Night Sea Polish (`feat/wake-polish`)

Captured on a hardware Quadro P1000 (`FRESNEL_GPU=1`, WebGPU) along Low Key's south shore (`Sunset Beach`, `seed=17`, chase camera, `rain=clear`, day `hour=13.5` / night `hour=23.0`). Base branch: `origin/wip/look` (`a648a423`). `island/sky.ts` and `src/webgpu/grade/agxGrade.ts` were left untouched.

## Contact Sheets

| File | What it shows |
| --- | --- |
| `phone_day_beach_sedan_walk.webp` | `phone` (`640×360`), day, sedan wading at ~9 km/h (`f0–f3`, 180 ms spacing). `78` vs `78` peak draws (`+0`). |
| `phone_day_beach_sedan_60.webp` | `phone`, day, sedan at 60 km/h (`f0–f3`). Softer lacy swash and wake trail; `83` vs `82` peak draws (`+1` variance, `0` new passes). |
| `phone_night_beach_sedan_60.webp` | `phone`, night, sedan at 60 km/h (`f0–f3`). Darker water, calmer horizon columns, lacy foam, no glowing white spray orbs (`60` vs `59` peak draws). |
| `phone_night_deep_bus_turn.webp` | `phone`, night, seated turning bus (`f0–f1`, 47 km/h). Calmer horizon, broken lacy wake instead of painted blue-white sheet (`65` vs `64` peak draws). |
| `high_day_deep_bus_turn.webp` | `high` (`960×540`), day, seated turning bus (`f0`, 45–47 km/h). Removes smooth milky diagonal V-tube beside the bus. |
| `high_night_deep_bus_60_r1_vs_r2.webp` | `high`, night, bus at 60 km/h (`f2–f3`). Round 1 vs Round 2: breaks up the straight dark-trough Mach shock rail and removes bright polka-dot spray discs. |

## Phone Draw Cost

All wake, foam, and spray changes run inside the existing island ground shader and shared `ParticleSystem` batch (`0` added draw calls / shader passes; peak draw delta within `0–1` from dynamic culling/traffic across runs, well inside the `<= 2` phone allowance).

| Case | Calm draws | Before peak | After peak | Console / shader errors |
| --- | ---: | ---: | ---: | ---: |
| `phone_day_beach_sedan_walk` | 73 | 78 | 78 | 0 |
| `phone_day_beach_sedan_60` | 73 | 82 | 83 | 0 |
| `phone_night_beach_sedan_60` | 56 | 59 | 60 | 0 |
| `phone_night_deep_bus_turn` | 54–55 | 64 | 65 | 0 |

## What Still Isn't Good (Honest List)

- **Daytime wheel spray is subtle over pale sunlit sand** (`phone_day_beach_sedan_60`): unclamping `sprayLight` to `1.45` helps right along the fenders, but making a dramatic rooster-tail sheet read clearly in bright noon light would need a dedicated ribbon/flipbook sheet instead of sharing the soft-smoke billboard pool.
- **Dry beach sand looks bright/chalky at night on `high`** (`high_night_deep_bus_60_r1_vs_r2.webp`): `MeshStandardNodeMaterial` still receives Curbside's unchanged night exposure (`1.38`) and moon/hemi intensities (`0.77`/`1.44`); only water, foam, and spray were darkened here.
- **Bright red glow behind the sedan at night** (`phone_night_beach_sedan_60.webp`): this comes from the vehicle brake/taillight glow sprite, not the wake system.
- **Faint diagonal flank shadow at `high` night** (`high_night_deep_bus_60_r1_vs_r2.webp`): much softer than Round 1's hard Mach rail, but a slight smooth shadow edge from the `WaterDisturbers` trough can still be glimpsed right beside the bus.
- **Deep-water bus turns eject the player after ~1 s** (`playerSinking` rule), which cut `phone`/`high` `deep_bus_turn` shots after `f0–f1`.

## Job 37 — Night Taillights, Moonlit Wake, Confetti, Night Sand & Day Spray (`feat/wake-polish`)

Merged `origin/feat/curbside-next` (`1c2cc6f9`) first, then addressed every Job 37 item (`island/sky.ts` and `src/webgpu/grade/agxGrade.ts` untouched besides the merge-conflict resolution in `sky.ts` keeping both sides).

| File | What it shows |
| --- | --- |
| `j37_phone_night_beach_sedan_60.webp` | `phone` night cruise (`f0–f3`, 60 km/h, `66` peak draws) & braking (`f0–f3`, `62` draws). Velvety grey-blue moonlit wake following the car, calm ocean with zero confetti flecks, soft elongated dim red brake wash (`GLOW.beam`, no oval blob or flat edge). |
| `j37_phone_day_beach_sedan_60.webp` | `phone` day cruise (`f0–f3`, 60 km/h, `86` peak draws, `70` active `WakeSpraySheet` arcs). Fanned rooster-tail spray sheets visible beside the car over pale sunlit sand (`+1` draw wet, `0` draws dry). |
| `j37_high_night_deep_bus_60.webp` | `high` night (`f0–f3`, 60 km/h, seated). Beach sand darkened at the material level (exposure untouched), calm moonlit sea with zero confetti, continuous grey-blue wake pouring behind the bus, soft dim red tail wash. |
| `j37_phone_night_city_brake_classes.webp` | `phone` night City street (`bus`, `garbage_truck`, `scooter`, `cop_bike`). Elongated soft red brake wash scaled to each vehicle class's `CarDims` (`rear`, `halfWidth`) and `citySurfaceHeight` (`0` extra draws; `drySprayVis=false`). |

### Notes
- `WakeSpraySheet` adds `0` draws on dry land (`visible = false`, verified `drySprayVis=false` in City) and `1` instanced draw while actively spraying on water (`<= 2` phone allowance).
- `brakePoolParams` uses `GLOW.beam` astern (`width >= 0.85`, `length >= 1.85 * width`, `gain = brake * (0.04 + 0.08 * night + 0.14 * wetness)`) for player, traffic, and police units.
- Pre-existing unrelated note: `sports` cars on City streets still emit a pink chassis `drawUnderglow` disc, and `GLOW.cone` headlight pools end softly on the asphalt plane; neither was touched here.

