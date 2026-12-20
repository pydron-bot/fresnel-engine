export interface SupportPart {
  id: string;
  anchor?: boolean;
  strength: number;
  /** Parent ids that hold this node up. */
  supports?: readonly string[];
  /** Standing supports required (default 1). */
  minSupports?: number;
}

/**
 * Deterministic structural support graph.
 * A part stands while it is intact and, unless anchored, at least `minSupports`
 * of its supports stand. Standing is the least fixpoint rooted at intact anchors,
 * so support loops cannot hold each other up without independent rooted support.
 */
export class SupportGraph {
  private readonly ids: string[];
  private readonly index = new Map<string, number>();
  private readonly strength: Float64Array;
  private readonly anchor: Uint8Array;
  private readonly need: Int32Array;
  private readonly children: number[][];
  private readonly damage: Float64Array;
  private readonly down: Uint8Array;

  constructor(parts: readonly SupportPart[]) {
    const n = parts.length;
    this.ids = parts.map((p) => p.id);
    this.strength = new Float64Array(n);
    this.anchor = new Uint8Array(n);
    this.need = new Int32Array(n);
    this.children = Array.from({ length: n }, () => [] as number[]);
    this.damage = new Float64Array(n);
    this.down = new Uint8Array(n);

    parts.forEach((p, i) => {
      if (typeof p.id !== 'string' || p.id === '') throw new Error(`SupportGraph: invalid id at index ${i}`);
      if (this.index.has(p.id)) throw new Error(`SupportGraph: duplicate id "${p.id}"`);
      this.index.set(p.id, i);
    });

    parts.forEach((p, i) => {
      if (!Number.isFinite(p.strength) || p.strength <= 0) {
        throw new Error(`SupportGraph: "${p.id}" strength must be finite and > 0`);
      }
      this.strength[i] = p.strength;
      this.anchor[i] = p.anchor ? 1 : 0;

      const supports = p.supports ?? [];
      const seen = new Set<number>();
      for (const sid of supports) {
        const s = this.index.get(sid);
        if (s === undefined) throw new Error(`SupportGraph: "${p.id}" has unknown support "${sid}"`);
        if (s === i) throw new Error(`SupportGraph: "${p.id}" cannot support itself`);
        if (seen.has(s)) throw new Error(`SupportGraph: "${p.id}" lists support "${sid}" twice`);
        seen.add(s);
        this.children[s].push(i);
      }

      const min = p.minSupports ?? 1;
      if (!Number.isInteger(min) || min < 1 || (p.minSupports !== undefined && min > seen.size)) {
        throw new Error(`SupportGraph: "${p.id}" has invalid minSupports ${min}`);
      }
      this.need[i] = min;
    });

    const alive = this.standing();
    for (let i = 0; i < n; i++) {
      if (!alive[i]) throw new Error(`SupportGraph: "${this.ids[i]}" is not supported by any anchor`);
    }
  }

  /** Applies damage; returns ids newly failed (direct break first, then cascade in part order). */
  hit(id: string, amount: number): string[] {
    const i = this.index.get(id);
    if (i === undefined) throw new Error(`SupportGraph: unknown id "${id}"`);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('SupportGraph: amount must be finite and >= 0');
    if (this.down[i]) return [];

    this.damage[i] += amount;
    if (this.damage[i] < this.strength[i]) return [];

    this.down[i] = 1;
    const failed = [id];
    const alive = this.standing();
    for (let j = 0; j < alive.length; j++) {
      if (!alive[j] && !this.down[j]) {
        this.down[j] = 1;
        failed.push(this.ids[j]);
      }
    }
    return failed;
  }

  isDown(id: string): boolean {
    return this.down[this.get(id)] === 1;
  }

  /** Remaining health; 0 once down. */
  health(id: string): number {
    const i = this.get(id);
    return this.down[i] ? 0 : this.strength[i] - this.damage[i];
  }

  reset(): void {
    this.damage.fill(0);
    this.down.fill(0);
  }

  private get(id: string): number {
    const i = this.index.get(id);
    if (i === undefined) throw new Error(`SupportGraph: unknown id "${id}"`);
    return i;
  }

  /** Least fixpoint of standing parts, propagated from intact anchors. */
  private standing(): Uint8Array {
    const n = this.ids.length;
    const alive = new Uint8Array(n);
    const count = new Int32Array(n);
    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      if (this.anchor[i] && !this.down[i]) {
        alive[i] = 1;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      for (const c of this.children[queue[q]]) {
        if (!alive[c] && !this.down[c] && ++count[c] >= this.need[c]) {
          alive[c] = 1;
          queue.push(c);
        }
      }
    }
    return alive;
  }
}
