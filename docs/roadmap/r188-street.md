# Keeping Curbside's light in r188

[Shadow and lawn repairs](r188-fixes.md) · [WebGPU comparisons](r188-review/street-webgpu.webp) · [WebGL 2 comparisons](r188-review/street-webgl.webp)

The wet asphalt in Northridge had turned pale purple. With the revised light it is dark blue again. On both renderers, all 18 views have a mean brightness within two levels of their original reference, across both the whole frame and the lower road. The largest differences were 1.666 and 1.919 respectively. The road's contrast held or increased in all 36 comparisons.

![Northridge in rain and daylight, the city crossing and Test Lake on WebGPU](r188-review/street-webgpu.webp)

## Two different causes

- **Day.** In High Northridge an environment share of 0.16 made the road 9.19 levels brighter. At zero r186 and r188 were close, about 15 levels below the target. The new sky bake and lighting pipeline give different returns from the same map strength. [Curbside's look](../../examples/curbside-city/curbsideLook.ts) now sets the world share to 0.086 for all towns, including the blades on the median. The engine default stays at 0.16. The common grade's contrast goes from 1.13 to 1.151, preserving the two existing local offsets. No change to the environment map size.
- **Wet at night.** With the old settings, the WebGPU road was 13.09 levels too bright. Even with zero environment share it was still 12.78 too bright. At equal sky share with both fills switched off, the r186 and r188 figures were almost identical (−17.84 and −17.81 relative to the target). With both fills on they were −0.37 and +12.89. Curbside lowers road roughness in standing water. At a shallow angle the new reflection is particularly visible there.
- **What changed.** Three's r188 HemisphereLightNode and AmbientLightNode contribute reflected radiance as well as diffuse irradiance. The hemisphere reflection depends on roughness and view direction. Curbside already reflects its sky map. Its two fill lights now supply diffuse light alone. Their colours, day cycle, storms and power cuts still work through the existing uniforms. Cars keep their sky reflections. The fix costs no extra pass or texture read. It uses the instance field `_lightNode` read by three's LightsNode. Check this binding again on a three upgrade. The [shader test](../../tests/curbsideFill.test.ts) checks the local and ordinary lights in GLSL and WGSL.

## References for the lead

The 14 phone night views and all 12 High diagnostic buffers matched their old pictures. Only these 22 [lighting files](../../scripts/visual/approved/) still crossed an existing difference limit. They are the new candidates.

| WebGPU | WebGL 2 |
| --- | --- |
| `curbside-city-day-webgpu.webp` | `curbside-city-day-webgl.webp` |
| `curbside-city-high-drive-webgpu.webp` | `curbside-city-high-drive-webgl.webp` |
| `curbside-city-high-wet-night-webgpu.webp` | `curbside-city-high-wet-night-webgl.webp` |
| `curbside-lowkey-day-webgpu.webp` | `curbside-lowkey-day-webgl.webp` |
| `curbside-northpass-day-webgpu.webp` | `curbside-northpass-day-webgl.webp` |
| `curbside-northridge-day-webgpu.webp` | `curbside-northridge-day-webgl.webp` |
| `curbside-northridge-high-drive-webgpu.webp` | `curbside-northridge-high-drive-webgl.webp` |
| `curbside-northridge-high-wet-night-webgpu.webp` | `curbside-northridge-high-wet-night-webgl.webp` |
| `curbside-palmera-day-webgpu.webp` | `curbside-palmera-day-webgl.webp` |
| `curbside-sterling-day-webgpu.webp` | `curbside-sterling-day-webgl.webp` |
| `curbside-testlake-day-webgpu.webp` | `curbside-testlake-day-webgl.webp` |

## Reproduce the measurements

Use the original r186 WebPs as the target and Linux Chromium with SwiftShader and DejaVu Sans. Make a fresh capture from the site build. The brightness check runs on the PNGs before WebP compression.

```sh
out=$(mktemp -d)
git archive aa46f599a scripts/visual/approved | tar -x -C "$out"
npm run build:demo
npm run test:visual -- --only=curbside --keep="$out/shots"
node scripts/visual/curbside-light.mjs "$out/scripts/visual/approved" "$out/shots"
node scripts/visual/testlake-lawn.mjs "$out/shots"
```

The Test Lake sample had zero bright outliers in every view. The WebGPU 99th percentiles were 4 by day and 2.75 by night, with both WebGL readings at 2.25.

The table uses Rec. 709 luma weights on the displayed 8-bit RGB values. The road is the same rectangle in each 480 × 270 shot, x 184 through 287 and y 220 through 245, below the car and its smoke. It includes paint where a crossing goes through the strip. Contrast is the population standard deviation of the road luma. All deltas are new minus original. Similar brightness does not imply identical colours or identical pixels.

View | Renderer | Frame delta | Road delta | Road contrast delta
--- | --- | ---: | ---: | ---:
curbside-city-day | webgpu | 0.578 | 1.735 | 0.823
curbside-city-day | webgl | 0.387 | 0.151 | 0.982
curbside-city-night | webgpu | 0.607 | 1.205 | 0.998
curbside-city-night | webgl | 0.605 | 1.145 | 1.017
curbside-lowkey-day | webgpu | -0.219 | -1.154 | 0.438
curbside-lowkey-day | webgl | -0.209 | -1.196 | 0.447
curbside-lowkey-night | webgpu | -0.101 | -0.575 | 0.285
curbside-lowkey-night | webgl | -0.098 | -0.477 | 0.287
curbside-northridge-day | webgpu | -1.666 | -1.130 | 0.338
curbside-northridge-day | webgl | -1.653 | -1.130 | 0.321
curbside-northridge-night | webgpu | -0.120 | -0.306 | 0.257
curbside-northridge-night | webgl | -0.113 | -0.301 | 0.188
curbside-testlake-day | webgpu | 0.335 | -1.217 | 0.241
curbside-testlake-day | webgl | -0.309 | -1.178 | 0.234
curbside-testlake-night | webgpu | -0.223 | -0.622 | 0.256
curbside-testlake-night | webgl | -0.279 | -0.643 | 0.206
curbside-sterling-day | webgpu | -1.319 | -1.301 | 0.218
curbside-sterling-day | webgl | -1.322 | -1.250 | 0.339
curbside-sterling-night | webgpu | -0.199 | -0.587 | 0.290
curbside-sterling-night | webgl | -0.186 | -0.648 | 0.267
curbside-northpass-day | webgpu | -1.641 | -0.800 | 0.596
curbside-northpass-day | webgl | -1.639 | -0.815 | 0.612
curbside-northpass-night | webgpu | -0.390 | -0.401 | 0.695
curbside-northpass-night | webgl | -0.402 | -0.363 | 0.706
curbside-palmera-day | webgpu | 1.052 | -0.909 | 0.344
curbside-palmera-day | webgl | 1.048 | -0.909 | 0.394
curbside-palmera-night | webgpu | -0.249 | -0.733 | 0.497
curbside-palmera-night | webgl | -0.244 | -0.744 | 0.495
curbside-city-high-drive | webgpu | 0.563 | -0.561 | 0.241
curbside-city-high-drive | webgl | 0.805 | -0.583 | 0.041
curbside-city-high-wet-night | webgpu | 0.704 | 1.850 | 0.144
curbside-city-high-wet-night | webgl | 0.644 | 1.919 | 0.028
curbside-northridge-high-drive | webgpu | -1.226 | -0.633 | 0.114
curbside-northridge-high-drive | webgl | -1.491 | -0.823 | 0.089
curbside-northridge-high-wet-night | webgpu | -1.164 | -0.758 | 0.034
curbside-northridge-high-wet-night | webgl | -1.101 | -0.835 | 0.022
