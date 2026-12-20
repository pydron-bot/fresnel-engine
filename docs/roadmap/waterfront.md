# North Quay

Start with the [coupé](https://deeek.org/fresnel-engine/bay/index.html?stop=coupe). Drag to orbit the parked car. Use the arrows to visit the [market](https://deeek.org/fresnel-engine/bay/index.html?stop=market), [marina](https://deeek.org/fresnel-engine/bay/index.html?stop=marina) [beacon](https://deeek.org/fresnel-engine/bay/index.html?stop=beacon), [façades](facades.md) and [sundown](https://deeek.org/fresnel-engine/bay/index.html?stop=sundown). Each view sets its own weather and time. Tap **Drive** to take the same car onto the road. Return to **Coupé** under **Options** to inspect it where you left it.

- [Vehicles](bayCars.md) covers body sections, wheel pivots, lighting and geometry budgets.
- [Market](marketDetail.md) covers the shop signs, stalls, windows and lamps. The [lighthouse](../../examples/bay/beacon.ts) uses a rotating translucent beam and an emissive lens. Both landmarks keep their original collision proxies. Studio project previews use the authored buildings.
- [Sailboats](sailboats.md) explains how the hulls follow the waves at fixed moorings.
- [Wet ground](rain.md) includes a same-camera comparison of the two paving materials.

## Lighting and weather

[Changing light](https://deeek.org/fresnel-engine/bay/index.html?stop=gloss) starts near sunset and cycles the clock unless the device requests reduced motion. Turn off **Cycle day and night** to hold the clock. Compare the view at noon, dusk and midnight with the **Time** slider. **Live reflections** freezes or resumes the environment capture. Direct sunlight and the overall ambient intensity still change while the capture is frozen.

[Sundown](https://deeek.org/fresnel-engine/bay/index.html?stop=sundown) looks toward the sun across the marina. [Coast lighting](../../examples/bay/coast.ts) supplies the same sun direction, sky colours, wind, rain and night fraction to the water and the post graph through `pipeline.attachSky(coast.lighting)`. The coast updates these values before rendering. Low sun increases haze, and rain reduces light shafts on tiers where they are enabled.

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
  const origin = home.clone();
  return {
    frame(at: Vector3) {
      const moved = at.distanceTo(origin) >= (phone ? 2 : 0.5);
      if (!probe.capturing && moved) origin.copy(at);
      probe.step(renderer, at, moved);
    },
    dispose() {
      if (scene.environment === capture) scene.environment = previous;
      probe.dispose();
    },
  };
}
```

Call the returned object’s `dispose()` before disposing your proxy geometry and materials. Face sizes are 64, 128 (default) and 256 pixels. Doubling the edge quadruples the face pixel count. Bay takes one full capture on entering a waterfront view or opening the cockpit link. Starting from the regular tour, check **Live reflections** to enable the same effect. The proxy includes district boxes and a sky gradient with a sun halo. It omits traffic, actors and water.

### Update a moving probe

After the initial bake, reuse the same probe and render target. Call `frame` each frame. In this example `at` is the vehicle position and `moved` compares it with the start of the last capture.

```ts
const lighting = lightQuay(renderer, scene, proxy, phone);
const at = new Vector3();
function beforeRender(car: { x: number; z: number }) {
  lighting.frame(at.set(car.x, 1.3, car.z));
}
```

A true request starts a capture immediately. False lets pending work finish and keeps an idle probe idle. Omit the argument for automatic refresh. The six faces use the first position, even if the car turns. Keep the proxy stable while `probe.capturing` is true. Each face and the final roughness filter run on separate alternate frames. The resulting reflections can lag behind fast motion. `probe.captures` counts published environments.

Bay also requests a capture when rain changes by 0.08 or the sun direction changes appreciably. It snapshots the sky colours before drawing the first face. When the user disables live updates, Bay stops calling `step`. Inspect `captures`, `probeX` and `carX` in `window.__fresnel.stats()` while driving.

On Phone and Low, opening a waterfront link directly loads the asphalt, granite and cedar images. Opening Bay normally keeps the procedural surfaces even if you enter a view later through Options. Check `window.__fresnel.stats().probe` for the face size, or zero before the first capture. The `waterfront` field identifies the current view.
