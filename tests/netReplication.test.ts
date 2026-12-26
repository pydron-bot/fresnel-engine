/** Replicated components (`src/experimental/net`): what is sent, to whom, how it is shown, and what is refused. */
import { describe, expect, it } from 'vitest';
import { component, field, interestByDistance, MemoryLink, replicated, ReplicationClient, ReplicationServer } from '../src/experimental/index';
import { BitReader, BitWriter } from '../src/experimental/net/bits';
import { packComponent, readComponent, replicationKey, unpackComponent, writeComponent } from '../src/experimental/net/fields';
import { GameWorld } from '../src/core/ecs';
import { Car, car, COMPONENTS, Crate, crate, INPUT, move, NONE, Session, type Input } from './netGame';

const full: Input = { throttle: 1, steer: 0, horn: false };
const carOf = (w: GameWorld, name: string) => {
  let found: any = null;
  w.each(Car, (e, c) => void (c.name === name && (found = { e, ...c })));
  return found;
};
/** Small random numbers that are the same every time. */
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('bits', () => {
  it('come back as they went in, and never more than there were', () => {
    const w = new BitWriter(), r0 = dice(5), said: [string, number | boolean | string][] = [];
    for (let i = 0; i < 400; i++) {
      const v = Math.floor(r0() * 2 ** (1 + Math.floor(r0() * 32)));
      for (const [k, x] of [['whole', v], ['flag', v % 2 === 1], ['string', `é${v}`]] as const) {
        (w[k] as (x: never) => void)(x as never);
        said.push([k, x]);
      }
      w.bits(v, 32);
      said.push(['bits', v]);
    }
    const r = new BitReader(w.done());
    for (const [k, x] of said) expect(k === 'bits' ? r.bits(32) : k === 'string' ? r.string(50) : (r[k as 'whole'] as () => unknown)()).toBe(x);
    expect(() => new BitReader(new Uint8Array(2)).bits(17)).toThrow();
    expect(() => new BitReader(new Uint8Array(20).fill(255)).whole()).toThrow();
  });
});

