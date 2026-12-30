import { EFFECTS, SOUND_CHAINS, type EffectKind, type DeskEffect } from '../../../src/audio/soundDesk';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { parseProjectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import { refuseNewer } from '../../../src/experimental/formatVersion';
import type { BandKind } from '../../../src/audio/equalizer';

export const curves: BandKind[] = ['low shelf', 'bell', 'high shelf', 'low cut', 'high cut', 'notch'];
export interface Band {
  kind: BandKind;
  hz: number;
  gain: number;
  q: number;
  slope?: 12 | 24 | 48;
  on: boolean;
}
type Range = readonly [number, number, number, number];
export const effectIds: Record<string, EffectKind> = {};
export const choices: Record<string, readonly string[]> = {};
export const knobs: Record<string, Record<string, Range>> = {};
for (const [kind, maker] of Object.entries(EFFECTS)) {
  const label = kind === 'transients' ? 'Transients' : maker.label;
  effectIds[label] = kind as EffectKind;
  if ('choices' in maker) choices[label] = maker.choices.kind;
  knobs[label] = Object.fromEntries(
    maker.knobs.map((k) => [
      k.id,
      [k.min, k.max, k.unit === 'Hz' || k.id === 'bits' ? 1 : k.unit === 's' ? 0.0005 : 0.01, k.value] as Range,
    ]),
  );
}
export interface Slot {
  name: string;
  on: boolean;
  values: Record<string, number>;
  mode?: string;
}
export function slot(name: string): Slot {
  return {
    name,
    on: true,
    ...(choices[name] ? { mode: choices[name][0] } : {}),
    values: Object.fromEntries(Object.entries(knobs[name]).map(([k, v]) => [k, v[3]])),
  };
}
export type SoundRef = ProjectRef<'audio' | 'music'>;
export interface Strip {
  source: SoundRef;
  volume: number;
  side: number;
  mute: boolean;
  solo: boolean;
  bands: Band[];
  rack: Slot[];
}
export interface DeskFile {
  version: 1;
  tracks: Strip[];
}
export const presets = ['Flat', 'Voice', 'Warm', 'Radio', 'Telephone', 'Megaphone', 'Under water', 'Punch'];
export function preset(name: string) {
  const band = (kind: BandKind, hz: number, gain = 0, q = 1): Band => ({ kind, hz, gain, q, on: true });
  const bands = [band('low shelf', 120), band('bell', 950), band('high shelf', 6500)];
  const rack = [slot('Equalizer')];
  if (name === 'Voice') {
    bands[0] = band('low cut', 90);
    bands[1] = band('bell', 2500, 3);
    rack.push(slot('Compressor'));
  }
  if (name === 'Warm') {
    bands[0].gain = 4;
    bands[2].gain = -3;
  }

  const chain = (
    { Radio: 'radio', Telephone: 'telephone', Megaphone: 'megaphone', 'Under water': 'underWater' } as Record<
      string,
      keyof typeof SOUND_CHAINS
    >
  )[name];
  if (chain) {
    const specs: readonly DeskEffect[] = SOUND_CHAINS[chain];
    for (const e of specs) {
      if (e.effect === 'equalizer') {
        const points = e.settings!.bands as unknown as Band[];
        bands.splice(0, bands.length, ...points.map((b) => Object.assign(band(b.kind, b.hz), b)));
      } else {
        const s = slot(EFFECTS[e.effect].label);
        for (const [key, value] of Object.entries(e.settings ?? {})) {
          if (key === 'kind') s.mode = String(value);
          else if (typeof value === 'number') s.values[key] = value;
        }
        rack.push(s);
      }
    }
  }
  if (name === 'Punch') {
    const t = slot('Transients');
    t.values.attack = 5;
    rack.unshift(t);
    rack.push(slot('Limiter'));
  }
  return { bands, rack };
}
export function strip(source: SoundRef): Strip {
  return { source, volume: 0.85, side: 0, mute: false, solo: false, ...preset('Flat') };
}
const within = (x: number, l: number, h: number) => Number.isFinite(x) && x >= l && x <= h;
export function checkDesk(data: unknown): asserts data is DeskFile {
  const f = data as DeskFile;
  refuseNewer('mix', f?.version, 1);
  if (f?.version !== 1 || !Array.isArray(f.tracks) || f.tracks.length > 32)
    throw Error('A mix holds up to 32 channels.');
  for (const t of f.tracks) {
    const ref = parseProjectRef(t?.source);
    if (
      !ref ||
      ref.dependency ||
      !['audio', 'music'].includes(ref.kind) ||
      !within(t.volume, 0, 2) ||
      !within(t.side, -1, 1) ||
      typeof t.mute !== 'boolean' ||
      typeof t.solo !== 'boolean'
    )
      throw Error('Check the channel source and levels.');
    if (
      !Array.isArray(t.bands) ||
      !t.bands.length ||
      t.bands.length > 8 ||
      t.bands.some(
        (b) =>
          !curves.includes(b?.kind) ||
          typeof b.on !== 'boolean' ||
          !within(b.hz, 20, 20000) ||
          !within(b.gain, -18, 18) ||
          !within(b.q, 0.1, 16) ||
          (b.slope !== undefined && ![12, 24, 48].includes(b.slope)),
      )
    )
      throw Error('Check the equalizer bands.');
    if (!Array.isArray(t.rack) || t.rack.length > 12 || t.rack.filter((s) => s?.name === 'Equalizer').length !== 1)
      throw Error('Use one equalizer and up to eleven effects.');
    for (const s of t.rack) {
      if (
        typeof s?.name !== 'string' ||
        !Object.hasOwn(knobs, s.name) ||
        typeof s.on !== 'boolean' ||
        (s.mode !== undefined && !choices[s.name]?.includes(s.mode)) ||
        !s.values ||
        typeof s.values !== 'object' ||
        Array.isArray(s.values) ||
        (!Object.keys(s.values).length && Object.keys(knobs[s.name]).length > 0) ||
        Object.entries(s.values).some(
          ([k, v]) => !Object.hasOwn(knobs[s.name], k) || !within(v, knobs[s.name][k][0], knobs[s.name][k][1]),
        )
      )
        throw Error('Check the effect settings.');
    }
  }
}
export const deskKind: ProjectDocumentKind = {
  kind: 'studio-mix',
  label: 'mix',
  folder: 'Mixes',
  extension: 'mix.json',
  check: checkDesk,
  describe: (f: DeskFile) => f.tracks.length + ' channels',
};

/** Stereo 16-bit interleaved PCM. */
export function wave(buffer: Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'sampleRate' | 'getChannelData'>) {
  const bytes = buffer.length * 4,
    rate = buffer.sampleRate;
  const data = new ArrayBuffer(44 + bytes),
    v = new DataView(data);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, bytes, true);
  for (let c = 0; c < 2; c++) {
    const samples = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
    for (let i = 0; i < buffer.length; i++) {
      const x = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 4 + c * 2, Math.round(x * (x < 0 ? 32768 : 32767)), true);
    }
  }
  return data;
}
