# Sky and clouds

In the starter try `?hour=7.5`, then `?hour=17`. Look for three things together. The sun should move, the bright side of a sphere should follow it and the ground should darken under clouds.

## Use one sky for the scene

Here `scene`, `pipeline` and `camera` belong to your game. This example builds a patch of ground with a node material. Attach the shadow feature when you build the material.

```ts with=scene
import { GameSky } from 'fresnel-engine/webgpu';

const sky = new GameSky(scene, pipeline, { hour: 7.5 });
const grass = new THREE.MeshStandardNodeMaterial({
  color: 0x6d7a5e,
  roughness: 0.92,
});
sky.clouds?.injectCloudShadows(grass);
const patch = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), grass);
patch.rotation.x = -Math.PI / 2;
patch.receiveShadow = true;
scene.add(patch);

function draw(seconds: number) {
  sky.update(camera.position, seconds);
  pipeline.render(seconds);
}
```

Call `draw` after the camera moves. Feed `sky.sunDir`, `sky.sunColor` and `sky.night` to foliage and water that need the same light. A second directional light aimed elsewhere can hide the effect.

## Budget the sky

A cloud field and a shadow on a receiver are separate costs. Start on the phone tier. If the cloud system is absent, the guarded call leaves an ordinary lit ground. A static sky is enough for an enclosed room. Check a low sun and fast motion before raising cloud quality. Weather and time should come from [one simulation](weather.md).
