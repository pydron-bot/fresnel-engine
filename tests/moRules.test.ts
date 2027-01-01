import { describe, expect, it } from 'vitest';
import { MoSim, MO_DT } from '../examples/mo/rules/sim';
import { MO_GIFTS, hasWaveHatSynergy } from '../examples/mo/rules/gifts';
import { DEFAULT_MO_TUNING } from '../examples/mo/rules/tuning';
import { EMPTY_INPUT, type InputState } from '../examples/mo/rules/types';
import { SeededRng } from '../examples/mo/rules/rng';

/** Simple reactive playtest bot: dashes incoming telegraphs, attacks/throws, uses gift burst, picks gifts/doors. */
function botInput(sim: MoSim, rng: SeededRng): InputState {
  const s = sim.state;
  const inp: InputState = { ...EMPTY_INPUT };

  if (s.phase === 'gift_choice') {
    inp.chooseIndex = rng.int(0, Math.max(0, s.giftChoices.length - 1));
    return inp;
  }
  if (s.phase === 'door_choice') {
    inp.chooseIndex = rng.int(0, Math.max(0, s.doorChoices.length - 1));
    return inp;
  }
  if (s.phase !== 'playing') return inp;

  // Mirror Girl Phase 3: walk right up and take her hand.
  const offer = s.enemies.find((e) => e.state === 'offer_hand');
  if (offer) {
    const dx = offer.x - s.px;
    const dz = offer.z - s.pz;
    const d = Math.hypot(dx, dz) || 1;
    inp.moveX = dx / d;
    inp.moveZ = dz / d;
    inp.interactPressed = d < 2.2;
    return inp;
  }

  // Dodging telegraphs: dash perpendicular with imperfect human-like reaction.
  let dangerX = 0;
  let dangerZ = 0;
  let wantDash = false;
  for (const e of s.enemies) {
    const tg = e.telegraph;
    if (!tg) continue;
    const frac = tg.elapsed / tg.duration;
    const d = Math.hypot(s.px - tg.x, s.pz - tg.z);
    if (frac > 0.45 && frac < 0.92 && d < tg.radius + 1.2) {
      if (rng.next() < 0.14) wantDash = true;
      dangerX += s.px - tg.x;
      dangerZ += s.pz - tg.z;
    }
  }
  // Also nudge clear of motorbike hazard lanes.
  for (const lane of s.lanes) {
    if (Math.abs(s.pz - lane.z) < lane.halfWidth + 1.1 && Math.abs(s.px - lane.x) < lane.halfLen + 3.0) {
      dangerZ += s.pz >= lane.z ? 2.5 : -2.5;
    }
  }

  let target = s.enemies[0];
  let bestD = Infinity;
  for (const e of s.enemies) {
    const d = Math.hypot(e.x - s.px, e.z - s.pz);
    if (d < bestD) {
      bestD = d;
      target = e;
    }
  }
  if (!target) return inp;

  const dx = target.x - s.px;
  const dz = target.z - s.pz;
  const dist = Math.hypot(dx, dz) || 1;
  inp.aimX = dx / dist;
  inp.aimZ = dz / dist;

  if (wantDash && s.dashCooldown <= 0) {
    const dl = Math.hypot(dangerX, dangerZ) || 1;
    inp.moveX = dangerX / dl;
    inp.moveZ = dangerZ / dl;
    inp.dashPressed = true;
  } else if (dist > 2.0) {
    inp.moveX = dx / dist + (dangerX !== 0 ? Math.sign(dangerX) * 0.6 : 0);
    inp.moveZ = dz / dist + (dangerZ !== 0 ? Math.sign(dangerZ) * 0.6 : 0);
  } else {
    // Strafe gently around target.
    inp.moveX = -dz / dist * 0.65;
    inp.moveZ = dx / dist * 0.65;
  }

  if (s.giftMeter >= sim.tuning.giftMeterMax && dist < 4.5) {
    inp.giftPressed = true;
  } else if (dist < 2.9 && s.tick % 12 === 0) {
    inp.attackPressed = true;
  } else if (dist >= 3.2 && dist < 7.0 && s.hatCooldown <= 0 && !s.hatOut && s.tick % 32 === 0) {
    inp.throwPressed = true;
  }
  return inp;
}

function playNight(seed: number, maxTicks = 60 * 180) {
  const sim = new MoSim(seed, {}, { sleepWell: false, losses: 0, wins: 0 });
  const botRng = new SeededRng(seed ^ 0x51a7);
  const tape: InputState[] = [];
  let minLightWarn = Infinity;
  let minHeavyWarn = Infinity;

  for (let i = 0; i < maxTicks; i++) {
    const inp = botInput(sim, botRng);
    tape.push(inp);
    sim.step(inp, MO_DT);
    for (const e of sim.state.enemies) {
      if (e.telegraph) {
        if (e.telegraph.heavy) minHeavyWarn = Math.min(minHeavyWarn, e.telegraph.duration);
        else minLightWarn = Math.min(minLightWarn, e.telegraph.duration);
      }
    }
    if (sim.state.phase === 'woke_won' || sim.state.phase === 'woke_lost') break;
  }
  return { sim, tape, minLightWarn, minHeavyWarn };
}

