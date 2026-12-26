# One timber cottage at four distances

The [1500 cottage](https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500) is the first home in the [gallery](https://files.threepipe.org/s/meadow-eras-01/designs.html?r=11). From above its front left corner, the chimney breaks the left end of a rope-bound, honey-coloured ridge. Deep eaves cast shade over pale plaster, dark diagonal braces and a centred door. The flowers, lantern and stacked firewood give the front a human scale. Our first house should read from that angle and from the threshold.

## What to spend

The default scene (seed 7, 8.40 × 6.48 m) reported **432,135 triangles** including planting, site and contents. In a live browser I traversed visible meshes after Ready, divided the index count (or position count) by three and multiplied by instance count. These are named batches, not draw counts or an estimate from the pictures. The rows are a subset. Unnamed meshes and shared materials like oak cannot reliably be assigned to a part.

| Part | Original triangles | Close ≤15,000 | Middle ≤3,000 | Far ≤300 |
| --- | ---: | --- | --- | --- |
| Plinth, steps | 16,710 + 216 | Stone courses, level approach | Painted stone | Wall base |
| Infill, timber, paired braces | 2,260 + 4,320 + 1,296 | Posts, rails, braces | Flat beams | Painted elevation |
| Door, trim | 660 + 1,404 | Clear doorway, deep jambs | Same passage | Dark inset |
| Window frames, glass, lead | 7,560 + 120 + 1,440 | Recesses, shutters, room shader | Flat panes and frames | Painted panes |
| Thatch, cut ends, ridge | 55,104 + 2,926 + 1,176 | Uneven straw hem, bound ridge | Same pitch and edge | Textured planes |
| Chimney stones, cap | 3,702 + 108 | Masonry and coping | Same outline | Simple stack |
| Woven hazel, wildflowers | 40,800 + 36,278 | Small doorstep planting only | Colour accents | In the wall paint |

**Horizon** uses a two-triangle picture of the same house. Keep the footprint, roof pitch, eave line, chimney, palette and light direction together as the camera retreats. Compare at 5, 25, 80 and 300 m. Batch the walls and window glass across a village and warm the pipelines before walking.

## Rules

Use plain TypeScript functions. A style owns its openings, joinery and roof. Shared code handles seeded variation, surfaces, collision data, distance selection and rendering. Another style can supply its own builder through the same interface. A grammar parser and interpreter would add a second authoring system before we have a second style.

Build in resumable steps with no scene. Bound each opening by its own bay, reserve a clear approach before ornament, and cut the stack into one slope. Keep the door at floor level and expose collision separately from visible detail. The rules and painted surfaces are original. The reference source was inspected for scale and composition only. No reference code, art, images or run-time package ships with the cottage.

## Try it

Run `npm run dev` and open `/features/buildings/index.html`. Drag to orbit, pinch to move in and use the circular arrow to frame the scene again. Choose **Edit house** to change the recipe. **Roll** advances the seed by one. **Compare** holds the four meshes side by side. **Village** plants 40 houses on terraces at different heights.

- `?seed=7` opens the front left view described above.
- `?compare&evening` shows the windows in the evening light.
- `?village=40&tier=phone&backend=webgl` forces WebGL 2. Omit `backend=webgl` to try WebGPU first.

### Make a house

```ts
import { inSteps } from 'fresnel-engine';
import { houseSteps, timberCottage, villageSteps } from 'fresnel-engine/experimental';

const rest = () => new Promise<void>(done => requestAnimationFrame(() => done()));
const house = await inSteps(houseSteps(timberCottage, { seed: 7, width: 8.4, bays: 3 }), rest);
const { floor, walls, openings } = house.plan;
const view = await inSteps(villageSteps([{ house, x: 0, y: 0, z: 0 }]), rest);

// Use the game's scene, WebGPURenderer and camera.
scene.add(view.group);
await view.warm(renderer, scene, camera);
// Each frame, after the camera moves and before rendering
view.update(camera);
// When the whole neighbourhood leaves play
view.dispose();
```

For immediate generation use `buildCottage({ seed: 7 })`. It produces the same plain data. Keep the recipe with its generation number. Generation 1 uses counter-based variation and rounds panel coordinates to 0.01 mm. The first fingerprint covers the whole default house, including its layout and four meshes. Another style supplies its own recipe validator, plan and mesh functions through `BuildingStyle`. The current painter expects a timber cottage.

The origin is the middle of the ground floor. Y is up and the entrance faces positive Z. Dimensions are in metres. `floor` and `walls` are local axis-aligned boxes. The front wall splits around a 0.96 × 2.16 m door. Use the same translation and yaw as the site when making physics shapes. A second storey adds another row of bays. Only the ground floor supports walking. Window interiors come from the engine room shader. There are no stairs, upstairs colliders or furnished rooms.

| Setting | Allowed values |
| --- | --- |
| Seed | Integer from 0 to 4,294,967,295 |
| Width and depth | 6–12 m and 4.8–9 m |
| Floors and height per floor | 1 or 2, each 2.6–3.5 m |
| Roof rise and overhang | 1.5–4.2 m and 0.24–0.65 m |
| Front bays | 3, 4 or 5 |
| Pattern | `plain`, `braces` or `cross` |
| Chimney and wear | Boolean and a number from 0 to 1 |

### Distance and cost

| Mesh | Default | Highest in 360 lots | Limit |
| --- | ---: | ---: | ---: |
| Close | 4,152 | 9,470 | 15,000 |
| Middle | 772 | 1,760 | 3,000 |
| Far | 96 | 96 | 300 |
| Horizon | 2 | 2 | 2 |

The three handovers centre on 21, 58 and 138 m. Within 12% of a boundary, complementary screen patterns split coverage between neighbours. A group of 1–40 sites shares three batches for solids, room glass and distant pictures. A single 2048² RGBA sheet costs 16 MiB before mipmaps. It holds hand-coded material patterns, four elevations per house and 16 views around each roof. The two closest azimuths blend. These views assume a low camera. At high angles a horizon picture cannot show more of the roof. At long zoom the 48-pixel village pictures are softer than the 168-pixel pictures used for one to four houses. The sheet is baked on the CPU during setup. Rest points allow loading to yield between houses, but a single bake can still take more than a frame.

## Pictures and reproduction

Compare the [original from its front left](https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500) with [our seed 7 at noon and in the evening](studio-proof/cottage-light.jpg). The reference has a thicker ridge and more garden clutter. Our silhouette uses a bound ridge and an irregular cut edge. The deep blue shutters and flower boxes frame a real opening. The first rectangle that looks like a brown door from above is the plank floor beyond it. See the [doorstep](studio-proof/cottage-doorstep.jpg).

- [Seeds 1–8 in reading order](studio-proof/cottage-seeds.jpg) keep the same dimensions. Check the stack, plaster, shutters and planting.
- [6 × 4.8 m and 12 × 9 m](studio-proof/cottage-sizes.jpg) show one and two storeys.
- [Four distances side by side](studio-proof/cottage-compare.jpg) forces each mesh. [The approach](studio-proof/cottage-distances.jpg) uses the real switch distances. The orbit radii in reading order are 5, 25, 80 and 300 metres. Optical zoom is `max(1, radius / 18)` for inspection. The counter includes the meadow.
- [Touch layouts](studio-proof/cottage-phone.jpg) show the portrait preview and controls above landscape and comparison.
- [Forty terraces](studio-proof/cottage-village.jpg) shows WebGL 2 above WebGPU, before loss on the left and after recovery on the right.

```sh
npm test -- tests/cottage.test.ts tests/cottageView.test.ts
export ROADMAP_SHOTS="$(mktemp -d)"
xvfb-run -a node scripts/cottage-smoke.mjs
node scripts/cottage-sheets.mjs
```

The last command lays out the captures in `docs/roadmap/studio-proof`. The browser check uses a phone profile. It sweeps 26 camera positions, destroys the WebGPU device or loses the WebGL 2 context, waits for frames from a new renderer and repeats. Both software backends reached **6 draws, 123,386 triangles and zero new render pipelines** on both passes. The limits are 165 draws and 310,000 triangles. These are submissions after warm-up. Frame rates, thermal load and physical phone recovery remain unmeasured.
