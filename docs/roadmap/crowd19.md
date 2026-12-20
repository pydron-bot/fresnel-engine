# 8.19 · Dynamic crowd navigation

[Visit the East Quay crossing](https://deeek.org/fresnel-engine/bay/index.html?stop=crowd). Tap **Close shortcut**. The striped barrier waits until the walkway between the planters is clear. Watch the walkers choose outer paths, pass each other and return from the opposite end. **Open shortcut** makes the direct path available again. The example creates four walkers on phones and six at the higher tier. Instanced body parts share geometry across the group.

## Add a local navigation area

```ts
import { CrowdNavigation } from 'fresnel-engine/urban';

const crowd = new CrowdNavigation({ minX: -5, maxX: 5, minZ: -3, maxZ: 3 }, 0.31);
const east = crowd.add({ x: -4, z: 0 }, { x: 4, z: 0 }, 1.2);
const west = crowd.add({ x: 4, z: 0 }, { x: -4, z: 0 }, 1.1);
const gate = { minX: -0.10, maxX: 0.10, minZ: -1, maxZ: 1 };
let closing = true;

function frame(dt: number) {
  if (closing && crowd.setObstacles([gate])) closing = false;
  crowd.update(dt);
  for (const person of [east, west]) {
    const { x, z, vx, vz, status, avoiding } = person;
    // Place the character at (x, groundHeight, z).
    // Blend idle and walk with Math.hypot(vx, vz), in metres per second.
    // When moving, face Math.atan2(vx, vz).
  }
}
```

- Bounds and obstacle coordinates use metres in the same XZ frame. All walkers share a radius. Give them separate goals with room to pass. Speed must be positive and at most 3 m/s.
- `setObstacles` replaces the complete obstacle list and replans active paths. Call it when the layout changes. If an obstacle would cover a walker, the method returns false and preserves the old layout and paths. Keep a pending closure cancellable. Retry when space opens. Use `setObstacles([])` to clear the layout.
- `route(start, goal)` returns a new list of waypoints ending at the goal, or null when the layout blocks the path. Walkers with no path wait in `blocked`. A layout change retries them. Use `retarget(walker, goal)` for a new destination. Arrived walkers occupy their space until they move again.
- Read `arrivals` for completed journeys and `reroutes` for replans, including unsuccessful ones. `walker.avoiding` indicates that the last tick selected an alternate heading or waited for space.

## Constraints and verification

The planner expands each rectangle by the radius, then connects visible corners with clearance-checked segments. It uses bounded Dijkstra search over at most 130 nodes per route, including start, goal and four corners per obstacle. A spatial hash supplies neighbors for local steering. Each walker predicts closest approach over 0.85 seconds and reserves a collision-free segment for the current simulation tick. Insertion order breaks ties. The fixed step is 1/60 s. A single update accepts at most 0.25 s.

Use small, level areas with up to 32 axis-aligned obstacles. Corners include a 1 cm routing margin. This conservative clearance can reject tight turns. Narrow opposing flows can still stall. The system does not guarantee progress through a single-file passage or model stairs, physical contact forces or vertical separation.

Run `npm test -- tests/crowdNavigation.test.ts` for head-on passing, 30/60/144 Hz consistency, narrow portals, occupied closures, rerouting, reopening and both Bay tiers. See the [planner](../../src/ai/crowdNavigation.ts) and the [animated crossing](../../examples/bay/crowd.ts).
