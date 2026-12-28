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
  on: boolean;
}
type Range = readonly [number, number, number, number];
const threshold: Range = [-70, 0, 1, -24],
  ratio: Range = [1, 20, 0.1, 4],
  release: Range = [0.01, 1, 0.01, 0.12],
  gain: Range = [-12, 12, 0.5, 0];
export const knobs: Record<string, Record<string, Range>> = {
  Equalizer: {},
  Compressor: { threshold, ratio, release, gain },
  Gate: { threshold: [-80, 0, 1, -45], release },
  Expander: { threshold, ratio, release },
  Limiter: { ceiling: [-18, 0, 0.5, -1], gain, release },
  Transients: { attack: gain, sustain: gain },
};
export interface Slot {
  name: string;
  on: boolean;
  values: Record<string, number>;
}
export function slot(name: string): Slot {
  return { name, on: true, values: Object.fromEntries(Object.entries(knobs[name]).map(([k, v]) => [k, v[3]])) };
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
export const presets = ['Flat', 'Voice', 'Warm', 'Radio', 'Under water', 'Punch'];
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
  if (name === 'Radio') {
    bands[0] = band('low cut', 420);
    bands[1].gain = 5;
    bands[2] = band('high cut', 3100);
    rack.push(slot('Compressor'));
  }
  if (name === 'Under water') {
    bands[0].gain = 3;
    bands[2] = band('high cut', 540);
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
          !within(b.q, 0.1, 16),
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
        !s.values ||
        typeof s.values !== 'object' ||
        Array.isArray(s.values) ||
        Object.keys(s.values).length !== Object.keys(knobs[s.name]).length ||
        Object.entries(knobs[s.name]).some(([k, [a, b]]) => !within(s.values[k], a, b))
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
