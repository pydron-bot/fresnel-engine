/** TETHER through the engine's 3D sound: a frame is found by ear at least as well as with the game's own panner before it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ear } from '../../src/index.ts';
import { Audio, arenaLaw } from '../../examples/tethered/src/client/audio.ts';
import { World, type GameEvent } from '../../examples/tethered/src/sim/world.ts';
import { W } from '../../examples/tethered/src/sim/weapons.ts';
import { FakeAudio, FakeParam, type FakeNode } from '../helpers/fakeAudio.ts';
import { box, type Box } from '../../examples/tethered/src/sim/math.ts';
import { flatMap } from './flatmap.ts';

afterEach(() => vi.unstubAllGlobals());

const YAW = 0.4;
const ear: Ear = { x: 3, y: 1.7, z: -2, dirX: -Math.sin(YAW), dirZ: -Math.cos(YAW), vx: 0, vz: 0, ease: 0, behind: 0 };

/** A match with an enemy, and what its sounds were made into. `binaural`: as on a computer, else as on a phone. */
function match(boxes: Box[] = [], binaural = false, Game = Audio) {
  const audio = new FakeAudio();
  const make = { ...audio } as Record<string, unknown>;
  if (!binaural) make.createPanner = undefined;
  // The clock is the test's.
  Object.defineProperty(make, 'currentTime', { get: () => audio.currentTime });
  vi.stubGlobal('AudioContext', function () { return make; });
  const w = new World(flatMap(...boxes), { seed: 1 });
  const me = w.addPlayer('Me', 0, false), foe = w.addPlayer('Foe', 1, false);
  me.pos = { x: 0, y: 0, z: 0 };
  foe.pos = { x: 8, y: 0, z: -8 };
  const a = new Game();
  a.musicVolume = 0;
  a.start();
  const look = (yaw = 0): void => a.setListener(0, 1.6, 0, yaw);
  look();
  const run = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      audio.currentTime += 1 / 60;
      look();
      each?.();
    }
  };
  return { audio, a, w, me, foe, run, look };
}
/** The chain of a placed sound that a source plays into: low-pass, level, side. */
function chainOf(audio: FakeAudio, source: FakeNode): { cutoff: number; gain: number; pan: number } | null {
  const seen: FakeNode[] = [source];
  for (let i = 0; i < seen.length && i < 40; i++) for (const n of seen[i].to) seen.push(n as FakeNode);
  const pan = seen.find((n) => n.kind === 'panner');
  if (!pan) return null;
  const gain = seen.find((n) => n.to.has(pan))!, low = seen.find((n) => n.to.has(gain))!, t = audio.currentTime;
  return { cutoff: (low.frequency as FakeParam).at(t), gain: (gain.gain as FakeParam).at(t), pan: (pan.pan as FakeParam).at(t) };
}
const shot = (p: number): GameEvent => ({ type: 'fire', p, weapon: W.Carbine, alt: false }) as GameEvent;

describe('what an ear hears in the arena', () => {
  it('is what the game’s own panner made of it: as loud, as bright, and at least as far to the side', () => {
    const out = { gain: 0, pan: 0, cutoff: 0, echo: 0 };
    let seed = 3;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 4000; i++) {
      const x = ear.x + (rnd() - 0.5) * 300, y = rnd() * 12, z = ear.z + (rnd() - 0.5) * 300;
      const dx = x - ear.x, dy = y - ear.y, dz = z - ear.z, d = Math.hypot(dx, dy, dz);
      if (Math.hypot(dx, dz) < 1.5) continue;
      arenaLaw(ear, x, y, z, 9, Infinity, out);
      expect(out.gain).toBeCloseTo(1 / (1 + d / 9), 10);
      // A `PannerNode` with `equalpower`: the angle on the ground, folded to the front, a quarter turn being one ear alone.
      let angle = Math.atan2(dx * Math.cos(YAW) - dz * Math.sin(YAW), -dx * Math.sin(YAW) - dz * Math.cos(YAW));
      if (angle > Math.PI / 2) angle = Math.PI - angle;
      if (angle < -Math.PI / 2) angle = -Math.PI - angle;
      expect(Math.abs(out.pan)).toBeGreaterThanOrEqual(Math.abs(angle) / (Math.PI / 2) - 1e-6);
      // Engines had a panner of their own.
      expect(Math.abs(out.pan)).toBeGreaterThanOrEqual(0.85 * Math.abs(Math.sin(angle)) - 1e-6);
      expect(Math.sign(out.pan)).toBe(Math.sign(angle));
      const behind = Math.max(0, (dx * Math.sin(YAW) + dz * Math.cos(YAW)) / d);
      if (d > 18 || behind > 0.25) expect(out.cutoff).toBeCloseTo(Math.max(2500, 14500 - d * 85 - behind * 7400), 6);
      else expect(out.cutoff).toBeGreaterThan(20000);
      expect(out.echo).toBeCloseTo(Math.min(0.36, Math.max(0, (d - 4) / 48) * 0.36), 10);
    }
  });

  it('a shot comes from its side, dulled at once behind a wall, also one the listener leans on', () => {
    const open = match();
    open.a.consume([shot(open.foe.id)], open.w, open.me.id);
    const clear = chainOf(open.audio, open.audio.started.at(-1)!.node)!;
    expect(clear.pan).toBeCloseTo(Math.SQRT1_2);
    expect(clear.cutoff).toBeGreaterThan(20000);
    vi.unstubAllGlobals();
    // 40 cm from the listener's eyes.
    const hugged = match([box(0.3, 0, -20, 0.6, 4, 20)]);
    hugged.a.consume([shot(hugged.foe.id)], hugged.w, hugged.me.id);
    const shut = chainOf(hugged.audio, hugged.audio.started.at(-1)!.node)!;
    expect(shut.cutoff).toBeCloseTo(900);
    expect(shut.gain / clear.gain).toBeCloseTo(0.4, 2);
  });

  it('every shot of one frame starts behind its wall, however many there are', () => {
    const { audio, a, w, me, foe } = match([box(3, 0, -20, 3.4, 4, 20)]);
    const from = audio.started.length;
    a.consume(Array(12).fill(shot(foe.id)), w, me.id);
    const chains = audio.started.slice(from).map(({ node }) => chainOf(audio, node)!);
    expect(chains.length).toBeGreaterThanOrEqual(24);
    for (const c of chains) expect(c.cutoff).toBeCloseTo(900);
  });

  it('a corridor’s own walls do not dull what is in plain sight', () => {
    const { audio, a, w, me, foe, run } = match([box(-1.6, 0, -40, -1.2, 4, 40), box(1.2, 0, -40, 1.6, 4, 40)]);
    foe.pos = { x: 0, y: 0, z: -25 };
    a.consume([{ type: 'explode', pos: { x: 0, y: 1, z: -25 }, radius: 4, kind: 'rocket', owner: foe.id } as GameEvent], w, me.id);
    const { node } = audio.started.at(-1)!;
    const before = chainOf(audio, node)!;
    run(0.5);
    expect(chainOf(audio, node)!.cutoff).toBeCloseTo(before.cutoff, 0);
    expect(chainOf(audio, node)!.gain).toBeCloseTo(before.gain, 3);
  });

  it('on a computer a sound is put round the head as the player looks, up and down too', () => {
    const { audio, a, w, me, foe } = match(undefined, true);
    a.setListener(0, 1.6, 0, 0, -0.5);
    // Straight along the line of sight, down on the ground ahead.
    foe.pos = { x: 0, y: 1.6 - 12 * Math.tan(0.5) - 1.62, z: -12 };
    a.consume([{ type: 'explode', pos: { x: 0, y: 1.6 - 12 * Math.tan(0.5), z: -12 }, radius: 4, kind: 'rocket', owner: foe.id } as GameEvent], w, me.id);
    const head = audio.nodes.filter((n) => n.kind === 'head').at(-1)! as unknown as Record<string, FakeParam>;
    expect(head.positionX.value).toBeCloseTo(0);
    expect(head.positionY.value).toBeCloseTo(0);
    expect(head.positionZ.value).toBeCloseTo(-1);
  });
});

