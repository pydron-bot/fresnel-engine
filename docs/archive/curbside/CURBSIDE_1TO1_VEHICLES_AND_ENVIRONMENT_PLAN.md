# Curbside 1:1 Vehicles & Environment Adaptation Plan (`v5.0.0` → `v6.7.0`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical.** The plan for the 5.0 → 6.7 vehicle and environment port. That work has shipped; `STATUS.md` has the current state of the port and what is left.

**Baseline:** Fresnel Engine `v4.9.0` (`806d68b` — all 5 NPC/Traffic/Citizens/Gangs/City Life/Wildlife phases shipped)  
**Reference Repo (Strictly Read-Only — NEVER modify):** `pydron-bot/curbside`  
**Target Repo:** this repository (`examples/curbside-city/` + reusable engine modules in `src/`)  
**Performance Gate (Every Milestone):** Unit tests passing (`vitest run`), production build (`npm run build:demo`), and Quadro P1000 GPU verification on `?tier=phone` (`< 165 draws`, `< 310k tris`, `0` console/WebGL errors).

---

## Part 1 — 1:1 Vehicle Physics, Handling, Damage, All 25 Models, Shaders & Audio

### 1.1 Unified Handling & Physics (`curbside/src/entities/vehicle.ts`)
Original Curbside simulates player, AI traffic, police, and ambient scenes via one unified `stepVehicle(s, c, spec, dt, tyres, ground)` integrator (`+Z` forward at `heading = 0`, `fx = sin(h), fz = cos(h)`, left axis `lx = cos(h), lz = -sin(h)`):

- **Core Constants:**
  - `GRAVITY = 22 m/s²`, `AIR_YAW_DAMP = 0.3 /s`, `AIR_DRAG = 0.02 /s`
  - `BOOST_ACCEL = 1.7`, `BOOST_TOP_SPEED = 1.25`
  - `BURNOUT_SPEED = 2.5 m/s`, `BURNOUT_CHARGE = 0.9 s` (`muscle`: `0.6 s`), `LAUNCH_SECONDS = 1.4 s`, `LAUNCH_ACCEL = 1.75` (`muscle`: `2.3`), `DONUT_YAW = 2.3 rad/s`
  - `SCRUB = 5 m/s²` (understeer speed loss), `DRIFT_YAW = 2.4` (yaw cap multiplier at `slide = 1`)
  - Burst tyres: `FLAT_TOP = 0.5`, `FLAT_ACCEL = 0.45`, `FLAT_BRAKE = 0.4`, `FLAT_GRIP = 0.5`, `FLAT_LAT = 0.4`, `FLAT_SCRUB = 7 m/s²`, `FLAT_PULL = 0.45 rad/s`
  - PIT spin-out: `SPIN_GRIP = 1.5`, `SPIN_YAW_DAMP = 0.6`, `SPIN_SWAP = 1.1`, `SPIN_SWAP_SPEED = 18 m/s`, `SPIN_POWER = 0.35`, `SPIN_RECOVER = 0.7 /s` (`×4` when `|vF| < 3 && |vL| < 3`)
- **Slip-Angle Creation:** Advance `s.heading += s.yawRate * dt`, then rebuild world `(s.vx, s.vz)` from **pre-rotation** `(fx, fz)` and `(lx, lz)` so turning creates true lateral slip `vL` on the next step.
- **Handbrake Drift & Forward Carry:** `handbrake && |vF| > 4` sets `slide = 1`; otherwise decays at `driftRecover * (throttle > 0.5 ? 0.3 : 1) * (|vL| < 0.15 * max(4, |vF|) ? 4 : 1)`. Lateral bleed `vL = vL0 * exp(-grip * dt)` converts bled lateral momentum into forward carry (`|vL0 - vL| * driftCarry * slide * throttle`).

### 1.2 Complete 25-Archetype Specs, Multi-Circle Footprints, HP & Liveries
Fresnel `v4.9.0` currently omits 14 of 25 archetypes in `CURBSIDE_HANDLING` (silently falling back to sedan), 11 of 25 in `MULTI_CIRCLE_BODIES` (8 of the 14 present have wrong circles/masses), and every `VEHICLE_ARCHETYPE_SPECS` value (`vehicles.ts`: top speed, accel, turn rate, HP, mass) is invented. All 25 must match Original Curbside exactly.

