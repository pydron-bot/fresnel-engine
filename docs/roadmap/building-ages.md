# Buildings through time

## Audit before the work

Comparison with [Buildings made from rules](production-plan.md#buildings-made-from-rules) at 2ffa4341e. The editor’s [styles](../../examples/studio/buildings/asset.ts), [fields](../../examples/studio/buildings/controls.ts) and [editor](../../examples/studio/buildings/editor.ts) are the baseline. An individual style means an editable, reopenable recipe. A detail inside the factory does not count as its own style.

| Plan | Offered in the designer | Missing or partial at the baseline |
| --- | --- | --- |
| First cottage | Timber cottage | One period |
| First two neighbours | Key West house, corner shop with flats | Only these two have footprint choices |
| City streets | Row house, brick walk-up, apartments, small hotel, shop with flats, diner, parking garage | No separate terrace or block assembly in this picker |
| City centre | Glass high-rise, stone setback tower | Office tower, department store, hospital, police station, fire station, station hall |
| Industry | Factory with sawtooth roof, movable hall, shed and office, tanks and chimneys | Independent warehouse, brick mill, workshop, power station, refinery, silos and tanks, container yard, cement works and cold store |
| Road and waterfront | Gas station, motel | Boathouse and roadside repair garage. Parking garage serves a different purpose |
| Hills and landmarks | Cabin, church | Town hall |

| Requested control | Available at the baseline | Gap |
| --- | --- | --- |
| Straight, L, U, corner | Straight, L and corner on Key West and shop | U missing, other styles fixed |
| Width, depth, storeys, storey height | Yes, type limits hide fixed values | No per-floor height list |
| Roof shape and pitch | Pitch on Key West, factory, church and cabin, cottage rise and overhang | Shape follows the style |
| Window rhythm and style | Bay count and measured spacing | No independent window style chooser |
| Door and porch | Porch on Key West, motel and cabin | Door follows the style |
| Materials, palette, wealth | Finish, palettes on some styles, cottage timber patterns | Wealth missing, no per-part material pick here |
| Wear, year and upkeep | Manual wear on some styles | Neither date nor maintenance history |
| Evening lighting | Lighting in showcase scenes | No per-building lighting schedule in the picker |
| Signs and awnings | Sign text on selected types, awning extent on shop and diner | No sign layout tool |
| Seed, locks, handles | Dice, per-field holds and on-building handles | Handles cover dimensions, not all settings |
| Tower controls | Up to 60 floors on glass towers, setbacks, glass, base, machines | No independent floor taper graph |
| Industry controls | Docks, tanks, chimneys, yard activity, shed, hall and office placement | No arbitrary pipe network |
| Streets and interiors | Town and room tools elsewhere in Studio | No street or furnishing editor inside this picker |

## What changed

Open [the cottage](../../examples/features/buildings/index.html?style=cottage), choose **Settings**, and set **Year built** and **Year viewed** to 1500. Slide the viewing date forward to 1900, 2000 and 2100. Lower **Upkeep** for ivy, increase **Wealth** for richer trim. The dates stay in order. Passing the other date moves it too. Period details come from the construction date. Age drives repairs and a projecting window bay after 45 years. A new building at the end of the slider has no centuries of wear.

Studio → New → Building designer has the same controls with undo, redo and save. **Original** leaves legacy geometry and paint untouched. Moving any one control opts into the four settings. The starting values are 1900, 2000, 50 and 55. The former manual wear still controls fine stains. The history adds broader shade, repair panels over a measured roof face and growth at the street wall where a suitable surface is found. These details adapt to the actual walls. Small or complex fronts may omit them.

- Key West and corner shops add a U footprint with a continuous street wall and a rear courtyard. Three slabs leave the court open, including at the roof.
- **Civic and commercial** styles add an office tower, department store, hospital, police station, fire station, station hall and town hall.
- **Industrial** variants add warehouse, workshop, mill, power station, refinery, silos, container yard, cement works and cold store.
- **Road and water** add a repair garage and boathouse. Place the boathouse over the shore in Studio. It does not create water.

These are fittings built on the existing structural families. The station hall has a barrel roof, clock and columns. The container yard adds a gantry, cables and suspended load. New structures share the host's walls, collision, floor layout and controls. Fittings have no separate collision or moving parts. At distance, fittings simplify or disappear when they would exceed the remaining budget. There are no new interiors or changes to towns in games. The period treatment is stylised. It does not turn a hospital into a historically accurate medieval building.

```ts
import { buildStreetHouse } from '../../src/experimental/buildings/street';
import { useRecipe } from '../../src/experimental/buildings/uses';

const station = buildStreetHouse({
  ...useRecipe('station'),
  history: { built: 1900, viewed: 2100, wealth: 82, upkeep: 8 },
});
console.log(station.counts);
```

## Check it

Run `npm test -- tests/buildingAges.test.ts tests/buildingDimensions.test.ts tests/studioBuildings.test.ts` and `ROADMAP_SHOTS=/tmp/ages node scripts/building-ages.mjs`. The latter changes dates on the showcase and in Studio, undoes and redoes upkeep, saves the station hall as a GLB, places it, reloads and checks the editable settings. Use `--phone` or `--high` for separate runs.

| Software Chromium | Aged cottage, full scene | Second site, full scene | Studio station hall alone |
| --- | ---: | ---: | ---: |
| Phone, WebGL 2, 390 × 844 | 6 draws, 52,936 triangles | Hospital, 6 draws, 16,087 triangles | 2,693 triangles |
| High, WebGPU, 1080 × 700 | 6 draws, 52,936 triangles | Container yard, 15 draws, 11,268 triangles | 2,693 triangles |

Full scenes include landscape and other props. The generator enforces 15,000 / 3,000 / 300 per building before returning the mesh. These are geometry counts on software graphics, not hardware timings.

[Old cottage](building-ages/phone-cottage.png) · [Studio on phone](building-ages/phone-designer.png) · [Container crane](building-ages/high-yard.png)

## Compare the same building

Open a single building or the cottage. The shared lab bar switches quality while keeping the style and seed. Use Panel → Age, maintenance and repairs or T to compare with the original unaged geometry. This demonstration starts with a century of wear. Edited dates return when the switch comes back on. The switch and default dates belong to the example. Undated scenes in Studio retain their original appearance.
