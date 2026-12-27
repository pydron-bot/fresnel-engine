# From the street to space

A whole planet to stand on. One camera goes from eye height on a beach to 20,000 km out and back down anywhere, without a cut or a loading screen. Land, sea, air, clouds, stars, trees and towns come from one set of formulas; nothing is downloaded.

It is in `fresnel-engine/experimental`. [Try it](../../examples/features/planet/index.html).

## Use it

What comes after `declare` is yours. The planet needs a renderer of its own, from `createGpuRenderer` in `fresnel-engine/webgpu`. `webgl` is true when that runs on WebGL 2.

```ts
import {
  PerspectiveCamera, Vector3, type WebGPURenderer,
} from 'three/webgpu';
import { inSteps, type QualityTier } from 'fresnel-engine';
import {
  planetFor, planetHour, PlanetJourney, planetSteps, planetSun,
} from 'fresnel-engine/experimental';

declare const renderer: WebGPURenderer, camera: PerspectiveCamera;
declare const tier: QualityTier, webgl: boolean;

// While loading: air, clouds and trees, a few milliseconds at a time.
const planet = await inSteps(planetSteps(planetFor(tier), webgl));
planet.setSize(1440, 900);

const journey = new PlanetJourney(), sun = new Vector3();
journey.stand({ lat: 16.99, lon: -6.73, heading: 98 });
planetSun(planetHour(6.5, -6.73), 8, sun);

/** What the planet has to know for one picture. */
const view = (dt: number) => {
  const { place, altitude, ground } = journey;
  return { place, altitude, ground, sun, dt };
};
journey.update(0);
journey.aim(camera);
await planet.warm(renderer, camera, view(0)); // nothing compiles later

export function frame(dt: number): void {
  // 0 stands on the ground, 1 is far out.
  journey.climb = Math.min(1, journey.climb + dt / 15);
  journey.update(dt);
  journey.aim(camera);
  planet.update(camera, view(dt));
  planet.render(renderer, camera);
}
```

`warm` belongs behind the loading screen. It also compiles trees and houses that are not in view yet. After a lost device call `planet.forget()` and `warm` again with the new renderer. `journey.goTo({ lat, lon, heading }, seconds)` flies to a place and stands on it.

The planet draws the whole picture itself, so there is no `GamePipeline`, and you cannot put it into a scene of your own yet.

## How it works

**Size.** The radius is 3,185.5 km, half the Earth's; mountains, clouds and air keep the Earth's heights. So the horizon bends sooner on the way up, the whole ball fits a phone held upright at 20,000 km, and the way there is shorter. The number is a constant (`PLANET_RADIUS`): the shapes are tuned to it.

**No trembling.** A 32-bit number holds a place on a planet to about 25 cm. So the camera never moves: it stands at the origin and only turns, and everything else is placed relative to the point under it. Where that point lies in each noise pattern is worked out in 64 bits on the CPU, split into a whole cell and a part of one, and the shader adds the short way from there.

**One land.** `planetHeight` on the CPU and the shader that draws the ground's pictures compute the same formula from the same numbers: continents, belts of mountains with ridges and filled valleys, dunes, islands, beaches. Nothing is sent when new ground comes into view.

