/**
 * What follows a road as it is driven (`src/experimental/roads/ribbon.ts`): its pieces ahead and behind, each at the
 * detail its distance asks for. `RibbonStream` decides, without a renderer: from the night drive
 * (`examples/night-drive/world/ribbonStream.ts`). `RibbonView` draws, in a fixed number of meshes whose buffers are
 * made once and written over: nothing is allocated or compiled while driving.
 */
import * as THREE from 'three/webgpu';

export interface RibbonLevel {
  /** Shown up to so far along the road, m. */
  readonly to: number;
}

export interface RibbonStreamOptions {
  /** m of road, and m of each piece. */
  readonly length: number;
  readonly piece: number;
  readonly levels: readonly RibbonLevel[];
  /** How much of each distance is kept behind, 0 to 1 (default 1: turning round needs nothing new). */
  readonly behind?: number;
  /** So many are asked for and not here yet, at most (default 4). */
  readonly flying?: number;
  /** Looked ahead by so many seconds of the speed (default 4). */
  readonly lead?: number;
}

/** What does the work. `build` may answer at once or later, with {@link RibbonStream.arrived}. */
export interface RibbonHost<T> {
  build(piece: number, level: number, ticket: number): void;
  /** Put it into `slot` of `level` and show it. */
  commit(piece: number, level: number, slot: number, data: T): void;
  hide(level: number, slot: number): void;
  /** `data` isn't needed any more, committed or not. */
  recycle?(level: number, data: T): void;
}

const NONE = -1;

export class RibbonStream<T = null> {
  readonly count: number;
  /** So many slots for each level are always enough. */
  readonly slots: readonly number[];
  /** What each piece is shown as now: a level, or -1. */
  readonly shown: Int8Array;
  readonly stats = { asked: 0, committed: 0, dropped: 0, resident: 0, longest: 0 };
  private readonly slotOf: Int16Array;
  private readonly wanted: Int8Array;
  private readonly asked: Int8Array;
  private readonly ticketOf: Float64Array;
  private readonly free: Int16Array[];
  private readonly freeCount: number[];
  private readonly ready: { ticket: number; piece: number; level: number; data: T }[] = [];
  private readonly tickets = new Map<number, { piece: number; level: number }>();
  private readonly picks: number[] = [];
  private lo = 0;
  private hi = -1;
  private ticket = 0;
  private at = NaN;
  private was = 1;
  private pace = 0;
  private dirty = false;

  constructor(private readonly o: RibbonStreamOptions, private readonly host: RibbonHost<T>) {
    const { levels, length, piece } = o;
    if (!(length > 0 && piece > 0) || !levels.length || levels.some((l, i) => !(l.to > (i ? levels[i - 1].to : 0)))) throw new RangeError('RibbonStream: a length, a piece and levels, each further than the one before');
    this.count = Math.ceil(length / piece - 1e-9);
    this.shown = new Int8Array(this.count).fill(NONE);
    this.slotOf = new Int16Array(this.count).fill(NONE);
    this.wanted = new Int8Array(this.count).fill(NONE);
    this.asked = new Int8Array(this.count).fill(NONE);
    this.ticketOf = new Float64Array(this.count);
    // Both ways, the pieces cut at either end, and as many again for what is shown until its next detail has come.
    this.slots = levels.map((l, i) => Math.min(this.count, 2 * Math.ceil((l.to - (i ? levels[i - 1].to : 0)) / piece) + 8));
    this.free = this.slots.map((n) => Int16Array.from({ length: n }, (_, i) => n - 1 - i));
    this.freeCount = [...this.slots];
  }

  get flying(): number { return this.tickets.size; }

  /** Everything that is wanted is there. */
  get whole(): boolean {
    if (!this.tickets.size && this.dirty) return false;
    for (let i = this.lo; i <= this.hi; i++) if (this.wanted[i] !== this.shown[i]) return false;
    return true;
  }

  private plan(s: number, way: number, lead: number): void {
    const { piece, levels } = this.o, behind = this.o.behind ?? 1, far = levels[levels.length - 1].to, back = far * behind + piece, front = far + piece + lead;
    const a = Math.max(0, Math.floor((s - (way > 0 ? back : front)) / piece)), b = Math.min(this.count - 1, Math.floor((s + (way > 0 ? front : back)) / piece));
    for (let i = this.lo; i <= this.hi; i++) if (i < a || i > b) this.drop(i);
    this.lo = a;
    this.hi = b;
    for (let i = a; i <= b; i++) {
      const from = i * piece, to = from + piece, off = s < from ? from - s : s > to ? s - to : 0, d = off > 0 && (from > s) === way > 0 ? Math.max(0, off - lead) : off / behind;
      let l = 0;
      while (l < levels.length && d > levels[l].to + (this.wanted[i] === l ? piece * 0.25 : 0)) l++;
      if (l === levels.length) this.drop(i);
      else this.wanted[i] = l;
    }
  }

