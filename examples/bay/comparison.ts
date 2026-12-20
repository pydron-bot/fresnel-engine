import type { FrameWorkReport } from '../../src/experimental/frameWindow';
import { summarizeFrames } from '../../src/core/frameStats';
import { ENGINE_VERSION } from '../../src/version';

export const warmup = 90;
export const sampleCount = 600;
export function comparisonRecord(
  backend: string,
  tier: string,
  width: number,
  height: number,
  intervals: readonly number[],
  route: 'quay' | 'wet' | 'dry' = 'quay',
  work?: FrameWorkReport,
) {
  if (intervals.length !== sampleCount || intervals.some((t) => !Number.isFinite(t) || t <= 0))
    throw Error('Incomplete Bay comparison');
  return {
    version: ENGINE_VERSION,
    route: route + '-v1',
    work,
    backend,
    tier,
    width,
    height,
    warmup,
    ...summarizeFrames(intervals),
  };
}
type Result = ReturnType<typeof comparisonRecord>;
export function resultLabel(r: Result) {
  const p95 = (ms: number | null) =>
    typeof ms === 'number' && Number.isFinite(ms) ? ms.toFixed(1) + ' ms' : 'N/A';
  const work = r.work;
  const details =
    work && Number.isFinite(work.worstWindowFps)
      ? ' · CPU ' +
        p95(work.cpuP95) +
        ' · GPU ' +
        p95(work.gpuP95) +
        ' (p95) · ' +
        work.hitches +
        ' over 50 ms · slowest 60 frames ' +
        work.worstWindowFps.toFixed(1) +
        ' FPS'
      : '';
  return (
    (r.route === 'quay-v1' ? 'Flight' : r.route === 'dry-v1' ? 'Dry' : 'Wet') +
    ' · ' +
    r.tier +
    ' · ' +
    r.backend +
    ' · ' +
    r.width +
    ' × ' +
    r.height +
    ' · ' +
    r.avgFps.toFixed(1) +
    ' FPS · ' +
    r.p95.toFixed(1) +
    ' ms p95' +
    details
  );
}
const key = 'fresnel.bay.quay-v1';
export function showComparison(list: HTMLElement, result?: Result) {
  let entries: Result[] = [];
  try {
    const all = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(all))
      entries = all
        .filter(
          (r) =>
            r?.version === ENGINE_VERSION &&
            ['quay-v1', 'dry-v1', 'wet-v1'].includes(r.route) &&
            Number.isFinite(r.avgFps) &&
            Number.isFinite(r.p95),
        )
        .slice(0, 4);
  } catch {
    /* The current run can still be exported with storage disabled. */
  }
  if (result) {
    entries = [result, ...entries].slice(0, 4);
    try {
      localStorage.setItem(key, JSON.stringify(entries));
    } catch {
      /* Local storage is optional. */
    }
  }
  list.replaceChildren();
  for (const entry of entries) {
    const row = document.createElement('li');
    row.textContent = resultLabel(entry);
    list.append(row);
  }
}
