import { describe, expect, it } from 'vitest';
import {
  directorCueStarts,
  directorSubtitle,
  sampleSound,
  validateSound,
  type DirectorSound,
} from '../src/experimental/directorSound';
import { DirectorAudio } from '../examples/studio/director/sound';

describe('Director soundtrack', () => {
  it('round trips the three scores, SFX, subtitle and a full 12s PCM line', () => {
    const sound = sampleSound();
    sound.cues[1].voice = { name: 'Dispatch.wav', pcm: 'AAAABBBB'.repeat(64000) };
    const copy = JSON.parse(JSON.stringify(sound));
    validateSound(copy);
    expect(copy).toEqual(sound);
  });
  it('shows captions on the half-open interval and resolves overlaps in time order', () => {
    const sound = sampleSound();
    sound.cues[0].duration = 8;
    const [a, b] = sound.cues;
    sound.cues.reverse();
    expect(directorSubtitle(sound, 0.249)).toBe('');
    expect(directorSubtitle(sound, 0.25)).toBe(a.subtitle);
    expect(directorSubtitle(sound, 3)).toBe(b.subtitle);
    expect(directorSubtitle(sound, 6)).toBe(a.subtitle);
    expect(directorSubtitle(sound, 8.25)).toBe('');
  });
  it('does not suppress speech with an uncaptioned sound effect', () => {
    const sound = sampleSound();
    sound.cues[1].at = 0.4;
    sound.cues[1].subtitle = '';
    expect(directorSubtitle(sound, 1)).toBe(sound.cues[0].subtitle);
  });
  it('starts cues once per crossing, skips expired cues and resumes at a seek', () => {
    const sound = sampleSound();
    const [a, b] = sound.cues;
    expect(directorCueStarts(sound, 0, 0.25)).toEqual([a]);
    expect(directorCueStarts(sound, 0.25, 0.27)).toEqual([]);
    expect(directorCueStarts(sound, 0, 3.2)).toEqual([b]);
    expect(directorCueStarts(sound, 3.2, 3.2)).toEqual([]);
    expect(directorCueStarts(sound, 4, 1.5)).toEqual([a]);
    expect(directorCueStarts(sound, undefined, 4)).toEqual([b]);
  });
  it('supports subtitle-only play when Web Audio is unavailable', () => {
    const sound = sampleSound();
    const audio = new DirectorAudio();
    audio.unlock();
    expect(audio.play(sound, 'intro', 1)).toBe(sound.cues[0].subtitle);
    expect(audio.play(sound, 'drive', 1)).toBe('');
    expect(audio.play(sound, 'pressure', 4)).toBe('');
    audio.stop();
    audio.dispose();
    audio.dispose();
  });
  it.each([
    { at: -1 },
    { duration: 0 },
    { duration: NaN },
    { level: 2 },
    { effect: 'siren' },
    { subtitle: 'x'.repeat(241) },
    { voice: { name: 'a', pcm: 'file:///a' } },
    { voice: { name: 'a', pcm: 'AA==' } },
    { voice: { name: 'a', pcm: 'Z'.repeat(512004) } },
    { voice: { name: 'a', pcm: 'AA==AA==' } },
  ])('rejects invalid cues %#', (patch) => {
    const sound = sampleSound();
    Object.assign(sound.cues[0], patch);
    expect(() => validateSound(sound)).toThrow(/Invalid soundtrack/);
  });
  it('rejects oversized mixes, too many cues, and malformed scores', () => {
    const sound = sampleSound();
    const cue = sound.cues[0];
    const voice = { name: 'a', pcm: 'A'.repeat(512000) };
    const large: DirectorSound = { cues: Array(4).fill({ ...cue, voice }) };
    expect(() => validateSound(large)).toThrow(/1.5 MiB/);
    expect(() => validateSound({ cues: Array(49).fill(cue) })).toThrow(/48 cues/);
    expect(() => validateSound({ ...sound, pressure: { ...sound.pressure, pulseRate: 0 } })).toThrow(
      /Invalid music/,
    );
  });
});
