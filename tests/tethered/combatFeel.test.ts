import { afterEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../../examples/tethered/src/client/audio.ts';
import { CombatFeel, flyby, stoneImpact } from '../../examples/tethered/src/client/combatFeel.ts';
import { animHit, animReset, newAnim } from '../../examples/tethered/src/client/frameanim.ts';
import { W, PISTOL } from '../../examples/tethered/src/sim/weapons.ts';
import { World, type GameEvent } from '../../examples/tethered/src/sim/world.ts';
import { box } from '../../examples/tethered/src/sim/math.ts';
import { flatMap } from './flatmap.ts';

const held = (weapon: number) => ({ weapon, switchT: 0, reloadT: 0, ads: 0, railCharge: 0, load: 0 });

describe('TETHER weapon handling', () => {
  it('matches physical time at 30, 60 and 120 Hz', () => {
    function sample(fps: number) {
      const motion = new CombatFeel();
      motion.fire(W.Scatter, true);
      motion.hit(40, true, 0, -3, -4);
      for (let i = 0; i < fps / 30; i++) motion.update(held(W.Scatter), 1 / fps, 1);
      return [motion.x, motion.y, motion.z, motion.yaw, motion.pitch, motion.roll, motion.cameraRoll];
    }
    const base = sample(30);
    for (const fps of [60, 120]) sample(fps).forEach((n, i) => expect(n).toBeCloseTo(base[i], 10));
  });
  it('distinguishes weapon profiles, steadies under ADS and respects zero combat motion', () => {
    const recoil = (weapon: number, alt = false, ads = 0, scale = 1, duplex = false) => {
      const motion = new CombatFeel();
      motion.fire(weapon, alt, duplex);
      motion.update({ ...held(weapon), ads }, 1 / 30, scale);
      return motion.z;
    };
    expect(recoil(W.Rail, true)).toBeGreaterThan(recoil(W.Rail));
    expect(recoil(W.Scatter)).toBeGreaterThan(recoil(W.Carbine));
    expect(recoil(W.Carbine)).toBeGreaterThan(recoil(W.Smg));
    expect(recoil(W.Carbine, false, 0, 1, true)).toBeGreaterThan(recoil(W.Carbine));
    expect(recoil(W.Pistol, false, 1)).toBeLessThan(0.4 * recoil(W.Pistol));
    expect(recoil(W.Mortar, true, 0, 0)).toBe(0);
    expect(recoil(W.Blade)).toBe(0);
  });
  it('cycles heavy weapons and seats a fresh cell with no motion left after a switch', () => {
    const motion = new CombatFeel();
    motion.fire(W.Scatter, false);
    motion.update(held(W.Scatter), 0.445, 1);
    expect(motion.y).toBeLessThan(-0.03);
    motion.update(held(W.Smg), 1 / 60, 1);
    expect(motion.y).toBe(0);
    expect(motion.z).toBe(0);
    const mag = Object.freeze({ ...held(W.Pistol), reloadT: PISTOL.reload * 0.38 });
    motion.update(mag, 1 / 60, 1);
    expect(motion.roll).toBeGreaterThan(0.5);
    expect(motion.y).toBeGreaterThan(0.05);
    motion.update(held(W.Pistol), 1 / 60, 1);
    expect(motion.roll).toBe(0);
    expect(motion.z).toBe(0);
  });
  it('reverses flinch with the incoming direction and bounds sustained recoil', () => {
    const a = new CombatFeel(),
      b = new CombatFeel();
    a.hit(40, false, 0, 1, 0);
    b.hit(40, true, Math.PI, 1, 0);
    for (const m of [a, b]) m.update(held(W.Pistol), 1 / 30, 1);
    expect(a.cameraRoll).toBeGreaterThan(0);
    expect(a.cameraRoll).toBeCloseTo(-b.cameraRoll);
    expect(a.y).toBeGreaterThan(b.y);
    for (let i = 0; i < 200; i++) {
      a.hit(100, true, 0, 1, 0);
      a.fire(W.Rail, true);
      a.update(held(W.Rail), 1 / 60, 1);
      expect(Math.abs(a.cameraRoll)).toBeLessThan(0.06);
      expect(a.z).toBeLessThan(0.11);
    }
    a.update(held(W.Rail), 2, 1);
    expect(a.cameraRoll).toBeCloseTo(0, 7);
    a.reset();
    expect(a.cameraRoll).toBe(0);
    const body = newAnim();
    animHit(body, 6, false);
    expect(body.squash.v).toBe(0);
    animHit(body, 62, false);
    expect(body.squash.v).toBeGreaterThan(3);
    for (let i = 0; i < 20; i++) animHit(body, 100, false);
    expect(body.squash.v).toBeLessThanOrEqual(7);
    animReset(body);
    expect(body.squash.v).toBe(0);
  });
});

describe('TETHER spatial audio', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ear = { x: 0, y: 1, z: 0 };
  const tracer = {
    type: 'tracer',
    from: { ...ear, x: 1, z: -12 },
    to: { ...ear, x: 1, z: 4 },
    p: 1,
    weapon: W.Carbine,
    alt: false,
  } as const;
  const strike = {
    type: 'impact',
    pos: { x: 0, y: 0, z: -5 },
    normal: { x: 0, y: 1, z: 0 },
    weapon: W.Scatter,
  } as const;
  it('only whistles along a passing segment, and detects metal and concrete', () => {
    const w = new World(flatMap(box(3, 0, -5, 5, 3, -3)), { seed: 1 });
    expect(stoneImpact(w.col, strike)).toBe(true);
    expect(stoneImpact(w.col, { ...strike, pos: { x: 4, y: 3, z: -4 } })).toBe(false);
    expect(flyby(tracer.from, tracer.to, ear)).toEqual({ x: 1, y: 1, z: 0 });
    expect(flyby(tracer.from, tracer.to, { ...ear, x: -2 })).toBeNull();
    expect(flyby(tracer.from, tracer.to, tracer.to)).toBeNull();
    expect(flyby(tracer.from, tracer.to, tracer.from)).toBeNull();
    expect(flyby(tracer.from, tracer.from, ear)).toBeNull();
  });

  it('caps repeated sounds, pans flybys, filters through cover, and skips muted playback', () => {
    const { floor, metal } = { floor: strike, metal: { ...strike, pos: { x: 4, y: 3, z: -4 } } };
    class Param {
      value = 0;
      setValueAtTime() {}
      exponentialRampToValueAtTime() {}
      setTargetAtTime() {}
      cancelScheduledValues() {}
    }
    class Node {
      gain = new Param();
      frequency = new Param();
      Q = new Param();
      pan = new Param();
      playbackRate = new Param();
      connect(n: Node) {
        return n;
      }
      disconnect() {}
      start() {
        starts++;
      }
      stop() {}
    }
    const pans: Node[] = [],
      filters: Node[] = [];
    let starts = 0,
      now = 0;
    class FakeContext {
      state = 'running';
      sampleRate = 48000;
      destination = new Node();
      get currentTime() {
        return now;
      }
      createGain() {
        return new Node();
      }
      createDynamicsCompressor() {
        return new Node();
      }
      createBuffer() {
        return { getChannelData: () => new Float32Array(100) };
      }
      createOscillator() {
        return new Node();
      }
      createBufferSource() {
        return new Node();
      }
      createStereoPanner() {
        const n = new Node();
        pans.push(n);
        return n;
      }
      createBiquadFilter() {
        const n = new Node();
        filters.push(n);
        return n;
      }
    }
    vi.stubGlobal('AudioContext', FakeContext);
    const w = new World(flatMap(box(-2, 0, -3, 2, 3, -2), box(3, 0, -5, 5, 3, -3)), { seed: 1 });
    const a = new Audio();
    a.start();
    a.setListener(ear.x, ear.y, ear.z, 0);
    const volley: GameEvent[] = Array(20).fill([tracer, floor]).flat();
    a.consume(volley, w, 0);
    expect(starts).toBe(4);
    expect(pans[0].pan.value).toBeGreaterThan(0);
    expect(filters.some((f) => f.frequency.value === 900)).toBe(true);
    a.consume(volley, w, 0);
    expect(starts).toBe(4);
    now = 0.08;
    a.consume([tracer, metal], w, 0);
    expect(starts).toBe(7);
    now = 2;
    a.setVolume(0);
    a.consume(volley, w, 0);
    expect(starts).toBe(7);
  });
});
