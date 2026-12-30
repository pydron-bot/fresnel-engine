# Weapons and health

Watch an exchange in TETHER. Separate the event that changed a player's health from the sparks and the number on the display.

## Resolve the hit first

Keep weapon and role data in the game. A `WeaponSpec` describes the weapon. A hit scan needs an origin, aim, maximum range and a collision query. Compare the nearest wall with the nearest valid target before awarding damage. A projectile needs a swept test between its old and new positions.

```ts
import { PlayerHealth } from 'fresnel-engine/combat';

const player = new PlayerHealth();
player.addArmour(25);
function applyHit(amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return;
  player.hurt(amount);
  console.log(player.health);
}
applyHit(30);
player.step(1 / 60);
```

## Use one owner

The health model absorbs damage with armour before health. Call `step` on each fixed tick for recovery. Route a hit on a vehicle to its own damage model. A visual mesh and a collision shape can describe the same target. Deduplicate by the target and hit event before applying damage.

In a network game apply the confirmed hit once on the authority. The local player can see the flash immediately. Keep expensive ray queries bounded by range and candidate count. A cosmetic effect has no authority over the result.
