/**
 * One character's animation (`Animator`): plays an `AnimGraph` in fixed or free steps and gives the pose, the way
 * over the ground and what happened on it.
 *
 * - Changes don't jump. A state that starts takes over the pose and the speed of whatever was shown, also in the
 *   middle of the last change, and lets the difference die away (`AnimOffset`).
 * - The same calls give the same poses to the bit, and `save` goes on in the middle of a change.
 * - Playing makes no garbage.
 */
import { compileGraph, type AnimGraph, type AnimParams, type GraphPlan, type LayerPlan, type NodePlan, type StatePlan } from './graph';
import { addTravel, sampleMotion, travelOf, type AnimLibrary, type AnimTravel } from './motion';
import { addPose, AnimOffset, blendPose, blendSided, easeInOut, type AnimPose, type AnimSkeleton } from './pose';

export interface AnimEvent {
  readonly layer: string;
  readonly state: string;
  readonly motion: string;
  readonly name: string;
}

export interface AnimatorSave {
  readonly version: 1;
  readonly shape: string;
  readonly params: number[];
  readonly layers: {
    readonly state: number;
    readonly shown: number;
    readonly phase: number;
    readonly fresh: boolean;
    readonly passed: number;
    readonly clocks: number[];
    readonly slots: number[];
    readonly show: readonly [number, number, number, number];
    readonly offset: readonly [number, number, number[]];
    readonly carry: readonly [number, number, number];
    readonly speed: readonly [number, number, number];
    readonly out: number[];
    readonly before: number[];
    readonly h: number;
    readonly sides: number[];
  }[];
}

export interface AnimatorView {
  readonly layer: string;
  readonly state: string;
  /** Share of the motion that is over, 0 … 1. */
  readonly progress: number;
  /** Share of the last change that is still to come, 0 … 1. */
  readonly changing: number;
  /** The motions that make the pose, the heaviest first. */
  readonly motions: readonly { readonly name: string; readonly weight: number }[];
}

/** Changes a layer makes at most in one update, so that states that lead to each other can't hang the game. */
const HOPS = 4;
/** Rounds of a motion whose marks one update calls at most. */
const ROUNDS = 16;
/** A motion in step gives its marks from this weight on; one with a time of its own from half. */
const HEARD = 0.1;

const fract = (v: number): number => v - Math.floor(v);
const way: AnimTravel = { x: 0, z: 0, yaw: 0 };

class LayerRun {
  state: number;
  /** The last state with a motion: what still shows while the layer goes away. */
  shown: number;
  /** Progress of everything in step, 0 … 1. */
  phase = 0;
  fresh = true;
  /** How much of the motion went by in the last update, with its direction: for `after`. */
  passed = 0;
  readonly clocks: Float64Array;
  readonly slots: Float64Array;
  readonly offset: AnimOffset;
  /** How much the layer shows: from, to, time, seconds. */
  readonly show = new Float64Array([1, 1, 0, 0]);
  /** Ground speed left over from the last state, and the one shown last: x, z, turn. */
  readonly carry = new Float64Array(3);
  readonly speed = new Float64Array(3);
  readonly out: AnimPose;
  readonly before: AnimPose;
  /** Seconds between the two. 0: none shown yet, or it stood still. */
  h = 0;
  ready = false;

  /** Per bone of an upper layer: how it was turned against the ones below, four numbers. A last one of 0: not known. */
  readonly sides: Float64Array;

  readonly weights: Float64Array;
  readonly rates: Float64Array;
  readonly shares: Float64Array;
  private readonly deepWeight: Float64Array;
  private readonly deepRate: Float64Array;
  /** Rounds a second of everything in step. */
  pace = 0;

  constructor(readonly plan: LayerPlan, private readonly run: Animator, bones: number) {
    this.state = this.shown = plan.start;
    this.clocks = new Float64Array(plan.maxClocks);
    this.slots = new Float64Array(plan.maxSlots);
    this.weights = new Float64Array(plan.maxLeaves);
    this.rates = new Float64Array(plan.maxLeaves);
    this.shares = new Float64Array(plan.maxLeaves);
    this.offset = new AnimOffset(bones);
    this.sides = new Float64Array(plan.mask && !plan.add ? plan.mask.length * 4 : 0);
    this.deepWeight = new Float64Array(plan.depth + 1);
    this.deepRate = new Float64Array(plan.depth + 1);
    this.out = run.skeleton.pose();
    this.before = run.skeleton.pose();
    this.start(plan.start, 0, false);
    if (!this.now.root) this.show.fill(0);
  }

