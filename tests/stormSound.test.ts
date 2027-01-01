/** Storm Rescue's sounds come from where they are: the rocks, the horn, the gulls, whoever calls. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as L from '../external/storm-rescue/src/layout';
import { LINES } from '../external/storm-rescue/src/script';
import { GameSound, type SoundFrame } from '../external/storm-rescue/src/sound';
import { Story } from '../external/storm-rescue/src/story';
import { FakeAudio, FakeParam, type FakeNode } from './helpers/fakeAudio';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Afloat at (x, z), looking north (−z): east is on the right. */
const frame = (o: Partial<SoundFrame> = {}): SoundFrame => ({
  x: 0, y: 1.6, z: -400, dirX: 0, dirZ: -1, power: 0, speed: 0, propWet: true, sea: 0.5, rain: 0, wind: 0.5, shore: 1000, gulls: 0, tension: 0, ship: { x: 5000, z: 0 }, crier: () => ({ x: 0, z: 0 }), ...o,
});

function game(f: SoundFrame) {
  const audio = new FakeAudio();
  vi.stubGlobal('AudioContext', function () { return audio; });
  vi.stubGlobal('window', globalThis);
  const sound = new GameSound();
  sound.start();
  const run = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      audio.currentTime += 1 / 60;
      sound.update(1 / 60, f);
      each?.();
    }
  };
  return { audio, sound, run };
}
/** What is on the way from a source to the speakers. */
const path = (source: FakeNode): FakeNode[] => {
  const seen = [source];
  for (let i = 0; i < seen.length; i++) for (const n of seen[i].to) if (!seen.includes(n as FakeNode)) seen.push(n as FakeNode);
  return seen;
};
const pan = (source: FakeNode, t: number): number | null => {
  const p = path(source).find((n) => n.kind === 'panner');
  return p ? (p.pan as FakeParam).at(t) : null;
};
/** The rocks' and the beach's surf playing now: how loud, and from which side. */
const surf = (audio: FakeAudio) =>
  audio.started.filter(({ node }) => node.kind === 'buffer' && (node.playbackRate as FakeParam).value === 0.62 && node.stoppedAt === undefined).map(({ node }) => {
    const all = path(node), p = all.find((n) => n.kind === 'panner')!, g = all.find((n) => n.kind === 'gain' && n.to.has(p))!;
    return { pan: (p.pan as FakeParam).at(audio.currentTime), gain: (g.gain as FakeParam).at(audio.currentTime) };
  });

