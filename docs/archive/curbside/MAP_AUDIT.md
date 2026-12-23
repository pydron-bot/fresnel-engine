# Curbside 1:1 Map Quality Audit (`6.7.1`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: a snapshot of 6.7.1.** Work on the gaps it lists followed in 6.8.0–6.10.1: `MAP_FIDELITY.md` describes what was done and what is still open.

**Scope:** Read-only comparison of Fresnel Engine `6.7.1` (`1f95bc6`) vs. Original Curbside (`github.com/pydron-bot/curbside`) across all 4 maps: **Low Key**, **Northridge**, **Test Lake**, and **The City**.  
**Methodology:**
1. Byte-level JSON parity check between the original's `src/world/maps/*.json` and Fresnel's map JSONs (`examples/curbside-city/maps/city.json`, `examples/public/assets/curbside/maps/{lowkey,northridge,testlake}.json`).
2. Static audit of `src/world/cityMap.ts` and `src/world/propInstancer.ts` against every map surface, lot style, pier/boat/slip/pad, and prop kind.
3. Side-by-side Quadro P1000 WebGPU screenshots (`docs/map-audit/`). *(Colour & tone grading intentionally excluded — covered by `6.8.0`.)*

---

## Executive Finding: JSON Parity = 100%, Rendering Parity Gaps

All 4 map JSON files in Fresnel are **100% byte-identical** to Original Curbside:

| Map | JSON Identical | Road Nodes / Edges | Lots | Props | Surfaces | Piers / Boats / Slips | Pads / Parking |
|---|:---:|---:|---:|---:|---|---|---|
| **Low Key** | Yes (`148,177 B`) | 28 / 43 | 200 | 1,008 | `land(1), sand(1)` | 13 / 7 / 6 | 190 / 132 |
| **Northridge** | Yes (`175,588 B`) | 179 / 230 | 309 | 925 | `land(1), woods(4), meadow(6), gravel(4), dirt(3), gorge(2), mountain(29)` | 0 / 0 / 0 | 144 / 125 |
| **Test Lake** | Yes (`19,563 B`) | 15 / 20 | 92 | 37 | `land(1), sand(1), water(1)` | 0 / 0 / 0 | 0 / 6 |
| **The City** | Yes (`918,221 B`) | 290 / 545 | 1,405 | 7,788 | `paved(1), park(23), plaza(11), carpark(7)` | 0 / 0 / 0 | 0 / 6 |

Every visual defect below comes from **how `src/world/cityMap.ts` and `src/world/propInstancer.ts` interpret the identical JSON**.

---

## 1. Low Key (Most Thorough — Ranked by Visibility)

![Original Low Key](../../map-audit/orig-lowkey-spawn.png)
![Port Low Key — The Strip Chase](../../map-audit/port-lowkey-strip-chase.png)
![Port Low Key — Piers & Driveways](../../map-audit/port-lowkey-piers-overhead.png)
![Port Low Key — Beach 1P](../../map-audit/port-lowkey-beach-1p.png)

