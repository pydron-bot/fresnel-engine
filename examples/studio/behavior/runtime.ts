import {runGraph} from '../logic/graph';
import type {Channel} from '../logic/session';
import { Box3, Vector3, type Object3D } from 'three';
import type { Item } from '../shell/document';
import { compatible, type Binding, type Value, type Program } from './document';

export interface Frame {
  time: number;
  distance: number;
  standing?: boolean;
  seesPlayer?: boolean;
  dt: number;
  state: number;
  keys: Set<string>;
}
/** One update may take this many steps, and all of a scene's behaviors together this many in one sixtieth of a second. */
export const STEPS = 2048;
export const SCENE_STEPS = 32768;
type Output = { lift?: number; turn?: number; say?: string; state: number };
export function tick(binding: Binding, frame: Frame, scene = { left: SCENE_STEPS }): Output {
  const { code, defaults } = binding.program;
  const stack: Value[] = [],
    locals = new Map<string, Value>(),
    out: Output = { state: frame.state };
  let pc = 0,
    line = 1,
    left = STEPS;
  function number(v: Value) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error('Expected a finite number.');
    return v;
  }
  const pop = () => stack.pop()!;
  try {
    while (pc < code.length) {
      const i = code[pc++],
        k = String(i.arg);
      line = i.line;
      if (--left < 0) throw Error('Too many steps. Check the loop.');
      if (--scene.left < 0) throw Error('The behaviors of this scene take too many steps together.');
      switch (i.op) {
        case 'stop':
          return out;
        case 'value':
          stack.push(i.arg!);
          break;
        case 'field':
          stack.push(binding.values[k] ?? defaults[k]);
          break;
        case 'read':
          stack.push(locals.get(k)!);
          break;
        case 'write':
          if (k === 'game.state') out.state = number(pop());
          else locals.set(k, pop());
          break;
        case 'seesPlayer':
          stack.push(frame.seesPlayer ?? false);
          break;
        case 'standing':
          stack.push(frame.standing ?? false);
          break;
        case 'state':
          stack.push(out.state);
          break;
        case 'time':
        case 'dt':
        case 'distance':
          stack.push(frame[i.op]);
          break;
        case 'hasKey':
          stack.push(frame.keys.has(String(pop())));
          break;
        case 'not':
          stack.push(!pop());
          break;
        case 'neg':
          stack.push(-number(pop()));
          break;
        case 'unless':
          if (!pop()) pc = Number(i.arg);
          break;
        case 'goto':
          pc = Number(i.arg);
          break;
        case '&&':
        case '||':
          if (Boolean(stack.at(-1)) === (i.op === '||')) pc = Number(i.arg);
          else pop();
          break;
        case 'lift':
        case 'turn':
          out[i.op] = Math.max(-1000, Math.min(1000, number(pop())));
          break;
        case 'say':
          out.say = String(pop()).slice(0, 160);
          break;
        case 'throw':
          throw Error(String(pop()).slice(0, 160));
        default: {
          const b = pop(),
            a = pop();
          switch (i.op) {
            case '===':
              stack.push(a === b);
              break;
            case '!==':
              stack.push(a !== b);
              break;
            case '<':
              stack.push(a < b);
              break;
            case '>':
              stack.push(a > b);
              break;
            case '<=':
              stack.push(a <= b);
              break;
            case '>=':
              stack.push(a >= b);
              break;
            case '+':
              if (typeof a === 'string' || typeof b === 'string') {
                const text = String(a) + b;
                if (text.length > 256) throw Error('Text is too long.');
                stack.push(text);
              } else stack.push(number(number(a) + number(b)));
              break;
            case '-':
              stack.push(number(number(a) - number(b)));
              break;
            case '*':
              stack.push(number(number(a) * number(b)));
              break;
            case '/':
              stack.push(number(number(a) / number(b)));
              break;
            case '%':
              stack.push(number(number(a) % number(b)));
              break;
            default:
              throw Error('Unknown operation.');
          }
        }
      }
    }
    return out;
  } catch (e) {
    throw Error('Line ' + line + ' · ' + (e as Error).message);
  }
}

/**
 * Turning a wide barrier takes it out of the collision grid and puts it back, square by square, outside the step budget.
 * All barriers of a scene together may touch this many squares per step on average. The rest wait for later steps.
 */
