import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { QualityTier } from '../src/index';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';
import { curbsideLookSettings } from '../examples/curbside-city/curbsideLook';
import { PictureQuality, automaticLevel, type QualityChoice } from '../examples/curbside-city/pictureQuality';
import { LevelChange } from '../examples/curbside-city/levelChange';
import { exportProfile } from '../examples/curbside-city/workshop/profile';

const DAY = 24 * 3600 * 1000, FULL_HD = 1920 * 1080;
function machine(home: QualityTier = 'high') {
  const kept = new Map<string, string>();
  const m = {
    now: 1e12, pixels: FULL_HD, kept,
    storage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
    open: (search = '') => new PictureQuality({ search, home, pixels: () => m.pixels, storage: m.storage, now: () => m.now }),
    /** Open the game, play a minute at `ms` a frame, close it. The level it ran on. */
    play(ms: number | ((t: QualityTier) => number), scale = 1): QualityTier {
      const q = m.open(), tier = q.start();
      q.playing();
      const each = typeof ms === 'number' ? ms : ms(tier);
      for (let t = 0; t < 60_000; t += each) q.frame(each, tier, scale, true);
      m.now += DAY;
      return tier;
    },
  };
  return m;
}

describe('Automatic', () => {
  it('stays where it runs smoothly, and steps down where it does not', () => {
    const quick = machine();
    expect([quick.play(16.7), quick.play(16.7), quick.play(16.7)]).toEqual(['high', 'high', 'high']);
    const slow = machine(), ms = (t: QualityTier) => ({ high: 31, medium: 24, low: 15, phone: 9, ultra: 60 })[t];
    expect([slow.play(ms), slow.play(ms), slow.play(ms), slow.play(ms)]).toEqual(['high', 'medium', 'low', 'low']);
  });

  it('counts a level as too slow when only a much smaller picture kept it smooth', () => {
    const m = machine();
    expect([m.play(16.7, 0.62), m.play(16.7)]).toEqual(['high', 'medium']);
    const near = machine();
    expect([near.play(16.7, 0.86), near.play(16.7)]).toEqual(['high', 'high']);
  });

  it('goes up again: in a smaller window, and after some weeks', () => {
    const m = machine(), ms = (t: QualityTier) => (t === 'high' ? 28 : 16.7);
    m.play(ms);
    expect(m.play(ms)).toBe('medium');
    m.pixels = 1280 * 720;
    expect(m.play(16.7)).toBe('high');
    m.pixels = FULL_HD;
    expect(m.play(ms)).toBe('high');
    expect(m.play(ms)).toBe('medium');
    m.now += 30 * DAY;
    expect(m.play(ms)).toBe('high');
  });

  it('retries one level higher once after 5 smooth minutes at full sharpness, and backs off when retry fails', () => {
    const m = machine();
    const playMins = (mins: number, ms: number, scale = 1): QualityTier => {
      const q = m.open(), tier = q.start();
      q.playing();
      for (let t = 0; t < mins * 60_000 + 15_000; t += ms) q.frame(ms, tier, scale, true);
      m.now += DAY;
      return tier;
    };
    // Initial start on high is slow → drops to medium.
    expect(playMins(1, 28, 0.7)).toBe('high');
    // 4 smooth minutes on medium is not yet enough; lowered scale (<0.98) does not earn a retry.
    expect(playMins(4, 15, 1)).toBe('medium');
    expect(playMins(3, 15, 0.85)).toBe('medium');
    // Finishing the 5th smooth minute at full sharpness arms one upward retry on the next start.
    expect(playMins(1.5, 15, 1)).toBe('medium');
    // Next start retries high once — and fails (still slow) → doubles required wait to 10 minutes.
    expect(playMins(1, 28, 0.7)).toBe('high');
    expect(playMins(6, 15, 1)).toBe('medium');
    // Still medium after only 6 minutes; wait until 10+ smooth minutes elapse.
    expect(playMins(5, 15, 1)).toBe('medium');
    // Now retries high again — and succeeds smoothly, staying on high on the following start.
    expect(playMins(1, 16, 1)).toBe('high');
    expect(playMins(1, 16, 1)).toBe('high');
  });

  it('keeps a level that ran well until it clearly does not: between two levels, no other one each evening', () => {
    const m = machine();
    expect([m.play(16.7, 0.82), m.play(16.7, 0.74), m.play(16.7, 0.76), m.play(16.7, 0.72)]).toEqual(['high', 'high', 'high', 'high']);
    expect([m.play(16.7, 0.6), m.play(16.7, 0.76)]).toEqual(['high', 'medium']);
    // Nor is it back at once for the same reason: 0.76 is not what a level starts to run well at.
    expect(m.play(16.7, 0.76)).toBe('low');
  });

  it('keeps the better picture where a level less is no quicker: a display of 50 a second, a slow processor', () => {
    const m = machine();
    expect([m.play(20), m.play(20), m.play(20), m.play(20)]).toEqual(['high', 'medium', 'high', 'high']);
  });

  it('never picks Ultra, starts a tablet on Medium and leaves a phone on its own level', () => {
    expect(automaticLevel('high', { ultra: { ms: 8, scale: 1, pixels: FULL_HD, at: 1 } }, FULL_HD, 1)).toBe('high');
    const pad = machine('medium');
    expect([pad.play(30), pad.play(30)]).toEqual(['medium', 'low']);
    const phone = machine('phone');
    expect([phone.play(40), phone.play(40), phone.play(8)]).toEqual(['phone', 'phone', 'phone']);
  });

  it('writes nothing in play on a phone, and how it ran once the page is hidden', () => {
    const m = machine('phone'), q = m.open();
    q.start();
    q.playing();
    let writes = 0;
    const { setItem } = m.storage;
    m.storage.setItem = (k, v) => { writes++; setItem(k, v); };
    for (let i = 0; i < 12_000; i++) q.frame(20, 'phone', 1, true);
    expect(writes).toBe(0);
    expect(q.line('phone')).toMatch(/Phone ran here at 50 pictures a second\./);
    // Another tab's choice is not written over.
    m.open().choose('low');
    writes = 0;
    q.hidden();
    q.hidden();
    expect(writes).toBe(1);
    expect(JSON.parse(m.kept.get('curbside.quality')!)).toMatchObject({ choice: 'low', ran: { phone: { ms: 20 } } });
  });

  it('leaves out the first frames, pauses and hitches', () => {
    const m = machine(), q = m.open();
    q.start();
    for (let i = 0; i < 4000; i++) q.frame(i % 40 < 8 ? 200 : 16, 'high', 1, i % 40 !== 39);
    for (let i = 0; i < 200; i++) q.frame(900, 'high', 1, true);
    expect(JSON.parse(m.kept.get('curbside.quality')!).ran.high.ms).toBe(16);
  });
});

