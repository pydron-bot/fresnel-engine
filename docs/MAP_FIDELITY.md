# Task 17 — Map Fidelity & Engine Water (`ext/map-fidelity`)

> **Take 2 (fix-map-fidelity).** Side-by-side captures against the original at eight spots showed the first pass below
> had not matched (Low Key's houses were dark untextured boxes: the cottage builder read the lots' `wall` / `roof`
> palette *indices* as colours; roads were the builder's own approximation, too wide, with no edge lines or kerbs; the
> City had no road words; Northridge's farm sat on olive grass with a pale block for a barn; its ski slope had no
> cliffs or trees). The looks are now the original's own builders, ported 1:1 into `examples/curbside-city/island/`
> (its geometry code copied, its GLSL written in TSL) and pinned to the original run headlessly — see section 0.
> Sections 1–7 describe the first pass; where they disagree with section 0, section 0 is what ships.

## 0. Take 2: the original's builders, ported 1:1

| Original | Port | What it draws |
| --- | --- | --- |
| `world/roadGraph.ts`, `crosswalks.ts`, `junctionShape.ts`, `mapIsland.ts` `graphFromMap` | `island/roadGraph.ts`, `crosswalks.ts`, `junctionShape.ts`, `islandMap.ts` (copies) | the road graph the paving is cut from |
| `render/island/islandPaving.ts` + `roadMarksGlsl.ts` + `pixelFont.ts` | `island/islandPaving.ts` (1 draw) | roads, markings, junctions, sidewalks and kerbs, car parks, driveways, country roads, City legends, decks (flat) |
| `render/island/islandBuildings.ts` | `island/islandBuildings.ts` (3 draws) | every unstyled lot's walls and roofs, piers, rooftop units, shop signs |
| `world/islandField.ts`, `countryGround.ts`, `render/island/islandGround.ts`, `grassGlsl.ts`, `ruralGlsl.ts` | `island/islandField.ts`, `islandGround.ts`, `grassTsl.ts` (1 draw) | land, beach, swash, sea and lakes (caustics, glitter), the country's grounds |
| `render/island/cityLotGlsl.ts` (via `islandGround.ts`' urban branch) | `island/cityGround.ts` (yards in the ground's draw, +1 for the zones) | the City's yards (6.10.1: in the ground, the sea round them), parks, plazas, car parks |
| `world/islandDressing.ts` (buoys), `world/islandWater.ts` `wet` | `island/islandBuoys.ts` | the channel buoys down the causeways and off the long piers (6.10.1) |
| `render/island/sky.ts`, `render/sceneLighting.ts` (fog) | `island/sky.ts` (1 draw) | the sky dome over every map, its horizon the fog's colour (6.10.1) |
| `game/crossing.ts`, `game/crossingRuntime.ts`, `ui/crossingMist.ts`, `index.html` | `crossing.ts`, `crossingRuntime.ts`, `crossingMist.ts`, `index.html` | the crossing between maps over the bridges (6.10.1) |
| `world/islandDressing.ts` (boats, lighthouse, firehouse, police sign, signal heads) | `island/islandModels.ts` | island.glb / props.glb models, instanced |
| `world/forest.ts`, `world/mountainFoot.ts`, `world/relief.ts` | `island/forest.ts`, `island/relief.ts` + `NearModels` | Northridge's trees, undergrowth, rocks, cliff faces, talus, crags (forest.glb, near the player) |

6.10.1's pieces are pinned in `tests/curbsideEdge.test.ts` against `tests/fixtures/curbsideEdge1to1.json` (the
original's buoys and linked roads, run the same way). Pinned in `tests/mapIslandLook1to1.test.ts` against `tests/fixtures/curbsideIslandLook1to1.json` (the original's
`mapIsland`, `islandPaving`, `islandBuildings`, `islandField` + `countryGround` and `buildIslandWorld` bundled with
esbuild and run on the four shipped maps): node discs and edge lengths; the paving's vertex and triangle counts, its
positions and every attribute's sums (kinds, road widths, medians, lanes, flags, stop lines, crossings, City junction
boxes and lane legends); every wall, roof and sign box (position, size, kind, seed, hip, solar panels, paints); the
ground's field (coast, sand and the country's grounds per cell); the boats', lighthouse's, firehouse's and police
sign's places; the mountain foot's every piece; the forest's counts per kind (within a few per cent: the original also
keeps clear of clutter it places at load). Plus one assertion per side-by-side spot.

