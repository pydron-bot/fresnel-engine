# Two-tone light and ink

Use one directional key for a sharp split between lit and shaded color. Set the fill with an ambient light. A second directional light adds its own shadow boundary. A hemisphere fill varies with the normal, so a flat region will pick up a gradient.

```ts
import * as T from 'three/webgpu';
import {
  createStylizedRimController, applyBandedRimShader,
  addStylizedOutline, setStylizedOutlineSize
} from 'fresnel-engine/stylized';

const material = new T.MeshLambertNodeMaterial({ color: 0xca381b });
const paint = createStylizedRimController(0x000000, 0, 1);
applyBandedRimShader(material, paint, { shadowEdge: 0.17 });
const scene = new T.Scene();
const key = new T.DirectionalLight(0xfff8ee, 0.86);
key.position.set(-3, 6, 4);
const figure = new T.Mesh(new T.SphereGeometry(), material);
scene.add(figure, key, new T.AmbientLight(0xffecda, 2.32));
const [ink] = addStylizedOutline(figure, 0x361912);

function resizeInk(bufferHeight: number) {
  setStylizedOutlineSize(bufferHeight, 2 * 720 / bufferHeight);
}
```

The last controller argument sets the band strength. At 1 each light uses a single step when the clamped dot product of normal and light direction reaches `shadowEdge`. Pick a value between 0 and 1. At 0 even the back is lit. Omit the option for the usual three bands. Reapply the shader to change the edge. The wear, flashes and rim still work independently.

Attach the mesh before calling `addStylizedOutline`. Call `resizeInk` with the drawing buffer height after resizing to keep the width at two physical pixels. Width and ink color are shared across outlined figures. The hull shares buffers and, on a character, the skeleton. Move their parent together. Hide the ink copy with the mesh. Count the extra draw and its triangles. To leave out small details put the large surfaces first in the index and set `ink.geometry.setDrawRange(0, largeSurfaceIndexCount)`. The outline geometry view is shared per source geometry. Dispose the source, leave the view and shared ink material alone.

The [Mơ fitting room](https://github.com/pydron-bot/mo-game/tree/feat/character-fit/src/people) uses both features on a moving skeleton. Its shader test renders the six standing views and three portraits through both backends. In Fresnel run `npx vitest run tests/stylizedTwoTone.test.ts tests/signoffWebgpu.test.ts` to check the lighting graph and outline bindings without a GPU.
