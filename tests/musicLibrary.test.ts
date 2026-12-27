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