export const BARRIER_SQUARES = 1024;
/** The width of a square of the collision grid, in metres. */
const SQUARE = 16;

type Walker = { x: number; y: number; z: number; vy: number };

/** A level block supports a walker crossing its top from above, never from underneath.
 * The scene already applied this tick's gravity. Reconstruct the previous foot height
 * and allow a small step onto a deck that sits just clear of the ground. */
export function onDeck(player: Walker, node: Object3D, [width, height, depth]: [number, number, number]) {
  const top = node.position.y + height;
  if (player.vy > 0 || player.y > top + 0.001 || player.y - player.vy / 60 < top - 0.03) return false;
  const x = player.x - node.position.x,
    z = player.z - node.position.z;
  const { y, w } = node.quaternion;
  const cos = 1 - 2 * y * y,
    sin = 2 * w * y;
  return Math.abs(x * cos - z * sin) <= width / 2 && Math.abs(x * sin + z * cos) <= depth / 2;
}

export function playBehaviors(
  items: Item[],
  object: (id: string) => Object3D | undefined,
  collision: import('../../../src/physics/collision').CollisionWorld,
  log: (s: string, id?: string, level?: 'error') => void,
  channel?:Channel,
) {
  const active = items.filter((n) => n.behavior || n.pickup || n.opensAt);
  if (!active.length) return;
  const keys = channel?.keys ?? new Set<string>();
  /** Returns about how many squares of the collision grid it had to touch. */
  function syncBarrier(item: Item, node: Object3D, raised: number) {
    if (!item.barrier) return 0;
    collision.remove(item.id);
    const [width, height, depth] = item.barrier;
    const across = Math.hypot(width, depth) / SQUARE + 1;
    if (raised >= 1.8) return across * across;
    const at = node.getWorldPosition(new Vector3()),
      dir = node.getWorldDirection(new Vector3());
    collision.addOrientedBox(item.id, at.x, at.z, width, depth, Math.atan2(dir.x, dir.z), 'solid', height, item.opensAt ? at.y - height / 2 : at.y);
    return across * across;
  }
  const total = active.filter(n => n.prize).length;
  const slots = active.map((item) => {
    const node = object(item.id)!;
    const required = Math.min(item.opensAt ?? 0, total);
    const y = node.position.y;
    if (item.opensAt && !required) node.position.y += 2.6;
    syncBarrier(item, node, node.position.y - y);
    let bounds: Box3 | undefined;
    if (item.prize === 'model') {
      node.updateWorldMatrix(true, true);
      const box = new Box3().setFromObject(node);
      if (!box.isEmpty()) bounds = box;
    }
    const platform = item.behavior?.program.code.some((i) => i.op === 'standing') ? item.platform : undefined;
    // A live edit belongs to this session. Keep the scene's approved source and program together.
    const binding = item.behavior && { ...item.behavior };
    return { item, binding, node, graph:binding?.program.graph && runGraph(binding.program.graph), platform, y, bounds, required, heading: node.rotation.y, state: 0, failed: false, lift: 0 };
  });
  /** Barriers that moved, longest waiting first. Each is put where its block is by the time its turn comes. */
  const moved = new Set<(typeof slots)[number]>();
  let squares = 0;
  function moveBarriers() {
    squares = Math.min(BARRIER_SQUARES, squares + BARRIER_SQUARES);
    for (const s of moved) {
      if (squares <= 0) return;
      moved.delete(s);
      squares -= syncBarrier(s.item, s.node, s.node.position.y - s.y);
    }
  }
  let time = 0,
    until = 0;
  const status = document.createElement('output');
  status.setAttribute('role', 'status');
  status.style.cssText =
    'position:absolute;top:12%;left:50%;transform:translateX(-50%);color:white;background:#12243bed;padding:8px 14px;border-radius:12px;pointer-events:none;z-index:8;max-width:90%;overflow-wrap:anywhere';
  const count = total ? document.createElement('output') : undefined;
  function updateCount() {
    if (count) count.textContent = 'Found ' + keys.size + ' / ' + total;
  }
  if (count) {
    status.style.top = '30%';
    count.style.cssText = status.style.cssText + ';top:21%;font-weight:bold;white-space:nowrap;color:#ffdc84';
    (document.getElementById('pad')?.parentElement ?? document.body).append(count);
    updateCount();
  }
  status.hidden = true;
  (document.getElementById('pad')?.parentElement ?? document.body).append(status);
  function show(text: string, seconds: number) {
    if (status.textContent !== text) status.textContent = text;
    status.hidden = false;
    until = time + seconds;
  }
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const pos = new Vector3();
  function step(player: { x: number; z: number }, walker?: Walker, sees?: (id: string) => boolean) {
    time += 1 / 60;
    if (time > until) status.hidden = true;
    const scene = { left: SCENE_STEPS };
    for (const s of slots) {
      const { node, item } = s;
      if (s.failed) continue;
      if (item.prize === 'gold' && node.visible && !motion?.matches) node.rotation.y = s.heading + time * .85;
      node.getWorldPosition(pos);
      const b = s.bounds;
      const distance = b ? Math.hypot(
        Math.max(b.min.x - player.x, 0, player.x - b.max.x),
        Math.max(b.min.z - player.z, 0, player.z - b.max.z),
      ) : Math.hypot(player.x - pos.x, player.z - pos.z);
      if (item.pickup && node.visible && distance <= item.pickup.radius) {
        node.visible = false;
        keys.add(item.pickup.key);
        if (item.prize) {
          updateCount();
          channel?.sound('click');
        }
        show(item.prize ? 'Collected ' + (item.name || 'gold') : 'Key · ' + item.pickup.key, 1.2);
      }
      if (item.opensAt) {
        if (keys.size >= s.required) {
          const before = node.position.y - s.y;
          node.position.y = Math.min(s.y + 2.6, node.position.y + 0.065);
          // Sound as the opening clears the player, after the last pickup's click.
          if (before < 1.8 && node.position.y - s.y >= 1.8) {
            moved.add(s);
            channel?.sound('bass');
          }
        } else if (distance < 3 && time > until) show('Gate · Find ' + (s.required - keys.size) + ' more', 1);
        continue;
      }
      const binding = s.binding;
      if (!binding) continue;
      try {
        const standing = !!walker && !!s.platform && onDeck(walker, node, s.platform);
        const out:Output=s.graph?{state:s.state}:tick(binding, { dt: 1 / 60, time, state: s.state, distance, keys, standing, seesPlayer: sees?.(item.id) }, scene);
        if(s.graph)out.state=s.graph(time,distance,{
          move(height,degrees){out.lift=height;out.turn=degrees;},
          sound(cue){channel?.sound(cue);},
          travel(change){channel?.travel(change);},
          pulse(p){channel?.trace?.(binding.ref,p);},
        },scene);
        s.state = out.state;
        // A guard's visible heading and position must agree with its eyes and navigation.
        if (out.say && until - time <= 0.4) show(out.say, 0.35);
        if (item.guard) continue;
        if (out.lift !== undefined) s.lift = out.lift;
        const closed = node.position.y - s.y < 1.8,
          angle = node.rotation.y;
        node.position.y += Math.max(-0.065, Math.min(0.065, s.y + s.lift - node.position.y));
        if (standing && walker && s.platform) {
          walker.y = node.position.y + s.platform[1];
          walker.vy = 0;
        }
        if (out.turn !== undefined) node.rotation.y = s.heading + (out.turn * Math.PI) / 180;
        if (closed !== node.position.y - s.y < 1.8 || angle !== node.rotation.y)
          if (item.barrier) moved.add(s);
      } catch (e) {
        s.failed = true;
        const message = binding.name + ' · ' + item.name + ' · ' + (e as Error).message;
        log(message, item.id, 'error');
        show(message, 6);
      }
    }
    moveBarriers();
  }
  function replace(ref: string, program: Program) {
    const matches = slots.filter((s) => s.binding?.ref === ref);
    if (!matches.length) return 'Saved. No instance in Play.';
    if (matches.some((s) => !compatible(s.binding!.program, program)))
      return 'Saved. Fields changed. Stop and play again to use the new fields.';
    for (const s of matches) {
      s.binding!.program = program;
      s.platform = program.code.some((i) => i.op === 'standing') ? s.item.platform : undefined;
      s.failed = false;
    }
    return 'Updated in Play · ' + matches.length + ' active';
  }
  return {
    step,
    get collected() { return count ? keys.size : 0; },
    replace,
    dispose() {
      count?.remove();
      status.remove();
    },
  };
}
