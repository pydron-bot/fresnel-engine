import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PerspectiveCamera } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { classSetter, mapOpenView, mapZoomView } from '../src/index';
import { ATLAS_PLACES, ATLAS_ROADS, ATLAS_SIZE, atlasPlace, formatHour, progressFromSave, roadRoute } from '../examples/curbside-city/ui/atlas';
import { Attention } from '../examples/curbside-city/ui/attention';
import { barTransform, toastSeconds } from '../examples/curbside-city/ui/hud';
import { MARKERS, type Marker } from '../examples/curbside-city/ui/markers';
import { savedReading, settingsSections, type SettingsPort } from '../examples/curbside-city/ui/settingsSections';
import { SHOT_FADE, SHOT_REACH, SHOT_SECONDS, TitleCamera, planTitleShots } from '../examples/curbside-city/ui/titleCamera';
import { underCross } from '../examples/curbside-city/ui/townMap';
import { RADAR_LEGEND } from '../examples/curbside-city/ui/types';
import { UiAudio, UI_SOUNDS } from '../examples/curbside-city/ui/uiAudio';
import { properName, sentence } from '../examples/curbside-city/ui/words';
import { bubbleBottom } from '../examples/curbside-city/citizensAndGangs';
import { frenzyGoal, frenzyProgress, type CurbsideSettings } from '../examples/curbside-city/parityUi';

const ui = resolve(__dirname, '../examples/curbside-city/ui');

describe('the world map', () => {
  it('joins the ring and the mountain road, and leaves Test Lake off them', () => {
    const roads = (id: string) => ATLAS_ROADS.filter((r) => r.a === id || r.b === id).length;
    for (const id of ['city', 'sterling', 'palmera']) expect(roads(id), id).toBe(2);
    expect(roads('lowkey')).toBe(3);
    expect(roads('northridge')).toBe(2);
    expect(roads('northpass')).toBe(1);
    expect(roads('testlake')).toBe(0);
    expect(atlasPlace('testlake')!.sandbox).toBe(true);
  });

  it('draws each road from the one place to the other, inside the drawing', () => {
    for (const r of ATLAS_ROADS) {
      const n = r.path.match(/-?\d+(\.\d+)?/g)!.map(Number);
      const a = atlasPlace(r.a)!;
      const b = atlasPlace(r.b)!;
      expect(n.slice(0, 2)).toEqual([a.x, a.y]);
      expect(n.slice(-2)).toEqual([b.x, b.y]);
    }
    for (const p of ATLAS_PLACES) {
      expect(p.x).toBeGreaterThan(40);
      expect(p.x).toBeLessThan(ATLAS_SIZE.width - 40);
      expect(p.y).toBeLessThan(ATLAS_SIZE.height - 40);
    }
  });

  it('goes the short way round, and the other way when a place is shut', () => {
    expect(roadRoute('city', 'northridge')).toEqual(['city', 'lowkey', 'northridge']);
    expect(roadRoute('sterling', 'lowkey')!.length).toBe(3);
    expect(roadRoute('sterling', 'lowkey', (id) => id !== 'palmera')).toEqual(['sterling', 'city', 'lowkey']);
    expect(roadRoute('city', 'northpass', (id) => id !== 'northpass')).toBeNull();
    expect(roadRoute('city', 'testlake')).toBeNull();
  });

  it('reads a place’s own save: what is done there and the weather left behind', () => {
    const save = JSON.stringify({ missions: ['a', 'b', 'b'], packages: [1, 2, 3], raceTimes: { r1: 60 }, weather: { raining: true } });
    expect(progressFromSave(save)).toEqual({ jobs: 2, packages: 3, races: 1, weather: 'rain', visited: true });
    for (const none of [null, '', '{broken', '{}']) expect(progressFromSave(none)).toMatchObject({ jobs: 0, packages: 0, races: 0, weather: 'clear' });
    expect(progressFromSave('{broken').visited).toBe(false);
  });

  it('says the hour the way a clock does', () => {
    expect(formatHour(0)).toBe('12:00 am');
    expect(formatHour(12.5)).toBe('12:30 pm');
    expect(formatHour(23.999)).toBe('11:59 pm');
    expect(formatHour(-1)).toBe('11:00 pm');
  });
});

