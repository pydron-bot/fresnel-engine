/**
 * Triangles over a flat face with any outline, holes included. X and Y are where each point lies across the face.
 * After three-pinata's way of closing a cut (`solid.ts` has the notice), with ears cut off instead of a Delaunay
 * triangulation: the outline's own edges must all stay, or the piece is not closed.
 */

import type { Steps } from '../../core/steps';

/** The edges of outlines: from each point to the next one or ones. */
export type Next = Map<number, number[]>;

export function along(next: Next, from: number, to: number): void {
  const on = next.get(from);
  if (on) on.push(to);
  else next.set(from, [to]);
}

type Across = Float64Array;

/** The edges as closed outlines. Where two of them touch in a point, each keeps to its own side (the sharpest left turn). */
export function outlines(next: Next, X: Across, Y: Across): number[][] {
  const all: number[][] = [];
  for (const [start, ways] of next) {
    while (ways.length) {
      const loop = [start];
      let from = start, to = ways.pop()!;
      while (to !== start) {
        loop.push(to);
        const on = next.get(to);
        // (An open mesh: the outline ends here.)
        if (!on?.length) break;
        let best = on.length - 1;
        if (on.length > 1) {
          const back = Math.atan2(Y[from] - Y[to], X[from] - X[to]);
          const turn = (b: number): number => (back - Math.atan2(Y[b] - Y[to], X[b] - X[to]) + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
          for (let i = 0; i < on.length; i++) if (turn(on[i]) < turn(on[best])) best = i;
        }
        from = to;
        to = on.splice(best, 1)[0];
      }
      if (to === start && loop.length > 2) all.push(loop);
    }
  }
  return all;
}

const area = (loop: readonly number[], X: Across, Y: Across): number => loop.reduce((sum, a, i) => { const b = loop[(i + 1) % loop.length]; return sum + X[a] * Y[b] - X[b] * Y[a]; }, 0) / 2;
const turn = (a: number, b: number, c: number, X: Across, Y: Across): number => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);

function within(x: number, y: number, loop: readonly number[], X: Across, Y: Across): boolean {
  let is = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (Y[a] > y !== Y[b] > y && x < ((X[b] - X[a]) * (y - Y[a])) / (Y[b] - Y[a]) + X[a]) is = !is;
  }
  return is;
}

/** Triangles, three points each, over all outlines: those that run clockwise are holes in the one round them. */
export function* fill(loops: readonly number[][], X: Across, Y: Across): Steps<number[]> {
  const outer = loops.filter((l) => area(l, X, Y) >= 0).map((loop) => ({ loop, size: area(loop, X, Y), holes: [] as number[][] })).sort((a, b) => a.size - b.size);
  for (const hole of loops) {
    if (area(hole, X, Y) >= 0) continue;
    const x = (X[hole[0]] + X[hole[1]]) / 2, y = (Y[hole[0]] + Y[hole[1]]) / 2;
    outer.find((o) => within(x, y, o.loop, X, Y))?.holes.push(hole);
  }
  const out: number[] = [];
  for (const { loop, holes } of outer) yield* ears(holes.length ? yield* bridged(loop, holes, X, Y) : loop.slice(), out, X, Y);
  return out;
}

/** One outline through all of them: from each hole's rightmost point across to the nearest that can be seen from it, and back. */
function* bridged(loop: readonly number[], holes: number[][], X: Across, Y: Across): Steps<number[]> {
  let all = loop.slice();
  const right = (h: number[]): number => h.reduce((best, p, i) => (X[p] > X[h[best]] ? i : best), 0);
  const waiting = holes.map((h) => ({ h, at: right(h) })).sort((a, b) => X[b.h[b.at]] - X[a.h[a.at]]);
  for (const [i, { h, at }] of waiting.entries()) {
    const m = h[at], blocks = [all, ...waiting.slice(i).map((w) => w.h)];
    const near = all.map((p, k) => ({ p, k, far: (X[p] - X[m]) ** 2 + (Y[p] - Y[m]) ** 2 })).sort((a, b) => a.far - b.far);
    const opens = ({ p, k }: { p: number; k: number }): boolean => {
      const a = all[(k + all.length - 1) % all.length], b = all[(k + 1) % all.length];
      // Into the face from p, and through no edge on the way.
      const into = turn(a, p, b, X, Y) >= 0 ? turn(a, p, m, X, Y) > 0 && turn(p, b, m, X, Y) > 0 : !(turn(p, a, m, X, Y) >= 0 && turn(b, p, m, X, Y) >= 0);
      return into && blocks.every((o) => o.every((c, j) => { const e = o[(j + 1) % o.length]; return !crosses(m, p, c, e, X, Y); }));
    };
    const { k } = near.find(opens) ?? near[0];
    all = [...all.slice(0, k + 1), ...h.slice(at), ...h.slice(0, at + 1), ...all.slice(k)];
    if (all.length * holes.length > LOOKS) yield 'a hole joined';
  }
  return all;
}

