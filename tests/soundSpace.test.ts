import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { CollisionWorld, SoundKit, SoundSpace, WideSound, hear, locate, type Collider, type Ear, type PlaceOptions, type SoundLaw, type SoundSpaceOptions } from '../src/index';
import { passingPitch } from '../src/audio/soundSpace';
import { FakeAudio, type FakeNode, type FakeParam } from './helpers/fakeAudio';

const ear = (o: Partial<Ear> = {}): Ear => ({ x: 0, y: 1.6, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0, ...o });
const at = (e: Ear, x: number, y: number, z: number, near = 8, far = 90) => locate(e, x, y, z, near, far, { gain: 0, pan: 0, cutoff: 0 });
const db = (a: number, b: number): number => 20 * Math.log10(a / b);

function space(o: SoundSpaceOptions = {}, e: Partial<Ear> = {}) {
  const audio = new FakeAudio(), out = audio.node('out');
  const s = new SoundSpace(audio.context, out as unknown as AudioNode, o);
  Object.assign(s.ear, ear(e));
  const run = (seconds: number, each?: (t: number) => void, dt = 1 / 60): void => {
    for (let t = 0; t < seconds; t += dt) {
      audio.currentTime += dt;
      s.frame(dt);
      each?.(audio.currentTime);
    }
  };
  s.frame(0);
  return { audio, out, s, run };
}
const param = (node: AudioNode, name: string): FakeParam => (node as unknown as FakeNode)[name] as FakeParam;
const after = (node: AudioNode): FakeNode => [...(node as unknown as FakeNode).to][0] as FakeNode;
/** The gain and panner a placed sound's low-pass leads to. */
const chain = (v: { input: AudioNode }) => {
  const gain = after(v.input), pan = [...gain.to][0] as FakeNode;
  return { cutoff: param(v.input, 'frequency'), gain: gain.gain as FakeParam, pan: pan.pan as FakeParam };
};

describe('where a sound is heard', () => {
  it('is louder near by, on its own side, and dulled behind', () => {
    const e = ear();
    expect(at(e, 0, 1.6, 5)).toMatchObject({ gain: 1, pan: 0 });
    // Looking along +z, −x is to the right.
    expect(at(e, -20, 1.6, 0).pan).toBeCloseTo(0.8);
    expect(at(e, 20, 1.6, 0).pan).toBeCloseTo(-0.8);
    expect(at(e, 0, 1.6, 90).gain).toBe(0);
    expect(at(e, 0, 1.6, 40).gain).toBeLessThan(0.25);
    const keen = ear({ behind: 1 });
    expect(at(keen, 0, 1.6, -20).cutoff / at(keen, 0, 1.6, 20).cutoff).toBeCloseTo(0.55);
    expect(at(keen, 20, 1.6, 0).cutoff).toBeCloseTo(at(e, 20, 1.6, 0).cutoff);
  });

  it('counts height in the distance, and draws what is overhead to the middle', () => {
    const e = ear();
    expect(at(e, 10, 41.6, 0).gain).toBeCloseTo(at(e, Math.hypot(10, 40), 1.6, 0).gain);
    expect(Math.abs(at(e, 10, 41.6, 0).pan)).toBeLessThan(0.25);
    expect(at(e, 20, NaN, 0)).toEqual(at(e, 20, 1.6, 0));
  });

  it('`hear` gives the numbers it always gave', () => {
    const h = { gain: 0, pan: 0, cutoff: 0 };
    for (const [x, z, near, far] of [[3, 4, 8, 90], [30, -12, 8, 90], [-70, 55, 14, 230], [0.2, 0.1, 5, 40], [200, 0, 8, 90]]) {
      const d = Math.hypot(x, z), t = Math.min(1, Math.max(0, (d - near) / (far - near)));
      hear(0, 0, 0.6, 0.8, x, z, near, far, h);
      expect(h.gain).toBeCloseTo(d <= near ? 1 : (near / d) * (1 - t * t), 10);
      expect(h.cutoff).toBeCloseTo(18000 * 0.1 ** t, 6);
      expect(h.pan).toBeCloseTo(d < 0.5 ? 0 : ((-x * 0.8 + z * 0.6) / d) * 0.8 * Math.min(1, d / near), 10);
    }
  });
});

