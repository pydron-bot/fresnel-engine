export const levels = ['phone', 'low', 'medium', 'high', 'ultra'] as const;
export type Tier = (typeof levels)[number];
export const metrics = ['gpu', 'cpu', 'draws', 'triangles', 'memory', 'shaders', 'compile'] as const;
export type Metric = (typeof metrics)[number];
export const captions: Record<Metric, string> = {
  gpu: 'GPU ms',
  cpu: 'CPU ms',
  draws: 'Draws',
  triangles: 'Triangles',
  memory: 'MiB',
  shaders: 'Shaders',
  compile: 'Compile ms',
};
export type Reading = Partial<Record<Metric, number>> & {
  backend?: string;
  frames?: number;
  notes?: string[];
  resolution?: string;
  picture?: string;
  same?: string;
  error?: string;
};
export type Pair = { on?: Reading; off?: Reading };
export interface Report {
  device: string;
  date: string;
  version: string;
  size: string;
  rows: Partial<Record<Tier, Pair>>;
}
export type Index = Record<string, Report['rows']>;
export function cost(p: Pair | undefined, key: Metric, share: boolean) {
  const v = p?.on?.[key],
    b = p?.off?.[key];
  if (v === undefined || !Number.isFinite(v)) return;
  if (!share) return v;
  if (
    b === undefined ||
    !Number.isFinite(b) ||
    p?.on?.backend !== p?.off?.backend ||
    p?.on?.resolution !== p?.off?.resolution
  )
    return;
  return v - b;
}
export function burden(p?: Pair) {
  const gpu = cost(p, 'gpu', true),
    cpu = cost(p, 'cpu', true);
  if (gpu === undefined && cpu === undefined) return '';
  const t = Math.max(gpu ?? 0, cpu ?? 0);
  return (
    (t < 1 ? 'Light' : t < 4 ? 'Medium' : 'Heavy') +
    (gpu === undefined ? ' (CPU)' : cpu === undefined ? ' (GPU)' : '')
  );
}
export const label = (n?: number) =>
  n === undefined ? '' : Number(n.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
export function sortCost(a: number | undefined, b: number | undefined, ascending: boolean) {
  if (a === undefined || b === undefined) return +(a === undefined) - +(b === undefined);
  return ascending ? a - b : b - a;
}
export function flags(samples: number[], hidden: boolean) {
  const notes: string[] = [];
  if (hidden) notes.push('Tab hidden during test');
  const n = Math.floor(samples.length / 3);
  if (n >= 3) {
    const median = (a: number[]) => a.sort((a, b) => a - b)[Math.floor(a.length / 2)];
    if (median(samples.slice(-n)) > 1.35 * median(samples.slice(0, n)))
      notes.push('Sustained slowdown · possible throttling');
  }
  return notes;
}
// Each baseline belongs to a particular tier. "Off" is never a single global baseline.
export const offSwitch: Record<string, string> = {
  'open-water': 'water=plain',
  grass: 'grass=0',
  fur: 'coatOn=0',
  'fire-volume': 'auto=none',
  'clustered-lighting': 'lightsOn=0',
  'living-sound': 'after=0',
  'listening-mix': 'after=0',
  'street-minds': 'after=0',
};
export function runQuery(slug: string, tier: string, off: boolean, mode: 'photo' | 'test') {
  const q = new URLSearchParams(off ? offSwitch[slug] : '');
  q.set('tier', tier);
  q.set('qualityRun', mode);
  q.set('seed', '17');
  return q;
}
