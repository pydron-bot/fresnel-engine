# Curbside • After Hours lighting

[Start After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1) and choose **Drive**. Travel down the center of Glass Heights toward the first ring. The street has illuminated signs projecting from the walls, shaded storefronts, pools of amber lamp light and pink and cyan reflections. Watch the distant towers while turning at an intersection, then look at the changing tint on the windows and roof of a vehicle.

For a repeatable comparison, use the [dusk inspection view](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1&look=-4,-14&view=chase&hour=19.9&rain=0) and [the same view in regular Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html?look=-4,-14&view=chase&hour=19.9&rain=0). The inspection links bypass the contract briefing.

## Implementation

- `examples/curbside-city/afterHoursSky.ts` generates a deterministic, wrapping panorama of the harbour. The existing TSL sky dome shades the towers, clouds and dusk glow. The paint and glass of individually drawn vehicles sample this same panorama along reflected view directions. The finish preserves the game’s wear, lights and decals. These are environment reflections, so passing cars and local buildings do not appear in the panorama.
- `examples/curbside-city/afterHours.ts` uses the City lot plan and Fresnel’s lamp heads. One mesh holds storefronts, projecting signs and architectural trim. A second holds road light pools. Both reuse fixed buffers and repack when the camera crosses a 12 m cell, the tier changes detail level or a streetlamp goes out. Overhead mode hides both meshes.
- `game.ts` enables these additions only for the City map with `afterhours=1`. A visual sheen feeds the city surface and Fresnel’s projected neon renderer. The shader feathers the reflection ends and adds fine ripples at higher quality. The sheen leaves weather simulation and tyre grip unchanged.

| Launch tier | Panorama | Shop atlas | Local range | Maximum facade quads | Maximum lamp quads |
| --- | --- | --- | ---: | ---: | ---: |
| Phone, Low, Medium | 2048 × 256 | 320 × 512 | 68 m | 192 | 52 |
| High, Ultra | 4096 × 512 | 640 × 1024 | 124 m | 768 | 176 |

High and Ultra add vertical facade ribs and finer tower windows. The panorama occupies 2 MiB or 8 MiB before mipmaps. Switching down shortens the range and reduces the number of active quads. Texture resolution and buffer allocations stay at launch size. Reload after changing tier for the full resource change. No new point lights or reflection passes are required.

## Verification

From the engine repository, with Chromium and Xvfb available, run

```sh
npm test -- tests/curbsideAfterHours.test.ts tests/curbsideGradeWiring.test.ts tests/curbsideCityLook.test.ts
node_modules/.bin/tsc -p tsconfig.examples.json
mkdir -p "$HOME/dev/ah/drive" "$HOME/dev/ah/control"
AFTER_PROOF="$HOME/dev/ah/drive" xvfb-run -a node examples/curbside-city/afterhours-smoke.mjs
AFTER_PROOF="$HOME/dev/ah/control" AFTER_TIERS=phone AFTER_QUERY='view=chase&play=1&hour=19.9&rain=0' xvfb-run -a node examples/curbside-city/afterhours-smoke.mjs
```

The browser check samples 40 frame intervals at the start and saves parked and driving views. It checks renderer selection, mesh limits, the vehicle coating and browser errors. Chromium uses a touch viewport at 844 × 390 for the WebGL 2 phone profile and 1256 × 712 for the WebGPU high profile. These intervals include browser scheduling and machine load. Use a physical phone for thermal and sustained frame-rate measurements.
