/**
 * DMS batch runner CLI: run DMS scenarios many times with seeded variations and print success rates and
 * recovery metrics; sweep one tunable; compare with / write a baseline.
 *
 *   npm run dms:batch -- --scenario knockdown --runs 48
 *   npm run dms:batch -- --scenario knockdown,dropped,shove --runs 24 --tune my-tune.json
 *   npm run dms:batch -- --scenario knockdown --sweep getUp.centerGain=0,15,30,45
 *   npm run dms:batch -- --all --baseline docs/dms-baseline.json            # exit 1 on regressions
 *   npm run dms:batch -- --all --write-baseline docs/dms-baseline.json
 *   npm run dms:batch -- --scenario shot --failures      # list failed seeds with their last events
 *   npm run dms:batch -- --list                          # scenarios and tunable keys
 *   npm run dms:batch -- --realism                       # human-likeness score (src/physics/dmsRealism.ts)
 *   npm run dms:batch -- --realism --baseline docs/dms-realism-baseline.json   # exit 1 on realism regressions
 *
 * Options: --runs N (24), --seed S (1), --seconds T, --tune file.json (overrides from the lab's tuner export or
 * `DmsTunables.toJSON()`), --set key=value (repeatable), --json out.json (full results).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  ArticulatedHumanoid,
  compareDmsBaseline,
  compareDmsRealism,
  DMS_SCENARIOS,
  DmsSupervisor,
  dmsTuneFingerprint,
  formatDmsRealism,
  formatDmsSummaries,
  runDmsBatch,
  runDmsRealism,
  sweepDmsTunable,
  type DmsBatchResult,
  type DmsBatchSummary,
  type DmsRealismReport,
  type DmsRunResult,
} from '../src/kits/characters/index';

type Args = Record<string, string | true | string[]>;

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    const [k, inline] = eq > 0 ? [a.slice(2, eq), a.slice(eq + 1)] : [a.slice(2), undefined];
    const next = argv[i + 1];
    const v = inline ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : true);
    if (k === 'set') {
      const list = (out.set as string[] | undefined) ?? [];
      list.push(String(v));
      out.set = list;
    } else out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const str = (k: string): string | undefined => (typeof args[k] === 'string' ? (args[k] as string) : undefined);

if (args.list) {
  console.log('Scenarios:');
  for (const s of Object.values(DMS_SCENARIOS)) console.log(`  ${s.id.padEnd(10)} ${s.seconds}s  expect ${s.expected.padEnd(8)}  ${s.description}`);
  console.log('  preset:<id>  any DMS preset from DMS_PRESETS');
  const dms = new DmsSupervisor(new ArticulatedHumanoid());
  console.log('\nTunables (key  default  [min..max] unit — description):');
  for (const key of dms.tunables.keys()) {
    const sp = dms.tunables.spec(key);
    console.log(`  ${key.padEnd(34)} ${String(+dms.tunables.get(key).toFixed(4)).padStart(8)}  [${sp.min}..${sp.max}] ${sp.unit ?? ''} — ${sp.description}`);
  }
  process.exit(0);
}

const tune: Record<string, number> = {};
const tuneFile = str('tune');
if (tuneFile) {
  const raw = JSON.parse(readFileSync(tuneFile, 'utf8')) as Record<string, unknown>;
  // Accept a bare { key: value } map or the lab export's { tunables: { … } }.
  const map = (raw.tunables && typeof raw.tunables === 'object' ? raw.tunables : raw) as Record<string, unknown>;
  for (const [k, v] of Object.entries(map)) if (typeof v === 'number') tune[k] = v;
}
for (const kv of (args.set as string[] | undefined) ?? []) {
  const [k, v] = kv.split('=');
  tune[k] = Number(v);
}

// Reject unsupported flag combinations BEFORE simulation (Follow-up Sec 2).
if (args.sweep && (args['strict-zero'] || args.baseline || args['write-baseline'])) {
  console.error('Error: --sweep cannot be combined with --strict-zero, --baseline, or --write-baseline.');
  process.exit(2);
}

if (args.realism) {
  const runs = Number(str('runs') ?? 24);
  const seed = Number(str('seed') ?? 1);
  const t0 = performance.now();
  const report = runDmsRealism({ runs, seed, tune });
  if (Object.keys(tune).length) console.log(`Tunables: ${JSON.stringify(tune)}`);
  console.log(formatDmsRealism(report));
  if (report.complete === false) {
    console.log('Report status: EXPLORATORY (incomplete required metric coverage — not a passing release gate).');
  }
  console.log(`\n${runs} runs per probe (push probe ${runs * 2}) in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  const jsonOut = str('json');
  if (jsonOut) {
    writeFileSync(
      jsonOut,
      JSON.stringify(
        {
          protocolVersion: 2,
          mode: 'procedural',
          tuneFingerprint: dmsTuneFingerprint(tune),
          ...report,
        },
        null,
        1,
      ),
    );
  }
  const writeBase = str('write-baseline');
  if (writeBase) {
    writeFileSync(writeBase, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Realism baseline written to ${writeBase}`);
  }
  if (args['strict-zero']) {
    const ac = report.assistCounters;
    const violations: string[] = [];
    if (!ac) violations.push('assistCounters missing (cannot prove strict-zero)');
    else {
      if (ac.invalidRuns > 0) violations.push(`${ac.invalidRuns} probe run(s) had missing/non-finite/negative assist counters`);
      if (ac.maxRunWork > 1e-9 || ac.work > 1e-9) violations.push(`assist work total=${ac.work.toFixed(4)} J, maxRun=${ac.maxRunWork.toFixed(4)} J`);
      if (ac.maxRunImpulse > 1e-9 || ac.linearImpulse > 1e-9) violations.push(`assist linearImpulse total=${ac.linearImpulse.toFixed(4)} N·s, maxRun=${ac.maxRunImpulse.toFixed(4)} N·s`);
      if (ac.maxRunAngularImpulse > 1e-9 || ac.angularImpulse > 1e-9) violations.push(`assist angularImpulse total=${ac.angularImpulse.toFixed(4)} N·m·s, maxRun=${ac.maxRunAngularImpulse.toFixed(4)} N·m·s`);
    }
    if (violations.length) {
      console.error('\nStrict-zero realism violations:');
      for (const v of violations) console.error(`  ${v}`);
      process.exit(1);
    }
    console.log('\nStrict-zero realism check passed (0 J, 0 N·s, 0 N·m·s across every probe run).');
  }
  const base = str('baseline');
  if (base) {
    const b = JSON.parse(readFileSync(base, 'utf8')) as DmsRealismReport;
    if (b.runs !== runs || b.seed !== seed) console.warn(`Baseline was ${b.runs} runs from seed ${b.seed}; comparing anyway (exploratory unless protocols match).`);
    if (b.complete === undefined || !b.diagnostic) console.warn('Baseline predates M2b coverage fields; coverage history is incomplete.');
    const regressions = compareDmsRealism(report, b);
    if (regressions.length) {
      console.log('\nRealism regressions vs baseline:');
      for (const r of regressions) console.log(`  ${r.what}: ${r.baseline} → ${r.current}${r.detail ? ` (${r.detail})` : ''}`);
      process.exit(1);
    }
    console.log('\nNo realism regressions vs baseline.');
  }
  process.exit(0);
}

const scenarios = args.all ? Object.keys(DMS_SCENARIOS) : (str('scenario') ?? 'knockdown').split(',');
const runs = Number(str('runs') ?? 24);
const seed = Number(str('seed') ?? 1);
const seconds = str('seconds') ? Number(str('seconds')) : undefined;
const t0 = performance.now();

const sweep = str('sweep');
if (sweep) {
  const [key, list] = sweep.split('=');
  const values = list.split(',').map(Number);
  for (const scenario of scenarios) {
    const rows = sweepDmsTunable({ scenario, runs, seed, seconds, tune }, key, values);
    console.log(`\n${scenario} — sweep ${key}`);
    console.log(formatDmsSummaries(rows.map((r) => ({ ...r.summary, label: `${key}=${r.value}` }))));
  }
  console.log(`\n${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}

const summaries: DmsBatchSummary[] = [];
const full: DmsBatchResult[] = [];
const perRunByScenario: Record<string, readonly DmsRunResult[]> = {};
for (const scenario of scenarios) {
  const res = runDmsBatch({ scenario, runs, seed, seconds, tune });
  summaries.push(res.summary);
  full.push(res);
  perRunByScenario[res.summary.scenario] = res.results;
  if (args.failures) {
    const failed = res.results.filter((r) => !r.success);
    if (failed.length) {
      console.log(`\n${scenario}: ${failed.length} failed`);
      for (const r of failed) console.log(`  seed ${r.seed}: ${r.failure}`);
    }
  }
}
if (Object.keys(tune).length) console.log(`Tunables: ${JSON.stringify(tune)}`);
console.log(formatDmsSummaries(summaries));
console.log(`\n${scenarios.length} scenario(s) × ${runs} runs in ${((performance.now() - t0) / 1000).toFixed(1)} s`);

const jsonOut = str('json');
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(full, null, 1));

const writeBase = str('write-baseline');
if (writeBase) {
  writeFileSync(
    writeBase,
    `${JSON.stringify({ protocolVersion: 2, runs, seed, tuneFingerprint: dmsTuneFingerprint(tune), summaries }, null, 2)}\n`,
  );
  console.log(`Baseline written to ${writeBase}`);
}

const base = str('baseline');
if (base) {
  const b = JSON.parse(readFileSync(base, 'utf8')) as { runs: number; seed: number; summaries: DmsBatchSummary[] };
  if (b.runs !== runs || b.seed !== seed) console.warn(`Baseline was ${b.runs} runs from seed ${b.seed}; comparing anyway (exploratory unless protocols match).`);
  const regressions = compareDmsBaseline(summaries, b.summaries, {
    allowSubset: Boolean(args.subset),
    strictZero: Boolean(args['strict-zero']),
    perRunByScenario,
  });
  if (regressions.length) {
    console.log('\nRegressions vs baseline:');
    for (const r of regressions) console.log(`  ${r.scenario} ${String(r.metric)}: ${r.baseline} → ${r.current}${r.detail ? ` (${r.detail})` : ''}`);
    process.exit(1);
  }
  console.log('\nNo regressions vs baseline.');
} else if (args['strict-zero']) {
  const regressions = compareDmsBaseline(summaries, [], { allowSubset: true, strictZero: true, perRunByScenario });
  if (regressions.length) {
    console.log('\nStrict-zero assist violations:');
    for (const r of regressions) console.log(`  ${r.scenario} ${String(r.metric)}: ${r.current}${r.detail ? ` (${r.detail})` : ''}`);
    process.exit(1);
  }
  console.log('\nStrict-zero assist check passed (0 J, 0 N·s, 0 N·m·s across every run).');
}