describe('the listener', () => {
  it('follows a turn the same at 30, 60 and 120 frames a second, and lags a steady one by its ease', () => {
    for (const hz of [30, 60, 120]) {
      const { s } = space({}, { ease: 0.2 });
      let a = 0;
      for (let i = 0; i < hz * 3; i++) {
        a += Math.PI / 2 / hz;
        s.ear.dirX = Math.sin(a);
        s.ear.dirZ = Math.cos(a);
        s.frame(1 / hz);
      }
      const lag = ((a - Math.atan2(s.facing.dirX, s.facing.dirZ)) * 180) / Math.PI;
      expect(((lag % 360) + 360) % 360).toBeGreaterThan(16);
      expect(((lag % 360) + 360) % 360).toBeLessThan(20);
    }
  });

  it('a shaking camera does not shake the sound', () => {
    const { s } = space({}, { ease: 0.2 });
    let least = 1, most = -1;
    for (let i = 0; i < 240; i++) {
      const a = (2 * Math.PI) / 180 * Math.sin((i / 60) * 2 * Math.PI * 10);
      s.ear.dirX = Math.sin(a);
      s.ear.dirZ = Math.cos(a);
      s.frame(1 / 60);
      const { pan } = at(s.facing, 0, 1.6, 40);
      if (i > 60) [least, most] = [Math.min(least, pan), Math.max(most, pan)];
    }
    expect(most - least).toBeLessThan(0.01);
  });

  it('turns the shorter way round, and jumps to it after a long gap', () => {
    const { s } = space({}, { ease: 0.2, dirX: Math.sin(3), dirZ: Math.cos(3) });
    s.ear.dirX = Math.sin(-3);
    s.ear.dirZ = Math.cos(-3);
    for (let i = 0; i < 10; i++) {
      s.frame(1 / 60);
      expect(s.facing.dirZ).toBeLessThan(-0.98);
    }
    s.ear.dirX = 1;
    s.ear.dirZ = 0;
    s.frame(0.8);
    expect(s.facing.dirX).toBeCloseTo(1);
  });
});

describe('pitch', () => {
  it('a siren at 25 m/s goes from 1.3 semitones up to 1.2 down as it passes', () => {
    const semitones = (z: number) => 12 * Math.log2(passingPitch(ear(), 6, z, 0, 25));
    expect(semitones(-200)).toBeCloseTo(1.3, 1);
    expect(semitones(200)).toBeCloseTo(-1.2, 1);
    expect(Math.abs(semitones(0))).toBeLessThan(0.01);
    expect(passingPitch(ear({ vz: 25 }), 0, 100, 0, 25)).toBeCloseTo(1);
  });

  it('comes only from speeds it is given: not from a jump', () => {
    const { audio, s, run } = space();
    const v = s.place({ x: 50, z: 0, loop: true, far: 900 })!, rate = audio.createBufferSource().playbackRate as FakeParam;
    v.pitch(rate as unknown as AudioParam, 1);
    run(0.3);
    v.move(-450, 1.6, 0);
    run(0.3);
    expect(rate.events).toHaveLength(0);
    v.move(-450, 1.6, 0, 30, 0);
    run(0.3);
    expect(rate.at(audio.currentTime)).toBeGreaterThan(1.05);
  });
});