describe('Mơ pure-TS rules (Job 206)', () => {
  it('replays whole nights identically from the same seed and input tape', () => {
    const run1 = playNight(1337, 60 * 120);
    const sim2 = new MoSim(1337, {}, { sleepWell: false, losses: 0, wins: 0 });
    for (const inp of run1.tape) {
      sim2.step(inp, MO_DT);
    }
    expect(sim2.stateHash()).toBe(run1.sim.stateHash());
    expect(sim2.state.phase).toBe(run1.sim.state.phase);
    expect(sim2.state.tick).toBe(run1.sim.state.tick);
    expect(sim2.state.roomOrder).toEqual(run1.sim.state.roomOrder);
  });

  it('produces varied room orders across seeds and finishes every night without getting stuck', () => {
    const orders = new Set<string>();
    let wins = 0;
    let losses = 0;
    let minLight = Infinity;
    let minHeavy = Infinity;

    let dmgSum = 0;
    let tickSum = 0;
    let hpSum = 0;
    for (let s = 1; s <= 40; s++) {
      const res = playNight(s * 97 + 11, 60 * 180);
      expect(['woke_won', 'woke_lost']).toContain(res.sim.state.phase);
      expect(res.sim.state.roomOrder).toHaveLength(6); // 5 rooms + mirror_stage
      expect(res.sim.state.roomOrder[5]).toBe('mirror_stage');
      orders.add(res.sim.state.roomOrder.join(','));
      if (res.sim.state.phase === 'woke_won') wins++;
      else losses++;
      dmgSum += res.sim.state.totalDamageTaken;
      tickSum += res.sim.state.tick;
      hpSum += res.sim.state.hp;
      minLight = Math.min(minLight, res.minLightWarn);
      minHeavy = Math.min(minHeavy, res.minHeavyWarn);
    }

    expect(orders.size).toBeGreaterThan(20);
    // Simple bot MUST win some and lose some — neither impossible nor trivial!
    console.log(`[moRules] 40 nights: wins=${wins}, losses=${losses}, avgDmgTaken=${(dmgSum / 40).toFixed(1)}, avgHpLeft=${(hpSum / 40).toFixed(1)}, avgSec=${(tickSum / 40 / 60).toFixed(1)}, minLight=${minLight.toFixed(2)}s, minHeavy=${minHeavy.toFixed(2)}s`);
    expect(wins).toBeGreaterThan(0);
    expect(losses).toBeGreaterThan(0);
    expect(minLight).toBeGreaterThanOrEqual(0.45);
    expect(minHeavy).toBeGreaterThanOrEqual(0.8);
  });

  it('responds to attack on the very next tick and cancels any attack with dash immediately', () => {
    const sim = new MoSim(7);
    // Move an enemy right in front of player for instant hit check.
    sim.state.enemies = [sim.state.enemies[0]];
    const e = sim.state.enemies[0];
    e.x = sim.state.px;
    e.z = sim.state.pz - 1.4;
    const hpBefore = e.hp;

    sim.step({ attackPressed: true });
    expect(sim.state.attackTimer).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hpBefore);

    // Hitstop is active; dash must STILL cancel immediately on the next tick!
    sim.step({ dashPressed: true, moveX: 1, moveZ: 0 });
    expect(sim.state.dashTimer).toBeGreaterThan(0);
    expect(sim.state.attackTimer).toBe(0);
    expect(sim.state.hitstopTimer).toBe(0);
  });

  it('keeps telegraph floors even if someone tunes them too low', () => {
    const sim = new MoSim(42, {
      whisperTelegraphSec: 0.1,
      rollCallTelegraphSec: 0.2,
      perfectTelegraphSec: 0.2,
      mirrorLightTelegraphSec: 0.1,
      mirrorHeavyTelegraphSec: 0.2,
    });
    sim.state.enemies = [
      { ...sim.state.enemies[0], kind: 'whisper', x: 0, z: 3.4, cooldown: 0 },
      { ...sim.state.enemies[0], id: 901, kind: 'roll_call', x: 1, z: 3.4, cooldown: 0 },
      { ...sim.state.enemies[0], id: 902, kind: 'perfect_score', x: -1, z: 3.4, cooldown: 0 },
    ];
    sim.step({});
    const w = sim.state.enemies.find((x) => x.kind === 'whisper')!;
    const r = sim.state.enemies.find((x) => x.kind === 'roll_call')!;
    const p = sim.state.enemies.find((x) => x.kind === 'perfect_score')!;
    expect(w.telegraph!.duration).toBeGreaterThanOrEqual(0.45);
    expect(r.telegraph!.duration).toBeGreaterThanOrEqual(0.8);
    expect(p.telegraph!.duration).toBeGreaterThanOrEqual(0.8);
  });

  it('revives Perfect Score once at 2 HP, strips/restores Roll Call name, and honours knowThatName', () => {
    const sim = new MoSim(5);
    sim.state.pendingWave = [];
    sim.state.enemies = [
      {
        id: 500,
        kind: 'perfect_score',
        x: 0,
        z: 3.2,
        vx: 0,
        vz: 0,
        facingX: 0,
        facingZ: 1,
        radius: 0.72,
        hp: 10,
        maxHp: 100,
        revived: false,
        slowTimer: 0,
        hitFlash: 0,
        state: 'chase',
        stateTimer: 0,
        cooldown: 5,
        phase: 1,
        moveIndex: 0,
      },
    ];
    sim.step({ attackPressed: true }); // deals >= 18 dmg -> triggers revive at 2 HP!
    expect(sim.state.enemies).toHaveLength(1);
    expect(sim.state.enemies[0].revived).toBe(true);
    expect(sim.state.enemies[0].hp).toBe(DEFAULT_MO_TUNING.perfectReviveHp);

    // Wait out hitstop/cooldown and hit again -> dies cleanly!
    for (let i = 0; i < 20; i++) sim.step({});
    sim.step({ attackPressed: true });
    expect(sim.state.enemies).toHaveLength(0);

    // Roll Call name stripping & blocking via knowThatName:
    const rcSim = new MoSim(8);
    rcSim.state.pendingWave = [];
    rcSim.state.enemies = [
      {
        id: 600,
        kind: 'roll_call',
        x: 0,
        z: 3.4,
        vx: 0,
        vz: 0,
        facingX: 0,
        facingZ: 1,
        radius: 0.56,
        hp: 10, // 13 dmg * 0.86 (after 1 Roll Call strip!) = 11.18 -> kills Roll Call!
        maxHp: 82,
        revived: false,
        slowTimer: 0,
        hitFlash: 0,
        state: 'windup',
        stateTimer: 0,
        cooldown: 5,
        telegraph: {
          kind: 'arc',
          x: 0,
          z: 3.4,
          dirX: 0,
          dirZ: 1,
          radius: 3.6,
          length: 3.6,
          arcRad: 1.5,
          heavy: true,
          elapsed: 0.87,
          duration: 0.88,
          sourceId: 600,
        },
        phase: 1,
        moveIndex: 0,
      },
    ];
    rcSim.step({});
    expect(rcSim.state.nameStage).toBe(1); // 'Mơ' -> 'Mo'
    // Player hit triggers short hitstop; buffering attack kills Roll Call right as hitstop ends and restores nameStage -> 0!
    rcSim.step({ attackPressed: true });
    for (let i = 0; i < 6; i++) rcSim.step({});
    expect(rcSim.state.enemies).toHaveLength(0);
    expect(rcSim.state.nameStage).toBe(0);

    // With knowThatName gift, Roll Call cannot take accents/letters.
    rcSim.state.gifts.push('knowThatName');
    rcSim.state.hurtInvuln = 0;
    rcSim.state.pendingWave = [];
    rcSim.state.enemies = [
      {
        id: 601,
        kind: 'roll_call',
        x: 0,
        z: 3.4,
        vx: 0,
        vz: 0,
        facingX: 0,
        facingZ: 1,
        radius: 0.56,
        hp: 82,
        maxHp: 82,
        revived: false,
        slowTimer: 0,
        hitFlash: 0,
        state: 'windup',
        stateTimer: 0,
        cooldown: 5,
        telegraph: {
          kind: 'arc',
          x: 0,
          z: 3.4,
          dirX: 0,
          dirZ: 1,
          radius: 3.6,
          length: 3.6,
          arcRad: 1.5,
          heavy: true,
          elapsed: 0.87,
          duration: 0.88,
          sourceId: 601,
        },
        phase: 1,
        moveIndex: 0,
      },
    ];
    rcSim.step({});
    expect(rcSim.state.nameStage).toBe(0);
  });

  it('defines all 10 gifts and fires the Rising Water + Turtle Claw pair synergy', () => {
    expect(MO_GIFTS).toHaveLength(10);
    expect(hasWaveHatSynergy(['risingWater', 'turtleClaw'])).toBe(true);
    const sim = new MoSim(99);
    sim.state.gifts.push('risingWater', 'turtleClaw');
    sim.step({ dashPressed: true, moveZ: -1 });
    expect(sim.state.projectiles.some((p) => p.kind === 'wave')).toBe(true);
    expect(sim.state.projectiles.some((p) => p.kind === 'hat')).toBe(true);
  });
});
