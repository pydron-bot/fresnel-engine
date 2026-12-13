import { describe, it, expect } from 'vitest';
import {
  noteMidi,
  parseNotes,
  midiHz,
  parseSteps,
  parsePhrase,
  DRUMS,
  DRUM_HITS,
} from '../src/index';

describe('Procedural Music & Formant Voice (v2.3.0)', () => {
  it('parses scientific pitch notation and converts MIDI to Hz accurately', () => {
    expect(noteMidi('A4')).toBe(69);
    expect(noteMidi('C4')).toBe(60);
    expect(noteMidi('F#3')).toBe(54);
    expect(noteMidi('Bb2')).toBe(46);
    expect(noteMidi('H9')).toBeNull();
    expect(midiHz(69)).toBeCloseTo(440, 4);
    expect(midiHz(57)).toBeCloseTo(220, 4);

    const parsed = parseNotes('D3 A3 F#4 bogus');
    expect(parsed.notes).toEqual([50, 57, 66]);
    expect(parsed.bad).toEqual(['bogus']);
  });

  it('parses drum step grids and legato melody phrases', () => {
    const steps = parseSteps('x.o. -X.. | x..o .x..');
    expect(steps.bad).toEqual([]);
    expect(steps.steps.length).toBe(16);
    expect(steps.steps[0]).toBe(1);
    expect(steps.steps[2]).toBe(0.45);
    expect(steps.steps[5]).toBe(1);

    const phrase = parsePhrase('D5 - F#5 . A5 - - .');
    expect(phrase).toEqual([
      { midi: 74, at: 0, steps: 2 },
      { midi: 78, at: 2, steps: 1 },
      { midi: 81, at: 4, steps: 3 },
    ]);
  });

  it('provides all 15 procedural drum synths', () => {
    expect(DRUMS.length).toBe(15);
    for (const d of DRUMS) {
      expect(typeof DRUM_HITS[d]).toBe('function');
    }

  });

});
