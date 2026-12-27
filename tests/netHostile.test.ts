/**
 * What goes wrong on purpose and by accident between a replication server and its players (`src/experimental/net`):
 * messages nobody should send, clients that don't confirm, tokens, texts that are too long, transports that throw, and
 * the edges of ranges. The fuzz test at the end has fixed seeds and compares what everybody has in the end.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { component, field, interestByDistance, MemoryLink, replicated, ReplicationClient, ReplicationServer, type ReplicatedComponent } from '../src/experimental/index';
import { BitReader, BitWriter } from '../src/experimental/net/bits';
import { packComponent, readComponent, replicationKey, unpackComponent, writeComponent } from '../src/experimental/net/fields';
import { HELLO, INPUT as SAYS, NET_VERSION } from '../src/experimental/net/protocol';
import { GameWorld, type EntityId } from '../src/core/ecs';
import { Car, car, COMPONENTS, Crate, crate, INPUT, move, NONE, Session, type Input } from './netGame';

const full: Input = { throttle: 1, steer: 0, horn: false };
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** What only the server and the client themselves know. */
const inside = (x: unknown): any => x;

const Me = component('me', { fields: { score: field.integer(0, { min: 0, max: 1000 }), health: field.number(100, { min: 0, max: 100 }), name: field.text('', { max: 5 }), turn: field.rotation(), place: field.vector2() } });
const Go = component('go', { fields: { x: field.number(0, { min: -1, max: 1 }) } });
type Go = { x: number };
const ME = [replicated(Me, { score: {}, health: { step: 1 }, name: {}, turn: {}, place: { step: 0.01, min: -100, max: 100 } })];
/** One player, 50 ms away, with a component of each kind of field. */
function alone(play: (me: any, input: Go) => void = () => {}, step = 0.05) {
  const world = new GameWorld(), theirs = new GameWorld(), input = replicated(Go, { x: { step } });
  const move = (w: GameWorld, e: EntityId, i: Go) => play(w.getComponent(e, Me), i);
  let entity = 0;
  const server = new ReplicationServer({ world, components: ME, input, move, join: () => {
    entity = world.createEntity();
    world.addComponent(entity, Me, { score: 0, health: 100, name: 'a', turn: [0, 0, 0, 1], place: [0, 0] });
    server.add(entity);
    return entity;
  } });
  const link = new MemoryLink({ delay: 50 }), client = new ReplicationClient({ world: theirs, components: ME, input, move });
  const line = server.connect(link.to((b) => client.receive(b))), send = link.to((b) => line.receive(b));
  client.connect(send);
  const run = (ticks: number, input?: Go) => {
    for (let i = 0; i < ticks; i++) {
      link.advance(1000 / 60);
      client.update(input);
      server.update();
    }
  };
  run(60);
  return { world, server, client, link, send, run, truth: () => world.getComponent(entity, Me)!, mine: () => theirs.getComponent(client.entity!, Me)! };
}
const hello = (attempt: number, token = '', key = replicationKey(COMPONENTS, INPUT)): Uint8Array => {
  const w = new BitWriter();
  w.bits(HELLO, 3);
  w.bits(NET_VERSION, 8);
  w.bits(key, 32);
  w.whole(attempt);
  w.flag(token !== '');
  if (token) w.string(token);
  return w.done();
};
/** An INPUT as somebody would write it who doesn't use the client. */
const input = (o: { acked?: number; all?: boolean; newest: number; back?: number; inputs?: Input[] }): Uint8Array => {
  const w = new BitWriter(), all = (o.inputs ?? [full]).map((i) => packComponent(INPUT, i, undefined, 0));
  w.bits(SAYS, 3);
  w.whole(o.acked ?? 0);
  w.flag(o.all ?? false);
  w.whole(o.newest);
  w.whole(o.back ?? 0);
  w.bits(all.length - 1, 4);
  all.forEach((p, i) => writeComponent(w, INPUT, p, i ? all[i - 1] : null));
  return w.done();
};

