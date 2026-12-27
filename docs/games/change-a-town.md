# Change a Curbside town

You give a shop in Port Sterling a third floor, put two benches in front of it, take a hydrant away and move the start. Then you put the changed town in the game, look at it there, and take it back out.

![The same shop twice. Above: two floors. Below: three floors, a balcony, and a bench on each side](../../examples/docs/pictures/town-before-after.jpg)

For a town that is all yours, begin with [Make a town of your own](make-a-town.md). To change one of the seven in the game, read on. Port Sterling is the easiest of them. Its map is one small file with 77 buildings, 88 street props and 20 junctions.

To change a town and drive it, you need only [the editor](../../examples/studio/curbside.html). It works on a phone. To put the town in the game you need [a copy of the repository](../start/get-the-engine.md#work-in-the-repository) on a computer. Run `npm run dev` there, and add `/studio/curbside.html?map=sterling` to the address it prints.

## Make the change

1. Open [the editor](../../examples/studio/curbside.html). The list at the top says **Port Sterling**. Drag the map to move it. **+** and **−** zoom, and **Fit** shows the whole town again. Closer in, street props show as small dots.
2. Find **START** and tap the orange block just above it. On a phone, come closer first with **+** and a drag. **Inspector** now says Shop, with -240 for **East** and -128 for **South**. Choose **Center** to come closer. Change **Height** from 6 to 9, then tap outside the field.
3. Open **Assets** and type `bench`. A + means the town has none yet. Tap the bench, then tap the map in front of the shop.
4. Choose **Place another** and tap again for the second bench.
5. Tap the first dot to the right of the shop. **Inspector** says Hydrant. Choose **Remove**.
6. Choose **Set start** and tap the road, a little to the left of the shop. The car points to the right, as before. The editor cannot turn it.

![The map editor. Two new benches stand in front of the shop. One is selected, with its place, angle and scale on the right](../../examples/docs/pictures/town-editor.jpg)

Each change is saved in this browser at once: the corner says **Draft saved on this device**. ↶ and ↷ go back and forward through the last 16 changes. **Original** throws the draft away for good, after a question.

You can do much more to a town: draw and bend roads, reshape the coast, put up buildings, add jobs and races. [Make a town of your own](make-a-town.md) goes through all of it, and the same buttons work here.

## Drive it

**Check** looks for what your changes broke: a start inside a building, a job nobody can drive to. Tap a line to see the place.

**▶ Test drive** makes the same check, then starts the game with your draft, with your car at START. **‹ Edit town** at the left edge leads back to the editor.

A test drive leaves some things out, because they stand at fixed places in the game's code and could block a road you moved. In Port Sterling these are the shop fronts, the dock and its cranes. The roads to other towns are missing too. So a test drive is right for roads, heights and distances, and looks plainer than the game. It has a progress of its own, and begins from nothing every time.

## Put it in the game

1. Choose **Export**. The browser saves `sterling.json`, the name the game wants.
2. Copy it over the town's file in the repository:

   ```sh
   cd fresnel-engine
   cp ~/Downloads/sterling.json examples/public/assets/curbside/maps/
   npm run dev
   ```

3. Open this address after the one it prints. You sit in the car at your new start, and the shop with its third floor is ahead on the left:

   ```text
   /curbside-city/index.html?map=sterling&play=1&view=chase
   ```

4. Look again with `&hour=22` for the night, and with `&backend=webgl` for [browsers without WebGPU](../start/when-something-is-wrong.md#no-webgpu-on-the-phone).

If you moved the start, copy its `x` and `z` to `spawns.safeHouse` in `examples/curbside-city/places/sterling.ts` too. The game starts the car from the map, but this second copy should say the same.

Say in the commit what you changed. Studio writes the map as one long line, so `git diff` shows the whole file as changed.

## What the tests say

We put each kind of change into Port Sterling and ran every test that reads the towns:

| You changed | What turns red | What to do |
| --- | --- | --- |
| Props, a building, the start, pay or talk | No test of the game | Look at it in the game. No test knows what you meant |
| Anything this page names in Port Sterling | `tests/docsGames.test.ts` | It compares this page with the town. If you keep the change, correct the page and the test |
| A junction, moved by 3 m | `tests/regionalRoutes.test.ts` | An After Hours race goes through that point. Move the same point in `afterHours` in `examples/curbside-city/places/sterling.ts` |

After a change to a road or a building, make the replay board again. It is a small drawing of each town, and no test tells you when a building on it is out of date:

```sh
node examples/replay/extract-regions.mjs
npx vitest run tests/regionalRoutes.test.ts tests/regionalReplay.test.ts
```

Commit `examples/replay/regions.json` with the map.

## Take it back

```sh
git checkout examples/public/assets/curbside/maps/sterling.json
git checkout examples/replay/regions.json
```

Take `places/sterling.ts` back too if you changed it.

Your draft is still in the browser, and the editor goes on opening it. Choose **Original** before the next change, or you start from the old one.

## What this editor cannot do

- Move what stands at fixed places in the game's code: shop fronts, docks, cranes and the roads to other towns. Keep the streets beside them where they are.
- Give people new lines. **Activities** changes the talk a job has, and cannot add any.
- Make a step that spawns people or cars. If you change the type of such a step, they are gone. ↶ brings them back.
- Write any name on a building. **Sign** is a list of the names the game can paint, `SIGNS` in `examples/curbside-city/island/islandBuildings.ts`. Write another name into the file, and the board disappears. Only Palmera shows any name. In this version the boards on the roofs are also upside down and show a wrong name: NIGHT BAIT reads USED CARS. That is a fault in the game, not in your map.
- Turn the start. Change `heading` under `places.spawn` in the file. It is in radians.

To add an eighth town that everyone finds in the game's menu, see [Add a place](../curbside-places.md#add-a-place).

## Before you change another town

| Town | Know first |
| --- | --- |
| Test Lake | Director's sample is made from it. Run `npx vite-node scripts/director-sample.ts` after a change |
| The City, Low Key Island, Northridge Valley | Tests hold them to the layout of the original game. A moved building turns them red |
| The City | Buildings have a **District** in place of a sign, and turn in quarter turns |
| Northpass, Palmera | A script writes the file: `scripts/curbside-northpass-map.mjs` or `scripts/curbside-palmera-map.mjs`. Change the script, or its next run undoes your work |

Do not put a map in the game that you made with **My maps** on Curbside's title screen. That road editor adds the roads to the other towns to your file, and the game adds them again. [Which editor changes what](../studio/which-editor.md) says what it is good for.