describe('the driving display shows what matters', () => {
  it('wakes on a change, stays while held, and leaves', () => {
    const a = new Attention(2, 1);
    expect(a.step(0.5, 10)).toBe(true);
    expect(a.step(0.6, 10)).toBe(false);
    expect(a.step(0.1, 9)).toBe(true);
    expect(a.step(1.8, 9)).toBe(true);
    expect(a.step(0.2, 9)).toBe(false);
    expect(a.step(9, 9, true)).toBe(true);
    // Let go, it goes after its hold and not at once.
    expect(a.step(1.9, 9)).toBe(true);
    expect(a.step(0.2, 9)).toBe(false);
  });

  it('moves a bar by its transform, in steps too small to see and too big to write every frame', () => {
    expect(barTransform(2)).toBe('scaleX(1)');
    expect(barTransform(-1)).toBe('scaleX(0)');
    const written = new Set(Array.from({ length: 100 }, (_, i) => barTransform(0.5 + i * 0.00005)));
    expect(written.size).toBeLessThanOrEqual(3);
  });

  it('leaves a long line up long enough to read', () => {
    expect(toastSeconds('Saved')).toBeCloseTo(2.8);
    expect(toastSeconds('x'.repeat(70))).toBeCloseTo(5);
    expect(toastSeconds('x'.repeat(400))).toBe(6);
  });

  it('puts a class on once, not every frame', () => {
    const toggle = vi.fn();
    const set = classSetter({ classList: { toggle } as unknown as DOMTokenList }, 'away');
    for (const on of [true, true, false, false, false, true]) set(on);
    expect(toggle.mock.calls).toEqual([['away', true], ['away', false], ['away', true]]);
  });
});

describe('markers', () => {
  it('tells no two kinds apart by colour alone', () => {
    const looks = Object.values(MARKERS).map((m) => m.glyph + m.shape);
    expect(new Set(looks).size).toBe(looks.length);
    for (const m of Object.values(MARKERS)) expect(m.label).not.toBe('');
  });

  it('uses the letters How to play teaches', () => {
    const taught = new Map(RADAR_LEGEND.map(([glyph, text]) => [glyph, text]));
    for (const kind of ['phone', 'race', 'spray', 'hospital', 'police', 'frenzy'] as const) expect(taught.get(MARKERS[kind].glyph)).toBe(MARKERS[kind].label);
  });

  it('are named by the cross on the town map only within reach of it', () => {
    const bounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
    const areas = [{ name: 'West', poly: [[-500, -500], [0, -500], [0, 500], [-500, 500]] as const }];
    const view = mapOpenView(800, 400, bounds, 0, 0);
    const near: Marker = { kind: 'phone', x: 10 / view.scale, z: 0 };
    const far: Marker = { kind: 'race', x: 60 / view.scale, z: 0 };
    expect(underCross(view, [far, near], areas).marker).toBe(near);
    expect(underCross(view, [far], areas).marker).toBeNull();
    expect(underCross({ ...view, cx: -40 }, [], areas).area).toBe('West');
    expect(underCross({ ...view, cx: 40 }, [], areas).area).toBe('');
    // Closer in, the same marker is further off on screen.
    const closer = mapZoomView({ ...view }, 400, 200, 4, bounds);
    expect(closer.scale).toBeGreaterThan(view.scale * 2.7);
    expect(underCross(closer, [near], areas).marker).toBeNull();
  });
});

