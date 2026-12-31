# A first visit to Studio

Start at Studio Home in a fresh profile. Choose **New project**, the empty template, and call it Shore. Add the Astral Drift song under `tools/editor/music/songs`. Use the same project for the following visits so the file picker, saved changes and return paths get exercised together.

## What changed

- On a narrow touch screen, **New arena**, **Start from Terminal** and a saved arena's **Edit** link open Arena tools on Plan. Try Look and Weapons, then return to Plan. Done returns to the original wide designer. With a mouse, open Arena tools from the top bar. The unsaved-session warning still applies when replacing a map. Reopening the unsaved session itself bypasses that warning.
- A first tap could land on a toolbar while its module was downloading. Home, Curbside, Director, Towns, the TETHER map editor, Worlds and the classic scene editor now keep the space for the controls and show the opening message until handlers are in place. Studio's arena links also wait for their overwrite check. Road editing shares the Worlds entry.
- The building designer could accept edits while showing no building. In the production phone view its preview measured 390 × 0 px. A shared tree stylesheet loaded later and gave the preview row to the style picker. The building grid now wins in either load order, matching the correction in the fourth Studio integration branch. The walk checks that the tree and building previews have at least 300 × 165 px.
- Director no longer requests a missing icon on first visit.

## What the browser exercises

| Stops | Actions |
| --- | --- |
| Home and project files | Create Shore and import a song through the file chooser |
| Music, Curbside, Director | Rename and undo, cancel New town and zoom, change the mission map zoom |
| Arena, Worlds, classic scene | Visit all three arena tabs, find world export, add an object and undo |
| Town, room, road | Fit the plan, reroll a room and undo, open road style and change the light |
| Trees and three project model designers | Roll a standalone tree, vary a tree, a building and a vehicle in Shore |
| Missions and stories | Change a reward and a branch condition, undo each and read back the original value |
| Sound desk and project tools | Select the imported song, switch Before and After, open Extensions, Teamwork and Publish game |
| HUD, motion, behavior | Toggle safe areas, add a transition, check a typed script |
| Materials and effects | Choose marble, cancel, reopen Inspect on touch and preview fire at night |
| Components and island | Open a prefab, start Play and find Stop |

Each visit checks the document width and collects page and console errors. The pre-script check separately loads the seven static pages with JavaScript disabled. It checks that the buttons exist but cannot be tapped while waiting. The other profiles use Playwright touch at 390 × 844 with WebGPU hidden and mouse at 1280 × 820 with software WebGPU available. This is a usability check. It does not measure physical phone performance, play a whole game or test every option in each dialog.

## Repeat it

From the repository root with the locked dependencies and Playwright Chromium installed, run the following commands.

```sh
node scripts/studio-walk-3.mjs
ROADMAP_SHOTS=/tmp/studio-phone node scripts/studio-walk-3.mjs --phone
ROADMAP_SHOTS=/tmp/studio-desktop node scripts/studio-walk-3.mjs --high
```

For the production pages, build the showcase and repeat a selection. The home and project setup always run, even when selecting individual stops.

```sh
npx vite build
WALK=curbside,director,tether,world,scene,town,room,roads,model-trees,model-building node scripts/studio-walk-3.mjs --built
node scripts/studio-home-smoke.mjs
```

## Selected views

| Phone | Phone | Mouse |
| --- | --- | --- |
| [Arena plan](studio-proof/walk-3/phone-tether.png) | [Town](studio-proof/walk-3/phone-town.png) | [Building](studio-proof/walk-3/high-model-building.png) |
| [Motion](studio-proof/walk-3/phone-motion.png) | [Fire](studio-proof/walk-3/phone-effects.png) | |

![Touch arena tools on a 390-pixel-wide phone profile](studio-proof/walk-3/phone-tether.png)

The production [phone preview before](studio-proof/walk-3/phone-model-building-fail.png) had zero height. [After](studio-proof/walk-3/phone-model-building.png) it measures 390 × 287 px. [Desktop](studio-proof/walk-3/high-model-building.png) measures 940 × 641 px. These are separate runs with randomized variations.

On 31 December 2026 UTC, 575 tests in 53 Studio files passed. All 26 stops ran with both input methods on the development server and on the built site. The combined production process ended with signal 15 during the mouse pass, which then ran separately. The new preview check caught the missing building on the prior bundle. After the CSS correction, the production build, pre-script check, project setup and all three project designers passed on both profiles. Studio Home also passed its separate import and unsaved-session checks.