describe('voices', () => {
  it('sixty sources stay within the limit, and the loudest are the ones playing', () => {
    const { s, run } = space({ voices: 16, loops: 10 });
    const held = new Map<number, ReturnType<SoundSpace['place']>>();
    let most = 0;
    run(3, () => {
      for (let i = 0; i < 60; i++) if (!held.get(i)?.live) held.set(i, s.place({ x: 9 + i, z: 0, loop: i % 2 === 0 }));
      most = Math.max(most, s.count);
    });
    expect(most).toBe(16);
    const playing = [...held].filter(([, v]) => v?.live).map(([i]) => i);
    expect(playing).toHaveLength(16);
    expect(Math.max(...playing)).toBeLessThan(20);
  });

  it('a louder sound takes the voice of the least audible, which fades; a fainter one gets none', () => {
    const { audio, s, run } = space({ voices: 3 });
    const [a, b, c] = [10, 60, 20].map((x) => s.place({ x, z: 0 })!);
    run(0.1);
    expect(s.place({ x: 70, z: 0 })).toBeNull();
    const gain = chain(b).gain;
    expect(s.place({ x: 12, z: 0 })).not.toBeNull();
    expect([a.live, b.live, c.live]).toEqual([true, false, true]);
    expect(gain.at(audio.currentTime + 0.03)).toBeLessThan(0.01 * gain.at(audio.currentTime));
  });

  it('loops leave room for a gunshot', () => {
    const { s } = space({ voices: 6, loops: 4 });
    for (let i = 0; i < 6; i++) s.place({ x: 0, z: 5, loop: true });
    expect(s.count).toBe(4);
    expect(s.place({ x: 60, z: 0 })).not.toBeNull();
  });

  it('two that are nearly as loud do not take turns', () => {
    const { s, run } = space({ voices: 1, loops: 1 });
    const first = s.place({ x: 20, z: 0, loop: true })!;
    let swaps = 0;
    run(2, (t) => {
      first.move(20 + Math.sin(t * 9), NaN, 0);
      if (s.place({ x: 19.5, z: 0, loop: true })) swaps++;
    });
    expect(swaps).toBe(0);
  });

  it('a recording that passes by itself is heard from where it began; others are left behind', () => {
    const { audio, s, run } = space({}, { vz: 30 });
    const by = chain(s.place({ x: 4, z: 0, fixed: true })!), other = chain(s.place({ x: 4, z: 0 })!);
    run(0.7, (t) => { s.ear.z = 30 * t; });
    expect(by.gain.at(audio.currentTime)).toBe(1);
    expect(other.gain.at(audio.currentTime)).toBeLessThan(0.5);
  });

  it('nothing under the level of hearing takes a voice, and a used voice is used again', () => {
    const { audio, s, run } = space();
    expect(s.place({ x: 400, z: 0 })).toBeNull();
    const play = () => s.place({ x: 10, z: 0 })!.keep(audio.currentTime + 0.4);
    for (let i = 0; i < 5; i++) play();
    run(0.5);
    const nodes = audio.nodes.length;
    for (let n = 0; n < 40; n++) {
      for (let i = 0; i < 5; i++) play();
      run(0.5);
    }
    expect(audio.nodes).toHaveLength(nodes);
    expect(s.count).toBe(0);
  });

  it('what has ended makes room also while no frame runs, as in a menu', () => {
    const { audio, s } = space({ voices: 2 });
    for (let i = 0; i < 60; i++) {
      audio.currentTime += 1;
      const v = i % 2 ? s.place({ x: 10, z: 0 }) : s.place({});
      expect(v).not.toBeNull();
      v!.keep(audio.currentTime + 0.1);
    }
  });

  it('a voice used again starts at its own side and level, not at those of the last one', () => {
    const { audio, s, run } = space();
    const a = s.place({ x: 20, z: 0 })!;
    a.keep(0.5);
    run(0.25);
    a.move(-20, NaN, 0);
    run(0.4);
    const b = s.place({ x: 3, z: 5 })!;
    expect(b.input).toBe(a.input);
    const c = chain(b), want = at(s.facing, 3, NaN, 5);
    expect(c.pan.at(audio.currentTime)).toBeCloseTo(want.pan);
    expect(c.gain.at(audio.currentTime)).toBeCloseTo(want.gain);
    expect(c.cutoff.at(audio.currentTime)).toBeCloseTo(want.cutoff);
  });
});