| Rank | Issue | Evidence (Screenshot / Coords) | Likely Cause (`file:line`) | Fix Size |
|---:|---|---|---|---|
| **1** | **Northern pine/spruce cone trees on a tropical Key** — `tree_tall` renders as dark-green multi-tier pine cones beside palms instead of tropical bougainvillea / poinciana / broad-canopy trees. | `port-lowkey-strip-chase.png` `(10, 0)`, `port-lowkey-beach-1p.png` `(245, -10)` vs. blooming red-orange canopy trees in `orig-lowkey-spawn.png` | `src/world/propInstancer.ts` maps `tree_tall` globally to conifer cones with no coastal/island biome switch. | **S** |
| **2** | **No sidewalks or curbs along avenues & grass medians** — asphalt lanes end abruptly on flat green grass; driveway/parking `pads` float 4 cm above grass with raw uncurbed edges. | `port-lowkey-spawn-overhead.png` `(-51, -10)`, `port-lowkey-piers-overhead.png` `(165, -65)` vs. crisp white concrete sidewalks & median curbs in `orig-lowkey-spawn.png` | `src/world/cityMap.ts:530-620` only builds `map-pads` at `y = 0.04` and skips coastal road-edge sidewalk strips & curb extrusions. | **M** |
| **3** | **Boxy generic apartment blocks instead of Key West cottages** — all 200 lots lack `lot.style` and fall through to `styles.residential` boxes with stretched 2×2 window grids, flat-shaded pyramid roofs, no porches/stilts/railings/doors, and floating green awning bars. | `port-lowkey-strip-chase.png` `(10, 0)`, `port-lowkey-beach-1p.png` `(245, -10)` | `src/world/cityMap.ts:806-866` (`isCottageLot = !lot.style` reuses `styles.residential` box geometry with a simple hip roof instead of original `islandBuildings.ts` porches/gables/shutters). | **L** |
| **4** | **Beach sand stamped with concrete sidewalk tile grid** — `sand` surface uses `sidewalkMaps` normal/roughness tiling. | `cityMap.ts:587` (`biome-sand-surface`), visible along shore in `backdrop-lowkey-high-1p.png` | `src/world/cityMap.ts:587`: `addMergedPbrSurf(sandGeos, sidewalkMaps, 0.03, 'biome-sand-surface')` passes `sidewalkMaps` instead of a granular sand texture. | **S** |
| **5** | **6 boat `slips` completely ignored & pier/boat placement rough** — `lowkey.json` defines `slips: 6` (marina boat slips) which are never parsed or drawn. | JSON audit (`slips: 6`) + `src/world/cityMap.ts:142-145` (no `slips` field on `CityMapData`) | `src/world/cityMap.ts:142-145, 625-700` parses `piers` and `boats` but omits `map.slips`. | **S** |
| **6** | **Stunt ramp overlapping road node at `(81, 83)`** — a green-striped ramp mesh clips directly into the player car at the edge road node. | `docs/gpu-retest-671/backdrop-lowkey-high-1p.png` `(81, 83)` | `examples/curbside-city/main.ts` ramp placement snaps to road nodes without clearing spawn/edge intersection radii. | **S** |
| **7** | **Streetlamps & trash bins inside road lanes / curbs** — streetlamp pole stands inside the asphalt lane at `(165, -65)` and trash bin sits flush on the road edge at `(10, 0)`. | `port-lowkey-piers-overhead.png` `(165, -65)`, `port-lowkey-strip-chase.png` `(10, 0)` | Missing sidewalk width offset on coastal maps (`cityMap.ts` road half-width vs. `lowkey.json` prop kerb offsets) + 4 prop kinds (`hydrant`, `mailbox`, `trash_bin`, `bench`) using fallback proxy boxes. | **M** |
| **8** | **Missing parking-lot bunting / pennant banners** — Original Low Key strings festive coloured triangle pennants across Strip parking lots. | `orig-lowkey-spawn.png` (bottom-right parking lot) vs. bare lot in `port-lowkey-strip-chase.png` | Not yet ported from original `src/world/island/islandProps.ts`. | **S** |

---

## 2. Northridge (Ranked by Visibility)

![Port Northridge — Town Chase](../../map-audit/port-northridge-town-chase.png)

| Rank | Issue | Evidence (Screenshot / Coords) | Likely Cause (`file:line`) | Fix Size |
|---:|---|---|---|---|
| **1** | **47 of 50 Northridge prop kinds are missing / unrendered** — landmarks (`sawmill`, `wigwam_burner`, `barn`, `silo`, `ski_lodge`, `chairlift_tower`, `drive_in_screen`, `covered_bridge`, `lookout_tower`, `mine_entrance`, `tunnel_portal`, `car_stack`, `car_crusher`, `gas_canopy`, `church_steeple`, `water_tower`, `chainsaw_bear`, `guard_rail`, `split_rail_fence`, etc.) are absent from `cityMap.ts` and `propInstancer.ts`. | Static JSON vs. `src/world/` audit (47/50 kinds unmatched) + bare grass yards in `port-northridge-town-chase.png` `(-10, 20)` | `src/world/propInstancer.ts` only implements urban City prop kinds; Northridge rural/mountain prop kinds fall through or are skipped. | **L** |
| **2** | **29 `mountain` polygons rendered as flat `y = 0.01` ground decals** — instead of elevated mountain slopes/ridges, `mountain` surfaces lie completely flat at road height. | `src/world/cityMap.ts:546, 560` + flat horizon inside map bounds in `port-northridge-town-chase.png` | `src/world/cityMap.ts:546`: `s.kind === 'mountain' ? 0.01` merges mountains into `biomeFlatGeos` with zero elevation profile. | **M** |
| **3** | **309 unstyled lots look identical to Low Key's boxes** — cabins, lodges, and town shops all reuse the same beige boxy facade + pale hip roof (`styles.residential`). | `port-northridge-town-chase.png` `(-10, 20)` (identical walls/windows to Low Key's houses) | `src/world/cityMap.ts:806-866` has no mountain/timber-cabin lot style when `!lot.style`. | **M** |
| **4** | **No roadside sidewalks/shoulders on town streets** — asphalt meets flat green/grey ground with pedestrians walking on bare lawn beside the curb. | `port-northridge-town-chase.png` `(-10, 20)` | Same missing non-urban road shoulder/curb generator in `src/world/cityMap.ts:530-620`. | **M** |

