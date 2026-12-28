/**
 * The order to draw splats in, the farthest first. By distance from the eye, not by depth into the picture: turning the
 * head then changes nothing, and only a move of the eye asks for a new order.
 */

/** Tells how far apart two spots must be to be told apart: steps grow with the distance. */
export const ORDER_STEPS = 65536;

/**
 * Writes the numbers of the splats into `out`, farthest from (x, y, z) first; equal ones keep their order in the file.
 * `near` is the distance up to which the steps are finest, about half the size of the place.
 * It must not use anything from outside: its source text is what runs in the worker.
 */
export function orderSplats(position: Float32Array, count: number, x: number, y: number, z: number, near: number, out: Uint32Array, step: Uint16Array, starts: Uint32Array): void {
  const last = 65535;
  starts.fill(0);
  for (let i = 0, p = 0; i < count; i++, p += 3) {
    const a = position[p] - x, b = position[p + 1] - y, c = position[p + 2] - z;
    // The square would do without the root, but far away its steps grow to metres, and trees and hills mix up.
    const d = Math.sqrt(a * a + b * b + c * c), s = last - ((last * d) / (d + near)) | 0;
    step[i] = s;
    starts[s]++;
  }
  let sum = 0;
  for (let s = 0; s <= last; s++) {
    const n = starts[s];
    starts[s] = sum;
    sum += n;
  }
  for (let i = 0; i < count; i++) out[starts[step[i]]++] = i;
}

interface Asked {
  id: number;
  x: number;
  y: number;
  z: number;
  out: Uint32Array;
}

/** What the worker runs, made from the text of `orderSplats`: no file of its own to serve or to bundle. */
const WORKER = (order: string): string => `const order = ${order};
let position, count = 0, near = 1, step, starts = new Uint32Array(65536);
onmessage = ({ data }) => {
  if (data.position) { position = data.position; count = position.length / 3; near = data.near; step = new Uint16Array(count); return; }
  const t = performance.now();
  order(position, count, data.x, data.y, data.z, near, data.out, step, starts);
  postMessage({ id: data.id, out: data.out, ms: performance.now() - t }, [data.out.buffer]);
};`;

/**
 * Sorts in a worker, one order at a time; the newest place of the eye wins. Without workers (or where the page's rules
 * forbid them) it sorts on the spot.
 */
export class SplatSorter {
  /** Milliseconds the last sort took, and how many there were. */
  took = 0;
  sorts = 0;
  private worker: Worker | null;
  private readonly count: number;
  private spare: Uint32Array | null;
  private step = new Uint16Array(0);
  private starts = new Uint32Array(0);
  private at = [Infinity, Infinity, Infinity];
  private sorting = false;
  /** Where the eye went while the worker was busy, and by how much it had to move: sorted for as soon as the worker is back. */
  private readonly next = [0, 0, 0, 0];
  private waiting = false;
  private readonly message: Asked = { id: 0, x: 0, y: 0, z: 0, out: null! };

  /** `done` is given the order; it must copy it before it returns. */
  constructor(private readonly position: Float32Array, private readonly near: number, private readonly done: (order: Uint32Array) => void, worker = typeof Worker !== 'undefined') {
    this.count = position.length / 3;
    this.spare = new Uint32Array(this.count);
    this.worker = worker ? start() : null;
    if (!this.worker) return;
    this.worker.onmessage = ({ data }: MessageEvent<{ out: Uint32Array; ms: number }>) => {
      this.sorting = false;
      this.took = data.ms;
      this.sorts++;
      this.spare = data.out;
      this.done(data.out);
      if (!this.waiting) return;
      this.waiting = false;
      const [x, y, z, moved] = this.next;
      this.look(x, y, z, moved);
    };
    // Rules of the page may forbid workers of this kind, and that only shows now: go on without.
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.worker?.terminate();
      this.worker = null;
      this.spare = new Uint32Array(this.count);
      this.sorting = this.waiting = false;
      this.at.fill(Infinity);
    };
    this.worker.postMessage({ position, near });
  }
  /** Whether a worker does the work. */
  get inWorker(): boolean {
    return this.worker !== null;
  }
  /** Whether an order is still on its way. It ends by itself once nobody asks for another place. */
  get busy(): boolean {
    return this.sorting;
  }

  /**
   * Asks for a new order if the eye, in the cloud's own space, has moved by more than `moved` since the last one.
   * Returns whether it began one. While the worker is busy it keeps the newest place and sorts for that one next.
   */
  look(x: number, y: number, z: number, moved: number): boolean {
    if (Math.hypot(x - this.at[0], y - this.at[1], z - this.at[2]) <= moved) {
      // Back where the order on its way is for: no other is needed.
      this.waiting = false;
      return false;
    }
    if (this.sorting) {
      const n = this.next;
      n[0] = x;
      n[1] = y;
      n[2] = z;
      n[3] = moved;
      this.waiting = true;
      return false;
    }
    this.at[0] = x;
    this.at[1] = y;
    this.at[2] = z;
    const out = this.spare!;
    if (!this.worker) {
      if (this.starts.length === 0) {
        this.step = new Uint16Array(this.count);
        this.starts = new Uint32Array(ORDER_STEPS);
      }
      const t = performance.now();
      orderSplats(this.position, this.count, x, y, z, this.near, out, this.step, this.starts);
      this.took = performance.now() - t;
      this.sorts++;
      this.done(out);
      return true;
    }
    this.sorting = true;
    this.spare = null;
    const m = this.message;
    m.id++;
    m.x = x;
    m.y = y;
    m.z = z;
    m.out = out;
    this.worker.postMessage(m, [out.buffer]);
    return true;
  }

  dispose(): void {
    this.sorting = this.waiting = false;
    if (this.worker) this.worker.onmessage = this.worker.onerror = null;
    this.worker?.terminate();
  }
}

function start(): Worker | null {
  try {
    const url = URL.createObjectURL(new Blob([WORKER(orderSplats.toString())], { type: 'text/javascript' })), worker = new Worker(url);
    URL.revokeObjectURL(url);
    return worker;
  } catch {
    return null;
  }
}
