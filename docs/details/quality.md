# Quality settings · integration notes

[Current guide](../reference/quality.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 2.3 Quality tiers

Engine tiers are `'phone' | 'low' | 'medium' | 'high' | 'ultra'` (`QualityTier`). Each tier maps through
`TIER_PRESET` to a Render Lab preset in `PRESETS`: `Phone`, `Low`, `Medium`, `High`, `Ultra`. The live settings are
built in four layers, later layers winning:

```
DEFAULTS  →  PRESETS[tier]  →  GAME_SETTING_OVERRIDES  →  your options.settings
```

`GAME_SETTING_OVERRIDES` turns off features whose inputs exist only in Render Lab's own scene: festoon and area
lights, probe GI, the path-trace reference, campfire and fluid smoke, terrain shadows, the compute swarm and software
VRS. It also sets `grade: 'off'`, `sssMode: 'wrap'` and `mobileBandwidth: true`. With `mobileBandwidth`, the chain
reuses the scene pass depth instead of running a depth pre-pass whenever no effect needs normals. Tiers whose
effects need normals (AO, SSR) still run the normals pre-pass, which is a second draw of the scene. To re-enable GI
or the lights, provide the systems through `setDeps` and then call `set()`.

Switch tiers at runtime with `pipeline.setQuality(tier, keep?)`. It applies the tier preset and the game overrides,
then re-applies your explicit overrides: the `options.settings` you passed to `create()`, every key you changed with
`set()` (and the setters built on it), and `keep`, which becomes an override too. `clearOverrides(...keys)` hands keys
back to the preset. A look set once therefore survives tier changes:

```ts
// The game's look is an explicit override: setQuality() re-applies it after the tier preset.
const LOOK = { grade: 'cinematic' };
const quality = new QualityManager({
  initial: pipeline.tier,
  adaptive: params.get('adaptive') !== '0',
  notifyInitial: false,
  onChange: (tier: QualityTier, reason) => {
    pipeline.setQuality(tier, LOOK);
    console.info(`quality → ${tier} (${reason})`);
  },
});
// call quality.sample(frameMs) once per rendered frame; quality.setTier('low') from a menu
```

`QualityManager` is independent of the renderer. Its behaviour, with the defaults from
`src/core/qualityManager.ts`:

- **Initial tier:** `defaultTierFor(detectDevice())`: phone → `phone`, iPad → `medium`, anything else → `high`.
- **Smoothing:** an EMA of frame time.
- **Downgrade:** after 2.5 s above 1.18 × the target (16.7 ms).
- **Upgrade:** after 8 s below 0.72 × the target.
- **Cooldown:** 4 s at start-up and after every change. Frame samples are clamped to 250 ms, so a single long hitch
  counts as 250 ms.
- **No oscillation:** after a downgrade it will not climb back above the tier that failed until you call
  `resetCeiling()`.

`setTier()` is the manual override.

Only some settings do anything in a game. A key takes effect only if `buildPost`, the renderer or `GameSky` reads
it:

- **Read by `buildPost`:** `aa`, `ao`, `bloom`, `clouds`, `contactShadows`, `dof`/`dofFstop`/`dofBlades`, `fog`,
  `froxelFog`, `godrays`, `grade`, `lens`, `localTonemap`/`localContrast`, `motionBlur`, `nightLook`, `ssr`/
  `ssrQuality`, `sssMode`, `toneSpace`, `upscaler`/`fsrSharpness`, `volumetric`/`volQuality`, `whiteBalance`,
  `mobileBandwidth`, `softwareVrs`, `hdrClamp`, `view`. Also `giMode`, `festoonLights`, `areaLights` and
  `pathTraceRef`, which need the systems from `setDeps`.
- **Read by the renderer and `GamePipeline`:** `toneMap`, `exposure`, `shadows`, `renderScale`.
- **Read by `GameSky`:** `clouds`, `cloudShadows`.

The remaining keys in `DEFAULTS` configure Render Lab's own scene. Examples: `grass`, `water`, `hour`. Through
`GamePipeline` they do nothing. Cascaded shadows and dynamic resolution are Render Lab app features the game path
does not implement, so `GAME_SETTING_OVERRIDES` forces `csm` and `dynRes` off: adapt with `QualityManager` and
`renderScale`, and see §2.4 for shadows. With the TAAU upscaler the canvas stays at native resolution and the post
chain renders the scene at `renderScale` internally.

### 13.2 Background Settings Apply (`core`)

Quality-tier and post-chain switches previously blocked rendering for several seconds on WebGPU while pipelines
recompiled. Wrap any `CHAIN_KEYS` or `setQuality()` mutation in `pipeline.applySettingsAsync(...)`: the old chain
keeps rendering smoothly behind a short *"Applying graphics settings…"* badge and swaps only after the new pipelines
are ready. Compiled snippet: [`tests/docs/renderingAndLook.ts`](../../tests/docs/renderingAndLook.ts).

```ts
onBadge(true);
try {
  await pipeline.applySettingsAsync(() => {
    pipeline.setQuality(nextTier);
  });
} finally {
  onBadge(false);
}
```
