# When something is wrong

Look for what you see, then read the cause and the cure. The names in the code are those of [Night Round](first-game/1-ground.md), but the causes are the same in every game.

First look into the browser's console, because most faults say their name there. On a computer press F12, or on a Mac Option, Command and J in Chrome. The console of a phone needs a cable and a computer, so try the same address on the computer first.

## A dark page

The page stays dark. Night Round still says "Night is coming…" or, from lesson 5 on, shows its title and no hills.

- **An error stopped the code.** Everything after the failing line never ran, so nothing was drawn. The console shows the line.
- **A file is missing.** `loadAsync` waits for `walker.glb`, doesn't get it and stops the code. The built game says "responded with 404: Not Found". With `npm run dev` it says ``Unexpected token '<', "<!doctype "... is not valid JSON``, because Vite sends the page in place of the missing file. Files for the game belong in `public`: the code's `walker.glb` is `public/walker.glb`.
- **The loop isn't running.** `new EngineLoop({ … })` needs `.start()` at its end. Without it there is no picture and no error either.
- **The browser can draw neither with WebGPU nor with WebGL 2.** The console says "Could not start WebGPU or WebGL 2 renderer". Update the browser, and switch hardware acceleration on in its settings.

## A white page

You see "Night is coming…" in small letters on white. The built page has found neither its style nor its script.

- **You opened it with a double click.** The address starts with `file:`, and there a browser loads no game script. Run `npm run preview`, or put `dist` on a host.
- **It lies in a subfolder.** The page looks for its files at the top of the address. Set `base: './'` in `vite.config.ts` and build again.

## Nothing moves

- **The keys do nothing.** `keys = input.poll(dt)` must run in every `onRender`, or `readControls(dt)` from lesson 6 on. Click into the game once, because a page hears keys only while it has the focus.
- **A card is up.** From lesson 3 on, the walker stands still until you press the button on the card.
- **Everything stops while another tab is open.** A browser pauses hidden pages. That is meant to be so.

## The walk twitches

The game moves 60 times a second, and most screens don't draw in the same beat. Call `interpolate(alpha)` on every actor at the start of `onRender`, and give the camera `renderPosition` and `renderYaw`, not `position` and `yaw`. [How a frame is made](../guides/frame.md#between-two-steps) shows what happens between two steps.

## Walking backwards

W moves the walker toward you or sideways. `cameraYaw` must be the angle of the camera, `rig.yaw`. The walker's own `yaw` is no use here, because the two count from opposite directions: a walker with 0 faces south, a camera with 0 looks north.

## The camera flies across the map

You set an actor's `position` to a new place, and the camera takes half a second to get there. It follows smoothly, also over a hundred meters. After every jump call `snap()` on the camera rig. Call `resetInterpolation()` on the actor too, or it shows up for a moment between the old place and the new one.

## No sound

- **Nobody has tapped yet.** Browsers keep a page silent until the first tap or key. Switch the sound on in the handler of a button: `if (!audio.isEnabled) audio.toggle();`
- **It was switched on and off again.** `toggle` does both in turn. Ask `isEnabled` first.
- **The phone is muted.** On an iPhone, look at the switch or button on its side too. It can silence a page while videos still play. Nobody has tried Night Round's sound on an iPhone yet.

## A blurry picture

The `phone` and `low` tiers draw fewer pixels than the screen has and fill in the rest, to keep the game quick. To compare, add `?tier=high` to the address. If your phone can take it, start with another tier: `GamePipeline.create(scene, camera, { settings, tier: 'medium' })`. After that, `?tier=` in the address does nothing.

## The build refuses await

`npm run dev` works, but `npm run build` stops with "Top-level await is not available in the configured target environment". Vite 6 builds for browsers from 2020, which can't wait outside a function. Set `build: { target: 'es2022' }` in `vite.config.ts`.

## npm finds no fresnel-engine

`npm install fresnel-engine` ends with "404 Not Found". The engine isn't on npm. Install the packed file: [Get the engine](get-the-engine.md#add-it-to-a-vite-project).

## No WebGPU on the phone

Your own address on the Wi-Fi starts with `http`. Browsers give WebGPU only to pages with `https`, and to `localhost` on the same machine. The game then draws with WebGL 2. You need do nothing. To try WebGPU on the phone, [put the game online](first-game/7-online.md).

The other way round, add `?backend=webgl` to the address on your computer to see what a browser without WebGPU shows.

## Two copies of three.js

The console warns about "Multiple instances of Three.js being imported", and lamps light nothing. This happens when `fresnel-engine` is a link to a folder with its own `node_modules`: the engine takes its three.js from there and your game takes another. The two don't know each other's lamps. Install the packed file instead of the folder. If you must link, add this to `vite.config.ts`: `resolve: { dedupe: ['three'] }`.

## An old version stays

You uploaded a new version, and the game still shows the old one. A game with `offlineApp` starts from the files it has stored. It fetches the new version while you play the old one, and shows it at the next start. Open the game twice.

If it stays old after that, your host may tell browsers to keep `sw.js` for a long time. Look in the host's settings for the caching of that file, and switch it off.

## The buttons work over a black picture

The page and the renderer can fail separately. Check the canvas rectangle after the page opens and again after rotating. A zero dimension needs a resize after layout. Check the backend badge and the first GPU error. If a lost renderer never draws again, keep the save and rebuild the view. Compare the same position in the [starter](../guides/renderer.md) on both backends.

## A character sinks or floats

Check the imported origin against a metre cube. Then compare the ground height at the actor's world X and Z with its collision shape. After a respawn, reset vertical velocity, water state, interpolation history and camera follow together. A correct body with an offset mesh needs a visual origin change. A displaced collider needs a simulation fix.

## A tap fires twice or takes several tries

Look for overlapping controls, a transparent panel above the game or two handlers on the same button. Remove decorative layers from pointer picking. Release a held action on cancellation and blur. Test with another finger holding a control. See [Input and touch](../guides/input.md).

## There is no sound after returning to the game

Check the audio context state during a tap. Resume it from the handler and play a single dry effect. If that works, check bus levels, the listener position and the distance to the source. A hidden tab may have suspended scheduling. Clear a mute left over from the pause screen.

## A scene slows down on each visit

Take the same route six times, recording draw calls and live resources at the start of each lap. Stop background loops and detach listeners. Release instance buffers, materials and render targets owned by the old view. Keep shared assets alive until the last user releases them. If resource counts stay level but pauses remain, [measure the cold and warm frames separately](../guides/measure.md).

## An export is missing or a save vanished

Confirm the origin and browser profile first. The development server and the published game have separate storage. Look at the storage error before trying to save again. Export the current project to a different file. Clear site data only after verifying a backup. A service worker cache of the game cannot restore the player's data.
