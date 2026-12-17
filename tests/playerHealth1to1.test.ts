import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARMOUR_PICKUP,
  FIRE_PLAYER_DPS,
  FIRE_PLAYER_TICK,
  HEALTH_PICKUP,
  HELI_CAR_DAMAGE,
  HELI_FOOT_DAMAGE,
  LETHAL,
  MAX_ARMOUR,
  MAX_HEALTH,
  NPC_FAR,
  NPC_FAR_DAMAGE,
  NPC_PUNCH_DAMAGE,
  NPC_SHOT_DAMAGE,
  NPC_VEHICLE_SHARE,
  OWN_CAR_BLAST_DAMAGE,
  OWN_CAR_STUN,
  OWN_CAR_THROW_SPEED,
  PlayerHealth,
  REGEN_DELAY,
  REGEN_RATE,
  REGEN_TO,
  blastDamage,
  npcShotDamage,
  type PlayerHurtEvent,
} from '../src/kits/combat/index';
import { PER_RANK, TOUGH_SKIN_HEALTH } from '../examples/curbside-city/economy';

/**
 * `tests/fixtures/curbsidePlayerHealth1to1.json`: the original's `Player` (`curbside/src/game/player.ts`, with
 * `progressDirector.applyUpgrades` for a new max health and `combat.collect` for a health crate) run headlessly
 * through scripted sequences; each state is [health, armour, alive, maxHealth, return value].
 */
type Op = [string, number?, number?];
type State = [number, number, boolean, number, unknown];
const FIXTURE = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/curbsidePlayerHealth1to1.json'), 'utf8')) as Record<
  string,
  { ops: Op[]; states: State[] }
>;

/**
 * The same sequence on the port. The original's `ownCarExploded` is a no-op on foot and leaves them dazed (no
 * getting in until they're up, and none of these sequences waits that out): "drive" tracks both here.
 */
function replay(ops: Op[]): State[] {
  const h = new PlayerHealth();
  let driving = false;
  let dazed = false;
  const out: State[] = [];
  for (const [op, a = 0, b = 0] of ops) {
    let ret: unknown = null;
    if (op === 'hurt') ret = h.hurt(a);
    else if (op === 'armour') ret = h.addArmour(a);
    else if (op === 'step') for (let i = 0; i < b; i++) h.step(a);
    else if (op === 'respawn') {
      h.respawn();
      driving = dazed = false;
    } else if (op === 'god') h.invulnerable = a > 0;
    else if (op === 'drive') driving = h.alive && !dazed;
    else if (op === 'ownCarBlast') {
      if (driving) {
        driving = false;
        dazed = true;
        h.ownCarExploded();
      }
    } else if (op === 'helpedUp') h.helpedUp(a);
    else if (op === 'maxHealth') h.setMaxHealth(a, b > 0);
    else if (op === 'healCrate') ret = h.heal(a) > 0;
    else throw new Error(`unknown op ${op}`);
    if (!h.alive) driving = false;
    out.push([h.health, h.armour, h.alive, h.maxHealth, ret]);
  }
  return out;
}

