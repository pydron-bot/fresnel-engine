# Publish a Studio game

Start with the [fifteen-minute game](studio-first-game.md). Studio and the `fresnel` command write local files. You choose where to host them.

## Project files

Open **Publish game**. Studio follows the start scene, tiled world, component scene, [mission](studio-missions.md) or [story](studio-stories.md). Choose **Change start** if several are available. You can also use the file’s **⋯ → Start the game here**. Choose **Repair link** if a referenced file is missing. Restore the file or choose a replacement, then publish again.

The review shows the content size, how many files were left out and the final size with the player. Expand **Included files** to see the input paths and sizes. Presets from [extensions](studio-extensions.md) can add their own settings to that review.

## Play before sending a link

1. Open **Publish game**, choose a preset, then tap **Try on phone** on the download sheet. Everything stays in the browser.
2. Tap **Play**. In the driving template, hold ↑ until the speed changes. Check that the speedometer, settings and steering buttons are visible together.
3. Use **Rotate** while driving. The game keeps running as the view changes between 390 × 844 and 844 × 390 CSS pixels. Rotating the actual screen also changes the preview. Studio scales the frame down to fit, so check the physical size of touch targets on a real phone too.
4. **Restart** loads a fresh copy at the title. **Back** closes the player and returns to the same download with the file list as you left it. To change a control or the starting scene, cancel the download, edit the project and publish again.

The preview runs the exported player in an isolated frame. Single-file games use the prepared HTML. Web and installable games embed the same player, prepared data and preset settings in one page for this test. Studio keeps the original download intact. Any project behaviors start as they would in the downloaded game. The frame has no access to Studio storage and discards progress when closed.

Check the actual hosted URL for loading paths, saved checkpoints, installation, offline use and device performance. A large game may need more memory to preview than to download. If graphics fail, use **Restart** above the frame or **Back** to get the files.

To repeat the touch test from the engine checkout, run `node scripts/studio-rehearsal-smoke.mjs`. Set `ROADMAP_SHOTS` to a local directory for screenshots.

## Choose a download format

| Preset | Download | How to play |
| --- | --- | --- |
| Web page (`web`) | ZIP with HTML and a player script | Extract the files together and serve the folder at any depth. |
| Installable web app (`pwa`) | ZIP with the same game, icons, manifest and offline worker | Serve over HTTPS or localhost. The start screen says when the game is **Ready to play offline**, and offers **Install** where the browser can. On an iPhone it shows the way through **Share**. |
| Single file (`single`) | HTML with the player and game embedded | Open locally in a browser that permits scripts in downloaded HTML, or host the file. Mobile file preview apps may only show the markup. |

Use a separate folder per game. Keep all filenames unchanged. Serve JavaScript as JavaScript and `.webmanifest` as `application/manifest+json`. Avoid a host that rewrites every file to HTML or forbids the inline data, styles or scripts your preset uses. Clearing site data removes offline copies.

To update an installable game, publish the same project again and replace the whole folder. A window that is open keeps the version it started with and says that an update is ready. The next launch opens it, with or without a network. Browsers know the installed game by its project. A copy of the project in a second folder of the same address counts as the same app, so make a new project for a different game.

Models and recordings can come to 200 MB together. A phone gives up much earlier: Studio warns from 60 MB. Names and dialogue are displayed as text. [Behaviors](studio-behaviors.md) are project code. Publishing type-checks them and includes their compiled instructions.

## Check the web files

**Publish game** checks the finished files before offering the download. In project files,
choose **More → Check web export** to inspect a ZIP or single HTML file again after a move
or a transfer. Choose the playable download. The editable project ZIP belongs in Import ZIP.
The check reads files locally and never starts the supplied player.

Run the same check from a checkout on a ZIP, single HTML game or extracted folder.

```sh
node dist/cli.mjs preflight game.zip
node dist/cli.mjs preflight game.html
node dist/cli.mjs preflight ./game --json
```

A clean JSON result is `[]`. Each finding gives a level, path and repair advice. Errors give
exit code 1 and block a new export. Warnings allow publishing. If Studio finds a misplaced
player, put `index.html` and `player.js` together at the root of the ZIP, matching case.
For an installable game, keep its manifest, icons and worker from the same export.
For a texture warning, resize the source PNG, JPEG or WebP and re-export its model.
The 2048 pixel long-edge threshold is a phone recommendation.

