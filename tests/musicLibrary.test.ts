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
import { groups, inactive } from '../tools/editor/music/controls';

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