---

## 3. Test Lake (Ranked by Visibility)

![Port Test Lake — Overhead](../../map-audit/port-testlake-lake-overhead.png)

| Rank | Issue | Evidence (Screenshot / Coords) | Likely Cause (`file:line`) | Fix Size |
|---:|---|---|---|---|
| **1** | **Central `water` surface polygon is completely dropped** — `testlake.json` defines `surfaces: [land, sand, water]`, but `cityMap.ts` has no `s.kind === 'water'` handler! | Static audit (`NOT referenced in cityMap.ts: ["water"]`) + `src/world/cityMap.ts:539-562` | `src/world/cityMap.ts:539-562` handles `land/sand/woods/meadow/gravel/dirt/gorge/mountain` and silently skips `water`. | **S** |
| **2** | **Sand beach uses `sidewalkMaps` concrete grid** — same bug as Low Key (`cityMap.ts:587`). | `src/world/cityMap.ts:587` | Replace `sidewalkMaps` with sand material on `biome-sand-surface`. | **S** |
| **3** | **Crosswalk stop-line offset & bare road apron** — white stop bar slightly overlaps crosswalk stripes near `(-20, 0)`. | `port-testlake-lake-overhead.png` `(-20, 0)` | `src/world/cityMap.ts` crosswalk setback constant vs. narrow 2-lane testlake intersections. | **S** |

---

## 4. The City (Ranked by Visibility)

![Port City — Spawn Overhead](../../map-audit/port-city-spawn-overhead.png)

| Rank | Issue | Evidence (Screenshot / Coords) | Likely Cause (`file:line`) | Fix Size |
|---:|---|---|---|---|
| **1** | **16 urban prop kinds rely on generic/fallback instancing or GLB-only overrides** — `cafe_table`, `hydrant`, `bench`, `trash_bin`, `mailbox`, `planter`, `parking_meter`, `newspaper_box`, `recycling_bin`, `shopping_cart`, `bike_rack`, `bollard`, `dumpster`, `tyres`, `old_sofa`, `old_fridge` are not explicitly modeled in `propInstancer.ts` (some are substituted by GLBs in `examples/curbside-city/`). | Static audit (`city.json`: 34 prop kinds, 16 unmatched in `src/world/propInstancer.ts`) | `src/world/propInstancer.ts` covers lamps/trees/carts/hedges; street-furniture fallbacks depend on external GLB pack load. | **M** |
| **2** | **Night dark glass stipple noise (noted in Task 11)** — ground-floor dark reflective windows show high-frequency noise stippling at night (`docs/gpu-retest-671/headlights-1948.png`). | `docs/gpu-retest-671/headlights-1948.png` (lower-right building facade) | Building glass material roughness/SSR interaction in `src/world/cityShading.ts` / post SSR. | **S** |
| **3** | **Map edge transition** — Rustwater Docks road terminates straight into a flat grey concrete apron before the Nature Kit tree line (`docs/gpu-retest-671/backdrop-city-high-1p.png`). | `docs/gpu-retest-671/backdrop-city-high-1p.png` `(0, 512)` | No perimeter guard rail / seawall / curb edging along the playable outer boundary in `src/world/cityMap.ts`. | **S** |
