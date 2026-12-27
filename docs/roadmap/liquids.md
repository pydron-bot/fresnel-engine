# Liquids to play with

Water, honey, slime, snow and sand in a glass tank, from one solver of moving particles (MLS-MPM). Experimental: names and looks may still change.

[The page](https://deeek.org/fresnel-engine/features/liquids/index.html) takes `?mat=water|honey|slime|snow|sand`, `?tier=phone|low|medium|high|ultra`, `?backend=webgl`, `?tilt=-28..28` and `?drop=ball|duck|crate`. Drag to stir and tap for a duck. Two fingers, or a drag with the right button, turn the view. On a phone the button beside the slider lets the tank follow the phone.

## Use it

`WebGpuLiquids` draws the whole picture, tank and room included, into a canvas of its own. It is not an object for a three.js scene.

```ts
import { WebGlLiquids, WebGpuLiquids, type LiquidState } from 'fresnel-engine/experimental';

const canvas = document.querySelector('canvas')!;
const banner = document.querySelector<HTMLElement>('#lost')!;
const onState = (state: LiquidState) => { banner.hidden = state === 'back'; }; // 'lost' | 'back' | 'gone'

let liquids: WebGpuLiquids | WebGlLiquids = new WebGpuLiquids(canvas, 'high', onState);
try {
  await liquids.init();
} catch {
  // No WebGPU. A canvas that WebGPU has touched never gives a WebGL context, so take a fresh one.
  liquids.dispose();
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  liquids = new WebGlLiquids(fresh, 'high', onState);
  liquids.init(); // throws without WebGL 2
}

liquids.setMaterial('honey');
liquids.dropFloater('duck'); // or 'ball', 'crate'
liquids.tiltX = 0.25; // radians

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  liquids.stepAndRender((now - last) / 1000); // the real time since the last frame
  last = now;
}
requestAnimationFrame(frame);
```

Set the canvas to its size in pixels before `init()` and call `resize(width, height)` when that changes. `inset` tells the camera which shares of the picture your panels cover, and the tank is framed in the rest. `pointAt(x, y)` gives the point in the tank under a point of the picture, for `stirPos`. `dispose()` frees every buffer, texture and the device.

## How it behaves

- **Speed.** The liquid moves in whole ticks of 1/60 s of real time, so it runs equally fast on a 60 Hz and a 120 Hz screen. A device that is too slow gets two ticks a frame at most and the liquid slows down (`getStats().timeScale` below 1). Inside a tick the WebGPU version moves the liquid by 0.0054 s, about a third of real speed, while the objects fall at full speed. The WebGL 2 version moves both by 0.0108 s.
- **Materials.** All five share the same pipelines, made in `init()`. Changing the material changes numbers only, and `getStats().pipelinesCreatedOnSwitch` counts any pipeline made later.
- **Surface.** Water is a height field taken from the solver's grid, with a cut through it at each pane and fine spray above. The others are particles drawn as spheres, smoothed on the screen.
- **Objects** push the liquid, and the liquid's push comes back a few ticks late, without waiting for the graphics chip. It is corrected for how the object has moved since, so that a light object does not start to jump. Liquid is counted in full cells, not in particles, so an object floats as deep as its `density` says on every tier. The WebGL 2 version counts the same way, without the delay.
- **A lost device.** The liquid stops, `onState('lost')` is called and everything is built again on a new device: the same material from its start, with the objects that were in it. After four failed tries it is `gone`. A lost WebGL context goes on from where it stopped.
- **Times.** Most phones do not let a page time their graphics chip. `getStats().timed` is false there.

## Without WebGPU

`WebGlLiquids` runs the same method on the processor with 2,000 to 3,400 particles. Its surface is coarser, nothing pours (honey starts as a wall, sand as a column), and the room behind the tank is dark. The page says so.

## Sizes

| Tier | Grid | Particles, WebGPU | Particles, WebGL 2 | Surface scale |
|---|---|---|---|---|
| `phone` | 40×24×25 | 16,384 | 2,000 | 0.45 |
| `low` | 36×22×22 | 12,288 | 2,000 | 0.45 |
| `medium` | 52×30×32 | 32,768 | 2,600 | 0.50 |
| `high` | 56×34×34 | 65,536 | 3,000 | 0.42 |
| `ultra` | 72×42×44 | 163,840 | 3,400 | 0.38 |

The largest buffer is 15.7 MB on ultra, and a shader stage uses at most six storage buffers. Both are within what every WebGPU device offers. Times on a Quadro P1000 are in the [third report](../benchmarks/j106_liquids.md).

## Checks

`npx vitest run tests/liquids.test.ts` covers the solver on the processor (mass on the grid, the walls, 10,000 steps), the clock, the camera, and the WebGPU version on a pretend device: a lost device, its return, and no new pipelines. `node scripts/liquids-float-check.mjs` runs the real solver in software on phone, high and ultra, drops a duck and a crate into water and sand and says where they come to rest (some minutes for ultra); `--rough=1` sends waves through the tank and tilts it, and says whether anything is shot up. `node scripts/smoke.mjs --only=feature-liquids` opens the built page on both backends.
