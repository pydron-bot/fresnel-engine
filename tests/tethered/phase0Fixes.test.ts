import { describe, expect, it } from 'vitest';
import { Bot, COMPANY_NAMES, makeProfile, TeamBoard, UNION_NAMES } from '../../examples/tethered/src/sim/bot.ts';
import { buildNav } from '../../examples/tethered/src/sim/nav.ts';
import { mapToTS } from '../../examples/tethered/src/editor/codegen.ts';
import { WEAPON_LABELS } from '../../examples/tethered/src/lab/aggregate.ts';
import { weaponLabel } from '../../examples/tethered/src/client/callouts.ts';
import { MAP_META, makeMap } from '../../examples/tethered/src/sim/map.ts';
import { KILL_WEAPONS } from '../../examples/tethered/src/sim/report.ts';
import { Rng } from '../../examples/tethered/src/sim/rng.ts';
import { TUNABLES } from '../../examples/tethered/src/sim/tuning.ts';
import { World } from '../../examples/tethered/src/sim/world.ts';

describe('TETHER Phase 0 fixes', () => {
  it('provides at least 16 unique bot callsigns per team', () => {
    expect(new Set(UNION_NAMES).size).toBeGreaterThanOrEqual(16);
    expect(new Set(COMPANY_NAMES).size).toBeGreaterThanOrEqual(16);
  });

  it('registers duplex, roles, vehicles, kill labels, and relay MAP_META', () => {
    const paths = new Set(TUNABLES.map((t) => t.path));
    expect(paths.has('duplex.damage')).toBe(true);
    expect(paths.has('roles.bulwark.shield')).toBe(true);
    expect(paths.has('vehicles.apc.health')).toBe(true);
    expect(KILL_WEAPONS).toContain('apcgun');
    for (const k of ['sentry', 'turret', 'roadkill', 'wreck', 'apcgun']) {
      expect(WEAPON_LABELS[k]).toBeTruthy();
      expect(weaponLabel(k)).not.toBe(k);
    }
    expect(MAP_META.nightfall.relay).toBe(true);
    expect(MAP_META.rift.relay).toBe(true);
  });

  it('preserves terrain when exporting maps to TypeScript', () => {
    const ts = mapToTS(makeMap('basin'), 'basin');
    expect(ts).toContain(', terrain: ');
  });

  it('stops vehicle riders from scooping pickups', () => {
    const map = makeMap('rift');
    const idx = map.pickups.findIndex((pk) => pk.kind === 'health');
    const pk = map.pickups[idx];
    const w = new World(map);
    const p = w.addPlayer('Driver', 0, false);
    const v = w.vehicles[0];
    p.health = 40;
    p.vehicle = v.id;
    p.seat = 0;
    v.driver = p.id;
    v.team = p.team;
    v.pos = { x: pk.pos.x, y: pk.pos.y, z: pk.pos.z };
    p.pos = { x: pk.pos.x, y: pk.pos.y, z: pk.pos.z };
    w.step([]);
    expect(w.pickups[idx].available).toBe(true);
    expect(p.health).toBe(40);
  });

  it('aims bots toward an empty deployed enemy Bastion in view', () => {
    const map = makeMap('rift');
    const w = new World(map);
    const nav = buildNav(map);
    const p = w.addPlayer('Scout', 0, true);
    const v = w.vehicles.find((vh) => vh.kind === 'apc')!;
    v.team = 1;
    v.deployed = true;
    v.pos = { x: 0, y: 0, z: 0 };
    p.pos = { x: -16, y: 0, z: 0 };
    p.yaw = -Math.PI / 2;
    const b = new Bot(w, nav, new TeamBoard(), p.id, makeProfile('Scout', 'hard', new Rng(1)), 1);
    const startYaw = p.yaw;
    let turned = false;
    // Slight lateral offset forces aim() to turn toward vehAim.
    v.pos = { x: 0, y: 0, z: 4 };
    for (let i = 0; i < 30; i++) {
      const inp = b.think(1 / 60);
      if (Math.abs(inp.yaw - startYaw) > 0.08) turned = true;
      w.step([inp]);
    }
    expect(turned).toBe(true);
  });
});
