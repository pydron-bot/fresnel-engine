/**
 * What a character can do and how it gets from one thing to the next (`AnimGraph`), as plain data that can be stored,
 * sent and shown: layers of states, a motion or a blend of motions in each, and the conditions that lead on.
 *
 * `compileGraph` checks it against a library, so that a wrong name is found when the game starts and not in play.
 */
import type { AnimLibrary, AnimMotion } from './motion';

export type AnimValue = number | boolean;
export type AnimParams = Record<string, AnimValue>;

/** A clip by name, motions blended along one number or two, or a motion at another speed. */
export type AnimNode = string | AnimBlend | AnimBlend2 | AnimRate;

/** Along one number: at each of the places its motion alone, between two of them both. */
export interface AnimBlend {
  readonly by: string;
  /** Rising. */
  readonly at: readonly (readonly [number, AnimNode])[];
  /** Seconds the blend takes to follow a jump of the number (default 0.12). */
  readonly follow?: number;
}

/** On a plane, such as speed ahead by speed to the side: the nearer, the more. */
export interface AnimBlend2 {
  readonly by: readonly [string, string];
  readonly at: readonly (readonly [number, number, AnimNode])[];
  readonly follow?: number;
}

/** A motion played faster, slower or, below 0, backwards. */
export interface AnimRate {
  readonly play: AnimNode;
  readonly rate: number | string;
}

export interface AnimState {
  /** Null in an upper layer: it lets the layers below through. */
  readonly motion: AnimNode | null;
  /** Where to go once the motion is over. A motion that goes round is never over. */
  readonly next?: string;
  /** Seconds the way to `next` takes (default 0.2). */
  readonly fade?: number;
}

/** What has to hold of a number or a switch. All of `above`, `below` and `is` that are there. */
export type AnimTest = boolean | { readonly above?: number; readonly below?: number; readonly is?: number };

export interface AnimTransition {
  /** The state or states it leaves, or `*` for any but the one it leads to. */
  readonly from: string | readonly string[];
  readonly to: string;
  /** All of them. A trigger (see {@link AnimGraph.triggers}) is used up by the change it causes. */
  readonly when?: Readonly<Record<string, AnimTest>>;
  /** Not before this share of the motion is over, 0 … 1; of each round, for one that goes round. */
  readonly after?: number;
  /** Seconds (default 0.2). */
  readonly fade?: number;
  /** Where the new motion starts, 0 … 1 (default 0), or `keep`: at the same point of the step. */
  readonly at?: number | 'keep';
}

export interface AnimLayer {
  readonly name: string;
  readonly states: Readonly<Record<string, AnimState>>;
  readonly start: string;
  readonly transitions?: readonly AnimTransition[];
  /** The bones it moves, each with all that hangs on it (default all). */
  readonly bones?: readonly string[];
  /** On top of what is below instead of in its place: the difference to the motion's first pose. */
  readonly add?: boolean;
  /** How much of it shows, 0 … 1, or the number that says so (default 1). */
  readonly weight?: number | string;
}

export interface AnimGraph<P extends AnimParams = AnimParams> {
  /** The numbers and switches the game sets, with their values at the start. */
  readonly params: P;
  /** Switches that go back to off once a transition has used them, or at the end of the update they were set for. */
  readonly triggers?: readonly (keyof P & string)[];
  /** The first one carries the character over the ground; the others lie on top, in order. */
  readonly layers: readonly AnimLayer[];
}

// ---- Compiled: names are numbers, trees are lists.

export interface LeafPlan {
  readonly motion: AnimMotion;
  /** Its number among the leaves that keep their own time, or −1 when it keeps step with the others. */
  readonly clock: number;
}

export interface NodePlan {
  readonly kind: 'leaf' | 'blend' | 'plane' | 'rate';
  /** Leaf: which one. */
  readonly leaf: number;
  readonly children: readonly NodePlan[];
  /** Blends: the parameters, and the places flat. */
  readonly params: readonly number[];
  readonly places: Float64Array;
  /** Plane: per pair of places, 1 / squared distance. */
  readonly pairs: Float64Array;
  /** Blends: where the followed value is kept, and how fast it follows. */
  readonly slot: number;
  readonly follow: number;
  readonly rate: number;
}

export interface TransitionPlan {
  readonly to: number;
  readonly tests: readonly { param: number; above: number; below: number; is: number | null; trigger: boolean }[];
  readonly after: number;
  readonly fade: number;
  readonly at: number;
  readonly keep: boolean;
}

export interface StatePlan {
  readonly name: string;
  readonly root: NodePlan | null;
  readonly leaves: readonly LeafPlan[];
  readonly clocks: number;
  readonly slots: number;
  /** Whether it goes round: the leaves in step do, or without any the first leaf does. */
  readonly loop: boolean;
  /** Whether its progress is the common step's, or the first leaf's own. */
  readonly inStep: boolean;
  readonly transitions: readonly TransitionPlan[];
}