describe('fields', () => {
  const All = component('all', { fields: {
    at: field.vector3(), turn: field.rotation(), angle: field.number(), count: field.integer(0, { min: 0, max: 100 }), on: field.boolean(), kind: field.choice(['road', 'police', 'van']), paint: field.color(), note: field.text('', { max: 20 }), aims: field.entity(),
    lights: field.group({ watts: field.number(50, { min: 0, max: 500 }) }),
  } });
  const c = replicated(All, { at: { step: 0.01, min: -500, max: 500 }, turn: {}, angle: { step: 0.001, between: 'angle' }, count: {}, on: {}, kind: {}, paint: {}, note: {}, aims: {}, 'lights.watts': { step: 1 } });
  const blank = () => ({ at: [0, 0, 0], turn: [0, 0, 0, 1], angle: 0, count: 0, on: false, kind: 'road', paint: '#ffffff', note: '', aims: null, lights: { watts: 0 } });

  it('of every kind arrive to within their step, whole and as a change', () => {
    const r = dice(9);
    let before = packComponent(c, blank(), undefined, 0), known = before;
    for (let i = 0; i < 300; i++) {
      const q = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...q);
      const now = { at: [r() * 900 - 450, r() * (i % 3), -r()], turn: q.map((x) => x / l), angle: r() * 20 - 10, count: Math.floor(r() * 101), on: r() < 0.5, kind: ['road', 'police', 'van'][i % 3], paint: `#${Math.floor(r() * 2 ** 24).toString(16).padStart(6, '0')}`, note: `№${i}`, aims: i % 2 ? 'e-0123456789abcdef' : null, lights: { watts: r() * 500 } };
      const p = packComponent(c, now, before, i), w = new BitWriter(), out = blank() as any;
      writeComponent(w, c, p, i % 5 ? before : null);
      known = readComponent(new BitReader(w.done()), c, i % 5 ? known : null);
      expect(known).toEqual(p);
      unpackComponent(c, out, known);
      now.at.forEach((x, k) => expect(Math.abs(out.at[k] - x)).toBeLessThanOrEqual(0.0051));
      expect(Math.abs(out.turn.reduce((n: number, x: number, k: number) => n + x * now.turn[k], 0))).toBeGreaterThan(0.99999);
      expect(Math.abs(Math.sin((out.angle - now.angle) / 2))).toBeLessThan(0.001);
      expect({ ...out, at: 0, turn: 0, angle: 0, lights: 0 }).toEqual({ ...now, at: 0, turn: 0, angle: 0, lights: 0 });
      before = p;
    }
  });
  it('that don’t change cost one bit each, and one that isn’t due waits', () => {
    const a = packComponent(COMPONENTS[1], { position: [1, 0, 1], velocity: [0, 0], color: '#112233', open: false }, undefined, 0);
    expect(packComponent(COMPONENTS[1], { position: [1.001, 0, 1], velocity: [0, 0], color: '#445566', open: false }, a, 1)).toBe(a);
    expect(packComponent(COMPONENTS[1], { position: [1, 0, 1], velocity: [0, 0], color: '#445566', open: false }, a, 6)).not.toBe(a);
    const w = new BitWriter();
    writeComponent(w, COMPONENTS[1], a, a);
    expect(w.length).toBe(4);
  });
  it('that can’t be replicated, or lack a step or a range, say so at once', () => {
    const Odd = component('odd', { fields: { n: field.number(), list: field.list(field.number()), map: field.map(field.number()) } });
    expect(() => replicated(Odd, { n: { min: 0, max: 1 } })).toThrow('odd.n: say how finely');
    expect(() => replicated(Odd, { n: { step: 0.1 } })).toThrow('between which values');
    expect(() => replicated(Odd, { n: { step: 1e-9, min: 0, max: 1e6 } })).toThrow('doesn’t fit');
    expect(() => replicated(Odd, { list: {} } as never)).toThrow('can’t be replicated');
    expect(() => replicated(Odd, { gone: {} } as never)).toThrow('has no field gone');
    expect(() => replicated(Odd, {})).toThrow('at least one');
    expect(() => replicated(Odd, { n: { step: 0.1, min: 0, max: 1, every: 0 } })).toThrow('every');
  });
  it('a game with another step, range or field has another key', () => {
    const keys = [
      { x: { step: 0.1, min: 0, max: 10 } }, { x: { step: 0.2, min: 0, max: 10 } }, { x: { step: 0.1, min: 0, max: 12 } }, { x: { step: 0.1, min: 0, max: 10, every: 2 } }, { x: { step: 0.1, min: 0, max: 10 }, y: { step: 0.1, min: 0, max: 10 } },
    ].map((f) => replicationKey([replicated(component('thing', { fields: { x: field.number(), y: field.number() } }), f)], INPUT));
    expect(new Set(keys).size).toBe(5);
  });
});

describe('a player', () => {
  it('sees what is there, only the fields that are replicated, and what is gone', () => {
    const s = new Session(), box = crate(s.world, 4, 9);
    s.server.add(box);
    const p = s.join();
    s.run(40);
    expect(p.client.state).toBe('playing');
    expect(p.client.entity).not.toBeNull();
    expect(carOf(p.world, 'P1').secret).toBe('only here');
    let seen: any;
    p.world.each(Crate, (_, c) => void (seen = c));
    expect(seen.position).toEqual([4, 0, 9]);
    s.world.getComponent(box, Crate)!.open = true;
    s.world.removeComponent(box, Crate);
    s.world.addComponent(box, Car, { position: [1, 0, 1], yaw: 0, speed: 0, name: 'was a box', secret: '' });
    s.run(30);
    expect(p.world.countWith(Crate)).toBe(0);
    expect(carOf(p.world, 'was a box')).not.toBeNull();
    s.world.destroyEntity(box);
    s.run(30);
    expect(carOf(p.world, 'was a box')).toBeNull();
    expect(p.seen.length).toBe(2);
    expect(p.gone.length).toBe(1);
  });

  it('moves at once, long before the server could have answered', () => {
    const s = new Session({}, { delay: 100 }), go = { on: false }, p = s.join(() => (go.on ? full : NONE));
    s.run(90);
    go.on = true;
    s.run(4);
    expect(p.world.getComponent(p.client.entity!, Car)!.speed).toBeGreaterThan(0.5);
    expect(carOf(s.world, 'P1').speed).toBe(0);
  });

  it('is put right when the server knows better, smoothly to look at', () => {
    const s = new Session({}, { delay: 40 }), p = s.join();
    s.run(90);
    const me = p.client.entity!, mine = carOf(s.world, 'P1').e;
    s.world.getComponent(mine, Car)!.position = [2, 0, 0];
    let last = p.client.view(me, Car)!.position[0], most = 0, sim = 0;
    s.run(60, () => {
      const x = p.client.view(me, Car)!.position[0];
      most = Math.max(most, Math.abs(x - last));
      last = x;
      sim = p.world.getComponent(me, Car)!.position[0];
    });
    expect(sim).toBeCloseTo(2, 2);
    expect(last).toBeCloseTo(2, 2);
    expect(most).toBeLessThan(0.8);
    // Too far to slide: there at once.
    s.world.getComponent(mine, Car)!.position = [90, 0, 0];
    s.run(12);
    expect(p.client.view(me, Car)!.position[0]).toBeCloseTo(90, 1);
  });

  it('sees between two ticks on a fast screen', () => {
    const s = new Session(), p = s.join(() => full);
    s.run(90);
    const me = p.client.entity!, z = [0, 0.5, 1].map((a) => p.client.view(me, Car, a)!.position[2]);
    expect(z[1]).toBeCloseTo((z[0] + z[2]) / 2, 6);
    expect(z[2]).toBeGreaterThan(z[0] + 0.1);
  });
});

