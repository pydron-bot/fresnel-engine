/**
 * Take hold of time (`src/experimental/rewind/rewind.ts`): pause a physics world, go back up to a minute, look at any moment between
 * two ticks, slow it down, and play on from there. It listens to the world and keeps each tick (`StateTape`), so the game's
 * own loop stays as it is. The world goes back to the bit: from any moment on, the same things happen again.
 */
import type { PhysicsSnapshot, PhysicsWorld } from '../../physics/world';
import { StateWriter, StateReader } from '../../physics/world/state';
import { StateTape, type StateTapeOptions } from './stateTape';

/** Something of the game that goes back along with the world: health, ammunition, a clock. */
export interface RewindPart {
  /** As numbers, as many as you like. */
  save(): ArrayLike<number>;
  load(numbers: Float64Array): void;
}

export interface RewindOptions {
  /** How far back one can go, s (default 60). */
  readonly seconds?: number;
  /** Bytes at most (default 60 MB): with more going on than fits, one can't go back quite as far. */
  readonly budget?: number;
  /** One tick in so many is kept whole (default 30). */
  readonly whole?: number;
  readonly parts?: readonly RewindPart[];
}

/** Something that happened: a crash, a shot. Draw what comes of it by how long ago it was, and it runs backward too. */
export interface RewindMark<T> { readonly time: number; readonly what: T }

/** What isn't bytes: it changes only when something is added, removed or driven. */
interface Rest { bodies: readonly unknown[]; joints: readonly unknown[]; characters: readonly unknown[]; world: number }

const same = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export class Rewind<T = unknown> {
  /** How fast time goes: 1 as it does, 0.1 slowly, and below 0 backward while it is held. */
  rate = 1;
  /** What a tick takes to keep, ms, smoothed. */
  cost = 0;
  readonly marks: RewindMark<T>[] = [];
  private readonly tape: StateTape;
  private readonly rests: Rest[] = [];
  private readonly parts: readonly RewindPart[];
  private readonly step: number;
  private readonly ends: () => void;
  /** The tick of the tape's number 0. */
  private zero = NaN;
  private head: Omit<PhysicsSnapshot, 'state' | 'tick' | 'bodies' | 'joints' | 'characters'> | null = null;
  private at: number | null = null;
  private shown = NaN;

  constructor(readonly world: PhysicsWorld, options: RewindOptions = {}) {
    this.step = world.fixedStep;
    const seconds = options.seconds ?? 60, tape: StateTapeOptions = { most: Math.ceil(seconds / this.step) + 1, whole: options.whole, budget: options.budget };
    if (!(seconds > 0)) throw new RangeError('Rewind: `seconds` is how far back one can go');
    this.tape = new StateTape(tape);
    this.parts = options.parts ?? [];
    this.keep();
    this.ends = world.on('after', () => this.keep());
  }

  /** Bytes it holds. */
  get bytes(): number { return this.tape.bytes; }
  /** The first and the last moment there is, s of the world's time. */
  get first(): number { return Math.max(0, (this.zero + this.tape.first - 1) * this.step); }
  get last(): number { return (this.zero + this.tape.end - 1) * this.step; }
  /** Is time held? */
  get held(): boolean { return this.at !== null; }
  /** The moment that is shown, s. In play that is the world between its last two ticks. */
  get time(): number { return this.at ?? Math.max(0, this.world.time - this.step * (1 - this.world.alpha)); }

  /** Once a frame in place of `world.step(dt)`: time goes on, or, while it is held, the tape does. */
  update(dt: number): void {
    if (this.at === null) this.world.step(Math.max(0, dt * this.rate));
    else if (this.rate && dt) this.show(this.at + dt * this.rate);
  }

  /** Hold time. `rate` is 0 from now on: set it to run what was, on or back. */
  hold(): void {
    if (this.at !== null) return;
    this.at = this.time;
    this.rate = 0;
    this.shown = NaN;
    this.show(this.at);
  }

  /** While it is held: the world as it was at `time`, also between two ticks. */
  show(time: number): void {
    if (this.at === null) this.hold();
    if (!Number.isFinite(time)) throw new RangeError('Rewind: the time is no number');
    const t = (this.at = Math.min(this.last - 1e-9, Math.max(this.first, time)));
    if (t === this.shown) return;
    this.shown = t;
    const f = t / this.step, tick = Math.min(this.zero + this.tape.end - 1, Math.max(this.zero + this.tape.first, Math.floor(f + 1e-9) + 1));
    this.put(tick, Math.min(1 - 1e-9, Math.max(0, f + 1 - tick)));
  }

  /** Play on from the moment that is shown. What came after it hasn't happened. */
  go(rate = 1): void {
    if (this.at === null) { this.rate = rate; return; }
    this.show(this.at);
    const n = this.world.tick - this.zero;
    this.tape.cut(n);
    for (const k of Object.keys(this.rests)) if (+k > n) delete this.rests[+k];
    while (this.marks.length && this.marks[this.marks.length - 1].time > this.world.time + 1e-9) this.marks.pop();
    this.at = null;
    this.rate = rate;
  }

  /** Keep in mind that this happened now. From one of the world's events, or between two ticks. */
  mark(what: T): void { this.marks.push({ time: this.world.time, what }); }

  dispose(): void {
    this.ends();
    this.tape.clear();
    this.rests.length = this.marks.length = 0;
  }

  private keep(): void {
    const from = performance.now(), { world, tape } = this, s = world.snapshot();
    if (Number.isNaN(this.zero)) this.zero = s.tick;
    const { state, tick, bodies, joints, characters, ...head } = s;
    if (tick !== this.zero + tape.end) throw new Error('Rewind: the world went somewhere by itself; use `show` and `go` to change its time');
    this.head = head;
    const more = new StateWriter();
    for (const p of this.parts) more.put(Float64Array.from(p.save()));
    const extra = this.parts.length ? more.finish() : null, all = extra ? new Uint8Array(state.length + extra.length) : state;
    if (extra) { all.set(state); all.set(extra, state.length); }
    const n = tape.push(all), had = this.rests[n - 1];
    // The same lists are kept once, however many ticks they are good for.
    this.rests[n] = had && had.world === state.length && same(had.bodies, bodies) && same(had.joints, joints) && !characters.length && !had.characters.length ? had
      : { bodies: had && same(had.bodies, bodies) ? had.bodies : bodies, joints: had && same(had.joints, joints) ? had.joints : joints, characters, world: state.length };
    if (tape.first > 0) for (let i = tape.first - 1; i >= 0 && this.rests[i]; i--) delete this.rests[i];
    while (this.marks.length && this.marks[0].time < this.first - 10) this.marks.shift();
    this.cost += (performance.now() - from - this.cost) * 0.05;
  }

  private put(tick: number, alpha: number): void {
    const n = tick - this.zero, all = this.tape.get(n), rest = this.rests[n], state = all.slice(0, rest.world);
    // The world's first number is the time that is left over: where between its last two ticks it is seen.
    new DataView(state.buffer).setFloat64(8, alpha * this.step, true);
    this.world.restore({ ...this.head!, tick, state, bodies: rest.bodies, joints: rest.joints, characters: rest.characters } as PhysicsSnapshot);
    if (!this.parts.length) return;
    const more = new StateReader(all.subarray(rest.world));
    for (const p of this.parts) p.load(more.floats());
  }
}
