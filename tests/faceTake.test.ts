import { describe, test, expect } from 'vitest';
import {
  compileFaceTake,
  checkFaceTake,
  type FaceTake,
  LivelyFace,
  FACE_MOODS,
  FACE_SHAPES,
  type FaceShape,
} from '../src/kits/characters/index';

const defaults: FaceTake = {
  version: 1,
  text: 'Mơ, ba!',
  mood: 'happy',
  strength: 1,
  speed: 1,
  gazeX: 0,
  gazeY: 0,
  brow: 0,
  lids: 0,
  speech: 1,
  autoBlink: false,
  blinks: [],
};
const face = () => new LivelyFace({ skin: 0xbc875a, hair: 0x311713, soft: 0.84, old: 0.2 });
const stamp = (f: LivelyFace, name: FaceShape) => f.shapes[FACE_SHAPES.indexOf(name)];
const take = (changes: Partial<FaceTake> = {}) => compileFaceTake({ ...defaults, ...changes });
const time = (c: { start: number; end: number }) => (c.start + c.end) / 2;

describe('Written face takes', () => {
  test('gives the same shapes to composed and combining marks, preserving source', () => {
    const a = take(),
      b = take({ text: defaults.text.normalize('NFD') });
    expect(a.cues).toEqual(b.cues);
    expect(a.cues.map((c) => c.shape)).toEqual([
      'rest',
      'closed',
      'round',
      'rest',
      'rest',
      'closed',
      'open',
      'rest',
      'rest',
    ]);
    expect(defaults.text).toBe('Mơ, ba!');
  });
  test('reads closed, rounded, wide and open lips with a real pause', () => {
    const a = take({ text: 'Mou, e a!' }),
      f = face();
    for (const c of a.cues) {
      expect(a.pose(time(c), f)).toBe(c);
      if (c.shape === 'closed' || c.shape === 'rest') expect(stamp(f, 'open')).toBe(0);
      if (c.shape === 'round') expect(stamp(f, 'round')).toBeGreaterThan(0.8);
      if (c.shape === 'open') expect(stamp(f, 'open')).toBeGreaterThan(0.8);
      if (c.shape === 'wide') expect(stamp(f, 'stretch')).toBeGreaterThan(0.7);
    }
  });
  test('retains identity and returns exactly to a frame after seeking back', () => {
    const f = face(),
      a = take({ autoBlink: true, blinks: [0.5] });
    a.pose(0.51, f);
    const saved = f.shapes.slice();
    a.pose(200, f);
    expect(stamp(f, 'open')).toBe(0);
    a.pose(0.51, f);
    expect(f.shapes).toEqual(saved);
    expect(stamp(f, 'soft')).toBeCloseTo(0.84);
    expect(stamp(f, 'old')).toBeCloseTo(0.2);
  });
  test('blink closes both eyes, masking wide eyes, then reopens', () => {
    const f = face(),
      a = take({ blinks: [0.4], mood: 'afraid' });
    a.pose(0.49, f);
    expect(stamp(f, 'blinkL')).toBe(1);
    expect(stamp(f, 'blinkR')).toBe(1);
    expect(stamp(f, 'wide')).toBe(0);
    a.pose(1, f);
    expect(stamp(f, 'wide')).toBe(1);
    expect(stamp(f, 'blinkR')).toBe(0);
  });
  test('places automatic blinks by pauses and skips an existing blink', () => {
    const a = take({ text: 'aaaaaaaa!', autoBlink: true });
    expect(a.blinks[0]).toBe(a.cues.find((c) => c.letter === '!')!.start);
    expect(take({ text: 'aaaaaaaa!', autoBlink: true, blinks: [1.45] }).blinks).toEqual([1.45]);
    expect(take().blinks).toEqual([]);
  });
  test('lids follow gaze and brow controls do not accumulate', () => {
    const f = face(),
      a = take({ gazeX: 0.6, gazeY: -1, brow: -0.5 });
    a.pose(0.1, f);
    expect(f.lookX).toBeCloseTo(0.3);
    expect(f.lookY).toBeCloseTo(-0.4);
    expect(stamp(f, 'blinkR')).toBeCloseTo(0.38);
    expect(stamp(f, 'browDown')).toBeCloseTo(0.5);
    a.pose(0.1, f);
    expect(stamp(f, 'browDown')).toBeCloseTo(0.5);
  });
  test('moods remain distinct on a silent line', () => {
    const f = face();
    const poses = FACE_MOODS.map((mood) => {
      take({ mood, text: '' }).pose(0, f);
      return String(f.shapes);
    });
    expect(new Set(poses).size).toEqual(5);
  });
  test('rate, gain, bounds and smooth transitions', () => {
    const f = face(),
      a = take({ speed: 2 });
    expect(a.cues[1].end).toBeLessThan(take().cues[1].end);
    take({ speech: 0 }).pose(time(a.cues[2]), f);
    expect(stamp(f, 'round')).toBe(0);
    for (const c of a.cues) {
      a.pose(c.end - 0.000001, f);
      const jaw = stamp(f, 'open');
      a.pose(c.end + 0.000001, f);
      expect(stamp(f, 'open')).toBeCloseTo(jaw, 4);
    }
    expect(() => a.pose(NaN, f)).toThrow();
  });
  test('copies timing data, filters off-screen blinks and accepts a JSON round trip', () => {
    const source = { ...defaults, blinks: [0.1, 45] };
    const a = compileFaceTake(source);
    source.blinks[0] = 10;
    expect(a.blinks).toEqual([0.1]);
    expect(() => checkFaceTake(JSON.parse(JSON.stringify(source)))).not.toThrow();
  });
  test.each([
    { version: 2 },
    { mood: 'bad' },
    { text: 'x'.repeat(321) },
    { strength: NaN },
    { speech: Infinity },
    { lids: -0.1 },
    { brow: 2 },
    { speed: 0 },
    { gazeX: '0' },
    { autoBlink: 1 },
    { blinks: [-1] },
    { blinks: Array(65).fill(0) },
  ])('refuses malformed data %j', (bad) => {
    expect(() => checkFaceTake({ ...defaults, ...bad })).toThrow();
  });
});