describe('what the server says about the player’s own entity', () => {
  it('arrives when nothing here changes it: whole numbers, texts and differences of a single step', () => {
    const s = alone();
    Object.assign(s.truth(), { score: 1, health: 99, name: 'b' });
    s.run(30);
    expect(s.mine()).toMatchObject({ score: 1, health: 99, name: 'b' });
    s.truth().health = 98;
    s.run(30);
    expect(s.mine().health).toBe(98);
    expect(s.client.stats.corrections).toBe(0);
  });
  it('is no correction when the same turn is written with the other sign', () => {
    // Turns on for ever, so that every number of it is negative half of the time.
    const s = alone((me, i) => {
      const [x, y, z, w] = me.turn, a = 0.02 * i.x, [c, n] = [Math.cos(a), Math.sin(a)];
      me.turn = [x * c - z * n, y * c + w * n, z * c + x * n, w * c - y * n];
    });
    s.run(600, { x: 1 });
    expect(s.client.stats.corrections).toBeLessThan(3);
  });
  it('is drawn without a jump the wrong way, between any two ticks', () => {
    const s = new Session({}, { delay: 40 }), p = s.join();
    s.run(90);
    const me = p.client.entity!;
    s.world.each(Car, (_, c) => void (c.position = [2, 0, 0]));
    let last = 0, back = 0, most = 0;
    const look = (alpha: number) => {
      const x = p.client.view(me, Car, alpha)!.position[0];
      back = Math.max(back, last - x);
      most = Math.max(most, x - last);
      last = x;
    };
    for (let i = 0; i < 60; i++) {
      p.client.update(NONE);
      for (const a of [0, 0.5]) look(a);
      // The answer comes between two pictures.
      p.link.advance(1000 / 60);
      for (const a of [0.7, 1]) look(a);
      s.server.update();
    }
    expect(last).toBeCloseTo(2, 2);
    expect(back).toBeLessThan(0.02);
    expect(most).toBeLessThan(0.8);
  });
  it('replays only what the server hasn’t used, also when it takes several inputs as one', () => {
    const s = new Session({}, { delay: 60, seed: 5 }), p = s.join(() => full);
    s.run(150);
    // A third of a second of inputs at once: the server makes few of them and forgets the time.
    p.link.down = true;
    s.run(20);
    p.link.down = false;
    s.run(90);
    p.input = () => NONE;
    s.run(900);
    const [a, b] = [s.world, p.world].map((w) => {
      let z = 0;
      w.each(Car, (_, c) => void (z = c.position[2]));
      return z;
    });
    expect(a).toBeGreaterThan(20);
    expect(Math.abs(a - b)).toBeLessThan(0.02);
  });
});

describe('numbers at the edge', () => {
  it('stay in their range and within half a step, come back the same, and none is NaN', () => {
    const r = dice(41);
    for (let k = 0; k < 400; k++) {
      const min = (r() - 0.5) * 10 ** Math.floor(r() * 6), max = min + 0.001 + r() * 10 ** Math.floor(r() * 6), step = (max - min) / (0.3 + r() * 3000);
      const T = component('t', { fields: { x: field.number(), v: field.vector2([min, max]) } }), c = replicated(T, { x: { step, min, max }, v: { step, min, max } });
      for (const x of [min, max, min - 1, max + 1, Infinity, -Infinity, NaN, 1e300, min + step / 2, max - step / 2, min + r() * (max - min), min + r() * (max - min)]) {
        const p = packComponent(c, { x, v: [x, NaN] }, undefined, 0), w = new BitWriter(), out = { x: 0, v: [0, 0] };
        writeComponent(w, c, p, null);
        unpackComponent(c, out, readComponent(new BitReader(w.done()), c, null));
        for (const n of [out.x, ...out.v]) expect(n >= min && n <= max, `${n} in ${min} … ${max}`).toBe(true);
        expect(packComponent(c, out, undefined, 0)).toEqual(p);
        if (!Number.isNaN(x)) expect(Math.abs(out.x - Math.min(max, Math.max(min, x)))).toBeLessThanOrEqual(step / 2 + 1e-9 * Math.max(1, Math.abs(max)));
        if (x === min || x === max) expect(out.x).toBe(x);
      }
    }
  });
  it('an angle may lie anywhere: from 0 to a whole turn too', () => {
    for (const [min, max] of [[0, Math.PI * 2], [-Math.PI, Math.PI], [undefined, undefined]] as const) {
      const c = replicated(component('t', { fields: { a: field.number() } }), { a: { step: 0.001, between: 'angle', ...(max && { min, max }) } });
      for (let a = -10; a < 10; a += 0.37) {
        const out = { a: 0 };
        unpackComponent(c, out, packComponent(c, { a }, undefined, 0));
        expect(Math.abs(Math.sin((out.a - a) / 2)), `${a}`).toBeLessThan(0.0006);
      }
    }
  });
  it('an input that is no number counts as the default, not as the end of the range', () => {
    const seen: number[] = [], s = alone((_, i) => void seen.push(i.x), 0.3);
    s.run(30, { x: NaN });
    expect(new Set(seen.map(Math.abs))).toEqual(new Set([Math.abs(seen[0])]));
    expect(Math.abs(seen[0])).toBeLessThan(0.16);
    s.run(30, { x: 1 });
    expect(Math.max(...seen)).toBe(1);
  });
  it('a turn of nothing, or of NaN, is no turn', () => {
    for (const turn of [[0, 0, 0, 0], [NaN, 0, 0, 1], [Infinity, 0, 0, 0]]) {
      const c = replicated(Me, { turn: {} }), out = { turn: [9, 9, 9, 9] };
      unpackComponent(c, out, packComponent(c, { turn }, undefined, 0));
      expect(out.turn).toEqual([0, 0, 0, 1]);
    }
  });
});

