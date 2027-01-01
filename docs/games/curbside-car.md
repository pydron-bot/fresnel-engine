# Add a car to Curbside

[Open Curbside](../../examples/curbside-city/index.html)

This is a source change. Placing an existing car in [a town](make-a-town.md) is a smaller job. Dropping a model on a street does not give it wheels, handling or a seat.

Use a small delivery car called `courier` as an example. Make changes in a development copy. Keep `compact` available throughout so you can compare them.

## Register the key

1. In [economy.ts](../../examples/curbside-city/economy.ts), extend `VehicleArchetype`. Give the new key a name in `CAR_NAMES` and a value in `EXPORT_BASE`. Keep old keys stable so saved cars still resolve.
2. In [vehicles.ts](../../examples/curbside-city/vehicles.ts), copy the compact entry of `ORIGINAL_SPECS` to the new key. Set `maxSpeed` to 27. Add entries in `VEHICLE_BODIES`, `VEHICLE_HEALTH` and `LABELS`. Keep a compact footprint only if the two cars are the same size.
3. Leave the derived lists alone. `ALL_VEHICLE_ARCHETYPES` follows the keys of the handling table. The display values in `VEHICLE_ARCHETYPE_SPECS` follow the rest. A delivery car needs no police classification. A long truck would also need a measured pivot in `REAR_AXLES`.
4. Give the engine a matching profile in [engineProfiles.ts](../../examples/curbside-city/engineProfiles.ts). In [carFx.ts](../../examples/curbside-city/carFx.ts), set `WHEELS` from the model. Use metres behind the root for the rear axle and half the track width for the lateral offset.

## Make the model usable in traffic

[The fleet loader](../../examples/curbside-city/coachwork.ts) checks every key for both a model root and geometry suitable for drawing traffic in batches. Missing either can send the entire fleet back to the older file. Keep the key in both `coachwork.glb` and the fallback `vehicles.glb`. Match the compact’s model axes and wheel hierarchy. Check [the loader](../../src/assets/vehicleGlb.ts) before naming the parts.

Choose where the car appears. A key in a list of specifications does not place it in traffic. Start with one parked car in a test town. Try entering, reversing, turning against a kerb and getting out on both sides. Watch a second copy in traffic. Look for rotating wheels, marks under the rear tyres and a door clear of the pavement. Check a trip to another town before adding it to more spawn lists.

## Check the first number independently

From the repository root run the following checks.

```sh
node_modules/.bin/vite-node scripts/docs/check-catalogs.mjs
npm run typecheck
npm test -- tests/vehiclePhysics1to1.test.ts tests/curbsideCoachwork.test.ts
```

The [catalogue exercise](../../scripts/docs/check-catalogs.mjs) makes a temporary variant in memory. After 40 simulated seconds at full throttle, the compact reached 30.00 m/s and the variant 27.00 m/s, rounded. This measures straight driving only. The exercise ships no new car or model. A new fleet mesh costs download space and GPU memory. Check the full fleet on a phone before adopting it.