describe('Storm Rescue, by ear', () => {
  it.each([[60, -500], [80, -470], [110, -460]])('among the rocks at %i, %i the sea is as loud in all as the nearest rock alone was', (x, z) => {
    const { audio, run } = game(frame({ x, z, sea: 1 }));
    run(2);
    let near = 1e3, power = 0, was = 0;
    for (const s of L.STACKS) near = Math.min(near, Math.hypot(s.x - x, s.z - z) - s.r);
    run(40, () => {
      for (const s of surf(audio)) power += s.gain ** 2;
      // One noise in both channels.
      was += 2 * (0.33 * Math.max(0, 1 - near / 130) ** 1.6 * (0.55 + 0.45 * Math.sin(audio.currentTime * 0.8))) ** 2;
    });
    expect(near).toBeLessThan(100);
    expect(Math.abs(10 * Math.log10(power / was))).toBeLessThan(1);
  });

  it('between two rocks it breaks on both sides', () => {
    // Behind the wreck: one stack to the west, one to the east.
    const { audio, run } = game(frame({ x: 60, z: -500, sea: 1 }));
    let power = 0, left = 0, right = 0;
    run(40, () => {
      for (const s of surf(audio)) {
        power += s.gain ** 2;
        if (s.pan < -0.4) left += s.gain ** 2;
        if (s.pan > 0.4) right += s.gain ** 2;
      }
    });
    expect(left).toBeGreaterThan(0.2 * power);
    expect(right).toBeGreaterThan(0.2 * power);
  });

  it('a beach is heard from its side, and out at sea nothing breaks', () => {
    // West of the island, which is to the right.
    let x = -330;
    while (L.heightAt(x, -14) < -4) x += 1;
    const near = game(frame({ x, z: -14, shore: 20 }));
    near.run(4);
    const heard = surf(near.audio).filter((s) => s.gain > 0.01);
    expect(heard).toHaveLength(2);
    for (const s of heard) expect(s.pan).toBeGreaterThan(0.2);
    vi.unstubAllGlobals();
    const far = game(frame({ x: 0, z: 640 }));
    far.run(4);
    for (const s of surf(far.audio)) expect(s.gain).toBeLessThan(0.002);
  });

  it('the horn is at the lighthouse, a gull where it flies, thunder where it struck, the Nordlys on her way', ({ onTestFinished }) => {
    const f = frame({ x: 300, z: -122, rain: 0.5, gulls: 1, crier: () => ({ x: 260, z: -122 }), ship: { x: 300 + 190, z: -122 + 60 } }), { audio, sound, run } = game(f);
    // An unseeded 9.5 s gap can leave only one two-note cry in 12 s.
    // Fix the schedule after audio setup, with four notes per cry at 3 s and 9 s.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    onTestFinished(() => random.mockRestore());
    const pans = (from: number, test: (n: FakeNode) => boolean) => audio.started.slice(from).filter(({ node }) => test(node)).map(({ node }) => pan(node, audio.currentTime + 0.01));
    const hz = (node: FakeNode): number => (node.kind === 'oscillator' ? (node.frequency as FakeParam).events[0]?.value ?? (node.frequency as FakeParam).value : 0);
    run(0.1);
    expect(pans(0, (n) => Math.abs(hz(n) - 43) < 1).every((p) => p! > 0.6)).toBe(true);
    let from = audio.started.length, gulls = 0, horns = 0;
    run(12, () => {
      for (const p of pans(from, (n) => n.type === 'triangle' && hz(n) > 1100)) { gulls++; expect(p).toBeLessThan(-0.7); }
      for (const p of pans(from, (n) => n.type === 'sawtooth' && hz(n) === 92)) { horns++; expect(p).toBeGreaterThan(0.7); }
      from = audio.started.length;
    });
    expect(gulls).toBeGreaterThan(2);
    expect(horns).toBe(1);
    from = audio.started.length;
    sound.thunder(900, { x: 300 - 900, z: -122 });
    const roll = audio.started.slice(from);
    expect(roll).toHaveLength(3);
    for (const { node, at } of roll) {
      expect(pan(node, audio.currentTime)).toBeLessThan(-0.7);
      expect(at - audio.currentTime).toBeCloseTo(900 / 343);
    }
  });

  it('its place gives a sound a side and nothing else: thunder far off keeps the highs it has', () => {
    const { audio, sound, run } = game(frame());
    run(0.1);
    for (const d of [60, 300, 1500]) {
      const from = audio.started.length;
      sound.thunder(d, { x: d, z: -400 });
      for (const { node } of audio.started.slice(from)) {
        const all = path(node), side = all.find((n) => n.kind === 'panner')!, level = all.find((n) => n.to.has(side))!, low = all.find((n) => n.kind === 'biquad' && n.to.has(level))!;
        expect((low.frequency as FakeParam).at(audio.currentTime)).toBe(18000);
        expect((level.gain as FakeParam).at(audio.currentTime)).toBeCloseTo(Math.SQRT2);
      }
      run(d / 343 + 14);
    }
  });

  it('a call comes from where they are waiting, and is the same call: the radio itself stays in the middle', () => {
    const calls = (from: L.Spot | null) => {
      const { audio, sound, run } = game(frame({ x: -300, z: 30 }));
      run(0.1);
      const n = audio.started.length;
      sound.speak(LINES.teethSeen[0], 3, from);
      const made = audio.started.slice(n).map(({ at, node }) => ({ node, what: [node.kind, node.type, +(at - audio.currentTime).toFixed(3), ((node.frequency ?? node.playbackRate) as FakeParam).events[0]?.value] }));
      const beep = made.find((m) => m.node.kind === 'oscillator')!, click = made.find((m) => m.node.kind === 'buffer')!;
      // How loud it is in all: one with a place is halved by its panner, one without is in both channels.
      const gains = path(beep.node).filter((g) => g.kind === 'gain').slice(1, 2).map((g) => (g.gain as FakeParam).at(audio.currentTime));
      const out = { made: made.map((m) => m.what), beep: pan(beep.node, audio.currentTime), click: pan(click.node, audio.currentTime), level: gains[0] };
      vi.unstubAllGlobals();
      return out;
    };
    const there = calls(L.TEETH_LANDING), radio = calls(null);
    expect(there.made).toEqual(radio.made);
    expect(there.beep).toBeCloseTo(-0.8);
    expect(there.click).toBeNull();
    expect(radio.beep).toBeNull();
    expect(there.level).toBeCloseTo(Math.SQRT2);
  });

  it('whoever is out there is known to the story: on the rock, but not once aboard, and never the harbour', () => {
    const story = new Story(() => {});
    story.resume({ stage: 'choice', saved: [], aboard: [], otherShip: [], elapsed: 0, route: null });
    story.choose('lanterns');
    expect(story.waiting('tor')).toMatchObject(L.TRAWLER_SIDE);
    expect(story.waiting('edda')).toBeNull();
    expect(story.waiting('maren')).toBeNull();
    story.holds[0].people.splice(2, 1);
    expect(story.waiting('tor')).toBeNull();
    story.resume({ stage: 'choice', saved: [], aboard: [], otherShip: [], elapsed: 0, route: null });
    story.choose('light');
    expect(story.waiting('edda')).toEqual(L.LIGHT_LANDING);
  });

  it('the rocks fall silent once she is away from them', () => {
    const f = frame({ x: 60, z: -500, sea: 1 }), { audio, run } = game(f);
    const rocks = audio.started.length;
    run(5);
    const surfing = audio.started.slice(rocks).filter(({ node }) => node.kind === 'buffer' && (node.playbackRate as FakeParam).value === 0.62);
    expect(surfing.length).toBeGreaterThan(1);
    f.z = 640;
    run(1);
    for (const { node } of surfing) expect(node.stoppedAt).toBeLessThanOrEqual(audio.currentTime);
  });

  it('a night of it leaves nothing behind', () => {
    const f = frame({ rain: 1, gulls: 0.6, crier: () => ({ x: f.x + 20, z: f.z }) }), { audio, sound, run } = game(f);
    let t = 0, most = 0;
    const joined = (): number => audio.nodes.filter((n) => (n.kind === 'buffer' || n.kind === 'oscillator') && !(n.stoppedAt !== undefined && (n.stoppedAt as number) < audio.currentTime)).length;
    const { space } = sound as unknown as { space: { count: number } };
    run(300, () => {
      t += 1 / 60;
      // Round and round past the Teeth, the wreck and the light.
      f.x = Math.sin(t * 0.06) * 480;
      f.z = -100 + Math.cos(t * 0.06) * 380;
      f.ship.x = 640;
      f.ship.z = 900 - t * 4.6;
      if (Math.floor(t * 60) % 400 === 0) sound.thunder(1200, { x: f.x + 1200, z: f.z });
      if (Math.floor(t * 60) % 90 === 0) sound.splash(0.3, { x: f.x + 4, z: f.z });
      most = Math.max(most, space.count);
    });
    expect(most).toBeGreaterThan(4);
    expect(most).toBeLessThanOrEqual(16);
    f.x = 0;
    f.z = 640;
    f.rain = f.gulls = 0;
    f.ship.x = 5000;
    run(20);
    expect(space.count).toBe(0);
    // Rain, wind, two engines' worth of oscillators, the sea, the beach and the radio.
    expect(joined()).toBeLessThan(60);
    sound.dispose();
  });
});
