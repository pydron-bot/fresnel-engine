# Tap a 3D object

Try the three.js example in a smaller window. The centre of the picture is the centre of the canvas, which can differ from the centre of the page.

## Aim through the right pixel

Here `renderer`, `scene` and `camera` are the ones drawing the game. Use CSS pixels for both the event and the rectangle. This example logs a hit for each release.

```ts with=scene
import { Raycaster, Vector2 } from 'three/webgpu';

const ray = new Raycaster();
const point = new Vector2();
const canvas = renderer.domElement;
function pick(event: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return;
  point.set(2 * (event.clientX - r.left) / r.width - 1,
    1 - 2 * (event.clientY - r.top) / r.height);
  ray.setFromCamera(point, camera);
  return ray.intersectObjects(scene.children, true)[0];
}
canvas.addEventListener('pointerup', e => console.log(pick(e)?.point));
```

The vertical axis is reversed. Multiplying by the device pixel ratio a second time moves the hit away from the finger.

## Decide what a tap means

In a game that orbits, remember the start position and pointer ID. Reject drags, a second finger and cancelled contacts. Pick on release only after those checks. Leave buttons outside the picking surface.

Raycasting all triangles of a city for each move is expensive. Keep a short list of simple pick meshes. Include walls if they should block the pick. Resolve the child mesh back to the game entity before changing state.
