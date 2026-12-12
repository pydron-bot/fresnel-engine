/**
 * Declarative Music Mood & Written-Score Schema (`src/audio/musicTypes.ts`),
 * ported cleanly from Exo Genesis for Fresnel Engine's Procedural Music Engine.
 */
import type { Drum } from './drums';

export const MUSIC_USES = ['title', 'day', 'night', 'tension', 'none'] as const;
export type MusicUse = (typeof MUSIC_USES)[number];

export const MUSIC_LAYERS = [
  'pad', 'choir', 'bass', 'bells', 'pulse', 'drums', 'bassline', 'arp', 'melody', 'calls', 'crash',
] as const;
export type MusicLayer = (typeof MUSIC_LAYERS)[number];

export type PadTone = 'warm' | 'soft' | 'hollow' | 'glass' | 'strings' | 'choir-ah' | 'choir-oo' | 'organ' | 'brass';
export type BellTone = 'glass' | 'soft' | 'metal' | 'pluck' | 'marimba' | 'kalimba' | 'keys' | 'harp' | 'piano';
export type ArpMode = 'up' | 'down' | 'updown' | 'random' | 'chord';
export type StepRate = '4ths' | '8ths' | 'triplets' | '16ths';
export type ArpTone = 'pluck' | 'square' | 'glass' | 'saw' | 'string' | 'marimba' | 'piano' | 'bowed';
export type LeadTone = 'flute' | 'soft' | 'glass' | 'saw' | 'piano' | 'violin';

export interface MusicChord {
  notes: string;
  bass?: string;
  bells?: string;
}

export interface MusicDrum {
  sound: Drum;
  steps: string;
  level: number;
  pan?: number;
}

export interface MusicBar {
  chord?: string;
  bass?: string;
  bells?: string;
  melody?: string;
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
  basslineTone?: 'synth' | 'strings';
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
}
