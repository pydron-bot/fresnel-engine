# Walls, rays and triggers · integration notes

[Current guide](../guides/walls-rays-triggers.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 5.1 `CollisionWorld`

`CollisionWorld` is a 2D spatial hash of boxes, circles and oriented boxes. Each collider has a height
(`height`, `baseY`). It provides:

- **Movement:** wall-sliding circle resolution, and a swept variant against tunnelling.
- **Raycasts:** a 2D ray against footprints, and a 3D ray that respects collider heights.

```ts
const collision = new CollisionWorld(16); // cell size, m
collision.addBoxCenter('wall-1', 10, 0, 6, 2, 'wall', 1.2, 0); // id, cx, cz, width, depth, tag, height, baseY
collision.addCircle('pillar-1', -8, 4, 1.2, 'pillar', 5, 0);
collision.addOrientedBox('car-1', 3, 3, 2, 4.4, 0.6, 'vehicle', 1.5, 0);

const res = collision.resolveCircle(px, pz, 0.55); // wall sliding
const swept = collision.resolveSweptCircle(px, pz, res.x + 3, res.z, 0.55); // no tunnelling
const hit = collision.raycast(swept.x, swept.z, dirX, dirZ, 45);
if (hit) console.info(hit.dist, hit.normalX, hit.normalZ, hit.hitTag);
const hit3 = collision.raycast3D(px, 1.6, pz, dirX, -0.1, dirZ, 60, ['wall', 'vehicle']); // respects heights
```

Every query takes an optional `tags` filter and an optional `out` object, so it need not allocate.
`blocks(ax, ay, az, bx, by, bz, tags?, minHeight?)` only says whether anything stands on the line between two points, and
makes no objects: for sight and sound tested every frame. `minHeight` leaves out low things such as rails.

**Vertical extent.** A collider registered with `baseY` spans `[baseY, baseY + height]`, so `raycast3D` and
`resolveHitscan` pass over a 1.2 m wall like the one above. A collider registered without `baseY` keeps the legacy
window `[-2, max(12, height)]` (`LEGACY_COLLIDER_MIN_Y` / `LEGACY_COLLIDER_MAX_Y`) and blocks every shot below 12 m.
Pass `baseY` for low cover.

A ray that starts inside a collider hits at `dist = 0`.
