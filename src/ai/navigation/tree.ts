/**
 * Behaviour trees: what somebody does next, as data one can read. The data they work on has a type, a running tree can be
 * stopped, saved and gone on with, and after every tick it can say what it is doing and why not something else.
 */

export type BehaviorOutcome = 'success' | 'failure' | 'running';

/** Memory of one node: plain data, kept in saves. */
type Note = Record<string, unknown>;

/** What a leaf does. `M` is what it has to remember while it runs: plain data only. */
export interface BehaviorAct<D, M extends object = object> {
  /** Called once when it begins. What it returns is remembered until it ends. */
  start?(data: D): M;
  /** Called every tick, the first included. */
  run(data: D, dt: number, memory: M): BehaviorOutcome;
  /** Called once when it ends, by itself or because something else is more important. */
  stop?(data: D, memory: M, why: 'success' | 'failure' | 'stopped'): void;
}

export interface BehaviorNodeView {
  /** Where it is in the tree: `0.2.1`. */
  path: string;
  kind: string;
  name: string;
  /** How it ended in the last tick, or null if it wasn't asked. */
  last: BehaviorOutcome | null;
  /** More about it: a check's answer, the seconds left. */
  detail?: string;
  children: BehaviorNodeView[];
}

export interface BehaviorTreeView {
  /** The leaf that runs, or the one that ended last. */
  decision: string | null;
  /** The names from the root down to it. */
  way: string[];
  /** Why this and nothing before it. */
  why: string[];
  outcome: BehaviorOutcome | null;
  root: BehaviorNodeView;
}

export interface BehaviorTreeState {
  format: 1;
  /** Of the tree's shape: a state fits only the tree it came from. */
  shape: string;
  clock: number;
  running: boolean;
  notes: [string, Note][];
  last: [string, BehaviorOutcome][];
  detail: [string, string][];
}

interface Run<D> {
  data: D;
  dt: number;
  clock: number;
  notes: Map<string, Note>;
  last: Map<string, BehaviorOutcome>;
  detail: Map<string, string>;
  /** Stops what a more important act is about to replace. */
  takeOver: (() => void) | null;
}

/** One node. Make them with {@link behaviors}. */
export interface Behavior<D> {
  readonly kind: string;
  readonly name: string;
  readonly children: readonly Behavior<D>[];
  /** @internal */
  tick(r: Run<D>, at: string): BehaviorOutcome;
  /** @internal Stop what runs below. */
  halt(r: Run<D>, at: string): void;
}

type Tick<D> = (r: Run<D>, at: string) => BehaviorOutcome;

function ask<D>(n: Behavior<D>, r: Run<D>, at: string): BehaviorOutcome {
  const out = n.tick(r, at);
  r.last.set(at, out);
  return out;
}

function node<D>(kind: string, name: string, children: readonly Behavior<D>[], tick: Tick<D>, end?: (r: Run<D>, at: string) => void): Behavior<D> {
  return {
    kind, name, children, tick,
    halt(r, at) {
      children.forEach((c, i) => c.halt(r, `${at}.${i}`));
      end?.(r, at);
      r.notes.delete(at);
    },
  };
}

