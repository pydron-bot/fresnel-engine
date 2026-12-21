import type { MusicDef } from '../audio/musicTypes';
import { validateMusic } from './sceneMusic';

export const DIRECTOR_VOICE_RATE = 16000;
export const DIRECTOR_VOICE_SECONDS = 12;
export const DIRECTOR_CUE_LIMIT = 48;
export const directorEffects = ['none', 'radio', 'chime', 'impact'] as const;
export type DirectorPhase = 'intro' | 'drive' | 'pressure';

export interface DirectorCue {
  /** Seconds relative to the opening cinematic. Duration also trims the voice. */
  at: number;
  duration: number;
  subtitle: string;
  effect: (typeof directorEffects)[number];
  level: number;
  /** Little-endian mono signed 16-bit PCM in base64. No URLs or external resources. */
  voice?: { name: string; pcm: string };
}

export interface DirectorSound {
  cues: DirectorCue[];
  intro?: MusicDef;
  drive?: MusicDef;
  pressure?: MusicDef;
}

export function sampleSound(): DirectorSound {
  const intro: MusicDef = {
    name: 'Carrier wave',
    use: 'title',
    seed: 73,
    pulseRate: 86,
    padTone: 'soft',
    bellTone: 'keys',
    swell: 0.5,
    release: 1.6,
    pad: 0.6,
    brightness: 0.7,
    bass: 0.7,
    bells: 0.46,
    pulse: 0,
    air: 0.12,
    echo: 0.24,
    space: 0.3,
    level: 0.9,
    score: [
      {
        name: 'A',
        bars: [
          { chord: 'F3 A3 C4 E4', bass: 'F2', bells: 'A5 . . E5 . G5 . .' },
          { chord: 'D3 A3 C4 F4', bass: 'D2', bells: 'F5 . . D5 . E5 . .' },
          { chord: 'A2 E3 B3 C4', bass: 'A1', bells: 'C5 . E5 . B4 . A4 .' },
          { chord: 'G2 D3 B3 E4', bass: 'G1', bells: 'B4 . . G5 . E5 . .' },
        ],
      },
    ],
    scoreThen: 'repeat',
  };
  const drive: MusicDef = {
    ...intro,
    name: 'Open channel',
    use: 'day',
    pulseRate: 110,
    drums: 0.7,
    drumTracks: [
      { sound: 'kick', steps: 'x.....o.x.x.....', level: 0.52 },
      { sound: 'hat', steps: '..o...x...o...x.', level: 0.28 },
      { sound: 'snare', steps: '....x.......x...', level: 0.28 },
    ],
  };
  return {
    cues: [
      { at: 0.25, duration: 2.5, subtitle: 'Dispatch · Check your radio.', effect: 'radio', level: 0.75 },
      { at: 3, duration: 3, subtitle: 'Get that signal back on the air.', effect: 'chime', level: 0.65 },
    ],
    intro,
    drive,
    pressure: {
      ...drive,
      name: 'Redline',
      use: 'tension',
      pulseRate: 137,
      bassline: 'x.x.5.x.x.x.5.x.',
      basslineLevel: 0.6,
      arp: 0.6,
      arpMode: 'down',
      arpTone: 'saw',
    },
  };
}

function check(value: unknown, field: string): asserts value {
  if (!value) throw Error('Invalid soundtrack · ' + field);
}

export function validateSound(value: unknown): asserts value is DirectorSound {
  check(value && typeof value === 'object' && !Array.isArray(value), 'expected a soundtrack');
  const s = value as DirectorSound;
  check(Array.isArray(s.cues) && s.cues.length <= DIRECTOR_CUE_LIMIT, 'up to 48 cues');
  check(new TextEncoder().encode(JSON.stringify(s)).length <= 1536 * 1024, 'maximum 1.5 MiB per mission');
  for (const key of ['intro', 'drive', 'pressure'] as const) if (s[key] !== undefined) validateMusic(s[key]);
  for (const cue of s.cues) {
    check(cue && Number.isFinite(cue.at) && cue.at >= 0 && cue.at <= 3600, 'cue start');
    check(Number.isFinite(cue.duration) && cue.duration >= 0.05 && cue.duration <= 3600, 'cue duration');
    check(Number.isFinite(cue.level) && cue.level >= 0 && cue.level <= 1, 'cue level');
    check(typeof cue.subtitle === 'string' && cue.subtitle.length <= 240, 'subtitle');
    check(directorEffects.includes(cue.effect), 'sound effect');
    if (cue.voice !== undefined) {
      const voice = cue.voice;
      check(voice && typeof voice.name === 'string' && voice.name.length <= 120, 'clip name');
      const pcm = voice.pcm;
      check(
        typeof pcm === 'string' &&
          pcm.length > 0 &&
          pcm.length <= (DIRECTOR_VOICE_SECONDS * DIRECTOR_VOICE_RATE * 8) / 3 &&
          pcm.length % 4 === 0 &&
          /^[a-zA-Z0-9+/]+={0,2}$/.test(pcm),
        'clip encoding',
      );
      const bytes = (pcm.length / 4) * 3 - (pcm.endsWith('==') ? 2 : pcm.endsWith('=') ? 1 : 0);
      check(bytes % 2 === 0, 'truncated voice sample');
    }
  }
}

/** Only the newest overlapping caption is shown. At an exact tie the later entry wins. */
export function directorSubtitle(sound: DirectorSound, seconds: number) {
  let line: DirectorCue | undefined;
  for (const cue of sound.cues)
    if (cue.subtitle && seconds >= cue.at && seconds < cue.at + cue.duration && (!line || cue.at >= line.at))
      line = cue;
  return line?.subtitle ?? '';
}

/** Compare the two time boundaries so even a low frame rate starts each active cue once.
 * On seeking (no previous time), resume clips partway through their samples. */
export function directorCueStarts(sound: DirectorSound, previous: number | undefined, seconds: number) {
  const start = previous === undefined || seconds < previous ? -Infinity : previous;
  return sound.cues.filter((c) => c.at > start && c.at <= seconds && seconds < c.at + c.duration);
}
