import { KICKS } from '../../../src/audio/bandKit';
import { parseNotes } from '../../../src/audio/notes';
import { layersOf } from './feedback';
import { musicChoices } from '../../../src/experimental/sceneMusic';
import type { MusicDef } from '../../../src/audio/musicTypes';

type Key = keyof MusicDef;
export interface Control {
  key: Key;
  label: string;
  help: string;
  options?: readonly string[];
  range?: readonly [number, number, number];
  unit?: string;
  fallback?: string | number;
}
const number = (
  key: Key,
  label: string,
  help: string,
  fallback?: string | number,
  min = 0,
  max = 1,
  step = 0.05,
  unit = '',
): Control => ({ key, label, help, fallback, range: [min, max, step], unit });
const select = (key: keyof typeof musicChoices, label: string, help: string, fallback?: string): Control => ({
  key,
  label,
  help,
  fallback,
  options: musicChoices[key],
});
const flag = (key: 'echoSync' | 'swingAll', label: string, help: string): Control => ({
  key,
  label,
  help,
  options: ['On', 'Off'],
  fallback: 'Off',
});
const field = (key: Key, label: string, help: string, fallback: string): Control => ({
  key,
  label,
  help,
  fallback,
});

export const groups: Record<string, Control[]> = {
  Track: [
    select('use', 'Cue', 'Choose when the game plays this track. None keeps a sketch out of play.'),
    field('id', 'Track ID', 'An identifier for projects that refer to music by ID.', 'No ID'),
    field('key', 'Musical key', 'Helps a sting or transition match the music. Try A minor.', 'Unspecified'),
    number('level', 'Volume', 'Balance this track against the others.', undefined, 0, 4),
    number('barSteps', 'Steps per bar', 'Number of sixteenth notes in each bar.', 16, 4, 32, 1),
    number('measure', 'Bars per measure', 'Group short bars into a longer musical measure.', 1, 1, 4, 1),
    number('seed', 'Score seed', 'Repeat the small variations of a written performance.', 1, 0, 99999, 1),
    select('scoreThen', 'After score', 'Repeat the form or drift through the chords freely.', 'repeat'),
    field(
      'scoreThenLayers',
      'Layers after score',
      'Space-separated instruments to keep during drift.',
      'pad choir bass bells',
    ),
  ],
  Chords: [
    select(
      'order',
      'Chord order',
      'Cycle follows the list in order. Drift wanders back to the first chord.',
      'drift',
    ),
    number('homePull', 'Home pull', 'Chance of returning to the first chord on a drift step.', 0.3),
    number(
      'chordMin',
      'Shortest chord',
      'Minimum duration. Rhythmic parts align changes to bars.',
      12,
      2,
      60,
      0.5,
      's',
    ),
    number(
      'chordMax',
      'Longest chord',
      'Upper limit for a random chord duration.',
      'Shortest chord',
      2,
      60,
      0.5,
      's',
    ),
  ],
  Pad: [
    select('padTone', 'Pad tone', 'The sustained sound behind the other instruments.'),
    number('pad', 'Pad level', 'Volume of the sustained chord.'),
    number('swell', 'Swell', 'How long the chord takes to reach full volume.', undefined, 0.05, 20, 0.05, 's'),
    number('release', 'Release', 'How long the previous chord rings.', undefined, 0.1, 20, 0.1, 's'),
    number('brightness', 'Brightness', 'Open the high end of the pad and choir.', undefined, 0, 3),
    number('vibrato', 'Pad vibrato', 'Add a regular, gentle variation in pitch.', 0),
    number('detune', 'Detune', 'Spread the tuning of the voices for a fuller chord.', 0, 0, 50, 1, 'cents'),
    number(
      'glide',
      'Slide in',
      'Begin off pitch and slide into tune. 100 cents is one semitone.',
      0,
      0,
      1200,
      10,
      'cents',
    ),
    number('warble', 'Warble', 'Let the pitch drift slowly and unevenly.', 0),
  ],
  Choir: [
    number('choir', 'Choir level', 'Layer voices over the pad.', 0),
    select('choirVowel', 'Choir vowel', 'Choose an open ah or a rounder oo.', 'ah'),
  ],
  Bells: [
    select('bellTone', 'Bell tone', 'Choose the attack and resonance of the high notes.'),
    number('bells', 'Bell level', 'Volume of the bell notes.'),
    select('bellStep', 'Bell step', 'Duration of each symbol in a written bell part.', '8ths'),
    number('bellGapMin', 'Shortest bell gap', 'Minimum pause between bell phrases.', 3, 0.2, 60, 0.1, 's'),
    number(
      'bellGapMax',
      'Longest bell gap',
      'Upper limit for the pause between phrases.',
      'Shortest gap',
      0.2,
      60,
      0.1,
      's',
    ),
    number('phrases', 'Bell phrases', 'Chance of hearing a group of notes instead of one.', 0.4),
  ],
  Bass: [
    number('bass', 'Bass level', 'Level of the sustained low note.'),
    select('basslineTone', 'Bassline tone', 'Sound for the bass pattern in the sequencer.', 'synth'),
    number('basslineLevel', 'Bassline level', 'Volume of the moving bass part.', 0.7),
    number('pulse', 'Pulse', 'A low throb on the beat.'),
  ],
  Drums: [
    number('drums', 'Drum level', 'Overall gain for the drum tracks. Named beats default to full gain.', 0, 0, 2),
    number(
      'drumsIn',
      'Come in after',
      'Wait this many chords before playing the main drum pattern.',
      0,
      0,
      12,
      1,
      'chords',
    ),
    number('swing', 'Swing', 'Delay the offbeats for a looser feel.', 0, 0, 0.5),
    flag('swingAll', 'Swing all', 'Apply swing to all sixteenth-note parts.'),
    number('crash', 'Crash', 'Cymbal accent at a change of section.', 0),
    number('duck', 'Kick ducking', 'Lower backing instruments briefly under the kick.', 0),
    number(
      'duckRelease',
      'Ducking release',
      'Time for the backing to return after a kick.',
      0.22,
      0.01,
      4,
      0.01,
      's',
    ),
  ],
  Arpeggio: [
    number('arp', 'Arpeggio level', 'Play the notes of the chord in a repeating pattern.', 0),
    select('arpMode', 'Order', 'Choose a direction, random notes or a chord.', 'up'),
    select('arpRate', 'Speed', 'How quickly the pattern advances.', '16ths'),
    select('arpTone', 'Tone', 'Choose the sound of each step.', 'pluck'),
    number('arpOctaves', 'Octaves', 'Span the pattern across this many octaves.', 1, 1, 3, 1),
    number('arpShift', 'Octave shift', 'Move the whole pattern up or down.', 1, -2, 3, 1),
    number('arpGate', 'Note length', 'Fraction of a step to hold each note. At 1 they touch.', 0.5, 0.1, 1),
    number('arpBright', 'Brightness', 'Raise the cutoff to bring out overtones.', 1, 0.2, 3),
  ],
  Melody: [
    number('lead', 'Lead level', 'Volume of the main tune.', 0),
    select('leadTone', 'Lead tone', 'Choose a solo instrument.', 'flute'),
    select('leadStep', 'Lead step', 'Length of a step in the melody.', '8ths'),
    number('leadEvery', 'Play every', 'Space free melody phrases this many chords apart.', 2, 1, 8, 1, 'chords'),
    number('leadVibrato', 'Lead vibrato', 'Add pitch movement to sustained notes.', 0.3),
    number('leadGlide', 'Lead glide', 'Slide between successive notes.', 0, 0, 0.5, 0.01, 's'),
    number('counter', 'Second melody', 'Gain for the counter line written into a bar.', 0),
    select('counterTone', 'Second tone', 'Instrument answering the lead.', 'soft'),
    select('counterStep', 'Second step', 'Duration of each counter note.', 'Lead step'),
  ],
  Rhythm: [
    select('compTone', 'Rhythm tone', 'Choose an instrument to strum written chords.', 'Off'),
    number('comp', 'Rhythm level', 'Volume of the rhythm part.', 0),
    number('compPan', 'Pan', 'Left at −1, center at 0, right at 1.', 0, -1, 1, 0.1),
  ],
  Calls: [
    number('calls', 'Call level', 'Distant answering sounds between the instruments.', 0),
    number('callGapMin', 'Shortest call gap', 'Minimum wait between calls.', 4, 0.5, 60, 0.5, 's'),
    number('callGapMax', 'Longest call gap', 'Maximum wait between calls.', 12, 0.5, 60, 0.5, 's'),
  ],
  'Room and echo': [
    number('air', 'Air', 'Amount of soft moving background noise.', undefined, 0, 2),
    number('space', 'Reverb', 'Amount of reflected sound.'),
    number('room', 'Room size', 'How long the reverb rings.', 6.5, 0.4, 12, 0.1, 's'),
    number('echo', 'Echo', 'Amount of repeating sound.'),
    flag('echoSync', 'Echo in time', 'Match the delay to the tempo.'),
    number('echoBeats', 'Echo interval', 'A dotted eighth lasts 0.75 beats.', 0.75, 0.05, 4, 0.05, 'beats'),
    number('feedback', 'Feedback', 'How much of each echo comes back.', 0.42, 0, 0.85, 0.01),
    number('grit', 'Grit', 'Add saturation to the mix.', 0),
    number('lofi', 'Lo-fi', 'Narrow the frequency range like a worn recording.', 0),
  ],
};

