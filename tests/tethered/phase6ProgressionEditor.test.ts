import { describe, expect, it, vi } from 'vitest';
import {
  advanceOrders,
  CERTIFICATIONS,
  certPointsFromXp,
  claimDailyOrder,
  dailyOrders,
  freshOrderProgress,
  masteryRank,
  topEntry,
} from '../../examples/tethered/src/sim/progression.ts';
import { Career, readBook } from '../../examples/tethered/src/client/career.ts';
import {
  defaultKeybinds,
  paletteById,
  prettyKey,
  sanitizeCrosshair,
  sanitizeKeybinds,
} from '../../examples/tethered/src/client/prefs.ts';
import { FirstSortieGuide } from '../../examples/tethered/src/client/firstSortie.ts';
import {
  addRelay,
  addShutter,
  addVehiclePad,
  ensureTerrain,
  loadRotation,
  removeRelay,
  removeShutter,
  removeVehiclePad,
  sculptTerrain,
  toggleRotation,
} from '../../examples/tethered/src/editor/authoredTools.ts';
import { blankMap, buildMap, docFromMap } from '../../examples/tethered/src/editor/doc.ts';
import { mapToTS } from '../../examples/tethered/src/editor/codegen.ts';
import { computeBottlenecks, navChecks } from '../../examples/tethered/src/editor/validate.ts';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import type { NavGraph } from '../../examples/tethered/src/sim/nav.ts';
import { box } from '../../examples/tethered/src/sim/math.ts';
import type { GameEvent, Player } from '../../examples/tethered/src/sim/world.ts';

function memStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

describe('Phase 6 — progression & career', () => {
  it('computes cert points, mastery ranks, and deterministic daily orders', () => {
    expect(certPointsFromXp(0, 0)).toBe(0);
    expect(certPointsFromXp(600, 1)).toBe(1);
    expect(certPointsFromXp(200, 5)).toBe(0);
    expect(CERTIFICATIONS.length).toBeGreaterThanOrEqual(4);
    expect(CERTIFICATIONS.every((c) => c.cost >= 1 && c.blurb.length > 0)).toBe(true);

    const a = dailyOrders('2026-12-23');
    const b = dailyOrders('2026-12-23');
    expect(a).toEqual(b);
    expect(a).toHaveLength(3);

    expect(masteryRank(0).tier).toBe('Unranked');
    expect(masteryRank(1).tier).toBe('Recruit');
    expect(masteryRank(15).tier).toBe('Qualified');
    expect(masteryRank(40).tier).toBe('Veteran');
    expect(masteryRank(100).tier).toBe('Master');
    expect(topEntry({ Carbine: 3, Rail: 12 })).toEqual({ key: 'Rail', count: 12 });
    expect(topEntry({})).toBeNull();
  });

  it('advances daily orders and guards against double-claiming rewards', () => {
    const dateKey = '2026-12-23';
    const orders = dailyOrders(dateKey);
    const p0 = freshOrderProgress(dateKey);
    const firstOrd = orders[0];

    const step1 = advanceOrders(p0, { [firstOrd.kind]: firstOrd.target }, dateKey);
    expect(step1.completed).toContain(firstOrd.label);
    expect(step1.bonusXp).toBe(firstOrd.rewardXp);
    expect(step1.bonusCp).toBe(firstOrd.rewardCp);

    const step2 = advanceOrders(step1.progress, { [firstOrd.kind]: 5 }, dateKey);
    expect(step2.completed).not.toContain(firstOrd.label);
    expect(step2.bonusXp).toBe(0);
    expect(step2.bonusCp).toBe(0);

    // Non-autoClaim mode lets the player claim once via claimDailyOrder.
    const pending = advanceOrders(p0, { [firstOrd.kind]: firstOrd.target }, dateKey, false);
    expect(pending.bonusXp).toBe(0);
    expect(pending.completed).toContain(firstOrd.label);
    const claimed = claimDailyOrder(pending.progress, firstOrd.id, dateKey);
    expect(claimed?.rewardXp).toBe(firstOrd.rewardXp);
    expect(claimed?.rewardCp).toBe(firstOrd.rewardCp);
    expect(claimDailyOrder(claimed!.progress, firstOrd.id, dateKey)).toBeNull();
  });

  it('reads legacy v1 career books cleanly and supports identity + cert unlocks', () => {
    const legacy = JSON.stringify({
      xp: 750,
      sorties: 4,
      wins: 2,
      kills: 18,
      sectors: { basin: 1 },
      recent: [{ name: 'Basin', team: 0, kills: 5, deaths: 2, outcome: 'Victory', xp: 210 }],
    });
    const book = readBook(legacy);
    expect(book.xp).toBe(750);
    expect(book.identity).toBe('guest');
    expect(book.certs).toEqual([]);
    expect(book.cpSpent).toBe(0);
    expect(book.mastery.repairs).toBe(0);

    const store = memStorage();
    store.setItem('tethered.flight.1', legacy);
    const career = new Career(store);
    expect(career.certPoints).toBe(3);

    career.setIdentity('cloud', 'Viper-104');
    expect(career.book.identity).toBe('cloud');
    expect(career.book.cloudCallsign).toBe('Viper-104');

    expect(career.unlockCert('visor-amber')).toBe(true);
    expect(career.unlockCert('visor-amber')).toBe(false);
    expect(career.certPoints).toBe(2);
    expect(career.book.equipped.visor).toBe('visor-amber');

    expect(career.unlockCert('visor-ice')).toBe(true);
    expect(career.equipCert('visor-amber')).toBe(true);
    expect(career.book.equipped.visor).toBe('visor-amber');

    const m = new Match({ map: 'nightfall', humanTeam: 0, difficulty: 'normal', seed: 7 });
    m.world.players[m.human].kills = 3;
    m.world.endMatch(0);
    const xpBefore = career.book.xp;
    const res = career.record(m.world, m.human, { repairs: 2, captures: 1 });
    expect(res?.outcome).toBe('Victory');
    expect(res?.xp).toBe(190); // 60 + 3*10 + 100 (deterministic base XP, orders claimed separately)
    expect(career.book.xp).toBe(xpBefore + 190);
    expect(career.book.mastery.repairs).toBe(2);
    expect(career.book.mastery.captures).toBe(1);
    expect(Object.values(career.book.mastery.roles).reduce((a, b) => a + b, 0)).toBe(1);
    const claimable = dailyOrders().find(
      (o) => (career.book.orders.counts[o.id] ?? 0) >= o.target && !career.book.orders.claimed.includes(o.id),
    );
    if (claimable) {
      expect(career.claimOrder(claimable.id)).toBe(true);
      expect(career.claimOrder(claimable.id)).toBe(false);
      expect(career.book.xp).toBe(xpBefore + 190 + claimable.rewardXp);
    }

    const reloaded = new Career(store);
    expect(reloaded.book.identity).toBe('cloud');
    expect(reloaded.book.cloudCallsign).toBe('Viper-104');
    expect(reloaded.book.certs).toContain('visor-amber');
  });
});

