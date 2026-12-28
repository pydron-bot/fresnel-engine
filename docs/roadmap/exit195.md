# Exit 195 in daylight

Run the examples with `npm run dev` and open `features/towns/index.html?seed=17`.
Use **Above** to see the exit, follow the road uphill past **Ramp** and **Main St**, then visit **Homes**.
Drag to turn the view. Pinch or scroll to change the distance. Tap a view again to reset it.
Select 4, 17 or 39 to compare the same viewpoint in another layout. Copy the address to share a seed and viewpoint.
**Plans** opens the earlier three-way study of what could fit inside the original 80 m strip.

## Real terrain, imagined town

The ramp and carriageways come from the Night Drive route. The town is fictional.
The extract in `examples/town-study/exit195.json` stores heights in centimetres from
[USGS 3DEP, 1/3 arc-second DEM](https://data.usgs.gov/datacatalog/data/USGS%3A3a81321b-c153-416f-98b7-cc8e5f0e17c3),
tile n39w092. The sampling interval is roughly 8 by 10 metres here. Centimetres are the storage unit,
not the survey accuracy. To take the same window from the current USGS edition, run
`python scripts/exit195-ground.py` with NumPy and rasterio installed. Check the diff and the registration
test before accepting a newer edition. No remote terrain service is needed to view the scene.

The local registration in `survey.ts` aligns the DEM to existing route elevations over km 150–162.
It applies near this exit only. The test compares 693 overlapping samples near the junction.
The origin is the westbound carriageway beside the off-ramp tip. Positive x runs eastbound,
positive z uphill, and the renderer uses negative z and a 328 m height datum.

## What the rules do

`townBlocks` tests positions for five crossings and rejects climbs over 7.5% and streets more than
1.25 m from the measured ground along the centre line. Side roads can loop back or stop.
Fuel and lodging face each other first, then shops, a diner and homes. House lots have room for a drive.
The terrain blends into the graded streets and level foundations. The same building recipes and daylight
shadows as the district viewer provide the street elevations.

This is a standalone town study. The highway connections are for viewing. The drive still ends at its original
ramp and the viewer does not route traffic or write Studio projects.

## Checks

```sh
npm test -- tests/townPlan.test.ts
node scripts/studio-towns-smoke.mjs
node scripts/studio-street-smoke.mjs
```

Use `--preview` after `npm run build:site` to check the production pages. With `ROADMAP_SHOTS` set to an
existing directory, the scripts save the review views there.
