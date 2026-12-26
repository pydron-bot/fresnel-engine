import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SoundKit, WideSound, engineMix, hear, parseSoundPack } from '../src/index';
import { ALOUD, CITY_BARK_BANK } from '../examples/curbside-city/citizensAndGangs';
import { CitySounds, lineKey, type CityHeard, type CurbsideAudioBus } from '../examples/curbside-city/citySounds';

const file = (name: string): ArrayBuffer => Uint8Array.from(readFileSync(`examples/public/assets/curbside/${name}`)).buffer;

/** Enough of Web Audio to play on: what was started, and where each gain was sent. */
function fakeContext() {
  const started: { loop: boolean; rate: number; stopped: boolean }[] = [];
  const param = (v = 0) => ({ value: v, setTargetAtTime(x: number) { this.value = x; }, cancelScheduledValues() {} });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = {
    currentTime: 0,
    createDynamicsCompressor: () => ({ ...node(), threshold: param(), ratio: param(), attack: param(), release: param() }),
    createBufferSource: () => {
      const rec = { loop: false, rate: 1, stopped: false };
      return {
        ...node(), buffer: null, playbackRate: param(1), loopStart: 0, loopEnd: 0,
        set loop(v: boolean) { rec.loop = v; },
        start() { started.push(rec); },
        stop() { rec.stopped = true; },
      };
    },
    createBiquadFilter: () => ({ ...node(), type: '', frequency: param() }),
    createGain: () => ({ ...node(), gain: param(1) }),
    createStereoPanner: () => ({ ...node(), pan: param() }),
    decodeAudioData: async () => ({ duration: 1 }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, started, at: (t: number) => { ctx.currentTime = t; } };
}
const out = {} as AudioNode;

describe('sound packs', () => {
  it('Curbside’s packs read back whole, and small enough for a phone', () => {
    const sfx = parseSoundPack(file('sfx.pack'));
    const voices = parseSoundPack(file('voices.pack'));
    expect(file('sfx.pack').byteLength + file('voices.pack').byteLength).toBeLessThan(3.2 * 1024 * 1024);
    for (const [name, clips] of [...sfx, ...voices]) for (const c of clips) expect(c.data.length, name).toBeGreaterThan(400);
    for (const loop of ['siren_police', 'siren_ambulance', 'siren_fire', 'eng_idle', 'eng_mid', 'eng_high', 'truck_run', 'city_day', 'rain']) {
      expect(sfx.get(loop)?.[0].loop, loop).toBeGreaterThan(1);
    }
    expect(sfx.get('pistol')).toHaveLength(3);
    // Every line said aloud as written is there in both voices.
    for (const [cue, lines] of Object.entries(CITY_BARK_BANK)) if (ALOUD.has(cue as never)) for (const l of lines) {
      if (l.text.includes('{')) continue;
      for (const v of ['a_', 'b_']) expect(voices.has(v + lineKey(l.text)), l.text).toBe(true);
    }
    for (let i = 1; i <= 5; i++) expect(voices.has('dispatch_wanted' + i)).toBe(true);
    for (const map of ['city', 'lowkey', 'northridge']) {
      const { areas } = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${map}.json`, 'utf8'));
      for (const a of areas) expect(voices.has('dispatch_at_' + lineKey(a.name)), a.name).toBe(true);
    }
  });

  it('the places’ sounds read back whole: the beds loop, the rest come in takes', () => {
    const ambient = parseSoundPack(file('ambient.pack'));
    expect(file('ambient.pack').byteLength).toBeLessThan(0.9 * 1024 * 1024);
    for (const loop of ['island_day', 'island_night', 'palms', 'pines', 'wind', 'murmur', 'bar_music', 'roll_road', 'roll_loose']) {
      expect(ambient.get(loop)?.[0].loop, loop).toBeGreaterThan(1);
    }
    for (const [name, takes] of [['passby', 3], ['step_grass', 3], ['step_loose', 3], ['step_sand', 3], ['gull', 2], ['bird', 3], ['owl', 1]] as const) {
      expect(ambient.get(name), name).toHaveLength(takes);
    }
  });

  it('Palmera’s own pack is a fair’s organ and a band, both looping, and small', () => {
    const resort = parseSoundPack(file('resort.pack'));
    expect(file('resort.pack').byteLength).toBeLessThan(230 * 1024);
    expect([...resort.keys()].sort()).toEqual(['band', 'organ']);
    // Whole bars: 48 beats at 144, 32 at 112.
    expect(resort.get('organ')![0].loop).toBeCloseTo(20, 2);
    expect(resort.get('band')![0].loop).toBeCloseTo((32 * 60) / 112, 2);
  });

  it('refuses what is not a pack', () => {
    expect(() => parseSoundPack(new ArrayBuffer(20))).toThrow();
    expect(() => parseSoundPack(file('sfx.pack').slice(0, 5000))).toThrow();
  });
});

describe('what the listener hears', () => {
  const h = { gain: 0, pan: 0, cutoff: 0 };
  it('fades to nothing with distance and dulls', () => {
    expect(hear(0, 0, 0, 1, 0, 5, 8, 90, h).gain).toBe(1);
    const mid = hear(0, 0, 0, 1, 0, 40, 8, 90, { ...h });
    expect(mid.gain).toBeLessThan(0.25);
    expect(mid.cutoff).toBeLessThan(18000);
    expect(hear(0, 0, 0, 1, 0, 90, 8, 90, h).gain).toBe(0);
    expect(hear(0, 0, 0, 1, 0, 400, 8, 90, h).gain).toBeCloseTo(0);
  });
  it('is on the side it is on: looking along +z, −x is to the right', () => {
    expect(hear(0, 0, 0, 1, -20, 0, 8, 90, h).pan).toBeGreaterThan(0.7);
    expect(hear(0, 0, 0, 1, 20, 0, 8, 90, h).pan).toBeLessThan(-0.7);
    expect(hear(0, 0, 1, 0, 0, 20, 8, 90, h).pan).toBeGreaterThan(0.7);
  });
});

describe('SoundKit', () => {
  it('says when it has nothing to play, then plays, limits, loops and lets go', async () => {
    const { ctx, started, at } = fakeContext();
    const kit = new SoundKit({ shot: { max: 2 } }, () => 0.5);
    kit.frame(ctx, out, 0, 0, 0, 1);
    expect(kit.play('shot')).toBe(false);
    kit.add(new Map([['shot', [{ data: new Uint8Array(4), loop: 0 }]], ['hum', [{ data: new Uint8Array(4), loop: 0.8 }]]]));
    await kit.prepare(['shot', 'hum']);
    for (let i = 0; i < 5; i++) expect(kit.play('shot')).toBe(true);
    expect(started).toHaveLength(2);
    expect(kit.play('shot', { x: 500, z: 0 })).toBe(true); // out of earshot: not a reason for the synth
    for (let t = 0; t < 1; t += 0.1) {
      at(t);
      kit.frame(ctx, out, 0, 0, 0, 1);
      kit.loop('a', 'hum');
    }
    expect(started.filter((s) => s.loop)).toHaveLength(1);
    expect(started[2].stopped).toBe(false);
    at(1.6);
    kit.frame(ctx, out, 0, 0, 0, 1);
    expect(started[2].stopped).toBe(true);
    kit.dispose();
  });

  it('an engine is one or two of its layers', () => {
    const layers = [{ name: 'a', hz: 50 }, { name: 'b', hz: 170 }, { name: 'c', hz: 280 }];
    expect(engineMix(layers, 30)).toEqual([1, 0, 0]);
    expect(engineMix(layers, 500)).toEqual([0, 0, 1]);
    const m = engineMix(layers, 100);
    expect(m[0] ** 2 + m[1] ** 2).toBeCloseTo(1);
    expect(m[2]).toBe(0);
  });
});

describe('dispatch', () => {
  it('reads out the call and the place, for every place there is', async () => {
    const voices = parseSoundPack(file('voices.pack'));
    const said: string[] = [];
    const kit = { has: (n: string) => voices.has(n), prepare: async () => {}, play: (n: string) => said.push(n), loop: () => true, ear: {}, step() {} };
    const sounds = new CitySounds({ isEnabled: true, kit } as unknown as CurbsideAudioBus);
    const heard: CityHeard = {
      dt: 0.5, x: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0, live: true, night: 0, rain: 0, gust: 0, place: 'city', footing: 'paved', trees: 0, crowd: null, bar: null, shore: new WideSound(), brook: new WideSound(), falls: new WideSound(), road: new WideSound(), hearth: null, engine: null, walking: 0,
      sirens: [], cars: [], alarms: [], fires: [], heli: null,
    };
    const hear = async (line: string): Promise<string[]> => {
      said.length = 0;
      sounds.dispatch(line);
      for (let i = 0; i < 12; i++) sounds.frame(heard);
      await new Promise((r) => setTimeout(r));
      return said.filter((n) => n.startsWith('dispatch'));
    };
    for (const map of ['city', 'lowkey', 'northridge']) {
      const { areas } = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${map}.json`, 'utf8'));
      for (const a of areas) {
        expect(await hear(`DISPATCH: WANTED (3★) — red sedan in ${a.name} (Shots fired)`)).toEqual(['dispatch_wanted3', 'dispatch_at_' + lineKey(a.name)]);
      }
      expect(await hear(`DISPATCH: Suspect lost in ${areas[0].name}. All units resume patrol.`)).toEqual(['dispatch_lost']);
    }
    expect(await hear('DISPATCH: Visual lost — dropping response to 2★ (WANTED).')).toEqual(['dispatch_visual']);
  });
});
