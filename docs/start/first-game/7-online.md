# Night Round 7: put it online

At the end of this lesson anybody can play your game at an address of yours, put its icon on their home screen, and play without a network.

Go on in the project of [lesson 6](6-phone.md), or copy `10-phone.ts` from `steps` over `main.ts`.

## Build it

```sh
npm run build
npm run preview
```

The first command writes the finished game into the folder `dist`: a page, its scripts and style, the walker and the icons. That folder is all you publish. The second command shows it at an address on your computer. Play a round there, because the built game is what others get.

Opening `dist/index.html` with a double click shows only [a white page](../when-something-is-wrong.md#a-white-page). A browser won't load a game's script from a file on the disk. It needs an address.

## Put it on a host

The game needs no program on a server, only a place that hands out files. That is called a static host, and many are free for small sites. Three things matter:

- **HTTPS.** Without it a browser gives no WebGPU, and stores nothing for offline play. Nearly every host has it.
- **A missing file is an error 404.** Some hosts answer every wrong address with your start page. Switch that off, or a missing model shows up as a strange error in the game.
- **You may upload a folder.** Drop `dist` into the page of the host, or let it take your project from Git, run `npm run build` and publish `dist`.

Your game may lie in a subfolder, such as `https://example.org/games/night-round/`. That works because of `base: './'` in `vite.config.ts`: every address in the built game starts from its own folder.

## Make it an app

Three files in the folder `online` of your project do this. The first replaces `vite.config.ts`:

```ts file=examples/first-game/project/online/vite.config.ts
import { offlineApp } from 'fresnel-engine/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built game works in any folder
  server: { host: true }, // so that your phone can open it too
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [
    // `id` names the stored files: every game at one address needs its own.
    offlineApp({ id: 'night-round', version: '1.0.0', manifest: 'app.json' }),
  ],
});
```

`offlineApp` adds two files to every build. One tells a phone the game's name and icon. The other, `sw.js`, stores the whole game on the device after the first visit.

Copy `app.json` beside `vite.config.ts`. This is what a phone wants to know:

```json file=examples/first-game/project/online/app.json
{
  "name": "Night Round",
  "short_name": "Night Round",
  "description": "Light six beacons on the hills before dark.",
  "id": "/night-round/",
  "start_url": "./",
  "scope": "./",
  "display": "fullscreen",
  "orientation": "any",
  "background_color": "#1a1626",
  "theme_color": "#1a1626",
  "icons": [
    { "src": "./icon-180.png", "sizes": "180x180", "type": "image/png" },
    { "src": "./icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "./icon-512.png", "sizes": "512x512", "type": "image/png" },
    {
      "src": "./icon-maskable.png", "sizes": "512x512", "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

`id` is the path of the game on your host, for example `/games/night-round/`. Choose it once. After somebody has installed the game, a new `id` is a new game to their phone. The four icons lie in `public`. Draw your own at the same sizes.

Copy `offline.ts` into `src`:

```ts file=examples/first-game/project/online/offline.ts
import { installOffline, offlineText } from 'fresnel-engine/offline';

// A small line under the button says whether the game is stored.
const line = document.createElement('small');
document.getElementById('card')!.append(line);

// Only the built game has a worker that stores it.
if (import.meta.env.PROD)
  void installOffline({
    onChange: (status) => {
      line.textContent = offlineText(status);
      if (status.updateReady) line.textContent = 'New version: open again';
    },
  });
```

And make `import './offline';` the first import in `main.ts`.

Run `npm run build` again. If an icon has the wrong size or a line of `app.json` is missing, the build prints "not a whole app" and the reason. It doesn't stop.

## See it run

Run `npm run preview` and open the address. After a moment the title says "Ready to play offline · 3 MB". Stop the preview and reload the page. The game still starts.

Then upload `dist` and open your address on the phone:

- **On an iPhone or iPad:** **Share**, then **Add to Home Screen**.
- **On Android:** the menu of the browser, then **Install app** or **Add to Home screen**.

[Night Round on this site](../../../examples/first-game/index.html) is the game without these files, so it doesn't install. [Storm Rescue](https://deeek.org/fresnel-engine/storm-rescue/index.html) is a whole app made with the same `offlineApp`.

## Change it yourself

Change the name in `app.json` and a color in the game. Raise `version` in `vite.config.ts`, build and upload. The next visit still shows the old game and stores the new one. When that is done, the title says "New version: open again", and the visit after that shows the new game.

## What can go wrong

- **Players see an old version.** That is the rule above: [an old version stays](../when-something-is-wrong.md#an-old-version-stays).
- **The build stops at** `await`. The target is missing: [the build refuses await](../when-something-is-wrong.md#the-build-refuses-await).
- **An installed game on an iPhone downloads everything again.** An iPhone keeps an installed game apart from the browser, with its own files and its own saves.

A test builds the game with these three files, cuts the network and starts it again, in Chromium. Nobody has installed it on a real phone yet.

That is the whole game. What next?

- **Know the engine better:** [how a frame is made](../../guides/frame.md), and [walls, rays and triggers](../../guides/walls-rays-triggers.md).
- **Build inside one of our games:** [make a town of your own](../../games/make-a-town.md) for Curbside, or [an arena](../../games/make-an-arena.md) for TETHER.
- **Look something up:** [the words you will meet](../words.md), or the [API reference](https://deeek.org/fresnel-engine/learn/index.html).
