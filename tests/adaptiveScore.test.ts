import { afterEach, describe, expect, it } from 'vitest';
import { AdaptiveScore, Mixer, ProceduralMusicEngine, TENSION_LEVELS, ceilingCurve, song, type MusicDef } from '../src/index';
import { FakeAudio, type FakeNode, type FakeParam } from './helpers/fakeAudio';

const piece = (id: string, o: { key?: string; bpm?: number } = {}): MusicDef => song({
  id, title: id, key: o.key ?? 'A minor', bpm: o.bpm ?? 120,
  play: { basslineTone: 'finger', basslineLevel: 0.8, pad: 0, overlays: { drive: 'a', ostinato: '1...1...1...1...', ostinatoTone: 'bowed' } },
  beats: { a: 'punch x...x...x...x... .9' },
  parts: { a: { chords: 'Am | F | Dm | E7', bass: '1...1...1...1...', beat: 'a' } },
  form: 'a a', 
});
const BAR = 2;

const open: { dispose(): void }[] = [];
const keep = <T extends { dispose(): void }>(o: T): T => (open.push(o), o);
afterEach(() => open.splice(0).forEach((o) => o.dispose()));

/** Run `score` to audio time `to`, a step every `every` seconds. */
function run(ctx: FakeAudio, step: () => void, to: number, every = 0.1): void {
  while (ctx.currentTime < to - 1e-9) {
    ctx.currentTime = Math.min(to, ctx.currentTime + every);
    step();
  }
}

describe('ProceduralMusicEngine on the bar', () => {
  it('waits prepared, begins on the beat asked for and from the bar asked for', () => {
    const ctx = new FakeAudio();
    const m = piece('p');
    const e = keep(new ProceduralMusicEngine(ctx.context, ctx.destination as unknown as AudioNode, () => m, 1, 0, false, { wait: true, frozen: true }));
    const before = ctx.started.length;
    run(ctx, () => e.tick(), 3);
    expect(ctx.started.length).toBe(before);
    while (!e.prepare(50));
    e.begin(4, 2);
    run(ctx, () => e.tick(), 4.5);
    const first = ctx.started.slice(before).filter((s) => s.node.kind === 'buffer').map((s) => s.at);
    expect(Math.min(...first)).toBeGreaterThanOrEqual(4);
    expect(Math.min(...first)).toBeLessThan(4.01);
    expect(e.nextMeasure()).toMatchObject({ bar: 3 });
    expect(e.nextMeasure().time).toBeCloseTo(4 + BAR, 5);
    expect(e.gridTime(4.6, 4)).toBeCloseTo(5, 5);
  });

  it('goes on after a stop with the rest of the bar it was in, each part in its place', () => {
    const ctx = new FakeAudio();
    // A kick on the last beat of the bar only, so that where in the bar it is can be heard.
    const m = { ...piece('p'), beats: { a: [{ sound: 'punch' as const, steps: '............x...', level: 0.9 }] } };
    const e = keep(new ProceduralMusicEngine(ctx.context, ctx.destination as unknown as AudioNode, () => m, 1, 0, false, { frozen: true, startAt: 0.1 }));
    run(ctx, () => e.tick(), 2);
    // Nothing ticks for a while (a pause), with the first half of the second bar written.
    ctx.currentTime = 9.13;
    const before = ctx.started.length;
    e.tick();
    // The bar after it has been written by now too.
    const line = e.nextMeasure().time - BAR;
    const hits = ctx.started.slice(before).map((s) => s.at);
    // The bass's last note of the bar is on the same beat as the kick, one beat before the bar line.
    expect(hits.filter((t) => Math.abs(t - (line - 0.5)) < 0.01).length).toBe(2);
  });

  it('plays a sting once and is done', () => {
    const ctx = new FakeAudio();
    const m = piece('p');
    const e = keep(new ProceduralMusicEngine(ctx.context, ctx.destination as unknown as AudioNode, () => m, 1, 0, false, { once: true, dry: true, frozen: true, startAt: 1 }));
    run(ctx, () => e.tick(), 1 + 8 * BAR + 0.5);
    expect(e.done).toBe(true);
    const hits = ctx.started.filter((s) => s.node.kind === 'buffer').map((s) => s.at);
    expect(Math.max(...hits)).toBeLessThan(1 + 8 * BAR);
  });

  it('leaves out ornaments over its cap and never the downbeat', () => {
    const base = piece('p');
    const busy = { ...base, beats: { a: [...base.beats!.a, ...['closed', 'ride', 'open', 'conga', 'cow'].map((sound) => ({ sound: sound as 'closed', steps: 'oooooooooooooooo', level: 0.3 }))] } };
    const count = (maxVoices?: number): { n: number; dropped: number; kicks: number } => {
      const c = new FakeAudio();
      const e = keep(new ProceduralMusicEngine(c.context, c.destination as unknown as AudioNode, () => busy, 1, 0, false, { frozen: true, maxVoices, startAt: 0.1 }));
      run(c, () => e.tick(), 4);
      const at = c.started.filter((s) => s.node.kind === 'buffer').map((s) => s.at - 0.1);
      return { n: at.length, dropped: e.played.dropped, kicks: at.filter((t) => t % 0.5 < 0.006).length };
    };
    const all = count(), capped = count(4);
    expect(all.dropped).toBe(0);
    expect(capped.dropped).toBeGreaterThan(20);
    expect(capped.n).toBeLessThan(all.n);
    expect(capped.kicks).toBeGreaterThanOrEqual(8);
  });
});