describe('the camera behind the title', () => {
  // A grid of streets 100 m apart round the start.
  const nodes = Array.from({ length: 49 }, (_, i) => ({ x: (i % 7) * 100 - 300, z: Math.floor(i / 7) * 100 - 300 }));
  const edges = nodes.flatMap((_, i) => [...(i % 7 < 6 ? [{ from: i, to: i + 1 }] : []), ...(i < 42 ? [{ from: i, to: i + 7 }] : [])]);
  const shots = planTitleShots({ nodes, edges }, { x: 0, z: 0 });

  it('plans shots along real streets near the start, on different ones', () => {
    expect(shots.length).toBe(5);
    for (const s of shots) {
      expect(Math.hypot(s.at.x, s.at.z)).toBeLessThanOrEqual(SHOT_REACH);
      for (const p of [s.from, s.to]) {
        // On the road: within a lane of a grid line.
        const off = Math.min(...[p[0], p[2]].map((v) => Math.abs(v - Math.round(v / 100) * 100)));
        expect(off).toBeLessThanOrEqual(2.5);
        expect(p[1]).toBeGreaterThan(1);
      }
    }
    expect(new Set(shots.map((s) => `${s.at.x},${s.at.z}`)).size).toBe(5);
  });

  it('shows each map where its traffic and people are, not empty streets', () => {
    for (const id of ['city', 'sterling', 'lowkey', 'northridge', 'northpass', 'palmera', 'testlake']) {
      const map = JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
      const at = new Map<string, number>(map.roads.nodes.map((n: { id: string }, i: number) => [n.id, i]));
      const start = map.places.spawn as { x: number; z: number };
      const plan = planTitleShots({ nodes: map.roads.nodes, edges: map.roads.edges.map((e: { a: string; b: string }) => ({ from: at.get(e.a)!, to: at.get(e.b)! })) }, start);
      expect(plan.length, id).toBeGreaterThan(1);
      for (const s of plan) {
        // 40 m in front of the eye: inside the ring the traffic is kept to.
        const [ex, , ez] = s.from;
        const reach = Math.hypot(s.lookFrom[0] - ex, s.lookFrom[2] - ez);
        const x = ex + ((s.lookFrom[0] - ex) / reach) * 40;
        const z = ez + ((s.lookFrom[2] - ez) / reach) * 40;
        expect(Math.hypot(x - start.x, z - start.z), id).toBeLessThan(126);
      }
    }
  });

  it('cuts through black, and never jumps while the picture is up', () => {
    const camera = new PerspectiveCamera();
    let black = 0;
    const cuts: unknown[] = [];
    const title = new TitleCamera(shots, () => 0, { fade: (a) => (black = a), shot: (s) => cuts.push(s), still: () => false });
    let last: [number, number, number] | null = null;
    for (let t = 0; t < SHOT_SECONDS * 2.5; t += 1 / 30) {
      const n = cuts.length;
      title.update(camera, 1 / 30);
      const p = camera.position;
      if (last && cuts.length === n) expect(Math.hypot(p.x - last[0], p.y - last[1], p.z - last[2]) * 30).toBeLessThan(6);
      if (last && cuts.length !== n) expect(black).toBeGreaterThan(0.9);
      last = [p.x, p.y, p.z];
    }
    expect(cuts.length).toBe(3);
    expect(SHOT_FADE).toBeLessThan(SHOT_SECONDS / 4);
  });

  it('holds one still picture with motion reduced', () => {
    const camera = new PerspectiveCamera();
    const fades: number[] = [];
    const title = new TitleCamera(shots, () => 0, { fade: (a) => fades.push(a), shot: () => {}, still: () => true });
    title.update(camera, 0.1);
    const at = camera.position.clone();
    for (let i = 0; i < 400; i++) title.update(camera, 0.1);
    expect(camera.position.distanceTo(at)).toBe(0);
    expect(fades.every((a) => a === 0)).toBe(true);
  });

  it('leaves the camera alone on a map with no streets', () => {
    const title = new TitleCamera(planTitleShots({ nodes: [], edges: [] }, { x: 0, z: 0 }), () => 0, { fade: () => {}, shot: () => {}, still: () => false });
    expect(title.update(new PerspectiveCamera(), 0.1)).toBe(false);
  });
});