The checker understands the markup emitted by Studio. It checks paths, player placement,
game data, embedded GLB images and app files. It reads image headers, so a damaged image
with an intact header can still pass. It cannot check a host’s redirects, headers, offline
cache, script behavior or frame rate. Try the published URL on a phone. Rechecking a file
or folder is limited to 384 MiB, including uncompressed ZIP contents. Use the desktop CLI
for large games.

## Command line and CI

Use Node 24 and the same engine build that serves Studio. In an engine checkout run `npm ci` and `npm run build`. The command there is `node dist/cli.mjs`. A project that installs the engine package gets `node_modules/.bin/fresnel`. For a private build, run `npm pack` after building and install the resulting tarball with Three.js in the consumer.

Run these in a shell with the installed binary on the path. Use a new output name on each run.

```sh
fresnel export Sunrise.fresnel.zip --preset web --out Sunrise.zip
fresnel export Sunrise.fresnel.zip --preset pwa --out games/sunrise
fresnel export Sunrise.fresnel.zip --preset single --out Sunrise.html
python3 -m zipfile -e Sunrise.fresnel.zip source
fresnel export source --preset web --out from-folder.zip
cmp Sunrise.zip from-folder.zip
```

The default is `--preset web` and a new `game` directory. Single-file output defaults to `game.html`. A folder input must contain `project.fresnel` and the files it names. Keep symlinks out. Invalid inputs and occupied destinations fail with a nonzero status. A CI job can retain the output as an artifact. The command never deploys it.

For a byte check against Studio, compare the game ZIP from **Publish game** to the CLI output from **Export** with no edits in between. The same release and installed packages must be used. New projects have new IDs. The output uses stable key order, fixed dates and stored ZIP entries. HTTP compression can reduce transfer size.

## What runs

- A scene, a tiled world, or a component scene with resolved instances and variant changes. Project histories and unrelated files stay behind. Embedded GLB models, linked HUDs and scores travel with the game. World music changes on entry to a scored tile.
- The first top-level vehicle drives. Without one you walk. W and S move, A and D steer a car, and the arrow keys do the same. On foot the left and right arrows turn. Touch controls have the same functions. On a gamepad the left stick steers and walks, the triggers drive, A chooses and Start pauses. A top-level object named exactly `Finish` marks the goal: a line as wide as the object, turned the way it is turned. Remove or rename it for free play.
- Existing Studio Play limits still apply. Curbside and TETHER JSON files need their games. [Build the map with its game](studio-playable-maps.md) to distribute a standalone folder. The driving preview does not simulate traffic. HUD buttons with game-specific custom actions need their game integration.
- A phone may stop a game's graphics while it is out of sight. The game then says so and offers **Try again**, which loads the page anew.
- To diagnose a graphics problem on a hosted build, try `?backend=webgl`. For a headless regression run, use `npm run test:studio-export` with Playwright Chromium and Python 3 available. The test compares the actual downloads with CLI output from both kinds of input, runs a nested host and exercises offline reload, touch and replay.

## Fast taps in downloaded games

Publish again to pick up the fix. The standalone player now installs the same quick-tap handler as the site, before it reads the game. This covers the loading screen, menus and games that never construct an InputManager. Repeated taps still count separately. Text fields keep their usual selection behaviour.

Run `node scripts/studio-publish-taps.mjs` to build the scripts used by Studio and the CLI and open them offline in Chromium. This deliberately omits the world payload so it checks the first screen independently of gameplay. Each of five scripts got three clicks from three quick touches on each of a plain button, a delegateTaps group and an onTap control, prevented the second and third touch defaults, left both input taps alone and also delivered three mouse clicks. This checks event handling in emulation. Test browser zoom on an iPhone separately.

| Change in minified player bytes | Phone, touch | High, mouse |
| --- | ---: | ---: |
| Scene | +1,327 | +1,327 |
| Motion | +1,335 | +1,335 |
| Mission | +1,335 | +1,335 |
| Forest | +1,335 | +1,335 |
| Town | +1,378 | +1,378 |

Both tiers download the same script. The two listeners run on touch events only. They add no frame loop.
