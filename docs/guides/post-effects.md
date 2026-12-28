# Write a screen effect

Compare a bright window and a dark corner in Render Lab. A hit flash should tint both while leaving the centre readable.

## Add one stage

Here `pipeline` belongs to your scene. Register once. Increase `strength.value` when a hit arrives, then decrease it toward zero in the frame loop.

```ts with=scene
import { mix, screenUV, smoothstep, uniform, vec4 } from 'three/tsl';

const strength = uniform(0);
pipeline.addPostEffect('hit', (input, ctx) => {
  const light = ctx.toLinear(input.rgb);
  const radius = screenUV.sub(0.5).length();
  const edge = smoothstep(0.25, 0.75, radius).mul(strength);
  const red = light.mul(vec4(1, 0.25, 0.2, 1).rgb);
  return vec4(ctx.toDisplay(mix(light, red, edge)), 1);
}, 10);
strength.value = 0.7;
```

The input is the finished image after tone mapping, grade, anti-aliasing and lens effects. Convert to linear light for blending and back for display. Effects run in ascending order. In a tie the earlier registration runs first.

## Take the effect out

Call `pipeline.removePostEffect('hit')` when leaving the game. Adding or removing a stage rebuilds the chain on the next frame. Updating a uniform avoids that rebuild.

A distortion that samples a different pixel needs a texture. `ctx.toTexture(input)` can reuse an existing target. Otherwise it adds a full-screen copy. Measure that cost at the largest resolution you support.
