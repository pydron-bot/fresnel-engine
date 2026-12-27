# Buildings from rules

A few numbers make a house: kind, width, depth, floors, roof, and a seed. The same numbers give the same house. Cottages, shops, brick walk-ups, apartments, factories, parking garages, stone and glass towers come out of the same rules, each at four levels of detail, and a whole street shares one mesh and one picture.

Try it at `/features/buildings/index.html`. It opens with a harbour town at dusk that rises from the ground. **New town** rolls another one. The row at the bottom has every kind on its own; **Settings** has its rules, with a lock beside each, and **Shape** puts handles on the building. In Studio, New → Building designer makes one for your own world.

| Address | Shows |
| --- | --- |
| `?` (nothing) | The town by the water |
| `?style=cottage`, `village` | One timber cottage, forty of them |
| `?style=keys`, `shop`, `brick`, `apartments`, `factory`, `garage`, `stone`, `tower` | One building with its rules |
| `?style=mixed`, `city`, `skyline` | A shop street, a city street, sixty towers |
| `&tier=phone`, `&backend=webgl` | The phone's version, WebGL 2 |

The sky, the sea, the ground and the street lamps belong to the page, not to the engine. The rest of this document follows the work in the order it was done. It began with a cottage.

## One timber cottage at four distances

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

Run `npm run dev` and open `/features/buildings/index.html?style=cottage`. Drag to orbit, pinch to move in and use the circular arrow to frame the scene again. Choose **Settings** to change the recipe. **Next** advances the seed by one. **Four distances** holds the four meshes side by side. **Village** plants 40 houses on terraces at different heights.

- `?style=cottage&seed=7` opens the front left view described above.
- `?style=cottage&compare&evening` shows the windows in the evening light.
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

The three handovers centre on 21, 58 and 138 m. The close and middle meshes share a complementary screen pattern within 12% of the first boundary. The next two transitions use smooth fades. A group of 1–40 sites shares batches for solids, room glass and distant pictures, plus a fourth for painted walls during the middle to far transition. A single 2048² RGBA sheet costs 16 MiB before mipmaps. It holds hand-coded material patterns, four elevations per house and 16 views around each roof. The two closest azimuths blend. These views assume a low camera. At high angles a horizon picture cannot show more of the roof. At long zoom the 48-pixel village pictures are softer than the 168-pixel pictures used for one to four houses. The sheet is baked on the CPU during setup. Rest points allow loading to yield between houses, but a single bake can still take more than a frame.

## The village and the doorway

The [village](studio-proof/cottage-lane.png) follows a lane around a common. Forty cottages face the bend from different setbacks. Each [garden](studio-proof/cottage-plants.png) has a low fence, flower beds and an opening aligned with the door. These are decorations in the example. A game supplies its own sites to `villageSteps`. The lane and fences have no game collision.

[Seed 7 at three ages](studio-proof/cottage-weathering.png) shows the front above the rear for wear 0, 0.5 and 1. The seed selects plaster, timber, shutters and thatch separately. Weather dulls the finishes, greys the straw and leaves patches on the slope most exposed to the north (world −Z). Turn the site through π radians and the moss changes sides. The chimney cut shares the roof's texture coordinates.

[Noon at the threshold](studio-proof/cottage-threshold.png) shows a pool of sunlight across the planks and reflected light on the inside back wall. This is a soft projection in the material. It uses the door position and the direction the house faces. It adds four bytes per solid vertex at noon and no draw. It does not simulate moving shadows or indirect lighting. Evening keeps the lamplight.

### Phone distance check

[25, 60 and 140 m, before and after](studio-proof/cottage-unzoomed.png) uses a landscape 844 × 390 viewport, one pixel per CSS pixel and camera zoom 1. Open the image at its native size. The first two rows come from dd7409f0 and the last two show the revision. Each pair shows the same seed on its own, then with the smaller village texture slots. Only the page controls and surrounding terrain were cropped.

At the last two distances, a screen pattern alternated between different windows at adjacent pixels. In addition, details narrower than one pixel fell between samples when baking the smaller images. The revised painter takes four samples per pixel for the elevations and small portraits. The new fade overlays the painted wall on the solid house and blends the horizon view over the far mesh. The sill and dark opening stay together.

| Mean alternating component | 60 m before | 60 m now | 140 m before | 140 m now |
| --- | ---: | ---: | ---: | ---: |
| Single | 35.5 | 8.7 | 43.8 | 9.1 |
| Village slots | 35.5 | 8.7 | 49.5 | 12.5 |

The check compares the sums of the two diagonals of each 2 × 2 square inside a fixed crop on the facade, then averages their absolute differences in green channel values. Fine details also register, so judge the window colours and silhouettes in the picture. The script also checks that some of the floor and rear wall are brighter than their shaded neighbours. To reproduce the comparison, save `actual-size.png` from the same command at dd7409f0 in a separate directory and set `COTTAGE_BEFORE` to its full path on the second run.

