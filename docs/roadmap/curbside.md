# Curbside game and rendering guide

[Game releases](../../examples/curbside-city/CHANGELOG.md) · [Port Sterling](curbside-studio.md#port-sterling) · [Map editor](curbside-studio.md) · [Offline and upgrades](curbside-standalone.md) · [Plan](../../plan.md#games-and-test-scenes)

## 0.99.13 · Driving and the Proving Ground

- Balanced is the default. See [driving profiles and the practice route](curbside-drive.md) to compare steering and test a wet lane change.

## 0.99.12 · Half the shader building while loading

- **Faster loading.** Cars, props and street furniture of the same kind share the work of preparing their shaders, which was the longest part of loading on an iPhone.
- **Less to do while loading.** The game compiles 20 fewer shaders on a phone, building shadows no longer work out every window, and the moon is drawn up faster. How much sooner a phone starts is still to be measured.
- **Session report.** It now lists each step of loading, so a slow start can be traced.
- **Offline edition.** A downloaded update starts the next time you open the game.

- **Rolling back keeps your progress.** An older version that finds a newer save now sets it aside instead of starting over it, and the newer version picks it up again when it returns.
- **No black flash when a graphics setting changes.** The last picture stays up while the new one is prepared.
- **Session report.** With `?fresneldev=1`, the Debug panel saves the whole session as a file: frame times by half minute, what each long frame waited for, quality changes, memory where the browser gives it, and a session the phone cut short.
- The debug panel lets go of the page when you travel to another map, and names the graphics chip on WebGPU where the browser allows it.

- **Recorded sound.** Guns, explosions, crashes, glass, horns, doors, skids, footsteps, water, fire and the helicopter are now recordings, with several takes of the common ones, panned to where they happen and duller with distance.
- **Engines.** The car you drive plays recorded engine layers that follow its revs and load; vans, buses, trucks and the fire engine have a diesel of their own. The nearest traffic can be heard passing.
- **Sirens you can place.** Police, ambulances and fire engines each have their own siren, coming from the vehicle itself.
- **Streets with a sound.** City and country, day and night, the sea near the shore, and rain.
- **Voices.** Passers-by say their speech bubbles aloud, and police dispatch reads out the call and the district.
- **Emergency vehicles keep to the road.** Ambulances, fire engines, tow trucks and police answer calls along the streets, pass queues with their sirens on, and the tow truck hauls the wreck away. They no longer cut through buildings.
- **A new fire engine** with roller-shutter lockers, a pump panel, a hose bed and a stowed ladder.
- Headlights no longer grow into big yellow balls up close, traffic lights show red, amber and green on their own boxes instead of a floating white ball, and speech bubbles stay clear of the score panel.
- The recordings add 2.9 MB, fetched after the game has started and kept for offline play. Until they arrive the earlier synthesised sounds play.

- The chase camera answers to your driving. It falls back as you pull away and closes in as you brake, drops toward the road and widens at speed, leans into turns, and jolts when you hit something or land. "Reduce shake & flashes" turns all of that off.
- Tyre smoke billows, hangs behind a slide and takes the colour of the light. On medium and up, dust and wet-road spray do the same.
- Hard hits throw a spray of sparks, and grinding along a wall at speed leaves a stream of them.
- Blown-up cars, snapped lamp posts and broken walls shed glass, torn panels and rubble. That was part of Street Detail only.
- Explosions and gunfire now shake the overhead view too, and motion blur starts earlier and goes further.

- Every street in town has raised kerb stones, with joints and tyre scuffs. They drop flush at crossings and driveways, curve round the corners, line the boulevards' medians, and are painted red beside fire hydrants.
- Roads look used: stone chips up close, oil where cars wait, grime along the gutter, iron drain grates, and fallen leaves and paper against the kerb.
- About twice as many cars are parked along the streets: 30 on phones and 54 on every other tier.
- Puddles have soft edges and mirror the street: dark walls and lit shop windows at a distance, the sky underneath you. They were flat grey patches.
- The palms and planters along the City's main avenue, once part of Street Detail only, are there for everyone.

- Everyone in the city has a new body. Sleeves, trousers and shirts are whole garments that bend at the elbow, knee and waist, where people used to be made of separate stiff pieces.
- People have real faces: a jaw, a nose, lips, eyes with whites and lids, and hair with a hairline. Hands have fingers and shoes have soles.
- Clothes have shape and shade: jackets with zips and collars, short sleeves, a belted coat that swings with the legs, soft backpacks, bags on a strap that lies across the chest.
- People standing about put their weight on one leg, breathe and look around. Some fold their arms or put a hand on their hip.

- Every car has a clear coat that mirrors the street. By day it carries the sky and the skyline; at night, signs, lit windows and street lamps slide over the bodywork as you drive.
- Bodywork shades as curved panels instead of flat facets, and car windows reflect the sky instead of showing black.
- Headlights throw soft pools on the road with no hard edges. Their flares sit on the lamps themselves and no longer show through the car from behind.
- Cars sit on the road with a soft shade under them, and neon underglow stays off in daylight.
- Maps test driven from Fresnel Studio get the City's shopfronts too.

- Daylight has a warm sun and cool blue shade now, in place of one flat mauve wash. Sunlit walls, awnings and pavements stand clear of the shaded side of the street, and golden hour is richer.
- The sky lights the streets and buildings as well as the cars, so walls take the colour of the sky they face.
- Buildings sit on the pavement with a soft shade at their foot, on phones too.
- Midday haze starts farther out, so the city reads for longer down a street.
- On High and Ultra, night signs no longer burn out to white, and walls the sun only grazes have lost their streaks.

- Every building in The City has set-back windows with furnished rooms behind the glass. By day the panes mirror the sky and the rooftops across the street. At night each room has its own lamp, or a television.
- Shopfronts, balconies, cornices and lettered signs now line the streets in normal play, on phones too. They were only in the Street Detail preview.
- Roofs have coping, shops have a ledge above them and the Glass Heights towers have metal fins between their windows.
- Windows fit each wall, so none is cut off at a corner or a roof.

Review route and story checks, inspect live objectives and review a test log. Publish a portable .fdirector campaign with the street map, scores, cinematics and voice clips.

Order missions, require earlier jobs and continue from the last completed objective. Test Lake’s three-part Dead Air campaign takes a pirate station back on air.

Add timed voice clips, effects and captions. Attach Studio scores to the opening, driving and pursuit phases.

Stage characters and vehicles, choose animations and costumes, and play the opening on location before dialogue begins. Pause or skip a shot and return to the driving camera.

Preview camera tracks in Studio. Scrub between shots, frame an actor, change focal angle and move through cuts or eased transitions.

Write radio dialogue in Director, connect replies and let the player choose a route. Dead Air has a shortcut to the broadcast deck.

Create missions on four Curbside street maps. Place, order and test objectives, set time limits and rewards, and require a stop, escape, arrival on foot or drive through a marker.

Live driving and combat events advance job and frenzy counters. Named objectives reserve nearby actors from the existing pools, follow the remaining targets on GPS and reject unrelated events. Combo challenges use the highest chain. Chaos Run receives score awards once.

The showcase now uses a separate copy of campaign progress. A replacement installed at the classic path copies the old wallet and four map saves once, keeping the source for rollback. Other installations retain separate profiles. In Curbside Studio, use Activities to edit existing jobs, dialogue, races, payphones, package locations and timed challenges.

Switch to a 30 FPS display cap during play while retaining the fixed 60 Hz simulation. Turning it off restores the normal display rate.

Reduce shake and flashes in Display or Settings and Save. The game starts with the device preference for reduced motion and remembers your override.

Wet asphalt catches the sky at grazing angles. Rain changes the reflected colour and roof lights. Phone shaders skip rain ripple calculations.

Police follow the actual rear bumper, disengage after ramming and search in sectors. Traffic slows near wrecks. Pedestrians react based on distance, bravery and where they are looking.

All 25 vehicle types use one Blender pack. Traffic and police wheels turn with their signed travel. The smallest distant proxies omit wheels.

Low Key and Northridge now start at their authored locations. Look for locally planted vegetation and new landmark models. Custom test drives use your chosen spawn.

Five districts have distinct gateway signs, lighting and new planting. The Curbside inspector can show an orbitable 3D preview of street props.

Start on Main Street facing the new gateway. The Studio map includes lakeside planting, a wooded avenue and a mountain skyline.

In Studio Worlds, select several objects, rotate or resize them, duplicate a group, snap to a grid and scatter a grove. The classic importer can now open multi-megabyte models.

[Open the map editor](https://deeek.org/fresnel-engine/studio/curbside.html) · [Authoring guide](curbside-studio.md)

Open any of the four maps in Studio. Find and replace street props, adjust buildings, move roads and test-drive the draft with separate progress. Studio Worlds also opens Blender models and stores them in portable world files.

### RC19 · Breaking contact

[One star](https://deeek.org/fresnel-engine/curbside-city/index.html?escape=1&view=chase&seed=17) · [Two stars](https://deeek.org/fresnel-engine/curbside-city/index.html?escape=2&view=chase&seed=17)

Press Gas to start. Turn a corner or duck behind a building. The stars blink while officers search, and the turquoise bar shows progress toward losing one star. Getting spotted resets it. While hidden, crossing the circle boundary changes how fast the bar fills and preserves progress.

| Stars | Patrol limit | Search radius | Outside, per star | Hiding inside, per star |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1 | 42 m | 4 s | 8 s |
| 2 | 2 | 60 m | 6 s | 12 s |
| 3–5 | 4 / 6 / 7 | 110 / 140 / 170 m | 15 / 18 / 21 s | Leave the circle |

These are base times once evasion starts. A new one- or two-star report gives dispatch 2 or 3 seconds to respond. It points units at the report location until an officer spots you. Units at those levels attempt arrest without gunfire. A single report of an empty-car theft adds 0.18 heat. A bystander must see you and speak to give police a tip or send them the wrong way. Tips have a 24-second cooldown. Scripted missions may assign stars directly.

### RC19 · Vehicle fire

[Daylight](https://deeek.org/fresnel-engine/curbside-city/index.html?blast=1&view=chase&hour=16&seed=17) · [Night](https://deeek.org/fresnel-engine/curbside-city/index.html?blast=1&view=chase&hour=21&seed=17)

Leave the controls alone to watch a parked car burn through a shortened fuse. It uses the same explosion, lighting, fracture and damage code as play. Move or turn the camera to take over. The blast combines one animated core with world-space particles, delayed ignition, ground dust and cooling soot. The shader reads extra noise channels from an existing texture sample. The phone preset keeps the fire and dust in the same particle batch and reduces emission for chained blasts.

```sh
npm run build:demo
xvfb-run -a npm run test:curbside:response
xvfb-run -a npm run test:curbside:response -- --webgl
```


### Sound from where things are

Sirens, traffic, crashes, the helicopter, bars, fires and brooks are heard from their own side and distance, dulled behind houses, and they fall in pitch as they pass. The sea comes from the coast, and streets and tunnels echo a little. Music, radio, voices on the phone and the menus stay in the middle. **Settings → Audio → 3D sound** turns it off at once. A phone plays 16 sounds at most, a computer 24; the least audible one goes first. The code is the engine's [3D sound](../GUIDE.md#3d-sound); `npm run test:sound-space` measures it.

### RC18.2 · Sound and touch controls

Sound starts on the first tap or key press. Settings now has a saved Sound switch, a test chime and larger controls. Swipe to scroll while Done stays in reach. In **Pause → Settings → Audio**, choose **Test sound** to check the SFX level without restarting the radio or engine. If the button says **Sound off**, turn Sound on. If it says **Raise SFX**, move the SFX slider above zero. Both game editions show the Curbside version under About.

The radio and game effects share the engine's Web Audio context. The game retries suspended or interrupted audio on input, and the saved Sound preference remains independent of pausing and quality changes. The browser test measures both output signals before and after a pause, plays the preview, reloads muted and checks recovery.

```sh
npm run build:demo
npm run test:curbside:sound
npm run test:curbside:sound -- --webgl --standalone
```

### Blender cars on every route

Curbside 0.84.2 loads the eight Blender replacement models by default across normal play, After Hours and the offline edition. The showcase cover and Street Detail button now open the same teal sports car. Race rules, driving physics and the other vehicle types are unchanged.

In [regular play](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase), look for the Sports GT’s rear wing, rear window louvers, split red lamps and twin exhausts. Open [Street Detail](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=sports&hour=17.5) for the full storefront and vegetation pack. On the ordinary route, `window.curbsideDemo.detail.coachwork` reports the loaded cars independently of `detail.enabled`. Set `detail=0` for the old fleet. A missing or incomplete pack also leaves the old fleet intact.

### RC18.1 · Distance transitions

Fresnel keeps the wind weights, paint, decal coordinates and wheel pivots that Curbside uses on distant meshes. The simplifier copies linked vertex data from a single sample per cluster, so a part ID stays paired with its original color. Instanced traffic state still comes from the culler. Try the [gust preview](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&breeze=gust&hour=16&seed=17) and drive toward a palm. To compare with full geometry, add `&nolod`.

### RC18 · Park gardens and breakable storefronts

[Park garden](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&park=1&hour=16.5&seed=17) · [Shop collapse](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&collapse=1&hour=16.5&seed=17)

The park link pans across the flower bed for eight seconds. Drive or look to resume immediately. Normal city play also uses the new landscaping. Antigravity supplied the original grass and mulch. Blender exports the WebP pair at 512 px for Phone and Low (131 KiB transfer, about 2.67 MiB including mips) and 1024 for larger tiers (562 KiB, about 10.67 MiB). A single draw adds nearby flowers within 31 m of a rectangular bed. Use `materials=0` to compare the procedural fallback. The new grass covers city parks. Other regions retain their own vegetation.

The collapse link frames an actual bay and triggers one wall impact after two seconds. Up to six loose components on Phone and Low, or sixteen elsewhere, can fall at once. The opening and framing follow live crater slots, including resets and recycling. Buildings keep their original collision and structural shells. Check `window.curbsideDemo.detail.damage` for affected bays, falling parts and a running count of releases. For the browser checks use `npm run test:curbside:detail -- --park` and `npm run test:curbside:detail -- --collapse --webgl` after `npm run build:demo`.

To use the same rule in another scene, declare anchored parts and list which parts they support. A beam with the default threshold can bridge a missing post. A balcony requiring both posts falls on the first loss.

```ts
import { SupportGraph } from 'fresnel-engine/experimental';

const supports = ['left', 'right'];
const graph = new SupportGraph([
  { id: 'left', anchor: true, strength: 1 },
  { id: 'right', anchor: true, strength: 1 },
  { id: 'beam', supports, strength: 1 },
  { id: 'balcony', supports, minSupports: 2, strength: 1 },
]);
graph.hit('left', 1); // ['left', 'balcony']
graph.hit('right', 1); // ['right', 'beam']
graph.reset();
```

To check the phone fixes, launch Shore Leave on Low Key. Visit the coolers in any order and check that GPS returns to the safehouse after three unique pickups. Try driving into a wooden power pole. The post stays attached to its wires. In the city, aim after a blast or a second knockdown during recovery and check both feet. Run `node scripts/curbside-hud.mjs` after the showcase build for 84 layout checks on snapshots of the game's driving and on-foot controls. The script supplies sample mission, dispatch and score messages, rotates the viewport and tests both handedness settings. It needs a display. On headless Linux use `xvfb-run -a`.

### RC17 · Street windows

[Café](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&shop=cafe&hour=16&seed=17) · [Records at night](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&shop=records&hour=21&seed=17)

Open a shop link to see a six-second tracking shot of a real bay. Drive or look to take over. For a custom link use `detail=1&sport=1&shop=florist` or `shop=garage`. The shop, district, lot and bay placement are deterministic. These are flat interiors with a parallax shader. They have no walkable rooms.

The [shop cooker](../../scripts/blender/shops/README.md) packs four source images into one WebP atlas. Phones and Low use 512 pixels per room (126 KiB transfer, about 5.3 MiB including mips), larger tiers use 1024 (351 KiB transfer, about 21.3 MiB). `materials=0` skips both window and street maps. A failed atlas request leaves the Blender glazing intact. In `window.curbsideDemo.detail.fronts`, index 8 is the window instance count.

### RC16 · Wind in the canopy

[Gusts](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&breeze=gust&hour=16&seed=17) · [Still trees](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&breeze=off&hour=16&seed=17)

In Street Detail, compare `breeze=gust` with `breeze=off` at the same seed. Stop and look up at the palms. A passing local storm supplies its measured wind instead of the preview gust. `window.curbsideDemo.detail.canopy` shows the affected batch count, normalized horizontal response and simulation clock.

To reuse the feature, import `CanopyWind` from `fresnel-engine/experimental`. Create one instance, call `wind.attach(props.glbGroup)` after the prop GLBs load and before shader warm-up, then `wind.update(simSeconds, windX, windZ)` with speeds in metres per second. Use upright batches in a world-aligned group. Deflection uses a per-vertex weight and the instanced position, so a reshuffle of visible instances keeps the gusts in place. Collision trunks remain static.

### RC14 · Eight-car garage

[Pickup](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=pickup&hour=16.5) · [Police SUV](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=police_suv&hour=21) · [Taxi](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=taxi&hour=18) · [Wagon](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=wagon&hour=15)

Use `?detail=1&sport=1&vehicle=pickup` or choose `sports`, `muscle`, `police`, `police_suv`, `sedan`, `taxi` or `wagon`. Look through the windscreen by orbiting the parked car. Brake, steer or land a jump to load the corner springs. Hit the same corner repeatedly above 7 m/s impact speed, then visit Pay ’n’ Spray to repair. In the console inspect `window.curbsideDemo.sportDrive` for the measured track and wheelbase, suspension travel in metres, bent corners and the current dent stage (0–3, up to 29 cm of crush).

Only the driven car gets a private deforming mesh. Traffic shares the new shells. Impacts change the visible panels and wheel alignment. Physics uses the existing collision hulls and arcade driving model. The interiors use tinted glazing bands and open sightlines. The first-person gameplay camera stays on the hood. To test a specific model set `VEHICLE=pickup` when running the browser checks below.

### RC13 · Street materials

[Material drive](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=16.5&seed=17) · [Base surfaces](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=16.5&seed=17&materials=0)

The browser requests four mipmapped WebP tiles in one size at startup. Phone and Low use 512 px (168 KiB total transfer, about 5.3 MiB decoded with mips), higher tiers use 1024 px (812 KiB, about 21.3 MiB). The offline bundle contains both. `?materials=0` skips the pack and finish layers. Each missing texture falls back independently. Inspect `window.curbsideDemo.detail.finishes` for the number of affected materials. The glass and paint effects approximate grazing light in the existing shader.

To rebuild, follow the [Blender cooker guide](../../scripts/blender/source/README.md). The `manifest.json` records byte counts and linear means used by `streetMaterials.ts`. If changing the art, recalibrate the shader gains and run `npm test -- tests/curbsideFinishes.test.ts`.

### RC12 · Street lighting

[Wet asphalt](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=22&rain=1) · [Dry asphalt](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=22&rain=0)

Compare the same street with and without rain. Toggle the camera to see the dipped beams widen at low speed. On phones, cones reach 9.6–12.4 m. Desktop cones reach 12–15.5 m. `drawCarLights` accepts `{ headlights: 1, underglow: 0.54, lamps: "phone", wetness: 0.6 }` as its last argument. `wetness` scales the reflection independently of the brake signal. The camera-facing flares and ground effects share the existing glow batch. Hidden traffic no longer casts orphan shadows.

### RC11 · Phone frame pacing

[Battery drive](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&pace=battery) · [Fixed detail](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&pace=fixed)

Phone tier responds to sustained frame times over 23 ms, reducing traffic and prop ranges before scaling each render dimension to 88% then 76% of the device-limited size. Stable intervals below 18.5 ms restore detail one step at a time. The HUD stays at native CSS size. Inspect `window.curbsideDemo.pacing` to see the current limits. Compare `?pace=fixed` to isolate the effect. Benchmarks, smoke runs, full weather and the explicit governor bypass this controller.

For a lower rendering load use `?pace=battery` on any tier. The phone thresholds then become 39 and 35 ms. Set `frameCap: 30` in `EngineLoop` for other games. Manual steps remain unpaced. Run `node scripts/curbside-detail.mjs --battery` after `npm run build:demo` to exercise touch driving.

### RC9–10 · Street Detail

[Day drive](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1) · [Neon drive](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=20) · [Wall impacts](https://deeek.org/fresnel-engine/curbside-city/index.html?impact=1) · [Regular game in rain](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&hour=22&rain=1)

Choose **Street Detail** on the title screen to start in chase view with sport handling. Drag to orbit, or tap the camera while steering to cycle through first person, overhead and chase. Both launches use the new touch handling and softer road reflections. The impact link triggers a wall strike near the player every six seconds for inspection. Normal play generates debris from gameplay events.

### Build and verify the meshes

From the repository root, run the following with Blender 5.2.3. The mesh scripts regenerate about 1.08 MiB of GLBs under `examples/public/assets/curbside/`. The texture cooker also rebuilds both tiers and their manifest. Set `BLENDER` if Blender is outside your path. `--check` compares all 19 outputs byte for byte in temporary storage. Omit it to update changed files after a successful bake.

```sh
npm run blender:curbside -- --check
npm test -- tests/curbsideCoachwork.test.ts tests/curbsideSuspension.test.ts tests/curbsideFinishes.test.ts
npm run build:demo
npm run test:curbside:detail
npm run test:curbside:detail -- --webgl
```

Browser checks draw in software and need no display. `FRESNEL_GPU=1` runs one in a window on the machine's own Vulkan driver instead (under `xvfb-run -a` on Linux without a desktop). Set `ROADMAP_SHOTS` to a directory for captures. The test checks loading, wheels, impact fragments, touch acceleration and camera input. To compare against stock assets, repeat the same map, hour, weather, camera and seed with `detail=0&play=1&view=chase`. Align the camera before collecting timings.

| Kit | Integration and limits |
|---|---|
| Vehicles | Sports, sedan, muscle, police, pickup, police SUV, taxi and wagon replace matching roots in the shared library before traffic borrows them. Preserve part names, wheel pivots and decal UVs. Set `sport=1` to animate wheels and dents on supported cars. |
| Foliage | Nine models use the existing prop batching and distance limits. The City appends up to 64 extra plants along the central avenue. Other maps use replacements for matching props. |
| Buildings | The City uses street-facing shop bays, counters, balconies, cornices and signs. Phone and Low pack up to 64 bays within 58 m, larger tiers up to 192 within 100 m. Eight instanced batches cover all parts including sign faces. These are decorative, with the original wall collision. A breach clears nearby bays. |
| Destruction | Glass, masonry and torn panels share three reusable batches. The starting tier sets capacity to 54 fragments on Phone and Low, 162 otherwise. They are visual debris. Structural collapse remains separate work. |

### Road lighting

The engine projects signs onto the road at the mirror point. A soft oval tapers to zero at every edge, with filtered grain fixed to the asphalt. The 128 × 128 single-channel texture uses about 21 KiB including mipmaps and needs no network request. Reflections increase with surface wetness and shallow viewing angles. Overhead views and dry pavement get less reflected light. Every tier gets the same light. Inspect the same road with `rain=0` and `rain=1` at `hour=22`.

## After Hours

[Start a contract](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1) · [Standard driving](https://deeek.org/fresnel-engine/curbside-city/index.html) · [Installable edition](https://deeek.org/fresnel-engine/curbside/index.html)

## Night series

Select **After Hours** from a built-in map or follow the contract link. Tap a region under the illustration to change maps. Every region starts with an unlocked contract. The series on each map has its own stars, times and cyan ghosts. Cash carries across the campaign. Choose **Drive** to line up on the boulevard. Follow the arrow, minimap and cyan arches. The camera button still cycles through overhead, chase and first person. Auto hands control back to the demo and ends the run. A map crossing ends the night series.

### The City

| Contract | Goal | Limit | Gold time | First payout |
|---|---|---:|---:|---:|
| Signal Run | Hit five transmitter gates | 105 s | 49 s | $650 |
| Flash Point | Six gates. Pass the three pink speed cameras at 50 km/h or faster | 145 s | 69 s | $1,050 |
| Last Transmission | Cross seven gates with at least half the seal left. Repairs do not restore the seal | 180 s | 91 s | $1,800 |

### Other regions

Pink gates have a minimum speed. Brake before an amber gate and pass it at or below the posted speed. If you miss a speed target, circle back to the same gate. A seal measures cumulative damage, including damage repaired during a contract.

| Play | Start with a delivery | Speed challenge | Fragile cargo |
|---|---|---|---|
| [Low Key](https://deeek.org/fresnel-engine/curbside-city/index.html?map=lowkey&afterhours=1) | Palm Motel Shuttle along Sunset Beach, 16 km/h arrival | Strip Sprint, four gates at 58 km/h | Glass Floats, 70% seal and 12 km/h arrival |
| [Northridge](https://deeek.org/fresnel-engine/curbside-city/index.html?map=northridge&afterhours=1) | Mill Shift on the gravel turn, 18 km/h arrival | Route 9 Radar, three gates at 65 km/h | Elk Meadow Relay, 65% seal and 14 km/h arrival |
| [Test Lake](https://deeek.org/fresnel-engine/curbside-city/index.html?map=testlake&afterhours=1) | Bait Run over the lake, 15 km/h arrival | High Span, three gates at 45 km/h | Regatta Trophy, 75% seal and 10 km/h arrival |

Low Key starts at sunset. Watch the sky above Northridge for the aurora and Test Lake for meteors. The aurora hangs in the north and east as folded curtains, green below and violet above. Its brightness travels along the folds and flares now and then. It is dimmer at dusk and under cloud. The regional effects share the existing sky draw. The test map renders bridge decks at street level, so its water query projects their footprints onto the road. Open water remains swimmable. The 0.75.1 fix resets the swimmer's visual depth on land and at the hospital.

Complete each contract to unlock the next. Earn a star for finishing, one for matching or beating gold and one for taking at most 10% damage. Each extra star pays $150. Replays pay a quarter of the base plus star bonuses. A cyan ghost follows your fastest recorded drive. It fades near your car and skips discontinuities. The ghost has no collision or AI.

Progress and best runs live on the current device. The standalone edition separates its saves by installation directory. Use the campaign backup in **My Maps** to transfer a profile. Custom test drives have their own storage. With storage blocked the run record lasts for this session.

## Simulation and rendering

[NightCircuit](../../examples/curbside-city/nightCircuit.ts) runs at the existing fixed update. Time is in seconds, speed in metres per second, health a fraction and heading in radians. A gate covers a 10 m radius. Clock, route and heat are independent of the camera. The player still shares the city with live traffic, police and pedestrians.

```ts
import { NightCircuit } from '../../examples/curbside-city/nightCircuit';
const run = new NightCircuit({ getItem: () => null, setItem: () => {} });
run.start(0, 1, 'sports');
const gate = run.step(1 / 60, 0, -128, 14, 1, 'sports', true, false, Math.PI);
console.log(gate, run.target); // gate, [128, -128]
```

For a regional campaign, pass the map ID as the second constructor argument. Every [regional route](../../examples/curbside-city/regionalRoutes.ts) has a start and ordered gates in world metres. The HUD reads the threshold from the active route. The speed input to step is metres per second.

```ts
const lake = new NightCircuit(localStorage, 'testlake');
lake.start(0, 1, 'sports');
console.log(lake.origin, lake.target, lake.mission.maxSpeed); // [0, 0], [75, 0], 15
```

On High and Ultra one eligible car or melee impact can occupy an active slot with a DMS body. The articulated rig drives the crowd skeleton until it settles or the existing animation takes over. The character retains the crowd's original gameplay timer. The player has priority. Phones retain the capped active and simple ragdoll pool. The DMS adapter corrects pelvis penetration against the street collision world. Individual limb contact with arbitrary scene geometry remains limited.

Read about [phone weather and sport handling](curbside-drive.md), [lighting and paint](curbside-afterhours.md) and [standalone setup](curbside-standalone.md).

## Run the checks

```sh
npm run build:demo
npm run test:curbside:regions
npm run test:curbside:regions -- --standalone --webgl
npm test -- tests/regionalRoutes.test.ts tests/regionalReplay.test.ts
npm run test:curbside:water
CITY_MAP=testlake npm run test:curbside:water -- --standalone --webgl
npm run build:curbside
npm run test:curbside:offline
npm run test:curbside:night
npm test -- tests/nightCircuit.test.ts tests/curbsideWorkshop.test.ts tests/curbsideDrive.test.ts tests/curbsideAfterHours.test.ts
```

The region tests sample lane centres at five-metre intervals, verify one-way turns, bridge clearance over water and gate rules, and check replay framing. The browser test drives the start of each contract, injects arrivals and checks progression. Gold times are initial targets and still need full timed drives on hardware. The water test moves the player offshore, applies lethal damage and waits for the hospital timer. It checks both the physical position and the visible character offset, walks a metre and returns from the sea without dying. The contract test drives the first stretch before injecting gate positions into the simulation. It checks the results panel, unlock, reload and free drive. Unit tests verify every gate against the shipped road graph and exercise failures, guardrails on imported replays, the speed requirement, replay rewards and the articulated crowd path. Use an actual phone to check sustained frame rate, heat, input comfort and home-screen installation.

## Campaign checks in 0.95.1

[Edit City](https://deeek.org/fresnel-engine/studio/curbside.html?map=city) and open Activities. See the [Studio walkthrough](curbside-studio.md) for a reward and race example. Studio drafts and game progress are local to the browser. Read the [upgrade and recovery notes](curbside-standalone.md) before switching installation paths.

The game distinguishes route points from score thresholds. A vehicle or character objective reads its tags and spawn coordinates from the job. Each target counts once, in any order. If another car destroys a target, the game can stage it again. Mayhem uses points, a combo uses the highest multiplier reached, and a timed drift counts 50 points per quarter second of controlled sliding.

Run from the engine root with Node 24. The browser checks use an isolated Chromium profile.

```sh
npx vitest run tests/curbsideCampaign.test.ts tests/curbsideMissionPoints.test.ts tests/pursuitClearance.test.ts
npm run build:demo
npm run test:curbside:campaign
npm run test:curbside:race
BACKEND=webgl npm run test:curbside:campaign
```

The simulation checks all 31 jobs twice and all 15 frenzies, including payouts, wrong targets, duplicates and replay. The browser takes two jobs through the payphone UI and injects damage into real actors. It checks that the wrong wreck earns no mission credit, the limo objective saves, and both wardens can be completed in reverse order.

For these objectives the game stages stationary targets from the live actor pools. It prefers the requested vehicle model and uses an available substitute if the pool lacks it. This does not cover the original moving convoy choreography, every scripted action, or driving every route without assistance. Before replacing classic Curbside, test complete playthroughs, sustained frame pacing on a real iPhone, background and resume, and offline installation and save recovery on that device.