describe('others', () => {
  it('move evenly over a line that jitters and loses', () => {
    const s = new Session({}, { delay: 60, jitter: 40, loss: 0.1, twice: 0.05, seed: 3 }), a = s.join();
    s.run(60);
    s.join(() => full);
    s.run(200);
    let last: number | null = null, worst = 0, back = 0;
    s.run(240, () => {
      const c = carOf(a.world, 'P2'), v = carOf(s.world, 'P2').speed / 60;
      if (last !== null) {
        worst = Math.max(worst, Math.abs(c.position[2] - last - v));
        if (c.position[2] < last - 0.02) back++;
      }
      last = c.position[2];
    });
    expect(back).toBe(0);
    expect(worst).toBeLessThan(0.35);
  });
});

describe('who gets to know what', () => {
  const near = (radius: number) => {
    const s: Session = new Session({ interest: (p, e, known) => interestByDistance({ radius, at: (x) => (([x0, , z0]) => ({ x: x0, z: z0 }))((s.world.getComponent(x, Car) ?? s.world.getComponent(x, Crate))!.position) })(p, e, known) });
    return s;
  };
  it('goes by distance, without flicker at the edge', () => {
    const s = near(50), box = crate(s.world, 0, 100);
    s.server.add(box);
    const p = s.join();
    s.run(40);
    expect(p.world.countWith(Crate)).toBe(0);
    const put = (z: number) => {
      s.world.getComponent(box, Crate)!.position = [0, 0, z];
      s.run(20);
      return p.world.countWith(Crate);
    };
    expect([put(49), put(55), put(49), put(56), put(60), put(55)]).toEqual([1, 1, 1, 1, 0, 0]);
  });
  it('never puts a byte about the rest on the line', () => {
    const s = near(50), hidden = car(s.world, 0, 400, 'HIDDEN-ONE'), got: Uint8Array[] = [];
    s.server.add(hidden);
    const p = s.join(), hear = p.client.receive.bind(p.client);
    p.client.receive = (b) => {
      got.push(b);
      hear(b);
    };
    s.run(200);
    // At every one of the eight places a text can begin within a byte.
    const said = (needle: string) => got.some((b) => [0, 1, 2, 3, 4, 5, 6, 7].some((o) => String.fromCharCode(...b.map((x, i) => ((x >> o) | ((b[i + 1] ?? 0) << (8 - o))) & 255)).includes(needle)));
    expect(said('P1')).toBe(true);
    expect(said('HIDDEN')).toBe(false);
  });
  it('comes in portions, the nearest first, when there is a lot', () => {
    const s = near(500);
    for (let i = 0; i < 300; i++) s.server.add(crate(s.world, 0, 5 + i));
    const p = s.join();
    let longest = 0;
    const hear = p.client.receive.bind(p.client);
    p.client.receive = (b) => {
      longest = Math.max(longest, b.length);
      hear(b);
    };
    let first: number[] = [];
    s.run(60, () => {
      if (first.length || !p.world.countWith(Crate)) return;
      p.world.each(Crate, (_, c) => void first.push(c.position[2]));
    });
    expect(Math.max(...first)).toBeLessThan(first.length + 8);
    expect(p.world.countWith(Crate)).toBe(300);
    expect(longest).toBeLessThanOrEqual(1200);
  });
});

