/**
 * The poses DMS really reaches, as the numbers MHR's corrections look at: what scripts/mhr/convert.py chooses them by.
 *
 *   npx vite-node scripts/mhr/poses.ts -- <plain.body> <features.bin> [--seed 1]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { ArticulatedHumanoid, DMS_PRESETS, DMS_SCENARIOS, DmsSupervisor, getDmsScenario, seededRandom } from '../../src/kits/characters/index';
import { BodyModel, feature } from '../../examples/features/measured-body/body';
import { MeasuredPerson } from '../../examples/features/measured-body/person';

const argv = process.argv.slice(2).filter((a) => a !== '--'), [file, out] = argv, seed = argv.includes('--seed') ? Number(argv[argv.indexOf('--seed') + 1]) : 1;
const person = new MeasuredPerson(new BodyModel(new Uint8Array(readFileSync(file)).buffer)), at = new Float64Array(84), rows: Float32Array[] = [], v = new THREE.Vector3(), q = new THREE.Quaternion();
const ids = [...Object.keys(DMS_SCENARIOS), ...DMS_PRESETS.filter((p) => p.engine === 'dms').map((p) => `preset:${p.id}`)];
for (const id of ids) for (let run = 0; run < (id.startsWith('preset') ? 1 : 6); run++) {
  const sc = getDmsScenario(id), env = sc.env?.() ?? { heightAt: () => 0 }, rig = new ArticulatedHumanoid(undefined, undefined, { offsets: person.offsets, parts: Array.from({ length: 21 }, () => ({})) });
  rig.resetStanding();
  const dms = new DmsSupervisor(rig, sc.config), each = sc.setup({ rig, dms, env, rand: seededRandom((seed + run) * 2654435761) });
  for (let f = 0; f < Math.min(12, sc.seconds) * 60; f++) {
    each?.(f);
    dms.step(1 / 60, env);
    if (f % 12) continue;
    for (let b = 0; b < 21; b++) { rig.getInterpolatedTransform(b, 1, v, q); q.toArray(at, b * 4); }
    person.pose(at, 0, 1, 0);
    rows.push(Float32Array.from({ length: 750 }, (_, i) => feature(person.turns, i)));
  }
}
const all = new Float32Array(rows.length * 750);
rows.forEach((r, i) => all.set(r, i * 750));
if (all.some((x) => !Number.isFinite(x))) throw new Error('a pose is not a number');
writeFileSync(out, all);
console.log(`${rows.length} poses from ${ids.length} scenes`);
