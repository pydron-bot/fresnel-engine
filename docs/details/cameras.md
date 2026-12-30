# Follow a character with a camera · integration notes

[Current guide](../guides/cameras.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 3.6 `GameCameraRig`

`GameCameraRig` has four modes: `'chase'`, `'thirdPerson'`, `'firstPerson'` and `'orbit'`. It provides:

- **Spring-damped follow**, with terrain clearance through the optional `heightAt` passed to the constructor.
- **Speed-dependent FOV**, plus an aim-down-sights FOV.
- **Trauma shake** through `addShake(amount)`.

Call `rig.update(dt, target, lookX, lookY, zoomDelta)` each rendered frame. `target` is a `CameraTargetState` built
from the **interpolated** pose (§3.1): `position`, `yaw`, `speed`, plus the optional `eyeHeight`, `cockpitForward`
and `ads`.
