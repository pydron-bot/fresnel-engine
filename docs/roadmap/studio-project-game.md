# A whole game in Studio

From [Studio home](../../examples/studio/home.html), create or open a project. On its project page choose **Whole game** and then **Curbside** or **TETHER**. Each includes every finished map of that kind in the project. You can keep both games in one project. Each has its own title, starting level, settings and download. An unfinished arena stays in the editor. If a project has both types, use **Play both** or **Export both** to share one title screen and switch between towns and arenas.

## A coast road in two towns

1. Choose **New town** and name it Bay. Choose **Title** and enter Coast Road. Add a second town named Ridge. **Starts in** chooses the first town. For this trip choose Bay.
2. Choose **Link towns**, Bay, west, then east in Ridge. Only junctions with an outward lane appear. Each junction can have one link. The road works in either direction.
3. Choose **Add job**, Bay, enter a job title and accept the default destination. The first job adds a phone near the start. **Edit Bay** opens the [town maker](curbside-maker.md) for more detailed jobs, roads and scenery. Return to the project to pick up editor changes.
4. Choose **Place model**, Ridge, then pick a static GLB. You can reuse a model in the project. Enter coordinates in metres, rotation in degrees, scale and whether the model blocks the car. The [sample windmill](../../examples/public/studio-samples/trail-windmill.glb) works at 0 east and 16 south. The model appears in project Play and in the export. These placements belong to the game settings and are separate from the individual map editor.
5. **Play** starts the game in Studio. Accept the job. Within 24 m of the west junction, tap **Drive to Ridge**. Ridge starts just inside the east junction facing along the open street. Travel loads a new page, so a job in progress, speed and the current vehicle stay behind. The menu with the town name lets you start any town. **End play** returns to the project.

Removing a link or placement leaves the towns and source model intact. Close the panel and use project **Undo** to reverse a change. If you remove a referenced junction, remove the link and choose another junction before exporting. The map reader and scenery checks also run on each level during export. Use small static props, up to 1,490,000 bytes each. Each town can use up to 64 models in 256 positions, subject to the scenery budget.

## A two-arena cup

Choose **TETHER**, **New arena** and a layout to copy. Name it Comet. Add a second arena named Moon. Edit either copy with its **Edit** button. Set **Starts in** to Moon. Set **Weapons** → **weapons.carbine.spawnAmmo** to 45. **Play** starts a solo match against bots. Switch to Comet from the level button. Both matches use the same weapon settings. Tap an override's **Reset** button to return it to the game default.

## A town, a room, an effect and a score

1. In the **Town Designer**, save a town with a room. Keep the `.town.json` file if you want to move between devices. In **Whole game → Curbside → Town and rooms**, choose **Current town design** on the same device, **Load town file** or **Furnished sample**. This adds a copy to the project. **Save design** gives you the source back for further work in the designer.
2. Use **Place effect**. Choose the town and tune the effect in the same designer as a scene. Choose **Attach & save**, then enter the position in metres. Start with the default near the spawn. Use **Edit** to change the recipe or position later. Runtime particles share the scene editor's distance and device limits.
3. On the project page, import a Music editor song or a WAV with **Add a file**. You can also save a mix in [Sound desk](studio-sound-desk.md). In **Whole game**, choose **Soundtrack** and select a song, recording or mix. Changing the source changes the next preview and export. Each distinct source is included once in that soundtrack.
4. During play, open the level menu. **Play project sound** loads and plays the track once. Stop it from the same menu. The track plays alongside the game's own sounds and ends when you switch levels. The folder contains the track only when one is selected.
5. **Visit** opens a 3D view of a furnished address in the town. Drag to orbit and pinch to zoom. The street simulation continues underneath. Use **Back** to close the view. Rooms are separate visits. There is no free movement from the pavement into an interior.
6. Add a finished TETHER arena to the project. Open the mode you want first, then **Export both**. The title screen lists both sets of levels. Start in the town and use **Arenas** in its level menu to switch. The arena menu offers **Towns**. Each mode keeps its own gameplay and saves.

## Sending someone the game

Choose **Export** inside **Whole game** while connected to Studio, then **Download ZIP**. Unzip once and open `index.html` in a browser that supports opening local scripts. Keep the folder together. You can also serve it as a static site. A phone's file viewer may only preview the HTML. The project page's existing **Export ZIP** keeps the editable source for Studio.

- The small title page reads the menu and links. The player and shared content ship once per folder. Each town or arena has a separate script in `levels/`. Models placed several times in one town ship once in that level. A model used by two towns is included in both files.
- At launch the player opens one level and requests shared art and sound as needed. Binary assets are carried as base64 in classic scripts so local play needs no server, fetch privileges or service worker. A road change discards the previous page.
- Preview saves are separate from exported play and the original games. Browser restrictions on local storage may prevent progress being kept after closing a folder. Weapon settings and custom map inputs stay in memory.
- The optional `studio-game` project document uses existing project references. Opening an older project needs no conversion. The game title and levels remain data even when they contain markup.

## Repeat the checks

Run `npm test -- tests/studioGameBook.test.ts`, then `node scripts/studio-whole-game.mjs --shots=/tmp/game`. Add `--preview` after building the site to use its production output. The browser check uses Python's standard ZIP reader, authors both games by touch at 390 × 780, reloads the project and plays it. A fresh offline browser opens each extracted folder. The check watches which levels are requested, accepts the phone job, drives the link, looks for the placed windmill and checks the arena IDs and live carbine value.

## One offline folder, two kinds of level

Add `--both` to make Crossing, or `--both --high --preview` for the desktop run after a site build. One 4,567-byte score script loads on demand. The check selects a furnished town, adds an effect and a project score, reloads the saved project, then exports, extracts and disconnects the browser. In the town it starts and stops music, enters and leaves a diner and uses the menu to switch to Comet. The arena menu offers the return trip.

| Chromium profile | ZIP bytes | Town through room visit | Arena through launch |
| --- | ---: | ---: | ---: |
| Phone, 390 × 780, touch, dev server | 38,789,120 | 29,497,769 B | 9,591,890 B |
| High town, 1080 × 680, mouse, production build | 38,789,118 | 31,003,716 B | 11,501,906 B |

Columns count distinct requested local files per leg, including shared resources and the title on the first leg. These measure storage and loading in software Chromium. They say nothing about GPU speed or physical phone memory.

[Project](studio-project-game/crossing-project.png) · [Title](studio-project-game/both-title.png) · [Menu](studio-project-game/both-menu.png) · [Room](studio-project-game/both-room.png)

## Earlier folder measurements

| Export | Title HTML | Settings | Player HTML and script | Two level files | Compressed folder |
|---|---:|---:|---:|---:|---:|
| Coast Road | 1,343 B | 2,598 B | 5,721,503 B | 1,298 B and 30,911 B | 30,003,548 B |
| Orbit Cup | 1,343 B | 3,026 B | 3,596,099 B | 12,877 B and 23,759 B | 5,563,426 B |

With Chromium offline, the first Bay frame sequence requested 17.15 MB of local files including the title page. Ridge requested 22.12 MB after the road change. The two arenas requested about 9.24 MB each. These are sums of distinct file sizes through capture, including shared resources. They vary with the frame and exclude later requests. Each load requested exactly one level file. The measurements use software graphics on an emulated phone.

[Project](studio-project-game/curbside-project.png) · [Title page](studio-project-game/curbside-title.png) · [Job in Bay](studio-project-game/bay-job.png) · [Arrival in Ridge](studio-project-game/curbside-1.png) · [Weapons](studio-project-game/tether-project.png) · [Comet](studio-project-game/tether-0.png)
