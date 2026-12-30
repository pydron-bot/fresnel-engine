# Phones, speed and hitches

Run the starter on the device you plan to support. Start from a cold page and try the same movement twice. A pause that happens only the first time you see water suggests different work from a slowdown every time you turn toward it.

## Pick a baseline

Record resolution, backend, tier and browser. Use a fixed tier before turning adaptation on. For a 60 Hz target the whole frame has about 16.7 ms. A 30 Hz target has about 33.3 ms. Neither number tells you how much of the frame was CPU or GPU work.

## Spend less where the work is

| Observation | Experiment |
| --- | --- |
| Lower resolution helps | Check full-screen effects, cloud steps and overdraw |
| Draws jump when a lake appears | Exclude distant decoration from the reflection |
| Draws jump when shadows turn on | Reduce casters and shadow views |
| One hitch at a new gate | Warm the actual view, materials and effects before opening it |
| Memory climbs on every lap | Check disposed meshes, textures, event listeners and caches |

For a static view, cull distant batches and repeat a single prop with instances. Large batches need useful bounds. A city-wide batch can keep every instance visible when one block is on screen. Avoid uploading an unchanged uniform or instance array each frame.

## Adapt after measuring

The running `pipeline` supplies the initial tier. Give `sample` the time between visible frames in milliseconds. Ignore the first interval after resuming a hidden tab.

```ts with=scene
import { QualityManager } from 'fresnel-engine';

const quality = new QualityManager({
  initial: pipeline.tier,
  adaptive: true,
  notifyInitial: false,
  onChange: tier => pipeline.setQuality(tier),
});
function measured(frameMs: number) {
  quality.sample(frameMs);
}
```

`pipeline.prewarm()` can draw the real chain behind a loading screen. It takes time and memory. Check the first playable frame and a warm run separately. Recheck in both orientations after the device has heated up. A software browser run checks behaviour only.
