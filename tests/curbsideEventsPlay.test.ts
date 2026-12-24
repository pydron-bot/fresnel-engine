import { afterEach, describe, expect, it } from 'vitest';
import type { CurbsideEvent, Stage } from '../examples/curbside-city/events/index';
import { DT, expectNoTrace, staged, town, type Town } from './helpers/curbsideTown';

// Let the test runner hear from us between tests: a minute without a word and it gives this file up.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

const running = (t: Town): Stage => t.events.director.live[0].run as unknown as Stage;
const over = (t: Town): boolean => t.events.director.live.length === 0;
const said = (t: Town, what: string | RegExp): boolean => t.log.some((l) => (typeof what === 'string' ? l.includes(what) : what.test(l)));

describe('taking part', () => {
  it('robbery: the robbers beaten, the player is thanked and the police take them away', () => {
    const t = staged('van-heist');
    t.deps.playerInCar = false;
    const m = running(t);
    t.move(m.x + 14, m.z);
    t.run(4);
    t.events.noise('shot', t.eye.x, t.eye.z, true);
    t.run(1);
    for (const p of t.crowd.pedestrians) if (p.suspect) p.mode = 'down';
    expect(t.run(90, undefined, () => over(t))).toBe(true);
    expect(said(t, 'You stopped the robbery')).toBe(true);
    expect(t.state.cash).toBe(900);
    expect(t.state.remembered).toBeGreaterThan(0);
    expectNoTrace(t);
  });

  it('robbery: taking the bags instead pays more, and is a crime', () => {
    const t = staged('van-heist');
    t.deps.playerInCar = false;
    t.run(1);
    const bag = t.events.props.things.find((b) => b.kind === 'bag')!;
    t.run(3, (w) => w.move(bag.x, bag.z), () => t.state.cash > 0);
    expect(t.state.cash).toBe(1200);
    expect(t.state.heat).toBeGreaterThan(1);
  });

  it('chase: wrecking the car they are after ends it and pays', () => {
    const t = staged('car-chase');
    t.run(2);
    const suspect = t.traffic.agents.find((a) => a.paintHex === 0x7b8288 && a.panicTimer > 20)!;
    t.move(suspect.x + 12, suspect.z);
    t.traffic.damageAgent(suspect, suspect.maxHp * 0.5, 12, true);
    expect(t.run(60, undefined, () => over(t))).toBe(true);
    expect(said(t, 'You ended the chase')).toBe(true);
    expectNoTrace(t);
  });

  it('stolen police car: taken from the thief it is the player’s, and nobody takes it back', () => {
    const t = staged('stolen-police-car');
    t.run(3);
    const car = t.traffic.agents.find((a) => a.emergency && a.panicTimer > 20)!;
    t.events.took(car);
    expect(t.run(5, undefined, () => over(t))).toBe(true);
    expect(car.sceneLocked).toBe(false);
    expectNoTrace(t);
  });

  it('a lift: the stranger gets in, says where, and pays on arrival', () => {
    const t = staged('getaway-lift');
    const who = running(t);
    t.run(30, (w) => w.towards(who, 9, 5), () => t.state.guide !== null);
    const to = t.state.guide!;
    expect(to, 'nowhere to drive to').not.toBeNull();
    expect(t.state.heat).toBeGreaterThan(0);
    t.run(90, (w) => w.towards(to, 18), () => t.state.cash > 0);
    expect(t.state.cash).toBeGreaterThanOrEqual(500);
    expect(t.run(20, undefined, () => over(t))).toBe(true);
    expectNoTrace(t);
  });

  it('a lift: a mission begun on the way takes the route over', () => {
    const t = staged('getaway-lift');
    const who = running(t);
    t.run(30, (w) => w.towards(who, 9, 5), () => t.state.guide !== null);
    t.state.busy = true;
    t.run(0.2);
    expectNoTrace(t);
    expect(t.state.cash).toBe(0);
  });

  it('street race: stop beside them, and first over the line is paid', () => {
    const t = staged('street-race');
    const at = { x: running(t).x, z: running(t).z };
    t.run(40, (w) => w.towards(at, 12, 6), () => t.state.guide !== null);
    const line = t.state.guide!;
    expect(line, 'not let in').not.toBeNull();
    t.run(4);
    expect(t.run(50, (w) => w.towards(line, 38), () => over(t) || t.state.cash > 0)).toBe(true);
    expect(said(t, 'You won the street race')).toBe(true);
    expect(t.state.cash).toBe(600);
  });

  it('burst main: whoever stands at the valve shuts it off', () => {
    const t = staged('burst-main');
    t.deps.playerInCar = false;
    t.run(3);
    const wheel = t.events.props.things.find((w) => w.color === 0xc62f2b)!;
    expect(wheel, 'no valve').toBeDefined();
    t.run(12, (w) => w.towards(wheel, 40, 0.8), () => t.state.cash > 0);
    expect(said(t, 'You shut the main off')).toBe(true);
    expect(t.state.gossip.some((l) => l.includes('passer-by'))).toBe(true);
  });

  it('light aircraft: the pilot is driven for fuel and back, pays, and takes off again', () => {
    const t = staged('plane-down');
    t.run(22);
    const plane = t.events.props.things.find((p) => p.kind === 'plane')!;
    t.run(60, (w) => w.towards(plane, 14, 7), () => t.state.guide !== null);
    const garage = t.state.guide!;
    expect(garage, 'the pilot never got in').not.toBeNull();
    t.run(60, (w) => w.towards(garage, 16), () => t.state.guide !== garage);
    t.run(60, (w) => w.towards(plane, 16, 9), () => t.state.cash > 0);
    expect(t.state.cash).toBe(750);
    expect(t.run(60, undefined, () => over(t))).toBe(true);
    expectNoTrace(t);
  });

  it('wallet: given back, its owner remembers it well; kept, badly', () => {
    for (const honest of [true, false]) {
      const t = staged('lost-wallet');
      const seen: number[] = [];
      t.events.world.hooks.remember = (_p, d) => { seen.push(d); };
      t.run(0.1);
      const purse = t.events.props.things.find((b) => b.color === 0x6b4226)!;
      t.run(3);
      t.move(purse.x, purse.z);
      t.run(0.3);
      expect(said(t, 'A wallet with $')).toBe(true);
      const owner = running(t);
      t.run(60, (w) => { if (honest) w.towards(owner, 5); else w.towards({ x: 2 * w.eye.x - owner.x, z: 2 * w.eye.z - owner.z }, 6); }, () => over(t));
      expect(said(t, honest ? 'An honest person' : 'Finders, keepers')).toBe(true);
      expect(Math.sign(seen[0])).toBe(honest ? 1 : -1);
    }
  });

  it('thief: caught up with, he drops it, and the shopkeeper is glad to have it back', () => {
    const t = staged('shop-thief');
    t.deps.playerInCar = false;
    const thief = running(t);
    t.run(30, (w) => w.towards(thief, 8), () => said(t, 'He dropped it'));
    const box = t.events.props.things.find((b) => b.kind === 'crate')!;
    t.run(20, (w) => w.towards(box, 8), () => box.gone);
    t.run(40, (w) => w.towards(running(t) ?? w.eye, 8), () => over(t));
    expect(said(t, 'You brought it back')).toBe(true);
  });

  it('bear: a horn sees it off, and one that means it hurts whoever comes too near on foot', () => {
    const t = staged('bear-bin');
    t.run(2);
    t.events.noise('horn', running(t).x, running(t).z, true);
    t.run(12, undefined, () => over(t));
    expect(said(t, 'You saw the bear off')).toBe(true);

    const u = staged('bear-bin');
    u.deps.playerInCar = false;
    u.run(0.1);
    const bin = u.events.props.things.find((b) => b.color === 0x4a5a4c)!;
    u.run(8, (w) => w.move(bin.x, bin.z));
    expect(said(u, 'Back away')).toBe(true);
    expect(u.state.hurt).toBeGreaterThan(0);
  });
});

