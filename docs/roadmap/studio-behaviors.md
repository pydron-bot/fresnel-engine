# TypeScript behaviors in Studio

[Workspace](studio-shell.md) · [Components](components.md) · [Teamwork](studio-teamwork.md) · [Publishing](studio-publishing.md)

## Design for a script on an object

**Project and source.** A component scene can already run a gate behavior. Use the same component, document ID, compiler, editor and player for an imported script. New files belong under `Scripts/`, and only there: a project file with a script anywhere else, or with any file under `node_modules`, is refused, and a script elsewhere in a folder is moved there with a note. A folder or ZIP should contain readable UTF-8 TypeScript, for example `Scripts/Lift.ts`. The project store still edits the versioned source record so its references, overrides, recovery, diff, merge and undo work exactly as for a gate. Convert only at file boundaries. Keep reading and writing existing `Behaviors/*.behavior.json` in their original form. Import copies text into the project. It never executes the file or follows imports.

**Available code.** A file exports literal defaults in `fields` and one `update(game: Game)` function. Use the documented Studio operations below. Studio grants no direct module imports in this first version. In particular, no internal engine paths, third-party libraries, browser globals, dynamic calls or arbitrary JavaScript enter the game. The compiler supplies the supported declarations locally. Future package bindings must be limited to documented exports, with explicit argument checks and an interpreter operation for each.

**Editing.** Choose a component object, add Behavior and select the file. The inspector builds controls from the names and types of its defaults. An instance may override the height and speed without modifying the script or a second instance. Stop discards simulation state. Undo reverses the last saved edit. Unsaved source stays in the editor’s draft. A compile error points to the source line and leaves the last working file intact.

**A lift.** A thin level block starts flush with the floor. A read-only `game.standing` reports feet supported by the top of this block, taking its footprint and heading into account. The script advances a target by speed times the fixed step while occupied and returns it to zero when empty. The player rides the actual vertical movement, can walk off and falls under normal gravity. Start with the walking player and a root block. Keep ordinary gates, cars and animated characters independent of this support.

**Building and running.** Studio and `npm run export -- Project.zip --preset single --out game.html` use the same strict TypeScript checks and the same small instruction set. The command wraps the built Fresnel CLI. Neither path executes source during export. Ship instructions and line numbers, leaving source out unless requested. Play and the downloaded game use the same fixed-step interpreter. A throw, invalid number or update that exceeds 2,048 instructions stops that instance and identifies its script, object and line. Stop and repair it or save a compatible revision during Play. Other instances continue. The checks are application limits, not process isolation.

**Consent.** Opening, importing or inspecting a project cannot start a behavior. Before Play or a preview, Studio lists unapproved files and short revisions and asks **Allow and play** or **Cancel**. Closing the question declines. A grant is local to this browser, project ID, script reference and full hash computed from source. It never travels in the project. A changed file or new copy asks again. When browser storage is unavailable a grant lasts only for this page. A live edit requires the same approval before replacing running instructions. A published game identifies its behaviors on its own Start screen and waits for Start.

## Your first script — ride a lift

1. Start Studio with `npm run dev` and open `/studio/home.html`. Create a project with the blank template. Choose **Edit in Studio → New → Lift ride**. This sets the starting scene if the project has none. Studio selects **Platform**. On a phone tap **Inspect**.
2. Find **Behavior**. Set **height** to 4 and **speed** to 2. These are metres and metres per second. Press Enter or move focus after each edit. Choose **Play**. Read the permission question. **Cancel** returns without running a script. If you trust this version, press Play again and choose **Allow and play**.
3. Hold W or ↑ until you see **Going up**, then let go. The deck carries you up four metres in two seconds. Walk forward off it and watch the deck descend. Press **Stop**.
4. Try a mistake. Change **speed** to 0 and play again. The message names Lift, Platform and line 4. **Stop → Undo** restores the speed without changing the height. **Edit code** opens the file. A typing mistake such as `game.lift("high");` is caught before Save. A thrown error is caught during Play.
5. To try your own file, save the example below as `Shuttle.ts` in a text editor, choose **Assets → Import** and pick it. Select **Platform** again and switch **TypeScript file** to **Shuttle**. You can also use **New → TypeScript behavior** and replace its example. Each version asks for consent the first time you play it. The inspector uses names from `fields`, so the height and speed overrides still apply.

```ts
export const fields = { height: 3, speed: 1.5 };

export function update(game: Game): void {
  if (fields.speed <= 0) throw new Error("Speed must be positive");
  const step = fields.speed * game.dt;
  if (game.standing) {
    game.state = game.state + step;
    if (game.state > fields.height) game.state = fields.height;
  } else {
    game.state = game.state - step;
    if (game.state < 0) game.state = 0;
  }
  game.lift(game.state);
}
```

The part after the colon in `game: Game` tells TypeScript which tools you have. `fields` holds the inspector values. `game.state` remembers a number between updates on this object. Adding speed times elapsed seconds gives the same movement on different displays. The script requests a target height. The deck moves by at most 0.065 metres per tick, or 3.9 metres per second.

