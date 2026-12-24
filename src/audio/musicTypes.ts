/**
 * Declarative Music Mood & Written-Score Schema (`src/audio/musicTypes.ts`),
 * ported cleanly from Exo Genesis for Fresnel Engine's Procedural Music Engine.
 */
import type { CompTone, KitDrum, StringBass } from './bandKit';
import type { Drum } from './drums';

export const MUSIC_USES = ['title', 'day', 'night', 'tension', 'none'] as const;
export type MusicUse = (typeof MUSIC_USES)[number];

export const MUSIC_LAYERS = [
  'pad', 'choir', 'bass', 'bells', 'pulse', 'drums', 'bassline', 'arp', 'melody', 'calls', 'crash', 'comp', 'counter',
] as const;
export type MusicLayer = (typeof MUSIC_LAYERS)[number];
/**
 * Layers that lie over a piece, whatever section it is in, and are silent until a game raises them
 * (`ProceduralMusicEngine.setLayer`): a second drum pattern and a figure on the chord's notes. `pulse` becomes one too
 * in a piece that sets `overlays`.
 */
export const MUSIC_OVERLAYS = ['drive', 'ostinato', 'pulse'] as const;
export type MusicOverlay = (typeof MUSIC_OVERLAYS)[number];

export type PadTone = 'warm' | 'soft' | 'hollow' | 'glass' | 'strings' | 'choir-ah' | 'choir-oo' | 'organ' | 'brass';
export type BellTone = 'glass' | 'soft' | 'metal' | 'pluck' | 'marimba' | 'kalimba' | 'keys' | 'harp' | 'piano';
export type ArpMode = 'up' | 'down' | 'updown' | 'random' | 'chord';
export type StepRate = '4ths' | '8ths' | 'triplets' | '16ths';
export type ArpTone = 'pluck' | 'square' | 'glass' | 'saw' | 'string' | 'marimba' | 'piano' | 'bowed';
export type LeadTone =
  | 'flute' | 'soft' | 'glass' | 'saw' | 'piano' | 'violin'
  | 'square' | 'pulse' | 'trumpet' | 'sax' | 'fuzz' | 'organ' | 'whistle' | 'melodica' | 'harmonica' | 'super'
  | 'marimba' | 'kalimba' | 'keys' | 'bell'
  | 'nylon' | 'steel' | 'clean' | 'muted' | 'banjo';
export type BasslineTone = 'synth' | 'strings' | 'sub' | 'reese' | 'acid' | 'square' | 'fm' | StringBass;

export interface MusicChord {
  notes: string;
  bass?: string;
  bells?: string;
}

export interface MusicDrum {
  sound: Drum | KitDrum;
  steps: string;
  level: number;
  pan?: number;
}

export interface MusicBar {
  chord?: string;
  bass?: string;
  bells?: string;
  melody?: string;
  /** A second melody (`counter`). */
  counter?: string;
  /** The bass's own notes, a sixteenth to a step (`C2 - . C2`); without it a `bassline` pattern plays the chord's root. */
  line?: string;
  /** When the rhythm instrument plays the chord: `X` hard, `x` a down-stroke, `o` a soft up-stroke, `-` held, `.` silent. */
  comp?: string;
  /** The notes it plays, if not the chord's. */
  voicing?: string;
  /** Which of the piece's `beats` the drums play. */
  beat?: string;
}

export interface MusicScoreSection {
  name: string;
  layers?: string;
  bars: MusicBar[];
}

export interface MusicSection {
  chords: number;
  layers: string;
}

export interface MusicDef {
  id?: string;
  name: string;
  use: MusicUse;
  chords?: MusicChord[];
  order?: 'drift' | 'cycle';
  homePull?: number;
  chordMin?: number;
  chordMax?: number;
  swell: number;
  release: number;
  pad: number;
  padTone: PadTone;
  choir?: number;
  choirVowel?: 'ah' | 'oo';
  vibrato?: number;
  detune?: number;
  glide?: number;
  warble?: number;
  brightness: number;
  bass: number;
  bells: number;
  bellTone: BellTone;
  bellGapMin?: number;
  bellGapMax?: number;
  phrases?: number;
  pulse: number;
  pulseRate?: number;
  barSteps?: number;
  drums?: number;
  drumTracks?: MusicDrum[];
  swing?: number;
  drumsIn?: number;
  sections?: MusicSection[];
  arp?: number;
  arpMode?: ArpMode;
  arpRate?: StepRate;
  arpOctaves?: number;
  arpShift?: number;
  arpTone?: ArpTone;
  arpGate?: number;
  arpBright?: number;
  bassline?: string;
  basslineLevel?: number;
  basslineTone?: BasslineTone;
  lead?: number;
  leadTone?: LeadTone;
  melody?: { notes: string }[];
  leadStep?: '4ths' | '8ths' | '16ths';
  leadEvery?: number;
  leadGlide?: number;
  leadVibrato?: number;
  crash?: number;
  calls?: number;
  callGapMin?: number;
  callGapMax?: number;
  air: number;
  echo: number;
  echoSync?: boolean;
  space: number;
  room?: number;
  grit?: number;
  lofi?: number;
  score?: MusicScoreSection[];
  form?: string;
  bellStep?: '4ths' | '8ths' | '16ths';
  scoreThen?: 'repeat' | 'drift';
  scoreThenLayers?: string;
  seed?: number;
  level: number;
  /** Named drum patterns for a written score's bars (`MusicBar.beat`), counted from the start of their section. */
  beats?: Record<string, MusicDrum[]>;
  /** The rhythm instrument: its level and sound, and where it sits, −1 … 1. */
  comp?: number;
  compTone?: CompTone;
  compPan?: number;
  counter?: number;
  counterTone?: LeadTone;
  counterStep?: '4ths' | '8ths' | '16ths';
  /** `swing` moves every part's off sixteenths, not only the drums'. */
  swingAll?: boolean;
  /** Sidechain: how far each kick pushes the pads, bass, arpeggio and rhythm down, 0 … 1, and for how long, seconds. */
  duck?: number;
  duckRelease?: number;
  /** How much of each echo comes round again, 0 … 0.85 (0.42), and its time in beats (`echoSync`'s is 0.75). */
  feedback?: number;
  echoBeats?: number;
  /** More of a layer into the hall and the echo: `{ comp: [0.2, 0.8] }`. */
  sends?: Partial<Record<MusicLayer | MusicOverlay, readonly [hall: number, echo: number]>>;
  /** What key it is in (`A minor`), for a sting or a crossfade to agree with. */
  key?: string;
  /** Bars of `barSteps` that make one measure to a listener (2 when a chord lasts half a measure). */
  measure?: number;
  /** The overlay layers' own parts. `drive` names one of `beats`; `ostinato` is a figure in sixteenths of the chord's notes, `1` the lowest. */
  overlays?: {
    drive?: string;
    driveLevel?: number;
    ostinato?: string;
    ostinatoTone?: ArpTone;
    ostinatoLevel?: number;
    ostinatoShift?: number;
    pulse?: number;
  };
}
