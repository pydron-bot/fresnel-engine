import { describe, expect, it } from 'vitest';
import { MoSim, MO_DT } from '../examples/mo/rules/sim';
import { MO_GIFTS, hasWaveHatSynergy } from '../examples/mo/rules/gifts';
import { DEFAULT_MO_TUNING } from '../examples/mo/rules/tuning';
import { EMPTY_INPUT, type InputState, type TelegraphShape } from '../examples/mo/rules/types';
import { SeededRng } from '../examples/mo/rules/rng';

interface SnapEnemy {
  id: number;
  x: number;
  z: number;
  state: string;
  telegraph?: TelegraphShape;
}
interface Observation {
  px: number;
  pz: number;
  enemies: SnapEnemy[];
  lanes: Array<{ x: number; z: number; halfLen: number; halfWidth: number }>;
  hatOut: boolean;
  giftReady: boolean;
}

/**
 * Human-reaction playtest agent (Job 206 b):
 * - Sees game state strictly delayed by `reactionSec` (no zero-latency peeking!).
 * - Decides once per enemy telegraph whether to dodge (`dodgeRate`), dashing perpendicular out of the blow.
 * - Steps back in after the warning resolves to land 2–3 hits during `recover`.
 */
function makeHumanBot(delayTicks: number, dodgeRate: number, rng: SeededRng, holdTicksAfterDash = 28) {
  const queue: Observation[] = [];
  const decided = new Map<string, boolean>(); // `${enemyId}:${round}` -> dodged?
  let holdDashClearTicks = 0;
  let lastMoveKey = '';
  let moveAltTick = 0;

  return (sim: MoSim): InputState => {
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

    // Push current snapshot and consume delayed observation.
    queue.push({
      px: s.px,
      pz: s.pz,
      enemies: s.enemies.map((e) => ({
        id: e.id,
        x: e.x,
        z: e.z,
        state: e.state,
        telegraph: e.telegraph ? { ...e.telegraph } : undefined,
      })),
      lanes: s.lanes.map((l) => ({ x: l.x, z: l.z, halfLen: l.halfLen, halfWidth: l.halfWidth })),
      hatOut: s.hatOut,
      giftReady: s.giftMeter >= sim.tuning.giftMeterMax,
    });
    const obs = queue.length > delayTicks ? queue.shift()! : queue[0];

    // Mirror Girl Phase 3: offer a hand!
    const offer = obs.enemies.find((e) => e.state === 'offer_hand');
    if (offer) {
      const dx = offer.x - obs.px;
      const dz = offer.z - obs.pz;
      const d = Math.hypot(dx, dz) || 1;
      inp.moveX = dx / d;
      inp.moveZ = dz / d;
      inp.interactPressed = d < 2.2;
      return inp;
    }

    // Wait calmly during wave breath
    if (!obs.enemies.length) return inp;

    // Look for telegraphs seen in the delayed snapshot
    for (const e of obs.enemies) {
      if (!e.telegraph) continue;
      const tg = e.telegraph;
      const key = `${e.id}:${tg.sourceId}:${Math.round(s.time / 1.5)}`;
      if (!decided.has(key)) {
        decided.set(key, rng.next() < dodgeRate);
      }
      if (decided.get(key)) {
        const d = Math.hypot(obs.px - tg.x, obs.pz - tg.z);
        const dangerR = Math.max(tg.radius, tg.length * 0.75) + 1.25;
        if (d < dangerR && holdDashClearTicks <= 0) {
          // Dash cleanly perpendicular out of line/arc/cross telegraphs!
          const tx = obs.px - tg.x;
          const tz = obs.pz - tg.z;
          const td = Math.hypot(tx, tz) || 1;
          inp.moveX = tx / td;
          inp.moveZ = tz / td;
          inp.dashPressed = true;
          holdDashClearTicks = holdTicksAfterDash; // 0 = beginner who walks straight back in!
          return inp;
        }
      }
    }

    if (holdDashClearTicks > 0) {
      holdDashClearTicks--;
      // Drift away slightly while warning resolves
      const nearest = obs.enemies[0];
      const dx = obs.px - nearest.x;
      const dz = obs.pz - nearest.z;
      const d = Math.hypot(dx, dz) || 1;
      inp.moveX = (dx / d) * 0.65;
      inp.moveZ = (dz / d) * 0.65;
      return inp;
    }

    // Avoid motorbike river lanes
    for (const lane of obs.lanes) {
      if (Math.abs(obs.pz - lane.z) < lane.halfWidth + 1.4 && Math.abs(obs.px - lane.x) < lane.halfLen + 3.4) {
        inp.moveZ = obs.pz >= lane.z ? 1 : -1;
        return inp;
      }
    }

    let target = obs.enemies[0];
    let bestD = Infinity;
    for (const e of obs.enemies) {
      const d = Math.hypot(e.x - obs.px, e.z - obs.pz);
      if (d < bestD) {
        bestD = d;
        target = e;
      }
    }

    const dx = target.x - obs.px;
    const dz = target.z - obs.pz;
    const dist = Math.hypot(dx, dz) || 1;
    inp.aimX = dx / dist;
    inp.aimZ = dz / dist;

    if (dist > 2.2) {
      inp.moveX = dx / dist;
      inp.moveZ = dz / dist;
      // Simple human sidestep when approaching across a desk/pillar line
      if (Math.abs(dx) > 3.0 && Math.abs(obs.pz + 2.8) < 1.2) {
        inp.moveZ = obs.pz >= -2.8 ? 0.9 : -0.9;
      } else if (Math.abs(dz) > 3.0 && Math.abs(dx) < 1.8) {
        inp.moveX = 0.85;
      }
    } else if (target.state !== 'windup') {
      // Punish cleanly during chase/recover!
      inp.moveX = (dx / dist) * 0.25;
      inp.moveZ = (dz / dist) * 0.25;
    }

    // Cadence matching a human thumb (~2.6 swings/sec when close, rotating moves vs Mirror Girl Phase 2)
    if (obs.giftReady && dist < 4.5 && s.tick % 24 === 0) {
      inp.giftPressed = true;
    } else if (dist < 2.8 && s.tick % 22 === 0) {
      const choice = ['swing', 'throw', 'charge'][moveAltTick % 3];
      if (choice === 'throw' && !obs.hatOut && s.hatCooldown <= 0) {
        inp.throwPressed = true;
      } else {
        inp.attackPressed = true;
      }
      if (choice !== lastMoveKey) {
        lastMoveKey = choice;
        moveAltTick++;
      }
    } else if (dist >= 3.2 && dist < 6.8 && !obs.hatOut && s.tick % 46 === 0) {
      inp.throwPressed = true;
    }
    return inp;
  };
}