**Still different, and why.** The lake bridge and Test Lake's overpass are drawn flat (the port's cars drive the map at
ground level; no decks). The yard clutter the original scatters at load (`islandClutter.ts`: shrubs, flamingos,
bins) and its power lines are not ported. The forest is drawn near the player only (110 m on phone, 190 m above) and
without the far LODs or crown sway. Signal heads stand on Low Key, Northridge and Test Lake but their lenses don't glow.
Northridge's highways are deliberately not the original's: `countryRoad`'s highway branch paints pale aggregate, rumble
strips, sealed joints and a concrete shoulder, and `island/highwayDressing.ts` adds the dry verge, guard rail, cable
barrier and limestone cuts (`tests/highwayDressing.test.ts`). The road graph and paving geometry are still the original's.
Traffic keeps off closed roads: it turns round before the barriers, which are solid along the whole row, and the barrels
in front of them fly when hit (`tests/curbsideBarriers.test.ts`).
Lighting and the cameras of the two capture paths differ slightly (the port's overhead camera is a little lower).


1:1 map-builder fidelity fixes across all 4 Curbside maps (**Low Key**, **Northridge**, **Test Lake**, **The City**)
plus engine water integration, built on top of `6.8.0` (`ffbdfec`) without undoing any look-parity work.

---

## 1. What Changed

### Engine Water (Water Addendum)
- **Low Key sea & beach (`examples/curbside-city/islandShore.ts`):** Built directly on 6.8.0's coast-SDF + sand-only-on-land
  foundation, adding Crest Gerstner wave cascades (`DEFAULT_OCEAN_CASCADES`, 2 cascades on `phone`/`low`, 4 on
  `high`/`ultra`), animated **7.0 s shoreline swash** (`reach = mix(0.5, 4.0, beachK)`), **lace foam**
  (`srgb(0.93, 0.97, 0.96)`), **13 m shallow breakers**, **sun glints**, **shallows caustics** (`d < 6 m`, `high`/`ultra`),
  and **rain ripples** (`rainRippleSlope`) while keeping Original Curbside's turquoise-to-deep-blue day and moonlit dark
  night colours (`0` extra draws).
- **Test Lake & map `water` polygons (`examples/curbside-city/mapWater.ts`):** Builds animated Fresnel lake water
  clipped to any map's `water` polygon (Test Lake's central `(75, 75)` radii `(48, 38)` lake, previously silently skipped
  by `cityMap.ts:539-562`), with a baked 2 m shore-distance SDF, shoreline wave damping, sandy lakebed Beer-Lambert depth
  absorption, refracted shallows caustics (`high`/`ultra`, off on `phone`), shore foam, sun glints, and `rainRippleSlope`
  (`1` draw).

### Low Key (`examples/curbside-city/lowKeyBuilder.ts`, `src/world/cityMap.ts`)
- **Curved road tessellation (`edge.via`):** `MapCityBuilder` now tessellates curved centripetal Catmull-Rom road ribbons
  and yellow centerlines for all 42/43 curved Low Key edges (and 157/230 curved Northridge edges) instead of straight
  node-to-node chords. This aligns roads with Original Curbside's `roadGraph.ts`, fixing both the streetlamp in a road
  lane near `(165, -65)` (original lamp at `(161.65, -66.06)` now sits cleanly on the sidewalk) and the stunt ramp
  clipping road node `n23 (80.63, 82.65)`.
- **White sidewalks & kerbs (`lowkey-sidewalks`, 1 merged draw):** `SIDEWALK_W = 3 m` curved concrete ribbons + junction
  aprons (`srgb(0.74, 0.73, 0.69)`, `1.5 m` expansion joints, `0.28 m` white kerb lip `srgb(0.86, 0.85, 0.80)`).
