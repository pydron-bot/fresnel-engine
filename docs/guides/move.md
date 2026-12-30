# Move something over time

Use Frame Lab to compare normal time with slow motion. A door that moves the same distance on each rendered frame will finish sooner on a faster screen.

## Keep the start and the destination

This example creates a door in your `scene`. Call `advance` with elapsed simulation seconds. The smooth curve starts and finishes at rest.

```ts with=scene
const door = new THREE.Mesh(
  new THREE.BoxGeometry(1, 2, 0.1),
  new THREE.MeshStandardMaterial(),
);
scene.add(door);
door.position.y = 1;
let t = 0;

function advance(seconds: number, opening: boolean) {
  const delta = (opening ? 1 : -1) * seconds / 0.8;
  t = Math.max(0, Math.min(1, t + delta));
  door.position.x = 1.15 * t * t * (3 - 2 * t);
}
```

Set `opening` to false halfway through. The next step should move back from the current position without a jump. Save `t` and the requested direction to resume.

## Choose the clock

Pause by passing zero or by stopping the simulation. A menu animation may use elapsed display time instead. For a moving collider update its position in fixed steps. Keep the previous pose and interpolate the picture as described in [How a frame is made](frame.md).

The curve gives position, not collision response. A fast door can pass through a body between steps. Use a sweep or a physics constraint where contact matters.