```sh
export ROADMAP_SHOTS="$(mktemp -d)"
xvfb-run -a node scripts/cottage-review.mjs
```

## Pictures and reproduction

The following eight sheets record the first cottage before the village and daylight changes. The tests below capture the same subjects with the current materials.

Compare the [original from its front left](https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500) with [our seed 7 at noon and in the evening](studio-proof/cottage-light.jpg). The reference has a thicker ridge and more garden clutter. Our silhouette uses a bound ridge and an irregular cut edge. The deep blue shutters and flower boxes frame a real opening. The first rectangle that looks like a brown door from above is the plank floor beyond it. See the [doorstep](studio-proof/cottage-doorstep.jpg).

- [Seeds 1–8 in reading order](studio-proof/cottage-seeds.jpg) keep the same dimensions. Check the stack, plaster, shutters and planting.
- [6 × 4.8 m and 12 × 9 m](studio-proof/cottage-sizes.jpg) show one and two storeys.
- [Four distances side by side](studio-proof/cottage-compare.jpg) forces each mesh. [The approach](studio-proof/cottage-distances.jpg) uses the real switch distances. The orbit radii in reading order are 5, 25, 80 and 300 metres. Optical zoom is `max(1, radius / 18)` for inspection. The counter includes the meadow.
- [Touch layouts](studio-proof/cottage-phone.jpg) show the portrait preview and controls above landscape and comparison.
- [Forty terraces](studio-proof/cottage-village.jpg) shows WebGL 2 above WebGPU, before loss on the left and after recovery on the right.

```sh
npm test -- tests/cottage.test.ts tests/cottageView.test.ts tests/cottageLane.test.ts
export ROADMAP_SHOTS="$(mktemp -d)"
xvfb-run -a node scripts/cottage-smoke.mjs
ROADMAP_SHEETS="$ROADMAP_SHOTS" node scripts/cottage-sheets.mjs
```

The last command lays out the captures beside the new screenshots. The browser check uses a phone profile. It sweeps 26 camera positions and approaches four garden gates, destroys the WebGPU device or loses the WebGL 2 context, waits for frames from a new renderer and repeats. Both software backends reached **7 draws, 160,836 triangles and zero new render pipelines** on both passes. The limits are 165 draws and 310,000 triangles. These are submissions after warm-up. Frame rates, thermal load and physical phone recovery remain unmeasured.

## Three kinds of neighbours

At `/features/buildings/index.html` choose [Key West](studio-proof/street-keys.jpg) (`?style=keys`), [corner shop](studio-proof/street-shop.jpg) (`?style=shop`) or [mixed street](studio-proof/street-mixed.jpg) (`?style=mixed`). Press **Shape** on a single lot, then drag [the three handles](studio-proof/street-handles.jpg) for width, depth and floor count. Under **Settings** press **Lock** beside any rule to keep it through **Roll what is not locked**. Edits remain available even when held. Choose a straight, L or corner footprint. Pitch and porch belong to the house, sign and awning to the shop. Try comparing the four distances from left to right. Evening lights change with the seed.

```ts
import { inSteps } from 'fresnel-engine';
import { buildingDesign, buildStreetHouse, districtSteps, rollDesign } from 'fresnel-engine/experimental';

const base = buildingDesign({ kind: 'shop', footprint: 'corner', sign: 'BOOKS' });
const recipe = rollDesign(base, new Set(['sign', 'footprint']), 41);
const building = buildStreetHouse(recipe);
const district = await inSteps(districtSteps([{ x: 0, z: 0, building }], 19));
scene.add(district.mesh);
district.update(camera); // each frame before rendering
district.dispose(); // on leaving
```

**What was specific to the cottage?** The old plan required one rectangle and four elevations. Its renderer inferred bounds from a pitched roof, identified the back wall by depth, looked for one front door and used a fixed set of pigments. A shop has no thatch. An L needs six exposed edges. The parcel builder instead collects faces, facade descriptions, floors and collision boxes. The timber cottage keeps its original rules and fingerprint. Both renderers share the same triangle limits. The street mixes the batches.

The three detailed meshes share an atlas with eight projected views per lot. Each building contributes two triangles on the horizon. The close model adds recessed glazing, parallax rooms, shutters, posts and rails. The street places the shops in pairs, with blank end walls touching. The interiors of the two new styles are empty shells. Far details and angles switch discretely. The browser paints the atlas, so signs depend on installed fonts. Seeded geometry and collider data require no renderer. The 4096-square sheet for a district costs 64 MiB of RGBA pixels before browser copies. One to four lots use 1536 square.

### Wall colour