describe('interface sounds', () => {
  function rig(level = 1) {
    const starts: number[] = [];
    const param = () => ({ setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    const ctx = {
      state: 'running', currentTime: 0, destination: {},
      createGain: () => ({ gain: param(), connect: (n: unknown) => n, disconnect: () => {} }),
      createOscillator: () => {
        const frequency = param();
        return { type: 'sine', frequency, connect: (n: unknown) => n, start: () => starts.push(frequency.setValueAtTime.mock.calls[0][0]), stop: () => {}, onended: null };
      },
    } as unknown as AudioContext;
    let flush = () => {};
    const audio = new UiAudio(() => ctx, () => level, () => {}, (fn) => (flush = fn));
    return { audio, starts, flush: () => flush(), ctx };
  }

  it('plays one sound for one press: the strongest asked for', () => {
    const { audio, starts, flush } = rig();
    audio.ui('click');
    audio.ui('confirm');
    audio.ui('move');
    flush();
    expect(starts).toEqual(UI_SOUNDS.confirm.map((n) => n.f));
    audio.ui('move');
    flush();
    expect(starts.length).toBe(UI_SOUNDS.confirm.length + 1);
  });

  it('is silent with sound off, and before the page may make any', () => {
    const off = rig(0);
    off.audio.ui('confirm');
    off.flush();
    expect(off.starts).toEqual([]);
    const locked = rig();
    (locked.ctx as { state: string }).state = 'suspended';
    locked.audio.ui('confirm');
    locked.flush();
    expect(locked.starts).toEqual([]);
  });
});

describe('settings', () => {
  const settings: CurbsideSettings = { sound: true, musicVol: 0.5, sfxVol: 0.9, dayCycle: true, crtFilter: false, cameraStyle: 'chase', touchSteering: 'point', leftHanded: false };
  const port = {
    settings, apply: (p: Partial<CurbsideSettings>) => void Object.assign(settings, p), vibration: () => true, setVibration: () => {}, handling: () => 'balanced', quality: () => 'auto', setQuality: () => {}, qualityLine: () => '', batterySaver: () => false,
    setBatterySaver: () => {}, testSound: () => {}, practice: () => {}, replayOpening: () => {}, copyReport: async () => 'Copied', shareSession: async () => 'Saved', version: '1', openVersions: () => {},
  } as SettingsPort;
  const controls = settingsSections(port).flatMap((s) => s.controls);

  it('offer text size, subtitles, safe colours and less motion, and each one takes', () => {
    const want: [string, unknown, unknown][] = [['textSize', 'normal', 'larger'], ['subtitles', 'on', 'large'], ['safeColours', false, true], ['reduceMotion', false, true], ['hud', 'smart', 'minimal']];
    for (const [id, before, after] of want) {
      const c = controls.find((x) => x.id === id) as unknown as { get(): unknown; set(v: unknown): void };
      expect(c.get(), id).toBe(before);
      c.set(after);
      expect(c.get(), id).toBe(after);
    }
  });

  it('offer the radio, the score and voices a volume each, as mixed until moved, and music in the pause menu', () => {
    const get = (id: string) => controls.find((x) => x.id === id) as unknown as { get(): unknown; set(v: unknown): void };
    for (const id of ['radioVol', 'scoreVol', 'voiceVol'] as const) {
      expect(get(id).get(), id).toBe(0.8);
      get(id).set(0.3);
      expect(settings[id], id).toBe(0.3);
    }
    expect(get('pauseMusic').get()).toBe(false);
    get('pauseMusic').set(true);
    expect(settings.pauseMusic).toBe(true);
  });

  it('have one switch for 3D sound, on until it is turned off', () => {
    const three = controls.filter((x) => /3D sound/.test(x.label)) as unknown as { get(): unknown; set(v: unknown): void }[];
    expect(three).toHaveLength(1);
    expect(three[0].get()).toBe(true);
    three[0].set(false);
    expect(settings.sound3d).toBe(false);
    expect(three[0].get()).toBe(false);
  });

  it('have no two controls of the same name', () => {
    expect(new Set(controls.map((c) => c.id)).size).toBe(controls.length);
  });
});

describe('style sheets', () => {
  const sheets = readdirSync(ui).filter((f) => f.endsWith('.css')).map((f) => [f, readFileSync(resolve(ui, f), 'utf8')] as const);

  it('animate only what the compositor can: nothing that lays the page out again', () => {
    for (const [name, css] of sheets) {
      for (const [, props] of css.matchAll(/transition:([^;]+);/g)) expect(props, name).not.toMatch(/\b(width|height|top|left|right|bottom|margin|padding|font-size|all)\b/);
      for (const [, body] of css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)/g)) expect(body, name).not.toMatch(/(^|[\s;{])(width|height|top|left|right|bottom|margin|padding|font-size)\s*:/);
    }
  });

  it('only use tokens that exist', () => {
    const known = new Set([
      ...sheets.map(([, css]) => css),
      readFileSync(resolve(ui, '../index.html'), 'utf8'),
      // Set from script, on the element it is for.
      ...readdirSync(ui).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(resolve(ui, f), 'utf8').replace(/setProperty\('(--[\w-]+)'/g, '$1:')),
    ].flatMap((css) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])));
    for (const [name, css] of sheets) for (const [, token, fallback] of css.matchAll(/var\((--[\w-]+)(,)?/g)) if (!fallback) expect(known.has(token), `${name} ${token}`).toBe(true);
  });
});

