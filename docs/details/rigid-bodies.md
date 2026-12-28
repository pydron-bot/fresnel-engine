# Rigid bodies and joints · integration notes

[Current guide](../roadmap/physics-world.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 5.5 `PhysicsWorld`: rigid bodies in 3D

`createPhysicsWorld` (`fresnel-engine/experimental`) simulates boxes, spheres, capsules, convex hulls, height fields and
meshes, with joints, casts, sensors, water and a walking character. It keeps `CollisionWorld` company, it doesn't replace
it: use this one for things that tumble, stack, hang or float.

```ts
const world = createPhysicsWorld({ water: { heightAt: (x, _z, time) => 0.3 * Math.sin(x + time) - 2 } });
world.addBody({ kind: 'static', shape: { kind: 'box', size: [40, 1, 40] }, position: [0, -0.5, 0] });
const crate = world.addBody({ shape: { kind: 'box', size: [1, 1, 1] }, position: [0, 4, 0], hitImpulse: 200 });
const walker = world.addCharacter({ position: [3, 0, 0] });
world.on('hit', (e) => console.info('hit with', e.impulse, 'N·s'));

// every frame:
walker.walk(stick.x * 4, stick.y * 4);
world.step(dt);
world.pose(crate, mesh.position, mesh.quaternion);
```

The same calls run on Rapier with `await createRapierWorld(import('@dimforge/rapier3d-deterministic-compat'))`.
[Physics world](../roadmap/physics-world.md) compares the two and says when to pick which.

To break a crate, a pane or a statue into its own pieces where it is hit, see [Things that break](../roadmap/fracture.md).

For an animal with fur that bends under a finger, blows in the wind and gets wet, see [Fur](../roadmap/fur.md).
