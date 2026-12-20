# Adaptive quality in 8.6

Open [Bay on Phone](https://deeek.org/fresnel-engine/bay/index.html?tier=phone) and look under **Options → Adaptive quality**. Phone and Low start enabled. Set `governor=0` to disable it or `governor=1` to opt in at a higher tier. The switch applies immediately. Bay passes that choice to the games launched from Options. Regular game links keep their own defaults.

The existing GPU budget governor adjusts resolution and effect budgets. Bay uses an 18 ms target and recovers after sustained headroom. On a renderer without usable GPU timestamps it uses frame intervals. Intervals over 250 ms are ignored to avoid dropping a level after a background pause. The displayed level starts at zero, with larger values reducing cost. Save timings includes the current budget, the measurement source and the number of changes. A CPU bottleneck may persist at a lower resolution.

The engine now reduces the preset's pixel ratio cap proportionally. For example, if a 1.2 cap already limits the drawing buffer, a change from 0.78 to 0.70 scale can reduce that cap to about 1.08. Temporal upscaling retains its own output size.

```ts
const pipeline = await GamePipeline.create(scene, camera, {
  tier: 'phone',
  maxPixelRatioByTier: { phone: 1.2 },
  governor: { enabled: true, targetMs: 18, lowWatermark: 0.96, minScale: 0.52 },
});
console.log(pipeline.governor.stats);
```

**Compare performance** uses fixed quality throughout each measured flight. For device checks play the same route with adaptive quality on and off, and save both traces. Compare the dimensions as well as frame times. Repeat after several minutes of sustained use. Browser emulation does not measure a phone's thermal behavior.