describe('Phase 6 — prefs & first-sortie guide', () => {
  it('sanitizes keybinds, crosshair prefs, and colorblind palettes', () => {
    const kb = sanitizeKeybinds({ forward: 'ArrowUp', jump: 'bad key!!', tacticalMap: 'KeyTab' });
    expect(kb.forward).toBe('ArrowUp');
    expect(kb.jump).toBe('Space');
    expect(kb.tacticalMap).toBe('KeyTab');
    expect(prettyKey('KeyM')).toBe('M');
    expect(prettyKey('Space')).toBe('SPACE');
    expect(prettyKey('Digit4')).toBe('4');

    const ch = sanitizeCrosshair({ style: 'tshape', size: 99, gap: -5, thickness: 3, color: '#3ef2b0' });
    expect(ch).toEqual({ style: 'tshape', size: 22, gap: 2, thickness: 3, color: '#3ef2b0' });
    expect(sanitizeCrosshair({ style: 'invalid' as 'dot', color: 'not-hex' })).toMatchObject({
      style: 'cross',
      color: '#e8f8ff',
    });

    expect(paletteById('deuteranopia').id).toBe('deuteranopia');
    expect(paletteById('unknown').id).toBe('default');
  });

  it('completes all 5 first-sortie beats from live events and fires onFinish once', () => {
    const onFinish = vi.fn();
    const guide = new FirstSortieGuide(undefined, onFinish);
    const keys = defaultKeybinds();
    const me = { id: 0, slideT: 0 } as Player;

    guide.start();
    expect(guide.active).toBe(true);

    const ev = (e: GameEvent) => guide.step([e], me, false, keys);
    expect(ev({ type: 'jump', p: 0 } as GameEvent)).toBe(false);
    expect(guide.done.has('jump')).toBe(true);

    me.slideT = 0.2;
    expect(guide.step([], me, false, keys)).toBe(false);
    expect(guide.done.has('slide')).toBe(true);

    expect(ev({ type: 'fire', p: 0 } as GameEvent)).toBe(false);
    expect(guide.done.has('engage')).toBe(true);

    expect(ev({ type: 'beacon', p: 0, what: 'deploy' } as GameEvent)).toBe(false);
    expect(guide.done.has('squad')).toBe(true);

    expect(guide.step([], me, true, keys)).toBe(true);
    expect(guide.active).toBe(false);
    expect(onFinish).toHaveBeenCalledTimes(1);

    // Calling step again does not re-fire onFinish.
    expect(guide.step([], me, true, keys)).toBe(false);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 6 — native editor world-data tools & bottleneck checks', () => {
  it('edits terrain, vehicle pads, shutters, relays, rotation, and preserves them in TS export', () => {
    const d = docFromMap(blankMap('custom:p6', 'Foundry Test'));
    const t = ensureTerrain(d, 20, 20, 4);
    expect(t.nx).toBe(11);
    expect(t.nz).toBe(11);

    expect(sculptTerrain(d, 0, 0, 6, 2, 'raise')).toBeGreaterThan(0);
    const mid = Math.floor(t.nz / 2) * t.nx + Math.floor(t.nx / 2);
    expect(t.h[mid]).toBeCloseTo(2, 2);
    sculptTerrain(d, 0, 0, 6, 0.5, 'lower');
    expect(t.h[mid]).toBeCloseTo(1.5, 2);
    sculptTerrain(d, 0, 0, 6, 1, 'flatten', 0.25);
    expect(t.h[mid]).toBeCloseTo(0.25, 2);

    addVehiclePad(d, 'tank', 0, { x: -10, y: 0, z: 0 }, 0);
    addVehiclePad(d, 'kestrel', 1, { x: 10, y: 0, z: 0 }, Math.PI);
    addShutter(d, box(-1, 0, -2, 1, 3, 2));
    addRelay(d, { x: 0, y: 0, z: 0 });

    const built = buildMap(d).map;
    expect(built.vehicles).toHaveLength(2);
    expect(built.vehicles?.map((v) => v.kind)).toEqual(['tank', 'kestrel']);
    expect(built.shutters).toHaveLength(1);
    expect(built.relays).toHaveLength(1);
    expect(built.terrain).toBeDefined();

    const ts = mapToTS(built, 'p6');
    expect(ts).toContain('terrain:');
    expect(ts).toContain('vehicles:');
    expect(ts).toContain('shutters:');
    expect(ts).toContain('relays:');

    removeVehiclePad(d, 0);
    removeShutter(d, 0);
    removeRelay(d, 0);
    expect(d.authored?.vehicles).toHaveLength(1);
    expect(d.authored?.shutters).toBeUndefined();
    expect(d.authored?.relays).toBeUndefined();

    const store = memStorage();
    expect(toggleRotation('custom:p6', store)).toEqual(['custom:p6']);
    expect(loadRotation(store)).toEqual(['custom:p6']);
    expect(toggleRotation('custom:p6', store)).toEqual([]);
  });

  it('detects narrow single-corridor chokepoints in computeBottlenecks and navChecks', () => {
    const map = blankMap('custom:choke', 'Choke');
    map.spawns = [
      [{ pos: { x: -10, y: 0, z: 0 }, yaw: 0 }, { pos: { x: -10, y: 0, z: 2 }, yaw: 0 }],
      [{ pos: { x: 10, y: 0, z: 0 }, yaw: Math.PI }, { pos: { x: 10, y: 0, z: 2 }, yaw: Math.PI }],
    ];
    // Nodes 0,1 on left -> choke node 2 in center (only 2 links) -> nodes 3,4 on right.
    const nav: NavGraph = {
      nodes: [
        { pos: { x: -10, y: 0, z: 0 }, pad: false, dead: false, links: [{ to: 2, cost: 1, jump: false }] },
        { pos: { x: -10, y: 0, z: 2 }, pad: false, dead: false, links: [{ to: 2, cost: 1, jump: false }] },
        {
          pos: { x: 0, y: 0, z: 0 },
          pad: false,
          dead: false,
          links: [
            { to: 0, cost: 1, jump: false },
            { to: 3, cost: 1, jump: false },
          ],
        },
        { pos: { x: 10, y: 0, z: 0 }, pad: false, dead: false, links: [{ to: 2, cost: 1, jump: false }, { to: 4, cost: 1, jump: false }] },
        { pos: { x: 10, y: 0, z: 2 }, pad: false, dead: false, links: [{ to: 3, cost: 1, jump: false }] },
      ],
    };
    const spots = computeBottlenecks(map, nav);
    expect(spots.length).toBeGreaterThanOrEqual(1);
    expect(spots[0].node).toBe(2);
    expect(spots[0].share).toBe(1);
    expect(spots[0].links).toBe(2);

    const issues = navChecks(map, nav);
    expect(issues.some((i) => i.code === 'bottleneck' && i.sev === 'warn')).toBe(true);
  });
});