**Few draws.** The planet is a cube blown up into a ball. Each face splits into squares where the camera is near, and all squares are one instanced draw of the same small grid. A square slides into the shape of the next wider one before it is swapped, by distance alone, so neighbors always agree on their shared edge (after Strugar's CDLOD).

**Detail between the corners.** Each square wears a picture with slope, height, color and town lights, drawn once by the GPU when the square is first needed: a few a frame, more of them on a dive, first where the ground looks coarsest. Until it is there the wider square's picture stands in, and the new one fades in. The mesh takes its heights from the same picture. They are half floats, which know a height of 3,000 m only to 2 m, so a square that lies high counts them from its own middle.

**Edges.** The picture has one sample a pixel. The last pass finds the edges in it and smooths along them. With `samples: 4` in the budget the graphics chip does that instead, which took 3 to 9 ms of a frame on a Quadro P1000 at 1920 x 1080 before the mesh read its heights from pictures.

**Depth** goes by the logarithm of the distance and is written at the corners, so one depth buffer holds sand and the far side of the planet on both backends.

**Air.** Rayleigh, Mie and ozone, from inside and outside with the same code. How much sunlight gets through and what later bounces add are tables worked out once at loading (about half a second on one core, in pieces). The sky is a small picture redrawn each frame, with the blue hour after sunset in it; the air in front of the land is summed at the mesh's corners. Over land one can see through, less of the air is shown than there would be, or the picture would drown in blue.

**Clouds** are marched through a layer from 1.2 to 6.2 km, at half size, with a thin sheet of ice clouds at 9.5 km. A picture of the whole planet's weather, made once, says where they are: belts, fronts, storms, heaps and flocks. They shade the ground. The wind carries all of it round the planet's axis, at 20 m/s near the ground and faster the higher the camera is, or nothing would seem to move from up there.

**What stands on the ground** is placed on the CPU in cells round the camera, a few cells a frame: palms, broad trees, spruces, boulders, ice adrift in cold water, and grass with a few flowers close to the eye. Each tree comes in three finenesses that fade into each other.

**Towns** lie in cells of a wide pattern, on low mild land near water. From orbit they are glows; lower down they come apart into quarters, avenues, streets and lamps, and in the last two kilometers houses rise along the same streets.

## What it takes

These are counted on the page's own tour (up from the beach, a look at the ball, down into the city at dusk, up again; on the phone also down into the valley), in Chromium with a software renderer and WebGL 2. The highest frame counts:

| | Phone | High | Ultra |
|---|---:|---:|---:|
| Draws, all passes together | 24 | 25 | 25 |
| Triangles | 184,000 (landscape), 109,000 (upright) | 290,000 | 290,000 |
| Sent to the GPU in a frame | 44 KB | 61 KB | 72 KB |
| Pipelines (WebGPU) or programs (WebGL 2) made after loading | 0 | 0 | 0 |

The most triangles of any view we stood in on high was 475,000, among spruces on a mountain meadow. The phone's upright tour ran on WebGPU, the others on WebGL 2. WebGL 2 makes 20 programs while loading, WebGPU 24 pipelines.

**Memory**, worked out from the sizes: the ground pictures take 49 MB on a phone, 106 MB on high and 160 MB on ultra. The weather and the noise take 12 MB on a phone, 26 MB on high and 46 MB on ultra. The pictures of the screen's size (half floats) come on top: about 11 MB for an upright phone, 20 MB for 1440 x 900.

**Checked**: within 30 m of the camera the ground is drawn within 10 cm of `planetHeight` (the middle of all pixels), also at 2,500 and 3,000 m, and the sea from 1 to 50 km away within 10 cm of zero. That was read back from the picture on phone and high. The page's own check in the test suite does it, too. Steps of 1 cm on the ground move the picture evenly. A lost WebGPU device and a lost WebGL context both come back. The page stands still while its tab is hidden and goes on from there, and nonsense in its address falls back to the beach or the nearest sensible value. Three slow climbs of 100 pictures each (from 400 m, 6 km and 90 km) showed no jump, only small clouds that shimmer a little far away; the clouds and the order the ground's pictures are drawn in were changed after that, and only the dive to the city was looked at in fine steps again.

## Limits

- **Time.** The author measured the page on a Quadro P1000, an older laptop graphics card, before the last corrections: High runs two to three times faster than in the first version. It has not been timed again since, and never on a phone.
- The planet looks as it does from one seed built into the code. Coasts, climates and towns cannot be edited.
- Trees stand up to 520 m from the camera on a phone and 950 m on high and ultra, houses up to 900 m and 1.7 km, grass up to 17 m and 30 m. Further out a forest is a color with a grain. There is nothing to collide with but `planetHeight`.
- The spruces' boughs are flat cards: close up it shows.
- Mountains don't throw shadows on each other. Trees and houses near the camera do, in one shadow picture.
- There are no rivers. Lakes are where the land dips under the sea.
- The weather moves as one piece round the planet. Only the finest wisps change shape; no storm grows or fades.
- One planet, one sun, no moon.
- On a fast dive into a city the houses rise from the ground within the last kilometer.
- Small far clouds shimmer a little in a slow climb.
