/**
 * DMS on one body, over many seeds: its batch scenes, its realism score, and what the outside help adds.
 *
 *   npx vite-node scripts/mhr/judge.ts -- <body> [--runs 200] [--seed 5001] [--tune file.json] [--json out.json]
 *
 * <body>: `dms` (as it is), `average`, `weak` (average with DMS's own strength) or a name of the ten builds, `woman`, `man` or one of the twelve (`'woman 5'`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ArticulatedHumanoid, DMS_SCENARIOS, formatDmsRealism, runDmsBatch, runDmsRealism } from '../../src/kits/characters/index';
import { BodyModel, MeasuredPerson, bodyMeasures, measureBody } from '../../src/experimental/people';
import { TEN, TWELVE } from '../../examples/features/measured-body/builds';

const argv = process.argv.slice(2).filter((a) => a !== '--'), option = (n: string): string | undefined => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const name = argv[0], runs = Number(option('runs') ?? 200), seed = Number(option('seed') ?? 5001), file = option('tune'), tune = file ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>) : undefined;
let body: (() => ArticulatedHumanoid) | undefined;
if (name !== 'dms') {
  const model = new BodyModel(new Uint8Array(readFileSync('src/experimental/people/human.body')).buffer), person = new MeasuredPerson(model, { woman: { feminine: 1 }, man: { feminine: -1 } }[name] ?? [...TEN, ...TWELVE].find((t) => t.name === name)?.build);
  const measures = bodyMeasures(person, measureBody(person), { strength: name !== 'weak' });
  body = () => new ArticulatedHumanoid(undefined, undefined, measures);
}
const rig = body?.() ?? new ArticulatedHumanoid(), scenes = Object.keys(DMS_SCENARIOS).map((scenario) => runDmsBatch({ scenario, runs, seed, body, tune }).summary), realism = runDmsRealism({ runs, seed, body, tune });
console.log(`==== ${name}${file ? ` with ${file}` : ''}: ${rig.totalMass.toFixed(1)} kg, strength ${rig.strength.toFixed(2)}, seeds ${seed} to ${seed + runs - 1}`);
console.log(scenes.map((s) => `${s.scenario} ${(s.successRate * 100).toFixed(1)}% (jitter ${s.endJitterMean.toFixed(3)}, help ${s.assistWorkMean.toFixed(0)} J)`).join('\n'));
console.log(formatDmsRealism(realism));
if (option('json')) writeFileSync(option('json')!, JSON.stringify({ name, scenes, realism }));
