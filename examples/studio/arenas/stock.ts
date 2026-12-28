import yard from './maps/yard.json' with { type: 'json' };
import terminal from './maps/terminal.json' with { type: 'json' };
import deepcut from './maps/deepcut.json' with { type: 'json' };
import smelter from './maps/smelter.json' with { type: 'json' };
import railhead from './maps/railhead.json' with { type: 'json' };
import basin from './maps/basin.json' with { type: 'json' };
import nightfall from './maps/nightfall.json' with { type: 'json' };
import rift from './maps/rift.json' with { type: 'json' };
import type { Arena } from './file.ts';

// Built-ins are checked against the reader and the reference release in tests.
// Preserve their exact simulation numbers, including mirrored negative zero.
const layouts = { terminal, yard, deepcut, smelter, railhead, basin, nightfall, rift };
export function stockArena(id: keyof typeof layouts): Arena {
  return structuredClone(layouts[id]) as unknown as Arena;
}
export function installStock(register: (id: string, make: () => Arena) => void) {
  for (const id of Object.keys(layouts) as (keyof typeof layouts)[]) register(id, () => stockArena(id));
}