- **Key West cottages (all 200 lots, 2 instanced draws):** Replaced generic residential boxes (`skipLotBuildings: true` on
  Low Key while keeping all `CollisionWorld` OBBs) with `lowkey-cottage-walls` (12 pastel `LOWKEY_WALLS` hexes, `0.45 m`
  crawl-space lattice, lap/board-and-batten/shingle siding, white corner boards & eave frieze, front accent door, 2 front
  windows with glazing bars, **louvred shutters on 55% of houses**) and `lowkey-cottage-roofs` (`8` `LOWKEY_ROOFS` hexes,
  gable & **45% hipped** pitched roofs, `0.35 m` overhang, standing-seam tin/shingles, attic vent, **22% solar panels**).
- **Low Key 23 neon signs (`lowkey-neon-signs`, 1 instanced draw):** Exact 23 sign hex palettes (`KEY LIME PIES` `#b6ff4f`,
  `SUNNY SIDE DINER` `#ff5a7a`, `LOW TIDE BAR` `#3fe0ff`, `GULL GAS` `#ffd23f`, `USED CARS` `#ffd23f`, etc.) with
  day/night board crossfade, glowing border, and flicker.
- **6 boat slips (`map.slips`):** Parsed in `cityMap.ts` (`MapSlipDef` in `src/world/mapTypes.ts`) and batched into the
  pier wood mesh (`0` extra draws) with Original Curbside's `0.3 m` deck / `0.28 m` square pilings dimensions.
- **Parking-lot bunting (`lowkey-bunting`, 1 merged draw):** Festive red/yellow/blue pennant strings across `USED CARS`'s
  parking pad (`10 m` span, `0.7 m` parabolic sag, 16 alternating triangles).

### Northridge (`src/world/mountainRelief.ts`, `src/world/propInstancer.ts`)
- **All 46 rural & mountain prop kinds (`forest.glb`):** Extended `PropInstancer.upgradeFromGlb()` to accept multiple GLB
  packs (`props.glb` + `forest.glb` on Northridge), unlocking all 46 previously missing Blender-authored Northridge
  landmarks and props (`sawmill`, `barn`, `silo`, `ski_lodge`, `covered_bridge`, `wigwam_burner`, `chairlift_tower`,
  `drive_in_screen`, `lookout_tower`, `mine_entrance`, `tunnel_portal`, `car_stack`, `car_crusher`, `gas_canopy`,
  `church_steeple`, `water_tower`, `chainsaw_bear`, `guard_rail`, `split_rail_fence`, etc.) with distance culling on phone.
- **3D Mountain Relief (`src/world/mountainRelief.ts`, 1 draw):** Exact 1:1 port of Original Curbside's `relief.ts` +
  `reliefMesh.ts` built directly from Northridge's 29 `mountain` polygons (replacing flat `y = 0.01` polygons via
  `skipFlatMountains: true`): 8 m signed-distance grid (16 m on `phone`), exact piecewise-linear `PROFILE` up to `96 m`
  with ridge/saddle noise, baked hill-shade, treeline conifer canopy, 3 m rock contour ledges, scree foot bank, and
  snowline.

### The City (`src/world/pixelFont.ts`, `examples/curbside-city/cityNeon.ts`, `examples/curbside-city/curbsideWorld.ts`, `src/world/urbanTextures.ts`)
- **5×7 Pixel Font (`src/world/pixelFont.ts`):** Exact 28-glyph (`A–Z`, `&`, `'`) bitmap table matching Original
  Curbside's `pixelFont.ts`, now used on shopfront awnings (`cityNeon.ts` & `curbsideWorld.ts`) and City road-surface
  lane words (`BUS`, `STOP`, `SLOW`, `ONLY`, `XING` via `buildPixelWordQuads`).
- **Road markings:** Added 5×7 pixel-font `BUS`/`STOP`/`SLOW`/`ONLY`/`XING` lane legends and multi-direction turn arrows
  merged into the existing white road-marking draw (`0` extra draws), keeping Neon Mile's 6-colour rainbow crossings.