export function inactive(key: Key, d: MusicDef) {
  const score = !!d.score?.length;
  if (
    score &&
    [
      'homePull',
      'order',
      'chordMin',
      'chordMax',
      'phrases',
      'bellGapMin',
      'bellGapMax',
      'leadEvery',
      'sections',
      'chords',
      'melody',
    ].includes(key)
  )
    return d.scoreThen === 'drift' && key !== 'sections'
      ? 'Only during drift after the score.'
      : 'Unused in a written score.';
  if (
    !score &&
    [
      'scoreThen',
      'seed',
      'scoreThenLayers',
      'bellStep',
      'compTone',
      'comp',
      'compPan',
      'counter',
      'counterTone',
      'counterStep',
    ].includes(key)
  )
    return 'Only for written scores.';
  if (key === 'homePull' && d.order === 'cycle') return 'Switch chord order to drift.';
  if (key === 'scoreThenLayers' && d.scoreThen !== 'drift') return 'Choose drift after the score.';
  if (key === 'echoBeats' && !d.echoSync) return 'Turn on Echo in time.';
  if (key === 'echoBeats' && (60 * (d.echoBeats ?? 0.75)) / Math.max(20, d.pulseRate ?? 70) > 1.9)
    return 'Limited to 1.9 seconds at this tempo.';
  if (key === 'pulse' && d.overlays)
    return d.overlays.pulse !== undefined
      ? 'Game layers override this pulse.'
      : 'Turn on game layers to hear the pulse.';
  if (key === 'crash' && !(score ? d.score : d.sections)?.some((s) => layersOf(s.layers).has('crash')))
    return 'Name crash in a section to hear it.';
  if (
    (key === 'duck' || key === 'duckRelease') &&
    !namedTracks(d, true).some((t) => KICKS.has(t.sound) && /x/i.test(t.steps))
  )
    return 'Only full kicks in named beats duck the backing.';
  if (key === 'duckRelease' && !d.duck) return 'Raise kick ducking first.';
  if (key === 'drumsIn' && !d.drumTracks?.length) return 'Add a drum track first.';
  return '';
}