describe('a choice', () => {
  it('is what the next start uses; an address that asks for a level wins, and nothing there is remembered', () => {
    const m = machine();
    m.open().choose('low');
    expect(m.open().start()).toBe('low');
    for (const key of ['tier', 'preset']) expect(m.open(`?map=city&${key}=ultra`).start()).toBe('ultra');
    const there = m.open('?tier=high');
    expect(there.adapts).toBe(false);
    for (let i = 0; i < 6000; i++) there.frame(40, 'high', 1, true);
    expect(JSON.parse(m.kept.get('curbside.quality')!).ran).toEqual({});
    expect(m.open('?tier=nonsense').start()).toBe('low');
  });

  it('is taken when Settings closes, once', () => {
    const q = machine().open();
    q.start();
    expect(q.settle()).toBeNull();
    for (const c of ['low', 'medium', 'high', 'ultra'] as QualityChoice[]) q.choose(c);
    expect(q.line('high')).toMatch(/Changes when you close Settings/);
    expect(q.settle()).toBe('ultra');
    expect(q.settle()).toBeNull();
  });

  it('does not lock anyone out: after two starts that never got to play, a start without it', () => {
    const m = machine();
    m.open().choose('ultra');
    expect([m.open().start(), m.open().start()]).toEqual(['ultra', 'ultra']);
    const q = m.open();
    expect(q.start()).toBe('high');
    expect(q.line('high')).toMatch(/Ultra didn’t finish loading twice/);
    q.playing();
    expect(m.open().start()).toBe('ultra');
  });

  it('belongs to the machine: no part of a save, and a phone’s stays its own', () => {
    const m = machine();
    m.open().choose('ultra');
    expect(JSON.stringify(exportProfile({ ...m.storage, removeItem() {} }))).not.toContain('ultra');
    expect(machine('phone').open().start()).toBe('phone');
  });

  it('says on a phone that its own level is the lightest, and that every other one is heavier', () => {
    const q = machine('phone').open(), said = (c: QualityChoice) => { q.choose(c); return q.line('phone'); };
    expect(said('auto')).toMatch(/lightest/);
    for (const c of ['low', 'medium', 'high', 'ultra'] as QualityChoice[]) {
      expect(said(c)).toMatch(/[Hh]eav/);
      expect(said(c)).not.toMatch(/lightest/);
      expect(said(c).length).toBeLessThan(100);
    }
    const computer = machine().open();
    computer.choose('low');
    expect(computer.line('high')).toMatch(/lightest/);
  });

  it('speaks of speed only where it was measured, in a short line', () => {
    const m = machine(), fresh = m.open();
    for (const c of ['auto', 'low', 'medium', 'high', 'ultra'] as QualityChoice[]) {
      fresh.choose(c);
      expect(fresh.line('high').length).toBeLessThan(100);
      expect(fresh.line('high')).not.toMatch(/pictures a second/);
    }
    m.open().choose('high');
    m.play(20);
    expect(m.open().line('high')).toMatch(/Ran here at 50 pictures a second\.$/);
  });

  it('reads what is not its own as nothing', () => {
    const m = machine();
    for (const text of ['x', '[]', '7', '{"choice":"best","ran":{"high":{"ms":"4"}},"starts":-3}', '{"ran":null}']) {
      m.kept.set('curbside.quality', text);
      const q = m.open();
      expect([q.choice, q.start()]).toEqual(['auto', 'high']);
    }
  });
});

