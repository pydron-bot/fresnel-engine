# Fur

A coat of fur on a mesh or a skinned mesh. It bends under a finger and rises again, moves in the wind, lags behind when the animal moves, clumps and darkens when it is wet, and glows at its edge against the light.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/fur/index.html): brush a fox, wet it, and change its coat.

## Use it

What comes after `declare` is your game's own. With a `GamePipeline`, `renderer` is `pipeline.renderer` and `tier` is `pipeline.tier`.

```ts
import {
  PerspectiveCamera, Raycaster, SkinnedMesh, Vector3,
  type DirectionalLight, type WebGPURenderer,
} from 'three/webgpu';
import type { QualityTier } from 'fresnel-engine';
import { FUR_SHADOW_LAYER, FurCoat } from 'fresnel-engine/experimental';

declare const fox: SkinnedMesh, sun: DirectionalLight, tier: QualityTier;
declare const camera: PerspectiveCamera, renderer: WebGPURenderer;
declare const finger: Raycaster;

const fur = new FurCoat(fox, {
  tier,
  coat: 'fox', // or silky, lamb, velvet, winter, or a FurLook of your own
  groom(point, normal, out) {
    out.way.set(0, -1, -0.3); // down and back; it is laid on the skin
    out.length = point.y > 0.4 ? 0.012 : 0.035; // meters
    out.light = normal.z > 0.6 ? 1 : 0; // a white chest
  },
});
sun.shadow.camera.layers.enable(0);
sun.shadow.camera.layers.enable(FUR_SHADOW_LAYER); // strands too

export function frame(dt: number): void {
  fur.wind.set(0.4, 0, 0.1);
  fur.update(dt, camera, renderer); // after the animation
}

const last = new Vector3();
export function drag(): void {
  const hit = fur.hit(finger.ray);
  if (!hit) return;
  const moved = hit.point.clone().sub(last);
  fur.brush(hit.point, moved, { radius: 0.035, pressure: 0.7 });
  last.copy(hit.point);
}

export function rain(much: number): void {
  fur.wet = much; // 0 dry, 1 dripping
}
```

`grow('winter', 1.5)` lets one coat grow into another. `flingDrops()` throws the drops off; lower `wet` meanwhile. `field.hold` and `field.rise` say how long a stroke stays and how slowly it rises.

A model made in code can bring the groom along instead: `furComb` (way times flatness, length) and `furTone` (light, dark, thickness, open), four numbers for each point. The fox does it so.

Warm it up with the scene: `pipeline.prewarm({ includeHidden: true })`, because the drops are hidden while the fur is dry. After that nothing compiles, whatever the coat, the wind or the water.

## The groom

It is asked once for each point of the mesh, while loading.

| | What it says | If you leave it |
|---|---|---|
| `way` | Which way the fur lies | Down |
| `flat` | 0 stands, 1 lies flat | 0.7 |
| `length` | Meters. 0 is bare skin | 0.03 |
| `light`, `dark` | How much of the coat's light and dark tone | 0 |
| `thick` | How close it stands | 1 |
| `open` | How much light reaches the place. Above 1 the skin is thin and light shines through, as in an ear | 1 |

Everything else is the coat's: a `FurLook` of 21 numbers and colors, such as how much the strands lean together, curl, hang, and shine.

## What it draws

| Tier | Strands | Pieces of each | Fine undercoat, 3 pieces | Layers | Drops | Triangles of the page's fox |
|---|---:|---:|---:|---:|---:|---:|
| Phone, low | 8,500 | 5 | none | 11 | 260 | about 190,000 |
| Medium | 22,000 | 6 | none | 12 | 700 | about 575,000 |
| High | 58,000 | 6 | 100,000 | none | 1,600 | about 1,200,000 |
| Ultra | 104,000 | 7 | 220,000 | none | 2,600 | about 2,500,000 |

A strand is a ribbon that faces the eye and ends in a point. Each coat says how many are a shorter, finer undercoat. On High and Ultra those are ribbons of three pieces, which makes the coat dense for few triangles; they show only a third of a curl. It is never drawn narrower than a pixel. If it is thinner than that, only as many of the strands are drawn as it takes to cover the same share, and always the same ones, so that nothing crawls when all is still. Their edges need multisampling: `antialias: true`, or a pass with `samples: 4`.

Phones draw layers of the skin, one above the other, with a spot where each hair goes through. Strands grow from the same groom on top of them and make the edge.

Strands take 48 bytes each: 7.6 MB on High, 15.6 MB on Ultra. If you give `limits: { strands }` alone, that is all there are; add `under` for an undercoat.

From `near` meters on (2.2 if you don't say), fewer and wider strands are drawn. Their number falls as fast as their size on the screen. At four times that distance the layers or the skin take over, and at thirteen times only the skin is left. Set `detail` to keep a level.

## How it works

- **Light** follows Kajiya and Kay, and Marschner in short: a white highlight, a second one in the color of the hair, and light that comes through from behind, seen along the edge of the body where only fur is in its way. How deep a spot lies in the coat, seen from the light, decides how much of it arrives.
- **Brushing** is one small texture with a value for each point of the mesh: which way, how hard, and when. The shader works out from the time what is left of it, so a coat at rest sends nothing. While you brush, the whole texture is sent once a frame: 350 kB for the fox on High, 76 kB on a phone.
- **Lagging behind** comes from a second set of bones, each number on a spring. The tips follow those.
- **Water** pulls the strands of a tuft together, darkens them and makes the highlight narrow.

## Limits

- Its speed on a real graphics chip has not been measured, neither on a phone nor on a desktop. The counts above are all there is.
- Strands sort by depth and are never truly transparent. Without multisampling fine fur looks rough.
- Nothing keeps the fur out of other things: a hand, a collar or the ground go straight through it. The strands themselves don't meet either.
- Motion vectors (temporal antialiasing, motion blur) know how the camera and the whole mesh moved, but not how the bones moved the fur or how the wind did.
- `hit` and `brush` go through all triangles and points of the mesh. That suits one animal under a finger, not a herd.
- At most 65,535 points in the mesh, four bones for each point, and 128 bones in all.
- The layers show from the side as steps when the fur is long. The strands on top hide most of that.
- A coat has three tones. For stripes and spots, let `light` and `dark` follow a pattern in the groom; it can only be as fine as the mesh.
