# Curbside · Standalone edition

[Installable game](https://deeek.org/fresnel-engine/curbside/) · [Standard engine example](https://deeek.org/fresnel-engine/curbside-city/index.html) · [Chase camera](https://deeek.org/fresnel-engine/curbside/?play=1&view=chase) · [After Hours](https://deeek.org/fresnel-engine/curbside/?afterhours=1)

The standalone edition uses the same game implementation as the engine example. The standalone build has its own [release number](../../examples/curbside-city/release.json), [version history](../../examples/curbside-city/CHANGELOG.md), manifest, icons and scoped offline cache. The engine example keeps the engine version, changelog, shared asset directories and hub navigation.

## Install and play

1. Open the installable game online. Keep the page open while the browser downloads about %MB% MB. The title screen counts along, and the version history (tap the version number) says **Ready to play offline** when it is done.
2. Use **Install** on the title screen. It opens the browser's dialog, or shows the steps where there is none: **Share → Add to Home Screen** on an iPhone or iPad, **File → Add to Dock** in Safari on a Mac. Open the installed app once online. An iPhone keeps its storage apart from Safari's, so it downloads the game again and starts a new campaign: transfer yours with the backup controls below.
3. Close the app, enable airplane mode and reopen it. Try **Play**, switch worlds, then open **My Maps**. The **More at deeek.org** link opens another site and requires connectivity.

Clearing site data requires another online visit. A file the browser has cleared by itself is fetched again when you are online. A complete update downloads in the background and starts the next time the game does, while windows that are open keep the old release. An incomplete download leaves any previous working installation active, and goes on with the next connection.

## Edit roads and share maps

Choose **My Maps** on the title screen, then **Edit this world** or **Import map**. The editor accepts Curbside map format 1 JSON up to 2 MB. The reader checks required fields, graph references, content and map limits. A rejected file shows a reason and leaves the current world intact.

| Tool | Action |
| --- | --- |
| Move | Drag a junction. Keep at least 8 metres between junctions. |
| Extend | Drag from a junction to open ground or another junction. New streets need 12 metres of length. |
| Control | Tap a junction to cycle through stop, signal and clear. |
| Spawn | Tap a road to place the player. The gold dot marks the start. |
| Undo | Reverse up to 12 recent edits. |

Name the map and choose one of three save slots before leaving the editor. Use **Download map** to keep a separate file or share it. **Test drive** starts a session using the edited map. Go to **Worlds** and choose a built-in map to leave the test drive. Test drives with the same source map ID share a sandbox profile. They do not overwrite the campaign.

This is a road editor. Buildings, terrain and mission content remain in the map data. Moving a road does not move nearby lots, redraw their entrances or guarantee that a route is drivable. Check your layout with a test drive.

## Transfer progress

Campaign backups include the After Hours stars, best times and replay tracks. Older profile files without an After Hours record leave the local night series unchanged.

From the title choose **My Maps → Settings & Save**, or open **Story & Modes → Settings & Save** from pause. **Download save** exports the campaign profile, including the per-map story records, shared wallet, CRED, upgrades, After Hours records and legacy game settings. **Copy Save JSON** uses the browser clipboard when available. Map files are exported separately.

To transfer, close other game tabs, open the destination installation, download its existing backup first and select **Restore backup**. Choose a Curbside profile JSON file and confirm replacement. A successful restore reloads the game. Restoring replaces that installation's campaign, including maps with no progress in the selected backup. The backup format is `curbside-profile` version 1. Arbitrary JSON and unrelated game saves are rejected. Keep downloaded files private if you do not want to share your progress.

The standard example keeps its previous origin-local save keys. Standalone campaigns use the installation path as a prefix. A new standalone installation starts a separate campaign until you restore a backup.

## Build and verify

Use Node 24 and npm from the Fresnel checkout.

```sh
npm ci
npm run build:curbside
npm run test:curbside:offline
npm run preview:curbside
```

Preview listens on port 4179 by default. Publish all of `dist-curbside/` at a site root or a trailing-slash directory. To include both standalone games in an existing showcase build, run `npm run build:games`. The equivalent Curbside-only command is `npm run build:curbside -- --outDir ../../dist-demo/curbside`. Run it after building the showcase, since the showcase build empties its output.

Use HTTPS or loopback, redirect bare directories to their trailing slash, serve `sw.js` as JavaScript with revalidation enabled and `manifest.webmanifest` as `application/manifest+json`. Keep missing paths as 404 responses. The [shared build plugin](../../scripts/standalone-pwa.ts) fingerprints all shipped files and the [worker](../../src/offline/worker.ts). A changed file rotates the cache even if the version stays the same. Use separate installation directories for Curbside and TETHER.

The [Chromium check](../../scripts/curbside-offline.mjs) validates installation metadata, the cache inventory, root and nested scopes, versioned asset requests and offline driving with the HTTP cache cleared and server refusing file requests. It also downloads a campaign backup and verifies editing, undo, slot persistence and an isolated test drive offline. Set `CURBSIDE_DIST` to test another directory. Use `FRESNEL_GPU=1` with a Vulkan-capable display for GPU-assisted Chromium. Physical iPhone performance and the OS-level home-screen flow still need device testing.

## Upgrade rehearsal in 0.95.0

The showcase now copies earlier shared saves to its own profile. A future replacement at exactly `/curbside/` on the same origin can also copy the shared wallet, the four maps and preferences stored with a campaign. An existing destination campaign wins. Original records remain available for rollback. Later progress stays in the new profile, so export a backup before changing versions. Independent installations such as `/fresnel-engine/curbside/` use separate saves. For those, use campaign export and import.

After `npm run build:demo`, point the following test at a classic Pages build. If you leave out `CURBSIDE_LEGACY_DIST`, the script builds a temporary copy of the installed checkout at `~/dev/curbside`.

```sh
CURBSIDE_LEGACY_DIST=/path/to/classic/dist npm run test:curbside:upgrade
```

The test runs both games at one local URL using a disposable Chromium profile. In the RC30 rehearsal, the new worker waited for the classic tab to close. A cold offline drive after restart used the new build. The wallet, scanner and package collections on all four maps transferred, and seven original records were unchanged. For a real switch, also test the installed iPhone app after a restart without network access and verify story progress and settings. The classic site is still in place.

## C1 comparison with Curbside 0.74.1

The reference checkout was at `e86476b`. This audit compared runtime assets and player-facing entry points. It does not establish complete simulation equivalence.

- At C1 all four original map JSON files matched byte for byte, including their roads and story content. RC22 subsequently added 319 Test Lake plants. The map tests load City, Low Key, Northridge and Test Lake.
- All 20 original game asset filenames are present. Eleven match the original files byte for byte. The [nine character replacements](../../ASSETS_CREDITS.md) use Fresnel rigs. The original install icons are included. The developer listening samples and social preview image are outside the gameplay bundle.
- The existing port includes races, jobs, frenzies, chaos runs, taxi work, police, garage, progression, wallet, radio and crossing features. See [parity coverage](../../tests/curbsideParity.test.ts) and [workshop coverage](../../tests/curbsideWorkshop.test.ts).
- C1 adds a working title install action, independent package and version history, road editing, validated file exchange, offline test drives and campaign transfer. The original editor's full scenery, content and graph diagnostics, debug probes and save cheats remain outside this edition.