describe('a change of level in play', () => {
  it('goes to the choice made last, also when that is the level still on screen', () => {
    let onScreen: QualityTier = 'high';
    const change = new LevelChange(() => onScreen);
    expect([change.level, change.busy]).toEqual(['high', false]);
    const low = change.begin('low');
    expect([change.level, change.busy, change.current(low)]).toEqual(['low', true, true]);
    // High again before the pipeline has heard of Low: that is a change too.
    const high = change.begin('high');
    expect([change.level, change.current(low), change.current(high)]).toEqual(['high', false, true]);
    expect([change.end(low), change.busy]).toEqual([false, true]);
    expect([change.end(high), change.busy, change.level]).toEqual([true, false, 'high']);
    // One that failed on the way leaves what is on screen.
    change.end(change.begin('medium'));
    expect(change.level).toBe('high');
    onScreen = 'low';
    expect(change.level).toBe('low');
  });

  it('is waited for by a town picked on the map, until the pipeline has the level and no longer', async () => {
    let onScreen: QualityTier = 'high', there = false;
    const change = new LevelChange(() => onScreen);
    expect(change.atPipeline()).toBeNull();
    change.begin('medium');
    const turn = change.begin('low');
    void change.atPipeline()!.then(() => (there = true));
    await Promise.resolve();
    expect(there).toBe(false);
    onScreen = 'low';
    change.reached();
    await Promise.resolve();
    expect([there, change.busy]).toEqual([true, true]);
    expect(change.atPipeline()).toBeNull();
    change.end(turn);
    // Nor for ever, should the change fail.
    const failed = change.begin('ultra'), wait = change.atPipeline();
    expect(wait).not.toBeNull();
    change.end(failed);
    await wait;
  });

  it('ends with the settings of a fresh start on that level, whatever was played before', () => {
    const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
    const look = (t: QualityTier) => ({ ...curbsideLookSettings(t), shadows: t === 'low' ? 'hard' : 'soft (PCF)' });
    const make = (tier: QualityTier) => {
      const renderer = new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {}, removeEventListener() {}, remove() {} } as never });
      const Pipeline = GamePipeline as unknown as new (...a: unknown[]) => GamePipeline;
      const p = new Pipeline({ renderer, backendName: 'WebGPU', isWebGPU: true }, new THREE.Scene(), new THREE.PerspectiveCamera(), { tier, container: null, autoResize: false }, () => {}, { live: null, early: null });
      p.setQuality(tier, look(tier));
      return p;
    };
    const fresh = Object.fromEntries(tiers.map((t) => [t, { ...make(t).settings }]));
    for (const from of tiers) for (const to of tiers) {
      if (from === to) continue;
      const p = make(from);
      p.setMotionBlur(0.5); // driving fast
      p.setQuality(to, look(to));
      expect(p.settings, `${from} to ${to}`).toEqual(fresh[to]);
    }
  });

  it('keeps the exposure a game gave its pipeline, or set in play, and so does a fork of it', () => {
    const renderer = new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {}, removeEventListener() {}, remove() {} } as never });
    const Pipeline = GamePipeline as unknown as new (...a: unknown[]) => GamePipeline;
    const world = () => [new THREE.Scene(), new THREE.PerspectiveCamera()] as const;
    const p = new Pipeline({ renderer, backendName: 'WebGPU', isWebGPU: true }, ...world(), { tier: 'high', exposure: 1.4, container: null, autoResize: false }, () => {}, { live: null, early: null });
    const other = p.fork(...world(), { exposure: 0.8 });
    for (const tier of ['medium', 'phone', 'ultra', 'high'] as QualityTier[]) {
      p.setQuality(tier);
      other.setQuality(tier);
      expect([p.settings.exposure, other.settings.exposure, renderer.toneMappingExposure]).toEqual([1.4, 0.8, 1.4]); // (The waiting world is not on the renderer.)
    }
    p.setExposure(1.1);
    p.clearOverrides();
    p.setQuality('low');
    expect(p.settings.exposure).toBe(1.1);
  });
});