describe('walls', () => {
  it('dull and soften what is behind them, gradually both ways, and never test more lines than allowed', () => {
    let wall = false, rays = 0;
    const walls = { blocked: () => (rays++, wall) };
    const { audio, s, run } = space({ walls, rays: 2 });
    const v = s.place({ x: 20, z: 0, loop: true, near: 20 })!;
    run(1);
    const c = chain(v), open = { gain: c.gain.at(audio.currentTime), cutoff: c.cutoff.at(audio.currentTime) };
    expect(open.gain).toBeCloseTo(1, 1);
    wall = true;
    let before = open.cutoff, longest = 1;
    run(1, (t) => {
      const now = c.cutoff.at(t);
      expect(now).toBeLessThanOrEqual(before + 1e-6);
      longest = Math.min(longest, now / before);
      before = now;
    });
    expect(longest).toBeGreaterThan(0.6);
    expect(c.cutoff.at(audio.currentTime)).toBeLessThan(950);
    expect(c.gain.at(audio.currentTime)).toBeCloseTo(0.4, 1);
    wall = false;
    run(1);
    expect(c.cutoff.at(audio.currentTime)).toBeGreaterThan(0.95 * open.cutoff);
    for (let i = 0; i < 12; i++) s.place({ x: 20 + i, z: 0, loop: true });
    rays = 0;
    run(1 / 60);
    expect(rays).toBeLessThanOrEqual(2);
    rays = 0;
    for (let i = 0; i < 9; i++) s.place({ x: 12 + i, z: 0 });
    expect(rays).toBe(4);
  });

  it('a quiet sound is looked at too while a loud one plays, and is dulled and clears again', () => {
    let wall = false;
    // Only to the left.
    const { audio, s, run } = space({ walls: { blocked: (_ax, _ay, _az, bx) => wall && bx > 0 }, rays: 1 });
    const quiet = s.place({ x: 60, z: 0, loop: true })!, cutoff = () => chain(quiet).cutoff.at(audio.currentTime);
    s.place({ x: -9, z: 0, loop: true });
    run(1);
    const open = cutoff();
    expect(s.count).toBe(2);
    wall = true;
    run(2);
    expect(cutoff()).toBeLessThan(950);
    wall = false;
    run(2);
    expect(cutoff()).toBeGreaterThan(0.95 * open);
  });

  it('nobody pays for the street who does not ask about it', () => {
    let lines = 0;
    const { s, run } = space({ walls: { blocked: () => (lines++, true) }, echo: { hall: 1 } });
    s.room(0.2);
    run(1);
    expect(lines).toBe(0);
    expect(s.enclosed).toBe(0);
    run(1);
    expect(lines).toBeGreaterThan(12);
    expect(s.enclosed).toBe(1);
  });

  it('a faint sound that began behind one clears too when it is gone', () => {
    let wall = true;
    const { audio, s, run } = space({ walls: { blocked: () => wall } });
    const v = s.place({ x: 20, z: 0, near: 20, gain: 0.04, loop: true })!, c = chain(v);
    run(1);
    expect(v.level).toBeCloseTo(0.016, 3);
    wall = false;
    run(1.5);
    expect(v.level).toBeCloseTo(0.04, 3);
    expect(c.cutoff.at(audio.currentTime)).toBeGreaterThan(12000);
  });

  it('what a wall makes too faint to hear takes no voice', () => {
    const { s } = space({ walls: { blocked: () => true } });
    expect(s.place({ x: 20, z: 0, near: 20, gain: 0.02 })).toBeNull();
    expect(s.place({ x: 20, z: 0, near: 20, gain: 0.02, muffle: 0 })).not.toBeNull();
    expect(s.count).toBe(1);
  });

  it('a sound that starts behind one starts muffled, with no step after', () => {
    const { audio, s, run } = space({ walls: { blocked: () => true } });
    const c = chain(s.place({ x: 20, z: 0 })!);
    expect(c.cutoff.at(0)).toBeCloseTo(900);
    run(0.5);
    expect(c.cutoff.at(audio.currentTime)).toBeCloseTo(900);
  });

  it('do not matter to what is close by, what says so, or while plain', () => {
    const { audio, s, run } = space({ walls: { blocked: () => true } });
    const near = chain(s.place({ x: 2, z: 0, loop: true })!), said = chain(s.place({ x: 20, z: 0, muffle: 0, loop: true })!), other = chain(s.place({ x: 20, z: 0, loop: true })!);
    run(1);
    expect(near.cutoff.at(1)).toBeGreaterThan(15000);
    expect(said.cutoff.at(1)).toBeGreaterThan(12000);
    expect(other.cutoff.at(1)).toBeLessThan(950);
    s.plain = true;
    run(1);
    expect(other.cutoff.at(audio.currentTime)).toBeGreaterThan(12000);
  });

  it('`blocks` minds each collider’s own height: a rail is no house', () => {
    const w = new CollisionWorld(16);
    w.addBoxCenter('rail', 10, 0, 0.3, 40, 'solid', 0.95);
    expect(w.blocks(0, 1.6, 0, 20, 1.6, 0)).toBe(false);
    expect(w.blocks(0, 0.5, 0, 20, 0.5, 0)).toBe(true);
    expect(w.blocks(0, 0.5, 0, 20, 0.5, 0, undefined, 2.5)).toBe(false);
    w.addBoxCenter('shed', 30, 0, 8, 40, 'solid', 7);
    expect(w.blocks(0, 1.6, 0, 40, 1.6, 0, undefined, 2.5)).toBe(true);
    expect(w.blocks(0, 1.6, 0, 40, 60, 0, undefined, 2.5)).toBe(false);
    expect(w.blocks(0, 1.6, 0, 40, 1.6, 0, ['house'])).toBe(false);
  });

  it('`blocks` agrees with a look at every collider, over real towns', () => {
    /** One collider at a time, by many small steps along its own sides. */
    const slab = (o: number, d: number, half: number): [number, number] => (Math.abs(d) < 1e-12 ? (Math.abs(o) <= half ? [-Infinity, Infinity] : [1, 0]) : [Math.min((-half - o) / d, (half - o) / d), Math.max((-half - o) / d, (half - o) / d)]);
    const hits = (c: Collider, a: number[], b: number[]): boolean => {
      if (c.kind !== 'obb' || c.height < 2.5) return false;
      const px = a[0] - c.cx, pz = a[2] - c.cz, dx = b[0] - a[0], dz = b[2] - a[2];
      const [x0, x1] = slab(px * c.cos - pz * c.sin, dx * c.cos - dz * c.sin, c.halfW), [z0, z1] = slab(px * c.sin + pz * c.cos, dx * c.sin + dz * c.cos, c.halfD);
      const [y0, y1] = slab(a[1] - c.height / 2, b[1] - a[1], c.height / 2);
      return Math.max(0, x0, y0, z0) <= Math.min(1, x1, y1, z1);
    };
    let seed = 7, blocked = 0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const id of ['city', 'sterling', 'lowkey', 'palmera']) {
      const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')), w = new CollisionWorld(24);
      const all: Collider[] = map.lots.map((l: { x: number; z: number; w: number; d: number; rot?: number; h?: number }, i: number) => w.addOrientedBox('l' + i, l.x, l.z, l.w, l.d, l.rot ?? 0, 'building', l.h ?? 6));
      for (let i = 0; i < 5000; i++) {
        const n = map.roads.nodes[Math.floor(rnd() * map.roads.nodes.length)], a = rnd() * 6.283, d = 5 + rnd() * 200;
        const from = [n.x, 1.6, n.z], to = [n.x + Math.sin(a) * d, i % 5 ? 1.6 : rnd() * 50, n.z + Math.cos(a) * d];
        const want = all.some((c) => hits(c, from, to));
        if (want) blocked++;
        if (w.blocks(from[0], from[1], from[2], to[0], to[1], to[2], ['building'], 2.5) !== want) throw new Error(`${id}: ${from} to ${to} should be ${want}`);
      }
    }
    expect(blocked).toBeGreaterThan(5000);
  });
});

