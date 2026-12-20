# Harbour Row at dusk

[Open the Market view in Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html?stop=market). Drag to look along the awnings. The camera starts between Limone and Marina in light rain at dusk. Look for silver fish under the green sign, lemons under the red sign and lights in individual hotel rooms. In daylight the pools of light disappear. Walk into the shops to see the counters and ceramics up close.

## How the scene fits together

The [district](../../examples/bay/district.ts) supplies six shops and six hotels, including the walls, counters, windows and collision shapes. The [market details](../../examples/bay/marketDetail.ts) line up with those fixed positions. Bay skips the decorations when a project supplies edited buildings. If you move the default buildings, update the shop centres and building heights in both files.

Each shop has a painted sign, lanterns and stocked crates. Above them, the two central rooftops have open loggias and the four outer rooftops have terracotta tiles. The flowers, shutters and railings follow the existing window spacing. Decorative geometry stays behind the street edge and adds no collision shapes. A small radial texture supplies warm patches of light on the paving and counters. These patches are fixed to the surfaces and cannot cast shadows or light moving people.

## Reuse in a scene

Bay already creates and disposes the market in [harbour.ts](../../examples/bay/harbour.ts). To use the same district in another scene, add the detail once after loading the original building shells.

```ts
import { marketDetail } from './marketDetail';

const market = marketDetail(scene, phone);
function frame(elapsedSeconds: number, daylight: number, rain: number) {
  // Both intensities range from 0 to 1. Full sunlight is 1.
  market.update(elapsedSeconds, daylight, rain);
}
function unloadDistrict() {
  market.dispose();
}
```

## Rendering cost

The decoration uses four instanced batches for architecture, produce and foliage, emissive lamps and rooms, and light pools. All six enamel signs share a fifth mesh and a canvas texture. The scene still loads without a 2D canvas, leaving the painted backing boards in place. Only material properties and visibility change each frame.

| Detail | Triangles including signs at night | Sign atlas |
| --- | ---: | ---: |
| Phone | 16,944 | 512 × 192 |
| Full | 40,070 | 1024 × 384 |

Phone uses simpler produce and leaves, fewer roof courses and railings, one row of crates, and fewer string lights. It omits rear balcony details below the market roofline. The counts cover the market decoration alone. The [limestone and window layer](facades.md) now supplies the room interiors. Run `npm test -- tests/bayMarketDetail.test.ts` to check the geometry budget, street clearance, lighting response, sign orientation and cleanup.