  get now(): StatePlan {
    return this.plan.states[this.shown];
  }

  get progress(): number {
    const s = this.now;
    return s.inStep ? this.phase : s.clocks ? this.clocks[0] : 0;
  }

  get visible(): number {
    const s = this.show;
    return s[2] >= s[3] ? s[1] : s[0] + (s[1] - s[0]) * easeInOut(s[2] / s[3]);
  }

  /** Point at a state without looking at what was shown. */
  start(state: number, at: number, keep: boolean): void {
    this.state = state;
    const s = this.plan.states[state];
    if (!s.root) return;
    this.shown = state;
    if (!keep) this.phase = at;
    this.clocks.fill(at);
    this.fresh = true;
    this.passed = 0;
    this.settle(s.root);
    this.weigh();
  }

  /** The followed values where their parameters are. */
  private settle(n: NodePlan): void {
    for (let k = 0; k < (n.slot < 0 ? 0 : n.params.length); k++) this.slots[n.slot + k] = this.run.values[n.params[k]];
    for (let k = 0; k < n.children.length; k++) this.settle(n.children[k]);
  }

  private followAll(n: NodePlan, dt: number): void {
    if (n.slot >= 0) {
      const k = n.follow > 0 ? 1 - Math.exp(-dt / n.follow) : 1;
      for (let i = 0; i < n.params.length; i++) this.slots[n.slot + i] += (this.run.values[n.params[i]] - this.slots[n.slot + i]) * k;
    }
    for (let i = 0; i < n.children.length; i++) this.followAll(n.children[i], dt);
  }

  /** Every leaf's weight and rate, and the common pace. */
  weigh(): void {
    const s = this.now;
    this.weights.fill(0);
    this.rates.fill(1);
    if (!s.root) return;
    this.deepWeight[0] = this.deepRate[0] = 1;
    this.share(s.root, 0);
    let sum = 0, pace = 0, way = 0, stride = 0, walks = true;
    for (let i = 0; i < s.leaves.length; i++) {
      if (s.leaves[i].clock >= 0 || this.weights[i] <= 0) continue;
      const m = s.leaves[i].motion;
      sum += this.weights[i];
      const rate = this.rates[i] * m.rate;
      pace += (this.weights[i] * rate) / m.duration;
      way += this.weights[i] * m.speed * rate;
      stride += this.weights[i] * m.speed * m.duration;
      walks &&= m.speed !== 0 && m.speed * m.duration * stride > 0;
    }
    // Between two gaits the step is as long as their blend, so its pace is what makes the blended speed of it.
    this.pace = walks && stride !== 0 ? way / stride : sum > 0 ? pace / sum : 0;
  }

  /**
   * Hands a node's weight and rate down to its leaves. Both lie in arrays by depth: as arguments they would be two
   * more numbers for the collector, for every node.
   */
  private share(n: NodePlan, depth: number): void {
    const w = this.deepWeight, r = this.deepRate, weight = w[depth], rate = r[depth];
    if (n.kind === 'leaf') {
      this.weights[n.leaf] = weight;
      this.rates[n.leaf] = rate;
      return;
    }
    r[depth + 1] = rate;
    if (n.kind === 'rate') {
      w[depth + 1] = weight;
      r[depth + 1] = rate * (n.params.length ? this.run.values[n.params[0]] : n.rate);
      return this.share(n.children[0], depth + 1);
    }
    const count = n.children.length, at = n.places;
    if (n.kind === 'blend') {
      const v = this.slots[n.slot];
      let i = 0;
      while (i < count - 1 && v > at[i + 1]) i++;
      const k = i === count - 1 ? 0 : Math.min(1, Math.max(0, (v - at[i]) / (at[i + 1] - at[i])));
      for (let c = 0; c < count; c++) {
        w[depth + 1] = weight * (c === i ? 1 - k : c === i + 1 ? k : 0);
        r[depth + 1] = rate;
        this.share(n.children[c], depth + 1);
      }
      return;
    }
    // On a plane: how far along the way to each other motion, the nearest to that motion counts (gradient bands).
    const x = this.slots[n.slot], y = this.slots[n.slot + 1];
    let sum = 0;
    for (let c = 0; c < count; c++) sum += band(n, c, x, y);
    for (let c = 0; c < count; c++) {
      w[depth + 1] = (weight * band(n, c, x, y)) / sum;
      r[depth + 1] = rate;
      this.share(n.children[c], depth + 1);
    }
  }

