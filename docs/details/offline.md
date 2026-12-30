# Install and play offline · integration notes

[Current guide](../guides/offline.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 1.4 Publish a game that plays offline

Two calls. The Vite plugin writes the web app manifest and a service worker that stores every file of the build:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { offlineApp } from 'fresnel-engine/vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  build: { target: 'es2022' }, // for `await` outside a function
  plugins: [
    offlineApp({
      id: 'my-game', // names the caches: two games on one origin need two ids
      version: pkg.version,
      manifest: {
        name: 'My Game', short_name: 'My Game', description: 'What you do in it.',
        id: '/my-game/', // its path at your address
        start_url: './', scope: './', // never change these three once somebody has installed the game
        display: 'fullscreen', orientation: 'landscape',
        background_color: '#0b1a26', theme_color: '#0b1a26', // the first colour the page draws
        icons: [
          { src: './icon-180.png', sizes: '180x180', type: 'image/png' },
          { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: './icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
```

```ts
// The game, as early as possible, in the built version only.
import { installOffline, offlineText } from 'fresnel-engine/offline';

if (import.meta.env.PROD) void installOffline({ onChange: (status) => showOffline(offlineText(status), status.updateReady) });
```

- **First visit.** Every file is stored in the background. `state` goes from `installing` to `ready`, also on the page
  as `<html data-offline="ready">`. After that the game starts without a network. `offlineText(status)` says it in
  words, with the size: “Ready to play offline · 64 MB”. `watchOffline` follows the same
  `OfflineStatus` from a settings screen.
- **When it goes wrong.** A download that broke off goes on where it stopped, with the next connection or launch. A
  file the browser has cleared is fetched again. With no space left, `state` is `unavailable` and `why` is `full`.
- **A new release.** Publish the new build over the old one. It is downloaded while the player plays on
  (`updateReady`), and starts on the next launch, a reload included. A window that is already open keeps the files of
  the release it was opened with, so two windows can run two releases for a while.
- **A roll back** is a release like any other: publish the old build again.
- **Saves.** Keep them in `SaveStore` (§3.4). It carries an old save forward through `migrate`, and an older build sets
  a newer save aside instead of overwriting it.

Serve over HTTPS or localhost, let `sw.js` be revalidated, and answer missing files with a 404, not with the page.
Another build tool can write the worker itself with `offlineWorkerSource({ id, revision, files })`.

**On the Home Screen.** Installed, a game has its own icon, the whole screen and storage the browser doesn't clear.

```ts
import { drawLaunchImages, fillHomeScreen, InstallOffer, installSteps } from 'fresnel-engine/offline';

fillHomeScreen(); // the strips an iPhone leaves free when a game is turned, and touches that land beside their button after a turn
void drawLaunchImages(); // the game's colour and icon while an iPhone opens it, instead of white

const offer = new InstallOffer('my-game.install'); // as the page starts: browsers make their offer once
offer.onChange(() => showInstall(offer.way, offer.suggest));
```

- `homeScreenReport()` says in one line how often either was put right, for a bug report. It is empty in a browser tab.
- `offer.way` is null when there is nothing to offer: hide the button. For `prompt`, the button calls
  `offer.install()`, which opens the browser's dialog. For every other way show `installSteps(offer.way)`: Share and
  Add to Home Screen on an iPhone or iPad, Add to Dock in Safari on a Mac, the menu in Firefox on Android, and “open
  this page in Safari” inside another app.
- `offer.suggest` is true on an iPhone or iPad, where the browser gives no sign of its own, until the player closes the
  card (`offer.dismiss()`). Show it on the title screen, never over play.
- An iPhone keeps the installed game's storage apart from Safari's: it downloads the game once more and starts with
  new saves. Offer it early.

**The checklist.** The build prints what is missing (`manifestProblems`):

| What | For |
|---|---|
| `name`, `short_name` (12 letters at most), `description` | the install dialog and under the icon |
| `id`, `start_url`, `scope`, and an address that stays | the same app after every release: change one and players have two |
| An `id` that no other game at the address has: `/my-game/`, not `./`, which is the address's root whatever folder the game is in | two games side by side: with one `id`, installing the second replaces the first in Chrome and Edge |
| `display: 'fullscreen'`, `orientation`, `viewport-fit=cover` in the page | no browser bars, the way round you want, and the corners of a phone |
| `background_color`, `theme_color` as the first colour drawn | no flash at launch |
| Icons of 192 and 512 pixels, and a `maskable` one of 512 with its picture in the middle 80% | Android, Windows, macOS |
| A 180×180 icon without transparency | iPhone and iPad (`apple-touch-icon`, which the plugin adds) |
| `apple-mobile-web-app-capable`, which the plugin adds | the launch picture on an iPhone, instead of a white screen |
| `screenshots`, `form_factor` `wide` and `narrow`, not stored for offline play | Chrome's larger install dialog; optional |
| Nothing fetched from another server, and plain words where a part needs a network | play without one |

[Storm Rescue](../../external/storm-rescue/README.md) is a complete game set up this way, outside this repository's build.