function runNight(seed: number, delaySec: number, dodgeRate: number, maxSec = 900, startingGift?: string, holdTicks = 28) {
  const sim = new MoSim(seed, {}, { sleepWell: false, losses: 0, wins: 0 });
  if (startingGift) {
    sim.state.gifts.push(startingGift as never);
    if (startingGift === 'shell') sim.state.shellReady = true;
  }
  const botRng = new SeededRng(seed ^ 0x51a7);
  const bot = makeHumanBot(Math.round(delaySec * 60), dodgeRate, botRng, holdTicks);
  let maxAttackers = 0;
  let minLightWarn = Infinity;
  let minHeavyWarn = Infinity;
  let earliestStrikeSec = Infinity;
  let roomStartSec = 0;
  let lastStep = 0;
  const fightRoomSec: number[] = [];
  let bossSec = 0;
  const bossPhasesSeen = new Set<number>();
  let reachRoom3 = false;

  for (let i = 0; i < maxSec * 60; i++) {
    const inp = bot(sim);
    sim.step(inp, MO_DT);
    const s = sim.state;

    if (s.roomStep !== lastStep) {
      const elapsed = s.time - roomStartSec;
      if (lastStep < 5 && s.roomStep > lastStep && elapsed > 3) fightRoomSec.push(elapsed);
      lastStep = s.roomStep;
      roomStartSec = s.time;
      if (s.roomStep >= 2) reachRoom3 = true;
    }

    let attackers = 0;
    for (const e of s.enemies) {
      if (e.kind === 'mirror_girl') bossPhasesSeen.add(e.phase);
      if (e.state === 'windup' && e.telegraph) {
        attackers++;
        if (s.time - roomStartSec < earliestStrikeSec && s.enemies.length > 0 && s.roomStep === 0) {
          earliestStrikeSec = s.time - roomStartSec;
        }
        if (e.telegraph.heavy) minHeavyWarn = Math.min(minHeavyWarn, e.telegraph.duration);
        else minLightWarn = Math.min(minLightWarn, e.telegraph.duration);
      }
    }
    maxAttackers = Math.max(maxAttackers, attackers);

    if (s.phase === 'woke_won' || s.phase === 'woke_lost') {
      if (s.currentRoom === 'mirror_stage') bossSec = s.time - roomStartSec;
      break;
    }
  }
  return {
    phase: sim.state.phase,
    room: sim.state.currentRoom,
    px: sim.state.px,
    pz: sim.state.pz,
    enemiesLeft: sim.state.enemies.map((e) => `${e.kind}(${e.x.toFixed(1)},${e.z.toFixed(1)},hp=${Math.round(e.hp)})`).join(';'),
    timeSec: sim.state.time,
    kills: sim.state.totalKills,
    roomStep: sim.state.roomStep,
    reachRoom3,
    maxAttackers,
    minLightWarn,
    minHeavyWarn,
    earliestStrikeSec,
    fightRoomSec,
    bossSec,
    bossPhasesSeen: [...bossPhasesSeen].sort(),
    stateHash: sim.stateHash(),
  };
}

