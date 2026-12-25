/**
 * Binary min-heap of A* open-set entries ordered by `(f, seq)`. `seq` is the order in which a node
 * (re-)entered the open set, which reproduces the exact tie-breaking of the original linear scan over
 * an insertion-ordered `Set` (first-inserted node wins among equal `f`).
 */
export class OpenHeap {
  private readonly ids: number[] = [];
  private readonly fs: number[] = [];
  private readonly seqs: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  private less(i: number, j: number): boolean {
    return this.fs[i] < this.fs[j] || (this.fs[i] === this.fs[j] && this.seqs[i] < this.seqs[j]);
  }

  private swap(i: number, j: number): void {
    const id = this.ids[i], f = this.fs[i], sq = this.seqs[i];
    this.ids[i] = this.ids[j]; this.fs[i] = this.fs[j]; this.seqs[i] = this.seqs[j];
    this.ids[j] = id; this.fs[j] = f; this.seqs[j] = sq;
  }

  push(id: number, f: number, seq: number): void {
    this.ids.push(id);
    this.fs.push(f);
    this.seqs.push(seq);
    let i = this.ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  /** Pops the minimum entry into `out` (`[id, f]`). */
  pop(out: [number, number]): void {
    out[0] = this.ids[0];
    out[1] = this.fs[0];
    const last = this.ids.length - 1;
    this.swap(0, last);
    this.ids.pop();
    this.fs.pop();
    this.seqs.pop();
    let i = 0;
    const n = this.ids.length;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}