  /** Where each leaf is `ahead` seconds from now, as a share of its motion. */
  private find(ahead: number): void {
    const s = this.now;
    for (let i = 0; i < s.leaves.length; i++) {
      const { motion, clock } = s.leaves[i];
      const at = clock < 0 ? this.phase + this.pace * ahead : this.clocks[clock] + ((this.rates[i] * motion.rate) / motion.duration) * ahead;
      this.shares[i] = motion.loop ? (at === 1 && ahead === 0 ? 1 : fract(at)) : Math.min(1, Math.max(0, at));
    }
  }

  sample(ahead: number, out: AnimPose, first = false): void {
    const s = this.now, mask = this.plan.mask ?? undefined, tmp = this.run.scratch;
    if (first) this.shares.fill(0);
    else this.find(ahead);
    let sum = 0;
    for (let i = 0; i < s.leaves.length; i++) {
      const w = this.weights[i];
      if (w <= 1e-6) continue;
      sum += w;
      if (sum === w) sampleMotion(this.run.skeleton, s.leaves[i].motion, this.shares[i], out, mask);
      else {
        sampleMotion(this.run.skeleton, s.leaves[i].motion, this.shares[i], tmp, mask);
        blendPose(out, tmp, w / sum, mask);
      }
    }
  }

  /** The way on that is open, or −1. */
  private open(hops: number): number {
    const list = this.plan.states[this.state].transitions, v = this.run.values;
    next: for (let i = 0; i < list.length; i++) {
      const t = list[i];
      for (let k = 0; k < t.tests.length; k++) {
        const c = t.tests[k], x = v[c.param];
        if (!(x > c.above) && c.above !== -Infinity) continue next;
        if (!(x < c.below) && c.below !== Infinity) continue next;
        if (c.is !== null && x !== c.is) continue next;
      }
      if (t.after >= 0) {
        if (hops > 0 ? t.after > 0 : !this.reached(t.after)) continue;
      }
      return i;
    }
    return -1;
  }

  private reached(after: number): boolean {
    const s = this.now, p = this.progress;
    if (!s.loop) return this.passed < 0 ? 1 - p >= after : p >= after;
    // Went past it in the last update, over the end of the round too.
    const was = p - this.passed;
    return this.passed >= 0 ? Math.floor(p - after) > Math.floor(was - after) : Math.floor(p + after) < Math.floor(was + after);
  }

  /** Go where the conditions lead. */
  decide(): void {
    let fade = 0, at = 0, keep = false, to = -1;
    const from = this.state, phase = this.phase;
    for (let hops = 0; hops < HOPS; hops++) {
      const i = this.open(hops);
      if (i < 0) break;
      const t = this.plan.states[this.state].transitions[i];
      for (let k = 0; k < t.tests.length; k++) if (t.tests[k].trigger) this.run.values[t.tests[k].param] = 0;
      to = t.to;
      fade = hops ? Math.max(fade, t.fade) : t.fade;
      at = t.at;
      keep = t.keep;
      this.state = to;
    }
    if (to < 0) return;
    this.state = from;
    this.phase = phase;
    this.enter(to, fade, at, keep);
  }

  enter(to: number, fade: number, at: number, keep: boolean): void {
    const shows = this.plan.states[to].root !== null, was = this.visible;
    const wasGone = was <= 0 || !this.ready;
    this.start(to, at, keep);
    if (this.plan.mask || this.plan.add || !shows || this.show[1] === 0) {
      this.show[0] = was;
      this.show[1] = shows ? 1 : 0;
      this.show[2] = 0;
      this.show[3] = was === this.show[1] ? 0 : fade;
    }
    if (!shows) return;
    if (wasGone) return this.offset.clear();
    // What it did over the ground dies away with the pose.
    const h = this.h > 0 ? this.h : 1 / 60;
    this.travel(h, way);
    this.carry[0] = this.speed[0] - way.x / h;
    this.carry[1] = this.speed[1] - way.z / h;
    this.carry[2] = this.speed[2] - way.yaw / h;
    const a = this.run.next, b = this.run.after;
    this.sample(0, a);
    this.sample(h, b);
    this.offset.take(this.out, this.before, this.h, a, b, h, fade);
  }

