# Which editor changes what

Look up the thing you want to change. The page says where to change it, and what you can do with the result. What no editor can change yet stands in the tables too, with the file it is in.

[Studio](../../examples/studio/home.html) runs in your browser and keeps your work there, on that device. **Export** is how you take it anywhere else. Nothing you do in Studio changes the published games. For that, a file has to go into the repository.

There are three places to start, and what you make in one does not appear in the others:

- **Curbside**, the driving game with six towns and a test map.
- **TETHER**, the arena game.
- **A project of your own**, a new game made in Studio.

## Curbside

| To change | Where | Then you can |
| --- | --- | --- |
| A building's size, place, angle or sign | [Curbside's map editor](../../examples/studio/curbside.html) | Test drive it, export it, [put the town in the game](../games/change-a-town.md) |
| A tree, a street lamp, a bench or another street prop | The map editor: **Assets**. Add, move, replace, paint and remove | Test drive it, export it, put it in the game |
| Where you start | The map editor: **Set start** | Test drive it, export it, put it in the game |
| A junction, its lights, a speed, a new road | The map editor, or **My maps** on the game's title screen | Test drive it, export it, put it in the game. From **My maps** only for yourself, see [below](#two-road-editors) |
| The pay, talk and places of a job, race or frenzy | The map editor: **Activities** | Test drive it, export it, put it in the game |
| A new mission, with talk, camera and sound | [Director](../roadmap/director.md) | Play it in Curbside and publish it as a file. It does not join the game's own jobs |
| Music for a mission | [The music editor](../../examples/studio/music.html), then **Sound** in Director | Hear it in that mission |
| A new or removed building, a removed or bent road, the ground | No editor. `lots`, `roads` and `surfaces` in the town's file under `examples/public/assets/curbside/maps/` | See it with `npm run dev` |
| The steps of a job, or one more job | No editor. `content` in the town's file | See it with `npm run dev` |
| A whole new town | No editor. [Add a place](../curbside-places.md), nine steps from a copy | See it with `npm run dev` |
| A car | No editor. `examples/curbside-city/vehicles.ts` | See it with `npm run dev` |
| A weapon | No editor. `examples/curbside-city/weapons.ts` | See it with `npm run dev` |
| A song of the game | No editor. [Add a song](../roadmap/curbside-music.md) | Hear it with `npm run dev` |
| Something that happens in the street | No editor. [Add an event](../curbside-events.md) | See it with `npm run dev` |
| The HUD and the menus | No editor. `examples/curbside-city/ui/` | See it with `npm run dev` |

## TETHER

| To change | Where | Then you can |
| --- | --- | --- |
| An arena: walls, decks, spawns, pickups, jump pads, lamps | [TETHER's map designer](../../examples/tethered/editor.html) | Play it, watch bots play it, keep it in this browser, [send it to a friend](../games/make-an-arena.md) |
| Hills, vehicle pads, blast shutters, relay points | The same designer, tab **Map** | Play it, keep it, send it to a friend |
| Attack/Defend stages and gates | The same designer, tab **Stages** | Play it, keep it, send it to a friend |
| An arena everyone gets, also online | The designer, then a function in `examples/tethered/src/sim/map.ts` | See it with `npm run dev`. [How](../games/make-an-arena.md#put-it-in-the-game) |
| A weapon | No editor. `examples/tethered/src/sim/weapons.ts` | See it with `npm run dev` |
| A vehicle | No editor. `examples/tethered/src/sim/vehicles.ts` | See it with `npm run dev` |
| A role | No editor. `examples/tethered/src/sim/roles.ts` | See it with `npm run dev` |
| The music | No editor. `examples/tethered/src/client/music.ts` | Hear it with `npm run dev` |
| The HUD | No editor. `examples/tethered/src/client/hud.ts` | See it with `npm run dev` |

## A project of your own

Choose **New project** on Studio home, then **Edit in Studio**. **＋ New** in there has most of these.

| To make | Where | Then you can |
| --- | --- | --- |
| A place with objects, lights and a car or a walker | A scene: **Test track**, **Park walk**, **Blank scene** | Play it, [publish it](../roadmap/studio-publishing.md) as a page of its own |
| A large world | **Trail valley**, **Coastal island**, or [Worlds](../../examples/studio/world.html?world=sample) | Raise and paint the ground, plant trees, place your own GLB models |
| A house, a shop, a tower | **Building designer** | Save it as a model and place it |
| A tree | [**Tree designer**](../roadmap/studio-trees.md) | Place one, or paint a forest |
| A HUD, a menu | [**HUD & menu**](../roadmap/studio-ui.md) | See it in the published game |
| How a person moves | [**Motion graph**](../roadmap/studio-motion.md) | Use it on a character in a scene |
| Missions, and a story of several | [**Missions**](../roadmap/studio-missions.md) and [**Stories**](../roadmap/studio-stories.md) on the project's page | Play them in the project's scenes |
| Guards who see and hear | [**Night watch**](../roadmap/studio-guards.md) | Draw their patrol |
| Music | [The music editor](../roadmap/studio-music.md) | Add it to the project |
| Your own rule | **TypeScript behavior** | Put it on an object. Studio asks before it runs |

The first game takes [fifteen minutes](../roadmap/studio-first-game.md).

## Two road editors

Curbside has a small road editor of its own. On the game's title screen choose **My maps**, then **Edit this world**. It moves junctions, extends roads, changes their lights and sets the start.

| | Studio's map editor | My maps in the game |
| --- | --- | --- |
| Buildings, props, activities | Yes | No |
| Undo | 16 changes | 12 changes |
| Keeps | One draft for each town | Three slots |
| Its file | Fits the game's folder | Holds the roads to other towns as well. Keep it for yourself |

Use **My maps** to try a road and drive it a moment later. Use Studio for a town that goes into the game. Studio home lists both.

## Not possible yet

- Begin from an empty town.
- Use a building, tree or model of your own in Curbside or TETHER. A town takes only the game's own street props.
- Edit a car or a weapon of either game without code.
- Edit TETHER's arenas well on a phone. The designer is made for a mouse and keys.
