/**
 * Pure evaluation parameter mapping, strict-zero gating, assistance/coverage
 * summarization, and outcome formatting helpers for DMS Workbench.
 *
 * Mirrors the contracts in `scripts/dms-batch.ts` without importing `dist/` or
 * starting any server so both runtime workers and unit tests can share it.
 */

export const ZERO_ASSIST_EPS = 1e-9;

/**
 * Parse an optional scenario selection (array or comma-separated string) into
 * unique trimmed scenario ids. Returns `null` when no selection was provided
 * (meaning "all scenarios", matching `scripts/dms-batch.ts --all`).
 */
export function parseScenarioSelection(input) {
  if (input === undefined || input === null) return null;
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : null;
  if (rawList === null) return null;
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const id = String(item ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > 0 ? out : null;
}

/**
 * Normalize a tunable override object from either `{ tunables: { ... } }` or a
 * bare `{ key: number }` map. Returns `undefined` when empty/absent.
 */
export function normalizeTuneMap(tune) {
  if (!tune || typeof tune !== 'object' || Array.isArray(tune)) return undefined;
  const src = tune.tunables && typeof tune.tunables === 'object' && !Array.isArray(tune.tunables)
    ? tune.tunables
    : tune;
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function toFiniteInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function toOptionalPositiveNumber(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function toBooleanFlag(a, b) {
  if (typeof a === 'boolean') return a;
  if (typeof b === 'boolean') return b;
  return false;
}

/**
 * Normalize HTTP request payloads for `/api/eval/batch` and `/api/eval/realism`,
 * keeping backward compatibility with existing fields while adding CLI-parity
 * options (`strictZero`, `allowSubset`, `seconds`, optional `scenarios`, `seed`, `runs`).
 */
export function normalizeEvalParams(body = {}, kind = 'batch') {
  const safeBody = body && typeof body === 'object' ? body : {};
  const strictZero = toBooleanFlag(safeBody.strictZero, safeBody['strict-zero']);
  const allowSubset = toBooleanFlag(safeBody.allowSubset, safeBody.subset);
  const defaultRuns = kind === 'realism' ? 24 : 16;
  const runs = toFiniteInt(safeBody.runs, defaultRuns, 1, 96);
  const seed = toFiniteInt(safeBody.seed, 1, -2147483647, 2147483647);
  const tune = normalizeTuneMap(safeBody.tune);

  if (kind === 'realism') {
    return {
      runs,
      seed,
      strictZero,
      tune,
    };
  }

  return {
    scenarios: parseScenarioSelection(safeBody.scenarios),
    runs,
    seed,
    seconds: toOptionalPositiveNumber(safeBody.seconds),
    strictZero,
    allowSubset,
    tune,
  };
}

/**
 * Safely extract `DmsBatchSummary[]` from either a baseline wrapper object
 * (`{ protocolVersion, runs, seed, summaries }`) or a bare summaries array.
 */
export function unwrapBaselineSummaries(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray(raw.summaries)) return raw.summaries;
  return null;
}

/**
 * Check strict-zero realism assist counters (mirrors `scripts/dms-batch.ts`).
 */
export function checkRealismStrictZero(assistCounters) {
  const violations = [];
  if (!assistCounters || typeof assistCounters !== 'object') {
    violations.push('assistCounters missing (cannot prove strict-zero)');
    return { passed: false, violations };
  }
  const ac = assistCounters;
  if (typeof ac.invalidRuns !== 'number' || !Number.isFinite(ac.invalidRuns) || ac.invalidRuns > 0) {
    violations.push(`${String(ac.invalidRuns)} probe run(s) had missing/non-finite/negative assist counters`);
  }
  const check = (total, maxRun, label, unit) => {
    if (
      typeof total !== 'number' || !Number.isFinite(total) || total < 0 ||
      typeof maxRun !== 'number' || !Number.isFinite(maxRun) || maxRun < 0
    ) {
      violations.push(`assist ${label} missing/non-finite/negative (${unit})`);
      return;
    }
    if (maxRun > ZERO_ASSIST_EPS || total > ZERO_ASSIST_EPS) {
      violations.push(`assist ${label} total=${total.toFixed(4)} ${unit}, maxRun=${maxRun.toFixed(4)} ${unit}`);
    }
  };
  check(ac.work, ac.maxRunWork, 'work', 'J');
  check(ac.linearImpulse, ac.maxRunImpulse, 'linearImpulse', 'N·s');
  check(ac.angularImpulse, ac.maxRunAngularImpulse, 'angularImpulse', 'N·m·s');
  return { passed: violations.length === 0, violations };
}

/**
 * Aggregate assistance metrics across batch summaries and optional per-run results.
 */
export function summarizeBatchAssistance(summaries = [], perRunByScenario = {}) {
  let workSum = 0;
  let impulseSum = 0;
  let angularImpulseSum = 0;
  let maxRunWork = 0;
  let maxRunImpulse = 0;
  let maxRunAngularImpulse = 0;
  let invalidRuns = 0;
  let totalRuns = 0;

  for (const s of summaries) {
    const scenarioRuns = perRunByScenario?.[s.scenario];
    if (Array.isArray(scenarioRuns) && scenarioRuns.length > 0) {
      for (const r of scenarioRuns) {
        totalRuns++;
        const w = r?.assistWork;
        const imp = r?.assistImpulse;
        const ang = r?.assistAngularImpulse;
        if (
          typeof w !== 'number' || !Number.isFinite(w) || w < 0 ||
          typeof imp !== 'number' || !Number.isFinite(imp) || imp < 0 ||
          typeof ang !== 'number' || !Number.isFinite(ang) || ang < 0
        ) {
          invalidRuns++;
          continue;
        }
        workSum += w;
        impulseSum += imp;
        angularImpulseSum += ang;
        if (w > maxRunWork) maxRunWork = w;
        if (imp > maxRunImpulse) maxRunImpulse = imp;
        if (ang > maxRunAngularImpulse) maxRunAngularImpulse = ang;
      }
    } else {
      const n = typeof s?.runs === 'number' && s.runs > 0 ? s.runs : 0;
      const w = s?.assistWorkMean;
      const imp = s?.assistImpulseMean;
      const ang = s?.assistAngularImpulseMean;
      totalRuns += n;
      if (
        typeof w !== 'number' || !Number.isFinite(w) || w < 0 ||
        typeof imp !== 'number' || !Number.isFinite(imp) || imp < 0 ||
        typeof ang !== 'number' || !Number.isFinite(ang) || ang < 0
      ) {
        invalidRuns += Math.max(1, n);
        continue;
      }
      workSum += w * n;
      impulseSum += imp * n;
      angularImpulseSum += ang * n;
      if (w > maxRunWork) maxRunWork = w;
      if (imp > maxRunImpulse) maxRunImpulse = imp;
      if (ang > maxRunAngularImpulse) maxRunAngularImpulse = ang;
    }
  }

  return {
    totalRuns,
    invalidRuns,
    workMean: totalRuns > 0 ? workSum / totalRuns : 0,
    linearImpulseMean: totalRuns > 0 ? impulseSum / totalRuns : 0,
    angularImpulseMean: totalRuns > 0 ? angularImpulseSum / totalRuns : 0,
    workTotal: workSum,
    linearImpulseTotal: impulseSum,
    angularImpulseTotal: angularImpulseSum,
    maxRunWork,
    maxRunImpulse,
    maxRunAngularImpulse,
  };
}

/**
 * Summarize realism metric coverage from a `DmsRealismReport`.
 */
export function summarizeRealismCoverage(report) {
  const diag = report?.diagnostic;
  const metrics = Array.isArray(report?.metrics) ? report.metrics : [];
  const required = metrics.filter((m) => m.range !== null);
  const missingFromMetrics = required
    .filter((m) => m.status === 'insufficient_samples' || m.status === 'inapplicable')
    .map((m) => m.id);
  const missingMetrics = Array.isArray(diag?.missingMetrics)
    ? diag.missingMetrics
    : missingFromMetrics;
  const requiredMetrics = typeof diag?.requiredMetrics === 'number'
    ? diag.requiredMetrics
    : required.length;
  const coveredMetrics = typeof diag?.coveredMetrics === 'number'
    ? diag.coveredMetrics
    : Math.max(0, requiredMetrics - missingMetrics.length);
  const complete = report?.complete === false
    ? false
    : report?.complete === true
      ? missingMetrics.length === 0
      : missingMetrics.length === 0 && requiredMetrics > 0;

  return {
    complete,
    coveredMetrics,
    requiredMetrics,
    missingMetrics,
    label: complete ? 'complete' : 'exploratory',
  };
}

/**
 * Format a regression object from `compareDmsBaseline` or `compareDmsRealism`
 * (or a plain string) into a readable single-line message.
 */
export function formatRegressionItem(r) {
  if (typeof r === 'string') return r;
  if (!r || typeof r !== 'object') return String(r);
  const detail = r.detail ? ` (${r.detail})` : '';
  if ('scenario' in r) {
    const base = r.baseline === null || r.baseline === undefined ? '—' : r.baseline;
    const cur = r.current === null || r.current === undefined ? '—' : r.current;
    return `${r.scenario} ${String(r.metric)}: ${base} → ${cur}${detail}`;
  }
  const base = r.baseline === null || r.baseline === undefined ? '—' : r.baseline;
  const cur = r.current === null || r.current === undefined ? '—' : r.current;
  return `${String(r.what)}: ${base} → ${cur}${detail}`;
}

/**
 * Compute authoritative batch evaluation outcome (`passed` | `failed`) matching
 * CLI exit-code semantics.
 */
/** @param {{summaries?: object[], regressions?: object[], unknownScenarios?: string[], strictZero?: boolean, baselineError?: string | null}} input */
export function evaluateBatchOutcome({
  summaries = [],
  regressions = [],
  unknownScenarios = [],
  strictZero = false,
  baselineError = null,
}) {
  const reasons = [];
  if (Array.isArray(unknownScenarios) && unknownScenarios.length > 0) {
    reasons.push(`Unknown scenario(s): ${unknownScenarios.join(', ')}`);
  }
  if (!summaries || summaries.length === 0) {
    reasons.push('No valid scenarios executed');
  }
  const strictZeroViolations = [];
  if (strictZero) {
    for (const r of regressions) {
      if (
        r &&
        typeof r === 'object' &&
        (r.metric === 'invalidCounter' ||
          (r.detail && String(r.detail).includes('strictZero')))
      ) {
        strictZeroViolations.push(formatRegressionItem(r));
      }
    }
    if (strictZeroViolations.length > 0) {
      reasons.push(`Strict-zero assist violation(s): ${strictZeroViolations.length}`);
    }
  }
  if (baselineError) {
    reasons.push(`Baseline error: ${baselineError}`);
  }
  const otherRegressions = regressions.filter((r) => {
    if (!r || typeof r !== 'object') return true;
    if (strictZero && (r.metric === 'invalidCounter' || (r.detail && String(r.detail).includes('strictZero')))) {
      return false;
    }
    return true;
  });
  if (otherRegressions.length > 0) {
    reasons.push(`Regression(s) vs baseline: ${otherRegressions.length}`);
  }
  const passed = reasons.length === 0;
  return {
    status: passed ? 'passed' : 'failed',
    passed,
    reasons,
    strictZeroViolations,
  };
}

/**
 * Compute authoritative realism evaluation outcome (`passed` | `failed` | `exploratory`)
 * matching `scripts/dms-batch.ts --realism` semantics.
 */
export function evaluateRealismOutcome({
  report,
  regressions = [],
  strictZero = false,
  baselineError = null,
}) {
  const coverage = summarizeRealismCoverage(report);
  const reasons = [];
  let strictZeroViolations = [];

  if (!report || typeof report !== 'object') {
    return {
      status: 'failed',
      passed: false,
      reasons: ['Realism report missing'],
      strictZeroViolations: [],
      coverage,
    };
  }

  if (strictZero) {
    const check = checkRealismStrictZero(report.assistCounters);
    strictZeroViolations = check.violations;
    if (!check.passed) {
      reasons.push(`Strict-zero realism violation(s): ${check.violations.length}`);
    }
  }
  if (baselineError) {
    reasons.push(`Baseline error: ${baselineError}`);
  }
  if (Array.isArray(regressions) && regressions.length > 0) {
    reasons.push(`Realism regression(s) vs baseline: ${regressions.length}`);
  }

  if (reasons.length > 0) {
    return {
      status: 'failed',
      passed: false,
      reasons,
      strictZeroViolations,
      coverage,
    };
  }
  if (!coverage.complete) {
    return {
      status: 'exploratory',
      passed: false,
      reasons: [`Incomplete required metric coverage (${coverage.coveredMetrics}/${coverage.requiredMetrics})`],
      strictZeroViolations,
      coverage,
    };
  }
  return {
    status: 'passed',
    passed: true,
    reasons: [],
    strictZeroViolations,
    coverage,
  };
}