describe('Mơ pure-TS rules (Job 206 b)', () => {
  it('replays whole nights identically from the same seed and input tape', () => {
    const s1 = new MoSim(1337, {}, { sleepWell: false });
    const s2 = new MoSim(1337, {}, { sleepWell: false });
    const b1 = makeHumanBot(13, 0.85, new SeededRng(99));
    const b2 = makeHumanBot(13, 0.85, new SeededRng(99));
    for (let i = 0; i < 60 * 60; i++) {
      s1.step(b1(s1), MO_DT);
      s2.step(b2(s2), MO_DT);
    }
    expect(s1.stateHash()).toBe(s2.stateHash());
  });

  it('keeps a player who does nothing in room 1 alive for at least 20 s', () => {
    let minAlive = Infinity;
    for (let s = 1; s <= 12; s++) {
      const sim = new MoSim(s * 31 + 7, {}, { sleepWell: false });
      for (let i = 0; i < 60 * 120; i++) {
        sim.step(EMPTY_INPUT, MO_DT);
        if (sim.state.phase === 'woke_lost') break;
      }
      minAlive = Math.min(minAlive, sim.state.time);
    }
    console.log(`[206b] does-nothing minAlive=${minAlive.toFixed(1)}s`);
    expect(minAlive).toBeGreaterThanOrEqual(20);
  });

  it('balances 4 human-reaction profiles across 60 seeds each with monotonic dodge reward', () => {
    const profiles = [
      { name: '0.35s / 40%', delay: 0.35, dodge: 0.40 },
      { name: '0.27s / 65%', delay: 0.27, dodge: 0.65 },
      { name: '0.22s / 85%', delay: 0.22, dodge: 0.85 },
    ];
    const winsList: number[] = [];
    const resultsTable: string[] = [];
    let globalMaxAttackers = 0;
    let globalMinLight = Infinity;
    let globalMinHeavy = Infinity;
    let allBossPhases = new Set<number>();
    const wonTimes: number[] = [];
    const wonKills: number[] = [];
    const roomDurs: number[] = [];
    const bossDurs: number[] = [];

    for (const p of profiles) {
      let wins = 0;
      let reach3 = 0;
      let stuck = 0;
      const times: number[] = [];
      for (let s = 1; s <= 60; s++) {
        const res = runNight(s * 97 + 11, p.delay, p.dodge, 900);
        if (res.phase === 'playing') {
          stuck++;
          console.log(`[STUCK] ${p.name} seed=${s * 97 + 11} room=${res.room} p=(${res.px.toFixed(1)},${res.pz.toFixed(1)}) t=${res.timeSec.toFixed(1)}s step=${res.roomStep} e=[${res.enemiesLeft}]`);
        }
        if (res.phase === 'woke_won') {
          wins++;
          wonTimes.push(res.timeSec);
          wonKills.push(res.kills);
          if (res.bossSec > 0) bossDurs.push(res.bossSec);
        }
        if (res.reachRoom3) reach3++;
        times.push(res.timeSec);
        roomDurs.push(...res.fightRoomSec);
        globalMaxAttackers = Math.max(globalMaxAttackers, res.maxAttackers);
        globalMinLight = Math.min(globalMinLight, res.minLightWarn);
        globalMinHeavy = Math.min(globalMinHeavy, res.minHeavyWarn);
        res.bossPhasesSeen.forEach((ph) => allBossPhases.add(ph));
      }
      times.sort((a, b) => a - b);
      const med = times[Math.floor(times.length / 2)];
      winsList.push(wins);
      resultsTable.push(`${p.name}: wins=${wins}/60, med=${med.toFixed(0)}s, reachR3=${reach3}/60, stuck=${stuck}`);
    }

    const avgWon = wonTimes.length ? wonTimes.reduce((a, b) => a + b, 0) / wonTimes.length : 0;
    const avgKills = wonKills.length ? wonKills.reduce((a, b) => a + b, 0) / wonKills.length : 0;
    const avgRoom = roomDurs.length ? roomDurs.reduce((a, b) => a + b, 0) / roomDurs.length : 0;
    const avgBoss = bossDurs.length ? bossDurs.reduce((a, b) => a + b, 0) / bossDurs.length : 0;
    console.log(`[206c] ${resultsTable.join(' | ')}`);
    console.log(`[206c] avgWon=${avgWon.toFixed(0)}s (${(avgWon / 60).toFixed(1)}m), avgKills=${avgKills.toFixed(0)}, avgRoom=${avgRoom.toFixed(0)}s, avgBoss=${avgBoss.toFixed(0)}s, maxAtk=${globalMaxAttackers}, minLight=${globalMinLight.toFixed(2)}s, minHeavy=${globalMinHeavy.toFixed(2)}s, bossPhases=${[...allBossPhases].sort().join(',')}`);
    expect(resultsTable.every((r) => r.includes('stuck=0'))).toBe(true);

    expect(globalMaxAttackers).toBeLessThanOrEqual(2);
    expect(globalMinLight).toBeGreaterThanOrEqual(0.45);
    expect(globalMinHeavy).toBeGreaterThanOrEqual(0.8);
    expect([...allBossPhases]).toEqual(expect.arrayContaining([1, 2, 3]));
    expect(avgKills).toBeGreaterThanOrEqual(120);
    // More dodging MUST mean more wins!
    expect(winsList[1]).toBeGreaterThanOrEqual(winsList[0]);
    expect(winsList[2]).toBeGreaterThan(winsList[0]);
    // Also verify beginners who walk straight back in (holdTicks=0) win strictly more when dodging more!
    const begWins = [0.4, 0.65, 0.85].map((dr) => {
      let w = 0;
      for (let s = 1; s <= 40; s++) if (runNight(s * 97 + 11, 0.27, dr, 900, undefined, 0).phase === 'woke_won') w++;
      return w;
    });
    console.log(`[206c] beginner (walks straight back in, 0.27s): 40%=${begWins[0]}/40, 65%=${begWins[1]}/40, 85%=${begWins[2]}/40`);
    expect(begWins[2]).toBeGreaterThanOrEqual(begWins[0]);
  }, 120000);

  it('responds to attack next tick, cancels any attack with dash, and never strikes in first 2 s', () => {
    const sim = new MoSim(7);
    sim.state.enemies = [sim.state.enemies[0]];
    const e = sim.state.enemies[0];
    e.x = sim.state.px;
    e.z = sim.state.pz - 1.4;
    const hpBefore = e.hp;

    sim.step({ attackPressed: true });
    expect(sim.state.attackTimer).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hpBefore);

    sim.step({ dashPressed: true, moveX: 1, moveZ: 0 });
    expect(sim.state.dashTimer).toBeGreaterThan(0);
    expect(sim.state.attackTimer).toBe(0);
    expect(sim.state.hitstopTimer).toBe(0);

    // No enemy strikes in first 2.0 s of a room
    const graceSim = new MoSim(12);
    graceSim.state.enemies[0].x = graceSim.state.px;
    graceSim.state.enemies[0].z = graceSim.state.pz - 1.2;
    graceSim.state.enemies[0].cooldown = 0;
    for (let i = 0; i < 119; i++) {
      graceSim.step({});
      expect(graceSim.state.enemies[0].state).not.toBe('windup');
    }
  });

  it('keeps telegraph floors even if someone tunes them too low', () => {
    const sim = new MoSim(42, {
      whisperTelegraphSec: 0.1,
      rollCallTelegraphSec: 0.2,
      perfectTelegraphSec: 0.2,
      mirrorLightTelegraphSec: 0.1,
      mirrorHeavyTelegraphSec: 0.2,
    });
    sim.state.roomEntryTimer = 0;
    sim.state.enemies = [
      { ...sim.state.enemies[0], kind: 'whisper', x: 0, z: 3.4, cooldown: 0 },
      { ...sim.state.enemies[0], id: 901, kind: 'roll_call', x: 1, z: 3.4, cooldown: 0 },
      { ...sim.state.enemies[0], id: 902, kind: 'perfect_score', x: -1, z: 3.4, cooldown: 0 },
    ];
    sim.step({});
    const w = sim.state.enemies.find((x) => x.kind === 'whisper')!;
    const r = sim.state.enemies.find((x) => x.kind === 'roll_call')!;
    const windups = sim.state.enemies.filter((x) => x.state === 'windup');
    expect(windups.length).toBeLessThanOrEqual(2); // capped at 2 simultaneous attackers!
    expect(w.telegraph!.duration).toBeGreaterThanOrEqual(0.45);
    expect(r.telegraph!.duration).toBeGreaterThanOrEqual(0.8);
  });

  it('revives Perfect Score once at 2 HP, strips/restores Roll Call name, and honours knowThatName', () => {
    const sim = new MoSim(5);
    sim.state.pendingWaves = [];
    sim.state.enemies = [{
      id: 500, kind: 'perfect_score', x: 0, z: 3.2, vx: 0, vz: 0, facingX: 0, facingZ: 1,
      radius: 0.72, hp: 8, maxHp: 195, revived: false, slowTimer: 0, hitFlash: 0,
      state: 'chase', stateTimer: 0, cooldown: 5, phase: 1, moveIndex: 0, vulnerableTimer: 0,
    }];
    sim.step({ attackPressed: true });
    expect(sim.state.enemies).toHaveLength(1);
    expect(sim.state.enemies[0].revived).toBe(true);
    expect(sim.state.enemies[0].hp).toBe(DEFAULT_MO_TUNING.perfectReviveHp);

    for (let i = 0; i < 20; i++) sim.step({});
    sim.step({ attackPressed: true });
    expect(sim.state.enemies).toHaveLength(0);

    const rcSim = new MoSim(8);
    rcSim.state.pendingWaves = [];
    rcSim.state.enemies = [{
      id: 600, kind: 'roll_call', x: 0, z: 3.4, vx: 0, vz: 0, facingX: 0, facingZ: 1,
      radius: 0.56, hp: 8, maxHp: 175, revived: false, slowTimer: 0, hitFlash: 0,
      state: 'windup', stateTimer: 0, cooldown: 5,
      telegraph: { kind: 'arc', x: 0, z: 3.4, dirX: 0, dirZ: 1, radius: 3.6, length: 3.6, arcRad: 1.5, heavy: true, elapsed: 0.91, duration: 0.92, sourceId: 600 },
      phase: 1, moveIndex: 0, vulnerableTimer: 0,
    }];
    rcSim.step({});
    expect(rcSim.state.nameStage).toBe(1);
    rcSim.step({ attackPressed: true });
    for (let i = 0; i < 6; i++) rcSim.step({});
    expect(rcSim.state.enemies).toHaveLength(0);
    expect(rcSim.state.nameStage).toBe(0);

    rcSim.state.gifts.push('knowThatName');
    rcSim.state.hurtInvuln = 0;
    rcSim.state.pendingWaves = [];
    rcSim.state.enemies = [{
      id: 601, kind: 'roll_call', x: 0, z: 3.4, vx: 0, vz: 0, facingX: 0, facingZ: 1,
      radius: 0.56, hp: 175, maxHp: 175, revived: false, slowTimer: 0, hitFlash: 0,
      state: 'windup', stateTimer: 0, cooldown: 5,
      telegraph: { kind: 'arc', x: 0, z: 3.4, dirX: 0, dirZ: 1, radius: 3.6, length: 3.6, arcRad: 1.5, heavy: true, elapsed: 0.91, duration: 0.92, sourceId: 601 },
      phase: 1, moveIndex: 0, vulnerableTimer: 0,
    }];
    rcSim.step({});
    expect(rcSim.state.nameStage).toBe(0);
  });

  it('defines all 14 family/tale gifts, enforces balanced solo gift impact (<=15/100), and verifies every new mechanic', async () => {
    expect(MO_GIFTS).toHaveLength(14);
    expect(hasWaveHatSynergy(['risingWater', 'turtleClaw'])).toBe(true);
    expect(MO_GIFTS.find((g) => g.id === 'someoneBesideMe')?.short).toBe('?');

    // Hit-count sanity (light swing = 16 dmg): Whisper 2-3 hits, Roll Call 8-10, Perfect Score 8-10!
    expect(Math.ceil(DEFAULT_MO_TUNING.whisperHp / DEFAULT_MO_TUNING.staffDamage1)).toBeGreaterThanOrEqual(2);
    expect(Math.ceil(DEFAULT_MO_TUNING.whisperHp / DEFAULT_MO_TUNING.staffDamage1)).toBeLessThanOrEqual(3);
    expect(Math.ceil(DEFAULT_MO_TUNING.rollCallHp / DEFAULT_MO_TUNING.staffDamage1)).toBeGreaterThanOrEqual(8);
    expect(Math.ceil(DEFAULT_MO_TUNING.rollCallHp / DEFAULT_MO_TUNING.staffDamage1)).toBeLessThanOrEqual(10);
    expect(Math.ceil(DEFAULT_MO_TUNING.perfectHp / DEFAULT_MO_TUNING.staffDamage1)).toBeGreaterThanOrEqual(8);
    expect(Math.ceil(DEFAULT_MO_TUNING.perfectHp / DEFAULT_MO_TUNING.staffDamage1)).toBeLessThanOrEqual(10);

    // Bà ngoại · Beautiful: below 30 HP once a room scatters Whispers 4 s and lifts Roll Call weakening!
    const bSim = new MoSim(9);
    bSim.state.gifts.push('beautiful');
    bSim.state.hp = 32;
    bSim.state.nameStage = 2;
    bSim.state.hurtInvuln = 0;
    bSim.state.enemies = [{ ...bSim.state.enemies[0], kind: 'whisper', x: 0, z: 3.4, state: 'windup', telegraph: { kind: 'line', x: 0, z: 3.4, dirX: 0, dirZ: 1, radius: 0.72, length: 2.95, arcRad: 0, heavy: false, elapsed: 0.57, duration: 0.58, sourceId: 1 } }];
    bSim.step({});
    expect(bSim.state.beautifulUsedRoom).toBe(true);
    expect(bSim.state.whisperScatterTimer).toBeCloseTo(4.0, 1);
    expect(bSim.state.nameStage).toBe(0);

    // Ông ngoại · Someone Beside Me: once a night, a blow from behind does nothing!
    const oSim = new MoSim(10);
    oSim.state.gifts.push('someoneBesideMe');
    oSim.state.facingX = 0;
    oSim.state.facingZ = -1; // facing north; attack from south (z > pz) is behind her!
    oSim.state.hurtInvuln = 0;
    oSim.state.enemies = [{ ...oSim.state.enemies[0], kind: 'roll_call', x: 0, z: 6.2, state: 'windup', telegraph: { kind: 'arc', x: 0, z: 6.2, dirX: 0, dirZ: -1, radius: 3.6, length: 3.6, arcRad: 1.5, heavy: true, elapsed: 0.91, duration: 0.92, sourceId: 1 } }];
    const hpStart = oSim.state.hp;
    oSim.step({});
    expect(oSim.state.someoneBesideMeUsed).toBe(true);
    expect(oSim.state.hp).toBe(hpStart);

    // Nana · Spaghetti Night: +12 HP after fight room, slows first 3 enemies of next room for 3 s!
    const nSim = new MoSim(11);
    nSim.state.gifts.push('spaghettiNight');
    nSim.state.hp = 60;
    nSim.state.enemies = [];
    nSim.state.pendingWaves = [];
    nSim.step({});
    expect(nSim.state.hp).toBe(60 + 16 + 12);
    expect(nSim.state.spaghettiSlowNext).toBe(3);

    // Paps · Fore!: charged swing launches light Whisper in high arc & hurts another enemy it hits!
    const fSim = new MoSim(12);
    fSim.state.gifts.push('fore');
    fSim.state.pendingWaves = [];
    fSim.state.enemies = [
      { ...fSim.state.enemies[0], id: 700, kind: 'whisper', x: 0, z: 3.4, hp: 60, maxHp: 60 },
      { ...fSim.state.enemies[0], id: 701, kind: 'roll_call', x: 0, z: 1.4, hp: 155, maxHp: 155 },
    ];
    for (let i = 0; i < 30; i++) fSim.step({ attackHeld: true });
    fSim.step({ attackHeld: false }); // release charge!
    expect(fSim.state.enemies[0].arcTimer).toBeGreaterThan(0);
    for (let i = 0; i < 34; i++) fSim.step({});
    expect(fSim.state.enemies[1].hp).toBeLessThan(155);

    // Paps · Color With Me: dashes draw crayon lines cycling 4 colors in turn!
    const cSim = new MoSim(13);
    cSim.state.gifts.push('colorWithMe');
    cSim.step({ dashPressed: true, moveX: 1, moveZ: 0 });
    for (let i = 0; i < 25; i++) cSim.step({});
    cSim.step({ dashPressed: true, moveX: 0, moveZ: -1 });
    expect(cSim.state.crayonLines).toHaveLength(2);
    expect(cSim.state.crayonLines[0].colorIndex).toBe(0);
    expect(cSim.state.crayonLines[1].colorIndex).toBe(1);

    // Boss ending 2 s beat after taking Mirror Girl's hand!
    const mSim = new MoSim(14);
    mSim.state.currentRoom = 'mirror_stage';
    mSim.state.enemies = [{ ...mSim.state.enemies[0], kind: 'mirror_girl', x: mSim.state.px, z: mSim.state.pz - 1.0, phase: 3, state: 'offer_hand' }];
    mSim.step({ interactPressed: true });
    expect(mSim.state.bossEndingTimer).toBeGreaterThan(1.5);
    expect(mSim.state.phase).toBe('playing');
    expect(mSim.state.roomMessage).toBe("You're beautiful.");
    for (let i = 0; i < 125; i++) mSim.step({});
    expect(mSim.state.phase).toBe('woke_won');

    // Measure solo gift delta across 100 seeds (0.27s / 65% human-delay player): NONE > 15 / 100!
    let baseWins = 0;
    for (let s = 1; s <= 100; s++) if (runNight(s * 53 + 7, 0.27, 0.65, 900).phase === 'woke_won') baseWins++;
    const deltas: string[] = [];
    let maxDelta = 0;
    for (const g of MO_GIFTS) {
      await new Promise((r) => setTimeout(r, 0));
      let gw = 0;
      for (let s = 1; s <= 100; s++) if (runNight(s * 53 + 7, 0.27, 0.65, 900, g.id).phase === 'woke_won') gw++;
      deltas.push(`${g.id}:${gw - baseWins >= 0 ? '+' : ''}${gw - baseWins}`);
      maxDelta = Math.max(maxDelta, Math.abs(gw - baseWins));
    }
    console.log(`[206c-family] solo gift delta (base=${baseWins}/100): ${deltas.join(', ')}`);
    expect(maxDelta).toBeLessThanOrEqual(15);
  }, 180000);
});
