# Volumetric fire (`FireVolume`, experimental)

`FireVolume` (`fresnel-engine/experimental`, `src/experimental/fireVolume/`) adds real-time sparse-voxel WebGPU volumetric fire, smoke, and rolling fuel-combustion explosions adapted from [threejs-fire-pro](https://github.com/dgreenheck/threejs-fire-pro) (commit `c284f0b`, MIT — full notice in `ASSETS_CREDITS.md` under **Code attributions**).

## When to use `FireVolume` vs `FireFx`

| Tier / Backend | Effect | Reason |
| --- | --- | --- |
| `ultra` + WebGPU (`texture-formats-tier1`) | `FireVolume` (lazy-loaded) | Sparse fluid simulation + ray-marched blackbody flame & self-shadowing smoke |
| `high`, `medium`, `low`, `phone`, WebGL 2, or fallback | `FireFx` + `EffectsSystem` | Low draw/GPU cost (`phone` stays ≤ 165 draws, ≤ 310,000 tris, 0 compiled in play) |

On Quadro P1000 (`1920×1080`, Step 1 trial in `docs/benchmarks/j66_trial_fire_pro.md`), stock Fire Pro took `12.95–41.70 ms` total GPU time, dominated by full-screen half-resolution slice marching (`8.55–15.65 ms`). For that reason **we enable `FireVolume` on `ultra` only**, never `high`, `phone`, or WebGL 2.

## Lazy loading and zero cost for other games

Always import dynamically inside the `ultra` + WebGPU branch so games that do not use it download **0 bytes**:

```ts
const { FireVolume } = await import('fresnel-engine/experimental');
const vol = await FireVolume.create({
  renderer: pipeline.renderer,
  lateLayer: effects,
  fallback: effects.fires,
  lights: myLightSink,
});
```

Mounted in an `EffectsSystem` the volume is one of its extras: `effects.update(dt, camera)` burns it on, the prewarm compiles it with the rest, and `effects.clear()` and `effects.dispose()` include it. Attach it before `pipeline.prewarm()`. In a late layer of your own, count `vol.active` into `active`, call `vol.forPrewarm()` in `forPrewarm`, and call `vol.update(dt, camera)` yourself. Its lights come once a drawn frame: a game that gathers lights in fixed steps has to keep the last one for them.

If WebGPU or `texture-formats-tier1` is unavailable, `FireVolume.create(...)` returns `null` without throwing, and your game stays on `FireFx`.

## Pipeline integration

- **Depth, TAAU, motion blur, bloom:** Mounts inside `LateLayer` (`lateLayer: effects`), reading `lateLayer.sceneDepth` directly. Drawn after TAAU/motion blur (**zero ghosting**) and before DoF, bloom, and AgX tone mapping (**HDR cores bloom naturally**).
- **Fog & time of day:** `setLighting(sunDir, sunColor, skyAmbient, night)` feeds direct/ambient illumination without scanning the main scene; `setFog(color, density, startDistance)` blends premultiplied volumetric radiance and smoke toward exponential aerial-perspective fog.
- **Lights:** Fires call `lights.frameLight(...)` and explosions call `lights.pulse(...)` through Fresnel's `FxLightSink` (**zero material recompiles**; upstream `SceneLights`/`ClusteredLighting` is replaced).
- **Rain & wind:** `setWind(wx, wz)` steers the horizontal fluid wind force; `setRain(0..1)` reduces flame freshness/heat and brightens smoke toward white-grey steam.
- **No `GpuProfiler`:** Upstream `GpuProfiler` (which overwrites `device.createCommandEncoder`) is omitted; use Fresnel's own `GpuTimer`.
- **Non-`shader-f16` GPUs (e.g. Pascal Quadro P1000):** `FluidSimulation` uses `f16` pressure buffers when `shader-f16` is present and automatically falls back to `f32` pressure buffers when it is absent (`ScalarDonorRange` uses core WGSL `pack2x16float`/`unpack2x16float` everywhere).
- **Device loss & town switches:** `dispose()` is idempotent and releases every GPU buffer, texture, sampler, wrapped texture, geometry, and material. A `device.lost` listener cleans up automatically and calls `onDeviceLost`.

## Voxels: near, far, and the ceiling

- **Far away it is particles.** A fire further off than `reach` (default 40 m) is the `fallback`'s, and `trigger(...)` answers `-1` beyond `blastReach` (default 60 m). Nothing is worked out or kept for either. A fire that comes within reach goes over in 0.8 s, both burning; it goes back a fifth further out. Without a `fallback`, ask `hasVolume(handle)` every step and draw the fire yourself while it answers `false`, as Curbside does.
- **Voxels keep their size on the screen.** Up to 24 m they are `voxelSize` (default 0.12 m) wide, beyond it 1.5 times that (`fireVoxelScale`): 3.4 times fewer for the same smoke. The ceiling below goes down with the square of it, to 114,000. Larger ones were tried and are no good: at 0.27 m the flames of a car don't rise, they stand around it as a ball of smoke. Neither are fewer ray steps in them: the smoke gets grainy. A zoomed camera counts as near. The size can only change while nothing burns. A fire lit far away keeps its voxels when the camera comes close: going over to the particles until the volume is empty shows much more than the voxels do. A blast close by gets fine ones at once, behind its flash.
- **`maxVoxels` (default `256_000`) is the ceiling for all fires and explosions together.** One explosion of 1.6 m fills it after about two seconds; a second one shares it. At the ceiling there is no voxel left for smoke that spreads on.
- **What burns on stays a plume.** A burning car makes smoke for ever: left alone it filled the ceiling after two and a half seconds and stood there as a box. The fuller the voxels are, the sooner its smoke now thins out (`plumeStrain`): it settles at about 155,000 voxels, drifts with the wind and is refused next to no brick. A blast, which is over by itself, keeps its smoke.
- **A blast's smoke ends.** It stays full for 4.5 s, then thins out gently. Once the burst is over (after 9 s at scale 1) and no fire is lit, what is left loses more with every second (`CLEARING`), so that the grid empties and the solver rests. Worked out without the air that mixes in, which only shortens it, smoke of density 0.5 to 8 is gone 13 to 19 s after the blast. What a fire leaves once it is out goes the same way. The ceiling mostly ends it sooner: counted with the real solver on a software GPU at the feature page's settings (48,000 voxels of 0.22 m), a lone blast's smoke hid 42 m² at 1.5 s, 16 m² at 4 s and next to nothing at 5 s, and the grid was empty at 6 s.
- **Smoke fades before its voxels end.** The drawn smoke fades to nothing over the last brick before one that is not there, so it doesn't end upright, like a wall, where the ceiling is reached. Thin smoke has faded, too, by the time the solver gives up its brick (`SMOKE_CUTOFF`).
- `maxVolumetricFires` (default `3`) selects the nearest burning fires to the camera (with `swapHysteresisMeters = 2.5 m` hysteresis to prevent thrashing). The rest burn in `fallback` too.
- `maxBursts` (default `1`) explosions younger than four seconds share the ceiling. `trigger(...)` answers `-1` when there is no room (`canTrigger` says so beforehand): draw that blast with particles.

`node scripts/fire-volume-counts.mjs` counts the voxels, the memory and the ray steps of a fire, a blast and two blasts near by, at 30 m and at 80 m, for the feature page and for Curbside.

## When the card is too slow

The volume doesn't watch the frame time. The game stops asking for it: `stop()` the fires and light particles instead. Curbside does so while the pipeline's governor holds anything back (`CurbsideFx.ease`), and tries the volume again after 20 s of play at full quality, then 40 s, up to 320 s.

## Frame rates and the solver's clock

Upstream Fire Pro steps `1/60 s` once per `update()` and drops excess time, causing fire to run at half speed at 30 fps. `FireVolume` defaults to `timeMode: 'realtime'`:

- From about `54 fps` up the solver steps 30 to 38 times a second (`simHz`, default and least `30`), on the last frame before it would owe more than one step; what is over waits for the next one. The ray march runs every frame.
- Between `30` and about `54 fps`, each frame runs **1** step with `dt` scaled up to `1/30 s`, the most `FluidSimulation.step` takes. Fire and smoke keep to real time at every rate from `30 fps` up (`tests/fireVolumeTime.test.ts`).
- Below `30 fps`, `maxSubsteps` (default `1`) caps GPU work per frame and records excess in `stats().droppedTime`; set `maxSubsteps: 2` if exact playback speed below 30 fps matters more than frame-time bounding.
- Set `timeMode: 'slow'` to restore upstream fixed `1/60 s` single-step behavior.

## Screen-space slice culling

When `halfResolution` is enabled, `VolumeSlices.march` projects the 8 corners of the active brick AABB into half-res pixel coordinates (`+4 px` pad) and dispatches only the covered rect instead of 100% of the screen, into slices about as large as that rect, clamping slice UV lookups inside that valid rect so stale border texels never bleed in.

## Checking it without a graphics card

`node scripts/fire-volume-check.mjs [--shots=dir]` burns the real solver on the feature page in headless Chromium: a fire, a blast, its smoke, and the end, with no pipeline compiled in between. It takes a few minutes and says nothing of speed.

## Memory

The solver takes about 6 MiB idle and up to 20 MiB after a large blast with the default budget of 256,000 voxels; what it grew by is given back ten seconds after the last fire. The half-resolution march adds eight half-size slices of `rgba16float`, as large as the part of the picture the fire covers (in steps, so that they aren't made anew in every frame), and given back at the same time. A fire that fills the picture takes 14 MiB at 1280×720 and 32 MiB at 1920×1080. That is the most: larger pictures are marched as if they were 1920×1080 pixels large.