describe('coming and going', () => {
  it('somebody who joins late gets everything, and nobody else notices', () => {
    const s = new Session({}, { delay: 50, loss: 0.05 }), a = s.join(() => full);
    s.server.add(crate(s.world, 9, 9));
    s.run(400);
    const b = s.join(undefined, {});
    s.run(80);
    expect(carOf(b.world, 'P1').position[2]).toBeGreaterThan(20);
    expect(b.world.countWith(Crate)).toBe(1);
    expect(a.client.stats.unusable).toBe(0);
  });
  it('after a break the same place is there again, but only with the token', () => {
    const s = new Session({ keepFor: 10 }, { delay: 30 }), p = s.join(() => full);
    s.run(200);
    const { token, playerId } = p.client, z = carOf(s.world, 'P1').position[2];
    p.link.down = true;
    p.close();
    s.run(60 * 6);
    expect(p.client.state).toBe('lost');
    expect(p.client.entity).toBeNull();
    p.link.down = false;
    s.connect(p);
    s.run(60);
    expect([p.client.state, p.client.playerId, p.client.token]).toEqual(['playing', playerId, token]);
    expect(carOf(p.world, 'P1').position[2]).toBeGreaterThan(z);
    const thief = s.join(undefined, { token: token.replace(/./, (c) => (c === '0' ? '1' : '0')) });
    s.run(60);
    expect(thief.client.playerId).not.toBe(playerId);
    // And from another window: the old one is told.
    const again = s.join(undefined, { token });
    s.run(60);
    expect(again.client.playerId).toBe(playerId);
    expect([p.client.state, p.client.refused]).toEqual(['refused', 'replaced']);
  });
  it('a place isn’t kept for ever, and is free at once when somebody leaves', () => {
    const left: number[] = [], s = new Session({ keepFor: 2, maxPlayers: 2, leave: (p) => void left.push(p.id) }), a = s.join(), b = s.join();
    s.run(30);
    const c = s.join();
    s.run(30);
    expect(c.client.refused).toBe('full');
    a.client.leave();
    s.run(5);
    expect(left).toEqual([1]);
    expect(carOf(s.world, 'P1')).toBeNull();
    b.link.down = true;
    s.run(60 * 8);
    expect(left).toEqual([1, 2]);
    expect(s.world.entityCount).toBe(0);
  });
  it('another build of the game isn’t let in', () => {
    const s = new Session(), link = new MemoryLink(), world = new GameWorld();
    const c = new ReplicationClient({ world, components: [COMPONENTS[0]], input: INPUT, move });
    const up = s.server.connect(link.to((b) => c.receive(b)));
    c.connect(link.to((b) => up.receive(b)));
    link.advance(1);
    link.advance(1);
    expect([c.state, c.refused]).toEqual(['refused', 'version']);
  });
});

describe('a shot', () => {
  // The second: on a server that has been running for a month.
  it.each([0, 155_000_000])('is judged by what whoever fired it saw, and leaves everything as it was (from tick %s)', (begin) => {
    const s = new Session({}, { delay: 75, seed: 4 });
    s.server.tick = begin;
    const a = s.join();
    s.run(60);
    s.join(() => full);
    s.run(150);
    const target = carOf(s.world, 'P2').e, live = s.world.getComponent(target, Car)!, at = live.position, z = () => s.world.getComponent(target, Car)!.position[2];
    // Where the shooter sees it now is where the server has it when that input is played, some ticks on.
    const seen = carOf(a.world, 'P2').position[2];
    let judged = 0, real = 0, best = Infinity;
    s.run(30, () => {
      const there = s.server.asSeenBy(1, z);
      if (Math.abs(there - seen) < best) {
        best = Math.abs(there - seen);
        judged = there;
        real = z();
      }
    });
    expect(best).toBeLessThan(0.25);
    expect(real - judged).toBeGreaterThan(2.5);
    expect(s.world.getComponent(target, Car)).toBe(live);
    expect(at).not.toBe(live.position);
    const before = structuredClone(live);
    expect(() => s.server.asSeenBy(1, () => { throw new Error('in the middle of it'); })).toThrow('in the middle');
    expect(live).toEqual(before);
  });
  it('is never judged from further back than allowed, whatever a player claims', () => {
    const s = new Session({ maxRewind: 0.2 }, { delay: 400 });
    s.join();
    s.run(100);
    s.join(() => full);
    s.run(170);
    const target = carOf(s.world, 'P2').e, z = () => s.world.getComponent(target, Car)!.position[2], speed = carOf(s.world, 'P2').speed;
    expect(z() - s.server.asSeenBy(1, z)).toBeLessThan(speed * 0.2 + 0.5);
    expect(z() - s.server.asSeenBy(1, z)).toBeGreaterThan(speed * 0.1);
  });
});

