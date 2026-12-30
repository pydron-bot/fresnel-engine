# Studio buildings at dusk

[Day and evening for all 16 styles, with near and distant triangle counts](landmarks/day-evening.jpg)

Open a scene or world, then **New → Building designer**. Pick a style, drag the size arrows, lock the settings to keep, and use **Vary design**. Save and choose **Place in scene**. With the selection cleared, use **Inspect → Time of day → Evening**. The setting belongs to the scene or world and follows it into Play and published games. Switch back to **Day** to restore the original lighting.

| New style | Buildings page query | Wall width × depth, metres | Floors | Distinctive details |
|---|---|---|---|---|
| Motel | `?style=motel` | 13–54 × 7–19 | 1–3 | Room doors, cooling units, outdoor galleries and stairs |
| Gas station | `?style=fuel` | 10–38 × 6–22 | 1 | Market shelving, canopy, one pump island per 6.2 m of frontage, minimum one |
| Diner | `?style=diner` | 9–32 × 6–16 | 1 | Ribbed barrel roof, hanging lamps, booths and chrome bands |
| Small hotel | `?style=hotel` | 12–38 × 10–26 | 3–6 | Portico, balconies, stepped crown |
| Row house | `?style=row` | 5.5–12 × 7–21 | 2–4 | Blind party walls, window boxes, flues and dentils |
| Church | `?style=church` | 7–18 × 10–36 | 1 | Buttresses, coloured glazing and louvred steeple |
| Mountain cabin | `?style=cabin` | 6–17 × 6–18 | 1–2 | Joined timbers, attic, snowy roof and porch |

Dimensions describe the enclosed building. Canopies, steps and galleries project beyond the walls. Allow 13 m in front of the gas station. Upper storeys are exterior details. Layouts do not add usable interiors or fuel interactions.

## Portable models

Saving a building bakes its daytime appearance into the default GLB mesh. A second mesh shares the same material and texture sheet. The file also includes a PNG emissive map with deterministic room lights and a marker in the asset extras. The open garage has no enclosed rooms. Other viewers get the default daytime model. Existing files still load unchanged. Open an old building in the designer and save a new copy to add lights and distance detail.

In Studio, each instance chooses its detail independently. At 3.5 times the model's bounding-box diagonal (at least 42 m), the renderer switches to the smaller mesh. A 12% return margin prevents flicker at the boundary. Both meshes stay resident while the asset is loaded. This saves triangles at a distance and costs extra storage and memory. The room lights are emissive and do not illuminate the ground.

## Local checks

- `npm test -- tests/studioLandmarks.test.ts tests/buildingDimensions.test.ts tests/studioBuildings.test.ts`
- `npx vite-node scripts/building-range.ts` checks all dimension steps at high and low density.
- `BUILDING_STYLES=motel,fuel,diner,hotel,row,church,cabin node scripts/building-dimensions.mjs /tmp/sizes --sheet` renders each design at three sizes.
- `BUILDING_PROOF=/tmp/day.jpg node scripts/studio-building-lights.mjs` saves and loads every style, checks the distant mesh and the return to close detail, and renders both times of day. Add `--webgl` to use WebGL 2.