  /** The way over the ground in the next `dt` seconds, without what is left from the last state. */
  travel(dt: number, out: AnimTravel): void {
    const s = this.now;
    let x = 0, z = 0, yaw = 0;
    for (let i = 0; i < s.leaves.length; i++) {
      const w = this.weights[i], { motion, clock } = s.leaves[i];
      if (w <= 1e-6 || (!motion.speed && !motion.path)) continue;
      const at = clock < 0 ? this.phase : this.clocks[clock];
      const by = clock < 0 ? this.pace * dt : ((this.rates[i] * motion.rate) / motion.duration) * dt;
      travelOf(motion, at, by, out);
      x += out.x * w;
      z += out.z * w;
      yaw += out.yaw * w;
    }
    out.x = x;
    out.z = z;
    out.yaw = yaw;
  }

  advance(dt: number, first: boolean): void {
    const s = this.now;
    this.show[2] = Math.min(this.show[3], this.show[2] + dt);
    if (!s.root) return;
    this.followAll(s.root, dt);
    this.weigh();
    if (first && dt > 0) {
      const o = this.offset, r = o.active ? 1 - (o.time + dt / 2) / o.seconds : 0, left = r > 0 ? r * r : 0;
      this.travel(dt, way);
      way.x += this.carry[0] * left * dt;
      way.z += this.carry[1] * left * dt;
      way.yaw += this.carry[2] * left * dt;
      this.speed[0] = way.x / dt;
      this.speed[1] = way.z / dt;
      this.speed[2] = way.yaw / dt;
      addTravel(this.run.travel, way.x, way.z, way.yaw);
    }
    this.call(dt);
    const was = this.progress;
    if (s.inStep) this.phase = wrap(this.phase + this.pace * dt, s.loop);
    let gone = this.pace * dt;
    for (let i = 0; i < s.leaves.length; i++) {
      const { motion, clock } = s.leaves[i];
      if (clock < 0) continue;
      const by = ((this.rates[i] * motion.rate) / motion.duration) * dt;
      this.clocks[clock] = wrap(this.clocks[clock] + by, motion.loop);
      if (clock === 0 && !s.inStep) gone = by;
    }
    // A motion that stops at its end keeps its direction, so that `after` knows which end it stands at.
    // A pause leaves it as it is: what the last step went past still counts.
    if (dt > 0) this.passed = s.loop ? gone : this.progress === was ? Math.sign(gone) * 1e-12 : gone;
    this.fresh = dt > 0 ? false : this.fresh;
    this.offset.advance(dt);
  }

  /** The marks the next `dt` seconds go over. */
  private call(dt: number): void {
    if (!(dt > 0) || !this.run.listening) return;
    const s = this.now;
    if (this.visible <= 0) return;
    let step = -1;
    for (let i = 0; i < s.leaves.length; i++) {
      if (s.leaves[i].clock < 0 && this.weights[i] >= HEARD && (step < 0 || this.weights[i] > this.weights[step])) step = i;
    }
    for (let i = 0; i < s.leaves.length; i++) {
      const { motion, clock } = s.leaves[i];
      if (!motion.marks.length || (clock < 0 ? i !== step : this.weights[i] <= 0.5)) continue;
      const a = clock < 0 ? this.phase : this.clocks[clock];
      const by = clock < 0 ? this.pace * dt : ((this.rates[i] * motion.rate) / motion.duration) * dt;
      if (!motion.loop) this.over(s, i, a, Math.min(1, Math.max(0, a + by)), this.fresh);
      else {
        let at = a, left = by, first = this.fresh;
        for (let k = 0; k < ROUNDS && left !== 0; k++) {
          const end = left > 0 ? Math.min(1, at + left) : Math.max(0, at + left);
          this.over(s, i, at, end, first);
          left -= end - at;
          if (Math.abs(left) < 1e-12) break;
          at = left > 0 ? 0 : 1;
          first = left < 0;
        }
      }
    }
  }