export interface LayerPlan {
  readonly name: string;
  readonly states: readonly StatePlan[];
  readonly start: number;
  /** Bones, parents first; null for all. */
  readonly mask: Int16Array | null;
  readonly add: boolean;
  readonly weight: number;
  readonly weightParam: number;
  readonly maxLeaves: number;
  readonly maxClocks: number;
  readonly maxSlots: number;
  /** Nodes on the longest way down to a motion. */
  readonly depth: number;
}

export interface GraphPlan {
  readonly library: AnimLibrary;
  readonly params: readonly string[];
  readonly defaults: Float64Array;
  readonly switches: Uint8Array;
  readonly triggers: Uint8Array;
  readonly layers: readonly LayerPlan[];
  /** Everything a saved state depends on, in words. */
  readonly shape: string;
}

const seconds = (v: number | undefined, or: number, where: string): number => {
  const s = v ?? or;
  if (!(s >= 0) || !Number.isFinite(s)) throw new RangeError(`${where}: seconds must be 0 or more`);
  return s;
};

const depthOf = (n: NodePlan): number => 1 + Math.max(0, ...n.children.map(depthOf));

export function compileGraph(library: AnimLibrary, graph: AnimGraph): GraphPlan {
  const params = Object.keys(graph.params);
  const defaults = Float64Array.from(params, (p) => Number(graph.params[p]));
  if (defaults.some((v) => !Number.isFinite(v))) throw new RangeError('Every parameter needs a number or a switch to start with');
  const switches = Uint8Array.from(params, (p) => (typeof graph.params[p] === 'boolean' ? 1 : 0));
  const paramOf = (name: string, where: string, want?: 'number'): number => {
    const i = params.indexOf(name);
    if (i < 0) throw new RangeError(`${where}: there is no parameter called ${name}`);
    if (want && switches[i]) throw new RangeError(`${where}: ${name} is a switch, not a number`);
    return i;
  };
  const triggers = new Uint8Array(params.length);
  for (const t of graph.triggers ?? []) {
    const i = paramOf(t, 'triggers');
    if (!switches[i]) throw new RangeError(`${t} is a trigger, so it must be a switch`);
    triggers[i] = 1;
  }
  if (!graph.layers.length) throw new RangeError('A graph needs a layer');

  const names = new Set<string>();
  const layers = graph.layers.map((layer, li): LayerPlan => {
    if (names.has(layer.name)) throw new RangeError(`Two layers are called ${layer.name}`);
    names.add(layer.name);
    if (li === 0 && (layer.bones || layer.add || layer.weight !== undefined)) throw new RangeError(`${layer.name} is the first layer, so it moves all bones, whole and alone`);
    const stateNames = Object.keys(layer.states);
    const stateOf = (name: string, where: string): number => {
      const i = stateNames.indexOf(name);
      if (i < 0) throw new RangeError(`${layer.name}: ${where} names the state ${name}, which isn't there`);
      return i;
    };
    const states = stateNames.map((name, si): StatePlan => {
      const state = layer.states[name], where = `${layer.name}/${name}`;
      if (state.motion === null && li === 0) throw new RangeError(`${where}: the first layer always needs a motion`);
      const leaves: LeafPlan[] = [];
      let clocks = 0, slots = 0;
      const plan = (node: AnimNode): NodePlan => {
        const empty = { leaf: -1, children: [], params: [], places: new Float64Array(0), pairs: new Float64Array(0), slot: -1, follow: 0, rate: 1 };
        if (typeof node === 'string') {
          const motion = library.get(node);
          leaves.push({ motion, clock: motion.steps ? -1 : clocks++ });
          return { ...empty, kind: 'leaf', leaf: leaves.length - 1 };
        }
        if ('play' in node) {
          const byParam = typeof node.rate === 'string';
          if (!byParam && !Number.isFinite(node.rate)) throw new RangeError(`${where}: a rate must be a number`);
          return { ...empty, kind: 'rate', children: [plan(node.play)], params: byParam ? [paramOf(node.rate as string, where, 'number')] : [], rate: byParam ? 1 : (node.rate as number) };
        }
        const plane = typeof node.by !== 'string', dim = plane ? 2 : 1;
        if (!node.at.length) throw new RangeError(`${where}: a blend needs a motion`);
        const places = Float64Array.from(node.at.flatMap((e) => e.slice(0, dim) as number[]));
        if (places.some((v) => !Number.isFinite(v))) throw new RangeError(`${where}: a blend's places must be numbers`);
        const n = node.at.length, pairs = new Float64Array(plane ? n * n : 0);
        for (let i = 0; i < n; i++) {
          if (!plane) {
            if (i && places[i] <= places[i - 1]) throw new RangeError(`${where}: a blend's places must rise`);
            continue;
          }
          for (let j = 0; j < n; j++) {
            if (i === j) continue;
            const d = (places[i * 2] - places[j * 2]) ** 2 + (places[i * 2 + 1] - places[j * 2 + 1]) ** 2;
            if (!(d > 0)) throw new RangeError(`${where}: two motions of a blend are at the same place`);
            pairs[i * n + j] = 1 / d;
          }
        }
        const by = (plane ? node.by : [node.by]) as readonly string[];
        const slot = slots;
        slots += dim;
        return {
          ...empty, kind: plane ? 'plane' : 'blend', children: node.at.map((e) => plan(e[dim] as AnimNode)),
          params: by.map((p) => paramOf(p, where, 'number')), places, pairs, slot, follow: seconds(node.follow, 0.12, where),
        };
      };
      const root = state.motion === null ? null : plan(state.motion);
      const step = leaves.filter((l) => l.clock < 0);
      if (step.some((l) => l.motion.loop !== step[0].motion.loop)) throw new RangeError(`${where}: motions in step must all go round, or none`);
      const loop = (step[0] ?? leaves[0])?.motion.loop ?? true;
      if (state.next !== undefined && loop) throw new RangeError(`${where}: its motion goes round, so it never gets to ${state.next}`);
      const transitions: TransitionPlan[] = [];
      for (const t of layer.transitions ?? []) {
        const to = stateOf(t.to, 'a transition');
        const from = typeof t.from === 'string' ? [t.from] : t.from;
        for (const f of from) if (f !== '*') stateOf(f, 'a transition');
        if (from.includes('*') ? to === si : !from.includes(name)) continue;
        const tests = Object.entries(t.when ?? {}).map(([p, test]) => {
          const param = paramOf(p, where);
          if (typeof test === 'boolean') {
            if (!switches[param]) throw new RangeError(`${where}: ${p} is a number; say above, below or is`);
            return { param, above: -Infinity, below: Infinity, is: Number(test), trigger: test && !!triggers[param] };
          }
          if (switches[param]) throw new RangeError(`${where}: ${p} is a switch; say true or false`);
          return { param, above: test.above ?? -Infinity, below: test.below ?? Infinity, is: test.is ?? null, trigger: false };
        });
        if (t.after !== undefined && !(t.after >= 0 && t.after <= 1)) throw new RangeError(`${where}: after is a share, 0 to 1`);
        if (!tests.length && t.after === undefined) throw new RangeError(`${where}: the way to ${t.to} has no condition`);
        if (typeof t.at === 'number' && !(t.at >= 0 && t.at <= 1)) throw new RangeError(`${where}: at is a share, 0 to 1`);
        transitions.push({ to, tests, after: t.after ?? -1, fade: seconds(t.fade, 0.2, where), at: typeof t.at === 'number' ? t.at : 0, keep: t.at === 'keep' });
      }
      if (state.next !== undefined) transitions.push({ to: stateOf(state.next, `${name}'s next`), tests: [], after: 1, fade: seconds(state.fade, 0.2, where), at: 0, keep: false });
      return { name, root, leaves, clocks, slots, loop, inStep: step.length > 0, transitions };
    });
    let mask: Int16Array | null = null;
    if (layer.bones) {
      const inside = new Set<number>();
      for (const b of layer.bones) for (const i of library.skeleton.under(library.skeleton.bone(b))) inside.add(i);
      mask = Int16Array.from([...inside].sort((a, b) => a - b));
    }
    const weight = typeof layer.weight === 'number' ? layer.weight : 1;
    if (!(weight >= 0 && weight <= 1)) throw new RangeError(`${layer.name}: a weight is 0 to 1`);
    return {
      name: layer.name, states, start: stateOf(layer.start, 'start'), mask, add: layer.add ?? false, weight,
      weightParam: typeof layer.weight === 'string' ? paramOf(layer.weight, layer.name, 'number') : -1,
      maxLeaves: Math.max(1, ...states.map((s) => s.leaves.length)), maxClocks: Math.max(0, ...states.map((s) => s.clocks)), maxSlots: Math.max(0, ...states.map((s) => s.slots)),
      depth: Math.max(0, ...states.map((s) => (s.root ? depthOf(s.root) : 0))),
    };
  });
  const shape = JSON.stringify([params, [...library.skeleton.names], layers.map((l) => [l.name, l.states.map((s) => [s.name, s.clocks, s.slots])])]);
  return { library, params, defaults, switches, triggers, layers, shape };
}