describe('what a player sends is not believed', () => {
  it('more inputs than there is time don’t make anybody faster', () => {
    const s = new Session(), honest = s.join(() => full), greedy = s.join(() => full);
    const step = greedy.client.update.bind(greedy.client);
    greedy.client.update = (i) => {
      for (let k = 0; k < 3; k++) step(i);
    };
    s.run(300);
    expect(honest.client.state).toBe('playing');
    expect(carOf(s.world, 'P2').position[2]).toBeLessThanOrEqual(carOf(s.world, 'P1').position[2] + 1);
  });
  it('no input lies outside its range, however it was made', () => {
    const seen: Input[] = [], s = new Session({ move: (w, e, i, dt) => {
      seen.push(i);
      move(w, e, i, dt);
    } });
    s.join(() => ({ throttle: 1e9, steer: NaN, horn: 'yes' as never }));
    s.run(60);
    expect(seen.length).toBeGreaterThan(30);
    for (const i of seen) {
      expect(Math.abs(i.throttle)).toBeLessThanOrEqual(1);
      expect(Math.abs(i.steer)).toBeLessThanOrEqual(1);
      expect(typeof i.horn).toBe('boolean');
    }
  });
  it('noise, bent messages and floods end the connection and harm nobody', () => {
    const s = new Session(), good = s.join(() => full), r = dice(77);
    s.run(60);
    let closed = 0;
    for (let k = 0; k < 60; k++) {
      const line = s.server.connect(() => {}, () => void closed++);
      for (let i = 0; i < 40; i++) line.receive(Uint8Array.from({ length: Math.floor(r() * 600) }, () => Math.floor(r() * 256)));
    }
    // A real player's messages with single bits turned, sent over a line of their own.
    const sent: Uint8Array[] = [], bent = new ReplicationClient<Input>({ world: new GameWorld(), components: COMPONENTS, input: INPUT, move });
    const line = s.server.connect((b) => bent.receive(b), () => void closed++);
    bent.connect((b) => void sent.push(b));
    for (let i = 0; i < 500; i++) {
      bent.update(full);
      for (const b of sent.splice(0)) {
        if (i % 3 === 0) b[Math.floor(r() * b.length)] ^= 1 << Math.floor(r() * 8);
        line.receive(b);
      }
      s.run(1);
    }
    expect(closed).toBeGreaterThan(50);
    expect(good.client.state).toBe('playing');
    expect(good.client.stats.unusable).toBe(0);
    s.world.each(Car, (_, c) => void expect(c.position.every(Number.isFinite)).toBe(true));
  });
  it('and a client survives a server that talks nonsense', () => {
    const r = dice(31), s = new Session(), p = s.join();
    s.run(60);
    for (let i = 0; i < 2000; i++) {
      const b = Uint8Array.from({ length: 1 + Math.floor(r() * 200) }, () => Math.floor(r() * 256));
      // As if they were snapshots: those are the ones with much in them to get wrong.
      b[0] = (b[0] & 0xf8) | 6;
      p.client.receive(b);
    }
    expect(p.client.stats.unusable).toBeGreaterThan(1000);
    s.run(200);
    expect(p.client.state).toBe('playing');
    // And hears the truth again.
    s.world.getComponent(carOf(s.world, 'P1').e, Car)!.position = [3, 0, 4];
    s.run(60);
    expect(carOf(p.world, 'P1').position).toEqual([3, 0, 4]);
  });
});

it('a press isn’t lost when inputs pile up after a pause', () => {
  let horns = 0;
  const s = new Session({ move: (w, e, i, dt) => {
    if (i.horn) horns++;
    move(w, e, i, dt);
  } }, { delay: 20 });
  const p = s.join((t) => ({ throttle: 0, steer: 0, horn: t === 100 }));
  s.run(95);
  // Nothing gets out for a while, then all of it at once.
  p.link.down = true;
  s.run(8);
  p.link.down = false;
  s.run(60);
  expect(horns).toBeGreaterThan(0);
});

it('a server alone costs nothing it shouldn’t: no player, no message', () => {
  const world = new GameWorld(), server = new ReplicationServer({ world, components: COMPONENTS, input: INPUT, move });
  server.add(crate(world, 0, 0));
  for (let i = 0; i < 100; i++) server.update();
  expect(server.tick).toBe(100);
  expect([...server.playing]).toEqual([]);
});