describe('small things', () => {
  it('a broken-down car: mended by whoever looks at it, towed when nobody does', () => {
    const t = staged('breakdown');
    t.deps.playerInCar = false;
    t.run(0.2);
    const car = t.traffic.agents.find((a) => a.sceneLocked && a.hazards)!;
    const front = { x: car.x + Math.sin(car.yaw) * 3.2, z: car.z + Math.cos(car.yaw) * 3.2 };
    t.run(30, (w) => w.towards(front, 9), () => over(t));
    expect(said(t, 'You got it going again')).toBe(true);
    expect(car.sceneLocked).toBe(false);
    expect(car.hazards).toBe(false);

    const u = staged('breakdown');
    expect(u.run(170, undefined, () => over(u))).toBe(true);
    expect(u.state.cash).toBe(0);
    expectNoTrace(u);
  });

  it('a ball: thrown when a car comes, and whoever ran after it is grateful to the one that braked', () => {
    const t = staged('ball');
    const at = { x: running(t).x, z: running(t).z };
    const ball = () => t.events.props.things.find((b) => b.kind === 'ball');
    t.run(3);
    const before = { ...ball()! };
    let thrown = false;
    t.run(30, (w) => { thrown ||= ball() !== undefined && Math.hypot(ball()!.x - before.x, ball()!.z - before.z) > 2; w.towards(at, thrown ? 1 : 12, 9); }, () => over(t));
    expect(thrown).toBe(true);
    expect(said(t, 'Thanks!')).toBe(true);
    expectNoTrace(t);
  });

  it('tourists: standing still with them is a picture, and a tip', () => {
    const t = staged('tourists');
    const at = running(t);
    t.run(30, (w) => w.towards(at, 5, 3), () => over(t));
    expect(said(t, 'You took their picture')).toBe(true);
    expect(t.state.remembered).toBe(2);
  });
});