describe('a street’s echo', () => {
  it('is only there when asked for, and only where walls are near', () => {
    const { audio, s, run } = space({ walls: { blocked: (ax, _y, _z, bx) => bx > ax } });
    run(1);
    expect(audio.nodes.some((n) => n.kind === 'delay')).toBe(false);
    s.room(0.2);
    run(2, () => void s.enclosed);
    expect(s.enclosed).toBeGreaterThan(0.3);
    expect(s.enclosed).toBeLessThan(0.7);
    const bus = [...audio.nodes].find((n) => n.kind === 'gain' && n.to.size === 2)!;
    s.room(0);
    run(3);
    expect(bus.to.size).toBe(1);
  });
});

describe('what a game may set for itself', () => {
  it('a voice lasts until the last of its sources ends, whichever is named first', () => {
    const { s, run } = space();
    const v = s.place({ x: 10, z: 0 })!;
    v.keep(1);
    v.keep(0.2);
    run(0.8);
    expect(v.live).toBe(true);
    run(0.4);
    expect(v.live).toBe(false);
  });

  it('a law of its own says how loud and from where, also as the listener moves', () => {
    const law: SoundLaw = (e, x, _y, _z, _near, _far, out) => Object.assign(out, { gain: 0.5, pan: x > e.x ? 1 : -1, cutoff: 500 });
    const { audio, s, run } = space({ law });
    const c = chain(s.place({ x: 4000, z: 0, loop: true })!);
    run(1);
    expect([c.gain.at(audio.currentTime), c.pan.at(audio.currentTime), c.cutoff.at(audio.currentTime)].map((v) => +v.toFixed(2))).toEqual([0.5, 1, 500]);
    s.ear.x = 5000;
    run(1);
    expect(c.pan.at(audio.currentTime)).toBeCloseTo(-1, 2);
  });

  it('each sound has its own share of the hall, and a voice used again does not keep the last one’s', () => {
    const law: SoundLaw = (e, x, y, z, near, far, out) => Object.assign(locate(e, x, y, z, near, far, out), { echo: x / 100 });
    const { audio, s, run } = space({ law, echo: { hall: 1, each: true } });
    s.room(0.2);
    run(0.2);
    const hall = audio.nodes.find((n) => n.kind === 'convolver')!;
    const share = (v: { input: AudioNode }) => ([...after(v.input).to].find((n) => (n as FakeNode).kind === 'gain') as FakeNode);
    const far = s.place({ x: 80, z: 0 })!, near = s.place({ x: 10, z: 0 })!;
    expect((share(far).gain as FakeParam).at(audio.currentTime)).toBeCloseTo(0.8);
    expect((share(near).gain as FakeParam).at(audio.currentTime)).toBeCloseTo(0.1);
    expect(audio.reaches(share(far), hall)).toBe(true);
    far.keep(audio.currentTime);
    run(0.1);
    expect(audio.reaches(share(far), hall)).toBe(false);
    const again = s.place({ x: 20, z: 0 })!;
    expect(again.input).toBe(far.input);
    expect((share(again).gain as FakeParam).at(audio.currentTime)).toBeCloseTo(0.2);
  });

  it('round the head, an engine may still go from left to right, and the two kinds of voice are not mixed up', () => {
    const { audio, s, run } = space({ binaural: true });
    const kind = (v: { input: AudioNode }) => ([...after(v.input).to][0] as FakeNode).kind;
    for (let i = 0; i < 3; i++) {
      const all = [false, true, false].map((binaural) => s.place({ x: 20, z: 0, binaural })!);
      expect(all.map(kind)).toEqual(['panner', 'head', 'panner']);
      for (const v of all) v.keep(audio.currentTime);
      run(0.1);
    }
    // Those from left to right are used again. One round the head is not: a browser's glides over from where it last was.
    expect(audio.nodes.filter((n) => n.kind === 'panner')).toHaveLength(2);
    expect(audio.nodes.filter((n) => n.kind === 'head')).toHaveLength(3);
  });

  it('a whole side for a game’s own noise: it follows what is written, fades when let go, and leaves nothing', () => {
    const { audio, out, s, run } = space(), sound = new WideSound(), place = s.wide(sound, 2);
    const parts = place.inputs as unknown as FakeNode[], loud = () => (parts[0].gain as FakeParam).at(audio.currentTime);
    expect(loud()).toBe(0);
    sound.level = 0.3;
    run(2);
    expect(loud()).toBeCloseTo(0.6 * Math.SQRT1_2, 2);
    place.release(0.2);
    place.release(0.2);
    expect(parts.every((p) => audio.reaches(p, out))).toBe(true);
    run(0.3);
    expect(loud()).toBeLessThan(0.01);
    expect(parts.some((p) => audio.reaches(p, out))).toBe(false);
  });
});

