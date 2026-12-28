/**
 * Where the numbers of `feminine` come from (`src/experimental/people/feminine.ts`): the rig's 20 body shapes are held
 * against the means of the 2012 Anthropometric Survey of U.S. Army Personnel (ANSUR II; Gordon et al. 2014, NATICK/TR-15/007),
 * 1986 women and 4082 men, each measure as a share of the height. Least squares, small numbers first.
 *
 *   npx vite-node scripts/mhr/women.ts
 */
import { readFileSync } from 'node:fs';
import { ARTICULATED_BODY as B } from '../../src/physics/articulatedBody';
import { BodyModel, MeasuredPerson, measureBody, type BodyBuild } from '../../src/experimental/people';

/** Women, men: mm. */
export const MEANS: Readonly<Record<string, readonly [women: number, men: number]>> = {
  stature: [1628.5, 1756.2], neck: [329.8, 397.6], shoulders: [450.3, 510.4], chest: [946.9, 1058.7], waist: [860.9, 940.6], buttock: [1021.2, 1019.5], hips: [353.8, 345.7], thigh: [616.1, 625.1], calf: [373.3, 392.3], biceps: [305.6, 358.1], forearm: [264.1, 310.1], wrist: [154.8, 175.9], chestDepth: [247.4, 253.8], waistDepth: [213, 237.8],
};
const model = new BodyModel(new Uint8Array(readFileSync('src/experimental/people/human.body')).buffer);

/** Length of a line drawn tight round some points. */
function round(points: [number, number][]): number {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list: [number, number][]): [number, number][] => { const h: [number, number][] = []; for (const q of list) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (q[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (q[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  const hull = [...half(p), ...half(p.reverse())];
  return hull.reduce((s, q, i) => s + Math.hypot(q[0] - hull[(i + 1) % hull.length][0], q[1] - hull[(i + 1) % hull.length][1]), 0);
}

const TRUNK = [B.PELVIS, B.SPINE, B.CHEST, B.CLAVICLE_L, B.CLAVICLE_R, B.THIGH_L, B.THIGH_R], all = Object.values(B).slice(0, 21);
export function measures(build: BodyBuild): Record<string, number> {
  const person = new MeasuredPerson(model, build), of = measureBody(person, 4), s = of.skin, f = model.faces;
  let top = 0;
  for (let i = 1; i < s.length; i += 3) top = Math.max(top, s[i]);
  // Where the surface of some parts is cut at a height.
  const cut = (y: number, parts: readonly number[]): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i < f.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = f[i + e], b = f[i + ((e + 1) % 3)], ya = s[a * 3 + 1], yb = s[b * 3 + 1];
      if ((ya - y) * (yb - y) >= 0 || !parts.includes(of.owner[a]) || !parts.includes(of.owner[b])) continue;
      const t = (y - ya) / (yb - ya);
      out.push([s[a * 3] + t * (s[b * 3] - s[a * 3]), s[a * 3 + 2] + t * (s[b * 3 + 2] - s[a * 3 + 2])]);
    }
    return out;
  };
  const span = (from: number, to: number, parts: readonly number[], of2: (p: [number, number][]) => number, most = true): number => { let r = most ? 0 : Infinity; for (let y = from; y <= to; y += 0.01) { const c = cut(y, parts); if (c.length > 5) r = most ? Math.max(r, of2(c)) : Math.min(r, of2(c)); } return r; };
  const wide = (p: [number, number][]): number => Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])), deep = (p: [number, number][]): number => Math.max(...p.map((q) => q[1])) - Math.min(...p.map((q) => q[1]));
  const j = (n: string): number => person.states[model.joint(n) * 8 + 1], mm = 1000, h = top;
  const neck = [j('c_neck'), j('c_head')], elbow = j('l_lowarm'), shoulder = j('l_uparm'), wrist = j('l_wrist');
  return Object.fromEntries(Object.entries({
    stature: top, neck: span(neck[0] + (neck[1] - neck[0]) * 0.3, neck[1], [B.NECK, B.HEAD, B.CHEST], round, false), shoulders: span(h * 0.72, h * 0.82, all, wide),
    chest: round(cut(h * 0.727, TRUNK)), waist: round(cut(h * 0.6015, TRUNK)), buttock: span(h * 0.49, h * 0.53, TRUNK, round), hips: span(h * 0.47, h * 0.53, TRUNK, wide), thigh: round(cut(h * 0.462, [B.THIGH_L])),
    calf: span(h * 0.17, h * 0.23, [B.SHIN_L], round), biceps: span(elbow + (shoulder - elbow) * 0.35, elbow + (shoulder - elbow) * 0.6, [B.UPPER_ARM_L], round), forearm: span(wrist + (elbow - wrist) * 0.55, wrist + (elbow - wrist) * 0.85, [B.LOWER_ARM_L], round),
    wrist: span(wrist + (elbow - wrist) * 0.08, wrist + (elbow - wrist) * 0.2, [B.LOWER_ARM_L, B.HAND_L], round, false), chestDepth: deep(cut(h * 0.727, TRUNK)), waistDepth: deep(cut(h * 0.6015, TRUNK)),
  }).map(([k, v]) => [k, v * mm]).concat([['kg', of.mass]]));
}

