# Which editor changes what

Look up what you want to change in [Curbside](#curbside), the driving game, in [TETHER](#tether), the arena game, or in [a project of your own](#a-project-of-your-own). Each part names the editor first, then what only the code can change, with its file.

[Studio](../../examples/studio/home.html) runs in your browser and keeps your work there, on that device. **Export** saves a file you can take elsewhere. Nothing you do in Studio changes the published games: for that, a file has to go into the repository.

## Try a change here

These small examples run on this site and leave your project alone.

- Combine [a timer and a gate](bell-gate.md), [blend two animations](blend-walk.md) or [time a line of speech](mouth-cues.md).
- [Give a menu a way back](route-screen.md) and [translate a trip count](trip-count.md).
- [Connect towns in one game](link-towns.md), [layer rust over paint](paint-rust.md) or [age a house](age-a-house.md).
- [Stamp a poster or scatter marks in a world](place-decals.md).
- [Find a stall in a recording](read-stalls.md).

## Curbside

[How Curbside runs a town](../games/curbside-session.md) follows a drive through the source.

These are in [Curbside's map editor](../../examples/studio/curbside.html). You can test drive every change, export the town, and [put it in the game](../games/change-a-town.md).

| To change | In the map editor |
| --- | --- |
| A building's size, place, angle or sign | Tap the building |
| Trees, street lamps, benches and other street props | **Assets** |
| Where you start | **Set start** |
| A whole new town | **New town**. [Make a town of your own](../games/make-a-town.md) goes through it |
| Add, bend, widen or remove a road, or raise a bridge | **Build**, then **Roads** |
| Land, beach, park, water | **Build**, then **Land** |
| The style of a part of town | **Build**, then **Districts** |
| A new building | **Build**, then **+ Building** |
| A model of your own | **Assets**, then **Import GLB or world**. [What it takes](../games/make-a-town.md#bring-your-own-model) |
| A junction and its lights, a speed | Tap the junction |
| A job with its steps, cast, talk and deadlines, a race, a frenzy, a phone, a package | **Activities**. [Every field](../games/jobs-and-races.md) |

These have a place of their own:

| To change | Where | Then you can |
| --- | --- | --- |
| A new mission, with talk, camera and sound | [Director](../roadmap/director.md) | Play it in Curbside and publish it as a file. It does not join the game's own jobs |
| Music for a mission | [The music editor](../../examples/studio/music.html), then **Sound** in Director | Hear it in that mission |
| How every car steers and grips | In the pause menu: **Story & Modes**, then **Handling & backup** | Drive with it. It is a setting on your device, not a change to the game |

No editor changes these. Run `npm run dev` to see what you did:

| To change | In the code |
| --- | --- |
| The extras in a job's scenes, what a person looks like | `content` in the town's file, under `examples/public/assets/curbside/maps/` |
| A town in the game's menu, with a sky and roads to the others | [Add a place](../curbside-places.md#add-a-place), nine steps |
| A car | [Add a car](../games/curbside-car.md) |
| A weapon | [Add a weapon slot](../games/curbside-slot.md) |
| A song of the game | [Add a song](../roadmap/curbside-music.md) |
| Something that happens in the street | [Add an event](../curbside-events.md) |
| The HUD and the menus | `examples/curbside-city/ui/` |

### Two road editors

Curbside has a small road editor of its own. On the game's title screen choose **My maps**, then **Edit this world**. It moves junctions, extends roads, changes their lights and sets the start. For a town of your own use Studio.

| | Studio's map editor | My maps in the game |
| --- | --- | --- |
| Land, buildings, props, own models, activities | Yes | No |
| Undo | 16 changes | 12 changes |
| Keeps | One draft for each town | Three slots |
| Its file | Fits the game's folder | Holds the roads to other towns as well. Keep it for yourself |

Use **My maps** to try a road and drive it a moment later. Use Studio for a town that goes into the game.

## TETHER

[Follow one match](../games/tether-match.md), [compare weapon settings](../games/tether-tuning.md) or [find the rules for vehicles, roles and music](../games/tether-systems.md).

These are in [TETHER's map designer](../../examples/tethered/editor.html). You can play the arena, watch bots play it, keep it in your browser, and [send it to a friend](../games/make-an-arena.md).

| To change | In the map designer |
| --- | --- |
| Walls, decks, spawns, pickups, jump pads, lamps | The buttons on the left, and **Inspector** |
| Hills, vehicle pads, blast shutters, relay points | **Map** |
| Attack/Defend stages and gates | **Stages** |
| Vehicle pads, gates and relays by touch, also on a phone | **Arena tools**, then **Plan** |
| Night, the look of the walls, lane markings, music and sound | **Arena tools**, then **Look** |
| Damage, rate of fire, spread, reload and range of a weapon, in this arena only | **Arena tools**, then **Weapons** |

A friend can play in your arena with you, [in a private room](../games/make-an-arena.md#play-it-with-a-friend). For an arena everyone gets, also in quick play, [put its file in the game](../games/make-an-arena.md#put-it-in-the-game).

The numbers of weapons, vehicles, roles, movement and bots are in the game itself. Press **F1** in a match against bots and open **Tuning**. A change works at once and stays in your browser until **Reset all**. Under **Presets**, **Export ↓** saves your numbers as a file, and **Copy as code** lists which number to change in which source file.

Everything else is code. Run `npm run dev` to see it:

| To change | Start in this file, under `examples/tethered/src/` |
| --- | --- |
| A new weapon | `sim/weapons.ts` |
| A new vehicle | `sim/vehicles.ts` |
| A new role | `sim/roles.ts` |
| The music | `client/music.ts` |
| The HUD | `client/hud.ts` |

## A project of your own

Choose **New project** on Studio home, then **Edit in Studio**. The names in bold are under **＋ New** in there, unless the row says otherwise. You can play the project there and [publish it](../roadmap/studio-publishing.md) as a page of its own. The first game takes [fifteen minutes](../roadmap/studio-first-game.md).

| To make | Choose |
| --- | --- |
| A place with objects, lights and a car or a walker | **Test track**, **Park walk** or **Blank scene** |
| A large world to shape, paint and plant | **Trail valley** or **Coastal island** |
| A town with houses along its roads, to walk and drive through | **Worlds**: **New town**, [**Harbour town**](raise-a-ridge.md) or **Dockside**. [Walk, drive and publish a town](../roadmap/studio-town-play.md). It is separate from Curbside's towns |
| A car, motorcycle or truck | **New** → [Vehicle designer](../roadmap/studio-vehicles.md). Test drive it, save a model or export a GLB |
| A house, a shop, a tower | [**Building designer**](design-a-cottage.md). Lock a width and vary a cottage |
| A tree, or a forest | [**Tree designer**](../roadmap/studio-trees.md) |
| A HUD, a menu | [**HUD & menu**](../roadmap/studio-ui.md) |
| How a person moves | [**Motion graph**](../roadmap/studio-motion.md) |
| Guards who see and hear | [**Night watch**](../roadmap/studio-guards.md) |
| Your own rule | [**TypeScript behavior**](../roadmap/studio-behaviors.md). Studio asks before it runs |
| Missions, and a story of several | [**Missions**](../roadmap/studio-missions.md) and [**Stories**](../roadmap/studio-stories.md) on the project's page |
| Music | [The music editor](../roadmap/studio-music.md), then **Add** on the project's page |

The project's page also lists the Curbside towns and TETHER arenas you keep in this browser. **Add** copies one into the project, so that **Export ZIP** takes it along. It is still played in its own game.

## Not possible yet

- Use a model of your own in TETHER, or one that moves in Curbside.
- Make a new car or weapon for either game without code.
- Draw a whole TETHER arena on a phone. **Arena tools** works by touch, but walls, spawns and pickups want a mouse and keys.

## Edit a file outside a project

| File | Where to work |
| --- | --- |
| A single scene, including its models | [Classic Studio](edit-a-scene.md). Use **Open** and **Export** for scene JSON. |
| A surface with a pattern and roughness | [Shader graph](edit-a-graph.md) in the Classic Studio inspector. **Export preset** saves the material alone. |
| Many connected tiles | [Worlds](edit-a-world.md). **World ⋯** holds the import and export controls for a whole `.fworld`. |

Files you download here do not update projects or replace a map in either game.
