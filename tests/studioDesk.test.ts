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

import { MemoryProjectBackend } from '../src/experimental/projectStore';
import { workspaceStore } from '../examples/studio/project/kinds';
import { DeskProject } from '../examples/studio/desk/session';
it('saves the audio and the reference together, reloads, undoes and protects newer edits', async () => {
  const store = workspaceStore(new MemoryProjectBackend());
  const project = await store.create('River');
  const desk = new DeskProject(project);
  const ctx = {
    decodeAudioData: async () => ({
      numberOfChannels: 1,
      getChannelData: () => Float32Array.of(0.4, 0.2),
      length: 2,
      sampleRate: 44100,
      duration: 2 / 44100,
    }),
  } as unknown as BaseAudioContext;
  await desk.add(ctx, new File(['recording'], 'rain.wav'));
  expect(Object.keys(project.manifest.assets)).toHaveLength(0);
  const echo = slot('Echo');
  echo.values = { again: 0.72 };
  desk.file.tracks[0].rack.push(echo);
  await desk.save();
  const [id] = Object.keys(project.manifest.documents);
  const other = new DeskProject((await store.open(project.id)).project, id);
  await other.open(ctx);
  expect(other.buffers.size).toBe(1);
  expect(other.file.tracks[0].rack[1].values).toEqual({ ...slot('Echo').values, again: 0.72 });
  expect(other.dirty).toBe(false);
  const initial = JSON.stringify(other.file);
  other.file.tracks[0].side = 0.6;
  other.record(initial);
  other.step(false);
  expect(other.dirty).toBe(false);
  other.step(true);
  expect(other.file.tracks[0].side).toBe(0.6);
  await other.save();
  desk.file.tracks[0].mute = true;
  await expect(desk.save()).rejects.toThrow('changed elsewhere');
  expect(desk.dirty).toBe(true);
  expect(Object.keys(project.manifest.assets)).toHaveLength(1);
});
