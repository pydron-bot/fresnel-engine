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
