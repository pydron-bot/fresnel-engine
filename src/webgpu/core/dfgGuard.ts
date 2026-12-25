/**
 * Standard and physical materials survive losing three's DFG table (r186): a 16 × 16 texture they all share, sent to
 * the GPU once. Read as zeros, its two parts add up to 0 and three divides by that sum, so every such surface in the
 * sun is NaN, which is drawn black: road, walls and cars, while Lambert and basic materials stay right. Safari drops
 * GPU work without an error or a lost device in some cases (WebKit's `Queue.mm`: work the system refused, as it does
 * for a page in the background), and three never sends the table again.
 *
 * Two halves. In the shader, where the table holds nothing usable, its average stands in, so nothing is ever black.
 * And the table is read back after it was sent, and sent again if it isn't there.
 */
import * as THREE from 'three/webgpu';
import { select, vec2 } from 'three/tsl';
import { lightingHealth, noteLighting } from '../../core/lightingHealth';
import { checkTexture } from './textureCheck';

// biome-ignore lint: TSL nodes are untyped here
type N = any;
const HELD = Symbol('dfg');
/** The real table's two parts add up to 0.34 at least and 1.0 at most. */
const LEAST = 0.2;
/** The table's average. */
const STAND_IN = [0.76, 0.068] as const;
const TABLE = 'DFG_LUT';
let installed = false;

/** Idempotent, for the whole page. False where three's internals weren't found (nothing is changed then). */
export function installDfgGuard(): boolean {
  if (installed) return true;
  const proto = (THREE as N).PhysicalLightingModel?.prototype;
  if (!proto) {
    console.warn('[dfgGuard] three internals not found: standard materials are left as three makes them');
    return false;
  }
  // Three's constructor and `start` assign `this.dfg`: the assignment comes here.
  Object.defineProperty(proto, 'dfg', {
    configurable: true,
    get(this: N) { return this[HELD] ?? null; },
    set(this: N, table: N) {
      this[HELD] = table ? (select(table.x.add(table.y).greaterThan(LEAST), table, vec2(...STAND_IN)) as N).toConst('dfgSafe') : null;
    },
  });
  installed = true;
  return true;
}

const MAX_RESENDS = 5;
const MAX_UNREAD = 30;
const usable = (x: number, y: number): boolean => x + y > LEAST && x + y < 1.5;

/** Read the table back each time `renderer` has sent it, and send it again if it isn't there. `over`: the renderer was let go. */
export function watchDfgTable(renderer: THREE.WebGPURenderer, over: () => boolean = () => false): void {
  const be = renderer.backend as unknown as { updateTexture?: (t: THREE.Texture, options: unknown) => unknown };
  if (typeof be.updateTexture !== 'function') return;
  const send = be.updateTexture.bind(be);
  /** Counts the looks: only the last one's answer matters. A game may clear every timer (Curbside does between maps), so a look may never come. */
  let looks = 0;
  let resent = 0;
  let unread = 0;
  const look = (table: THREE.Texture, ms: number): void => {
    const mine = ++looks;
    setTimeout(() => void check(table, () => mine !== looks || over()), ms);
  };
  const check = async (table: THREE.Texture, old: () => boolean): Promise<void> => {
    // Nothing a page in the background asks of the GPU is sure to be done.
    if (old()) return;
    const verdict = typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 'hidden' : await checkTexture(renderer, table, usable, old);
    if (old()) return;
    if (verdict === 'good') {
      if (lightingHealth.table === 'lost') noteLighting('the table of shiny surfaces is on the GPU again');
      lightingHealth.table = 'good';
    } else if (verdict === 'hidden') look(table, 1000);
    else if (verdict === 'unread') {
      lightingHealth.unread++;
      if (++unread < MAX_UNREAD) look(table, 1000);
    } else {
      lightingHealth.table = 'lost';
      if (resent >= MAX_RESENDS) return noteLighting(`the table of shiny surfaces stays ${verdict} on the GPU: left at its average`);
      resent++;
      lightingHealth.tableResent++;
      noteLighting(`the table of shiny surfaces was ${verdict} on the GPU: sent again`);
      table.needsUpdate = true;
      renderer.initTexture(table);
    }
  };
  be.updateTexture = (texture, options) => {
    const r = send(texture, options);
    if (texture.name === TABLE) {
      if (lightingHealth.table !== 'lost') lightingHealth.table = 'sent';
      look(texture, 0);
    }
    return r;
  };
}