/** The building blocks for trees over one type of data: `const b = behaviors<Officer>()`. */
export function behaviors<D>() {
  type B = Behavior<D>;
  const time = (s: number): number => {
    if (!(s >= 0) || !Number.isFinite(s)) throw new RangeError('Invalid time in a behaviour tree');
    return s;
  };
  return {
    /**
     * The first child that doesn't fail. Those before it are asked again every tick: when one wants to run, it takes over.
     * An act with a `start` begins only after the one it replaces has been stopped.
     */
    select: (name: string, ...children: B[]): B =>
      node('select', name, children, (r, at) => {
        let old = r.notes.get(at)?.at as number | undefined;
        const outer = r.takeOver, halt = (): void => {
          if (old !== undefined) children[old].halt(r, `${at}.${old}`);
          old = undefined;
        };
        for (let i = 0; i < children.length; i++) {
          r.takeOver = old === undefined || i >= old ? outer : () => {
            outer?.();
            halt();
          };
          const out = ask(children[i], r, `${at}.${i}`);
          r.takeOver = outer;
          if (out === 'failure') continue;
          if (old !== undefined && old > i) halt();
          if (out === 'running') r.notes.set(at, { at: i });
          else r.notes.delete(at);
          return out;
        }
        r.notes.delete(at);
        return 'failure';
      }),
    /** One child after the other, until one fails. Goes on with the one that was running. */
    sequence: (name: string, ...children: B[]): B =>
      node('sequence', name, children, (r, at) => {
        for (let i = (r.notes.get(at)?.at as number | undefined) ?? 0; i < children.length; i++) {
          const out = ask(children[i], r, `${at}.${i}`);
          if (out === 'success') continue;
          if (out === 'running') r.notes.set(at, { at: i });
          else r.notes.delete(at);
          return out;
        }
        r.notes.delete(at);
        return 'success';
      }),
    /** All children at the same time. Fails, and stops the others, when one fails; done when all are. */
    together: (name: string, ...children: B[]): B =>
      node('together', name, children, (r, at) => {
        const done = new Set((r.notes.get(at)?.done as number[] | undefined) ?? []);
        for (let i = 0; i < children.length; i++) {
          if (done.has(i)) continue;
          const out = ask(children[i], r, `${at}.${i}`);
          if (out === 'failure') {
            children.forEach((c, k) => k !== i && c.halt(r, `${at}.${k}`));
            r.notes.delete(at);
            return 'failure';
          }
          if (out === 'success') done.add(i);
        }
        if (done.size === children.length) {
          r.notes.delete(at);
          return 'success';
        }
        r.notes.set(at, { done: [...done] });
        return 'running';
      }),
    /** Runs its child only while something is true. Asked again every tick. */
    when: (name: string, test: (data: D) => boolean, child: B): B =>
      node('when', name, [child], (r, at) => {
        const yes = test(r.data);
        r.detail.set(at, yes ? 'yes' : 'no');
        if (yes) return ask(child, r, `${at}.0`);
        child.halt(r, `${at}.0`);
        return 'failure';
      }),
    /** Is it true now? */
    check: (name: string, test: (data: D) => boolean): B =>
      node('check', name, [], (r, at) => {
        const yes = test(r.data);
        r.detail.set(at, yes ? 'yes' : 'no');
        return yes ? 'success' : 'failure';
      }),
    /** Do something, over one tick or many. */
    act: <M extends object>(name: string, act: BehaviorAct<D, M> | ((data: D, dt: number) => BehaviorOutcome | void)): B => {
      const a: BehaviorAct<D, M> = typeof act === 'function' ? { run: (d, dt) => act(d, dt) ?? 'success' } : act;
      const end = (r: Run<D>, at: string, why: 'success' | 'failure' | 'stopped'): void => {
        const m = r.notes.get(at);
        if (!m) return;
        r.notes.delete(at);
        a.stop?.(r.data, m as M, why);
      };
      return node('act', name, [], (r, at) => {
        let m = r.notes.get(at);
        if (!m) {
          // What it takes the place of has to let go first, or it would stop what has just begun.
          if (a.start) r.takeOver?.();
          r.notes.set(at, (m = (a.start?.(r.data) ?? {}) as Note));
        }
        const out = a.run(r.data, r.dt, m as M);
        if (out !== 'running') end(r, at, out);
        return out;
      }, (r, at) => end(r, at, 'stopped'));
    },
    /** Do nothing for a while. */
    wait: (seconds: number): B =>
      node('wait', `wait ${time(seconds)} s`, [], (r, at) => {
        let m = r.notes.get(at) as { until: number } | undefined;
        if (!m) r.notes.set(at, (m = { until: r.clock + seconds }));
        const left = m.until - r.clock;
        r.detail.set(at, `${Math.max(0, left).toFixed(1)} s left`);
        if (left > 1e-9) return 'running';
        r.notes.delete(at);
        return 'success';
      }),
    /** Success for failure, and the other way round. */
    not: (child: B): B =>
      node('not', child.name, [child], (r, at) => {
        const out = ask(child, r, `${at}.0`);
        return out === 'running' ? out : out === 'success' ? 'failure' : 'success';
      }),
    /** Its child's failure is no failure. */
    optional: (child: B): B => node('optional', child.name, [child], (r, at) => (ask(child, r, `${at}.0`) === 'running' ? 'running' : 'success')),
    /** Again and again, once a tick at most, until it fails or has been done `times` times. */
    repeat: (times: number, child: B): B => {
      if (!(times >= 1)) throw new RangeError('Repeat something at least once');
      return node('repeat', child.name, [child], (r, at) => {
        const m = (r.notes.get(at) as { done: number } | undefined) ?? { done: 0 }, out = ask(child, r, `${at}.0`);
        if (out === 'failure') {
          r.notes.delete(at);
          return out;
        }
        if (out === 'success') m.done++;
        r.detail.set(at, `${m.done} of ${times === Infinity ? 'many' : times}`);
        if (m.done < times) {
          r.notes.set(at, m);
          return 'running';
        }
        r.notes.delete(at);
        return 'success';
      });
    },
    /** Fails if its child takes longer than this. */
    within: (seconds: number, child: B): B =>
      node('within', `${child.name} within ${time(seconds)} s`, [child], (r, at) => {
        let m = r.notes.get(at) as { until: number } | undefined;
        if (!m) r.notes.set(at, (m = { until: r.clock + seconds }));
        r.detail.set(at, `${Math.max(0, m.until - r.clock).toFixed(1)} s left`);
        if (r.clock > m.until + 1e-9) {
          child.halt(r, `${at}.0`);
          r.notes.delete(at);
          return 'failure';
        }
        const out = ask(child, r, `${at}.0`);
        if (out !== 'running') r.notes.delete(at);
        return out;
      }),
    /** After its child has ended it fails for this long. */
    cooldown: (seconds: number, child: B): B => {
      const n = node<D>('cooldown', child.name, [child], (r, at) => {
        const until = r.notes.get(at)?.until as number | undefined;
        if (until !== undefined && r.clock < until - 1e-9) {
          r.detail.set(at, `not for ${(until - r.clock).toFixed(1)} s`);
          return 'failure';
        }
        const out = ask(child, r, `${at}.0`);
        r.notes.set(at, out === 'running' ? { busy: true } : { until: r.clock + time(seconds) });
        return out;
      });
      return {
        ...n,
        // Being stopped is an end as well, and the time goes on.
        halt(r, at) {
          child.halt(r, `${at}.0`);
          if (r.notes.get(at)?.busy) r.notes.set(at, { until: r.clock + seconds });
        },
      };
    },
  };
}

