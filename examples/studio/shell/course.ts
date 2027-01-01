import { span } from '../../../src/experimental/landscape';
import { reached, type Spot } from '../publish/gate';
import { goalOf, nodes, type Layout } from './document';

/** Metres past the last thing there is before a player counts as lost. */
const MARGIN = 2;

/** The run to the gold gate in Studio's Play: the same finish as in the published game. Nothing without a gate to reach. */
export function course(layout: Layout) {
  const all = nodes(layout);
  const gate = goalOf(all);
  const car = all.some((n) => !n.parent && n.drive);
  const guarded = all.some((n) => n.guard);
  if (!gate || !(gate.winText || gate.required || car || guarded || all.some((n) => n.rule?.action.do === 'open'))) return;
  let edge = Infinity;
  if (!('tiles' in layout)) {
    edge = span / 2;
    for (const n of all) if (!n.parent) edge = Math.max(edge, ...[0, 2].map((k) => Math.abs(n.position[k]) + n.scale[k] / 2));
    edge += MARGIN;
  }
  let from: Spot | undefined;
  return {
    car,
    guarded,
    goal: gate,
    /** The player was put somewhere else. The way there is no way through the gate. */
    restart() {
      from = undefined;
    },
    /** Where the player is now. `away`: off the ground, with nothing left to walk or drive to. */
    step({ x, z, collected = 0 }: Spot & { collected?: number }): 'finish' | 'away' | undefined {
      const there = reached(gate, (from ??= { x, z }), { x, z });
      from = { x, z };
      if (there && collected >= gate.required) return 'finish';
      if (Math.max(Math.abs(x), Math.abs(z)) <= edge) return;
      from = undefined;
      return 'away';
    },
  };
}
