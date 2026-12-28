# Gold Rush

Build a walking game, publish it in a subfolder and cross the finish line offline. This takes about ten minutes. You'll need Node 24, npm, Python 3 for a local preview and a browser with WebGL 2 or WebGPU.

## 1. Open an empty folder

Put the Fresnel package from this release in the folder as `engine.tgz`. From a source checkout, run `npm ci`, `npm run build` and `npm pack --ignore-scripts` there to make that package. Copy the resulting .tgz file into the empty folder and rename it. Run these commands in the new folder.

```sh
npm init -y
npm install ./engine.tgz three@0.186.1
```

## 2. Mark a trail

Save this as `trail.mjs`. Fresnel uses metres. Start at z = 8 and walk towards smaller z. Two rows of lanterns lead up to a gold arch. The player looks for a top-level box called `Finish` and uses its width to score a crossing.

```js
import { writeFile } from 'node:fs/promises';
import {
  ProjectStore, MemoryProjectBackend, projectRef, box, writeProjectArchive,
} from 'fresnel-engine/experimental';

const project = await new ProjectStore(new MemoryProjectBackend()).create('Gold Rush');
const nodes = [];
function light(name, position, scale, color) {
  const block = box('lamp-' + nodes.length);
  Object.assign(block, { name, position, scale });
  block.surface.color = color;
  nodes.push(block);
}
for (const side of [-1, 1]) {
  for (let z = 6; z >= 0; z -= 2) {
    light('Lantern', [side * 1.8, 0, z], [0.3, 1, 0.3], '#32c5b7');
  }
  light('Post', [side * 2, 1.2, -2], [0.25, 3.4, 0.25], '#ed9423');
}
light('Finish', [0, 3, -2], [4.25, 0.4, 0.25], '#ffbf3c');

await project.commit('Build the trail', async draft => {
  const id = await draft.add('scene', 'Trail', { version: 1, spawn: [0, 8], nodes });
  draft.set({ entry: projectRef('scene', id) });
});
const { blob } = await writeProjectArchive(project.contents());
await writeFile('trail.fresnel.zip', new Uint8Array(await blob.arrayBuffer()));
```

```sh
node trail.mjs
```

Keep `trail.fresnel.zip` to reopen in Studio. The in-memory store disappears when the script ends. The project APIs are experimental, so keep the package with your source. The lanterns are painted boxes. They don't cast light or block movement.

## 3. Publish a playable copy

```sh
npx --no-install fresnel export trail.fresnel.zip --preset pwa --out public/trail
```

The game lives in `public/trail/`. Publish the contents of `public` unchanged to a static HTTPS host of your choice. The export command only writes files on your computer. Keep the worker beside the HTML and serve JavaScript with its normal content type. Use a fresh output folder when publishing a revision.

## 4. Play and check offline

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Visit `http://127.0.0.1:8000/trail/` on this computer, or open `/trail/` on the published host from a phone. A file opened directly from disk can't install the worker. Wait for the first online load, switch off the network and reload. Tap **Play** and hold **Forward** or W until the time appears beside **FINISH**. Tap **Play again** to retry. Press Ctrl+C in the terminal to end the preview.

Try a longer course by moving both posts and the Finish box to z = −8. Rebuild the archive and export into a new folder. Keep the name `Finish` or the game becomes a free walk.
