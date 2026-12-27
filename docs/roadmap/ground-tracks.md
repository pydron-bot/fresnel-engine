# Ground that remembers

Wheels, boots, crates, blasts and boat hulls press into snow, sand, mud and grass. The marks have depth, a raised edge, bare soil and water, and each ground forgets them in its own time.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/ground-tracks/index.html): press and hold, and the car comes to your finger. The arrow keys work too. Curbside uses the same map for its yards, beaches and winter roads.

## Use it

What comes after `declare` is your game's own. With a `GamePipeline`, `renderer` is `pipeline.renderer`.

```ts
import type { Scene, WebGPURenderer } from 'three/webgpu';
import { positionWorld } from 'three/tsl';
import { buildReactingGround } from 'fresnel-engine/experimental';

declare const renderer: WebGPURenderer, scene: Scene;

// attachOverlay false: your own ground material reads the map.
const ground = buildReactingGround(renderer, scene, {
  fiveLane: false, uniformKind: 'snow', attachOverlay: false,
});
await ground.prepare(renderer); // while loading: nothing compiles later

// In that material: r depth, g raised edge, b bare soil, a water.
// fade is 0 where the map ends.
export const { deform, fade } = ground.sampleDeform(positionWorld.xz);

const env = { wetness: 0, snowRate: 0.1, waveFrontZ: 0, waveActive: false };
let rolled = 0;
/** A wheel that went from a to b since the last frame. */
export function roll(
  ax: number, az: number, bx: number, bz: number,
): void {
  rolled += Math.hypot(bx - ax, bz - az);
  const phase = rolled, width = 0.17;
  ground.stamp({ shape: 'tire', ax, az, bx, bz, width, phase });
}
export function frame(dt: number, player: { x: number; z: number }): void {
  ground.update(dt, player.x, player.z, env);
}
```

`phase` carries the tread on from one stamp to the next. A `foot` stamp points from heel to toe and takes −1 or +1 in `phase` for left and right. For ground of several kinds give `kindAt(x, z)`.

## How it works

- One picture covers a square of 60 m round the player. Each place in the world always falls on the same point of the picture, so marks do not swim when the square moves on. Only the strip that comes into it is wiped.
- All marks of a frame are one draw.
- Fading needs a second picture, because eight bits cannot hold a very small step. The engine saves the steps up and applies them about eight times a second.
- Snow that falls (`snowRate`) fills tracks faster. A wave (`waveFrontZ`) smooths sand behind its edge and leaves it wet.

The page draws its own ground: one grid that is even in the middle and wide outside, shaped in the vertex shader by the map. The walls of a rut get their light from the map's slope, not from triangles.

## What it costs

| | High, desktop | Phone |
| --- | ---: | ---: |
| Map | 2 × 2048², 32 MB | 2 × 1024², 8 MB |
| One point of the map | 2.9 cm | 5.9 cm |
| The page, whole frame, draws | 43 (snow) to 60 (grass) | 40 to 57 |
| The page, whole frame, triangles | 135,000 to 286,000 | 69,000 to 120,000 |

The page asks for these maps with `resolution`. If you don't, you get 1024², or 512² on WebGL 2 and with `phone: true`.

Counted in Chromium with a software GPU. Frame times on a real phone or graphics card have not been measured for this page.

## Limits

- What leaves the square is forgotten. Drive 40 m away and come back, and the snow is fresh.
- The map holds one depth per place. A second car in the same rut does not make it deeper than the deepest mark.
- The wheels follow the smooth ground, sunk by a fixed amount. They do not climb out of a rut.
- After a lost GPU the page loads again and starts with new tracks.