describe('sounds from a whole side', () => {
  const e = ear(), shore = () => new WideSound([12, 32, 60], [0.16, 0.1, 0.05]);
  const look = (at: (x: number, z: number) => boolean, walls: ((x: number, z: number) => boolean) | null = null) => {
    const w = shore();
    for (let i = 0; i < 120; i++) w.look(e, (x, z) => (at(x, z) ? 1 : 0), walls && { blocked: (_a, _b, _c, x, _y, z) => walls(x, z) });
    return w;
  };
  it('a straight coast is all on its side, an island’s sea is all round, and the level is the sum it always was', () => {
    const coast = look((x) => x < -2);
    expect(coast.side).toBeGreaterThan(0.9);
    expect(coast.dirX).toBeCloseTo(-1, 1);
    let sum = 0;
    for (let k = 0; k < 24; k++) if (Math.sin((k / 24) * Math.PI * 2) * [12, 32, 60][k % 3] < -2) sum += [0.16, 0.1, 0.05][k % 3];
    expect(coast.level).toBeCloseTo(Math.min(1, sum), 5);
    expect(look((x, z) => Math.hypot(x, z) > 10).side).toBeLessThan(0.05);
    // On a spit it is on both sides.
    expect(look((x) => Math.abs(x) > 8).side).toBeLessThan(0.1);
    expect(look(() => false).level).toBe(0);
  });

  it('comes through the gaps between houses', () => {
    const coast = look((x) => x < -2), built = look((x) => x < -2, (_, z) => z < 0);
    expect(built.level).toBeLessThan(coast.level);
    expect(built.level).toBeGreaterThan(0.4 * coast.level);
    expect(built.dirZ).toBeGreaterThan(0.1);
  });

  it('tests one line a look at most, however many points it has', () => {
    const w = shore();
    let lines = 0;
    for (let i = 0; i < 60; i++) {
      const before = lines;
      w.look(e, () => 1, { blocked: () => (lines++, false) });
      expect(lines - before).toBeLessThanOrEqual(1);
    }
    expect(lines).toBeGreaterThan(50);
  });

  it('a road is its cars added up', () => {
    const road = new WideSound();
    road.begin();
    road.add(e, 30, 0, 0.1);
    road.add(e, 30, 20, 0.1);
    road.end();
    expect(road.level).toBeCloseTo(0.1 * Math.SQRT2);
    expect(road.side).toBe(1);
    expect(road.dirX).toBeGreaterThan(0.9);
    road.begin();
    road.end();
    expect(road.level).toBe(0);
  });
});

/** A kit with three clips, and the sources it started. */
async function kit(options: SoundSpaceOptions = {}) {
  const audio = new FakeAudio(), out = audio.node('out') as unknown as AudioNode;
  Object.assign(audio, { decodeAudioData: async () => ({ duration: 2, numberOfChannels: 1 }) });
  const k = new SoundKit({ bang: { max: 99 }, siren: { near: 14, far: 230 } }, () => 0.5, options);
  k.frame(audio.context, out, 0, 0, 0, 1);
  k.add(new Map(['bang', 'siren', 'sea'].map((n) => [n, [{ data: new Uint8Array(4), loop: n === 'bang' ? 0 : 1.6 }]])));
  await k.prepare(['bang', 'siren', 'sea']);
  const run = (seconds: number, each?: () => void, dt = 1 / 60): void => {
    for (let t = 0; t < seconds; t += dt) {
      if (audio.state === 'running') audio.currentTime += dt;
      k.frame(audio.context, out, 0, 0, 0, 1);
      each?.();
    }
  };
  return { audio, k, out, run };
}

