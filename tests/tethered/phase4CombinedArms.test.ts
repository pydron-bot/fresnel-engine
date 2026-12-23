import { describe, expect, it } from 'vitest';
import {
  attackableSectors,
  createCampaign,
  FRONTIER_SECTORS,
  isFrontline,
  recordSectorResult,
  sectorCounts,
} from '../../examples/tethered/src/sim/campaign.ts';
import { MAPS, type GameMap } from '../../examples/tethered/src/sim/map.ts';
import { Role } from '../../examples/tethered/src/sim/roles.ts';
import { SCRAP_COSTS, SCRAP_RULES, squadNameOf } from '../../examples/tethered/src/sim/squad.ts';
import { VEHICLES } from '../../examples/tethered/src/sim/vehicles.ts';
import { W } from '../../examples/tethered/src/sim/weapons.ts';
import { idleInput, World, type GameEvent, type Input } from '../../examples/tethered/src/sim/world.ts';
import { flatMap } from './flatmap.ts';

function arena(vehicles: GameMap['vehicles'] = []): GameMap {
  return { ...flatMap(), vehicles };
}

function stepAll(w: World, inputs: Partial<Input>[], secs = 1 / 60): GameEvent[] {
  const out: GameEvent[] = [];
  const ticks = Math.max(1, Math.round(secs * 60));
  for (let i = 0; i < ticks; i++) {
    w.step(w.players.map((p, idx) => ({ ...idleInput(p.yaw, p.pitch), ...(inputs[idx] ?? {}) })));
    out.push(...w.events);
  }
  return out;
}