/** A tree at work for one character. */
export class BehaviorTree<D> {
  private clock = 0;
  private busy = false;
  private readonly notes = new Map<string, Note>();
  private last = new Map<string, BehaviorOutcome>();
  private detail = new Map<string, string>();
  private readonly shape: string;
  private ticking = false;

  constructor(readonly root: Behavior<D>, public data: D) {
    const shape = (n: Behavior<D>): string => `${n.kind}:${n.name}(${n.children.map(shape).join()})`;
    this.shape = shape(root);
  }

  get running(): boolean {
    return this.busy;
  }

  private run(dt: number): Run<D> {
    return { data: this.data, dt, clock: this.clock, notes: this.notes, last: this.last, detail: this.detail, takeOver: null };
  }

  /** Go through the tree once: every node is asked at most once. */
  tick(dt: number): BehaviorOutcome {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Invalid time step');
    if (this.ticking) throw new Error('A behaviour tree can’t be ticked from its own behaviours');
    this.clock += dt;
    this.last = new Map();
    this.detail = new Map();
    this.ticking = true;
    try {
      const out = ask(this.root, this.run(dt), '0');
      this.busy = out === 'running';
      return out;
    } finally {
      this.ticking = false;
    }
  }

  /** Stop whatever is running, and tell it so. The next tick begins from the top. */
  stop(): void {
    this.root.halt(this.run(0), '0');
    this.busy = false;
    this.last.clear();
    this.detail.clear();
  }

  /** What it did in the last tick, and why. */
  inspect(): BehaviorTreeView {
    const view = (n: Behavior<D>, path: string): BehaviorNodeView => ({
      path, kind: n.kind, name: n.name, last: this.last.get(path) ?? null, ...(this.detail.has(path) && { detail: this.detail.get(path)! }), children: n.children.map((c, i) => view(c, `${path}.${i}`)),
    });
    const root = view(this.root, '0'), way: string[] = [], why: string[] = [];
    let decision: string | null = null;
    // Down along what counted: what runs, or else what was asked last.
    for (let n: BehaviorNodeView | undefined = root.last ? root : undefined; n; ) {
      if (n.kind !== 'not' && n.kind !== 'optional') way.push(n.name);
      if (n.kind === 'when' && n.last !== 'failure') why.push(`${n.name}: yes`);
      const asked: BehaviorNodeView[] = n.children.filter((c) => c.last), on: BehaviorNodeView | undefined = asked.find((c) => c.last === 'running') ?? asked[asked.length - 1];
      if (n.kind === 'select') for (const c of asked) if (c !== on) why.push(c.detail && c.kind === 'when' ? `${c.name}: ${c.detail}` : `not ${c.name}${reason(c)}`);
      if (n.kind === 'sequence') for (const c of asked) if (c !== on && c.kind === 'check') why.push(`${c.name}: ${c.detail}`);
      if (!on) decision = n.name;
      n = on;
    }
    return { decision, way, why, outcome: this.last.get('0') ?? null, root };
  }

  /** Where it is, as plain data. Its `data` is the game's to save. */
  save(): BehaviorTreeState {
    return { format: 1, shape: this.shape, clock: this.clock, running: this.busy, notes: [...this.notes].map(([at, n]) => [at, structuredClone(n)]), last: [...this.last], detail: [...this.detail] };
  }

  /** Go on from a saved state, without starting anything again. */
  restore(state: BehaviorTreeState): void {
    if (state?.format !== 1) throw new RangeError('Not a state of a behaviour tree this version can read');
    if (state.shape !== this.shape) throw new RangeError('This state is from another behaviour tree');
    this.clock = state.clock;
    this.busy = state.running;
    this.notes.clear();
    for (const [at, n] of state.notes) this.notes.set(at, structuredClone(n));
    this.last = new Map(state.last);
    this.detail = new Map(state.detail);
  }
}

/** Why a branch didn't come to anything: the first thing in it that said no. */
function reason(n: BehaviorNodeView): string {
  if (n.last !== 'failure') return '';
  if (n.detail) return ` (${n.kind === 'check' || n.kind === 'when' ? `${n.name}: ${n.detail}` : n.detail})`;
  const c = n.children.find((k) => k.last === 'failure');
  return c ? (c.detail || c.children.length ? reason(c) : ` (${c.name} failed)`) : '';
}