describe('a phone on a level too heavy for it', () => {
  const kept = (m: ReturnType<typeof machine>) => JSON.parse(m.kept.get('curbside.quality')!) as { choice: string; inPlay?: string };
  const onHigh = (m: ReturnType<typeof machine>) => {
    m.open().choose('high');
    const q = m.open();
    expect(q.start()).toBe('high');
    q.playing();
    return q;
  };

  it('goes back to Automatic after the page was taken in the middle of play, and says so once', () => {
    const m = machine('phone');
    onHigh(m).frame(40, 'high', 1, true);
    const next = m.open();
    expect(next.start()).toBe('phone');
    expect(next.choice).toBe('auto');
    expect(next.takeNews()).toContain('High was too much');
    expect(next.takeNews()).toBeNull();
    expect(next.line('phone')).toContain('High was too much');
    expect(next.report).toBe('chosen auto, starts on phone, was closed in play on high last time');
    next.playing();
    expect([m.open().start(), kept(m).inPlay]).toEqual(['phone', undefined]);
  });

  it('keeps the choice when the page was left, hidden or closed by the player', () => {
    const m = machine('phone'), q = onHigh(m);
    expect(kept(m).inPlay).toBe('high');
    q.hidden();
    expect(kept(m).inPlay).toBeUndefined();
    q.shown();
    expect(kept(m).inPlay).toBe('high');
    q.hidden();
    const next = m.open();
    expect([next.start(), next.choice, next.takeNews()]).toEqual(['high', 'high', null]);
  });

  it('counts a lost graphics device, and a level changed to in play', () => {
    const m = machine('phone'), q = onHigh(m);
    q.lost();
    q.hidden();
    expect(m.open().start()).toBe('phone');
    const n = machine('phone'), r = n.open();
    r.start();
    r.playing();
    expect(kept(n).inPlay).toBeUndefined();
    r.choose('medium');
    r.frame(20, r.settle()!, 1, true);
    expect(n.open().start()).toBe('phone');
  });

  it('may be chosen again, and starting on the own level after two failed starts is no heavy level', () => {
    const m = machine('phone');
    onHigh(m);
    m.open().start();
    expect(onHigh(m).choice).toBe('high');
    const n = machine('phone');
    n.open().choose('ultra');
    n.open().start();
    n.open().start();
    const q = n.open();
    expect(q.start()).toBe('phone');
    q.playing();
    expect([kept(n).inPlay, kept(n).choice]).toEqual([undefined, 'ultra']);
  });

  it('says that a chosen level is heavy, once, and nothing where it runs well or on Automatic', () => {
    const run = (home: QualityTier, choice: QualityChoice, ms: number) => {
      const m = machine(home);
      m.open().choose(choice);
      const q = m.open(), tier = q.start();
      q.playing();
      const said: string[] = [];
      for (let t = 0; t < 120_000; t += ms) {
        q.frame(ms, tier, 1, true);
        const news = q.takeNews();
        if (news) said.push(news);
      }
      return said;
    };
    expect(run('phone', 'high', 40)).toEqual(['High is heavy for this device: 25 pictures a second. Smoother: Settings, Picture quality, Automatic.']);
    expect([run('phone', 'high', 16.7), run('phone', 'auto', 40), run('high', 'ultra', 40)]).toEqual([[], [], []]);
  });

  it('leaves a computer alone: it has more than one window, and the memory', () => {
    const m = machine('high');
    m.open().choose('ultra');
    const q = m.open();
    q.start();
    q.playing();
    q.frame(30, 'ultra', 1, true);
    expect(m.open().start()).toBe('ultra');
  });
});