  /** The marks between two shares; `closed` with the first of them too, where the motion or a round begins. */
  private over(s: StatePlan, leaf: number, a: number, b: number, closed: boolean): void {
    const { marks, loop, name } = s.leaves[leaf].motion, n = marks.length;
    for (let k = 0; k < n; k++) {
      const m = marks[b >= a ? k : n - 1 - k], t = m.at;
      const begins = closed && (t === a || (loop && b >= a && a === 0 && t === 1));
      if (begins || (b >= a ? t > a && t <= b : t < a && t >= b)) this.run.call(this.plan.name, s.name, name, m.name);
    }
  }

  evaluate(dt: number): void {
    if (dt > 0 && this.ready) {
      this.before.set(this.out);
      this.h = dt;
    }
    if (this.now.root) this.sample(0, this.out);
    this.offset.apply(this.out, this.plan.mask ?? undefined);
    if (!this.ready) this.before.set(this.out);
    this.ready = true;
  }
}

const wrap = (v: number, loop: boolean): number => (loop ? fract(v) : Math.min(1, Math.max(0, v)));

function band(n: NodePlan, i: number, x: number, y: number): number {
  const at = n.places, count = n.children.length, px = x - at[i * 2], py = y - at[i * 2 + 1];
  let w = 1;
  for (let j = 0; j < count; j++) {
    if (j === i) continue;
    w = Math.min(w, 1 - (px * (at[j * 2] - at[i * 2]) + py * (at[j * 2 + 1] - at[i * 2 + 1])) * n.pairs[i * count + j]);
  }
  return Math.max(0, w);
}

export class Animator<P extends AnimParams = AnimParams> {
  readonly skeleton: AnimSkeleton;
  /** The pose now. Yours to read; write on a copy. */
  readonly pose: AnimPose;
  /** Where the last update carried the character, from where it stood. */
  readonly travel: AnimTravel = { x: 0, z: 0, yaw: 0 };
  /** Called for every mark that goes by, in order, before the pose is made. */
  onEvent: ((e: AnimEvent) => void) | null = null;

  /** @internal */ readonly values: Float64Array;
  /** @internal */ readonly scratch: AnimPose;
  /** @internal */ readonly next: AnimPose;
  /** @internal */ readonly after: AnimPose;
  private readonly plan: GraphPlan;
  private readonly layers: LayerRun[];
  private busy = false;

  /** `graph` as data, or the plan another animator of the same graph already has (`animator.shared`). */
  constructor(library: AnimLibrary, graph: AnimGraph<P> | AnimShared<P>) {
    this.plan = 'plan' in graph ? graph.plan : compileGraph(library, graph as unknown as AnimGraph);
    if (this.plan.library !== library) throw new RangeError('This plan was made for another library');
    this.skeleton = library.skeleton;
    this.pose = this.skeleton.pose();
    this.scratch = this.skeleton.pose();
    this.next = this.skeleton.pose();
    this.after = this.skeleton.pose();
    this.values = this.plan.defaults.slice();
    this.layers = this.plan.layers.map((l) => new LayerRun(l, this, this.skeleton.size));
    this.compose(0);
  }

  /** The checked graph, for the next character that uses it: a crowd compiles it once. */
  get shared(): AnimShared<P> {
    return { plan: this.plan };
  }

  /** @internal */
  get listening(): boolean {
    return this.onEvent !== null;
  }

  /** @internal */
  call(layer: string, state: string, motion: string, name: string): void {
    this.onEvent?.({ layer, state, motion, name });
  }

  private param(name: string): number {
    const i = this.plan.params.indexOf(name);
    if (i < 0) throw new RangeError(`There is no parameter called ${name}`);
    return i;
  }

  set<K extends keyof P & string>(name: K, value: P[K] extends boolean ? boolean : number): void {
    const i = this.param(name), v = Number(value);
    if (!Number.isFinite(v)) throw new RangeError(`${name} must be a number`);
    if (this.plan.switches[i] !== (typeof value === 'boolean' ? 1 : 0)) throw new RangeError(`${name} is a ${this.plan.switches[i] ? 'switch' : 'number'}`);
    this.values[i] = v;
  }