[Seed 7, village slots](studio-proof/cottage-wall.png) shows the front at 12, 35, 85 and 220 m with the same scale, fog disabled. Near to horizon, mean sRGB values over a 496 × 140 pixel crop are (133,120,101), (132,121,103), (130,120,102), (131,124,106). The larger slots gave the same first three and (130,121,104) at the horizon. Before adjusting filtering, the far row was (128,117,99). The larger visible difference was local contrast where dark beams meet pale plaster. Elevations now resolve edges in linear light, with a little sharpening inside the slot. The smallest portraits still lose fine muntins.

```sh
npm test -- tests/street.test.ts tests/cottageLane.test.ts tests/cottageView.test.ts
SMALL=1 WALL=/tmp/wall.png xvfb-run -a node scripts/building-wall.mjs
export ROADMAP_SHOTS="$(mktemp -d)"
xvfb-run -a node scripts/district-smoke.mjs
xvfb-run -a node scripts/district-smoke.mjs --webgpu
```

## City and industry

Pick a kind at the bottom or open the page with one of these query strings. Use **From 300 m** to set an exact orbit radius without changing lens zoom. The **Hour** control re-paints the windows of the tower. A late shift leaves fewer desks lit than the start of the evening.

| Selection | What to try |
| --- | --- |
| `?style=tower` | The [sidewalk](studio-proof/city-sidewalk.jpg), [one block back](studio-proof/city-tower.jpg) and [evening](studio-proof/city-tower-dusk.jpg). Change 20–60 floors, lobby height, share of glass, setbacks and roof machines. |
| `?style=skyline` | Sixty towers at [dusk](studio-proof/city-skyline.jpg) and by [day](studio-proof/city-skyline-day.jpg). |
| `?style=brick`, `?style=apartments` | [Walk-up with fire escape](studio-proof/lot-brick.jpg) and [balconies on an apartment block](studio-proof/lot-apartments.jpg). |
| `?style=city` | Forty lots with five styles, by [day](studio-proof/lot-city.jpg), [at dusk](studio-proof/lot-city-dusk.jpg) and [from 300 m](studio-proof/lot-city-300.jpg). |
| `?style=factory` | Three buildings by [day](studio-proof/lot-factory.jpg), [at dusk](studio-proof/lot-factory-dusk.jpg) and [from 300 m](studio-proof/lot-factory-300.jpg). Move the office, shed and works along their strips. Vary the roof teeth, docks, tanks, chimneys and freight. |

Build any style with `buildStreetHouse({ kind: 'tower', floors: 54, glass: 0.85, setbacks: 3 })` and pass the result as a lot to `districtSteps`. To make the factory, use `buildStreetHouse({ kind: 'factory', docks: 4, office: 2, shed: -3, tanks: 3 })`. Offsets in metres run along local Z. The hall, shed and office have separate floors and wall boxes. Their supply pipes follow the outbuildings. Docks and yard decoration have no physics. The tower lobby is open and its upper floors are painted. The stairs, balconies, service equipment and water reflections are visual details.

Triangle counts for one default parcel, without scenery. The factory row includes all three buildings. These counts come from `tests/street.test.ts`. The shop uses its default straight footprint here, while its page opens with a corner cut.

| Type | Close | Middle | Far | Horizon |
| --- | ---: | ---: | ---: | ---: |
| Key West | 4,294 | 654 | 86 | 2 |
| Shop | 468 | 320 | 88 | 2 |
| Glass tower | 4,024 | 1,256 | 232 | 2 |
| Brick walk-up | 3,352 | 488 | 144 | 2 |
| Apartments | 4,056 | 628 | 116 | 2 |
| Factory site | 2,188 | 898 | 124 | 2 |
| Stone tower | 6,982 | 1,566 | 266 | 2 |
| Garage | 3,448 | 1,648 | 134 | 2 |

### Street detail

Try the [stone tower](studio-proof/revised-stone.jpg) with its stepped crown [after dark](studio-proof/revised-stone-dusk.jpg) at `?style=stone`. In the [glass tower](studio-proof/revised-sidewalk.jpg), the generator samples the tone and roof height of a lot facing each elevation. The reflected horizon shifts with the viewer. It is an approximation, so moving cars and the background scenery do not appear in it. [Factory bays](studio-proof/revised-factory-dusk.jpg) now have whole panes. A brick course including its mortar is 75 mm. The pattern fades with screen resolution. Near windows are inset 15 cm and use the same room shader as the cottage within 28 m. On tall buildings this detail covers the low floors. The rooms are an optical effect.

