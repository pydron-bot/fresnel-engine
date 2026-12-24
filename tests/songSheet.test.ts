import { describe, expect, it } from 'vitest';
import { COMP_TONES, DRUMS, DRUM_HITS, KIT_DRUMS, KIT_RATE, degreeMidi, guessKeys, measureLoudness, measureSpectrum, midiHz, midiNote, parseBeat, parseChord, parseKey, renderComp, renderKitDrum, renderStringBass, song, songSeconds, voiceChord } from '../src/index';
import { FakeAudio, FakeParam, type FakeNode } from './helpers/fakeAudio';

const peakOf = (d: Float32Array): number => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Pitch by autocorrelation around the expected period, in cents off. */
function centsOff(d: Float32Array, hz: number): number {
  const from = Math.floor(KIT_RATE * 0.12), n = Math.floor(KIT_RATE * 0.25);
  // Over several periods, for a finer reading.
  const span = Math.max(1, Math.floor(0.05 * hz)), period = (KIT_RATE / hz) * span;
  let best = 0, at = 0;
  const score = new Map<number, number>();
  for (let lag = Math.floor(period * 0.96); lag <= Math.ceil(period * 1.04); lag++) {
    let s = 0;
    for (let i = from; i < from + n; i++) s += (d[i] ?? 0) * (d[i + lag] ?? 0);
    score.set(lag, s);
    if (s > best) { best = s; at = lag; }
  }
  const a = score.get(at - 1) ?? 0, b = best, c = score.get(at + 1) ?? 0;
  const fine = at + (a - c) / (2 * (a - 2 * b + c) || 1);
  return 1200 * Math.log2(period / fine);
}

describe('chords and keys', () => {
  it('spells the chords a song sheet uses', () => {
    const pcs = (s: string): string[] => voiceChord(parseChord(s)!).map((m) => midiNote(m).replace(/-?\d/, '')).sort();
    expect(pcs('Am')).toEqual(expect.arrayContaining(['A', 'C', 'E']));
    expect(pcs('F^7')).toEqual(expect.arrayContaining(['A', 'C', 'E']));
    expect(pcs('E7#9')).toEqual(expect.arrayContaining(['G#', 'D', 'G']));
    expect(parseChord('C/E')!.bass % 12).toBe(4);
    expect(parseChord('Hm')).toBeNull();
  });

  it('moves between chords by the shortest way', () => {
    const c = voiceChord(parseChord('C')!), f = voiceChord(parseChord('F')!, { last: c });
    // Every note of the new chord is within a tone of one just played.
    for (const n of f) expect(Math.min(...c.map((l) => Math.abs(l - n)))).toBeLessThanOrEqual(2);
  });

  it('counts degrees along the scale of the key', () => {
    const am = parseKey('A minor')!;
    expect(midiNote(degreeMidi(am, '3', 4)!)).toBe('C5');
    expect(midiNote(degreeMidi(am, '#7', 4)!)).toBe('G#5');
    expect(midiNote(degreeMidi(am, "1'", 4)!)).toBe('A5');
    expect(midiNote(degreeMidi(am, '5,', 4)!)).toBe('E4');
  });
});

describe('the band kit', () => {
  it('renders every drum to a finite, clean sound that ends in silence', () => {
    for (const d of KIT_DRUMS) {
      const s = renderKitDrum(d), peak = peakOf(s);
      expect(s.every(Number.isFinite), d).toBe(true);
      expect(peak, d).toBeGreaterThan(0.1);
      expect(peak, d).toBeLessThanOrEqual(1.2);
      expect(Math.abs(s[s.length - 1]), d).toBeLessThan(0.02);
    }
  });

  it('plays its chords and basses in tune', () => {
    for (const tone of COMP_TONES) expect(Math.abs(centsOff(renderComp(tone, [57], true), midiHz(57))), tone).toBeLessThan(12);
    for (const tone of ['finger', 'slap', 'double'] as const) expect(Math.abs(centsOff(renderStringBass(tone, 40), midiHz(40))), tone).toBeLessThan(12);
  });
});

const SHEET = {
  id: 't', title: 'T', key: 'A minor', bpm: 120,
  play: { basslineTone: 'finger', basslineLevel: 0.8, lead: 0.5, leadTone: 'trumpet', comp: 0.5, compTone: 'clean' } as const,
  beats: { a: 'punch x...x...x...x... .9, snap ....x.......x... .4 @0.3' },
  parts: { a: { chords: 'Am | F | Dm | E7', bass: '1.1.5.8.1.1.5.8.', comp: 'x...x...x...x...', lead: "1 - 3 - 5 - 1' -", beat: 'a' } },
  form: 'a a',
};