describe('AdaptiveScore', () => {
  const setup = () => {
    const ctx = new FakeAudio();
    const score = keep(new AdaptiveScore(ctx.context, ctx.destination as unknown as AudioNode, { budget: 1000 }));
    return { ctx, score, step: () => score.step() };
  };

  it('changes piece on a bar line, and carries on from the same bar for a version of the same theme', () => {
    const { ctx, score, step } = setup();
    const day = piece('day'), night = piece('night');
    score.play(day);
    run(ctx, step, 3.3);
    expect(score.playing!.id).toBe('day');
    score.play(night);
    expect(score.piece!.id).toBe('night');
    step();
    expect(score.playing!.id).toBe('night');
    const origin = ctx.started.filter((s) => s.node.kind === 'buffer').map((s) => s.at)[0];
    run(ctx, step, 12);
    // Every kick from first to last falls on the first piece's own beat.
    for (const s of ctx.started.filter((x) => x.node.kind === 'buffer')) {
      const off = (((s.at - origin) % 0.5) + 0.5) % 0.5;
      expect(Math.min(off, 0.5 - off)).toBeLessThan(0.012);
    }
  });

  it('brings the drive in on a bar as the tension rises, and lets it go only once it has stayed down', () => {
    const { ctx, score, step } = setup();
    score.play(piece('p'));
    run(ctx, step, 5);
    const perBar = (from: number): number => ctx.started.filter((s) => s.node.kind === 'buffer' && s.at >= from && s.at < from + BAR).length;
    const origin = ctx.started.find((s) => s.node.kind === 'buffer')!.at;
    const calm = perBar(origin + BAR);
    score.setTension(0.7);
    run(ctx, step, 11);
    expect(score.stage).toBe(TENSION_LEVELS.findIndex((l) => l.from === 0.6));
    // At this level the tune's own drums stand down for the drive's, and the figure joins.
    const figure = ctx.started.filter((s) => s.at > 9 && s.at < 11).length;
    expect(figure).toBeGreaterThan(ctx.started.filter((s) => s.at > 2 && s.at < 4).length);
    score.setTension(0);
    run(ctx, step, 14);
    expect(score.stage).toBeGreaterThan(0);
    score.setTension(0.7);
    run(ctx, step, 15);
    score.setTension(0);
    run(ctx, step, 24);
    expect(score.stage).toBe(0);
    expect(calm).toBeGreaterThan(0);
  });

  it('drops the chase at the next bar once told it is over', () => {
    const { ctx, score, step } = setup();
    score.play(piece('p'));
    score.setTension(1);
    run(ctx, step, 5);
    expect(score.stage).toBe(TENSION_LEVELS.length - 1);
    score.release();
    step();
    expect(score.stage).toBe(0);
    // Only for that once: a chase after it is let go of in its own time.
    score.setTension(1);
    run(ctx, step, 8);
    score.setTension(0);
    run(ctx, step, 9);
    expect(score.stage).toBe(TENSION_LEVELS.length - 1);
  });

  it('lands stings on the beat in the key and tempo playing', () => {
    const { ctx, score, step } = setup();
    score.play(piece('p', { key: 'E minor', bpm: 120 }));
    run(ctx, step, 4.13);
    const origin = ctx.started.find((s) => s.node.kind === 'buffer')!.at;
    let asked: [string, number] | null = null;
    const at = score.sting((key, bpm) => { asked = [key, bpm]; return { ...piece('sting', { key, bpm }), form: 'a' }; });
    expect(asked).toEqual(['E minor', 120]);
    expect(at).toBeGreaterThan(4.13);
    expect(at - 4.13).toBeLessThan(0.6);
    const off = (((at - origin) % 0.5) + 0.5) % 0.5;
    expect(Math.min(off, 0.5 - off)).toBeLessThan(0.006);
  });

  it('plays on through a stall it was told of', () => {
    const { ctx, score, step } = setup();
    score.play(piece('p'));
    run(ctx, step, 2);
    score.lookahead = 9;
    step();
    const last = Math.max(...ctx.started.map((s) => s.at));
    expect(last).toBeGreaterThan(10);
  });

  it('frees every engine it has finished with', () => {
    const { ctx, score, step } = setup();
    for (let i = 0; i < 4; i++) {
      score.play(piece('p' + i));
      run(ctx, step, ctx.currentTime + 6);
    }
    score.play(null);
    run(ctx, step, ctx.currentTime + 8);
    expect(ctx.nodes.filter((n) => n !== ctx.destination && n.to.has(ctx.destination)).length).toBe(0);
  });
});

