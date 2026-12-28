# Scans: places made of splats

A scan made with a phone app or a training program is a cloud of soft, colored, see-through ellipsoids ("3D Gaussian splats"). Fresnel draws such a cloud on WebGPU and WebGL 2, lets solid things of the engine stand in it, and finds a floor in it to drive on.

It is in `fresnel-engine/experimental`. [Try it](../../examples/features/scans/index.html): open a scan of your own. It is read on your machine and sent nowhere.

## Open a file

```ts with=scene
import {
  readSplats, guessPose, findGround, SplatGround, Splats, splatLimitsFor,
} from 'fresnel-engine/experimental';

declare const file: File; // from an <input type="file">
const { cloud } = await readSplats(file, file.name);
const pose = guessPose(cloud); // which way is up, and how big
const ground = new SplatGround(findGround(cloud, pose));
const splats = new Splats(cloud, splatLimitsFor('high'));
splats.mesh.quaternion.set(...pose.rotation);
splats.mesh.scale.setScalar(pose.scale);
scene.add(splats.mesh);
```

| File | What is read |
|---|---|
| `.ply` from training | positions, `f_dc`, `f_rest` up to degree 3, opacity, scale, rotation; bytes (little endian) or text |
| `.ply` with plain points | positions and colors; each point gets a size from how close its neighbors lie |
| `.splat` | 32 bytes each, no change of color with the view |
| `.spz` | versions 2 and 3, degrees 0 to 3 |

Packed `.ply` files from other viewers are refused with a message. A `.ply` that broke off early shows what was in it, and `cut` says so.

`readSplats` takes a `File` or an `ArrayBuffer`. Give it the `File`: a binary `.ply` is then read in pieces of about 8 MB and never lies in memory as a whole. The other kinds of file, and `.ply` as text, are still read in one go. The last argument is the highest degree of harmonics to keep; what is above it is skipped while reading.

A big file takes seconds to read. `ScanOpener` does that in a worker of the page, whose whole code is `serveScans(self)`.

## Draw it

Scans are trained on pictures as a screen shows them, so splats must be blended in those colors, not in linear light:

1. Set `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` and no tone mapping, and draw into a render target of half floats with a depth buffer.
2. Pass each material of a solid thing through `forDisplay(material)`. It then writes the same kind of colors.
3. Every frame, set `splats.pixels.value` to the target's size and call `splats.update(camera)` before drawing.
4. Copy the target to the canvas, with glow or grading if you like.

```ts with=scene
import type { MeshStandardNodeMaterial } from 'three/webgpu';
import { uv, texture } from 'three/tsl';
import { forDisplay, type Splats } from 'fresnel-engine/experimental';

declare const splats: Splats, car: MeshStandardNodeMaterial;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
forDisplay(car);

const target = new THREE.RenderTarget(1280, 720, {
  type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace,
});
splats.pixels.value.set(1280, 720);
const copy = new THREE.NodeMaterial();
copy.fragmentNode = texture(target.texture, uv());
const screen = new THREE.QuadMesh(copy);

export function frame(): void {
  splats.update(camera);
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  screen.render(renderer);
}
```

So a scan does not go through `GamePipeline`: it needs a renderer of its own, which `createGpuRenderer` makes.

Leave `samples` of the target at 0. Dozens of splats lie over each other in every pixel, and multisampling blends each of them once more for every sample: four samples made a frame of the garden take 51 ms instead of 16 on a Quadro P1000. Splats have no hard edges to smooth. For the solid things, smooth the edges in the copy to the canvas, as the page does.

Solid things are drawn first. Splats behind them fail the depth test; splats in front cover them by their opacity.

- `splats.look` changes the light of the whole place: exposure, tint, separate factors for shade and light, saturation, haze.
- `splats.lamps` are up to four lamps or beams that shine on it. The flat side of a splat stands in for its surface.
- `SplatShadows` draws the solid things from the sun, and the lit splats behind them get darker. `splats.contacts` darkens the floor close under them.
- `splats.reveal` from 0 to 1 gathers the place out of drifting lights.
- `splats.blur` and `splats.focus` blur what is out of focus, like a lens: the strength in thousandths of the picture's height, and the distance in meters that is sharp. 0 turns it off.

