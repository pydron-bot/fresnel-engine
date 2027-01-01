// vite-node scripts/docs/check-catalogs.mjs. The two variants are local to this check.
import assert from 'node:assert/strict';
import { createVehicleState, forwardSpeed, stepVehicle } from '../../src/kits/vehicles/index.ts';
import {
  ALL_VEHICLE_ARCHETYPES,
  VEHICLE_SPECS,
  VEHICLE_HEALTH,
  VEHICLE_BODIES,
  VEHICLE_ARCHETYPE_SPECS,
} from '../../examples/curbside-city/vehicles.ts';
import { WHEELS } from '../../examples/curbside-city/carFx.ts';
import { ENGINE_PROFILES } from '../../examples/curbside-city/engineProfiles.ts';
import { CAR_NAMES, EXPORT_BASE } from '../../examples/curbside-city/economy.ts';
import { WEAPON_MAP, WEAPON_SPECS } from '../../examples/curbside-city/weapons.ts';

for (const id of ALL_VEHICLE_ARCHETYPES)
  for (const table of [
    VEHICLE_HEALTH,
    VEHICLE_BODIES,
    VEHICLE_ARCHETYPE_SPECS,
    WHEELS,
    ENGINE_PROFILES,
    CAR_NAMES,
    EXPORT_BASE,
  ])
    assert.ok(Object.hasOwn(table, id), id);
const fleet = { ...VEHICLE_SPECS, courier: VEHICLE_SPECS.courier ?? { ...VEHICLE_SPECS.compact, maxSpeed: 27 } };
assert.equal(Object.keys(fleet).length, ALL_VEHICLE_ARCHETYPES.length + Number(!VEHICLE_SPECS.courier));
for (const spec of [fleet.compact, fleet.courier]) {
  const state = createVehicleState(0, 0, 0);
  for (let i = 0; i < 40 * 60; i++) stepVehicle(state, { throttle: 1, steer: 0, handbrake: false }, spec, 1 / 60);
  console.log('Top speed target, observed', spec.maxSpeed, forwardSpeed(state));
  assert.ok(Math.abs(forwardSpeed(state) - spec.maxSpeed) < 0.1);
}
const pistol = WEAPON_MAP.get('pistol');
assert.equal(pistol.mode, 'gun');
const pocket = WEAPON_MAP.get('pocket') ?? {
  ...pistol,
  id: 'pocket',
  label: 'Pocket',
  shortLabel: 'POCKET',
  driveBy: false,
  startAmmo: 12,
  pickupAmmo: 6,
  maxAmmo: 36,
};
const list = WEAPON_MAP.has('pocket') ? WEAPON_SPECS : [...WEAPON_SPECS, pocket];
const index = new Map(list.map((w) => [w.id, w]));
assert.equal(index.size, list.length);
assert.equal(list[1], pistol);
assert.equal(index.get('pocket').glbName, pistol.glbName);
assert.ok(!list.filter((w) => w.driveBy).includes(pocket));
console.log(ALL_VEHICLE_ARCHETYPES.length, 'vehicles checked,', WEAPON_SPECS.length, 'weapons plus pocket');