it('names kept in capitals read as sentences', () => {
  expect(sentence("PAY 'N' SPRAY CARD")).toBe("Pay 'n' spray card");
  expect(sentence('SMG DRUM')).toBe('SMG drum');
  expect(sentence('Teal Sports GT')).toBe('Teal Sports GT');
  expect(sentence('+50 MAX HEALTH')).toBe('+50 max health');
});

describe('words for what is going on', () => {
  it('sets the maps’ capitals as names', () => {
    expect(properName('GLASS HEIGHTS')).toBe('Glass Heights');
    expect(properName('THE PASS')).toBe('The Pass');
    expect(properName('Lakeside')).toBe('Lakeside');
  });
  it('says how far along a frenzy is, whatever it counts', () => {
    expect(frenzyProgress('wreck', 3, 10)).toBe('3 of 10 cars wrecked');
    expect(frenzyProgress('combo', 4, 12)).toBe('Chain ×4, ×12 wins it');
    expect(frenzyGoal('wreck', 10)).toBe('10 cars wrecked');
    expect(frenzyGoal('combo', 12)).toBe('a ×12 chain');
    for (const goal of ['knockdown', 'nearMiss', 'carjack', 'drift', 'hitAndRun', 'smash'] as const) expect(frenzyProgress(goal, 1, 5)).toMatch(/^1 of 5 [a-z ]+$/);
  });
});

it('hands the sound to the browser the way a browser insists on being called', async () => {
  // Chrome throws "Illegal invocation" at a window function called as a method of something else; Node does not.
  const real = globalThis.queueMicrotask;
  vi.stubGlobal('queueMicrotask', function (this: unknown, fn: () => void) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    real(fn);
  });
  const asked = vi.fn(() => null);
  try {
    new UiAudio(asked, () => 1).ui('back');
  } finally {
    vi.unstubAllGlobals();
  }
  await Promise.resolve();
  expect(asked).toHaveBeenCalledOnce();
});

describe('settings survive a reload and a change of map', () => {
  it('reads back what the player chose, and nothing a broken save made up', () => {
    const chosen = { textSize: 'larger', subtitles: 'off', safeColours: true, hud: 'minimal' } as const;
    expect(savedReading(JSON.parse(JSON.stringify(chosen)))).toEqual(chosen);
    const defaults = { textSize: 'normal', subtitles: 'on', safeColours: false, hud: 'smart' };
    expect(savedReading(undefined)).toEqual(defaults);
    expect(savedReading({ textSize: 'huge', subtitles: 3, safeColours: 'yes', hud: null })).toEqual(defaults);
  });

  it('the game reads every setting the sheet can change', () => {
    const src = (file: string): string => readFileSync(resolve(__dirname, '../examples/curbside-city', file), 'utf8');
    const changed = new Set([...src('ui/settingsSections.ts').matchAll(/apply\(\{ (\w+)/g)].map((m) => m[1]));
    expect(changed.size).toBeGreaterThan(12);
    const game = src('game.ts');
    const start = game.indexOf('const savedSettings = (): CurbsideSettings => ({');
    const read = game.slice(start, game.indexOf('\n  });', start));
    expect(read).toContain('...savedReading(save.data.settings)');
    const reading = savedReading(undefined);
    for (const key of changed) expect(key in reading || new RegExp(`\\b${key}:`).test(read), key).toBe(true);
  });
});

describe('what people say in the street', () => {
  const score = { left: 700, right: 840, top: 0, bottom: 90 };
  const gas = { left: 740, right: 840, top: 280, bottom: 385 };
  it('stands over its speaker, clear of the display', () => {
    expect(bubbleBottom(400, 200, 80, 50, [score], [gas])).toBe(200);
    expect(bubbleBottom(760, 120, 60, 50, [score], [gas])).toBe(146); // pushed down under the score
    expect(bubbleBottom(760, 40, 60, 50, [score], [gas])).toBeNull(); // too far from its speaker to follow
  });
  it('is left out where a thumb covers it', () => {
    expect(bubbleBottom(760, 330, 60, 50, [score], [gas])).toBeNull();
    expect(bubbleBottom(760, 275, 60, 50, [score], [gas])).toBe(275);
    expect(bubbleBottom(500, 330, 60, 50, [score], [gas])).toBe(330);
  });
});