  get<K extends keyof P & string>(name: K): P[K] {
    const i = this.param(name);
    return (this.plan.switches[i] ? this.values[i] !== 0 : this.values[i]) as P[K];
  }

  /** Set a trigger. */
  fire(name: keyof P & string): void {
    const i = this.param(name);
    if (!this.plan.triggers[i]) throw new RangeError(`${name} is not a trigger`);
    this.values[i] = 1;
  }

  /** Go on by `dt` seconds. */
  update(dt: number): void {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError('A step is 0 s or longer');
    if (this.busy) throw new Error('An event may not update the animator it comes from');
    this.busy = true;
    try {
      this.travel.x = this.travel.z = this.travel.yaw = 0;
      if (dt > 0) for (let i = 0; i < this.layers.length; i++) this.layers[i].decide();
      for (let i = 0; i < this.layers.length; i++) this.layers[i].advance(dt, i === 0);
      if (dt > 0) for (let i = 0; i < this.values.length; i++) if (this.plan.triggers[i]) this.values[i] = 0;
      this.compose(dt);
    } finally {
      this.busy = false;
    }
  }

  private compose(dt: number): void {
    for (let i = 0; i < this.layers.length; i++) {
      const l = this.layers[i];
      if (i === 0) {
        l.evaluate(dt);
        this.pose.set(l.out);
        continue;
      }
      if (l.visible <= 0) {
        l.ready = false;
        l.sides.fill(0);
        continue;
      }
      l.evaluate(dt);
      this.lay(l);
    }
  }

  private layer(name?: string): LayerRun {
    const l = name === undefined ? this.layers[0] : this.layers.find((x) => x.plan.name === name);
    if (!l) throw new RangeError(`There is no layer called ${name}`);
    return l;
  }

  /** The state a layer is in (default the first). */
  state(layer?: string): string {
    const l = this.layer(layer);
    return l.plan.states[l.state].name;
  }

  /** Share of its motion that is over, 0 … 1. */
  progress(layer?: string): number {
    return this.layer(layer).progress;
  }

  /** Go to a state whatever the conditions say. */
  go(state: string, opts: { layer?: string; fade?: number; at?: number } = {}): void {
    const l = this.layer(opts.layer), i = l.plan.states.findIndex((s) => s.name === state);
    if (i < 0) throw new RangeError(`${l.plan.name} has no state called ${state}`);
    const fade = opts.fade ?? 0.2, at = opts.at ?? 0;
    if (!(fade >= 0) || !Number.isFinite(fade) || !(at >= 0 && at <= 1)) throw new RangeError('A fade is 0 s or longer, a start 0 to 1');
    l.enter(i, fade, at, false);
  }

  /** The way over the ground that is left until the first layer's motion ends; zero for one that goes round. */
  travelLeft(out: AnimTravel = { x: 0, z: 0, yaw: 0 }): AnimTravel {
    const l = this.layers[0];
    if (l.now.loop) out.x = out.z = out.yaw = 0;
    else l.travel(this.timeLeft(), out);
    return out;
  }

  /** Seconds until the first layer's motion ends at its present pace; infinite for one that goes round. */
  timeLeft(): number {
    const l = this.layers[0], s = l.now;
    if (s.loop) return Infinity;
    const leaf = s.leaves[0].motion, pace = s.inStep ? l.pace : (l.rates[0] * leaf.rate) / leaf.duration;
    return pace > 0 ? (1 - l.progress) / pace : pace < 0 ? l.progress / -pace : Infinity;
  }

  /** What it is doing and out of which motions, for a debug view. */
  inspect(): AnimatorView[] {
    return this.layers.map((l) => ({
      layer: l.plan.name,
      state: l.plan.states[l.state].name,
      progress: l.progress,
      changing: l.offset.active ? 1 - l.offset.time / l.offset.seconds : 0,
      motions: l.visible > 0 ? l.now.leaves.map((f, i) => ({ name: f.motion.name, weight: l.weights[i] })).filter((m) => m.weight > 1e-6).sort((a, b) => b.weight - a.weight) : [],
    }));
  }