describe('Phase 4: Combined-Arms, Squads & Macro-War', () => {
  it('Tailings Basin stages Anvil MBT and Kestrel VTOL for both factions', () => {
    const w = new World(MAPS.basin(), { seed: 1 });
    expect(w.vehicles.filter((v) => v.kind === 'tank').map((v) => v.team).sort()).toEqual([0, 1]);
    expect(w.vehicles.filter((v) => v.kind === 'kestrel').map((v) => v.team).sort()).toEqual([0, 1]);
  });

  it('Anvil MBT enforces directional armor (front < side < rear) and fires 120mm shells', () => {
    const w = new World(arena([{ kind: 'tank', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }]), { seed: 2 });
    const driver = w.addPlayer('Driver', 0, false);
    const enemy = w.addPlayer('Enemy', 1, false);
    const tank = w.vehicles[0];
    // Front hit (-z is forward at yaw=0)
    const h0 = tank.health;
    w.damageVehicle(tank, 200, enemy, false, { x: 0, y: 1, z: -15 });
    const frontDmg = h0 - tank.health;
    // Side hit
    const h1 = tank.health;
    w.damageVehicle(tank, 200, enemy, false, { x: 15, y: 1, z: 0 });
    const sideDmg = h1 - tank.health;
    // Rear hit (+z)
    const h2 = tank.health;
    w.damageVehicle(tank, 200, enemy, false, { x: 0, y: 1, z: 15 });
    const rearDmg = h2 - tank.health;
    expect(frontDmg).toBeLessThan(sideDmg);
    expect(sideDmg).toBeLessThan(rearDmg);
    expect(frontDmg / sideDmg).toBeCloseTo(0.5, 2);
    expect(rearDmg / sideDmg).toBeCloseTo(1.85, 2);

    // Driver fires 120mm main cannon ('shell' projectile).
    driver.pos = { x: 0, y: 0, z: 2.2 };
    driver.yaw = 0;
    stepAll(w, [{ use: true, yaw: 0 }]);
    expect(driver.vehicle).toBe(tank.id);
    stepAll(w, [{ fire: true, yaw: 0 }]);
    expect(w.projectiles.some((pr) => pr.kind === 'shell')).toBe(true);
  });

  it('Kestrel VTOL climbs with Space, auto-hovers, clamps ceiling, and detonates Hydra flak nearby', () => {
    const w = new World(arena([{ kind: 'kestrel', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }]), { seed: 3 });
    const pilot = w.addPlayer('Pilot', 0, false);
    const aa = w.addPlayer('AA', 1, false);
    const k = w.vehicles[0];
    pilot.pos = { x: 0, y: 0, z: 2.0 };
    stepAll(w, [{ use: true, yaw: 0 }]);
    expect(pilot.vehicle).toBe(k.id);
    // Climb up for 1.5s.
    stepAll(w, [{ jump: true, yaw: 0 }], 1.5);
    expect(k.pos.y).toBeGreaterThan(6);
    const hoverY = k.pos.y;
    // Release Space: auto-hover keeps it aloft smoothly.
    stepAll(w, [{ yaw: 0 }], 0.8);
    expect(Math.abs(k.pos.y - hoverY)).toBeLessThan(2.5);
    // Ceiling clamp.
    stepAll(w, [{ jump: true, yaw: 0 }], 5);
    expect(k.pos.y).toBeLessThanOrEqual((VEHICLES.kestrel.maxAlt ?? 26) + 0.1);
    // Proximity flak: enemy Hydra rocket passing within 3.2m of airborne Kestrel detonates.
    const hpBefore = k.health;
    aa.pos = { x: 18, y: k.pos.y, z: 0 };
    w.projectiles.push({
      id: 9999,
      kind: 'rocket',
      owner: aa.id,
      team: 1,
      pos: { x: k.pos.x + 2.5, y: k.pos.y + 1, z: k.pos.z },
      prev: { x: k.pos.x + 3.0, y: k.pos.y + 1, z: k.pos.z },
      vel: { x: -40, y: 0, z: 0 },
      age: 0.1,
      dead: false,
      fuse: 0,
      alt: false,
    });
    const ev = stepAll(w, [{ yaw: 0 }, { yaw: 0 }], 0.1);
    expect(ev.some((e) => e.type === 'explode' && e.kind === 'rocket')).toBe(true);
    expect(k.health).toBeLessThan(hpBefore);
    // Empty Kestrel lands softly instead of crashing fatally.
    stepAll(w, [{ use: true, yaw: 0 }]);
    expect(pilot.vehicle).toBe(-1);
    stepAll(w, [{ yaw: 0 }], 6);
    expect(k.onGround).toBe(true);
    expect(k.dead).toBe(false);
  });

  it('Engineer repair beam heals friendly vehicles and grants Scrap', () => {
    const w = new World(arena([{ kind: 'apc', team: 0, pos: { x: 0, y: 0, z: -4 }, yaw: 0 }]), { seed: 4, roles: true });
    const eng = w.addPlayer('Eng', 0, false, Role.Engineer);
    const apc = w.vehicles[0];
    apc.health = VEHICLES.apc.health - 220;
    eng.pos = { x: 0, y: 0, z: 0.5 };
    eng.yaw = 0; // looking at -z towards the APC
    eng.scrap = 100;
    const h0 = apc.health;
    stepAll(w, [{ repair: true, yaw: 0 }], 2.0);
    expect(apc.health).toBeGreaterThan(h0 + 100);
    expect(eng.scrap).toBeGreaterThan(100 + SCRAP_RULES.repairPer100 - 1);
    expect(eng.repairing).not.toBeNull();
  });

  it('supports spawn beacons, orbital drop-pod insertion, pings, quick-chat, and Scrap vehicle call-ins', () => {
    const w = new World(arena(), { seed: 5 });
    const a = w.addPlayer('Alpha1', 0, false);
    const b = w.addPlayer('Bravo1', 1, false);
    expect(squadNameOf(a)).toBe('ALPHA');
    a.pos = { x: 0, y: 0, z: 0 };
    a.yaw = 0;
    b.pos = { x: 0, y: 0, z: -12 };
    b.yaw = Math.PI;
    // Ping spots enemy and awards Scrap.
    const scrap0 = a.scrap;
    const evPing = stepAll(w, [{ ping: true, yaw: 0, pitch: 0 }]);
    expect(evPing.some((e) => e.type === 'ping' && e.ping.kind === 'enemy')).toBe(true);
    expect(a.scrap).toBeGreaterThanOrEqual(scrap0 + SCRAP_RULES.spot);
    // Quick-chat dispatches radio + ping.
    const evQc = stepAll(w, [{ quickChat: 0, yaw: 0 }]);
    expect(evQc.some((e) => e.type === 'radio' && e.p === a.id)).toBe(true);
    // Deploy spawn beacon and verify enemy can destroy it.
    const evB = stepAll(w, [{ beacon: true, yaw: 0 }]);
    expect(evB.some((e) => e.type === 'beacon' && e.what === 'deploy')).toBe(true);
    expect(w.beacons.length).toBe(1);
    w.damageBeacon(w.beacons[0], 200, b);
    stepAll(w, [{ yaw: 0 }]);
    expect(w.beacons.length).toBe(0);
    // Vehicle call-in spends Scrap and sets pad = -1.
    a.scrap = 200;
    const evCall = stepAll(w, [{ callVehicle: 'tank', yaw: 0 }]);
    expect(evCall.some((e) => e.type === 'vehicleCall' && e.kind === 'tank')).toBe(true);
    expect(a.scrap).toBeLessThan(200 - SCRAP_COSTS.tank + 1);
    expect(w.vehicles.some((v) => v.kind === 'tank' && v.pad === -1)).toBe(true);
    // Orbital drop pod: invulnerable while falling, shockwave & enemy damage on impact.
    a.spawnTarget = 'drop';
    a.dropPos = { x: 10, y: 0, z: 0 };
    b.pos = { x: 10.5, y: 0, z: 0 };
    a.alive = false;
    a.respawnAt = w.time;
    stepAll(w, [{ yaw: 0 }], 0.05);
    expect(a.dropPodT).toBeGreaterThan(0);
    expect(a.pos.y).toBeGreaterThan(25);
    const hpDrop = a.health;
    w.damage(a, 80, b, 'carbine', false);
    expect(a.health).toBe(hpDrop); // invulnerable during descent
    const bHp = b.health;
    const landEv = stepAll(w, [{ yaw: 0 }], 1.8);
    expect(landEv.some((e) => e.type === 'dropPod' && e.phase === 'land')).toBe(true);
    expect(a.dropPodT).toBe(0);
    expect(b.health).toBeLessThan(bHp);
    // Ensure W constant used cleanly.
    expect(W.Rail).toBeGreaterThanOrEqual(0);
  });

  it('Cassius Frontier lattice war connects all 8 sectors, flips ownership, and triggers theater victory', () => {
    expect(FRONTIER_SECTORS.length).toBe(8);
    const c0 = createCampaign();
    expect(sectorCounts(c0)).toEqual([4, 4]);
    expect(isFrontline(c0, 'basin')).toBe(true);
    expect(isFrontline(c0, 'terminal')).toBe(false);
    expect(attackableSectors(c0, 0).map((s) => s.id)).toContain('smelter');

    // Push Local 9 all the way to Deepcut HQ.
    let s = c0;
    s = recordSectorResult(s, 'smelter', 0, 1).state;
    s = recordSectorResult(s, 'rift', 0, 2).state;
    s = recordSectorResult(s, 'nightfall', 0, 3).state;
    const fin = recordSectorResult(s, 'deepcut', 0, 4);
    expect(fin.theaterWinner).toBe(0);
    expect(fin.state.cycle).toBe(2);
    expect(fin.state.lastTheaterWinner).toBe(0);
  });
});
