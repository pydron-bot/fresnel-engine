# Documentation: contents, rules and steps

What the reader at `/docs/` holds, the rules for its pages, and what comes next. Releases 1 and 2 below are written. The phone reading check is still open.

Learn stays the [API reference](learning.md). The reader is made from the Markdown in this repository; [docs/site.json](../site.json) says which files are in it and in what order. Everything here also reads on GitHub.

## Contents

The number is the release of the documentation. Everything from releases 1 and 2 is in the reader. So is what is marked **(there)**. **(waits)** means a branch with the feature must land first.

### Start

- 1: Get the engine. Words you will meet. Coming from three.js. Coming from Unity or Godot. When something is wrong, for what the lessons can hit.
- 1: Your first game, *Night Round*, in seven lessons on one project: sky and ground, walk, a goal and a clock, drive a car, sound, on your phone, put it online.
- 1: First Studio game in fifteen minutes (there).
- 2: What Fresnel does not do. Help, bugs and the licence.

### Make a game in code

| Part | 1 | 2 | 4 |
| --- | --- | --- | --- |
| How it works | How a frame is made, with pause and slow motion | The renderer. Architecture (there). Fresnel inside your three.js project | |
| World | | Sky and clouds. Weather and time. Ground and plants. Open water, liquids, a planet, flocks and ground that remembers (there). Buildings from rules (there) | Trees in code. A city from a map file. A large streamed world |
| Picture | | Write an effect. Explosions, fire and particles | Many lights. Shadows and bounced light. Lens and grade. Far objects. See the player behind walls |
| People and vehicles | | Your own character. Animation (there). Which vehicle to use | Damage and stunts. Falls and balance |
| Physics and AI | Walls, rays and triggers. Rigid bodies and joints (there) | Things that break (there). Finding the way, and senses (there). Traffic and crowds | People who react. Street things. Animals and flocks |
| Playing | | Input and touch. Tap a 3D object. Move things over time. Cameras. Menus and settings. A HUD. Weapons and health. Saving. Components in code | Missions and story state |
| Sound | | Effects and 3D sound. Music that follows the game | Engines and tyres |
| Finish it | | Your own model. Several players (there). Phones, speed and hitches. Debug and measure. Install and play offline. Test your game. When something is wrong, in full | An online game from start to finish. App stores and desktop |

### Make a game in Studio

- 1: Which editor changes what, with the road editor inside Curbside as a column of its own.
- 3, there now: Projects. Components and prefabs. Characters and motion. Guards. Trees. Your own script. Missions. Stories. HUD and menus. Music. Work together. Publish. Export from a script.
- 3: [Scene editor](../studio/edit-a-scene.md), [tiled worlds](../studio/edit-a-world.md), [materials and shader graphs](../studio/edit-a-graph.md), [land](../studio/raise-a-ridge.md) and [buildings](../studio/design-a-cottage.md).

### Change a game

- 1: Make a town of your own. Change a Curbside town and put it in the game. Make a TETHER arena.
- 3, there now: A mission in Director. Add a place, an event, a song. Roads between towns. Host TETHER rooms. TETHER on its own. Read a whole game: Storm Rescue.
- 3: How Curbside is built. Jobs, races and frenzies, every field. Add a car. Add a weapon. How TETHER is built. Tune a weapon. Vehicles, roles and music.

### Change the engine, and reference

- 1: Import paths and what is promised, made from the package.
- 2: Write a documentation page. Quality settings, from the source. Moving between 9.0 release candidates. There now: What is checked on every change, Compatibility, Moving from 6.x.
- 3: Where everything is, and the checks. Add an export. Add a feature page. Address options. There now: Rendering modules.

Work logs, plans and reports are not in the reader. A link to one leads to GitHub and says "work log".

## Writing rules

**One page, one kind.** A *lesson* grows one project and shows something new at every step. A *how-to* does one task: the result, the steps, the cost, the limits. *How it works* has no steps. A *reference* is complete, and made from code where it can be.

**Something runs.** Every lesson and how-to names a live example at the top.

**Words.** Short sentences and "you". Say what happens, then why. One word for one thing. No history: that is the changelog's. Say plainly what is experimental, what does not work and what nobody has measured. Software drawing is never a speed test. Buttons are named as on the screen, in bold.

**Code.** Show the imports, from published paths only. At most 25 lines a block and 90 characters a line. Every name exists or is made on the page. Counts and limits come from the source or stay out.

**Length.** A lesson 400 to 900 words, a how-to up to 1,200, an explanation up to 1,500. Good old guides may be longer.

**Pictures.** With alt text. Drawings are SVG, with letters of 14 px at 360 px wide. No mermaid, no raw HTML.

**Honest installs.** The package is not on npm. Print `three` with the exact version that was tested, because the newest one is not. Say that Safari is not checked by a machine.

## Add a page

1. Write the Markdown in `docs/start`, `guides`, `studio`, `games`, `engine` or `reference`. Old guides stay where they are.
2. Give it a place in `docs/site.json`: `file`, `name` (its address), `title`, `text`, `kind`, `reader`, and `live` with the examples it is built round. `"status": "waiting"` is for a page that is not there yet.
3. Say after the language how each block is checked:

| After the three backticks | Meaning |
| --- | --- |
| `ts` | Compiles by itself |
| `ts file=path#part` | A copy of a file, or of its `// #region part`. `npm run typecheck` reads that file |
| `ts with=scene` | Compiles behind `scripts/docs/setup/scene.ts`, and the page says so |
| `ts in=examples/curbside-city` | Compiles as a file of that folder |
| `ts nocheck: why` | Not compiled. The number of these may only fall |

4. Run `npm run docs:sync`. It copies the code of `file=` blocks and works out from the imports whether the page is supported or experimental.
5. Read it with `npm run dev` at `/docs/`.

`words` in `docs/site.json` leads search from other names for a thing to ours: "pathfinding" finds the page on `NavMesh`. Add a new page there when people will ask for it by another word.

The 16 existing guides keep their plain `ts` blocks for `tests/docsSnippets.test.ts`. The reader also compiles marked blocks with `tests/docsSite.test.ts`. A link alone on its line to a live page in `site.json` becomes a card with a picture.

## Checks

- `tests/docsSite.test.ts` needs no browser: pages, links, headings, code, statuses, named source files, and the checks themselves on wrong samples.
- `npm run test:docs` opens the built site: every page at 390 px, others at 320, 740 × 355 and 1280 px, light and dark, menu, search, copy, wrap, print, one page without JavaScript, and three unopened pages offline. It runs in CI beside the API reference.
- After `npm run build:docs`, run `node scripts/docs/exercises-smoke.mjs`. It opens, edits, resets and closes all nine Studio examples at 390, 320 and 1280 pixels. Set `DOCS_SHOTS` to a folder to keep the phone pictures. The reader test also opens the animation example for the first time offline.
- By hand, each release: read the new pages on an iPhone, play *Night Round* there from the published address, and follow one lesson on a clean computer. None of this has been done yet.

## Steps

1. **The reader.** Done, but not linked from the front page.
2. **The first game.** Ten step files, played by a test from the packed engine, before any lesson text. A step of more than about 40 new lines is split. The site offers one zip, `/get/first-game.zip`, with the engine inside; the link check must know that address.
3. **Safe Curbside export.** Studio adds the district plants to a draft and the game adds them again, so an exported City, Low Key or Northridge has them twice. Mark the plants in Studio and in drafts people already have, export them as their own list, and test that the order of props stays. Tests read a second City file today; delete that copy first.
4. **Write release 1.** Done: 19 new pages. Lessons are written from the step files after those pass. Troubleshooting is linked from the end of every lesson.
5. **Open the doors.** After the waiting branches land: a new top of README, the front page button, a "Guides" link and "Explained in" in Learn (only when the site is built whole), and the known mistakes in the Developer Guide and the catalog.
6. **Read it on the iPhone, then announce it.**
7. **Release 2 covers the engine.** The [Developer Guide](../GUIDE.md) keeps its headings and points to the new pages and detailed integration notes. On a wide screen, **Run on this page** starts one scene at a time. Run `node scripts/docs/scene-smoke.mjs` on a whole site build. The quality tables come from `scripts/docs/quality.ts` during `npm run docs:sync`.
   The [Studio examples](../studio/which-editor.md#try-a-change-here) run even at phone width. Each page names an `exercise` in `docs/site.json`. Its entry in `examples/docs/try/start.ts` loads the example when you choose **Run on this page**. Use **Reset** to restore the initial values or **Close example** to discard them. No project or graphics device is required.
8. **Release 3: Studio and the games**, written with the editing work, so that each new ability changes "Which editor changes what".
9. **Release 4: the rest.** The build prints the supported exports that no page explains. That number may only fall.

A feature is finished when it has a live example, a page, a cost, its limits, and a description for every supported export.

## Facts the game pages must get right

- A town made in Studio is played from its draft or its file. Only code puts it in the game's menu, and models of your own cannot go into it.
- Curbside's start point can be edited, but the shipped City and Palmera start the car from code.
- In the City, buildings have a district style in place of a sign, and turn in quarter turns.
- Nobody should commit a map from Curbside's own road editor: it holds the roads to other towns and lacks the added plants.
- In TETHER's arena editor, pads, shutters and relay points land in the middle of the view. To move one, delete it and add it again. Relay points and shutters do not work in Attack/Defend.

## Questions for the owner

1. Is this the right contents list, and is *Night Round* the right first game?
2. Should the engine go to npm? Until then the zip is the way in, and it costs nothing to change later.
3. Should the peer range of three.js stop below 0.187 until a newer one is tested?
4. Where do questions and bug reports go?

## Examples at 390 pixels

| [Stride at 0.8 m/s](../studio/blend-walk.md) | [A short line at double speed](../studio/mouth-cues.md) |
| --- | --- |
| ![The graph mixes Idle and Walk equally](studio-proof/guides/motion.jpg) | ![Four mouth shapes in the word Moon](studio-proof/guides/faces.jpg) |

| [A house at 150 years](../studio/age-a-house.md) | [Six slow frames](../studio/read-stalls.md) |
| --- | --- |
| ![Darkened wall at low upkeep](studio-proof/guides/ages.jpg) | ![Six long intervals raise p95 to 96 milliseconds](studio-proof/guides/recording.jpg) |
