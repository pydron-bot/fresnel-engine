# Drive from the cockpit

[Start on the eastbound lane](https://deeek.org/fresnel-engine/bay/index.html?stop=cockpit) and push the stick forward to accelerate. On a keyboard, use W to accelerate and A or D to steer. Turn right at the end of the quay to follow the waterfront loop. Tap **Chase** for an exterior view, then **Cockpit** to come back. The switch preserves speed, steering, position and traffic. Starting from the [parked coupé](https://deeek.org/fresnel-engine/bay/index.html?stop=coupe) instead? Tap **Drive**, then **Cockpit** and steer left to enter the lane.

The [cockpit](../../examples/bay/cockpit.ts) shares the [exterior model](bayCars.md)'s hood profile, front steering angle and suspension motion. The digital speedometer reads absolute forward speed in km/h. Its orange marker reaches full scale at 180 km/h. On the right the map shows the road loop, pier and market blocks. The arrow follows your heading and stays at the map edge if you drive beyond the district. The wing mirrors use environment lighting and cannot show approaching traffic reliably. Switch to Chase to look around the car.

## Add the camera to a Bay scene

Use an unparented perspective camera. Bay uses a 60° vertical field of view and a near plane at 0.08 m. Supply the third argument to `createTraffic` only for a dedicated road start. The default remains the market parking bay.

```ts
import { createTraffic } from './traffic';

const car = createTraffic(scene, phone, true);
car.setCockpit(true);

function driveFrame(dt: number, throttle: number, steer: number, wet: number) {
  car.update(dt, true, throttle, steer, wet, world);
  car.cockpitCamera(camera);
}

function exitDrive() {
  car.setCockpit(false);
  // Resume the scene's own camera controller.
}

function unload() {
  car.dispose();
}
```

The cabin is built on first use. While it is visible the shell and exterior wheels are hidden. Its eight meshes use four shared materials and 8,834 triangles on Phone or 17,322 on High. The reduced tier uses fewer segments on the wheel, mirrors, vents and dash. Both tiers update the digit colours only when the displayed speed changes. No image downloads, extra render passes or per-frame text textures are required by the cabin.

[Camera and budget tests](../../tests/bayCockpit.test.ts) check the initial vehicle spacing, forward sightline, visibility of the display, steering and speed response, and release of the cabin resources.
