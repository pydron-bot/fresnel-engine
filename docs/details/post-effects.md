# Write a screen effect · integration notes

[Current guide](../guides/post-effects.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 2.7 Custom post effects

`addPostEffect(id, effect, order)` appends a TSL stage to the **finished, display-referred** image: after tone
mapping, output transform, grade, anti-aliasing and lens, right before the canvas. Effects run in ascending `order`,
ties in insertion order. Adding or removing an effect rebuilds the chain on the next frame.

```ts
const damage = uniform(0);

// A red vignette that grows with `damage`, applied in linear light.
const hurt: PostEffect = (input, ctx) => {
  const lin = ctx.toLinear(input.rgb);
  const edge = smoothstep(0.25, 0.75, screenUV.sub(0.5).length()).mul(damage);
  return vec4(ctx.toDisplay(mix(lin, lin.mul(vec4(1.0, 0.25, 0.2, 1).rgb), edge)), 1);
};
pipeline.addPostEffect('hurt', hurt, /* order */ 10);

// An effect that reads the image at other UVs needs a texture: ctx.toTexture() reuses the AA output when it is one,
// else makes a render-to-texture copy owned by the chain (one extra full-screen pass).
pipeline.addPostEffect('wobble', (input, ctx) => {
  const tex = ctx.toTexture(input);
  const uv = screenUV.add(vec2(screenUV.y.mul(40).sin().mul(0.002), 0));
  return tex.sample(uv);
}, 20);

console.info(pipeline.postEffectIds); // ['hurt', 'wobble']
pipeline.removePostEffect('wobble');
```

`ctx` (`PostEffectContext`) provides:

- `renderer`, `scene`, `camera`, `settings` and `isWebGPU`.
- `sceneColor`: the raw linear HDR scene pass, for masks and glow sources.
- `toTexture(node)`: a sampleable texture of `node`.
- `toLinear` / `toDisplay`: these invert and re-apply **only the sRGB output transfer**, not the tone curve. An
  effect that grades in linear light should therefore run with `toneMap: 'none'`.
- `own(disposable)`: registers a resource to be freed with the chain.

`BroadcastPost` (§2.9) is a complete example. Sign Off runs it with `toneMap: 'none'` and `hdrClamp: 64`, so the
scene's full HDR range reaches the broadcast bloom.

You can unit-test the ordering and composition in Node with `PostEffectStack`, as
`tests/gamePipelineEffects.test.ts` does. The graph itself needs a GPU; the smoke test covers it (§11).