- **Roof surface detail (`cityNeon.ts`, `0` extra draws):** Upgraded flat roofs to TSL `roofDetailMaterial()` with tar
  felt seams, gravel speckle, standing-seam metal + skylights, garden timber deck + planter beds with flowers, membrane
  2 m welded sheets + walkway pads, helipad landing circle + yellow ring + white `H`, Hospital red cross, Police blue
  band, Arts murals (11%), and Downtown ring logos (12%).
- **Painted billboard adverts by day (`cityNeon.ts`, `0` extra draws):** Added Original Curbside's 4 procedural daytime
  billboard designs (stripes+roundel, smiling face, concentric target, sunset bands + copy bars + ink border) with
  `day = 1 - smoothstep(0.25, 0.75, night)` crossfade.
- **Window style (`src/world/urbanTextures.ts`):** Switched all 3 facade PBR generators from `16×16` tiny windows per
  tile to `8×8` large windows (`~3.0–3.25 m` floor/bay spacing, matching Original Curbside's `DISTRICT_STYLES`).

### 7.0 Split Cycle & 6.7.1 Leftovers
- **Broke the 4th and final import cycle (`world/cityMap.ts ↔ world/propInstancer.ts`):** Extracted `Pt2`, `MapPropDef`,
  `MapSlipDef` into leaf `src/world/mapTypes.ts` (`kit:urban`), added cycle-regression assertion to
  `tests/dependencyRules.test.ts` (5/5 pass).
- **HUD Phone pill background apply:** Routed `applyTier()` in `examples/curbside-city/main.ts` through
  `pipeline.setQualityAsync(t, tierLook(t))` so clicking the HUD Phone pill shows `"Applying graphics settings…"` and
  never freezes the main thread.
- **Night dark ground-floor window stipple:** Fixed the root cause in `src/world/worldLight.ts` (`addLivingWindows`
  `floor(dot(positionWorld.xz, ng.xz) * 0.5 + 0.25)` chattered across integer lot coordinates per pixel, and
  `cellsPerTile` was `16` instead of `8`) + raised glass roughness to matte-satin `0.44` (`112/255`) in
  `urbanTextures.ts`. Verified 100% clean in `port-city-night.png`.

---

## 2. Per-Map Draw & Triangle Counts (Quadro P1000, WebGPU)

| Map | Phone Draws (budget `< 165`) | Phone Tris (budget `< 310k`) | High Draws | High Tris |
| --- | ---: | ---: | ---: | ---: |
| **The City** | **90** | **207.4k** | 295 | 1,129k |
| **Low Key** | **76** | **110.0k** | 241 | 933k |
| **Northridge** | **72** | **195.3k** | 343 | 1,044k |
| **Test Lake** | **50** | **75.7k** | 338 | 655k |

All 4 maps stay well under the Phone budget (`< 165 draws`, `< 310k tris`). `bench:ci` passed across all 7 Phone
scenarios on both WebGPU and WebGL 2.

---

## 3. Day & Night Visual Evidence (Quadro P1000, WebGPU, High)

| Map | Day (`hour = 13.0`) | Night (`hour = 22.5`) |
| --- | --- | --- |
| **Low Key** | ![Low Key day](map-fidelity/port-lowkey-day.png) | ![Low Key night](map-fidelity/port-lowkey-night.png) |
| **Northridge** | ![Northridge day](map-fidelity/port-northridge-day.png) | ![Northridge night](map-fidelity/port-northridge-night.png) |
| **Test Lake** | ![Test Lake day](map-fidelity/port-testlake-day.png) | ![Test Lake night](map-fidelity/port-testlake-night.png) |
| **The City** | ![City day](map-fidelity/port-city-day.png) | ![City night](map-fidelity/port-city-night.png) |

---

## 4. 1:1 Fixture Comparisons (`tests/mapFidelity1to1.test.ts`)

Bundled Original Curbside's `countryProps.ts`, `relief.ts`, `pixelFont.ts`, and `districts.ts` via `esbuild` and pinned
their outputs in `tests/fixtures/curbsideMapFidelity1to1.json`:
- **Low Key:** 200 lots, 13 piers, 7 boats, 6 slips, 190 pads, 1,008 props; cottage hip/shutter/siding/solar/roofH match
  to `< 1e-5`; `USED CARS` bunting coordinates match to `< 1e-3`; all 23 neon sign hexes pinned.
- **Northridge:** all 50 prop kinds (925 instances) + 16 sampled `mountain` polygons match Original `bakeRelief()` within
  `< 0.5 m`.
- **Test Lake:** central `water` (`28` verts, `5,704.9 m²`) and `sand` polygons pinned.
- **The City:** `PIXEL_FONT_TABLE` (196 entries = 28 × 7 rows) matches `pixelFont.ts` bit-for-bit.
- **Golden snapshot:** `mapLowkey` in `tests/examples/__fixtures__/curbside-sim-golden.json` re-captured (`:11151.6480`
  → `:11123.5177`) because Low Key now includes the 6 marina boat slips and Original Curbside's exact pier deck/piling
  dimensions.

---

## 5. Building-Height Audit & Recommendation

`getMapLotHeight(lot)` (`src/world/cityMap.ts:149`) currently scales styled City lots taller than the map JSON's `lot.h`:

| District | Lots | Original Avg `h` | Port Avg `h` | Multiplier | Original Max `h` | Port Max `h` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `downtown` | 204 | 31.42 m | 48.70 m | `×1.55` | 64.0 m | 99.2 m |
| `arts` | 150 | 14.37 m | 16.53 m | `×1.15` | 26.0 m | 29.9 m |
| `oldtown` | 153 | 12.83 m | 13.47 m | `×1.05` | 20.0 m | 21.0 m |
| `industrial` | 265 | 10.67 m | 11.20 m | `×1.05` | 18.0 m | 18.9 m |
| `residential` | 633 | 11.43 m | 12.00 m | `×1.05` | 20.0 m | 21.0 m |

- **Impact of removing the multipliers:**
  - **Collision:** Lowers 1,405 `CollisionWorld` OBB heights (relevant for helicopter flight ceiling, rocket/grenade arcs,
    and jump-ramp roof landings).
  - **Sightlines:** Opens up Downtown street canyons in 1P/chase views and reduces top-down perspective occlusion of cars
    behind tall towers.
  - **Phone triangles:** **0 triangle change** (same box geometry, only vertical vertex scale changes).
- **Recommendation:** **Keep `getMapLotHeight()` unchanged in `6.8.x`/`6.9.0`** (as instructed) so existing top-down
  camera clearances and heli/rooftop gameplay stay consistent; if switching to `1.0×` authored heights in `7.0`, pair it
  with a top-down camera pitch/altitude check and re-capture `mapCity` golden snapshots.

---

## 6. What's Still Different & Why

- **Left for Phase 6 (per spec):** Street-lamp light streaks on wet roads at night, ground steam vents, dynamic weather
  transitions, road puddles, and body-water interaction (`WakeField` for cars/swimming).
- **Northridge cabins:** Northridge's 309 unstyled lots keep `MapCityBuilder`'s timber/hipped roofs (Low Key's 200 lots
  use the dedicated Key West cottage builder); adding Northridge recessed wood porches (`PORCH = 1.8 m`) can be layered
  as a follow-up without changing collision boxes.

---

## 7. Exact `examples/curbside-city/main.ts` Edits (5 Minimal Spots)

1. **Lines 477–478 (`new MapCityBuilder`):** Added `skipFlatMountains: currentMapId === 'northridge'` and
   `skipLotBuildings: currentMapId === 'lowkey'`.
2. **Line 492 (`enhanceCurbsideVisualParity`):** Passed `pipeline.tier` so water cascades/caustics and mountain relief
   grid step scale down on `phone`.
3. **Lines 2409–2413 (`city.props?.upgradeFromGlb`):** Included `forest.glb` alongside `props.glb` when
   `currentMapId === 'northridge'`.
4. **Lines 3960–3974 (`applyTier`):** Routed tier switches through `pipeline.setQualityAsync(t, tierLook(t))` so the HUD
   Phone pill applies asynchronously behind `"Applying graphics settings…"`.
5. **Lines 4735–4741 (`visualParity.update`):** Passed `{ sunDir, night, skyZenith, rain, snow }` so Low Key sea/swash,
   Test Lake water, Low Key neon signs, and Northridge snowline animate every frame.