function namedTracks(d: MusicDef, drive = false) {
  const names = new Set(d.score?.flatMap((s) => s.bars.map((b) => b.beat)));
  if (drive && d.score?.length) names.add(d.overlays?.drive);
  return [...names].flatMap((name) => (name && Array.isArray(d.beats?.[name]) ? d.beats[name] : []));
}
export function drumDefault(d: MusicDef) {
  return namedTracks(d).length ? 1 : 0;
}

const percent = (v = 0) => (v ? Math.round(v * 100) + '%' : 'Off');
export function drumSummary(d: MusicDef) {
  const named = namedTracks(d);
  const active = (tracks: typeof named) => tracks.some((t) => (t.level ?? 0.7) > 0 && /[xo]/i.test(t.steps));
  if (active(named)) return percent(d.drums ?? 1) + ' · named beats';
  if (active(d.drumTracks ?? [])) return percent(d.drums);
  return 'No hits';
}

export function summary(name: string, d: MusicDef) {
  const bars = d.score?.flatMap((s) => s.bars) ?? [];
  const hasNotes = (s?: string) => !!parseNotes(s?.replace(/[-.|]/g, ' ')).notes.length;
  const harmony = bars.length ? bars.some((b) => hasNotes(b.chord)) : d.chords?.some((c) => hasNotes(c.notes));
  const part = (level: number | undefined, notes: unknown) =>
    !level ? 'Off' : notes ? percent(level) : 'No notes';
  switch (name) {
    case 'Track':
      return percent(d.level);
    case 'Room and echo':
      return 'Room · ' + (d.room ?? 6.5) + ' s';
    case 'Chords':
      return bars.length ? 'Score' : d.chords?.length ? (d.order ?? 'drift') : 'No chords';
    case 'Drums':
      return drumSummary(d);
    case 'Bass': {
      const line = d.bassline?.match(/[xo5]/i) || bars.some((b) => hasNotes(b.line));
      if (line && (d.basslineLevel ?? 0.7) > 0) return 'Bassline · ' + percent(d.basslineLevel ?? 0.7);
      if (!d.bass && !d.overlays && d.pulse) return 'Pulse · ' + percent(d.pulse);
      return part(d.bass, harmony);
    }
    case 'Bells':
      return part(d.bells, bars.length ? bars.some((b) => hasNotes(b.bells)) : harmony);
    case 'Melody':
      if (d.counter && bars.some((b) => hasNotes(b.counter))) return 'Second · ' + percent(d.counter);
      return part(
        d.lead,
        bars.length ? bars.some((b) => hasNotes(b.melody)) : d.melody?.some((m) => hasNotes(m.notes)),
      );
    case 'Rhythm':
      return !d.compTone
        ? 'No tone'
        : part(
            d.comp,
            bars.some((b) => /[xo]/i.test(b.comp ?? '')),
          );
    case 'Arpeggio':
      return part(d.arp, harmony);
    case 'Choir':
      return part(d.choir, harmony);
    case 'Pad':
      return part(d.pad, harmony);
    case 'Calls':
      return percent(d.calls);
  }
  return '';
}
