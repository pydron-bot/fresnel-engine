import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { publishBundle, readBundle, reviewDirector, moveDirectorGoal } from '../examples/studio/director/release';
import { readMap } from '../examples/curbside-city/workshop/roads';
import { example } from '../examples/studio/director/sample';
const street = (name = 'testlake') =>
  readFileSync('examples/public/assets/curbside/maps/' + name + '.json', 'utf8');
describe('Publishing a Director campaign', () => {
  it.each(['city', 'testlake', 'northridge', 'lowkey'])(
    'uses the gameplay reader and round trips %s with embedded audio',
    (name) => {
      const p = example(),
        map = street(name);
      p.missions[0].sound!.cues[0].voice = { name: 'sample', pcm: 'AAAAAA==' };
      const result = readBundle(publishBundle(p, map));
      expect(result.project).toEqual(p);
      expect(JSON.parse(result.streets)).toEqual(JSON.parse(map));
    },
  );
  it('rejects unknown versions, broken routes, corrupt clips and invalid maps', () => {
    const raw = JSON.parse(publishBundle(example(), street()));
    for (const patch of [{ version: 99 }, { map: {} }, { project: {} }])
      expect(() => readBundle(JSON.stringify({ ...raw, ...patch }))).toThrow();
    raw.project.missions[0].sound.cues[0].voice = { name: 'bad', pcm: '*' };
    expect(() => readBundle(JSON.stringify(raw))).toThrow();
  });
  it('identifies problems in the right editor', () => {
    const p = example(),
      map = readMap(street());
    expect(reviewDirector(p, map)).toEqual([]);
    const m = p.missions[0];
    m.story![0].choices.pop();
    m.goals[0].x = 10000;
    m.seconds = 1;
    m.sound!.cues[0].at = 100;
    expect(reviewDirector(p, map).map((a) => a.section)).toEqual(['Story', 'Sound', 'Mission', 'Mission']);
  });
  it('keeps linked goals after moves and blocks deletion until rewired', () => {
    const m = example().missions[0];
    moveDirectorGoal(m, 1, 0);
    expect(m.story![2].choices[0].start).toBe(0);
    expect(() => moveDirectorGoal(m, 0, null)).toThrow(/Story/);
  });
});

it('ships Dead Air with the current tracks and street map', () => {
  const text = readFileSync('examples/public/studio-samples/dead-air.fdirector', 'utf8');
  expect(text.trim()).toEqual(publishBundle(example(), street()));
});
