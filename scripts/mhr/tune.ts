/**
 * Looks for settings of DMS that suit a measured body: a random walk that keeps what is better, on seeds of its own.
 * Judge what it finds with judge.ts on others.
 *
 *   npx vite-node scripts/mhr/tune.ts -- <out.json> [--walk 1] [--minutes 30] [--runs 40] [--seed 2001] [--from file.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ArticulatedHumanoid, DMS_SCENARIOS, DmsSupervisor, runDmsBatch, runDmsRealism, seededRandom } from '../../src/kits/characters/index';
import { BodyModel, MeasuredPerson, bodyMeasures, measureBody } from '../../src/experimental/people';

const argv = process.argv.slice(2).filter((a) => a !== '--'), option = (n: string, d: number): number => (argv.includes(`--${n}`) ? Number(argv[argv.indexOf(`--${n}`) + 1]) : d), text = (n: string): string | undefined => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const out = argv[0], runs = option('runs', 40), seed = option('seed', 2001), rand = seededRandom(option('walk', 1) * 7919), until = Date.now() + option('minutes', 30) * 60000;
const person = new MeasuredPerson(new BodyModel(new Uint8Array(readFileSync('src/experimental/people/human.body')).buffer)), measures = bodyMeasures(person, measureBody(person));
const body = (): ArticulatedHumanoid => new ArticulatedHumanoid(undefined, undefined, measures);

/** What may change: how it balances and steps, how it gets up, how it falls. Not the outside help, nor how late it senses. */
const KEYS = [
  'balance.leanPitch', 'balance.stepTriggerDist', 'balance.recoverDist', 'balance.cdSagittal', 'balance.cvSagittal', 'balance.cdCoronal', 'balance.cvCoronal', 'balance.liftDuration', 'balance.apaDuration', 'balance.maxPlantDuration',
  'balance.fallUprightDot', 'balance.fallPelvisHeight', 'balance.maxStumbleSteps', 'balance.quietSettleTime', 'balance.recoverHoldTime',
  'getUp.pushUpTime', 'getUp.rollMaxTime', 'getUp.liftStiffness', 'getUp.handoverSpeed', 'getUp.pushUpHeight',
  'catchFall.torsoTone', 'catchFall.armTone', 'catchFall.legTone', 'smartFall.braceLead', 'smartFall.settleTone',
];
const specs = new DmsSupervisor(new ArticulatedHumanoid()).tunables;

/** 0 is all a person does; each metric counts by how far out of its range it is, a failed scene more. */
function cost(tune: Record<string, number>): { cost: number; note: string } {
  const r = runDmsRealism({ runs, seed, body, tune });
  let sum = 0;
  const off: string[] = [];
  for (const m of r.metrics) if (m.range) {
    const far = m.value === null ? 1 : Math.abs(m.distanceToRange ?? 0) / (m.range[1] - m.range[0]);
    // Lowering the outside help is worth something, but it can't be brought into range by settings.
    sum += m.id === 'assistPower' ? far * 0.1 : Math.min(1.5, far) + (m.inRange ? 0 : 0.25);
    if (!m.inRange) off.push(`${m.id} ${m.value?.toFixed(2)}`);
  }
  const done = Object.keys(DMS_SCENARIOS).map((scenario) => runDmsBatch({ scenario, runs, seed, body, tune }).summary);
  for (const s of done) sum += (1 - s.successRate) * 12 + s.endJitterMean * 1.5;
  return { cost: sum, note: `${done.map((s) => (s.successRate * 100).toFixed(0)).join('/')} ${(r.score * 100).toFixed(0)}% off: ${off.join(', ')}` };
}

let best: Record<string, number> = text('from') ? (JSON.parse(readFileSync(text('from')!, 'utf8')) as Record<string, number>) : {}, now = cost(best), size = 0.12;
console.log(`start ${now.cost.toFixed(3)} ${now.note}`);
for (let i = 1; Date.now() < until; i++) {
  const next = { ...best };
  for (let k = 0; k < 1 + Math.floor(rand() * 4); k++) {
    const key = KEYS[Math.floor(rand() * KEYS.length)], s = specs.spec(key), was = next[key] ?? specs.get(key);
    next[key] = +Math.min(s.max, Math.max(s.min, was + (rand() + rand() + rand() - 1.5) * 2 * size * (s.max - s.min))).toFixed(4);
  }
  const c = cost(next);
  if (c.cost < now.cost) {
    best = next;
    now = c;
    size = Math.min(0.2, size * 1.2);
    writeFileSync(out, JSON.stringify(best, null, 1));
    console.log(`${i}: ${c.cost.toFixed(3)} ${c.note}`);
  } else size = Math.max(0.03, size * 0.97);
}
