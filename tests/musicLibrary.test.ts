import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readMusic } from '../src/experimental/sceneMusic';
import { catalog } from '../tools/editor/music/library';
import { EXO_MUSIC_PRESETS } from '../examples/exogenesis/musicPresets';

const folder = 'tools/editor/music/songs/';
it('lists all 42 songs once and keeps the six original choices', () => {
  expect(catalog).toHaveLength(42);
  expect(catalog.map(([id]) => id + '.json').sort()).toEqual(readdirSync(folder).sort());
  expect(new Set(catalog.map(([, name]) => name)).size).toBe(42);
  for (const old of Object.keys(EXO_MUSIC_PRESETS)) expect(catalog.some(([slug]) => slug === old)).toBe(true);
});
it.each(catalog)('preserves every field of %s', (slug, title) => {
  const json = readFileSync(folder + slug + '.json', 'utf8');
  const song = readMusic(json);
  expect(song.name).toBe(title);
  expect(readMusic(JSON.stringify(song))).toStrictEqual(JSON.parse(json));
});

import ts from 'typescript';
import type { MusicDef } from '../src/audio/musicTypes';
import { tidyKey, layerWarning, noteWarning } from '../tools/editor/music/feedback';
import { drumDefault, drumSummary, summary, groups, inactive } from '../tools/editor/music/controls';

it('gives every MusicDef key one editor and requires help for the scalar controls', () => {
  const path = 'src/audio/musicTypes.ts';
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
  const schema = source.statements.filter(ts.isInterfaceDeclaration).find((s) => s.name.text === 'MusicDef')!;
  const fields = Object.values(groups).flat();
  const outsideMix: Record<string, (keyof MusicDef)[]> = {
    project: ['name', 'pulseRate'],
    roll: ['score', 'form'],
    sequencer: ['bassline', 'drumTracks', 'beats'],
    parts: ['chords', 'sections', 'melody', 'overlays', 'sends'],
  };
  expect([...fields.map((f) => f.key), ...Object.values(outsideMix).flat()].sort()).toEqual(
    schema.members.map((m) => m.name!.getText(source)).sort(),
  );
  for (const control of fields) {
    expect(control.help).toBeTruthy();
    const property = schema.members.find((m) => m.name!.getText(source) === control.key)!;
    expect(control.fallback !== undefined, control.key).toBe(!!property.questionToken);
  }
});
it('explains when free timing or drift layers will be heard', () => {
  const score = readMusic(readFileSync(folder + 'title-landfall.json', 'utf8'));
  expect(inactive('bellGapMin', { ...score, scoreThen: 'repeat' })).toMatch(/written/);
  expect(inactive('scoreThenLayers', { ...score, scoreThen: 'repeat' })).toMatch(/drift/);
  expect(inactive('scoreThenLayers', { ...score, scoreThen: 'drift' })).toBe('');
});

it('keeps key aliases, rests and unknown words distinct', () => {
  expect(tidyKey('Am')).toBe('A minor');
  expect(tidyKey('a MINOR')).toBe('A minor');
  expect(tidyKey('eb Dorian')).toBe('Eb dorian');
  for (const text of ['Hm', 'A minor extra', 'B constructor', 'C7']) expect(tidyKey(text)).toBeNull();
  expect(noteWarning('A4 - . | G#5', true)).toBe('');
  expect(noteWarning('A4 - | bad', true)).toBe('Unknown note · bad');
  expect(layerWarning('Bass, melody drumz')).toBe('Unknown layer · drumz');
});

it('uses named beat gain only for beats the score plays and checks full kicks for ducking', () => {
  const d = readMusic(readFileSync(folder + 'title-landfall.json', 'utf8'));
  delete d.drums;
  delete d.drumTracks;
  delete d.overlays;
  d.beats = { dance: [{ sound: 'kick', steps: 'x...', level: 0.8 }] };
  d.score = [{ name: 'A', layers: 'drums', bars: [{ chord: 'D3' }] }];
  d.form = 'A';
  expect(drumDefault(d)).toBe(0);
  expect(inactive('duck', d)).toMatch(/named/);
  d.score[0].bars[0].beat = 'dance';
  expect(drumDefault(d)).toBe(1);
  expect(drumSummary(d)).toContain('100%');
  expect(inactive('duck', d)).toBe('');
  d.beats.dance[0].steps = 'o...';
  expect(inactive('duck', d)).toMatch(/full kicks/);
  expect(inactive('crash', d)).toMatch(/section/);
  d.score[0].layers += ' crash';
  expect(inactive('crash', d)).toBe('');
  expect(summary('Bass', { ...d, bass: 0, bassline: 'X...', basslineLevel: 0.5 })).toMatch(/50%/);
  expect(inactive('pulse', { ...d, overlays: { pulse: 0.1 } })).toMatch(/override/);
  expect(inactive('echoBeats', { ...d, echoSync: true, echoBeats: 2, pulseRate: 60 })).toMatch(/1.9/);
});