describe('the pace of it', () => {
  /** Drive round the town for `seconds`, turning where the road does. */
  const drive = (t: Town) => {
    let edge = t.graph.nearestLane(t.eye.x, t.eye.z, 60)!.edge, at = 0.5, n = 0;
    return () => {
      at += (13 * DT) / edge.length;
      if (at >= 1) {
        const outs = (t.graph.outgoing.get(edge.to) ?? []).filter((e) => e.to !== edge.from);
        edge = outs[n++ % Math.max(1, outs.length)] ?? edge;
        at = 0;
      }
      const p = t.graph.lanePosition(edge, at, 2.6);
      t.move(p.x, p.z);
    };
  };
  const history = (seed: number, seconds: number) => {
    const t = town('city', seed);
    const starts: { id: string; at: number }[] = [];
    let most = 0, near = Infinity;
    t.events.listen((n) => { if (n.kind === 'started') { starts.push({ id: n.id, at: t.deps.simTime }); const run = t.events.director.live.find((l) => l.id === n.id)!.run as unknown as Stage; near = Math.min(near, Math.hypot(run.x - t.eye.x, run.z - t.eye.z)); } });
    t.run(seconds, drive(t), () => { most = Math.max(most, t.events.director.live.length); return false; });
    return { t, starts, most, near };
  };

  it('twenty minutes of driving: something every few minutes, rarely the same twice, never in the player’s lap', () => {
    const { t, starts, most, near } = history(4, 1200);
    expect(starts.length).toBeGreaterThanOrEqual(5);
    expect(starts.length).toBeLessThanOrEqual(24);
    expect(new Set(starts.map((s) => s.id)).size).toBeGreaterThanOrEqual(starts.length * 0.6);
    expect(most).toBeLessThanOrEqual(2);
    expect(near).toBeGreaterThan(20);
    t.events.stop();
    expectNoTrace(t);
  }, 120000);

  it('is the same under the same seed, and another town under another', () => {
    const a = history(9, 300), b = history(9, 300), c = history(10, 300);
    expect(b.starts).toEqual(a.starts);
    expect(a.starts.length).toBeGreaterThan(0);
    expect(c.starts).not.toEqual(a.starts);
  }, 120000);

  it('starts nothing during a mission, and what shuts a road makes way for one', () => {
    const t = staged('city-run');
    t.run(0.1);
    expect(t.traffic.closedRoads.size).toBeGreaterThan(0);
    t.state.busy = true;
    t.run(0.3);
    expectNoTrace(t);
    t.now.held = false;
    t.run(200);
    expect(t.events.director.live).toHaveLength(0);
  }, 60000);

  it('fits a frame: the events and the everyday take well under half a millisecond', () => {
    const { t } = history(2, 120);
    expect(t.events.stepMs).toBeLessThan(0.5);
  }, 60000);
});

describe('a place’s own events', () => {
  it('are paced, listed and cleaned up like any other, and the score hears of them', () => {
    const own: CurbsideEvent = {
      id: 'regatta', title: 'Regatta', size: 'big', when: () => 1e6,
      run: (s) => (s.spot() ? (function* () { s.intensity = 0.8; s.put('cone', s.x, s.z); s.solid('buoy', { x: s.x, z: s.z, yaw: 0 }, 1, 1); yield* s.wait(5); })() : null),
    };
    const t = town('city', 3, { extra: [own] });
    const heard: string[] = [];
    t.events.listen((n) => heard.push(`${n.kind} ${n.id}`));
    expect(t.events.list.some((e) => e.id === 'regatta')).toBe(true);
    t.run(400, undefined, () => t.events.intensity > 0.7);
    expect(t.events.intensity).toBe(0.8);
    t.run(8);
    expect(heard).toEqual(expect.arrayContaining(['started regatta', 'ended regatta']));
    t.events.stop();
    expectNoTrace(t);
  }, 60000);
});

describe('the news', () => {
  it('says only what happened, where it happened, a while after, once', () => {
    const t = staged('stolen-police-car');
    t.run(90, undefined, () => over(t));
    t.log.length = 0;
    t.now.held = false;
    t.events.director.held = false;
    t.run(60);
    const news = t.log.filter((l) => /scanner .*news/i.test(l) || l.startsWith('scanner News.'));
    expect(news).toHaveLength(1);
    expect(news[0]).toContain('police car');
    expect(news[0]).toContain('the Docks');
    expect(news[0]).not.toMatch(/[{}]/);
  });
});