For another object use a component scene and a level, top-level block. Choose **Add component → Behavior**, set **TypeScript file** and leave **Block walking** off. Put the top face at floor level or up to 3 cm above it. Only a script that reads `game.standing` turns its block into a moving support. The player can walk off the sides. This first version carries the walking player vertically. It does not carry vehicles, third-person characters or passengers on tilted or nested objects. The trim and railings are visual.

### What to look for

These screenshots show the imported Shuttle script on a 360 × 740 touch profile and a 1280 × 820 desktop. The height is 4 and speed is 2, except for the deliberate speed error.

| Check | Phone | Desktop |
| --- | --- | --- |
| Two settings | [Inspector](studio-proof/lift/phone-fields.png) | [Inspector](studio-proof/lift/desktop-fields.png) |
| Invalid speed | [Line 4](studio-proof/lift/phone-error.png) | [Line 4](studio-proof/lift/desktop-error.png) |
| Studio | [Bottom](studio-proof/lift/phone-studio-bottom.png) · [Top](studio-proof/lift/phone-studio-top.png) | [Bottom](studio-proof/lift/desktop-studio-bottom.png) · [Top](studio-proof/lift/desktop-studio-top.png) |
| HTML game | [Bottom](studio-proof/lift/phone-game-bottom.png) · [Top](studio-proof/lift/phone-game-top.png) | [Bottom](studio-proof/lift/desktop-game-bottom.png) · [Top](studio-proof/lift/desktop-game-top.png) |

### Play outside Studio

Use **Files → Publish game → Single file** and open the downloaded HTML. Start the game and repeat the walk. For command-line publishing, **Export** the editable ZIP from Files and run the following in the repository after `npm ci`. Substitute the ZIP name you downloaded.

```sh
npm run export -- Overlook.fresnel.zip --preset single --out Overlook.html
```

For source control, new scripts in the ZIP or project folder are plain TypeScript under `Scripts/`. Edit a folder copy and synchronize it through Studio. Use Studio to save a fresh ZIP after changes. Older behavior JSON files still open in the same editor.

## Open a gate with a key

1. Open `/studio/home.html` with `npm run dev`. Create an empty project. Choose **Edit in Studio** and **＋ → Key walk**. With no previous start this becomes the starting scene.
2. Inspect **Gate**. Scroll down to **Behavior**. The **Security gate** prefab starts with a radius of 2.5 metres. Its instance in Key walk overrides just that value to 3.5. Change it to 3.75. Use **Revert** to follow the prefab, or **Apply to prefab** to pass the change back.
3. Open **Key gate** in the document picker or use **Edit code**. Type `game.` for completions, press Ctrl+Space or tap **Complete**. A completion inserts the highlighted API text. **Check** checks the entire file. Try `game.lift("red");` inside the update function. Choose **Save** to see the diagnostic and select the line. Replace the string with `fields.height`, then save.
4. Choose **Play**. Review the list of behaviors and decide whether to allow these versions. Move forward with W or hold ↑. Walk through the brass key. The gate lifts when you are near and hold the right key. Back away to close it. With **Block walking** enabled, the block stops the walking player until it rises 1.8 metres.
5. While playing, choose **Code**. Replace `"Gate open"` with a different message. **Save & test** writes one project change and asks permission for the revision. With the same field names and types the next tick uses the new program, including after an error. Your position, collected keys and the instance’s numeric state survive. If the fields changed, Studio tells you to stop and play again. The current game retains the old version.
6. Stop, choose the project name and select **Publish game → Single file**. Open the file and press Start. To compare with the command line use **Export** on the same project snapshot and run `node dist/cli.mjs export Walk.fresnel.zip --preset single --out walk.html` after `npm run build`. The CLI and browser run the same type and instruction checks on all referenced behaviors.

For an existing component scene, make a document with **＋ → TypeScript behavior**, select an entity and use **Add component → Behavior** to pick the file. Use a separate entity with a **Key pickup** component to grant a matching key. A behavior can be attached to a prefab or variant. Each placement runs independently. The normal inspector, inheritance, apply, revert and history controls work on the named fields. Defaults are used when a value is absent. Removing a declaration leaves the saved setting dormant so other versions can still read it. The behavior document stores plain TypeScript in its `source` field. `fresnel diff` and `fresnel merge` compare lines and ask about overlapping edits.

## The language

```ts
export const fields = { radius: 3, height: 3, key: "brass", enabled: true };

export function update(game: Game): void {
  if (fields.enabled && game.distance < fields.radius && game.hasKey(fields.key)) {
    game.lift(fields.height);
    game.say("Gate open");
  } else {
    game.lift(0);
  }
}
```

Studio supports a subset of TypeScript. Use a plain fields object with numeric, boolean or short string defaults and one update function. The compiler checks it against the local Game declaration with strict TypeScript. It accepts local variables, assignment, comparisons, arithmetic, short-circuit logic, if/else, while, return and throw. Use plain assignment such as `n = n + 1`. Types are for `game: Game`, `update(): void` and `number`, `string` or `boolean` locals. Any other, such as a type argument on a call, is refused before TypeScript works it out. Imports, additional functions, general object access and asynchronous code are outside the language. Line ends are saved as LF, whichever a file comes with. There are up to 32 fields and 16,000 characters or 500 lines per behavior.