  private drop(i: number): void {
    this.wanted[i] = this.asked[i] = NONE;
    this.ticketOf[i] = 0;
    if (this.shown[i] !== NONE) this.put(i);
  }

  private put(i: number): void {
    const l = this.shown[i], slot = this.slotOf[i];
    this.host.hide(l, slot);
    this.free[l][this.freeCount[l]++] = slot;
    this.shown[i] = this.slotOf[i] = NONE;
    this.stats.resident--;
  }

  /** The most urgent first: holes, the nearest of them, then finer detail, ahead before behind. */
  private urgency(i: number, s: number, way: number): number {
    const mid = (i + 0.5) * this.o.piece, d = Math.abs(mid - s);
    return (this.shown[i] === NONE ? 0 : 1e6) + d * (mid > s === way > 0 ? 0.8 : 1.3);
  }

  private ask(s: number, way: number): void {
    const most = this.o.flying ?? 4, { picks } = this;
    if (this.tickets.size >= most) return;
    picks.length = 0;
    for (let i = this.lo; i <= this.hi; i++) if (this.wanted[i] !== NONE && this.wanted[i] !== this.shown[i] && this.wanted[i] !== this.asked[i]) picks.push(i);
    picks.sort((p, q) => this.urgency(p, s, way) - this.urgency(q, s, way));
    for (const i of picks) {
      if (this.tickets.size >= most) break;
      const t = ++this.ticket, level = this.wanted[i];
      this.asked[i] = level;
      this.ticketOf[i] = t;
      this.tickets.set(t, { piece: i, level });
      this.stats.asked++;
      this.host.build(i, level, t);
    }
  }

  /** What `build` was asked for under `ticket` is made. Shown in one of the next updates, if it is still wanted. */
  arrived(ticket: number, data: T): void {
    const t = this.tickets.get(ticket);
    if (!t) throw new Error(`RibbonStream: nobody asked for ${ticket}`);
    this.ready.push({ ticket, ...t, data });
  }

  /** It could not be made (a lost worker): it is asked for again. */
  failed(ticket: number): void {
    const t = this.tickets.get(ticket);
    if (!t) return;
    this.tickets.delete(ticket);
    if (this.ticketOf[t.piece] === ticket) this.asked[t.piece] = NONE;
    this.dirty = true;
  }

  /** Once a frame: `s` meters along, going `way` (1 or -1) at `speed` m/s. Commits for `budget` ms, one at least. Returns the ms it took. */
  update(s: number, way: number, speed: number, budget = 2, now: () => number = () => performance.now()): number {
    if (!Number.isFinite(s + speed)) throw new RangeError('RibbonStream: the place is no number');
    const from = now(), { piece, lead = 4 } = this.o, ahead = Math.min(piece * 6, lead * Math.max(0, speed));
    if (!(Math.abs(s - this.at) < piece / 8) || way !== this.was || Math.abs(ahead - this.pace) > piece / 2) {
      this.at = s;
      this.was = way;
      this.pace = ahead;
      this.plan(s, way, ahead);
      this.dirty = true;
    }
    do {
      if (this.dirty) { this.dirty = false; this.ask(s, way); }
      const r = this.ready.shift();
      if (!r) break;
      this.dirty = true;
      this.tickets.delete(r.ticket);
      const { piece: i, level: l } = r;
      if (this.ticketOf[i] === r.ticket) {
        this.asked[i] = NONE;
        if (this.wanted[i] === l && this.freeCount[l]) {
          const slot = this.free[l][--this.freeCount[l]];
          this.host.commit(i, l, slot, r.data);
          // The old one only goes now: there is never a hole, and never two in one place.
          if (this.shown[i] !== NONE) this.put(i);
          this.shown[i] = l;
          this.slotOf[i] = slot;
          this.stats.resident++;
          this.stats.committed++;
        } else this.stats.dropped++;
      } else this.stats.dropped++;
      this.host.recycle?.(l, r.data);
    } while (now() - from < budget);
    const ms = now() - from;
    if (ms > this.stats.longest) this.stats.longest = ms;
    return ms;
  }

  /** Forget where it is: everything is planned anew. */
  reset(): void {
    this.at = NaN;
  }
}

/** Where a piece is written: x, y, z from `origin`, a normal and three numbers of your own for each vertex. */
export interface RibbonPiece {
  readonly origin: { x: number; y: number; z: number };
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly meta: Float32Array;
  readonly index: Uint16Array;
  vertices: number;
  indices: number;
}

