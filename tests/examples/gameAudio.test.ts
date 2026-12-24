import { describe, expect, it } from 'vitest';
import { MUSIC_LAYERS, MusicDirector, parseSteps, scoreBars } from '../../src/index';
import { EXO_MUSIC_PRESETS } from '../../examples/exogenesis/musicPresets';
import { CHANNEL0_MUSIC_PRESETS } from '../../examples/signoff/musicPresets';
import { VOICE_PROFILES } from '../../examples/signoff/voices';

describe('Exo Genesis & Sign Off music / voice data', () => {
  it('ships valid Exo Genesis and Channel 0 music presets', () => {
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

  it('sets a music layer from game state every frame without flipping it back', () => {
    const dir = new MusicDirector();
    for (let i = 0; i < 3; i++) dir.setLayer('drums', false);
    expect([...dir.mutedLayers]).toEqual(['drums']);
    for (let i = 0; i < 3; i++) dir.setLayer('drums', true);
    dir.setLayer('bass', true);
    expect(dir.mutedLayers.size).toBe(0);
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
