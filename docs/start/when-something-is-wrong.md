# When something is wrong

Look for what you see, then read the cause and the cure. The names in the code are those of [Night Round](first-game/1-ground.md), but the causes are the same in every game.

First look into the browser's console, because most faults say their name there. On a computer press F12, or on a Mac Option, Command and J in Chrome. The console of a phone needs a cable and a computer, so try the same address on the computer first.

## A dark page

The page stays dark, and Night Round still says "Night is coming…".

- **An error stopped the code.** Everything after the failing line never ran, so nothing was drawn. The console shows the line.
- **A file is missing.** The console names an address with 404, or says that `<!doctype` is not valid JSON. `loadAsync` waits for the file, fails and stops the code. Files for the game belong in `public`, and `walker.glb` in the code means `public/walker.glb`.
- **The built game was opened with a double click.** The address starts with `file:`, and there a browser loads no game script. Run `npm run preview`, or put `dist` on a host.
- **The built game lies in a subfolder and finds none of its files.** Set `base: './'` in `vite.config.ts` and build again.
- **The browser can draw neither with WebGPU nor with WebGL 2.** The console says "Could not start WebGPU or WebGL 2 renderer". Update the browser, and switch hardware acceleration on in its settings.

## Nothing moves

- **The picture never changes.** The loop isn't running. `new EngineLoop({ … })` needs `.start()` at its end.
- **Only the player stands still.** `update` moves an actor, but `interpolate(alpha)` in `onRender` puts it where you see it. Without that line the camera moves and the walker stays behind.
- **The keys do nothing.** `keys = input.poll(dt)` must run in every `onRender`. Click into the game once, because the page only hears keys while it has the focus.
- **Everything stops while another tab is open.** A browser pauses hidden pages. That is meant to be so.

## Walking backwards

W moves the walker toward you or sideways. `cameraYaw` must be the angle of the camera, `rig.yaw`. The walker's own `yaw` is no use here, because the two count from opposite directions: a walker with 0 faces south, a camera with 0 looks north.

## Things fly across the map

You set `position` to a new place, and the actor or the camera glides there. Both draw between an old place and a new one. After every jump call `resetInterpolation()` on the actor and `snap()` on the camera rig.

## No sound

- **Nobody has tapped yet.** Browsers keep a page silent until the first tap or key. Switch the sound on in the handler of a button: `if (!audio.isEnabled) audio.toggle();`
- **It was switched on and off again.** `toggle` does both in turn. Ask `isEnabled` first.
- **The phone is muted.** On an iPhone, look at the switch or button on its side too. It can silence a page while videos still play. Nobody has tried Night Round's sound on an iPhone yet.

## A blurry picture

The `phone` and `low` tiers draw fewer pixels than the screen has and fill in the rest, to keep the game quick. To compare, add `?tier=high` to the address. If your phone can take it, start with another tier: `GamePipeline.create(scene, camera, { tier: 'medium' })`.

## The build refuses await

`npm run dev` works, but `npm run build` stops with "Top-level await is not available in the configured target environment". Vite 6 builds for browsers from 2020, which can't wait outside a function. Set `build: { target: 'es2022' }` in `vite.config.ts`.

## npm finds no fresnel-engine

`npm install fresnel-engine` ends with "404 Not Found". The engine isn't on npm. Install the packed file: [Get the engine](get-the-engine.md#add-it-to-a-vite-project).

## No WebGPU on the phone

Your own address on the Wi-Fi starts with `http`. Browsers give WebGPU only to pages with `https`, and to `localhost` on the same machine. The game then draws with WebGL 2. You need do nothing. To try WebGPU on the phone, [put the game online](first-game/7-online.md).

The other way round, add `?backend=webgl` to the address on your computer to see what a browser without WebGPU shows.

## Two copies of three.js

The console warns about "Multiple instances of Three.js". This happens when `fresnel-engine` is a link to a folder with its own `node_modules`: the engine takes its three.js from there and your game takes another. The two don't know each other's materials. Install the packed file instead of the folder. If you must link, add this to `vite.config.ts`: `resolve: { dedupe: ['three'] }`.

## An old version stays

You uploaded a new version, and the game still shows the old one. A game with `offlineApp` starts from the files it has stored. It fetches the new version while you play the old one, and shows it at the next start. Open the game twice.

If it stays old after that, your host may tell browsers to keep `sw.js` for a long time. Look in the host's settings for the caching of that file, and switch it off.
