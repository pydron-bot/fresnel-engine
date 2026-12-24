# TETHER · Standalone game

The standalone build includes the game, map designer, balance lab and animation lab. The shared Fresnel showcase still serves the same game at `tethered/index.html`. Only the dedicated build registers a service worker or links the install manifest.

## Build and run

Use Node 24 and npm in the Fresnel Engine checkout.

```sh
npm ci
npm run build:tether
npm run test:tether:offline
npm run preview:tether
```

The preview uses port 4178 by default. Open the URL that Vite prints. To verify offline support locally, use the loopback address. Other devices need an HTTPS origin for service workers.

Publish the complete contents of `dist-tether/` together at the root of a static site or at a directory such as `/games/operators/tether/`. Redirect a bare directory URL to the trailing slash. Serve `sw.js` as JavaScript with revalidation enabled, and `manifest.webmanifest` as `application/manifest+json`. Keep missing files as 404 responses. The game uses relative asset URLs and supports both the directory URL and `index.html` with launch parameters.

## Install and update

On first load, stay online while the browser downloads the release, about %TMB% MB. **Options** counts along and says **Ready to play offline** when it is done. **Install app** beside it opens the browser's dialog, or shows the steps where there is none: **Share → Add to Home Screen** on an iPhone or iPad, **File → Add to Dock** in Safari on a Mac. The installation stores both texture resolutions, game art, layout styles, local fonts if bundled, workers, all four HTML pages and lazy-loaded modules. Clearing site data requires a fresh online visit. A file the browser has cleared by itself is fetched again when you are online.

The worker serves a complete release from a cache scoped to its installation URL. A failed install leaves any previous working release in place. Updated files install in the background. They start the next time the game does, while windows that are open keep the old release. Offline play covers matches against bots and local tools. Quick play, sign-in and private rooms need a connection and say so without one.

## Verify and version

The [Playwright check](../../scripts/tether-offline.mjs) uses Chromium with a local server, checks the manifest and installability, verifies every expected file in the worker cache and clears the browser HTTP cache. The server refuses requests while the browser reloads offline. The check selects a faction, deploys, moves and fires. It also loads the auxiliary pages and checks that separate installation paths retain independent caches. Set `TETHER_DIST` to test another output directory. This check leaves the OS installation flow and physical device performance for device testing.

Set the game version in [release.json](../../examples/tethered/release.json) and document player-facing changes in the [game changelog](../../examples/tethered/CHANGELOG.md). The engine version and Git revision appear separately in the build stamp. The service worker revision also includes the content of the shipped files, so rebuilding a game version with new engine code or art invalidates the old cache.

## T7 · Play a private two-pilot match

Use [the room server](../../scripts/tether-room.mjs) only on a trusted network. It runs the same seeded game simulation as the clients. A room code chooses a session and provides no authentication. In private mode the server has no user accounts, TLS termination or persistent game state. Keep the port off the public Internet.

For persistent pilots and automatic pairing see [Quick play](tether-quick.md). For two tabs on the same computer, build the standalone game and run `npm run preview:tether` in one terminal. In another, run `node scripts/tether-room.mjs`. The default address is `ws://127.0.0.1:8789`. Use the same release of the game and room server.

1. On the first device, choose a built-in arena such as **Nightfall Array**. Open **Options → Multiplayer · Private room**.
2. Enter the server URL and a room code of 1–32 letters, digits, hyphens or underscores. Select **Join room**.
3. Join from the second device with the same URL and case-sensitive code. The first pilot takes Local 9 and sets the arena. The second takes Cassius Ore. Both play Assault, with bots filling the other slots.
4. On desktop, select **Resume** to lock the mouse. Pausing leaves the pilot in the match with idle controls. Leaving ends the connection for both players. Join again to start a fresh match.

For separate devices, the preview and server must be reachable on the local network. For example, if the host's LAN address is `192.168.1.25`, run these commands in separate terminals.

```sh
npm run preview:tether -- --host 192.168.1.25 --port 4178 --strictPort
node scripts/tether-room.mjs --lan --origin http://192.168.1.25:4178
```

Open `http://192.168.1.25:4178/` on both devices and enter `ws://192.168.1.25:8789`. The browser origin must match exactly. A page served over HTTPS needs a secure WebSocket endpoint. The static showcase does not host the server.

### How synchronization works

The server accepts up to four rooms of two pilots each. It validates controls, assigns teams and the seed, and advances at most one fixed tick per pair of inputs, targeting 60 Hz. Clients retain at most five unconfirmed inputs. All three simulations process the same ordered pairs. Every 60 ticks and at match end, the clients compare positions, health, ammunition, scores and other state against the server. A mismatch ends the session. Use matching builds and default simulation tuning. There is no rollback or mid-match rejoin. A slow or suspended device can slow both players. Waiting rooms expire after 120 seconds, and stalled matches after 30 seconds.

Run `node scripts/tether-room-test.mjs` for the loopback protocol and simulation checks. After a standalone build, run `node scripts/tether-room-smoke.mjs` for two independent Chromium contexts exercising the live menus, map selection, remote movement, firing, checkpoints and disconnection. Both scripts use ephemeral ports.
