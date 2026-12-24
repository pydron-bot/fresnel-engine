import { describe, expect, it } from 'vitest';
import { readMusic, validateMusic } from '../src/experimental/sceneMusic';
import { SceneHistory, decodeScene, encodeScene } from '../src/experimental/scene';
import { exportProject, importProject } from '../src/experimental/project';
import { worldFromScene, sceneFromTile, encodeTile, decodeTile } from '../src/experimental/worldTiles';
import { scoreBars } from '../src/audio/musicEngine';
import { song } from '../src/audio/songSheet';
import { EXO_MUSIC_PRESETS } from '../examples/exogenesis/musicPresets';
import { barSeconds, formSections, starterScore } from '../tools/editor/music/score-editor';
import ferry from '../tools/editor/music/night-ferry.json';

const music = readMusic(JSON.stringify(ferry));
describe('Fresnel Studio music', () => {
  it('keeps the score editor and scheduler in agreement', () => {
    expect(formSections(music)).toEqual([0, 0, 1, 0]);
    expect(scoreBars(music)?.map((b) => b.section)).toEqual([0, 0, 0, 0, 1, 1, 0, 0]);
    expect(barSeconds(music)).toBe(2.5);
  });
  it.each(Object.keys(EXO_MUSIC_PRESETS))('round trips Exo Genesis %s', (id) => {
    const track = EXO_MUSIC_PRESETS[id];
    expect(readMusic(JSON.stringify(track))).toEqual(track);
    if (!track.score) {
      const score = starterScore(track);
      expect(score[0].bars[0].chord).toBe(track.chords![0].notes);
      validateMusic({ ...track, score, form: 'A' });
    }
  });
  it('round trips a piece written for a band, and refuses one that names what it has not got', () => {
    const track = song({
      id: 'b', title: 'Band', key: 'A minor', bpm: 100,
      play: { basslineTone: 'slap', basslineLevel: 0.8, comp: 0.5, compTone: 'clav', lead: 0.5, leadTone: 'sax', counter: 0.3, counterTone: 'banjo', duck: 0.3, sends: { comp: [0.1, 0.4] }, overlays: { drive: 'a', ostinato: '1..2', ostinatoTone: 'bowed' } },
      beats: { a: 'punch x...x... .9, conga ..x...x. .3 @-0.3' },
      parts: { a: { chords: 'Am | F', bass: '1...5...1...5...', comp: 'x..o....x..o....', lead: '1 - 3 - 5 - - -', beat: 'a' } },
      form: 'a a',
    });
    expect(readMusic(JSON.stringify(track))).toEqual(track);
    for (const bad of [{ beats: {} }, { overlays: { drive: 'z' } }, { compTone: 'kazoo' }, { sends: { nothing: [0, 0] } }, { key: 'H minor' }, { duck: 'x' }]) {
      expect(() => validateMusic({ ...track, ...bad })).toThrow(/Invalid music/);
    }
  });
  it('preserves music through scene history, project export and a world tile round trip', () => {
    const h = new SceneHistory({ version: 1, nodes: [] });
    h.edit((d) => {
      d.music = music;
    });
    h.undo();
    expect(h.read()).not.toHaveProperty('music');
    h.redo();
    const { scene } = importProject(exportProject({ scene: h.read(), models: new Map() }));
    expect(scene.music).toEqual(music);
    expect(sceneFromTile(decodeTile(encodeTile(worldFromScene(scene).tiles[0]))).music).toEqual(music);
    expect(encodeScene({ version: 1, nodes: [] })).toBe('{"version":1,"nodes":[]}');
  });
  it.each([
    { pulseRate: 1e30 },
    { score: [null] },
    { leadStep: 'unknown' },
    { form: 'A Missing' },
    { drumTracks: [{ sound: 'not-a-drum', steps: 'x', level: 1 }] },
    { score: [{ name: 'A', bars: Array(65).fill({}) }] },
    { score: [{ name: 'A', bars: [{ chord: 42 }] }] },
    {
      score: [
        { name: 'A', bars: [{}] },
        { name: 'a', bars: [{}] },
      ],
    },
    { pad: [] },
    { bassline: 'x'.repeat(300) },
    { form: 'A '.repeat(129) },
    { score: [], chords: [] },
  ])('rejects malformed or oversized music in both entry points %#', (patch) => {
    const bad = { ...music, ...patch };
    expect(() => readMusic(JSON.stringify(bad))).toThrow(/Invalid music/);
    expect(() => decodeScene(JSON.stringify({ version: 1, nodes: [], music: bad }))).toThrow(/Invalid music/);
  });
});