**Paint (corrected 2026-12-13):** the original has no per-archetype `defaultHex`. Only 9 archetypes carry a fixed `LIVERY` (plus police/cop-bike `POLICE_PAINT`), 4 pick from their own `LIVERIES` set, and everything else draws from the 9-colour street palette `#c8342b #2f6fc0 #d9d6cc #e8b923 #3d7a4a #1f2328 #8a8f96 #7a2f5a #c86a2b`. (`#f97316` for the scooter does not exist in the original; `#f2731d` is the *delivery job's* `DELIVERY_PAINT`.)

| Archetype | `maxSpeed / accel / brake` | `steerRate / resp / grip / latAccel` | `hbGrip / driftGrip / recover / carry` | `mass / HP` | `VEHICLE_BODIES` (`n × r`, `[rear..front]`, `hw`) | Paint (`game/population.ts` `trafficPaint`) |
|---|---|---|---|---|---|---|
| `sedan` | `33 / 14 / 26` | `2.6 / 10 / 9.0 / 21` | `1.4 / 2.5 / 2.2 / 0.35` | `1.0 / 100` | `3 × 0.98` `[-1.38..1.38]` `0.98` | street palette |
| `compact` | `30 / 13 / 26` | `2.9 / 12 / 9.5 / 22` | `1.4 / 2.5 / 2.2 / 0.35` | `0.85 / 90` | `3 × 0.98` `[-1.38..1.38]` `0.98` | street palette |
| `sports` | `42 / 20 / 30` | `3.0 / 15 / 10.5 / 26` | `1.1 / 2.4 / 1.8 / 0.42` | `0.9 / 90` | `3 × 0.98` `[-1.38..1.38]` `0.98` | street palette |
| `van` | `27 / 11 / 19` | `2.1 / 6 / 7.5 / 16` | `1.9 / 3.8 / 3.0 / 0.25` | `1.6 / 140` | `3 × 0.98` `[-1.38..1.38]` `0.98` | street palette |
| `police` | `34 / 17 / 28` | `2.7 / 11 / 9.0 / 24` | `1.4 / 2.5 / 2.2 / 0.35` | `1.15 / 130` | `3 × 0.98` `[-1.38..1.38]` `0.98` | `#f2f2f2` (`POLICE_PAINT`) |
| `taxi` | `32 / 13 / 26` | `2.6 / 10 / 9.0 / 20` | `1.4 / 2.5 / 2.2 / 0.35` | `1.0 / 100` | `3 × 0.98` `[-1.38..1.38]` `0.98` | `#f2c12e` |
| `pickup` | `31 / 12 / 26` | `2.3 / 8 / 8.0 / 18` | `1.6 / 3.4 / 2.2 / 0.35` | `1.35 / 125` | `3 × 0.98` `[-1.38..1.38]` `0.98` | street palette |
| `muscle` | `40 / 18 / 25` (`launch 2.3, charge 0.6`) | `2.6 / 10 / 8.5 / 20` | `1.0 / 2.0 / 1.5 / 0.46` | `1.15 / 110` | `3 × 1.0` `[-1.45..1.45]` `1.0` | street palette |
| `limo` | `32 / 11 / 21` | `2.0 / 4.5 / 6.5 / 15` | `1.3 / 2.8 / 1.4 / 0.30` | `1.7 / 150` | `4 × 1.0` `[-2.45..2.45]` `1.0` | own: `#121316 / #f2f2ee / #1c1c24` |
| `police_suv` | `35 / 16 / 27` | `2.5 / 10 / 8.5 / 22` | `1.4 / 3.0 / 2.2 / 0.35` | `1.45 / 160` | `3 × 1.02` `[-1.48..1.55]` `1.02` | `#f2f2f2` |
| `swat` | `30 / 12 / 20` | `2.0 / 6 / 8.0 / 16` | `2.0 / 4.0 / 3.0 / 0.35` | `2.2 / 220` | `3 × 1.18` `[-1.86..2.07]` `1.25` | `#1b1f27` |
| `ambulance` | `29 / 11 / 20` | `2.1 / 6 / 7.5 / 16` | `1.4 / 3.8 / 3.0 / 0.35` | `1.8 / 160` | `3 × 1.10` `[-1.94..2.02]` `1.13` | `#f4f4f0` |
| `firetruck` | `25 / 8 / 16` | `1.7 / 4.5 / 7.0 / 13` | `2.4 / 4.5 / 3.5 / 0.15` | `3.0 / 300` | `5 × 1.28` `[-3.36..3.44]` `1.31` | `#c3191c` |
| `garbage_truck` | `21 / 6.5 / 15` | `1.7 / 4.0 / 7.0 / 12` | `2.4 / 4.5 / 3.5 / 0.15` | `3.1 / 320` | `4 × 1.28` `[-3.06..3.14]` `1.31` | `#3f7a3a` |
| `tow_truck` | `27 / 10 / 19` | `2.0 / 6 / 7.5 / 15` | `1.4 / 3.8 / 3.0 / 0.35` | `2.0 / 180` | `4 × 1.12` `[-2.38..2.15]` `1.16` | `#e8b923` |
| `ice_cream_van` | `22 / 8 / 17` | `2.0 / 5 / 7.0 / 13` | `1.4 / 3.8 / 3.0 / 0.35` | `1.5 / 120` | `3 × 1.10` `[-1.64..1.72]` `1.11` | own: `#f7c6d9 / #bfe8d8 / #f5ead0 / #c9dcf5` |
| `bus` | `22 / 6 / 14` (`fullSpd 4`) | `1.5 / 4 / 7.0 / 12` | `2.6 / 4.8 / 4.0 / 0.10` | `3.4 / 320` | `5 × 1.30` `[-4.74..4.83]` `1.33` | `#e8a21e` |
| `scooter` | `24 / 19 / 24` (`rev 3/3, hb 8`) | `3.6 / 16 / 12 / 29` | `3.0 / 5.0 / 3.5 / 0.30` | `0.35 / 35` | `2 × 0.44` `[-0.40..0.42]` `0.31` | street palette |
| `cop_bike` | `38 / 26 / 28` (`rev 3/3, hb 8`) | `3.4 / 15 / 12 / 30` | `2.6 / 4.5 / 3.0 / 0.35` | `0.5 / 60` | `3 × 0.45` `[-0.64..0.66]` `0.38` | `#f2f2f2` (`POLICE_PAINT`) |
| `logging_truck` | `23 / 5.5 / 13` (`fullSpd 4`) | `1.45 / 3.8 / 7.0 / 11` | `2.6 / 4.8 / 4.0 / 0.10` | `3.8 / 340` | `6 × 1.25` `[-6.30..5.95]` `1.30` | own: `#c8342b / #2f6fc0 / #3d7a4a / #e8b923 / #1f2328` |
| `wagon` | `31 / 12.5 / 26` | `2.4 / 8.5 / 8.6 / 19.5` | `1.4 / 2.8 / 2.2 / 0.35` | `1.15 / 105` | `3 × 0.98` `[-1.58..1.58]` `0.98` | street palette |
| `rv` | `25 / 7.5 / 16` | `1.8 / 4.5 / 7.0 / 13` | `2.2 / 4.0 / 3.2 / 0.15` | `2.3 / 200` | `4 × 1.20` `[-3.20..3.20]` `1.30` | own: `#efe8d6 / #e6dcc4` |
| `snowplough` | `22 / 7.0 / 16` | `1.7 / 4.5 / 7.5 / 13` | `2.4 / 4.5 / 3.5 / 0.15` | `3.3 / 320` | `5 × 1.28` `[-2.80..4.25]` `1.60` | `#e8782a` |
| `atv` | `24 / 17 / 24` (`rev 5/5, hb 8`) | `3.2 / 14 / 10 / 22` | `2.0 / 3.4 / 2.6 / 0.40` | `0.5 / 55` | `2 × 0.58` `[-0.40..0.40]` `0.58` | street palette |
| `snowmobile` | `28 / 16 / 18` (`rev 3/3, hb 7`) | `2.9 / 12 / 8.5 / 19` | `1.6 / 2.6 / 2.2 / 0.45` | `0.45 / 45` | `3 × 0.50` `[-0.95..1.15]` `0.50` | street palette |

### 1.3 Additional Vehicle Physics & Damage Gaps to Close
- **Surface / Loose-Ground Grip (`looseGround.ts`):** `paved (1, 1)`, `gravel (0.8, 0.92)`, `dirt (0.75, 0.85)`, `forest (0.7, 0.55)`, `meadow (0.85, 0.8)`, `MUD (0.6, 0.6)` when `wetness > 0.45`, `SNOW_DUST (×0.82, ×0.95)` at `uSnow > 0.25`, `SNOW_DEEP (×0.66, ×0.86)` at `uSnow > 0.6`, plus `quad` (`atv`) and `sled` (`snowmobile`: `1.0` everywhere on snow, `top 0.5` on bare tarmac).
- **One integrator for everyone:** Fresnel's police `stepCurbsideVehicle` is a different model (linear grip decay, no taper, no cornering cap, post-rotation velocity rebuild that erases slip). Player and police both move onto the single ported `stepVehicle`.
- **Traffic — hybrid (decided 2026-12-13):** `TrafficSystem` cars keep kinematic lane-following, but carry a persistent `VehicleState`. A contact/shove/PIT wakes the car onto `stepVehicle` (coasting, then a recovery driver steering back to its lane) and it rejoins lane-following once settled and back on the lane. Faithful PITs/shunts without paying full physics for ~96 cars on phone.
- **Collisions & PIT (`physics.ts`, `pit.ts`):** Fix inverted `left` sign (`cos(h)*nx - sin(h)*nz`), the `GLANCE_ALIGN = 7` kick (Fresnel scales it to `1.75`), the missing head-on yaw damping (`yawRate *= 1 - 0.4·hard`) and the double-applied bounce of two passes in `resolveVehicleStaticWalls`; add fast-mover substep sweep; add `CLEARANCE = 1.1 m` height check; require `>= 1.2 rad` actual victim slew via `PitCredit`.
- **Airborne / Ramps / Stunts (`ramps.ts`, `stunts.ts`):** Lock out steering/drive in `stepAir`; add solid-sided `ramp` (`6×3.2×1.6, kick 0.36`) & `kicker` (`2.5×2.2×0.6, kick 0.24`); add `landingDamage` (`vy > 10 m/s`), crooked-landing `slide`, and `180/360 GREAT/INSANE STUNT` spin scoring.
- **Style-Only Nitro (`nitro.ts`):** Start at `0.5`, `3.2 s` burn, `0.12` ignition hysteresis, **zero passive recharge** — refill strictly from drifting (`+0.14/s`), near-misses (`+0.15`), and stunts (`+0.30`).
- **Two-Wheelers:** Mount player's `CharacterModel` (`'Ride'` pose) on `<arch>_seat`; lean up to `0.62 rad` (`35.5°`, scaled `1.0` bikes, `0.4` snowmobile, `0.12` ATV); on `> 8 m/s` crash throw rider over handlebars and tip bike onto its side (`1.38 rad`) sliding at `exp(-2.4*dt)`.
- **Damage Pipeline (`damage.ts`, `vehicleBatch.ts`, `debris.glb`, `stinger.ts`):**
  - `<= 60%` smoke → `<= 20%` permanent engine fire (`4.44 s` doom timer to bail out!) → `0 HP` blast (`9 m` radius, `4.8 m` chain-reaction `igniteRadius`) → matte-soot `charred` husk smouldering `25 s`. Stop routing car crashes through personal body `armor`.
  - `CAR_WEAR_GLSL`: per-car `aWear.x` grime/rust (`10%` beaters) + continuous `aWear.y` bumper primer scratches & 3D-noise normal-map crumpling (`carDent`) + retroreflective emergency decals.
  - Load `debris.glb` (`door, hood, bumper, wheel, panel_a/b/c`) tinted in the exploding car's paint RGB.
  - Stingers snap perpendicular across road lanes and permanently burst tyres (`FLAT_*` penalties + sideways pull + `3 s` shredded rubber + grinding rim sparks) on player, police, and traffic.
- **Car Visuals, Lights, Suspension & Audio (`fxCarBody.ts`, `fxDriving.ts`, `carNeon.ts`, `carSound.ts`):**
  - Fix player front-wheel steering & brake lights (stop passing `null` to `car.update`) and rotate `objectNormal` on steered wheels in `vehicleGlb.ts` / `traffic.ts`.
  - Port 3 underdamped `Spring`s (`pitch 95/9.5`, `roll 95/9.5`, `squash 260/11`) + crash jolt, landing slam, and explosion hop.
  - Add `13 m` night projected headlight cones & lamp flares, taillight speed ribbons & wet smears, amber turn signals & 4-corner hazards, neon underglow (`sports 100%`, `muscle 30%`, `limo 20%`, etc.), `snowplough` rotating amber beacons, and player sirens.
  - Add continuous stitched `SkidTrail` ribbons for all cars (per-archetype wheel tracks), grey→gold→hot-pink drift smoke, off-road brown ruts/dust, and wet-asphalt tyre spray rooster-tails.
  - Port `carSound.ts` (`25` engine profiles, 5-speed automatic gearbox with shift dips/kickdowns/clutch slip, starter crank vs carjack blip, exhaust backfire pops, continuous tyre squeal, and gravel crunch).

---

## Part 2 — 1:1 Smooth Sun/Time-of-Day, Knockdownable Poles & Props, Weather & Signature World FX

### 2.1 Fixing All 7 Causes of Abrupt Sun & Lighting Jumps (`timeOfDay.ts`, `sceneLighting.ts`, `sunShadow.ts`)
1. **12 $C^1$ Hermite Keyframes (`KEYS`):** Smoothly drive directional light & `shadow.intensity` to **`0.0`** at exact `SUNRISE = 5.6` and `SUNSET = 19.8` while lifting hemisphere sky fill (`hemi: 2.5–2.8`), so the sun↔moon direction handoff is 100% invisible (eliminating Fresnel's 1-frame ~140° shadow teleport at `night = 0.55`).
2. **Eliminate Discrete PMREM Cubemap Swaps (`sky.ts:255`):** Replace the 3 hard-swapped `scene.environment` slots (`day / sunset / night`) with continuous shader sky-tint/ambient/IBL-intensity scaling (`0.25` night → `1.0` day) and smooth tone-mapping exposure (`1.0` day → `1.14` golden → `1.38` dusk/night).
3. **Fix Midnight (`00:00`) Streetlamp Pool Blackout (`main.ts:4312`):** Replace the unclamped `1 - Math.abs(sky.hour - 17.6) / 3.0` formula (which goes negative at `00:00` and kills all 1,533 streetlamps until `~06:05`) with `LampField` (`uLampGrid` Float `DataTexture`, `8` heads per `12 m` cell) + continuous `uNight` lighting.
4. **Light-Space Shadow Frustum Fitting (`sunShadow.ts`):** Project visible ground `(Rect ± 3 m) × [0, 16 m]` into the light's orthonormal basis `(ax, ay, az)`, quantize bounds in `6 m` steps, snap `(cx, cy)` to exact **light-space texels**, and clamp sun elevation smoothly at `MIN_LIGHT_ELEVATION = 24°` (`SUN_PEAK = 62°`).
5. **Living Windows & Dawn Mist:** Add staggered per-window `uNight` turn-on + `uLate` (`20:00–04:00`) turn-off and `morningMist` (`05:00–08:15`).
6. **Per-Render-Frame Clock:** Advance `sky.hour` on render `dt` and smoothly slew hour presets instead of snapping.

### 2.2 Knockdownable Light Poles, 35 Flying Street Props & Wall Breaches (`poles.ts`, `knockables.ts`, `breaches.ts`)
- **Snap-At-Base Poles (`poles.ts` + `poleFx.ts`):**
  - `streetlamp` (`>= 9 m/s`, `-25%` car speed, `6.0 m` tall) and `traffic_light` (`>= 11 m/s`, `-35%` speed, `4.4 m` tall); solid below threshold, snaps above.
  - Quadratic `0.75 s` gravity topple (`75% carTravel + 25% pushNormal`), `0.5 m` base slide, self-twist to lay arm flat, `0.5 s` damped ground bounce, base & head **spark showers + dust rings**, dark fallen head (`PHASE_DARK`), **`uOutLamps` (up to 8 nearest knocked heads) cutting out that exact streetlamp's light pool** / disabling knocked traffic signal glow, and `60 s` off-screen respawn.
- **35 Flying Street Furniture Kinds (`knockables.ts` + `knockFx.ts`):**
  - Launch at `>= 3 m/s` with per-kind speed drag (`1%` cone/flamingo → `5%` hydrant/meter → `12%` bench), ballistic tumble & bounce (`GRAVITY = 22 m/s²`, `0.3` rebound, `2.6 s` shrink-out), sparks on metal props, and `60 s` off-screen respawn.
  - **Sheared Fire Hydrants:** Erupt a **`14 s`, `28 puffs/s` ballistic water geyser** tapering over the final `3 s`.
- **Explosive Building Wall Breaches (`breaches.ts`, `breachScars.ts`, `destruction.ts`):**
  - Car blasts (`5 m`), grenades (`4 m`), rockets (`3.5 m`) carve up to `32` **3D ray-cast ellipsoid craters** (`BREACH_FRAGMENT_GLSL`) into building walls (interior slabs, rebar, `3 s` hot glowing rim, `7.5 s` embers, soot plume, `200 s` rubble spill decal, and pushable rubble chunks).

### 2.3 Weather, Wetness, See-Through Occlusion & Signature World FX
- **Autonomous `WeatherCycle` & GPU Rain/Splash Shader (`fxWeather.ts`):** Dry `[170, 340] s` ↔ showers `[55, 115] s` (`7 s` ramp-in, `12 s` ramp-out, `9 s` wetting lag, `70 s` linear drying — remove Fresnel's permanent `>= 0.25` wet clamp!), overcast sun/shadow dimming (`-55%` sun, `+20%` fill, `35%` shadows), 1-draw `900`-quad world-anchored GPU rain (`90%` perspective streaks + `10%` expanding ground splash rings) + Northridge snow accumulation (`uSnow`).
- **Gutter Puddle Ripples, True Per-Sign Neon Reflections & Rain Umbrellas (`neonReflect.ts`, `atmosphereLook.ts`):** Call `feRainRippleSlope()` on gutter-biased puddles, mirror real shopfront neon, rooftop neon, traffic lights, and streetlamps (`pLampGlints`) onto wet tarmac, and open 6-color pedestrian umbrellas in rain.
- **4×4 Bayer-Dithered See-Through Occlusion (`seeThrough.ts`):** View-ray cylinder cut through tall buildings/trees (`UB_SEE_THROUGH`), `7.5 m` garage/spray-booth roof cut (`ROOF_CUT`), forest canopy dither (`CANOPY_OPEN`), overpass deck hole (`DECK_HOLE`), and on-foot smoke thinning (`2.8 m`).
- **Signature World Atmosphere:**
  - Analytic `uSirens[4]` (`20 m` red/blue wash) & `uBlasts[2]` (`30 m` orange flash) on walls & roads.
  - District-tinted night road steam (`steamLook.ts`: pink/cyan Neon Mile, cyan Glass Heights, warm elsewhere).
  - 8-jet rim-arc fountains with night cyan glow & sunny-day procedural rainbow + lawn sprinklers that shut off at night (`uNight > 0.35`) and in rain (`uRain > 0.1`).
  - Wind-swaying dappled trees (`DAPPLE`), bobbing buoys, sagging catenary `powerLines.ts`, daytime aeroplane/blimp/water-bomber `flyovers.ts` + ground cloud shadows, `23:30–00:45` midnight downtown `fireworks.ts`, horizontal-sweeping rooftop searchlights, animated night billboards, and Low Key shoreline swash waves, surf foam lace & boat V-wakes.

---

## Phased Execution Roadmap (`v5.0.0` → `v6.7.0`, re-split 2026-12-13)

Each phase is independently testable, GPU-verified on the Quadro P1000 (`?tier=phone` `<165 draws / <310k tris / 0 errors`), committed, tagged, and pushed to `origin/main`. The original Phase 1 was split three ways.

1. ✅ **Phase 1a (`v5.0.0`, shipped 2026-12-13) — One Shared Vehicle Model, All 25 Specs/Bodies/HP/Paints, Collision Fixes, Hybrid Traffic Physics & PIT Credit**
   - Port `stepVehicle`/`stepAir` + collisions (`collideVehicleStatic` sweep, `collideVehicles` + `twist`, `CLEARANCE`) + `PitCredit` into `src/physics/`; drive player and police with it (delete `stepCurbsideVehicle`); hybrid wake-on-contact traffic in `src/ai/traffic.ts`; `tyres` input ready for Phase 2.
   - Files: `src/physics/arcadeVehicle.ts`, `src/physics/vehicleContacts.ts`, `src/ai/traffic.ts`, `examples/curbside-city/{vehicles,curbsidePhysics,police,main}.ts`, `tests/vehiclePhysics1to1.test.ts`
2. ✅ **Phase 1b (`v6.1.0`, shipped 2026-12-14) — Original Ramps & Kickers (rules + placement, solid sides, `LAUNCH_SPEED 14`), Airborne Lock-Out, Landing Damage/Slide, Stunt Scoring & Style-Only Nitro** (Fresnel's nitro pickups stay)
   - Port `world/ramps.ts` (`rideRamps`, `rampSolids`, `enteringRamp`), `systems/stunts.ts`, `landingDamage` and `game/nitro.ts` into `src/physics/`; the original's placement (`islandExtras.ts`) on its own road centrelines (the City has none: its blocks are too short); player, police and woken traffic ride them.
   - Files: `src/physics/{ramps,stunts,nitro}.ts`, `src/ai/traffic.ts`, `src/world/propInstancer.ts`, `examples/curbside-city/{ramps,rampMesh,main}.ts`, `tests/rampsAndStunts1to1.test.ts`
3. ✅ **Phase 1c (`v6.2.0`, shipped 2026-12-14) — Loose-Ground/Snow Grip (`tyres / quad / sled`) & Two-Wheelers (rider pose, lean, throw-off, tip-over)**
   - Port `world/looseGround.ts` (with the country-ground field bake, lawns and verges, and the road graph's nearest-road lookup it reads) into `src/world/looseGround.ts`, and the ridden-vehicle pose and crash rules (`game/streetLife.ts`, `main.ts` `throwRider`) into `src/physics/twoWheelers.ts`; player, police and woken traffic drive on it (Northridge; the other maps have no country ground), bikes / quads / snowmobiles lean with their riders on `<arch>_seat`, and a crash over 8 m/s throws the rider and tips the bike; Northridge's own parked snowmobiles. The ground lookup reads the roads as Fresnel draws them (straight junction to junction).
   - Files: `src/world/looseGround.ts`, `src/physics/{twoWheelers,character}.ts`, `src/ai/traffic.ts`, `src/assets/vehicleGlb.ts`, `examples/curbside-city/{looseGround,trafficProfile,police,main}.ts`, `tests/looseGroundAndTwoWheelers1to1.test.ts`
4. ✅ **Phase 2 (`v6.3.0`, shipped 2026-12-14) — 1:1 Vehicle Damage (`SMOKE 60%` → `FIRE 20%` Doom Timer → Chain Blasts → Charred Husks), `CAR_WEAR_GLSL` Denting/Rust, `debris.glb` Parts & Permanent Burst-Tyre Stingers**
   - Port `systems/damage.ts` (with `game/combat.ts`' `blast` / `stepFires` rules and the wreck's smoulder) into `src/physics/vehicleDamage.ts`, `systems/stinger.ts` into `src/physics/stinger.ts`, `CAR_WEAR_GLSL` (+ its noise texture, the charred shell, retroreflective livery) onto TSL in `src/assets/carWear.ts`, and the `debris.glb` parts (one instanced draw) into `src/vfx/carDebris.ts`; the player's car, police (a burning car is abandoned and left as a husk) and traffic run it; the original's crash damage, blasts (grenade / rocket / C4 / cars) on every car and on the player on foot, molotov fire on cars and the player, stingers across the road for every car.
   - Files: `src/physics/{vehicleDamage,stinger}.ts`, `src/assets/{carWear,vehicleGlb}.ts`, `src/vfx/carDebris.ts`, `src/world/looseGround.ts` (`SurfaceRoads.centre`), `src/ai/traffic.ts`, `examples/curbside-city/{carDamage,curbsidePhysics,police,weapons,main}.ts`, `tests/vehicleDamage1to1.test.ts`
5. ✅ **Phase 3 (`v6.4.0`, shipped 2026-12-14) — 1:1 Car Models/Steering Fixes, `fxCarBody` Suspension Springs, Headlight Cones, Turn/Hazard Signals, Underglow, Stitched Skid/Spray Trails & 25-Profile 5-Speed Engine/Tyre Audio**
   - Port `render/fxCarBody.ts` + `fxMotion.ts`'s `Spring` into `src/vfx/carBody.ts`, `fxDriving.ts`' decision logic and `SkidTrail` into `src/vfx/drivingFx.ts`, the ribbon ring of `fxDecals.ts` onto TSL in `src/vfx/groundRibbons.ts`, `glowSprites.ts` onto TSL in `src/vfx/glowSprites.ts`, the lights of `vehicleBatch.ts` / `carNeon.ts` / `trafficLook.ts` / `emergencyLook.ts` / `northridgeLook.ts` into `src/vfx/carLights.ts`, and `audio/carSound.ts` (+ `loops.ts`' engine and tyre voices, `sfx.backfire`) into `src/audio/carSound.ts`; the steered wheels' normals turn with them (`src/assets/carShading.ts`); Curbside drives every car's body, ribbons, smoke / dust / spray and lights through `examples/curbside-city/carFx.ts` (two draws for all of them) and the 25 engines from `engineProfiles.ts`. The original gives the player no light bar (a taken police car or ambulance goes dark): "player sirens" are the police's and the emergency services' light bars and their road wash.
   - Files: `src/vfx/{carBody,drivingFx,groundRibbons,glowSprites,carLights,particles}.ts`, `src/audio/carSound.ts`, `src/assets/{carShading,vehicleGlb}.ts`, `src/physics/vehicle.ts`, `src/core/audio.ts`, `src/ai/traffic.ts`, `examples/curbside-city/{carFx,engineProfiles,carDamage,main}.ts`, `tests/vehicleVisualsAudio.test.ts`
6. ✅ **Phase 4 (`v6.5.0`, shipped 2026-12-14) — 1:1 Smooth 12-Keyframe Sun/Time-of-Day Lighting, Light-Space Shadow Fitting, Continuous Reflection/Exposure & Analytic `LampField` / `uSirens` Wash**
   - Port `render/timeOfDay.ts` (+ `sceneLighting.ts`' `lateness`) into `src/world/timeOfDay.ts`, `render/sunShadow.ts`' `fitShadowBox` into `src/world/sunShadow.ts`, `world/lampField.ts` (+ `streetLamps.ts`' constants) into `src/world/lampField.ts`, and `shaderLib.ts`' `ubStreetLight` / `ubSirenWash` / `ubBlastFlash` / `ubMist` and `cityMesh.ts`' living windows onto TSL in `src/world/worldLight.ts`; `GameSky` gains `timeOfDay: 'keyframes'` (the keys drive the key light, fill, shadow strength, IBL strength and exposure; the sky dome's sun sets C¹ below the horizon) and `fitShadowView`. The plan's "3 hard-swapped PMREM slots" no longer existed (6.1.0 already re-bakes into one target); what was left of item 2 is the continuous IBL / exposure scaling. Curbside: the clock runs on the render frame and the TIME button glides (`TimeOfDay.slewTo`, a Fresnel addition); the lamp pools mesh is gone (the lamp table lights ground, walls, props, cars and people, also at midnight); the light bars wash and blasts flash walls and road (`uBlasts` lives in the same shader code, so it shipped here rather than in Phase 6); knocked-down lamps going dark (`uOutLamps`) stay with Phase 5.
   - Files: `src/world/{timeOfDay,sunShadow,lampField,worldLight,cityMap,urbanTextures}.ts`, `src/webgpu/game/gameSky.ts`, `examples/curbside-city/{carFx,curbsideWorld,main}.ts`, `tests/smoothTimeOfDay.test.ts`
7. ✅ **Phase 5 (`v6.6.0`, shipped 2026-12-14) — 1:1 Knockdownable Streetlamps, Traffic Lights & All 35 Flying Street Props + Building Wall Breaches**
   - Port `systems/poles.ts`, `systems/knockables.ts` and `systems/breaches.ts` into `src/world/{poles,knockables,breaches}.ts`, `render/breachScars.ts` (with `BREACH_FRAGMENT_GLSL` on TSL) into `src/world/breachScars.ts`, `uOutLamps` into `src/world/worldLight.ts`, `render/knockFx.ts` / `poleFx.ts` into `src/vfx/{knockFx,poleFx}.ts` (the copies are extra instances in `PropInstancer`'s own batches), and `render/destruction.ts` with `destructionStyle.ts` / `rubblePlan.ts` / `rubbleBatch.ts` into `src/vfx/{destruction,rubble}.ts`. The original's rubble runs in a lazily-loaded Rapier world; Fresnel's `RubbleWorld` is a small built-in solver with the same interface and one-way car coupling (no 2 MB wasm, piles lower and wider than Rapier's stacks). The maps place no `traffic_light` poles (the original's maps hang span-wire signals too), so the signal-pole branch is ported but idle; the City's newspaper boxes, meters, café tables, recycling bins, bike racks and carts are knockable (the drag table names them; the original's map-file City leaves them without collision). Wall breaches are on by default (`auto`; the original ships them as an off-by-default test), `?destruction=off` turns them off.
   - Files: `src/world/{poles,knockables,breaches,breachScars,worldLight,propInstancer,cityMap}.ts`, `src/vfx/{knockFx,poleFx,destruction,rubble,streetEffects,decals}.ts`, `src/physics/{collision,vehicleContacts,debris}.ts`, `src/ai/traffic.ts`, `examples/curbside-city/{streetDamage,livingCity,main}.ts`, `tests/knockablesAndBreaches.test.ts`
8. **Phase 6 (`v6.7.0`) — 1:1 Weather/Rain/Snow Cycle, Gutter Puddle Ripples, Per-Sign Neon Reflections, Rain Umbrellas, 4×4 Bayer See-Through Occlusion & Signature World FX**
   - Files: `src/vfx/weather.ts`, `src/world/cityMap.ts`, `examples/curbside-city/curbsideWorld.ts`, `examples/curbside-city/main.ts`, `tests/weatherAndWorldFx.test.ts`
