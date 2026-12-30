# Weather and time

In Storm Rescue compare the direction of spray with the surface of the sea. A storm is easier to read when all its cues come from one wind vector.

## Drive the visible weather

Create one field and one pool per scene. Here `scene`, `camera` and `pipeline` are yours. Call `tick` each frame with seconds. The hour is decimal time, so 17.5 means half past five in the afternoon.

```ts with=scene
import { WeatherSystem, WindField } from 'fresnel-engine';
import { GameSky } from 'fresnel-engine/webgpu';

const wind = new WindField();
const rain = new WeatherSystem(scene, 520, 380);
const sky = new GameSky(scene, pipeline, { hour: 17.5 });
rain.setMode('rain');

function tick(seconds: number) {
  wind.update(seconds);
  const x = wind.direction.x * wind.strength;
  const z = wind.direction.y * wind.strength;
  rain.update(seconds, camera.position, x, z);
  sky.rain = rain.rainIntensity;
  sky.wind = wind.strength;
  sky.update(camera.position, seconds);
}
```

`direction.y` is the second component in the horizontal plane. Feeding it into world Y would send the spray upward. Send the same horizontal vector to particles. Use `wetness` and `snowCover` for the ground. A road can stay wet after the rain has stopped.

## Keep gameplay reproducible

Save the weather phase, clock and seed with the game. Advance the phase in fixed steps. Camera-centred droplets may move when the viewpoint changes. They should never decide how much grip a vehicle has.

The pool sizes bound the visible precipitation. Measure a storm over water, where a reflection can draw the drops twice. Keep drops out of the reflection and normals passes if neither needs them.
