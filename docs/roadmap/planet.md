# From the street to space

A whole planet to stand on. One camera goes from eye height on a beach to 20,000 km out and back down anywhere, without a cut or a loading screen. Land, sea, air, clouds, stars, trees and towns come from one set of formulas; nothing is downloaded.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](https://deeek.org/fresnel-engine/features/planet/index.html).

## Use it

```ts
import { PerspectiveCamera, Vector3, type WebGPURenderer } from 'three/webgpu';
import { inSteps, type QualityTier } from 'fresnel-engine';
import { planetFor, planetHour, PlanetJourney, planetSteps, planetSun } from 'fresnel-engine/experimental';

declare const renderer: WebGPURenderer, camera: PerspectiveCamera, tier: QualityTier, webgl: boolean;

// While loading: the tables of the air, the clouds' noise and the trees, a few milliseconds a piece.
const planet = await inSteps(planetSteps(planetFor(tier), webgl));
planet.setSize(1440, 900);

const journey = new PlanetJourney(), sun = new Vector3();
journey.stand({ lat: 16.99, lon: -6.73, heading: 98 });
planetSun(planetHour(6.5, -6.73), 8, sun);

export function frame(dt: number): void {
  journey.climb = Math.min(1, journey.climb + dt / 15); // 0 standing, 1 far out
  journey.update(dt);
  journey.aim(camera);
  planet.update(camera, { place: journey.place, altitude: journey.altitude, ground: journey.ground, sun, dt });
  planet.render(renderer, camera);
}
```

Call `await planet.warm(renderer, camera, frame)` behind the loading screen: it compiles all there is, also trees and houses that are not in view yet. After a lost device call `planet.forget()` and `warm` again with the new renderer. `journey.goTo({ lat, lon, heading }, seconds)` flies to a place and stands on it.

The planet draws itself and tone-maps itself (AgX, like the rest of the engine). It is not an object to add to a scene of your own yet.

## How it works

**Size.** The radius is 3,185.5 km, half the Earth's; mountains, clouds and air keep the Earth's heights. So the horizon bends sooner on the way up, the whole ball fits a phone held upright at 20,000 km, and the way there is shorter. The number is a constant (`PLANET_RADIUS`): the shapes are tuned to it.

**No trembling.** A 32-bit number holds a place on a planet to about 25 cm. So the camera never moves: it stands at the origin and only turns, and all there is is placed relative to the point under it. Where that point lies in each noise pattern is worked out in 64 bits on the CPU, split into a whole cell and a part of one, and the shader adds the short way from there.

**One land.** `planetHeight` on the CPU and the vertex shader compute the same formula from the same numbers: continents, belts of mountains with ridges and filled valleys, dunes, islands, beaches. Nothing is sent when new ground comes into view.

**Few draws.** The planet is a cube blown up into a ball. Each face splits into squares where the camera is near, and all squares are one instanced draw of the same small grid. A square slides into the shape of the next wider one before it is swapped, by distance alone, so neighbours always agree on their shared edge (after Strugar's CDLOD). A test walks along all edges and checks that.

**Detail between the corners.** Each square wears a picture with slope, height, colour and town lights, drawn once by the GPU when the square is first needed: a few a frame, more of them on a dive. Until it is there the wider square's picture stands in, and the new one fades in.

**Depth** goes by the logarithm of the distance and is written at the corners, so one depth buffer holds sand and the far side of the planet on both backends.

**Air.** Rayleigh, Mie and ozone, from inside and outside with the same code. How much sunlight gets through and what later bounces add are tables worked out once at loading (about half a second on one core, in pieces). The sky is a small picture redrawn each frame; the air in front of the land is summed at the mesh's corners. Over land one can see through, less of the air is shown than there would be, or the picture would drown in blue.

**Clouds** are marched through a layer from 1.2 to 6.2 km, at half size, with a thin sheet of ice clouds at 9.5 km. A picture of the whole planet's weather, made once, says where they are: belts, fronts, storms. They shade the ground.

**Towns** lie in cells of a wide pattern, on low mild land near water. From orbit they are glows; lower down they come apart into quarters, avenues, streets and lamps, and in the last two kilometres houses rise along the same streets.

## What it takes

Counted on the tour (up from the beach, a look at the ball, down into the mountain valley, up again), in Chromium with a software renderer. The highest frame counts:

| | phone | high |
|---|---|---|
| Draws, all passes together | 21 | 21 |
| Triangles | 162,000 (landscape), 83,000 (upright) | 605,000 |
| Sent to the GPU in a frame | 36 KB | 46 KB |
| Pipelines (WebGPU) or programs (WebGL 2) made after loading | 0 | 0 |

The most triangles of any view we stood in on high was 665,000, in the mountain valley. WebGPU makes 20 pipelines while loading.

**Memory**, worked out from the sizes: the ground pictures take 65 MB on a phone, 139 MB on high and 198 MB on ultra. The weather and the noise take 7 to 12 MB. The pictures of the screen's size (half floats, four samples) come on top: about 45 MB for an upright phone, 75 MB for 1440 x 900.

**Checked**: at 60 squares on screen the shader's heights agree with `planetHeight` to 0.2 % or 1 m. Steps of 1 cm on the ground move the picture evenly. A lost WebGPU device and a lost WebGL context both come back. Three slow climbs of 100 pictures each (from 400 m, 6 km and 90 km) show no jump, only small clouds that shimmer a little far away.

## Limits

- **Not measured: time.** All of this was looked at with a software renderer, which says nothing about a graphics chip. The counts above are real; frame rates on a phone or a computer are not known yet.
- The planet looks as it does from one seed built into the code. Coasts, climates and towns cannot be edited.
- Only trees and houses stand on the ground, in a circle of a few hundred metres (houses up to 1.7 km); further out a forest is a colour. There is nothing to collide with but `planetHeight`.
- Mountains don't throw shadows on each other. Trees and houses near the camera do, in one shadow picture.
- There are no rivers. Lakes are where the land dips under the sea.
- The clouds do not change shape, and the weather stands still.
- One planet, one sun, no moon.
- From a few hundred metres up the waves in the sun's path still look a little too regular, and small far clouds shimmer in a slow climb.
