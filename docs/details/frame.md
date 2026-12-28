# How a frame is made · integration notes

[Current guide](../guides/frame.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 3.1 `EngineLoop` and render interpolation

`EngineLoop` runs the simulation at a fixed step and renders at the display rate. Each frame it passes `alpha`, the
fraction of a step accumulated since the last fixed step. To keep the loop from falling further and further behind,
it clamps long frames (`maxFrameDt`) and caps substeps (`maxSubSteps`); when it drops steps it keeps the fractional
remainder, so `alpha` does not jump back.

```ts
const loop = new EngineLoop({
  fixedStep: 1 / 60, // simulation step, s
  maxFrameDt: 0.1, // longer frames are clamped (tab switch)
  maxSubSteps: 5, // spiral-of-death guard
  onFixedUpdate(dt) {
    world.fixedUpdate(dt); // physics, AI, timers
  },
  onRender(dt, alpha, emaMs) {
    car.interpolate(alpha);
    boat.interpolate(alpha);
    world.renderUpdate(dt, alpha);
    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
});
loop.start();
```

`loop.step(nowMs)` advances one frame by hand, for deterministic tests and benchmarks.

`VehicleActor`, `BoatActor` and `CharacterActor` keep the pose from the start and the end of their latest fixed step.
`interpolate(alpha)` places the `group` between the two and updates `renderPosition` and `renderYaw`. Feed cameras
and render-rate effects from `renderPosition`/`renderYaw`, never from the simulation `position`. Otherwise a frame
that runs 0 or 2 steps judders. After a teleport, call `resetInterpolation()`:

```ts
car.position.set(10, 0, 10);
car.yaw = Math.PI / 2;
car.resetInterpolation(); // otherwise the jump is smeared across one rendered frame
```

Your own actors can use `InterpolatedPose`:

- `capturePrevious()` at the start of each fixed step.
- `commit(pos, quat, yaw)` at its end.
- `apply(object, alpha)` once per rendered frame.
- `snap()` after a teleport.

`lerpAngle` interpolates angles along the shortest arc.

### 3.3 `SceneManager`

`SceneManager<Ctx>` manages the game's scenes (states):

- **One scene is active at a time.** The old scene's `onExit` always runs before the new scene's `onEnter`.
- **A failing `onEnter` leaves no half-active scene.** The scene's own `onExit` runs, no scene is active, and the
  error is rethrown.
- **Re-entrant calls are queued.** `switchTo` or `back` called from inside a hook runs after the current transition
  finishes.

```ts
const scenes = new SceneManager<Ctx>(ctx);
const menu: GameScene<Ctx> = {
  id: 'menu',
  onEnter(c) { c.scene.background = new THREE.Color(0x101820); },
  onExit(c) { c.scene.background = null; },
};
const match: GameScene<Ctx> = {
  id: 'match',
  // Runs while 'menu' is still active; an abort means a newer transition superseded this one.
  async load(c, signal) {
    await c.assets.loadManifest('./assets/models/', ['arena', 'bot']);
    if (signal.aborted) return;
  },
  onEnter(c) { const arena = c.assets.clone('arena'); if (arena) c.scene.add(arena); },
  onFixedUpdate(dt) { void dt; },
  onExit() { /* remove what onEnter added */ },
};
scenes.register(menu).register(match);
scenes.switchTo('menu');
await scenes.transitionTo('match'); // resolves null if superseded; rejects (menu stays) if load() throws
scenes.back(); // history: back to 'menu'
```

Drive the active scene from the loop with `scenes.fixedUpdate(dt)` and `scenes.renderUpdate(dt, alpha)`.
`dispose()` exits the active scene and then calls every scene's optional `dispose(ctx)`.