describe('two builds', () => {
  it('that would read each other’s bits differently have different keys', () => {
    const key = (f: any, o: object = {}) => replicationKey([replicated(component('thing', { fields: { x: f } }), { x: o } as never)], INPUT);
    const keys = [
      key(field.choice(['a', 'b'])), key(field.choice(['a', 'b', 'c'])), key(field.choice(['b', 'a'])), key(field.text()), key(field.text('', { max: 9 })), key(field.boolean()), key(field.entity()),
      key(field.number(), { step: 1, min: 0, max: 10 }), key(field.number(), { step: 2, min: -10, max: 10 }), key(field.integer(), { min: 0, max: 10 }), key(field.rotation()), key(field.rotation(), { step: 0.01 }), key(field.rotation(), { between: 'older' }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('a text longer than its field is cut, and holds up nothing else', () => {
    const s = alone();
    Object.assign(s.truth(), { name: 'far too long', health: 5 });
    s.run(30);
    expect(s.mine()).toMatchObject({ name: 'far t', health: 5 });
    expect(s.client.stats.unusable).toBe(0);
  });
  it('an input that could never fit is refused when the game starts, and a big one is sent again less often', () => {
    const Talk = component('talk', { fields: { a: field.text('', { max: 50 }), b: field.text('', { max: 50 }) } }), world = new GameWorld();
    const game = (input: ReplicatedComponent) => ({ world, components: COMPONENTS, input, move: () => {} });
    expect(() => new ReplicationServer(game(replicated(Talk, { a: { max: 100 }, b: { max: 100 } })))).toThrow('may take 6');
    const input = replicated(Talk, { a: {}, b: {} }), server = new ReplicationServer(game(input)), link = new MemoryLink({ delay: 60 });
    const c = new ReplicationClient({ ...game(input), world: new GameWorld() }), line = server.connect(link.to((b) => c.receive(b)));
    let longest = 0;
    const send = link.to((b) => line.receive(b));
    c.connect((b) => {
      longest = Math.max(longest, b.length);
      send(b);
    });
    for (let i = 0; i < 300; i++) {
      link.advance(1000 / 60);
      c.update({ a: `${i}`.repeat(30), b: '€'.repeat(50) });
      server.update();
    }
    expect(c.state).toBe('playing');
    expect(longest).toBeGreaterThan(300);
    expect(longest).toBeLessThanOrEqual(400);
  });
});

describe('a client that isn’t ours', () => {
  /** Somebody at the other end who writes the messages by hand. */
  const stranger = (s: Session, token = '') => {
    const heard: Uint8Array[] = [], o = { closed: 0, heard };
    const line = s.server.connect((b) => void heard.push(b), () => void o.closed++);
    line.receive(hello(1, token));
    return Object.assign(o, { line, player: () => inside(s.server).players.get([...s.server.playing].at(-1)?.id) });
  };
  it('cut short anywhere, a message does nothing at all', () => {
    const s = new Session(), x = stranger(s), whole = input({ newest: 9, inputs: [full, NONE, full, { throttle: 0.5, steer: -1, horn: true }] });
    for (let n = 0; n < whole.length; n++) {
      x.line.receive(whole.slice(0, n));
      // Not to be thrown out for it here.
      for (const l of inside(s.server).lines) l.mistakes = 0;
    }
    expect(x.player().inputs).toEqual([]);
    x.line.receive(whole);
    expect(x.player().inputs.map((i: any) => i.seq)).toEqual([6, 7, 8, 9]);
  });
  it('inputs from far ahead, before the first and after the last number are nothing', () => {
    const s = new Session(), x = stranger(s);
    for (const newest of [2 ** 32 - 1, 601, 0]) x.line.receive(input({ newest, inputs: Array(16).fill(full) }));
    expect(x.player().inputs).toEqual([]);
    // As many as there may be: they become few, and the car has no more time than anybody.
    for (let n = 16; n <= 600; n += 16) x.line.receive(input({ newest: n, inputs: Array(16).fill(full) }));
    expect(x.player().inputs.length).toBeLessThanOrEqual(600);
    s.run(10);
    expect(x.player().inputs.length).toBe(0);
    let z = 0;
    s.world.each(Car, (_, c) => void (z = c.position[2]));
    expect(z).toBeLessThan(0.3);
  });
  it('that never confirms anything is let go, keeps no place and leaves nothing behind', () => {
    const left: number[] = [], s = new Session({ leave: (p) => void left.push(p.id) }), good = s.join(() => full);
    for (let i = 0; i < 200; i++) s.server.add(crate(s.world, i, 5));
    s.run(30);
    const silent = stranger(s), all = stranger(s), nobody = s.server.connect(() => {}, () => void (closed += 1));
    let closed = 0, kept = 0;
    s.run(330, (tick) => {
      silent.line.receive(input({ newest: tick }));
      all.line.receive(input({ newest: tick, all: true, acked: tick - 1 }));
      nobody.receive(input({ newest: tick }));
      for (const p of inside(s.server).players.values()) kept = Math.max(kept, p.sent.size);
    });
    expect([silent.closed, all.closed, closed]).toEqual([1, 1, 1]);
    expect(kept).toBeLessThanOrEqual(41);
    expect(left).toEqual([2, 3]);
    expect([...s.server.playing].length).toBe(1);
    expect(inside(s.server).lines.size).toBe(1);
    expect(good.client.state).toBe('playing');
  });
  it('that joins and goes, over and over, doesn’t take everybody’s places', () => {
    const s = new Session({ maxPlayers: 8 });
    for (let i = 0; i < 100; i++) {
      stranger(s).line.close();
      s.run(1);
    }
    expect([...s.server.playing].length).toBe(0);
    expect(s.world.entityCount).toBe(0);
    const p = s.join();
    s.run(30);
    expect(p.client.state).toBe('playing');
  });
  it('gets nobody’s place by guessing, and a second one with the token ends the first', () => {
    const s = new Session(), p = s.join();
    s.run(30);
    const { token } = p.client;
    for (const guess of ['0', token.slice(1), token.toUpperCase() + ' ', token.replace(/.$/, (c) => (c === '0' ? '1' : '0'))]) stranger(s, guess);
    s.run(5);
    expect([p.client.state, [...s.server.playing].filter((q) => q.id === 1 && q.connected).length]).toEqual(['playing', 1]);
    const thief = stranger(s, token);
    s.run(5);
    expect([p.client.state, p.client.refused, thief.closed]).toEqual(['refused', 'replaced', 0]);
    // Two of them on one token: one entity. The guesses that were read at all got places of their own.
    expect(s.world.countWith(Car)).toBe(4);
  });
  it('can’t reach further back for a shot than allowed, to the tick', () => {
    const s = new Session({ maxRewind: 0.1, move: () => {} }), shooter = stranger(s), box = crate(s.world, 0, 0);
    s.server.add(box);
    for (const back of [2 ** 32 - 1, 0]) {
      let deepest = 0;
      for (let i = 1; i < 40; i++) {
        // It moves a metre a tick.
        s.world.getComponent(box, Crate)!.position = [s.server.tick + 1 - 500, 0, 0];
        shooter.line.receive(input({ newest: shooter.player().seq + 5, back, acked: back ? 0 : 2 ** 31, inputs: Array(5).fill(full) }));
        s.server.update();
        const now = s.world.getComponent(box, Crate)!.position[0], then = s.server.asSeenBy(shooter.player().id, () => s.world.getComponent(box, Crate)!.position[0]);
        if (i > 20) deepest = Math.max(deepest, now - then);
      }
      expect(deepest).toBeCloseTo(back ? 6 : 1, 6);
    }
  });
  it('anything that isn’t bytes is a mistake like any other', () => {
    const s = new Session(), x = stranger(s);
    for (const odd of ['text', new ArrayBuffer(9), null, undefined, { length: 5 }, new Uint8Array(0), new Uint8Array(1e6)]) x.line.receive(odd as never);
    s.run(61);
    expect([x.closed, Number.isFinite(x.player().rate.in)]).toEqual([0, true]);
    for (let i = 0; i < 12; i++) x.line.receive(null as never);
    expect(x.closed).toBe(1);
  });
});

describe('the game around it', () => {
  it('a transport that throws ends nobody else’s tick', () => {
    const s = new Session(), good = s.join(() => full);
    let dead = false;
    const line = s.server.connect(() => {
      if (dead) throw new Error('The channel is closed.');
    });
    line.receive(hello(1));
    s.run(30);
    dead = true;
    s.run(60);
    expect(good.client.state).toBe('playing');
    expect(s.server.tick).toBe(90);
  });
  it('an error in the game’s own functions is the game’s to hear of', () => {
    const s = new Session({ join: () => {
      throw new Error('in join');
    } });
    const line = s.server.connect(() => {});
    expect(() => line.receive(hello(1))).toThrow('in join');
    expect([...s.server.playing]).toEqual([]);
    const t = new Session(), p = t.join(undefined, { appear: () => {
      throw new Error('in appear');
    } });
    expect(() => t.run(30)).toThrow('in appear');
    expect(p.client.stats.unusable).toBe(0);
  });
  it('`join` may turn somebody away', () => {
    const s: Session = new Session({ join: (p) => {
      s.server.kick(p.id);
      return car(s.world, 0, 0);
    } });
    const p = s.join();
    s.run(5);
    expect([p.client.state, p.client.refused, s.world.entityCount]).toEqual(['refused', 'removed', 0]);
  });
  it('a player whose entity is destroyed steers nothing until they get another', () => {
    const s = new Session(), p = s.join();
    s.run(30);
    const [who] = s.server.playing;
    s.world.destroyEntity(who.entity!);
    s.run(30);
    expect([who.entity, p.client.entity, p.client.state]).toEqual([null, null, 'playing']);
    const next = car(s.world, 5, 5, 'next');
    s.server.add(next);
    s.server.steer(1, next);
    s.run(30);
    expect(p.world.getComponent(p.client.entity!, Car)!.name).toBe('next');
  });
  it('a move or a step may take others out of the game, in the middle of a tick', () => {
    let kick = 0, asked = 0;
    const s: Session = new Session({
      move: (w, e, i, dt) => {
        if (kick) s.server.kick(kick);
        kick = 0;
        move(w, e, i, dt);
      },
      interest: (p) => {
        if (p.entity !== null) s.world.getComponent(p.entity, Car)!.speed += 0;
        else asked++;
        return 1;
      },
    });
    const [a, b, c] = [s.join(), s.join(), s.join()];
    s.run(30);
    kick = 2;
    s.run(5);
    expect([a, b, c].map((p) => p.client.state)).toEqual(['playing', 'refused', 'playing']);
    s.server.update(() => s.world.destroyEntity([...s.server.playing][1].entity!));
    s.run(10);
    expect(asked).toBeGreaterThan(0);
    expect([a, b, c].map((p) => p.client.entity !== null)).toEqual([true, false, false]);
  });
  it('options that make no sense say so', () => {
    for (const o of [{ tickRate: 0 }, { tickRate: 62.5 }, { sendEvery: 0 }, { maxBytes: NaN }]) expect(() => new Session(o)).toThrow('whole number');
  });
  it('begun again on the same line, the player is heard again', () => {
    const s = alone((me, i) => void (me.place = [me.place[0] + i.x * 0.1, 0]));
    s.run(300);
    s.client.connect(s.send);
    s.run(120, { x: 1 });
    expect(s.client.state).toBe('playing');
    expect(s.truth().place[0]).toBeGreaterThan(8);
    expect(s.mine().place[0]).toBeGreaterThan(s.truth().place[0]);
  });
  it('taken off the list and put on again, an entity is a new one to everybody', () => {
    const s = new Session({}, { delay: 40, loss: 0.1, seed: 9 }), box = crate(s.world, 1, 1);
    s.server.add(box);
    const p = s.join();
    s.run(60);
    const [before] = p.world.query([Crate]);
    s.server.remove(box);
    s.world.getComponent(box, Crate)!.position = [7, 0, 7];
    s.server.add(box);
    s.run(60);
    const all = p.world.query([Crate]);
    expect(all.length).toBe(1);
    expect(all[0]).not.toBe(before);
    expect(p.gone).toContain(before);
    expect(p.world.getComponent(all[0], Crate)!.position).toEqual([7, 0, 7]);
  });
  it('after the server stood still for two seconds, others are soon shown as late as before', () => {
    const s = new Session({}, { delay: 50 }), a = s.join();
    s.run(60);
    s.join(() => full);
    s.run(200);
    const late = () => s.server.tick - a.client.shownTick, before = late();
    for (let i = 0; i < 120; i++) for (const p of s.players) {
      p.link.advance(1000 / 60);
      p.client.update(NONE);
    }
    s.run(45);
    expect(Math.abs(late() - before)).toBeLessThan(3);
  });
  it('over a gap others go straight on, and never backwards', () => {
    const s = new Session({}, { delay: 30 }), a = s.join();
    s.run(30);
    s.join(() => full);
    s.run(240);
    let last = -Infinity, worst = 0, back = 0;
    const speed = () => {
      let v = 0;
      s.world.each(Car, (_, c) => void (v = Math.max(v, c.speed)));
      return v / 60;
    };
    for (let i = 0; i < 180; i++) {
      // Four snapshots in a row are lost, now and then.
      a.link.down = i % 60 < 12;
      s.run(1);
      a.world.each(Car, (_, c) => {
        if (c.name !== 'P2') return;
        if (last !== -Infinity) {
          back = Math.max(back, last - c.position[2]);
          worst = Math.max(worst, c.position[2] - last - speed());
        }
        last = c.position[2];
      });
    }
    expect(back).toBeLessThan(0.011);
    // Stood still at the edge of what is known, then there again: 23 m/s for the ticks nobody told of.
    expect(worst).toBeLessThan(speed() * 13);
  });
});

describe('what somebody may not know', () => {
  /** Everything one player hears while something happens out of sight. */
  const hear = (out: (s: Session, tick: number, far: EntityId[]) => void): string[] => {
    const at = (s: Session) => (e: EntityId) => (([x, , z]) => ({ x, z }))((s.world.getComponent(e, Car) ?? s.world.getComponent(e, Crate))!.position);
    const s: Session = new Session({ interest: (p, e, known) => interestByDistance({ radius: 50, at: at(s) })(p, e, known) }, { delay: 20, loss: 0.05, seed: 6 });
    const far: EntityId[] = [];
    for (let i = 0; i < 30; i++) s.server.add(crate(s.world, i, 10));
    for (let i = 0; i < 30; i++) far.push(crate(s.world, i, 400));
    for (const e of far) s.server.add(e);
    const p = s.join(() => full), got: string[] = [], take = p.client.receive.bind(p.client);
    p.client.receive = (b) => {
      // The welcome holds a token that nobody can foresee.
      if ((b[0] & 7) === 6) got.push([...b].join());
      take(b);
    };
    s.run(200, (tick) => out(s, tick, far));
    return got;
  };
  it('changes not a single bit of what they hear', () => {
    const calm = hear(() => {});
    const wild = hear((s, tick, far) => {
      const e = far[tick % far.length];
      if (tick % 7 === 0) s.server.remove(e);
      else if (tick % 11 === 0) s.world.destroyEntity(e);
      else if (s.world.hasEntity(e) && s.world.hasComponent(e, Crate)) Object.assign(s.world.getComponent(e, Crate)!, { position: [tick, 0, 300 + tick], color: '#123456', open: tick % 2 === 0 });
      // New ones too: only what comes into view after them has another number.
      if (tick % 5 === 0) s.server.add(crate(s.world, tick, 500));
    });
    expect(calm.length).toBeGreaterThan(50);
    expect(wild).toEqual(calm);
  });
  it('and what they no longer may know goes in portions, never in a message that is too long', () => {
    let see = 1, most = 0;
    const s = new Session({ maxBytes: 200, interest: (p, e) => (e === p.entity ? 1 : see) });
    for (let i = 0; i < 700; i++) s.server.add(crate(s.world, i / 10, 0));
    const p = s.join(), take = p.client.receive.bind(p.client);
    p.client.receive = (b) => {
      most = Math.max(most, b.length);
      take(b);
    };
    s.run(400);
    expect(p.world.countWith(Crate)).toBe(700);
    see = 0;
    s.run(60);
    expect(p.world.countWith(Crate)).toBe(0);
    expect(most).toBeLessThanOrEqual(200);
  });
  it('the list of what waits doesn’t grow with everything that ever was', () => {
    const s = new Session({ maxBytes: 80 }), p = s.join();
    for (let i = 0; i < 600; i++) {
      // Shots: there for a moment, and most are gone before their turn comes.
      const shots = [0, 1, 2, 3].map((k) => crate(s.world, k, i));
      for (const e of shots) s.server.add(e);
      s.run(1);
      for (const e of shots) s.world.destroyEntity(e);
    }
    s.run(3);
    expect(p.client.state).toBe('playing');
    expect(inside(s.server).players.get(1).debt.size).toBeLessThan(10);
  });
});

/** A whole game with everything that can happen to it, and somebody in between who bends messages. */
describe('anything in any order', () => {
  it.each([1, 2, 3, 4, 5, 6])('leaves everybody with the same picture (%s)', (seed) => {
    const r = dice(seed * 7919), pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
    const at = (e: EntityId) => (([x, , z]) => ({ x, z }))((s.world.getComponent(e, Car) ?? s.world.getComponent(e, Crate))?.position ?? [0, 0, 0]);
    const s: Session = new Session({ maxBytes: 300 + seed * 150, keepFor: 3, sendEvery: 1 + (seed % 4), interest: (p, e, known) => interestByDistance({ radius: 120, at })(p, e, known) }, { delay: 20 * seed, jitter: 30, loss: 0.08, twice: 0.05, seed });
    const things: EntityId[] = [], copied: Uint8Array[] = [], limit = 300 + seed * 150;
    let made = 0, longest = 0;
    const add = () => {
      const e = car(s.world, r() * 300 - 150, r() * 300 - 150, `T${made++}`);
      things.push(e);
      s.server.add(e);
    };
    for (let i = 0; i < 40; i++) add();
    const drive = () => {
      let now = NONE;
      return () => (r() < 0.05 ? (now = { throttle: r() * 2 - 1, steer: r() * 2 - 1, horn: r() < 0.3 }) : now);
    };
    const watch = (p: ReturnType<Session['join']>) => {
      const take = p.client.receive.bind(p.client);
      p.client.receive = (b) => {
        if ((b[0] & 7) === 6) longest = Math.max(longest, b.length);
        take(b);
      };
    };
    for (let i = 0; i < 3; i++) watch(s.join(drive()));
    let evil = s.server.connect(() => {});
    s.run(700, (tick) => {
      const e = pick(things), there = s.world.hasEntity(e);
      const what = Math.floor(r() * 16);
      if (what === 0) add();
      else if (what === 1 && there && things.length > 20) s.world.destroyEntity(e);
      else if (what === 2 && there) (s.server.remove(e), s.server.add(e));
      else if (what === 3 && there) s.world.hasComponent(e, Crate) ? s.world.removeComponent(e, Crate) : s.world.addComponent(e, Crate, { position: [...(s.world.getComponent(e, Car)?.position ?? [0, 0, 0])] as [number, number, number], velocity: [r(), r()], color: '#8a5a2a', open: r() < 0.5 });
      else if (what === 4 && there) s.world.getComponent(e, Car)!.position = [r() * 300 - 150, pick([0, 0, 0, 1e9, NaN, -Infinity]), r() * 300 - 150];
      else if (what === 5 && there) Object.assign(s.world.getComponent(e, Car)!, { yaw: pick([NaN, 1e9, -4, Infinity]), speed: -1e30 });
      else if (what === 6 && there) Object.assign(s.world.getComponent(e, Car)!, { speed: r() * 20, yaw: r() * 6 });
      else if (what === 7 && tick % 5 === 0) {
        // Gone without a word, and back with the token.
        const p = pick(s.players);
        p.close();
        if (p.client.state !== 'refused') s.connect(p);
      }
      // Somebody who has seen other people's messages sends them again, bent.
      const spoken = new BitWriter();
      for (let i = 0; i < 1 + r() * 30; i++) spoken.bits(Math.floor(r() * 256), 8);
      copied.push(r() < 0.5 ? spoken.done() : r() < 0.5 ? hello(Math.floor(r() * 3), r() < 0.3 ? 'x' : '') : input({ acked: Math.floor(r() * tick * 1.2), newest: Math.floor(r() * 900), all: r() < 0.1, back: Math.floor(r() * 2 ** 32), inputs: Array.from({ length: 1 + Math.floor(r() * 16) }, () => ({ throttle: r(), steer: r(), horn: r() < 0.5 })) }));
      const b = copied.at(-1)!;
      if (r() < 0.5 && b.length) b[Math.floor(r() * b.length)] ^= 1 << Math.floor(r() * 8);
      evil.receive(b);
      if (!inside(s.server).lines.size || tick % 100 === 0) evil = s.server.connect(() => {});
    });
    evil.close();
    // Quiet now, and a good line.
    for (const p of s.players) {
      p.input = () => NONE;
      Object.assign(inside(p.link).o, { loss: 0, jitter: 0 });
    }
    s.run(200);
    s.world.each(Car, (_, c) => void (c.speed = 0));
    s.world.each(Crate, (_, c) => void (c.velocity = [0, 0]));
    s.run(200);
    expect(longest).toBeLessThanOrEqual(limit);
    const names = (w: GameWorld, of: (e: EntityId) => boolean = () => true) => {
      const m = new Map<string, unknown>();
      for (const e of w.query([])) if (of(e)) {
        // As it is sent: what is out of range or no number is the same for all.
        const [a, b] = [Car, Crate].map((t, i) => (([d, c]) => d && (c.codecs.length ? packComponent(c, d, undefined, 0) : null))([w.getComponent<any>(e, t), COMPONENTS[i]] as const));
        m.set(w.getComponent(e, Car)!.name, [a, b]);
      }
      return m;
    };
    for (const p of s.players) {
      expect(p.client.state).toBe('playing');
      const me = [...s.server.playing].find((q) => q.id === p.client.playerId)!, sees = interestByDistance({ radius: 120, at, margin: 0 }), mayStill = interestByDistance({ radius: 120, at });
      const must = names(s.world, (e) => sees(me, e, false) > 0), may = names(s.world, (e) => mayStill(me, e, true) > 0), has = names(p.world);
      expect(must.size).toBeGreaterThan(3);
      const own = s.world.getComponent(me.entity!, Car)!.name;
      for (const [name, v] of has) if (name !== own) expect(v, name).toEqual(may.get(name));
      for (const name of must.keys()) expect(has.has(name), name).toBe(true);
      const a = s.world.getComponent(me.entity!, Car)!.position, b = p.world.getComponent(p.client.entity!, Car)!.position;
      expect(Math.hypot(...a.map((v, i) => v - b[i]))).toBeLessThan(0.05);
    }
    expect(inside(s.server).lines.size).toBe(3);
  });
});

it('what a game says about its input is what its `move` gets', () => {
  const o = { world: new GameWorld(), components: COMPONENTS, input: INPUT };
  new ReplicationServer({ ...o, move: (_w, _e, i) => void (i.throttle satisfies number, i.horn satisfies boolean) });
  // @ts-expect-error There is no such field in the input.
  new ReplicationServer({ ...o, move: (_w, _e, i) => void i.brake });
  // @ts-expect-error Nor in a component.
  expect(() => replicated(Car, { wings: {} })).toThrow('no field wings');
});

it('the guide’s example runs as it is printed', async () => {
  const text = readFileSync('docs/roadmap/replication.md', 'utf8').match(/^```ts\n([\s\S]+?)^```/m)![1];
  const engine = { ...(await import('../src/experimental/index')), GameWorld };
  const code = ts.transpileModule(text.replace(/^import [^;]*;$/gm, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const names = [...text.matchAll(/^import \{([^}]*)\} from/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim())).filter(Boolean);
  const { mine, client, server } = new Function(...names, `${code}\nreturn { mine, client, server };`)(...names.map((n) => inside(engine)[n]));
  expect([client.state, server.tick]).toEqual(['playing', 120]);
  expect(mine.speed).toBeGreaterThan(5);
  expect(mine.fuel).toBe(1);
});
