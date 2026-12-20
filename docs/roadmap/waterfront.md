# North Quay

Start with the [coupé](https://deeek.org/fresnel-engine/bay/index.html?stop=coupe). Drag to orbit the parked car. Use the arrows to visit the [market](https://deeek.org/fresnel-engine/bay/index.html?stop=market), [marina](https://deeek.org/fresnel-engine/bay/index.html?stop=marina) and [beacon](https://deeek.org/fresnel-engine/bay/index.html?stop=beacon). Each view sets its own weather and time. Tap **Drive** to take the same car onto the road. Return to **Coupé** under **Options** to inspect it where you left it.

- [Vehicles](bayCars.md) covers body sections, wheel pivots, lighting and geometry budgets.
- [Market](marketDetail.md) covers the shop signs, stalls, windows and lamps. The [lighthouse](../../examples/bay/beacon.ts) uses a rotating translucent beam and an emissive lens. Both landmarks keep their original collision proxies. Studio project previews use the authored buildings.
- [Sailboats](sailboats.md) explains how the hulls follow the waves at fixed moorings.
- [Wet ground](rain.md) includes a same-camera comparison of the two paving materials.

## Capture local reflections

The [quay probe](../../examples/bay/quayProbe.ts) uses Render Lab’s shared `buildProbe`. Pass an initialized renderer and a small scene containing a sky and simplified buildings. A capture renders six faces and filters them for different surface roughnesses. Use the result on the full scene. Save its previous lighting so the scene can outlive the probe.

```ts
import { buildProbe } from 'fresnel-engine/webgpu';
import { Scene, Vector3, WebGPURenderer } from 'three/webgpu';

function lightQuay(renderer: WebGPURenderer, scene: Scene, proxy: Scene, phone: boolean) {
  const home = new Vector3(1, 1.3, 4.15);
  const probe = buildProbe({ scene: proxy, home, hide: [], size: phone ? 64 : 128 });
  const previous = scene.environment;
  probe.bake(renderer, home);
  const capture = proxy.environment;
  scene.environment = capture;
  return () => {
    if (scene.environment === capture) scene.environment = previous;
    probe.dispose();
  };
}
```

Call the returned cleanup function before disposing your proxy geometry and materials. Face sizes are 64, 128 (default) and 256 pixels. Doubling the edge quadruples the face pixel count. Bay captures once on entering a waterfront view, then varies the intensity with daylight and rain. Reflections stay anchored at the parking strip even after you drive away. Moving vehicles don't appear in the capture.

On Phone and Low, opening a waterfront link directly loads the asphalt, granite and cedar images. Opening Bay normally keeps the procedural surfaces even if you enter a view later through Options. Check `window.__fresnel.stats().probe` for the face size, or zero before the first capture. The `waterfront` field identifies the current view.
