import { DRUMS } from '../audio/drums';
import { refuseNewer } from './formatVersion';
import { MUSIC_USES, type MusicDef } from '../audio/musicTypes';

export const MUSIC_BYTES = 256 * 1024;
export const musicChoices = {
  use: MUSIC_USES,
  padTone: ['warm', 'soft', 'hollow', 'glass', 'strings', 'choir-ah', 'choir-oo', 'organ', 'brass'],
  bellTone: ['glass', 'soft', 'metal', 'pluck', 'marimba', 'kalimba', 'keys', 'harp', 'piano'],
  leadTone: ['flute', 'soft', 'glass', 'saw', 'piano', 'violin'],
  arpTone: ['pluck', 'square', 'glass', 'saw', 'string', 'marimba', 'piano', 'bowed'],
  arpMode: ['up', 'down', 'updown', 'random', 'chord'],
  arpRate: ['4ths', '8ths', 'triplets', '16ths'],
  leadStep: ['8ths', '4ths', '16ths'],
  bellStep: ['8ths', '4ths', '16ths'],
  order: ['drift', 'cycle'],
  basslineTone: ['synth', 'strings'],
  choirVowel: ['ah', 'oo'],
  scoreThen: ['repeat', 'drift'],
} as const;

function check(ok: unknown, field: string): asserts ok {
  if (!ok) throw Error('Invalid music · ' + field);
}
function text(v: unknown, field: string, max = 256) {
  check(typeof v === 'string' && v.length <= max, field);
  return v;
}
function number(v: unknown, key: string, max = 4, min = 0) {
  check(typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max, key);
}
function rows<T>(v: T[] | undefined, field: string, limit: number) {
  if (v === undefined) return [];
  check(
    Array.isArray(v) &&
      v.length <= limit &&
      v.every((row) => row && typeof row === 'object' && !Array.isArray(row)),
    field,
  );
  return v;
}

/** Bound the work of the audio scheduler and piano roll before accepting a file or scene. */
export function validateMusic(value: unknown): asserts value is MusicDef {
  check(value && typeof value === 'object' && !Array.isArray(value), 'expected a score or mood');
  // Scores have carried no version since the first one. The next format that isn't readable here will.
  refuseNewer('score', (value as { version?: unknown }).version, 1);
  const m = value as MusicDef;
  check(text(m.name, 'name', 100).trim(), 'name');
  check(new TextEncoder().encode(JSON.stringify(m)).length <= MUSIC_BYTES, 'maximum 256 KiB');
  for (const [key, options] of Object.entries(musicChoices)) {
    const v = m[key as keyof typeof musicChoices];
    if (v !== undefined || ['use', 'padTone', 'bellTone'].includes(key))
      check(typeof v === 'string' && (options as readonly string[]).includes(v), key);
  }
  for (const k of ['pad', 'brightness', 'bass', 'bells', 'pulse', 'air', 'echo', 'space', 'level'] as const)
    number(m[k], k);
  for (const k of ['swell', 'release'] as const) number(m[k], k, 60);
  for (const k of [
    'choir',
    'vibrato',
    'warble',
    'homePull',
    'phrases',
    'drums',
    'swing',
    'arp',
    'arpGate',
    'arpBright',
    'basslineLevel',
    'lead',
    'leadGlide',
    'leadVibrato',
    'crash',
    'calls',
    'grit',
    'lofi',
  ] as const)
    if (m[k] !== undefined) number(m[k], k);
  for (const k of [
    'bellGapMin',
    'bellGapMax',
    'chordMin',
    'chordMax',
    'callGapMin',
    'callGapMax',
    'drumsIn',
    'leadEvery',
    'room',
    'detune',
    'glide',
  ] as const)
    if (m[k] !== undefined) number(m[k], k, k === 'glide' ? 1200 : 120);
  if (m.echoSync !== undefined) check(typeof m.echoSync === 'boolean', 'echo sync');
  if (m.seed !== undefined) check(Number.isSafeInteger(m.seed), 'seed');
  if (m.pulseRate !== undefined) number(m.pulseRate, 'tempo', 300, 20);
  if (m.arpShift !== undefined) number(m.arpShift, 'arp shift', 4, -4);
  if (m.arpOctaves !== undefined) number(m.arpOctaves, 'arp octaves', 3, 1);
  if (m.barSteps !== undefined) {
    number(m.barSteps, 'steps per bar', 32, 4);
    check(Number.isInteger(m.barSteps), 'steps per bar');
  }
  if (m.scoreThenLayers !== undefined) text(m.scoreThenLayers, 'layers');
  if (m.bassline !== undefined) check(/^[xXoO5.\s|-]*$/.test(text(m.bassline, 'bassline')), 'bassline');
  for (const tr of rows(m.drumTracks, 'tracks', 8)) {
    check(DRUMS.includes(tr.sound) && /^[xXoO.\s|-]*$/.test(text(tr.steps, 'steps')), 'drum track');
    number(tr.level, 'drum gain');
    if (tr.pan !== undefined) number(tr.pan, 'drum pan', 1, -1);
  }
  for (const s of rows(m.sections, 'mood sections', 64)) {
    text(s.layers, 'layers');
    number(s.chords, 'chord count', 1024, 1);
  }
  for (const p of rows(m.melody, 'phrases', 64)) text(p.notes, 'phrase');
  const chords = rows(m.chords, 'chords', 32);
  for (const c of chords) {
    check(
      text(c.notes, 'notes')
        .trim()
        .split(/[\s,]+/).length <= 16,
      'chord size',
    );
    if (c.bass !== undefined) text(c.bass, 'bass');
    if (c.bells !== undefined) text(c.bells, 'bells');
  }
  const names = new Set<string>();
  for (const s of rows(m.score, 'sections', 26)) {
    const name = text(s.name, 'section name', 48).toLowerCase();
    check(name && !/[\s,]/.test(name) && !names.has(name), 'unique section names without spaces');
    names.add(name);
    if (s.layers !== undefined) text(s.layers, 'layers');
    const bars = rows(s.bars, 'bars', 64);
    check(bars.length, 'empty section');
    for (const b of bars) {
      for (const k of ['chord', 'bass', 'melody', 'bells'] as const) if (b[k] !== undefined) text(b[k], k);
      if (b.chord) check(b.chord.trim().split(/[\s,]+/).length <= 16, 'chord size');
    }
  }
  check(names.size || chords.length, 'missing score or chords');
  if (m.form !== undefined) {
    const form = text(m.form, 'arrangement', 4096)
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);
    check(form.length <= 128 && form.every((n) => names.has(n)), 'arrangement');
  }
}
export function readMusic(json: string) {
  check(json.length <= MUSIC_BYTES, 'maximum 256 KiB');
  const value: unknown = JSON.parse(json);
  validateMusic(value);
  return value;
}