describe('Mixer', () => {
  const setup = () => {
    const ctx = new FakeAudio();
    const mixer = keep(new Mixer(ctx.context, ctx.destination as unknown as AudioNode, { channels: { music: 0.5, voice: 1 } }));
    const input = mixer.channel('music') as unknown as FakeNode;
    const room = [...input.to][0] as FakeNode;
    return { ctx, mixer, gain: (t: number) => (room.gain as FakeParam).at(t) };
  };

  it('ducks for as long as asked and comes back', () => {
    const { mixer, gain } = setup();
    mixer.duck('music', 0.6, 1, 0.3, 0.05);
    expect(gain(0.9)).toBeCloseTo(0.4, 2);
    expect(gain(3)).toBeCloseTo(1, 2);
  });

  it('does not stack ducks: the deepest holds until the last ends', () => {
    const { ctx, mixer, gain } = setup();
    mixer.duck('music', 0.7, 2, 0.2);
    ctx.currentTime = 1;
    mixer.duck('music', 0.3, 3, 0.2);
    expect(gain(3.5)).toBeCloseTo(0.3, 2);
    expect(gain(6)).toBeCloseTo(1, 2);
  });

  it('holds a channel down for each who asks until they all let go', () => {
    const { ctx, mixer, gain } = setup();
    mixer.hold('music', 'pause', 1, 0.1);
    mixer.hold('music', 'radio', 0.5, 0.1);
    ctx.currentTime = 1;
    expect(gain(1)).toBeCloseTo(0, 3);
    mixer.hold('music', 'pause', 0, 0.1);
    ctx.currentTime = 2;
    expect(gain(2)).toBeCloseTo(0.5, 3);
    mixer.hold('music', 'radio', 0, 0.1);
    expect(gain(3)).toBeCloseTo(1, 3);
  });

  it('rounds off what its limiter lets through and leaves the rest straight', () => {
    const c = ceilingCurve();
    const at = (x: number): number => c[Math.round(((x + 1) / 2) * (c.length - 1))];
    expect(at(0)).toBe(0);
    expect(at(0.5)).toBeCloseTo(0.5, 4);
    expect(at(-0.75)).toBeCloseTo(-0.75, 4);
    expect(at(1)).toBeLessThan(0.98);
    expect(() => setup().mixer.channel('nope')).toThrow();
  });
});