const KEYS = Object.keys(MEANS).filter((k) => k !== 'stature'), shaped = (v: readonly number[]): Record<number, number> => Object.fromEntries(v.map((x, i) => [i, x]));
const average = measures({}), share = (key: string, who: 0 | 1): number => MEANS[key][who] / MEANS.stature[who];
/** What a measure should be: the rig's average is heavier than soldiers are, so only how women and men differ counts. */
const goal = (key: string, who: 0 | 1): number => (average[key] / average.stature) * MEANS.stature[who] * ((2 * share(key, who)) / (share(key, 0) + share(key, 1)));

/** The smallest numbers whose measures come near: a few rounds, as girths are only nearly straight in them. */
function fit(who: 0 | 1, ridge: number): number[] {
  const height = MEANS.stature[who] / 1000, N = 20, want = KEYS.map((k) => goal(k, who));
  let v = new Array<number>(N).fill(0), at = measures({ height, shape: shaped(v) });
  const slopes = v.map((_, k) => { const p = [...v]; p[k] = 1; const m = measures({ height, shape: shaped(p) }); return KEYS.map((key, r) => (m[key] - at[key]) / want[r]); });
  for (let turn = 0; turn < 4; turn++) {
    const miss = KEYS.map((key, r) => (want[r] - at[key]) / want[r] + slopes.reduce((s, c, k) => s + c[r] * v[k], 0));
    const a = slopes.map((c, i) => slopes.map((d, k) => c.reduce((s, x, r) => s + x * d[r], 0) + (i === k ? ridge : 0))), b = slopes.map((c) => c.reduce((s, x, r) => s + x * miss[r], 0));
    for (let i = 0; i < N; i++) for (let r = i + 1; r < N; r++) { const m = a[r][i] / a[i][i]; for (let c = i; c < N; c++) a[r][c] -= m * a[i][c]; b[r] -= m * b[i]; }
    for (let i = N - 1; i >= 0; i--) { for (let c = i + 1; c < N; c++) b[i] -= a[i][c] * b[c]; b[i] /= a[i][i]; }
    v = b;
    at = measures({ height, shape: shaped(v) });
  }
  return v;
}

console.log('average', Object.entries(average).map(([k, x]) => `${k} ${x.toFixed(0)}`).join('  '));
for (const ridge of [0.0003, 0.001, 0.003]) {
  const women = fit(0, ridge), men = fit(1, ridge), one = women.map((x, i) => (x - men[i]) / 2);
  console.log(`---- ridge ${ridge}\nwomen [${women.map((x) => x.toFixed(2)).join(', ')}]\nmen   [${men.map((x) => x.toFixed(2)).join(', ')}]\none   [${one.map((x) => x.toFixed(2)).join(', ')}]`);
  for (const who of [0, 1] as const) { const got = measures({ height: MEANS.stature[who] / 1000, shape: shaped(one.map((x) => (who ? -x : x))) }); console.log(who ? 'men  ' : 'women', KEYS.map((k) => `${k} ${got[k].toFixed(0)}/${goal(k, who).toFixed(0)}`).join('  '), `kg ${got.kg.toFixed(1)}`); }
}