export interface RibbonViewOptions extends Omit<RibbonStreamOptions, 'levels' | 'flying'> {
  /** Room in each piece of a level. */
  readonly levels: readonly (RibbonLevel & { readonly vertices: number; readonly indices: number })[];
  /** Reads the three numbers as the attribute `ribbon` (vec3). */
  readonly material: THREE.Material;
  /** Write piece `piece`, from `from` to `to` meters. Called between frames, within the budget: keep it well under a millisecond. */
  readonly write: (from: number, to: number, level: number, out: RibbonPiece, piece: number) => void;
  /** Told of each piece shown, and of each taken away (`level` -1), for what stands beside the road. */
  readonly changed?: (piece: number, level: number) => void;
}

interface Slot { mesh: THREE.Mesh; out: RibbonPiece; piece: number }

export class RibbonView {
  /** Add this to the scene. */
  readonly group = new THREE.Group();
  readonly stream: RibbonStream;
  private readonly slots: Slot[][];
  private readonly zero = { x: 0, y: 0, z: 0 };

  constructor(private readonly options: RibbonViewOptions) {
    const { levels, length, piece } = options;
    this.group.name = 'ribbon';
    this.stream = new RibbonStream({ ...options, flying: 1 }, {
      // Written straight into the buffers when its turn comes: there is nothing to wait for.
      build: (_piece, _level, ticket) => this.stream.arrived(ticket, null),
      commit: (i, level, slot) => {
        const s = this.slots[level][slot], { out, mesh } = s, { geometry } = mesh;
        out.vertices = out.indices = 0;
        options.write(i * piece, Math.min(length, (i + 1) * piece), level, out, i);
        if (out.vertices > levels[level].vertices || out.indices > levels[level].indices) throw new RangeError(`RibbonView: piece ${i} has ${out.vertices} vertices and ${out.indices} indices, more than level ${level} has room for`);
        for (const [name, size] of [['position', 3], ['normal', 3], ['ribbon', 3]] as const) {
          const a = geometry.getAttribute(name) as THREE.BufferAttribute;
          a.clearUpdateRanges();
          a.addUpdateRange(0, out.vertices * size);
          a.needsUpdate = true;
        }
        const index = geometry.index!;
        index.clearUpdateRanges();
        index.addUpdateRange(0, out.indices);
        index.needsUpdate = true;
        geometry.setDrawRange(0, out.indices);
        s.piece = i;
        mesh.visible = out.indices > 0;
        this.stand(s);
        options.changed?.(i, level);
      },
      hide: (level, slot) => {
        const s = this.slots[level][slot], i = s.piece;
        s.mesh.visible = false;
        s.piece = -1;
        // Shown again already, at another detail: it isn't gone.
        if (!this.slots.some((l) => l.some((q) => q.piece === i))) options.changed?.(i, -1);
      },
    });
    this.slots = levels.map((l, level) => Array.from({ length: this.stream.slots[level] }, (_, k) => {
      if (l.vertices > 65535) throw new RangeError('RibbonView: a piece has at most 65,535 vertices');
      const geometry = new THREE.BufferGeometry(), attribute = (a: Float32Array | Uint16Array, size: number): THREE.BufferAttribute => { const b = new THREE.BufferAttribute(a, size); b.setUsage(THREE.DynamicDrawUsage); return b; };
      const out: RibbonPiece = { origin: { x: 0, y: 0, z: 0 }, position: new Float32Array(l.vertices * 3), normal: new Float32Array(l.vertices * 3), meta: new Float32Array(l.vertices * 3), index: new Uint16Array(l.indices), vertices: 0, indices: 0 };
      geometry.setAttribute('position', attribute(out.position, 3));
      geometry.setAttribute('normal', attribute(out.normal, 3));
      geometry.setAttribute('ribbon', attribute(out.meta, 3));
      geometry.setIndex(attribute(out.index, 1));
      geometry.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(geometry, options.material);
      mesh.name = `ribbon-${level}-${k}`;
      mesh.visible = false;
      mesh.receiveShadow = true;
      // Its buffers are written over, and so would have to be measured each time.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, out, piece: -1 };
    }));
  }

  private stand(s: Slot): void {
    const { origin } = s.out, { zero } = this;
    s.mesh.position.set(origin.x - zero.x, origin.y - zero.y, origin.z - zero.z);
  }

  /** What the scene counts from (`RoadPlaces.zero`), after it has changed. */
  count(zero: { readonly x: number; readonly y: number; readonly z: number }): void {
    this.zero.x = zero.x;
    this.zero.y = zero.y;
    this.zero.z = zero.z;
    for (const l of this.slots) for (const s of l) if (s.piece >= 0) this.stand(s);
  }

  update(s: number, way: number, speed: number, budget = 2): number {
    return this.stream.update(s, way, speed, budget);
  }

  /** Behind a loading screen: everything round `s` at once. */
  fill(s: number, way = 1): void {
    this.stream.update(s, way, 0, Infinity);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const l of this.slots) for (const s of l) s.mesh.geometry.dispose();
  }
}
