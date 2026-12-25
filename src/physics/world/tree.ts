/**
 * A tree of boxes that finds what is near what (after Box2D's dynamic tree). Boxes are kept a little fat so that small
 * moves cost nothing. Which boxes are fat, and the tree's shape, depend on history, so callers check exact boxes and
 * sort what they get: that keeps a restored world bit for bit on track.
 */
const NONE = -1;

export class BoxTree {
  private box = new Float64Array(6 * 64);
  /** Per node: parent (or next free), left, right, height, item. */
  private link = new Int32Array(5 * 64);
  private root = NONE;
  private free = NONE;
  private used = 0;
  private stack = new Int32Array(256);

  get bytes(): number {
    return this.box.byteLength + this.link.byteLength + this.stack.byteLength;
  }

  private node(): number {
    if (this.free !== NONE) {
      const n = this.free;
      this.free = this.link[n * 5];
      return n;
    }
    if ((this.used + 1) * 6 > this.box.length) {
      const b = new Float64Array(this.box.length * 2), l = new Int32Array(this.link.length * 2);
      b.set(this.box);
      l.set(this.link);
      this.box = b;
      this.link = l;
    }
    return this.used++;
  }

  private release(n: number): void {
    this.link[n * 5] = this.free;
    this.free = n;
  }

  add(item: number, b: ArrayLike<number>, o: number, fat: number): number {
    const n = this.node();
    this.set(n, b, o, fat);
    this.link[n * 5 + 1] = this.link[n * 5 + 2] = NONE;
    this.link[n * 5 + 3] = 0;
    this.link[n * 5 + 4] = item;
    this.insert(n);
    return n;
  }

  remove(n: number): void {
    this.detach(n);
    this.release(n);
  }

  /** Tell the tree where a box is now; it only moves when it has left its fat one. */
  move(n: number, b: ArrayLike<number>, o: number, fat: number): void {
    const x = this.box, k = n * 6;
    if (b[o] >= x[k] && b[o + 1] >= x[k + 1] && b[o + 2] >= x[k + 2] && b[o + 3] <= x[k + 3] && b[o + 4] <= x[k + 4] && b[o + 5] <= x[k + 5]) return;
    this.detach(n);
    this.set(n, b, o, fat);
    this.insert(n);
  }

  private set(n: number, b: ArrayLike<number>, o: number, fat: number): void {
    for (let k = 0; k < 3; k++) {
      this.box[n * 6 + k] = b[o + k] - fat;
      this.box[n * 6 + 3 + k] = b[o + 3 + k] + fat;
    }
  }

  private area(a: number, b: number): number {
    const x = this.box;
    a *= 6;
    b *= 6;
    const w = Math.max(x[a + 3], x[b + 3]) - Math.min(x[a], x[b]);
    const h = Math.max(x[a + 4], x[b + 4]) - Math.min(x[a + 1], x[b + 1]);
    const d = Math.max(x[a + 5], x[b + 5]) - Math.min(x[a + 2], x[b + 2]);
    return w * h + h * d + d * w;
  }

  private join(n: number, a: number, b: number): void {
    const x = this.box;
    for (let k = 0; k < 3; k++) {
      x[n * 6 + k] = Math.min(x[a * 6 + k], x[b * 6 + k]);
      x[n * 6 + 3 + k] = Math.max(x[a * 6 + 3 + k], x[b * 6 + 3 + k]);
    }
    this.link[n * 5 + 3] = 1 + Math.max(this.link[a * 5 + 3], this.link[b * 5 + 3]);
  }

  private insert(leaf: number): void {
    if (this.root === NONE) {
      this.root = leaf;
      this.link[leaf * 5] = NONE;
      return;
    }
    let at = this.root;
    while (this.link[at * 5 + 1] !== NONE) {
      const l = this.link[at * 5 + 1], r = this.link[at * 5 + 2];
      const own = this.area(at, at), both = this.area(at, leaf);
      const push = 2 * (both - own);
      const cost = (c: number): number => this.area(c, leaf) + push - (this.link[c * 5 + 1] === NONE ? 0 : this.area(c, c));
      const cl = cost(l), cr = cost(r);
      if (2 * both < cl && 2 * both < cr) break;
      at = cl <= cr ? l : r;
    }
    const old = this.link[at * 5], parent = this.node();
    this.link[parent * 5] = old;
    this.link[parent * 5 + 1] = at;
    this.link[parent * 5 + 2] = leaf;
    this.link[parent * 5 + 4] = NONE;
    this.join(parent, at, leaf);
    this.link[at * 5] = this.link[leaf * 5] = parent;
    if (old === NONE) this.root = parent;
    else this.link[old * 5 + (this.link[old * 5 + 1] === at ? 1 : 2)] = parent;
    this.refit(this.link[leaf * 5]);
  }

