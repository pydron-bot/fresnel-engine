# Weapons and health · integration notes

[Current guide](../guides/combat.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 5.4 Combat

> **7.0 Split Note:** Combat helpers (`weapons`, `playerHealth`, `shieldDome`) moved to **`fresnel-engine/combat`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

`src/combat/weapons.ts` provides the data shapes `WeaponSpec` and `RoleSpec`, and the two resolvers. Weapon tables
belong to your game: Tethered's 8 weapons and 4 roles are in
[`examples/tether-arena/arsenal.ts`](../../examples/tether-arena/arsenal.ts).

```ts
const shot = resolveHitscan(shooter.x, shooter.y + 1.5, shooter.z, 0, 0, 1, 80, shooter.id, shooter.team, targets, collision);
if (shot.hitKind === 'target') console.info('hit', shot.targetId, shot.dist);

const p: BallisticProjectile = {
  ownerId: shooter.id, team: shooter.team, weapon: rocket,
  x: shooter.x, y: shooter.y + 1.5, z: shooter.z, vx: 0, vy: 2, vz: rocket.speed,
  life: 4, bouncesLeft: rocket.bounces, exploded: false,
};
// Swept against targets and walls; splash damage needs line of sight. Returns hits when it explodes.
const splash = stepProjectile(p, dt, heightAt, targets, collision);
for (const h of splash ?? []) console.info(h.targetId, h.damage);
```

Hitscan respects collider heights for colliders that have a `baseY` (§5.1). Rockets are swept, so they cannot
tunnel through walls.
