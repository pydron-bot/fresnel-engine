import { it, expect } from 'vitest';
import { newProjectId, projectRef, findProjectRefs } from '../src/experimental/projectManifest';
import { strip, slot, checkDesk, presets, preset, wave } from '../examples/studio/desk/document';
const source = projectRef('audio', newProjectId('a'));
const track = () => strip(source);
const mix = (t = track()) => ({ version: 1, tracks: [t] });
it('keeps references visible to project tools and validates every preset', () => {
  for (const name of presets) {
    const data = mix({ ...track(), ...preset(name) });
    checkDesk(JSON.parse(JSON.stringify(data)));
    expect(findProjectRefs(data).map((v) => v.ref)).toEqual([source]);
  }
});
it('rejects unsafe values, new versions and unknown processors', () => {
  const t = track();
  for (const bad of [
    { version: 2, tracks: [] },
    { version: 1, tracks: Array(33).fill(t) },
    mix({ ...t, side: 2 }),
    mix({ ...t, volume: NaN }),
    mix({ ...t, bands: [] }),
    mix({ ...t, rack: [] }),
    mix({ ...t, rack: [...t.rack, { ...slot('Gate'), name: 'constructor' }] }),
    mix({ ...t, rack: [...t.rack, { ...slot('Gate'), values: {} }] }),
  ])
    expect(() => checkDesk(bad)).toThrow();
});
it('writes interleaved little-endian WAV with saturation and correct lengths', () => {
  const v = new DataView(
    wave({
      length: 2,
      numberOfChannels: 2,
      sampleRate: 44100,
      getChannelData: (i) => Float32Array.from(i ? [0.5, 1] : [-2, 0]),
    }),
  );
  expect(v.getUint32(4, true)).toBe(v.byteLength - 8);
  expect(v.getUint32(24, true)).toBe(44100);
  expect(v.getUint32(40, true)).toBe(8);
  expect([44, 46, 48, 50].map((i) => v.getInt16(i, true))).toEqual([-32768, 16384, 0, 32767]);
});
