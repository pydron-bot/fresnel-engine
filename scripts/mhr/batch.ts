/**
 * DMS's own batch and realism runs, the same seeds, with parts of the measured body put in one after the other.
 *
 *   npx vite-node scripts/mhr/batch.ts -- <file.body> [--runs 24] [--seed 1] [--builds | --limits]
 */
import { readFileSync } from 'node:fs';
import { ARTICULATED_JOINT as J, ArticulatedHumanoid, DMS_SCENARIOS, formatDmsRealism, formatDmsSummaries, runDmsBatch, runDmsRealism } from '../../src/kits/characters/index';
import { BodyModel } from '../../examples/features/measured-body/body';
import { measure, measuresFor } from '../../examples/features/measured-body/measure';
import { MeasuredPerson, type Build } from '../../examples/features/measured-body/person';
import { TEN } from '../../examples/features/measured-body/builds';

const argv = process.argv.slice(2).filter((a) => a !== '--'), file = argv.find((a) => a.endsWith('.body'))!, option = (n: string, d: number): number => (argv.includes(`--${n}`) ? Number(argv[argv.indexOf(`--${n}`) + 1]) : d);
const model = new BodyModel(new Uint8Array(readFileSync(file)).buffer), runs = option('runs', 24), seed = option('seed', 1);
const make = (build: Build, use: { mass?: boolean; shape?: boolean }): (() => ArticulatedHumanoid) => { const p = new MeasuredPerson(model, build), m = measuresFor(p, measure(p), use); return () => new ArticulatedHumanoid(undefined, undefined, m); };
/** DMS's own bones and centers with the shape's shares of the weight and its inertia, as heavy as DMS is. */
const lean = (): (() => ArticulatedHumanoid) => {
  const p = new MeasuredPerson(model), m = measure(p), dms = new ArticulatedHumanoid(), k = dms.totalMass / m.mass, d = dms.dims.offsets;
  const offsets = Object.fromEntries(Object.entries(d).map(([b, v]) => [b, v.toArray()])) as unknown as MeasuredPerson['offsets'];
  return () => new ArticulatedHumanoid(undefined, undefined, { offsets, parts: m.parts.map((q) => ({ mass: q.mass * k, inertia: q.inertia.map((i) => i * k) as [number, number, number] })) });
};
/** The rig's joint limits on DMS's own body, where the two mean the same angle. Its numbers count from its own rest. */
const limited = (): (() => ArticulatedHumanoid) => () => {
  const rig = new ArticulatedHumanoid(), set = (joint: number, v: Partial<{ minAngle: number; maxAngle: number }>, swing?: [number, number, number, number]): void => { Object.assign(rig.joints[joint], v); if (swing) { Object.assign(rig.joints[joint].swingLimits!, { posX: swing[0], negX: swing[1], posOther: swing[2], negOther: swing[3] }); rig.joints[joint].swingMax = Math.max(...swing); } };
  for (const [hip, knee, ankle, elbow, wrist, out] of [[J.HIP_L, J.KNEE_L, J.ANKLE_L, J.ELBOW_L, J.WRIST_L, 0], [J.HIP_R, J.KNEE_R, J.ANKLE_R, J.ELBOW_R, J.WRIST_R, 1]]) {
    set(hip, { minAngle: -0.8, maxAngle: 0.8 }, out ? [1, 2.5, 0.47, 1.73] : [1, 2.5, 1.73, 0.47]);
    set(knee, { maxAngle: 2.84 });
    set(ankle, {}, [1, 1, rig.joints[ankle].swingLimits!.posOther, rig.joints[ankle].swingLimits!.negOther]);
    set(elbow, { minAngle: -2.6, maxAngle: -0.1 });
    set(wrist, { minAngle: -1.6, maxAngle: 1.6 });
  }
  return rig;
};
const average = {}, sorts: [string, (() => ArticulatedHumanoid) | undefined][] = argv.includes('--builds')
  ? TEN.map((b) => [b.name, make(b.build, { mass: true, shape: true })])
  : argv.includes('--limits') ? [['DMS with the limits of the rig', limited()]]
  : [['DMS as it is', undefined], ['only weights, DMS bones, 76.3 kg', lean()], ['bones of the shape', make(average, {})], ['bones, weights', make(average, { mass: true })], ['bones, weights, contact', make(average, { mass: true, shape: true })]];
for (const [name, body] of sorts) {
  const t = performance.now(), kg = (body?.() ?? new ArticulatedHumanoid()).totalMass;
  console.log(`\n==== ${name} (${kg.toFixed(1)} kg), ${runs} runs, seed ${seed}`);
  console.log(formatDmsSummaries(Object.keys(DMS_SCENARIOS).map((scenario) => runDmsBatch({ scenario, runs, seed, body }).summary)));
  console.log(formatDmsRealism(runDmsRealism({ runs, seed, body })).split('\n').filter((l) => /score|sway|onset|length|threshold  |duration|impact|rise time  |power/i.test(l)).join('\n'));
  console.log(`(${((performance.now() - t) / 1000).toFixed(0)} s)`);
}