describe('SoundKit in a sound space', () => {
  it('a loop that lost its voice comes back at its place in the clip', async () => {
    const { audio, k, run } = await kit({ voices: 1, loops: 1 });
    const from = (n: number) => { const { at: when, node } = audio.started[n]; return { when, node }; };
    const offsets: number[] = [];
    const make = audio.createBufferSource;
    audio.createBufferSource = () => { const n = make(), start = n.start as (at: number) => void; n.start = (at: number, offset: number) => { offsets.push(offset); start(at); }; return n; };
    let loud = 0;
    run(3, () => {
      k.loop('far', 'siren', { x: 40, z: 0 });
      if (audio.currentTime > 1 && audio.currentTime < 2) { k.loop('near', 'siren', { x: 5, z: 0 }); loud++; }
    });
    expect(loud).toBeGreaterThan(50);
    expect(audio.started).toHaveLength(3);
    const gone = from(2).when - from(0).when;
    expect(gone).toBeGreaterThan(1.9);
    expect((offsets[2] - 0.2) % 1.6).toBeCloseTo((offsets[0] - 0.2 + gone) % 1.6, 1);
  });

  it('a recording that draws away, and so plays slower, is heard to its end', async () => {
    const { audio, k, run } = await kit();
    for (const speed of [0, 15, 90]) {
      const from = audio.started.length;
      k.play('bang', { x: 5, z: 0, vx: speed, vz: 0 });
      const { node } = audio.started[from];
      let played = 0;
      run(4, () => { if (node.to.size > 0) played += (node.playbackRate as FakeParam).at(audio.currentTime) / 60; });
      expect(played).toBeGreaterThan(2);
      expect(node.to.size).toBe(0);
    }
  });

  it('while plain nothing changes pitch as it passes', async () => {
    const { audio, k, run } = await kit(), rate = () => (audio.started[0].node.playbackRate as FakeParam).at(audio.currentTime);
    const by = () => k.loop('s', 'siren', { x: 20, z: 0, vx: -30, vz: 0 });
    run(1, by);
    expect(rate()).toBeGreaterThan(1.05);
    k.plain = true;
    run(1, by);
    expect(rate()).toBeCloseTo(1, 2);
  });

  it.each([
    ['a wall', () => true],
    // Its middle can be seen, what is beside it can't: 1.2 m from the sound the line to it is still at x = 0.
    ['a gap in a wall', (bx: number) => Math.abs(bx) > 0.5],
  ])('a loop too faint to be heard behind %s does not start again and again', async (_, hidden) => {
    const { audio, k, run } = await kit({ walls: { blocked: (_ax, _ay, _az, bx) => hidden(bx) } });
    const nodes = audio.nodes.length;
    // Over the limit of hearing (0.012) in the open; under it with what a wall leaves.
    run(12, () => { for (const id of ['a', 'b', 'c', 'd']) k.loop(id, 'siren', { x: 0, z: 14, gain: 0.0135 }); });
    expect(audio.nodes.length - nodes).toBeLessThanOrEqual(4 * 4);
  });

  it('a stopped context starts nothing, and nothing bursts out when it runs again', async () => {
    const { audio, k, run } = await kit();
    run(0.5, () => k.loop('s', 'siren', { x: 20, z: 0 }));
    const before = audio.started.length;
    audio.state = 'interrupted';
    run(2, () => {
      k.play('bang', { x: 5, z: 0 });
      k.loop('s', 'siren', { x: 20, z: 0 });
      k.loop('t', 'siren', { x: 30, z: 0 });
    });
    expect(audio.started).toHaveLength(before);
    audio.state = 'running';
    run(0.5, () => {
      k.loop('s', 'siren', { x: 20, z: 0 });
      k.loop('t', 'siren', { x: 30, z: 0 });
    });
    // Only the loop that is still wanted.
    expect(audio.started).toHaveLength(before + 1);
  });

  it('silence, a new context and dispose leave nothing playing', async () => {
    const { audio, k, run } = await kit({ walls: { blocked: () => false } });
    const sea = new WideSound();
    const all = () => {
      k.play('bang', { x: 5, z: 0 });
      k.play('bang');
      k.loop('s', 'siren', { x: 20, z: 0 });
      k.loop('bed', 'sea');
      sea.begin();
      sea.add(ear(), 20, 0, 0.5);
      sea.end();
      k.wide('sea', 'sea', sea);
    };
    run(0.5, all);
    const reaching = () => audio.started.filter(({ node }) => node.stoppedAt === undefined || (node.stoppedAt as number) > audio.currentTime);
    expect(reaching().length).toBeGreaterThan(6);
    k.frame(null, null, 0, 0, 0, 1);
    audio.currentTime += 0.2;
    expect(reaching()).toHaveLength(0);
    k.dispose();
    expect(k.space).toBeNull();
    expect(k.play('bang')).toBe(false);
  });

  it('the sea to the right is about 10 dB louder there, and as loud in all as one voice in the middle', async () => {
    const { audio, k, run } = await kit(), sea = new WideSound();
    run(3, () => {
      sea.begin();
      sea.add(ear(), -40, 0, 0.7);
      sea.end();
      k.wide('sea', 'sea', sea);
    });
    const powers = () => {
      let left = 0, right = 0;
      for (const { node } of audio.started) {
        const g = [...node.to][0] as FakeNode, p = [...g.to][0] as FakeNode;
        const gain = (g.gain as FakeParam).at(audio.currentTime), a = (((p.pan as FakeParam).at(audio.currentTime) + 1) / 4) * Math.PI;
        left += (gain * Math.cos(a)) ** 2;
        right += (gain * Math.sin(a)) ** 2;
      }
      return { left, right };
    };
    const p = powers();
    expect(audio.started).toHaveLength(2);
    expect(db(Math.sqrt(p.right), Math.sqrt(p.left))).toBeGreaterThan(9);
    expect(Math.sqrt(p.left + p.right)).toBeCloseTo(0.7, 1);
    k.plain = true;
    run(1, () => k.wide('sea', 'sea', sea));
    expect(powers().left).toBeCloseTo(powers().right, 3);
  });

  it('a still scene makes no nodes and writes nothing', async () => {
    const { audio, k, run } = await kit({ walls: { blocked: () => false } }), sea = new WideSound();
    const still = { x: 30, z: 10, vx: 0, vz: 0 };
    const scene = () => {
      k.loop('a', 'siren', still);
      k.loop('b', 'sea');
      sea.begin();
      sea.add(ear(), 30, 0, 0.5);
      sea.end();
      k.wide('w', 'sea', sea);
    };
    run(2, scene);
    const nodes = audio.nodes.length, writes = audio.automations;
    run(1000 / 60, scene);
    expect(audio.nodes).toHaveLength(nodes);
    expect(audio.automations).toBe(writes);
  });
});