## Closed surfaces

A scan has many layers behind each other: walls behind walls, the ground under the grass. Only the front ones can be seen. So the splats on closed surfaces are first drawn into the depth buffer alone, and the graphics card leaves out what lies behind them. `solidSplats` finds them when the scan is opened.

In four views of the garden, 27 to 46 splats lie over each pixel, and 20 to 31 are left. Fewer than one pixel in a thousand changes by more than 6 steps of 255. Set `splats.solid.visible = false` to draw without it. It is off by itself while a place gathers, close to the camera, and where the lens blur is strong.

## Order

Splats must be drawn from far to near. They are sorted by their distance from the eye, so turning the head never needs a new order, and nothing pops. A move of more than 1.2 cm asks for one.

A worker does the sorting: 20 to 45 ms for 720,000 splats on a busy four-core test machine. While you move, the order is a few frames old. The worker sorts one order at a time. If the eye moves on meanwhile, the newest place is kept and sorted next, so the last order is always the one for where the eye came to rest. After that the worker does nothing. In a hidden page nothing asks for an order. If a page does not allow a worker, the page's own thread sorts, with a hitch each time.

## The floor

`findGround` fills a grid of blocks with how much the splats in them cover, starts at a free spot near the middle, and walks outward over steps of up to 9 cm. It uses all splats of the file, also those that are thinned away afterward. Stray splats in the air cover too little to count. `SplatGround` answers `heightAt`, `fits`, `nearestFit`, `hit` for a ray, and `lightFrom`, which says how much sun gets through the splats to a point. `standBack` says how far a camera can go back from a point before a wall is in the way.

`guessPose` looks for a large flat thing with most of the scan on one side of it and takes that for the floor. It is right for rooms, gardens and things on a table. A scan of a façade has no floor to find. Scans between about 2 and 120 m across keep their size; others are scaled to about eight meters. The page has buttons to turn a scan and a slider for its size.

## Limits

| Tier | Splats | Harmonics |
|---|---|---|
| phone | 300,000 | degree 0 |
| low | 400,000 | degree 0 |
| medium | 900,000 | degree 1 |
| high | 1.5 million | degree 2 |
| ultra | 3 million | degree 3 |

A larger scan is thinned: each splat stays with a chance that grows with its opacity and size, and those that stay grow a little to close the gaps. More of them stay near one place, `focus`: the middle of the scan unless you say otherwise. The page says when that has happened. A splat takes 32 bytes on the graphics card, and 16, 32 or 48 more for degrees 1, 2 and 3.

## The garden

Nobody photographed the garden the page opens with. `scripts/splats/bake.ts` paints it out of the engine's own cottage, trees and flowers, traces light through it, and writes `garden.spz`: 634,000 splats in 5.6 MB. `splatsFromMeshes` does a simpler version of that for any scene of triangles.

In the engine's repository, this makes it again:

```sh
npx vite-node scripts/splats/bake.ts --rays=32
```

## Open points

- The only graphics card timed so far is a Quadro P1000: the garden takes about 16 ms a frame at 1920 × 1080, on High and on Ultra ([report](../benchmarks/scans_smooth.md)). Nobody has timed it on a phone, or with a larger scan.
- Baked shadows stay where they are. Another hour of the day changes colors and adds lamps; it does not move the sun.
- Light from the lamps passes through walls: nothing in the splats blocks it.
- See-through parts of solid things, such as the car's windshield, are drawn before the splats, so splats behind them cover them.
- A phone's browser gives a page little memory. Very large files, above all text and `.spz`, may not open there. This has not been tried on a phone.
- After a jump of the camera the first pictures still use the old order, and far splats then show through near ones. Call `splats.update(camera, -1)` and wait until `splats.sorter.busy` is false before you show the new place. The page does so when it opens a scan.
- A very quick move is many small jumps: until the worker catches up, parts of the ground can look smeared. This ends when the camera slows down.
- There is no level of detail and no streaming. One scan is drawn as a whole.