describe('player health 1:1 original (`src/combat/playerHealth.ts`)', () => {
  it("has the original's numbers", () => {
    expect([MAX_HEALTH, MAX_ARMOUR, REGEN_DELAY, REGEN_TO, REGEN_RATE]).toEqual([100, 100, 6, 40, 4]);
    expect([OWN_CAR_BLAST_DAMAGE, OWN_CAR_THROW_SPEED, OWN_CAR_STUN]).toEqual([35, 4, 2.5]);
    expect([NPC_PUNCH_DAMAGE, NPC_SHOT_DAMAGE, NPC_FAR, NPC_FAR_DAMAGE, NPC_VEHICLE_SHARE]).toEqual([9, 8, 14, 6, 0.45]);
    expect([HELI_FOOT_DAMAGE, HELI_CAR_DAMAGE, FIRE_PLAYER_DPS, FIRE_PLAYER_TICK]).toEqual([6, 4, 14, 0.3]);
    expect([HEALTH_PICKUP, ARMOUR_PICKUP]).toEqual([50, 50]);
    expect(TOUGH_SKIN_HEALTH).toBe(50);
    expect([PER_RANK.tough, PER_RANK.vest, PER_RANK.bodywork]).toEqual([15, 25, 0.1]);
    expect(LETHAL).toBeGreaterThan(MAX_HEALTH + TOUGH_SKIN_HEALTH + PER_RANK.tough * 4 + MAX_ARMOUR);
  });

  for (const [name, { ops, states }] of Object.entries(FIXTURE)) {
    it(`replays the original's "${name}" sequence (${ops.length} ops) state for state`, () => {
      const got = replay(ops);
      expect(got.length).toBe(states.length);
      for (let i = 0; i < states.length; i++) {
        const [hp, ar, alive, max, ret] = states[i];
        const [ghp, gar, galive, gmax, gret] = got[i];
        const at = `${name}[${i}] ${JSON.stringify(ops[i])}`;
        expect(ghp, at).toBeCloseTo(hp, 9);
        expect(gar, at).toBeCloseTo(ar, 9);
        expect(galive, at).toBe(alive);
        expect(gmax, at).toBe(max);
        expect(gret, at).toEqual(ret);
      }
    });
  }

  it('armour soaks every hit first, then health takes the rest', () => {
    const h = new PlayerHealth();
    h.addArmour(10);
    h.hurt(8);
    expect([h.health, h.armour]).toEqual([100, 2]);
    h.hurt(8);
    expect([h.health, h.armour]).toEqual([94, 0]);
    expect(h.addArmour(500)).toBe(MAX_ARMOUR);
    expect(h.addArmour(1)).toBe(0);
  });

  it('regen: nothing for REGEN_DELAY s after a hit, then REGEN_RATE / s up to REGEN_TO and never past it', () => {
    const h = new PlayerHealth();
    h.hurt(90);
    const dt = 1 / 60;
    for (let i = 0; i < 360; i++) h.step(dt); // 6.0 s: not yet (strictly more than REGEN_DELAY)
    expect(h.health).toBeCloseTo(10, 9);
    for (let i = 0; i < 61; i++) h.step(dt);
    expect(h.health).toBeGreaterThanOrEqual(10 + (REGEN_RATE * 60) / 60 - 1e-9);
    expect(h.health).toBeLessThanOrEqual(10 + (REGEN_RATE * 61) / 60 + 1e-9);
    for (let i = 0; i < 60 * 30; i++) h.step(dt);
    expect(h.health).toBe(REGEN_TO);
    // A fresh hit resets the clock.
    h.hurt(5);
    for (let i = 0; i < 300; i++) h.step(dt);
    expect(h.health).toBe(REGEN_TO - 5);
    // Above REGEN_TO there's no regen at all.
    const fit = new PlayerHealth();
    fit.hurt(20);
    for (let i = 0; i < 60 * 30; i++) fit.step(dt);
    expect(fit.health).toBe(80);
  });

  it('death: 0 health is dead once (onDied), nothing lands after; respawn is full maxHealth and no armour', () => {
    let died = 0;
    const hurts: PlayerHurtEvent[] = [];
    const h = new PlayerHealth({ onDied: () => died++, onHurt: (e) => hurts.push(e) });
    h.addArmour(30);
    expect(h.hurt(120)).toBe(false);
    expect(hurts[0]).toEqual({ amount: 120, health: 10, armour: 0, absorbed: 30 });
    expect(h.hurt(10)).toBe(true);
    expect([h.alive, h.health, died]).toEqual([false, 0, 1]);
    expect(h.hurt(10)).toBe(false);
    expect(died).toBe(1);
    h.step(100);
    expect(h.health).toBe(0);
    h.maxHealth = 165;
    h.respawn();
    expect([h.alive, h.health, h.armour]).toEqual([true, 165, 0]);
    expect(h.hurt(LETHAL)).toBe(true);
  });

  it('own car blast: OWN_CAR_BLAST_DAMAGE once, armour first; it can kill', () => {
    const h = new PlayerHealth();
    h.addArmour(20);
    expect(h.ownCarExploded()).toBe(false);
    expect([h.health, h.armour]).toEqual([85, 0]);
    h.hurt(50);
    expect(h.ownCarExploded()).toBe(true);
    expect(h.alive).toBe(false);
  });

  it('god mode: hits still land (onHurt, regen pause), health and armour never move', () => {
    const hurts: PlayerHurtEvent[] = [];
    const h = new PlayerHealth({ onHurt: (e) => hurts.push(e) });
    h.addArmour(40);
    h.invulnerable = true;
    expect(h.hurt(LETHAL)).toBe(false);
    expect([h.health, h.armour, h.alive, h.sinceHurt]).toEqual([100, 40, true, 0]);
    expect(hurts).toHaveLength(1);
  });

  it('held after an arrest: nothing hurts', () => {
    const h = new PlayerHealth();
    h.arrested = true;
    expect(h.hurt(50)).toBe(false);
    expect(h.health).toBe(100);
  });

  it("NPC shots and blasts fall off as the original's", () => {
    expect(npcShotDamage(5)).toBe(8);
    expect(npcShotDamage(14)).toBe(8);
    expect(npcShotDamage(14.01)).toBe(6);
    expect(blastDamage(0)).toBe(85);
    expect(blastDamage(4.5, 9, 60)).toBe(30);
    expect(blastDamage(9, 9, 60)).toBe(0);
  });

  it('police pistol fire on foot from a fresh respawn: 13 hits to die (17 from beyond 14 m), was 3 at ×1.35 on 25 armour', () => {
    const hitsToDie = (dmg: number) => {
      const h = new PlayerHealth();
      let n = 0;
      while (h.alive) {
        h.hurt(dmg);
        n++;
      }
      return n;
    };
    expect(hitsToDie(npcShotDamage(10))).toBe(13);
    expect(hitsToDie(npcShotDamage(20))).toBe(17);
    expect(Math.ceil(25 / (8 * 1.35))).toBe(3);
  });

  it('Curbside game.ts: WASTED only through player health; no 1.35 multiplier, no armour soaking car crashes', () => {
    const src = readFileSync(resolve(__dirname, '../examples/curbside-city/game.ts'), 'utf8');
    expect(src.match(/triggerEndRun\('WASTED'\)/g)).toHaveLength(1);
    expect(src).toContain("new PlayerHealth({ onDied: () => triggerEndRun('WASTED'), onHurt: (e) => hurtVignette.flash(e.amount) })");
    expect(src).not.toMatch(/dmg \* 1\.35/);
    expect(src).not.toMatch(/^let armor\b|[^-]\barmor\s*-?=[^=]/m);
  });
});