describe('voices in a firefight', () => {
  it.each([['a phone', false, 32], ['a computer', true, 48]])('on %s: sounds round the head %s, and at most %i of them', async (_, mouse, most) => {
    // The browser has it all: it is the pointer that tells them apart.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: fine)' && mouse }));
    vi.resetModules();
    const { audio, a, w, me, foe } = match([], true, (await import('../../examples/tethered/src/client/audio.ts')).Audio);
    const { space } = a as unknown as { space: { count: number } };
    for (let i = 0; i < 80; i++) a.consume([shot(foe.id)], w, me.id);
    expect(space.count).toBe(most);
    expect(audio.nodes.some((n) => n.kind === 'head')).toBe(mouse);
    a.dispose();
  });

  it('every press in a menu is heard, though no frame of the match runs', () => {
    const { audio, a } = match();
    const from = audio.started.length;
    for (let i = 0; i < 40; i++) {
      audio.currentTime += 1;
      a.uiClick();
    }
    expect(audio.started.length - from).toBe(40);
  });

  it('steps are still heard when every voice is taken, and none is left over afterwards', () => {
    const { audio, a, w, me, foe, run } = match();
    foe.onGround = true;
    foe.vel = { x: 6, y: 0, z: 0 };
    const { space } = a as unknown as { space: { count: number; placed: { rank: number }[] } };
    let steps = 0, most = 0;
    run(4, () => {
      a.consume(Array(14).fill(shot(foe.id)), w, me.id);
      const before = audio.started.length;
      a.stepFootsteps(w, me.id, 1 / 60);
      if (audio.started.length > before) steps++;
      most = Math.max(most, space.count);
    });
    expect(most).toBe(48);
    // One every 2.05 m at 6 m/s.
    expect(steps).toBe(11);
    run(3);
    expect(space.count).toBe(0);
  });

  it.each([['a phone', false], ['a computer', true]])('on %s the nearest engine crosses from side to side, falls in pitch as it passes, and stops with its crew', (_, binaural) => {
    const { audio, a, w, me, foe, run } = match([], binaural);
    const v = { id: 1, kind: 'raider', pos: { x: -30, y: 0, z: -6 }, vel: { x: 25, y: 0, z: 0 }, throttle: 1, driver: foe.id, gunner: -1 };
    w.vehicles.push(v as unknown as World['vehicles'][number]);
    const heard: { pan: number; hz: number }[] = [];
    const from = audio.started.length;
    run(2.4, () => {
      v.pos.x += 25 / 60;
      a.setEngines(w, me.id);
      const { node } = audio.started[from];
      heard.push({ pan: chainOf(audio, node)!.pan, hz: (node.frequency as FakeParam).at(audio.currentTime) });
    });
    expect(audio.started.length - from).toBe(3);
    expect(heard[30].pan).toBeLessThan(-0.6);
    expect(heard.at(-1)!.pan).toBeGreaterThan(0.6);
    expect(12 * Math.log2(heard.at(-1)!.hz / heard[40].hz)).toBeLessThan(-1.5);
    v.driver = -1;
    a.setEngines(w, me.id);
    run(1);
    expect(audio.started.slice(from).every(({ node }) => (node.stoppedAt as number) <= audio.currentTime)).toBe(true);
    a.dispose();
  });
});