describe('ten minutes of it', () => {
  it('nothing grows', async () => {
    const { audio, k, run } = await kit({ voices: 16, loops: 10, walls: { blocked: (ax, _y, az, bx, _z, bz) => Math.sin(ax + bx + az + bz) > 0 } });
    let shots = 0, most = 0;
    const o: PlaceOptions & { x: number; z: number } = { x: 0, z: 0, vx: 0, vz: 0 }, ids = Array.from({ length: 30 }, (_, i) => 'c' + i);
    run(600, () => {
      const t = audio.currentTime;
      for (let i = 0; i < 30; i++) {
        o.x = Math.sin(t * 0.2 + i) * (20 + i * 5);
        o.z = Math.cos(t * 0.17 + i * 2) * (20 + i * 5);
        o.vx = 8;
        k.loop(ids[i], 'siren', o);
      }
      if (Math.floor(t * 4) > shots) {
        shots++;
        k.play('bang', { x: 20, z: 5 });
      }
      most = Math.max(most, k.space!.count);
    }, 1 / 30);
    expect(shots).toBeGreaterThan(2000);
    expect(most).toBeLessThanOrEqual(16);
    const inside = k as unknown as Record<'shots' | 'loops' | 'wides', unknown[]>, held = k.space as unknown as Record<'idle' | 'idleAtEar' | 'leaving', unknown[]>;
    expect(inside.shots.length).toBeLessThan(16);
    expect(inside.loops).toHaveLength(30);
    expect(held.idle.length + held.leaving.length).toBeLessThanOrEqual(20);
    // Only what is still joined to the output: a browser throws the rest away.
    const joined = new Set<unknown>();
    const to = (audio.nodes.find((n) => n.kind === 'compressor'))!;
    for (const n of audio.nodes) if (audio.reaches(n, to) && !(n.stoppedAt !== undefined && (n.stoppedAt as number) < audio.currentTime)) joined.add(n);
    expect(joined.size).toBeLessThan(200);
  }, 60_000);

  it('traffic that comes and goes leaves no names behind', async () => {
    const { k, run } = await kit();
    let n = 0;
    run(120, () => k.loop('car-' + Math.floor(n++ / 60), 'siren', { x: 20, z: 0 }));
    const inside = k as unknown as { loops: unknown[]; loopOf: Map<string, unknown> };
    expect(n).toBeGreaterThan(100 * 60);
    expect(inside.loops.length).toBeLessThan(3);
    expect(inside.loopOf.size).toBe(inside.loops.length);
  });

  it('a frame makes no objects: a few dozen numbers handed from one function to the next is all it leaves', () => {
    const out = execFileSync(process.execPath, ['--expose-gc', '--max-semi-space-size=256', '--min-semi-space-size=256', 'node_modules/vite-node/vite-node.mjs', 'tests/helpers/soundGarbage.ts'], { encoding: 'utf8' });
    const { bytes } = JSON.parse(out.trim().split('\n').pop()!);
    expect(bytes).toBeLessThan(1000);
  }, 60_000);
});
