# Wiring Note — Task 26: Touch Classic Steering (`src/ui/touchControls.ts`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.14.0** (`ext/wire-front-door`, with the front door).

`src/ui/touchControls.ts` now supports 1:1 Curbside Classic steering (`steering: 'classic'`, with Point staying the default `'point'` / `'directional'`), left-handed mirroring (`leftHanded`), and haptics (`haptics`).

`src/input/actions.ts` (`ActionInput`) already matches the original Curbside on keyboard (`WASD` / arrows) and gamepad (`RT` gas / `LT` brake, left stick steer) in both `'point'` and `'classic'` modes — no `src/input/` changes were needed.

## Exact changes for `examples/curbside-city/main.ts`

1. **Pass initial steering / handedness / haptics when constructing `TouchControls`** (or `VirtualController`):
   ```ts
   touchControls.setSteering(settingsStore.current.steering);   // 'directional' | 'classic'
   touchControls.setLeftHanded(settingsStore.current.leftHanded);
   touchControls.setHaptics(settingsStore.current.haptics);
   ```
2. **Subscribe to settings changes so toggling Point ↔ Classic or Left-Handed updates live:**
   ```ts
   settingsStore.subscribe((s) => {
     input.steering = s.steering === 'classic' ? 'classic' : 'point';
     touchControls.setSteering(s.steering);
     touchControls.setLeftHanded(s.leftHanded);
     touchControls.setHaptics(s.haptics);
   });
   ```
3. **Feed `touchControls.state` into `input.touch` in the vehicle update step:**
   ```ts
   if (touchControls.visible) {
     input.touch.steer = touchControls.state.steer;
     input.touch.throttle = touchControls.state.throttle;
     input.touch.moveX = touchControls.state.moveX;
     input.touch.moveY = touchControls.state.moveY;
     input.touch.held.handbrake = touchControls.state.handbrake;
   }
   ```
   When `input.steering === 'point'`, `ActionInput.readVehicle(car, dt)` runs `directionalControls()` on `(moveX, moveY)`; when `input.steering === 'classic'`, it merges `touch.steer` and `touch.throttle` directly with keyboard and gamepad.