function crosses(a: number, b: number, c: number, d: number, X: Across, Y: Across): boolean {
  if (a === c || a === d || b === c || b === d) return false;
  return turn(a, b, c, X, Y) * turn(a, b, d, X, Y) <= 0 && turn(c, d, a, X, Y) * turn(c, d, b, X, Y) <= 0;
}

/** Points looked at in one step. */
const LOOKS = 20000;

/**
 * Cuts one corner after the other off the outline, the roundest first: slivers make poor light and poor cuts. Every point
 * of it is used, also one in a straight line: the neighbours have it too.
 */
function* ears(loop: number[], out: number[], X: Across, Y: Across): Steps<void> {
  const n = loop.length, near = 1e-9 * loop.reduce((most, p) => Math.max(most, Math.abs(X[p] - X[loop[0]]), Math.abs(Y[p] - Y[loop[0]])), 0), prev = new Int32Array(n), next = new Int32Array(n), round = new Float64Array(n);
  for (let i = 0; i < n; i++) prev[i] = (i + n - 1) % n, next[i] = (i + 1) % n;
  /** In the same place: two points there are where the mesh has a corner in the plane itself, and neither is in the way of the other. */
  const same = (p: number, q: number): boolean => Math.abs(X[p] - X[q]) <= near && Math.abs(Y[p] - Y[q]) <= near;
  let looks = 0;
  function* pause(): Steps<void> {
    looks = 0;
    yield 'a face';
  }
  /** How round the corner is that would come off at i; -1 where none can. */
  const look = (i: number): number => {
    const a = loop[prev[i]], b = loop[i], c = loop[next[i]], t = turn(a, b, c, X, Y);
    looks++;
    if (t <= 0) return -1;
    looks += n;
    for (let j = next[next[i]]; j !== prev[i]; j = next[j]) {
      const q = loop[j];
      if (q !== a && q !== b && q !== c && turn(a, b, q, X, Y) >= 0 && turn(b, c, q, X, Y) >= 0 && turn(c, a, q, X, Y) >= 0 && !same(q, a) && !same(q, b) && !same(q, c)) return -1;
    }
    return t / Math.max((X[a] - X[b]) ** 2 + (Y[a] - Y[b]) ** 2, (X[b] - X[c]) ** 2 + (Y[b] - Y[c]) ** 2, (X[c] - X[a]) ** 2 + (Y[c] - Y[a]) ** 2);
  };
  for (let i = 0; i < n; i++) {
    round[i] = look(i);
    if (looks > LOOKS) yield* pause();
  }
  let at = 0;
  const roundest = (): number => {
    let best = -1, most = -1;
    for (let k = 0, i = at; k < left; k++, i = next[i]) if (round[i] > most) most = round[(best = i)];
    return best;
  };
  let left = n;
  for (; left > 3; left--) {
    if ((looks += left) > LOOKS) yield* pause();
    let best = roundest();
    if (best < 0) {
      // What stood in the way of one may be gone since it was looked at.
      for (let k = 0, i = at; k < left; k++, i = next[i]) round[i] = look(i);
      best = roundest();
    }
    if (best < 0) {
      // (Only points in one line are left, or an outline that crosses itself: closed all the same.)
      let least = Infinity;
      for (let k = 0, i = at; k < left; k++, i = next[i]) {
        const t = Math.abs(turn(loop[prev[i]], loop[i], loop[next[i]], X, Y));
        if (t < least) least = t, best = i;
      }
    }
    const a = prev[best], c = next[best];
    out.push(loop[a], loop[best], loop[c]);
    next[a] = c;
    prev[c] = a;
    at = c;
    round[a] = look(a);
    round[c] = look(c);
  }
  out.push(loop[prev[at]], loop[at], loop[next[at]]);
}
