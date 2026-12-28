# Follow a character with a camera

Drive through a bend in Night Round. If the world jitters while the speed display is steady, check which pose the camera follows.

## Use the pose you drew

Here `camera` is the perspective camera and `heightAt` returns the ground height in metres. Pass the interpolated player position to `follow` once per visible frame.

```ts with=scene
import { GameCameraRig } from 'fresnel-engine';

const rig = new GameCameraRig(camera, heightAt);
rig.mode = 'thirdPerson';
function follow(seconds: number, x: number, y: number, z: number) {
  const target = {
    position: new THREE.Vector3(x, y, z),
    yaw: 0, speed: 0, eyeHeight: 1.65,
  };
  rig.update(seconds, target, 0, 0, 0);
}
```

Supply the actual heading in radians and speed for a moving target. The final inputs are horizontal look, vertical look and zoom change. Consume each delta once. Use `chase` for a car, `firstPerson` for an eye position and `orbit` for inspection.

## Cut to a new place

Call `rig.snap()` before the first update after a teleport. Use `addShake` for a short impact. Avoid feeding the shaken camera back into the target.

A height query keeps the camera above ground. A roof or a wall needs another obstruction test. Cast from the target toward the desired eye and shorten the arm before it crosses a wall. Reuse the target vector in a hot loop.
