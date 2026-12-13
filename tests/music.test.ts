import { describe, it, expect } from 'vitest';
import {
  noteMidi,
  parseNotes,
  midiHz,
  parseSteps,
  parsePhrase,
  scoreBars,
  DRUMS,
  DRUM_HITS,
  MUSIC_LAYERS,
  EXO_MUSIC_PRESETS,
  CHANNEL0_MUSIC_PRESETS,
  MusicDirector,
  VOICE_PROFILES,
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

  it('provides all 15 procedural drum synths and valid built-in presets', () => {
    expect(DRUMS.length).toBe(15);
    for (const d of DRUMS) {
      expect(typeof DRUM_HITS[d]).toBe('function');
    }

    const allPresets = [
      ...Object.values(EXO_MUSIC_PRESETS),
      ...Object.values(CHANNEL0_MUSIC_PRESETS),
    ];
    expect(allPresets.length).toBe(9);
    for (const def of allPresets) {
      expect(def.name.length).toBeGreaterThan(0);
      if (def.pulseRate !== undefined) {
        expect(def.pulseRate).toBeGreaterThan(30);
        expect(def.pulseRate).toBeLessThan(200);
      }
      const bars = scoreBars(def);
      if (def.score) {
        expect(bars).not.toBeNull();
        expect(bars!.length).toBeGreaterThan(0);
      }
      for (const drum of def.drumTracks ?? []) {
        const res = parseSteps(drum.steps);
        expect(res.bad).toEqual([]);
        expect(res.steps.length).toBeGreaterThan(0);
      }
    }
  });

  it('drives MusicDirector adaptive daylight hysteresis, combat tension, and layer mutes', () => {
    const dir = new MusicDirector(EXO_MUSIC_PRESETS);

    // Title screen locks use to 'title'
    expect(dir.updateAdaptive(1.0, 0.9, true)).toBe('title');
    expect(dir.activeMoodId).toBe('title-landfall');

    // Leaving title in bright daylight selects 'day'
    expect(dir.updateAdaptive(2.0, 0.85, false)).toBe('day');
    expect(dir.activeMoodId).toMatch(/^day-/);

    // Hysteresis: dipping to 0.40 stays in 'day'
    expect(dir.updateAdaptive(3.0, 0.40, false)).toBe('day');

    // Dropping below 0.30 switches to 'night'
    expect(dir.updateAdaptive(4.0, 0.15, false)).toBe('night');
    expect(dir.activeMoodId).toMatch(/^night-/);

    // 3 combat events within 8s escalate to 'tension'
    dir.reportCombat(5.0);
    dir.reportCombat(5.5);
    dir.reportCombat(6.0);
    expect(dir.updateAdaptive(6.1, 0.15, false)).toBe('tension');
    expect(dir.activeMoodId).toMatch(/^tension-/);

    // After 20s combat hold expires -> returns to 'night'
    expect(dir.updateAdaptive(30.0, 0.15, false)).toBe('night');

    // Hold override & release
    dir.holdMood('title-landfall');
    expect(dir.activeMoodId).toBe('title-landfall');
    dir.updateAdaptive(31.0, 0.85, false);
    expect(dir.activeMoodId).toBe('title-landfall');
    dir.releaseHold();

    // Live stem muting
    expect(MUSIC_LAYERS).toContain('drums');
    expect(dir.toggleLayer('drums')).toBe(false); // muted
    expect(dir.mutedLayers.has('drums')).toBe(true);
    expect(dir.toggleLayer('drums')).toBe(true); // unmuted
    expect(dir.mutedLayers.has('drums')).toBe(false);
  });

  it('exposes Sign Off formant voice profiles for all 7 fighters', () => {
    expect(Object.keys(VOICE_PROFILES)).toEqual(
      expect.arrayContaining(['dale', 'rox', 'hollis', 'mumbles', 'margaret', 'gus', 'gideon'])
    );
    for (const p of Object.values(VOICE_PROFILES)) {
      expect(p.pitch).toBeGreaterThan(70);
      expect(p.tract).toBeGreaterThan(0.5);
      expect(p.breath).toBeGreaterThanOrEqual(0);
    }
  });
});