describe('song sheets', () => {
  it('writes degrees out as notes over the chord of the moment', () => {
    const m = song(SHEET);
    const [am, f] = m.score![0].bars;
    expect(am.melody!.split(/\s+/).filter((t) => /[A-G]/.test(t))).toEqual(['A5', 'C6', 'E6', 'A6']);
    expect(am.line!.trim().startsWith('A')).toBe(true);
    expect(f.line!.trim().startsWith('F')).toBe(true);
    expect(songSeconds(m)).toBeCloseTo(16, 5);
    // Two chords to a bar make it two half bars, and take the tune apart with them.
    const split = song({ ...SHEET, parts: { a: { ...SHEET.parts.a, chords: 'Am | F | Dm E7' } } });
    expect(split.barSteps).toBe(8);
    expect(split.score![0].bars).toHaveLength(6);
    expect(songSeconds(split)).toBeCloseTo(12, 5);
  });

  it('reads beats with their levels and places', () => {
    const [punch, snap] = parseBeat(SHEET.beats.a);
    expect(punch).toMatchObject({ sound: 'punch', level: 0.9 });
    expect(snap).toMatchObject({ sound: 'snap', level: 0.4, pan: 0.3 });
    expect(() => parseBeat('nosuch x... .5')).toThrow();
  });

  it('refuses a bar that does not add up, a chord it cannot read and a part that is not there', () => {
    const with_ = (o: object) => () => song({ ...SHEET, parts: { a: { ...SHEET.parts.a, ...o } } });
    expect(with_({ lead: '1 - 3 - 5 -' })).toThrow();
    expect(with_({ chords: 'Am | Xm' })).toThrow();
    expect(with_({ beat: 'z' })).toThrow();
    expect(() => song({ ...SHEET, form: 'a b' })).toThrow();
  });
});

describe('loudness and spectrum', () => {
  const rate = 48000;
  const tone = (hz: number, amp: number, seconds: number): Float32Array => Float32Array.from({ length: rate * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

  it('reads the reference tone at its loudness', () => {
    // BS.1770: a 997 Hz sine at -20 dBFS in both channels is -20 LUFS (within a tenth or so).
    const t = tone(997, 0.1, 5);
    const l = measureLoudness([t, t], rate);
    expect(l.integrated).toBeCloseTo(-20, 0);
    expect(l.peak).toBeCloseTo(-20, 1);
    expect(l.silence).toBe(0);
    expect(measureLoudness([t.map((v) => v / 2), t.map((v) => v / 2)], rate).integrated - l.integrated).toBeCloseTo(-6.02, 1);
  });

  it('hears a gap', () => {
    const t = tone(440, 0.2, 6);
    t.fill(0, rate * 2, rate * 4);
    expect(measureLoudness([t, t], rate).silence).toBeGreaterThan(1.4);
  });

  it('finds the key of a cadence', () => {
    const t = new Float32Array(rate * 4);
    [['A3', 'C4', 'E4'], ['D3', 'F3', 'A3'], ['E3', 'G#3', 'B3'], ['A3', 'C4', 'E4']].forEach((c, k) => {
      for (const n of c) {
        const hz = midiHz([...'C D EF G A B'].indexOf(n[0]) + (n[1] === '#' ? 1 : 0) + 12 * (Number(n.at(-1)) + 1));
        for (let i = 0; i < rate; i++) t[k * rate + i] += 0.1 * Math.sin((2 * Math.PI * hz * i) / rate);
      }
    });
    const [best] = guessKeys(measureSpectrum([t, t], rate).chroma);
    expect(best).toMatchObject({ tonic: 9, mode: 'minor' });
  });
});

describe('drums', () => {
  it.each(DRUMS)('%s is silent until its envelope opens', (drum) => {
    // The clock can put a source's first sample a rounding error ahead of the envelope's first event.
    const fake = new FakeAudio();
    DRUM_HITS[drum](fake.context, fake.destination as unknown as AudioNode, 1, 1, 1, 2);
    const sources = fake.started.map((s) => s.node);
    expect(sources.length).toBeGreaterThan(0);
    const gate = (n: FakeNode): boolean => n !== fake.destination && ((n.kind === 'gain' && (n.gain as FakeParam).at(0.999) === 0) || (n.to.size > 0 && [...n.to].every((t) => t instanceof FakeParam || gate(t as FakeNode))));
    for (const s of sources) expect(gate(s)).toBe(true);
  });
});
