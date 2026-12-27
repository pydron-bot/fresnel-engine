// Compare the pre-file release with each full JSON arena, from countdown through victory.
// The optional argument points at a checkout of the reference release.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { parseMap } from '../examples/tethered/src/sim/mapio.ts';
import { registerMap, MAPS } from '../examples/tethered/src/sim/map.ts';
import { Match, forgetMap } from '../examples/tethered/src/sim/match.ts';
import { roomCheck } from '../examples/tethered/src/client/roomProtocol.ts';

const source = pathToFileURL(resolve(process.argv[2] ?? '.', 'examples/tethered/src') + '/');
const legacy = await import(new URL('sim/map.ts', source));
const sim = await import(new URL('sim/match.ts', source));
function play(Game, id) {
  const match = new Game({ map: id, humanTeam: -1, seed: 43, difficulty: 'normal' });
  const hash = createHash('sha256');
  while (!match.world.over) {
    match.step();
    hash.update(roomCheck(match));
    for (const p of match.world.players) hash.update(JSON.stringify([p.pos, p.vel, p.health, p.ammo]));
    if (match.world.tick > 216000) throw Error(id + ' exceeded one hour');
  }
  return [match.world.tick, match.world.score, hash.digest('hex')];
}
assert.deepEqual(Object.keys(MAPS), Object.keys(legacy.MAPS));
for (const id of Object.keys(legacy.MAPS)) {
  const raw = JSON.parse(
    readFileSync(new URL('../examples/studio/arenas/maps/' + id + '.json', import.meta.url), 'utf8'),
  );
  parseMap(raw); // Built-ins retain signed zeroes that parseMap normalizes on user input.
  const file = raw;
  const before = legacy.MAPS[id]();
  const simulation = ({ look, ...map }) => map;
  assert.deepEqual(simulation(file), simulation(before));
  const expected = play(sim.Match, id);
  const restore = MAPS[id];
  try {
    registerMap(id, () => structuredClone(file));
    forgetMap(id);
    const got = play(Match, id);
    assert.deepEqual(got, expected);
    console.log(id, ...got);
  } finally {
    registerMap(id, restore);
    forgetMap(id);
  }
}
