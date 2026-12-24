/** What can be checked in a written piece without hearing it: wrong notes, clashes between its parts, and how alike two pieces are. */
import { SCALES, noteMidi, parseKey, type MusicDef } from '../../src/index';

export interface WrittenNote {
  part: 'lead' | 'counter' | 'line' | 'bells';
  midi: number;
  /** Sixteenths from the start of the piece, and how many it is held. */
  at: number;
  steps: number;
  /** The chord under it, pitch classes. */
  chord: readonly number[];
}

const PHRASE_STEP = { '8ths': 2, '4ths': 4, '16ths': 1 } as const;

/** Every note of the piece's melodies and bass, in playing order. */
export function writtenNotes(m: MusicDef): WrittenNote[] {
  const parts = new Map((m.score ?? []).map((s) => [s.name.toLowerCase(), s.bars]));
  const out: WrittenNote[] = [];
  const steps = m.barSteps ?? 16;
  let bar = 0;
  let chord: number[] = [];
  for (const name of (m.form ?? '').toLowerCase().split(/[\s,]+/)) {
    for (const b of parts.get(name) ?? []) {
      if (b.chord) chord = b.chord.trim().split(/[\s,]+/).map((n) => noteMidi(n)! % 12);
      if (b.bass) chord = [...chord, noteMidi(b.bass.trim().split(/[\s,]+/)[0])! % 12];
      for (const [part, text, unit] of [
        ['lead', b.melody, PHRASE_STEP[m.leadStep ?? '8ths']],
        ['counter', b.counter, PHRASE_STEP[m.counterStep ?? '8ths']],
        ['bells', b.bells, PHRASE_STEP[m.bellStep ?? '8ths']],
        ['line', b.line, 1],
      ] as const) {
        if (!text) continue;
        const tokens = text.trim().split(/[\s|]+/).filter(Boolean);
        for (let i = 0; i < tokens.length; i++) {
          const midi = noteMidi(tokens[i]);
          if (midi === null) continue;
          let held = 1;
          while (tokens[i + held] === '-') held++;
          out.push({ part, midi, at: bar * steps + i * unit, steps: held * unit, chord });
        }
      }
      bar++;
    }
  }
  return out;
}

const pc = (n: number): number => ((n % 12) + 12) % 12;

export interface PieceCheck {
  /** Share of melody time on notes of the key. */
  inKey: number;
  /** Share of melody time held (a quarter or longer) a semitone above a note of its chord. */
  rub: number;
  /** Share of time two parts sound a semitone, a major seventh or a minor ninth apart and are not both of the chord. */
  clash: number;
  /** Lowest and highest melody note. */
  range: [number, number];
  /** Share of the piece with a melody over it. */
  sung: number;
}

export function checkPiece(m: MusicDef): PieceCheck {
  const key = parseKey(m.key!)!;
  const scale = new Set(SCALES[key.scale].map((s) => pc(s + key.tonic)));
  const notes = writtenNotes(m);
  const tune = notes.filter((n) => n.part !== 'line');
  let time = 0, inKey = 0, rub = 0;
  for (const n of tune) {
    const p = pc(n.midi);
    time += n.steps;
    // A borrowed chord brings its own notes.
    if (scale.has(p) || n.chord.includes(p)) inKey += n.steps;
    if (n.steps >= 4 && !n.chord.includes(p) && n.chord.includes(pc(p - 1))) rub += n.steps;
  }
  let both = 0, clash = 0;
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i];
    for (let k = i + 1; k < notes.length && notes[k].at < a.at + 64; k++) {
      const b = notes[k];
      if (a.part === b.part) continue;
      const over = Math.min(a.at + a.steps, b.at + b.steps) - Math.max(a.at, b.at);
      if (over < 2) continue;
      both += over;
      // Two notes of the chord may: a seventh over its root.
      if (a.chord.includes(pc(a.midi)) && b.chord.includes(pc(b.midi))) continue;
      if (pc(a.midi - b.midi) === 1 || pc(b.midi - a.midi) === 1) clash += over;
    }
  }
  const midis = tune.map((n) => n.midi);
  const bars = (m.form ?? '').toLowerCase().split(/[\s,]+/).reduce((n, name) => n + (m.score!.find((s) => s.name.toLowerCase() === name)?.bars.length ?? 0), 0);
  return {
    inKey: time ? inKey / time : 1, rub: time ? rub / time : 0, clash: both ? clash / both : 0,
    range: [Math.min(...midis), Math.max(...midis)], sung: Math.min(1, time / (bars * (m.barSteps ?? 16))),
  };
}

/** What a listener would tell two pieces apart by, as sets of features. */
function features(m: MusicDef): { tune: Set<string>; harmony: Set<string>; bass: Set<string>; beat: Set<string>; band: Set<string> } {
  const key = parseKey(m.key!)!;
  const notes = writtenNotes(m);
  const lead = notes.filter((n) => n.part === 'lead' || n.part === 'counter');
  const tune = new Set<string>(), harmony = new Set<string>(), bass = new Set<string>(), beat = new Set<string>();
  // The tune by its intervals and rhythm, four notes at a time: the same tune in another key is the same tune.
  for (let i = 0; i + 3 < lead.length; i++) {
    const w = lead.slice(i, i + 4);
    if (w[3].at - w[0].at < 48) tune.add(w.slice(1).map((n, k) => `${n.midi - w[k].midi}/${n.at - w[k].at}`).join(' '));
  }
  const chords = m.score!.flatMap((s) => s.bars.map((b) => (b.bass ? pc(noteMidi(b.bass.trim().split(/[\s,]+/)[0])! - key.tonic) : -1)));
  for (let i = 0; i + 3 < chords.length; i++) harmony.add(chords.slice(i, i + 4).join());
  const line = notes.filter((n) => n.part === 'line');
  const per = m.barSteps ?? 16;
  const byBar = new Map<number, string[]>();
  for (const n of line) {
    const k = Math.floor(n.at / per);
    byBar.set(k, [...(byBar.get(k) ?? []), `${n.at % per}`]);
  }
  for (const v of byBar.values()) bass.add(v.join());
  for (const tracks of Object.values(m.beats ?? {})) for (const t of tracks) beat.add(`${t.sound} ${t.steps}`);
  const band = new Set([m.leadTone, m.counterTone, m.compTone, m.basslineTone, m.padTone && m.pad > 0.15 ? m.padTone : undefined].filter((v): v is NonNullable<typeof v> => !!v).map((v, i) => `${i}${v}`));
  return { tune, harmony, bass, beat, band };
}

const overlap = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
};

/** How alike two pieces are on paper, 0 to 1, over tune, harmony, bass rhythm, beat and band. */
export function likeness(a: MusicDef, b: MusicDef): { all: number; tune: number; harmony: number; bass: number; beat: number; band: number } {
  const x = features(a), y = features(b);
  const tune = overlap(x.tune, y.tune), harmony = overlap(x.harmony, y.harmony), bass = overlap(x.bass, y.bass), beat = overlap(x.beat, y.beat), band = overlap(x.band, y.band);
  return { all: 0.35 * tune + 0.2 * harmony + 0.15 * bass + 0.15 * beat + 0.15 * band, tune, harmony, bass, beat, band };
}
