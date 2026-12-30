import { parseProjectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';

export const labels = {
  start: 'Start',
  touch: 'Touch',
  timer: 'Timer',
  counter: 'Counter',
  condition: 'Condition',
  move: 'Move',
  sound: 'Play sound',
  scene: 'Start scene',
  level: 'Change level',
};
export const cues = { bell: 784, click: 440, bass: 196 };
export type BlockKind = keyof typeof labels;
export type Block = { id: string; x: number; y: number } & (
  | { kind: 'start' }
  | { kind: 'touch'; radius: number }
  | { kind: 'timer'; seconds: number }
  | { kind: 'counter'; add: number }
  | { kind: 'condition'; atLeast: number }
  | { kind: 'move'; height: number; degrees: number }
  | { kind: 'sound'; cue: keyof typeof cues }
  | { kind: 'scene' | 'level'; target: ProjectRef<'entities'> }
);
export type Wire = { from: string; to: string; port: 'next' | 'no' };
export type LogicFile = { format: 'fresnel-logic-v1'; blocks: Block[]; wires: Wire[] };
export const portOf = (wire: Wire) => wire.from + '/' + wire.port;
export const source = (b: Block) => b.kind === 'start' || b.kind === 'touch';
export const exit = (b: Block) => b.kind === 'scene' || b.kind === 'level';
export function checkGraph(raw: unknown): asserts raw is LogicFile {
  const g = raw as LogicFile;
  if (
    g?.format !== 'fresnel-logic-v1' ||
    !Array.isArray(g.blocks) ||
    !Array.isArray(g.wires) ||
    g.blocks.length > 64 ||
    g.wires.length > 128
  )
    throw Error('Use up to 64 blocks and 128 wires.');
  const number = (value: number, key: string, min: number, max: number) => {
    if (!Number.isFinite(value) || value < min || value > max)
      throw Error(key + ' must be between ' + min + ' and ' + max + '.');
  };
  const blocks = new Map<string, Block>();
  for (const b of g.blocks) {
    if (!b || typeof b.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(b.id) || blocks.has(b.id))
      throw Error('Each block needs its own ID.');
    blocks.set(b.id, b);
    number(b.x, 'Horizontal position', 0, 6000);
    number(b.y, 'Vertical position', 0, 6000);
    switch (b.kind) {
      case 'start':
        break;
      case 'touch':
        number(b.radius, 'Contact radius', 0.05, 50);
        break;
      case 'timer':
        number(b.seconds, 'Delay', 0.05, 600);
        break;
      case 'counter':
        number(b.add, 'Count change', -1000, 1000);
        break;
      case 'condition':
        number(b.atLeast, 'Threshold', -1e6, 1e6);
        break;
      case 'move':
        number(b.height, 'Lift', -100, 100);
        number(b.degrees, 'Turn', -360, 360);
        break;
      case 'sound':
        if (typeof b.cue !== 'string' || !Object.hasOwn(cues, b.cue)) throw Error('Pick a sound.');
        break;
      case 'level':
      case 'scene': {
        const ref = parseProjectRef(b.target);
        if (ref?.kind !== 'entities' || ref.dependency)
          throw Error('Choose a component scene for ' + labels[b.kind] + '.');
        break;
      }
      default:
        throw Error('Unknown logic block.');
    }
  }
  const outputs = new Map<string, string>();
  for (const w of g.wires) {
    const a = blocks.get(w?.from),
      b = blocks.get(w?.to);
    if (
      !a ||
      !b ||
      source(b) ||
      exit(a) ||
      !(w.port === 'next' || (w.port === 'no' && a.kind === 'condition'))
    )
      throw Error('Connect an output to a valid input.');
    if (outputs.has(portOf(w))) throw Error('Each output takes one wire.');
    outputs.set(portOf(w), w.to);
  }
  const visiting = new Set<string>(),
    done = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id)) throw Error('Put a timer in the loop.');
    if (done.has(id) || blocks.get(id)?.kind === 'timer') return;
    visiting.add(id);
    for (const port of ['next', 'no']) {
      const to = outputs.get(id + '/' + port);
      if (to) visit(to);
    }
    visiting.delete(id);
    done.add(id);
  }
  for (const id of blocks.keys()) visit(id);
}
export const logicKind: ProjectDocumentKind = {
  kind: 'logic',
  label: 'Logic graph',
  folder: 'Logic',
  extension: 'logic.json',
  check: checkGraph,
  describe: (file: LogicFile) => file.blocks.length + ' blocks · ' + file.wires.length + ' wires',
};
export type Travel = { kind: 'scene' | 'level'; target: ProjectRef<'entities'> };
export type Pulse = { wire: Wire; count: number };
export interface GraphActions {
  move(height: number, degrees: number): void;
  sound(cue: keyof typeof cues): void;
  travel(change: Travel): void;
  pulse?(p: Pulse): void;
}
/** One instance per behavior. Timers are delays, with at most one pending tick per timer.
 * All time is simulation time, so pausing and stopping own the entire lifetime. */
export function runGraph(file: LogicFile) {
  checkGraph(file);
  const blocks = new Map(file.blocks.map((b) => [b.id, b]));
  const wires = new Map(file.wires.map((w) => [portOf(w), w]));
  const inputs = file.blocks.filter(source),
    inside = new Set<string>(),
    due = new Map<string, number>();
  let count = 0,
    first = true;
  return (time: number, distance: number, actions: GraphActions, budget = { left: 2048 }) => {
    function fire(id: string, no = false): void {
      const wire = wires.get(id + (no ? '/no' : '/next'));
      if (!wire) return;
      if (--budget.left < 0) throw Error('Too many logic steps in this frame.');
      actions.pulse?.({ wire, count });
      const b = blocks.get(wire.to)!;
      switch (b.kind) {
        case 'timer':
          if (!due.has(b.id)) due.set(b.id, time + b.seconds);
          return;
        case 'counter':
          count = Math.max(-1e6, Math.min(1e6, count + b.add));
          break;
        case 'condition':
          return fire(b.id, count < b.atLeast);
        case 'move':
          actions.move(b.height, b.degrees);
          break;
        case 'sound':
          actions.sound(b.cue);
          break;
        case 'scene':
        case 'level':
          actions.travel({ kind: b.kind, target: b.target });
          return;
      }
      fire(b.id);
    }
    for (const [id, when] of due)
      if (time + 1e-9 >= when) {
        due.delete(id);
        fire(id);
      }
    for (const b of inputs) {
      if (b.kind === 'start' && first) fire(b.id);
      if (b.kind === 'touch') {
        if (distance > b.radius) inside.delete(b.id);
        else if (!inside.has(b.id)) {
          inside.add(b.id);
          fire(b.id);
        }
      }
    }
    first = false;
    return count;
  };
}