| Expression | Meaning |
| --- | --- |
| `game.seesPlayer` | Read-only. True when this object’s [Guard](studio-guards.md) sees the player. Hearing alone and other objects return false. |
| `game.standing` | Whether the walking player is supported by this block’s top face |
| `game.distance` | Horizontal metres between the object and the player |
| `game.dt`, `game.time` | Seconds per step and since Play started |
| `game.state` | One persistent number for this instance, initially zero |
| `game.hasKey(name)` | Whether this player collected a matching key in this session |
| `game.lift(metres)` | Approach a local height relative to the starting position |
| `game.turn(degrees)` | Set local heading relative to the start |
| `game.say(message)` | Briefly display plain text |

To try failure recovery use `throw new Error("Check the gate");` or `while (true) {}` as the body of update. The affected instance stops with a behavior, object and source line. Other instances continue. Repair the file with **Code**. Compilation failures keep the last saved copy. Drafts stay in the current tab’s session storage when available. If the file has changed since a draft was started, the editor shows the draft and asks which to keep, **Use my draft** or **Use the saved file**. If two tabs save at the same moment there are two files, and the editor offers to open either. Use **Reset draft** to start again. After loading the editor and compiler, checking, completing, saving and repairing code work with the network disconnected. Reloading a hosted page or loading a feature for the first time still requires its files.

## What a behavior can do

A gate can ask whether the player has the brass key. It cannot list the inventory or reach into another gate. Each instance gets its own settings and one number of state. A lift can move its block and carry someone standing on top. It cannot set the player’s position directly.

| Area | Allowed | Outside the language |
| --- | --- | --- |
| Inputs | The values in the table above, literal defaults and this object’s own overrides | Other objects, the scene tree, inherited settings, getters and computed property names |
| Output | A lift target in metres, a turn in degrees, a plain message or a reported error | Markup, page elements, storage, files, sockets and network requests |
| Data | Finite numbers, switches and text | Arrays, additional objects, constructors, prototypes and dynamic calls |
| Control flow | Branches, bounded work in a loop, early return and a message with `throw` | Recursion, callbacks, imports, asynchronous work, catching errors or reading a stack |

The compiler recognizes `throw new Error("Stop")` as a request to report the message. It never gives the script an error object. A message can display up to 160 characters. A string literal or text setting can hold 160, and a combined string can hold 256. Building a longer string stops the instance. Text limits count UTF-16 code units. A script compiles to at most 1,024 instructions before execution, even if a loop would only run once.

## Trust and publication

Opening a project can read, parse and type-check code to display fields. It never calls update. Workspace Play and teamwork trial runs request permission for new versions by project, file ID and source digest. Decline to keep editing. A new digest needs a new decision. Permissions remain in browser storage on that origin or in memory if storage is unavailable. Clearing site data also removes locally stored projects, so export them first.

A repeated placement of the same file needs one decision. When two files in the scene have the same display name, use the document IDs in the question to tell them apart. Each file has its own row, and quotation marks in a name are shown as an apostrophe. Studio shows a short revision but checks the entire digest. If the selection changes while the question is open, press Play again to review it. A project copy gets its own ID and asks again. Reopening the same project ID with identical file IDs and code can reuse its decisions on this device. A compatible live edit stays in the current Play session until Stop. It does not change the code attached to an older approval.

Studio compiles the supported syntax to data for its interpreter. The interpreter calls only the operations above. It exposes no DOM, network, file system, browser storage, arbitrary JavaScript calls or project editor. Each update has a budget of 2,048 instructions, a scene has at most 128 behavior instances, and all of them together may take 32,768 instructions in one sixtieth of a second. The behavior that exceeds either budget stops. Turning or lifting very wide blocking objects is spread over later steps when there are many of them, so the barrier may follow the picture a moment later. A gate of ordinary size never waits. Brackets and blocks nest up to 512 deep. This is an application-level restriction inside the page. It provides no separate browser process or security sandbox. Treat unknown files with care. Large or malformed projects can still consume resources during parsing and type checking.

A published game runs the compiled instructions after Start. Names, line numbers, operands and literal values are readable in the game. Default builds omit the TypeScript source. Choose **HTML with TypeScript source** or use `--source` to include it explicitly. Avoid secrets in all project files.

Projects with files in `Scripts/` need the version that introduced them. Up to 9.0.0-rc.77 Studio and the command line call such a file damaged. Newer versions read in it which one they would need.

## Local checks

```sh
npm test -- tests/studioBehavior.test.ts tests/studioHostile.test.ts tests/studioScript*.test.ts
npm run test:studio-lift
npm run test:studio-behaviors
npm run build:site
node scripts/studio-behavior-smoke.mjs --preview
```

The browser check starts from an empty project with desktop and touch controls. It edits an override, rejects a type error, declines permission, stops a loop and a throw, fixes the code in Play, compares publishing outputs and plays the standalone game. Set `ROADMAP_SHOTS` to save screenshots.
