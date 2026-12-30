# Load your own model

Start with a bench in Studio and check its height against the walker. In a coded game keep a similarly familiar object beside any new asset until the scale and origin are correct.

## Export one small prop

Apply the intended transforms in your modelling tool. Put the origin on the floor, work in metres and export a GLB with embedded textures. Place `bench.glb` in `public/models/`. This uses your `scene`.

```ts with=scene
import { AssetLibrary } from 'fresnel-engine';

const assets = new AssetLibrary();
const names = await assets.loadManifest('./models/', ['bench']);
if (!names.includes('bench')) throw Error('Check models/bench.glb');
for (const x of [-2, 2]) {
  const bench = assets.clone('bench', {
    castShadow: true, cloneMaterials: true,
  });
  if (!bench) throw Error('Missing bench');
  bench.position.set(x, 0, 0);
  scene.add(bench);
}
```

## Verify the built game

Open the network panel after a clean reload. Check the response is binary. A dev server can return an HTML page for a missing asset. Move the camera around both copies and change just one finish. Cloning a material lets one copy change colour independently. Reuse the material if all copies look alike.

A model can contain several primitives, each needing a draw. A compressed texture file can take much more space once decoded. Inspect materials and texture dimensions alongside triangle counts. Remove the copies first and call `assets.dispose()` only when the last user is gone.

A prop has no automatic collision rule. Fit a simple box for a bench. For bones, use [a skinned clone](character.md).
