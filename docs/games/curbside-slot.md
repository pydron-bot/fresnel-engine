# Add a weapon slot to Curbside

[Open Curbside](../../examples/curbside-city/index.html)

This exercise uses a second game item with the existing pistol art and a smaller inventory. Call it **Pocket**. You can check the catalogue separately from the art and the HUD. The game has no Studio panel for creating inventory slots.

## Keep the old order

1. In [weapons.ts](../../examples/curbside-city/weapons.ts), extend `WeaponId` with `pocket`. Append a copy of the pistol row to `WEAPON_SPECS`. Give the copy its new ID, label and short label. Leave the original pistol in slot 1. The initial selection and [the recorded scenarios](../../examples/curbside-city/bench.ts) use numeric slots.
2. Keep the same mode, model name, aiming and shooting clips. For the trial choose 12 for `startAmmo`, 6 for `pickupAmmo` and 36 for `maxAmmo`. Set `driveBy` to false. That option controls eligibility when cycling equipment from a car.
3. Look up the new ID in `WEAPON_MAP`. The map is built from the list. A duplicate key can leave two entries on screen and only one reachable by name.
4. Check the caller in [game.ts](../../examples/curbside-city/game.ts). The general ammo box visits the equipment list. A dedicated pickup also needs a `PickupKind`, a `PICKUP_GLB_NAMES` entry and placement. An NPC drop has its own shorter list. Adding a row does not add a new drop.
5. Check the item on foot, in a car, after an ammo box and after a road crossing. `carry` records the held ID and ammunition by key. `carryOn` restores known amounts within their limits. Check an older save that contains no such key.

## Keep the trial small

The [catalogue exercise](../../scripts/docs/check-catalogs.mjs) checks a temporary row, key uniqueness, the original starting slot, model reuse and the driving filter. It leaves the game unchanged.

```sh
node_modules/.bin/vite-node scripts/docs/check-catalogs.mjs
npm run typecheck
npm test -- tests/fpTracerStart6101.test.ts tests/curbsideFxRagdoll690.test.ts
```

Reusing the model costs no extra model download. A new model has to work in the hand and in first person. Check both views and the HUD on a narrow screen. A new mode needs game logic too. A new label alone cannot create one.
