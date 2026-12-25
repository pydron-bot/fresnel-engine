# Publish a Studio game

Start with the [fifteen-minute game](studio-first-game.md). Studio and the `fresnel` command write local files. You choose where to host them.

## Project files

Open **Publish game**. Studio follows the start scene, tiled world, component scene or [mission](studio-missions.md). Choose **Change start** if several are available. You can also use the file’s **⋯ → Start the game here**. Choose **Repair link** if a referenced file is missing. Restore the file or choose a replacement, then publish again.

The review shows the content size, how many files were left out and the final size with the player. Expand **Included files** to see the input paths and sizes. Presets from [extensions](studio-extensions.md) can add their own settings to that review.

| Preset | Download | How to play |
| --- | --- | --- |
| Web page (`web`) | ZIP with HTML and a player script | Extract the files together and serve the folder at any depth. |
| Installable web app (`pwa`) | ZIP with the same game, icons, manifest and service worker | Serve over HTTPS or localhost. Visit online first, wait for installation, then reopen on that device offline. Use the browser’s install or Add to Home Screen command if offered. |
| Single file (`single`) | HTML with the player and game embedded | Open locally in a browser that permits scripts in downloaded HTML, or host the file. Mobile file preview apps may only show the markup. |

Use a separate folder per game. Keep all filenames unchanged. Serve JavaScript as JavaScript and `.webmanifest` as `application/manifest+json`. Avoid a host that rewrites every file to HTML or forbids the inline data, styles or scripts your preset uses. For a PWA update, replace the whole folder together and close the old game tabs. Each scope owns its cache. Clearing site data removes offline copies.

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
- The first top-level vehicle drives. Without one you walk. W and S move, A and D steer a car, left and right arrows turn on foot. Touch controls have the same functions. A top-level object named exactly `Finish` marks the goal at its X and Z position. Its width sets the gate span. Remove or rename it for free play.
- Existing Studio Play limits still apply. Standalone Curbside and TETHER maps need those games. The driving preview does not simulate traffic. HUD buttons with game-specific custom actions need their game integration.
- To diagnose a graphics problem on a hosted build, try `?backend=webgl`. For a headless regression run, use `npm run test:studio-export` with Playwright Chromium and Python 3 available. The test compares the actual downloads with CLI output from both kinds of input, runs a nested host and exercises offline reload, touch and replay.