  private detach(leaf: number): void {
    if (leaf === this.root) {
      this.root = NONE;
      return;
    }
    const l = this.link, parent = l[leaf * 5], up = l[parent * 5];
    const other = l[parent * 5 + 1] === leaf ? l[parent * 5 + 2] : l[parent * 5 + 1];
    l[other * 5] = up;
    if (up === NONE) this.root = other;
    else l[up * 5 + (l[up * 5 + 1] === parent ? 1 : 2)] = other;
    this.release(parent);
    if (up !== NONE) this.refit(up);
  }

  private refit(n: number): void {
    const l = this.link;
    while (n !== NONE) {
      n = this.balance(n);
      this.join(n, l[n * 5 + 1], l[n * 5 + 2]);
      n = l[n * 5];
    }
  }

  /** Lift the taller side when a node leans by more than one. */
  private balance(a: number): number {
    const l = this.link;
    if (l[a * 5 + 3] < 2) return a;
    const left = l[a * 5 + 1], right = l[a * 5 + 2], lean = l[right * 5 + 3] - l[left * 5 + 3];
    if (lean >= -1 && lean <= 1) return a;
    const up = lean > 1 ? right : left, side = lean > 1 ? 2 : 1;
    const f = l[up * 5 + 1], g = l[up * 5 + 2], [tall, low] = l[f * 5 + 3] > l[g * 5 + 3] ? [f, g] : [g, f];
    const parent = l[a * 5];
    l[up * 5] = parent;
    if (parent === NONE) this.root = up;
    else l[parent * 5 + (l[parent * 5 + 1] === a ? 1 : 2)] = up;
    l[up * 5 + 1] = a;
    l[up * 5 + 2] = tall;
    l[a * 5] = up;
    l[a * 5 + side] = low;
    l[low * 5] = a;
    this.join(a, l[a * 5 + 1], l[a * 5 + 2]);
    return up;
  }

  /** Items whose fat box touches this one, into `out`, in no fixed order. */
  query(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: number[]): number {
    let n = 0, top = 0;
    if (this.root === NONE) return 0;
    const x = this.box, l = this.link;
    this.stack[top++] = this.root;
    while (top) {
      const at = this.stack[--top], k = at * 6;
      if (x[k] > x1 || x[k + 3] < x0 || x[k + 1] > y1 || x[k + 4] < y0 || x[k + 2] > z1 || x[k + 5] < z0) continue;
      if (l[at * 5 + 1] === NONE) {
        out[n++] = l[at * 5 + 4];
        continue;
      }
      if (top + 2 > this.stack.length) {
        const s = new Int32Array(this.stack.length * 2);
        s.set(this.stack);
        this.stack = s;
      }
      this.stack[top++] = l[at * 5 + 1];
      this.stack[top++] = l[at * 5 + 2];
    }
    return n;
  }

  /** Items whose fat box, grown by (hx, hy, hz), the segment from o along d (a unit vector) for `far` crosses. */
  sweep(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, hx: number, hy: number, hz: number, out: number[]): number {
    let n = 0, top = 0;
    if (this.root === NONE) return 0;
    const x = this.box, l = this.link;
    this.stack[top++] = this.root;
    while (top) {
      const at = this.stack[--top], k = at * 6;
      if (!crosses(ox, oy, oz, dx, dy, dz, far, x[k] - hx, x[k + 1] - hy, x[k + 2] - hz, x[k + 3] + hx, x[k + 4] + hy, x[k + 5] + hz)) continue;
      if (l[at * 5 + 1] === NONE) {
        out[n++] = l[at * 5 + 4];
        continue;
      }
      if (top + 2 > this.stack.length) {
        const s = new Int32Array(this.stack.length * 2);
        s.set(this.stack);
        this.stack = s;
      }
      this.stack[top++] = l[at * 5 + 1];
      this.stack[top++] = l[at * 5 + 2];
    }
    return n;
  }
}

/** Does the segment from o along the unit vector d for `far` touch this box? */
export function crosses(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): boolean {
  let lo = 0, hi = far;
  if (dx > 1e-12 || dx < -1e-12) {
    const a = (x0 - ox) / dx, b = (x1 - ox) / dx;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  } else if (ox < x0 || ox > x1) return false;
  if (dy > 1e-12 || dy < -1e-12) {
    const a = (y0 - oy) / dy, b = (y1 - oy) / dy;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  } else if (oy < y0 || oy > y1) return false;
  if (dz > 1e-12 || dz < -1e-12) {
    const a = (z0 - oz) / dz, b = (z1 - oz) / dz;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  } else if (oz < z0 || oz > z1) return false;
  return lo <= hi;
}
