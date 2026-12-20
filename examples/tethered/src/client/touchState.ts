// A contact keeps its initial job until release, even across another control.
// Stateless browser integration lives in touch.ts. These gestures run at pointer
// frequency, the aim stick at display frequency and button presses at sim ticks.
import { dodgeDir, lookRate, radial, type Stick } from './gamepad.ts';
import type { Input } from '../sim/world.ts';
import { W } from '../sim/weapons.ts';

type Hold = 'fire' | 'alt' | 'jump' | 'crouch' | 'reload' | 'throw' | 'throwAlt';
type Command = 'use' | 'ability' | 'dodge' | 'swap' | 'role0' | 'role1' | 'role2' | 'role3';
export type TouchAction = Hold | Command | 'board' | 'stick' | 'look' | 'ads' | 'pause';
export type TouchCommand = Command | 'previous' | 'blade';
interface Contact {
  action: TouchAction;
  startX: number;
  startY: number;
  x: number;
  y: number;
  radius: number;
}

const held: Hold[] = ['fire', 'alt', 'jump', 'crouch', 'reload', 'throw', 'throwAlt'];
const center = (): Stick => ({ x: 0, y: 0 });
export class TouchState {
  private pointers = new Map<number, Contact>();
  private held = new Set<TouchAction>();
  // Latch even a tap which both began and ended between two simulation steps.
  private pending = new Set<TouchAction | TouchCommand>();
  private queuedDirection = 0;
  move = center();
  aim = center();
  ads = false;
  get count() {
    return this.pointers.size;
  }
  get board() {
    return this.held.has('board');
  }
  action(id: number) {
    return this.pointers.get(id)?.action;
  }

  begin(id: number, action: TouchAction, x: number, y: number, radius = 42) {
    if (this.pointers.has(id) || this.held.has(action) || !Number.isFinite(x + y + radius) || radius <= 0)
      return false;
    if (action === 'dodge') this.queuedDirection = dodgeDir(this.move);
    this.pointers.set(id, { action, startX: x, startY: y, x, y, radius });
    this.held.add(action);
    if (
      action !== 'swap' &&
      action !== 'pause' &&
      action !== 'ads' &&
      action !== 'stick' &&
      action !== 'look' &&
      action !== 'board'
    )
      this.pending.add(action);
    return true;
  }

  drag(id: number, x: number, y: number) {
    const p = this.pointers.get(id);
    if (!p || !Number.isFinite(x + y)) return;
    const dx = x - p.x,
      dy = y - p.y;
    p.x = x;
    p.y = y;
    if (p.action === 'look') return { x: dx, y: dy };
    if (p.action === 'stick') this.move = radial((x - p.startX) / p.radius, (y - p.startY) / p.radius, 0.1);
    // The Hydra can combine both triggers. The most recently moved trigger steers.
    if (p.action === 'fire' || p.action === 'alt')
      this.aim = radial((x - p.startX) / p.radius, (y - p.startY) / p.radius, 0.09);
  }

  end(id: number, cancel = false) {
    const p = this.pointers.get(id);
    if (!p) return;
    this.pointers.delete(id);
    this.held.delete(p.action);
    if (p.action === 'stick') this.move = center();
    if (p.action === 'fire' || p.action === 'alt') {
      this.aim = center();
      for (const [other, c] of this.pointers)
        if (c.action === 'fire' || c.action === 'alt') this.drag(other, c.x, c.y);
    }
    if (cancel) {
      this.pending.delete(p.action);
      return;
    }
    if (p.action === 'swap') {
      const dx = p.x - p.startX,
        dy = p.y - p.startY;
      this.pending.add(dy < -40 && -dy > Math.abs(dx) ? 'blade' : Math.abs(dx) > 40 ? 'previous' : 'swap');
    }
    if (p.action === 'ads') this.ads = !this.ads;
    return p.action;
  }

  /** Relative swipe input is handled directly. A held stick keeps turning even at a screen edge. */
  turn(dt: number) {
    const rate = lookRate(this.aim, 0);
    const d = Math.max(0, Math.min(0.075, dt));
    return { x: rate.yaw * d, y: rate.pitch * d };
  }
  sample(inp: Input, cycle: (direction: number) => void) {
    inp.mx = Math.max(-1, Math.min(1, inp.mx + this.move.x));
    inp.mz = Math.max(-1, Math.min(1, inp.mz - this.move.y));
    inp.ads ||= this.ads;
    for (const key of held) inp[key] ||= this.held.has(key) || this.pending.has(key);
    if (this.pending.has('dodge')) inp.dodge = this.queuedDirection;
    inp.ability ||= this.pending.has('ability');
    inp.use ||= this.pending.has('use');
    if (this.pending.has('swap')) cycle(1);
    if (this.pending.has('previous')) cycle(-1);
    if (this.pending.has('blade')) inp.weapon = W.Blade;
    for (let i = 0; i < 4; i++) if (this.pending.has(('role' + i) as TouchAction)) inp.weapon = i;
    this.pending.clear();
  }
  clear() {
    this.pending.clear();
    this.held.clear();
    this.pointers.clear();
    this.move = center();
    this.aim = center();
    this.ads = false;
  }
}