For [open decks](studio-proof/revised-garage.jpg), choose `?style=garage`. **Drive up** follows the [ramp](studio-proof/revised-garage-up.jpg). **Brake** stops, **Reverse** backs down, and **Outside** leaves the car. The **↑** and **↓** keys work too. Starting with Reverse puts the car at the top. This is a guided test, with the front and rear axle heights setting the pitch. In code, use `garageTrack(recipe, metres)` for the route and `parkingHeight(recipe, floor, x, z)` in local coordinates for a floor or ramp height. A slot over empty space returns undefined.

The skyline uses four draws including the sky and waterfront. The five-style street walk hit eight draws and 56,339 triangles with no new pipelines. Both are software Chromium measurements. For each backend use an empty output directory.

```sh
export STYLES="brick apartments city tower skyline factory stone garage"
ROADMAP_SHOTS="$(mktemp -d)" xvfb-run -a node scripts/district-smoke.mjs
ROADMAP_SHOTS="$(mktemp -d)" xvfb-run -a node scripts/district-smoke.mjs --webgpu
```

## Studio building designer

[Key West](studio-proof/build-desktop-start.jpg) · [Phone tower](studio-proof/build-phone-tower.jpg) · [Two seeds](studio-proof/build-desktop-lots.jpg) · [Offline](studio-proof/build-phone-published.jpg)

Open Studio, create or open a project, and choose **Edit in Studio**. Use **New → Trail valley** for a world with a path. Then choose **New → Building designer**.

1. Swipe the style row to choose a cottage, Key West house, corner shop, walk-up, factory yard, stone tower, apartment building, glass tower or garage.
2. Orbit with a drag. Zoom by pinching or scrolling. Drag ↔ for width, ↗ for depth, ↕ for floors and ⌃ for a pitched roof or rooftop equipment where available. Focus a handle and use the arrow keys for fine adjustments. Each drag is one undo step.
3. Change the finish tint, wall scheme and details in the panel. The controls depend on the construction. Try **Roof rise** on a cottage or **Glass share** on a tower. **Lock** keeps a setting through **Vary design**. **Roll seed** changes only the seed. Locks apply while the designer is open.
4. Choose a name and **Save building**. Select it in Assets. **Place in scene** references this model. **Edit building** updates it in place for every linked copy. **Place with seed** and a different whole number from 0 to 4294967295 make an independent model and place it in one undo step. Each variation keeps the source ID for provenance. It stays usable if the source is removed.
5. In Worlds, placement first tries an empty spot along a row ahead of the start. On slopes it samples the footprint across tile boundaries and adds a Foundation child. Move and rotate the object to suit the site. Adjust the foundation if you resize the building or move to another slope. The tool does not grade land, clear vegetation, build roads or test the whole footprint for collisions.
6. Export the project ZIP to keep editing. **Publish game → Single file** bundles the near model for offline play. To build that same file from the ZIP, run `node dist/cli.mjs export project.zip --preset single --out town.html` after `npm run build`.

The GLB stores the daylight mesh, a PNG, vertex colours and the recipe in `asset.extras.fresnelBuilding`. The portable model is static. The live district's changes of detail, time of day, room shaders, glass reflections and garage driving route stay in the district renderer. Reusing one model shares the file. Each new seed adds another file. For a large skyline, use the batched street renderer above.

Run `npm run build`, `npm run build:site`, then `node scripts/studio-buildings-smoke.mjs --preview`. The check exercises the bundled Studio by touch and mouse, reloads both seed values, compares the published file with the CLI output and opens it offline. Omit `--preview` to use the development server.

## Distance and display

The district and cottage pages both honour `?tier=phone` and `?tier=high` with pixel ratio caps of 1.3 and 1.8. They choose Phone for a coarse pointer when no tier is requested. The street page shows the tier beside the backend. The road continues through a cross street beyond each end of the block.

[Skyline at 380 m](studio-proof/skyline-380.jpg) · [Halfway between levels](studio-proof/brick-transition.jpg). Each glass tower stores the mean linear colour of every floor in the atlas margin at dusk. Beyond four pixels per bay or floor in the direction of shrinking size, the shader starts mixing towards this strip. At two pixels the mix reaches 72%. Full replacement made narrow faces look blank. No new draw is needed. Billboards keep their baked views.

The closest two levels share an eight-metre transition. A complementary screen-space mask trades coverage in sixteenths. A slight stipple is visible on rails during the transition. The index count still changes when a model enters or leaves this band, while its first or last contribution is only one pixel in sixteen. In the 40-lot walk, the trade cost 60,933 peak triangles including the extended road, up from 56,339, with eight peak draws and zero additional render pipelines on either software backend.

Run `STYLES="city skyline" node scripts/district-smoke.mjs` and repeat with `--webgpu`. The test checks header clearance at 844 × 390, tier selection, the progression of near coverage through 100%, 75%, 50%, 25% and 0%, and captures the skyline at three camera offsets when `ROADMAP_SHOTS` is set.
