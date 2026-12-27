# Liquids to play with

Water, honey, slime, snow and sand in a glass tank, from one solver of moving particles (MLS-MPM). You can stir them, tilt the tank, and drop a duck in.

It is in `fresnel-engine/experimental`. [Try it](../../examples/features/liquids/index.html): drag to stir and tap for a duck. Two fingers, or a drag with the right mouse button, turn the view. On a phone, **Tilt the phone** lets the tank lean with it.

## Use it

`WebGpuLiquids` draws the whole picture, tank and room included, into a canvas of its own. You cannot put it into a three.js scene. The page needs a canvas with its size in pixels, for example `<canvas width="960" height="600"></canvas>`.

```ts
import { WebGlLiquids, WebGpuLiquids } from 'fresnel-engine/experimental';

const canvas = document.querySelector('canvas')!;

let tank: WebGpuLiquids | WebGlLiquids;
tank = new WebGpuLiquids(canvas, 'high', console.log);
try {
  await tank.init();
} catch {
  // No WebGPU. A canvas that WebGPU has touched never gives a WebGL
  // context, so take a fresh one.
  tank.dispose();
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  tank = new WebGlLiquids(fresh, 'high', console.log);
  tank.init(); // throws without WebGL 2
}
tank.setMaterial('honey');
tank.dropFloater('duck'); // or 'ball', 'crate'

let last = performance.now();
requestAnimationFrame(function frame(now) {
  tank.stepAndRender((now - last) / 1000); // seconds since the last one
  last = now;
  requestAnimationFrame(frame);
});
```

| Call | What it does |
| --- | --- |
| `setMaterial(id)` | `'water'`, `'honey'`, `'slime'`, `'snow'` or `'sand'`, from its start |
| `tiltX`, `tiltZ` | The tilt of the tank, in radians |
| `dropFloater(kind)` | Six objects at most. The seventh takes the place of the first |
| `stirActive`, `stirPos`, `stirVel` | A finger in the liquid: whether, where, and how fast |
| `pointAt(x, y)` | The point in the tank under a point of the picture, for `stirPos`. Both count from 0 to 1 |
| `inset` | The shares of the picture your panels cover. The tank is framed in the rest |
| `resize(width, height)` | The canvas has a new size |
| `dispose()` | Frees everything |

## How it behaves

- **Speed.** The liquid moves in steps of 1/60 s, so it runs equally fast on a 60 Hz and a 120 Hz screen. A slow device gets two steps a picture at most. Then the liquid slows down, and `getStats().timeScale` falls below 1.
- **It is calmer than real water.** With WebGPU it moves at about a third of real speed, with WebGL 2 at about two thirds. That suits a small tank. The objects fall at full speed.
- **Objects** push the liquid, and the liquid pushes back a few steps later, without waiting for the graphics chip. An object floats as deep as its `density` says, on every tier.
- **Materials.** Changing the material changes numbers only. Every shader is made in `init()`.
- **A lost device.** The liquid stops, and the function you gave as the third argument hears `'lost'`. Then everything is built again, with the same material from its start and the same objects, and you hear `'back'`. After four failed tries it is `'gone'`. With WebGL 2 it goes on from where it stopped.

## Without WebGPU

`WebGlLiquids` runs the same method on the processor, with 2,000 to 3,400 particles. Its surface is coarser and the room behind the tank is dark. Nothing pours: honey starts as a wall, sand as a column. The example says so on the page.

## What it costs

| Tier | Grid | Particles | Without WebGPU |
| --- | --- | --- | --- |
| `phone` | 40×24×25 | 16,384 | 2,000 |
| `low` | 36×22×22 | 12,288 | 2,000 |
| `medium` | 52×30×32 | 32,768 | 2,600 |
| `high` | 56×34×34 | 65,536 | 3,000 |
| `ultra` | 72×42×44 | 163,840 | 3,400 |

The grid is the one for WebGPU. Without it the grid is 24×15×15 on every tier.

One picture of water at 1920 × 1080 took a Quadro P1000 4.5 ms on High and 10.1 ms on Ultra ([report](../benchmarks/j106_liquids.md)). Nobody has timed it on a phone. Most phones do not let a page time their graphics chip, and `getStats().timed` is false there.

## Limits

- The tank is 1.6 m wide, 1 m deep and 0.95 m high. Its shape and the room are fixed.
- One material at a time.
- Water loses height when it is thrown about, until **Reset**. The objects follow it down.
- The duck and the crate were not timed on a graphics card since they learned to float as they should.
- The five materials, the three objects and all looks may still change.
- `npx vitest run tests/liquids.test.ts` checks the solver, the pace and the way back from a lost device, on a pretend graphics chip. `node scripts/smoke.mjs --only=feature-liquids` opens the built page on both backends. `node scripts/liquids-float-check.mjs` drops a duck and a crate into the tank and says where they come to rest. With `--rough=1` it also sends waves and tilts the tank.