  /** Everything, as plain JSON, also in the middle of a change. */
  save(): AnimatorSave {
    return {
      version: 1, shape: this.plan.shape, params: [...this.values],
      layers: this.layers.map((l) => ({
        state: l.state, shown: l.shown, phase: l.phase, fresh: l.fresh, passed: l.passed, clocks: [...l.clocks], slots: [...l.slots],
        show: [l.show[0], l.show[1], l.show[2], l.show[3]],
        offset: [l.offset.time, l.offset.seconds, l.offset.active ? [...l.offset.data] : []],
        carry: [l.carry[0], l.carry[1], l.carry[2]], speed: [l.speed[0], l.speed[1], l.speed[2]],
        out: l.ready ? [...l.out] : [], before: l.ready ? [...l.before] : [], h: l.h, sides: [...l.sides],
      })),
    };
  }

  /** Go on from a save of an animator with the same graph and skeleton. */
  restore(from: AnimatorSave): void {
    if (from.version !== 1 || from.shape !== this.plan.shape) throw new RangeError('This save is of another graph, skeleton or version');
    // Looked at first: a save that doesn't fit changes nothing.
    const list = (a: unknown, n: number, none = false): boolean => Array.isArray(a) && (a.length === n || (none && !a.length)) && a.every(Number.isFinite);
    const fits = list(from.params, this.values.length) && Array.isArray(from.layers) && from.layers.length === this.layers.length && from.layers.every((s, i) => {
      const l = this.layers[i], n = this.pose.length;
      const share = (v: number): boolean => v >= 0 && v <= 1;
      return !!s && [s.state, s.shown].every((v) => Number.isInteger(v) && v >= 0 && v < l.plan.states.length) && (s.state === s.shown || !l.plan.states[s.state].root) &&
        list([s.phase, s.passed, s.h], 3) && share(s.phase) && list(s.clocks, l.clocks.length) && s.clocks.every(share) && typeof s.fresh === 'boolean' &&
        list(s.slots, l.slots.length) && list(s.show, l.show.length) && Array.isArray(s.offset) && list(s.offset.slice(0, 2), 2) && list(s.offset[2], l.offset.data.length, true) &&
        list(s.carry, l.carry.length) && list(s.speed, l.speed.length) && list(s.out, n, true) && list(s.before, s.out.length) && list(s.sides, l.sides.length);
    });
    if (!fits) throw new RangeError('This save is damaged');
    this.values.set(from.params);
    this.travel.x = this.travel.z = this.travel.yaw = 0;
    from.layers.forEach((s, i) => {
      const l = this.layers[i];
      l.state = s.state;
      l.shown = s.shown;
      l.phase = s.phase;
      l.fresh = s.fresh;
      l.passed = s.passed;
      l.clocks.set(s.clocks);
      l.slots.set(s.slots);
      l.show.set(s.show);
      [l.offset.time, l.offset.seconds] = s.offset;
      if (s.offset[2].length) l.offset.data.set(s.offset[2]);
      l.carry.set(s.carry);
      l.speed.set(s.speed);
      l.ready = s.out.length > 0;
      if (l.ready) {
        l.out.set(s.out);
        l.before.set(s.before);
      }
      l.h = s.h;
      l.sides.set(s.sides);
      l.weigh();
    });
    // The pose shown when it was saved, from the layers' own.
    this.pose.set(this.layers[0].out);
    for (let i = 1; i < this.layers.length; i++) this.lay(this.layers[i]);
  }

  /** One upper layer onto the pose, as it was shown last. */
  private lay(l: LayerRun): void {
    if (l.visible <= 0) return;
    const k = l.visible * (l.plan.weightParam >= 0 ? Math.min(1, Math.max(0, this.values[l.plan.weightParam])) : l.plan.weight);
    const mask = l.plan.mask ?? undefined;
    if (!l.plan.add) return mask ? blendSided(this.pose, l.out, k, mask, l.sides) : blendPose(this.pose, l.out, k);
    l.sample(0, this.next, true);
    addPose(this.pose, l.out, this.next, k, mask);
  }
}

/** A graph already checked, for many characters. */
export interface AnimShared<P extends AnimParams = AnimParams> {
  readonly plan: GraphPlan;
  readonly params?: P;
}
