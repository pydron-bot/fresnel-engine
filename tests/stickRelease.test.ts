/**
 * Nothing on the on-screen controller stays held once its finger has left, whatever the browser does with the release,
 * and a finger that only rests is never let go of. A small stand-in for a browser: fingers with a pointer id and a
 * touch identifier, a window that hears every event first, and events that can go missing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyControlSource } from '../src/input/actions';
import { TOUCH_TUNING_SPECS, TuningRegistry } from '../src/input/tuning';
import { VirtualController } from '../src/input/virtualController';

const W = 852, H = 393;

class El extends EventTarget {
  className = '';
  dataset: Record<string, string> = {};
  style = { setProperty() {}, transform: '', display: '' };
  names = new Set<string>();
  classList = {
    add: (...n: string[]) => n.forEach((c) => this.names.add(c)),
    remove: (...n: string[]) => n.forEach((c) => this.names.delete(c)),
    toggle: (n: string, on = !this.names.has(n)) => (on ? this.names.add(n) : this.names.delete(n), on),
    contains: (n: string) => this.names.has(n),
  };
  append() {}
  remove() {}
  box = [0, 0, 0, 0];
  /** Drawn at this scale: its box shrinks, the size it is laid out at stays. */
  scale = 1;
  get offsetWidth() { return this.box[2]!; }
  get offsetHeight() { return this.box[3]!; }
  getBoundingClientRect() {
    const [left, top, width, height] = this.box;
    const k = this.scale, inset = (1 - k) / 2;
    return { left: left! + width! * inset, top: top! + height! * inset, width: width! * k, height: height! * k };
  }
}

interface Finger {
  id: number;
  touch: number;
  x: number;
  y: number;
  on: El;
}

/** What a missing event looks like: neither the pointer's nor the touch's end arrives. */
type Lost = 'lost';

function phone() {
  const made: El[] = [];
  const win = Object.assign(new EventTarget(), { innerWidth: W, innerHeight: H });
  vi.stubGlobal('window', win);
  const body = new El();
  vi.stubGlobal('document', { head: new El(), body, createElement: () => (made.push(new El()), made.at(-1)) });
  vi.stubGlobal('getComputedStyle', () => ({}));
  let frame: (() => void) | null = null;
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => ((frame = fn), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (frame = null));
  const out = emptyControlSource(['fire', 'sprint', 'handbrake', 'boost'] as const, ['punch', 'action'] as const);
  const pedal = { label: '', icon: '' };
  const pad = new VirtualController<'fire' | 'sprint' | 'handbrake' | 'boost', 'punch' | 'action'>({
    root: body as unknown as HTMLElement, out, modes: ['foot', 'car'], mirrorBody: false,
    tuning: new TuningRegistry(TOUCH_TUNING_SPECS, { storageKey: 'test' }),
    stick: { roles: { foot: 'walk', car: 'drive' }, walk: { walkSpeed: 4, runSpeed: 7, sprint: 'sprint' } },
    aim: { modes: ['foot'], tapPress: 'punch' },
    pedals: { modes: ['car'], hand: 'handbrake', gas: pedal, brake: pedal, handPedal: pedal },
    buttons: [
      { id: 'fire', className: 'fire', html: '', modes: ['foot'], press: 'punch', hold: 'fire' },
      { id: 'boost', className: 'boost', html: '', modes: ['car'], hold: 'boost' },
      { id: 'door', className: 'door', html: '', press: 'action' },
    ],
  });
  pad.setAimMode(true, false);
  const el = (name: string): El => made.find((e) => e.className.split(' ').includes(name))!;
  el('fire').box = [745, 281, 92, 92];
  el('door').box = [715, 207, 60, 60];
  el('boost').box = [480, 250, 60, 60];
  el('pedal-pad').box = [589, 195, 204, 178];
  el('pedal-gas').box = [695, 275, 98, 98];
  el('pedal-brake').box = [589, 289, 80, 80];
  el('pedal-hand').box = [711, 195, 66, 66];
  /** The game's own buttons, over the stick's half. */
  const hud = new El();
  const hudBox = [163, 8, 96, 96];
  const within = ([x, y, w, h]: number[], px: number, py: number): boolean => px >= x && px <= x + w && py >= y && py <= y + h;
  const hit = (x: number, y: number): El => {
    if (within(hudBox, x, y)) return hud;
    const shown = pad.mode === 'foot' ? ['fire', 'door'] : ['boost', 'door', 'pedal-pad'];
    for (const n of shown) if (within(el(n).box, x, y)) return el(n);
    const left = x < W / 2, own = pad.layer.dataset.hand === 'left' ? !left : left;
    return own ? el('stick-zone') : pad.mode === 'foot' ? el('aim-zone') : (pad.layer as unknown as El);
  };

  const down: Finger[] = [];
  let nextId = 2, clock = 1;
  const list = (of: Finger[]) => of.map((f) => ({ identifier: f.touch, clientX: f.x, clientY: f.y }));
  /** The window hears it first, then the element, unless it goes missing there. */
  const send = (type: string, at: El, f?: Finger, reaches = true, started: Finger[] = []): void => {
    const e = Object.assign(new Event(type), f ? { pointerId: f.id, pointerType: 'touch', buttons: type === 'pointerup' ? 0 : 1, clientX: f.x, clientY: f.y } : { touches: list(down), changedTouches: list(started) });
    Object.defineProperty(e, 'timeStamp', { value: (clock += 8) });
    win.dispatchEvent(e);
    if (reaches) at.dispatchEvent(e);
  };
  const api = {
    out, pad, el, down, hit, hud,
    touchEvents: true,
    press(x: number, y: number, on = hit(x, y)): Finger {
      let touch = 0;
      while (down.some((d) => d.touch === touch)) touch++; // identifiers are used again
      const f = { id: nextId++, touch, x, y, on };
      down.push(f);
      send('pointerdown', f.on, f);
      if (api.touchEvents) send('touchstart', f.on, undefined, true, [f]);
      return f;
    },
    /** Two at once, as Safari sends them: the first touchstart lists the second before its pointerdown has come. */
    pressBoth(a: [number, number], b: [number, number]): Finger[] {
      const both = [a, b].map(([x, y]) => ({ id: nextId++, touch: 100 + nextId, x, y, on: hit(x, y) }));
      down.push(...both);
      for (const f of both) {
        send('pointerdown', f.on, f);
        send('touchstart', f.on, undefined, true, both);
      }
      return both;
    },
    move(f: Finger, x: number, y: number): void {
      f.x = x;
      f.y = y;
      send('pointermove', f.on, f);
      if (api.touchEvents) send('touchmove', f.on);
    },
    lift(f: Finger, how: 'pointerup' | 'pointercancel' | 'elsewhere' | Lost = 'pointerup'): void {
      down.splice(down.indexOf(f), 1);
      if (how === 'lost') return;
      send(how === 'elsewhere' ? 'pointerup' : how, f.on, f, how !== 'elsewhere');
      if (how !== 'elsewhere') send('lostpointercapture', f.on, f);
      if (api.touchEvents) send(how === 'pointercancel' ? 'touchcancel' : 'touchend', f.on);
    },
    /** The frame after this one. */
    frame(): void {
      const fn = frame;
      frame = null;
      fn?.();
    },
    loseCapture: (f: Finger) => send('lostpointercapture', f.on, f),
    /** Every control something is still doing, by name. */
    held(): string[] {
      const names = Object.entries(out.held).filter(([, on]) => on).map(([k]) => k);
      if (out.moveX || out.moveY || out.steer) names.push('stick');
      if (out.aimX || out.aimY || out.aimFire) names.push('aim');
      if (out.throttle) names.push('pedals');
      for (const c of ['stick-base', 'aim-base']) if (el(c).names.has('active')) names.push(c);
      for (const c of ['fire', 'boost', 'door', 'pedal-gas', 'pedal-brake', 'pedal-hand']) if (el(c).names.has('pressed')) names.push(c + ' pressed');
      return names;
    },
  };
  return api;
}

let p: ReturnType<typeof phone>;
beforeEach(() => (p = phone()));
afterEach(() => vi.unstubAllGlobals());

const push = (x: number, y: number): Finger => {
  const f = p.press(x, y);
  p.move(f, x, y - 50);
  return f;
};

describe('a release that never comes', () => {
  it('ends with the next touch anywhere: the stick no longer keeps its last direction', () => {
    p.lift(push(120, 300), 'lost');
    expect(p.out.moveY).toBeGreaterThan(0.5); // nothing has said so yet
    const other = p.press(200, 50); // a button of the game's own
    expect(p.held()).toEqual([]);
    p.lift(other);
    expect(p.held()).toEqual([]);
  });

  it('gives the stick to the thumb that comes down on it next', () => {
    p.lift(push(120, 300), 'lost');
    const f = p.press(200, 260);
    p.move(f, 250, 260);
    expect(p.out.moveX).toBeGreaterThan(0.5);
    expect(Math.abs(p.out.moveY)).toBeLessThan(0.05);
    p.lift(f);
    expect(p.held()).toEqual([]);
  });

  it('does the same for the aim stick, the pedals and the buttons', () => {
    p.lift(push(560, 200), 'lost');
    expect(p.held()).toContain('aim');
    p.lift(p.press(790, 330), 'lost'); // FIRE
    expect(p.held()).toEqual(['fire', 'fire pressed']);
    const f = p.press(560, 180);
    p.move(f, 620, 180);
    expect(p.out.held.fire).toBe(false);
    expect(p.out.aimX).toBeGreaterThan(0.5);
    p.lift(f);
    expect(p.held()).toEqual([]);
    p.pad.setMode('car');
    p.lift(p.press(744, 324), 'lost');
    expect(p.held()).toContain('pedals');
    p.lift(p.press(510, 280), 'lost');
    expect(p.held()).toEqual(['boost', 'boost pressed']);
    p.lift(p.press(300, 200));
    expect(p.held()).toEqual([]);
  });

  it('is found among fingers that are really there, and those keep what they hold', () => {
    const thumb = push(120, 300);
    p.lift(p.press(790, 330), 'lost'); // FIRE
    expect(p.held()).toEqual(expect.arrayContaining(['stick', 'fire']));
    p.lift(p.press(200, 50));
    expect(p.out.held.fire).toBe(false);
    expect(p.out.moveY).toBeGreaterThan(0.5);
    p.lift(thumb);
    expect(p.held()).toEqual([]);
  });

  it('is told apart when the browser gives the next finger the number of the lost one, or another', () => {
    const lost = push(120, 300);
    const other = p.press(200, 50);
    expect([lost.touch, other.touch]).toEqual([0, 1]);
    p.lift(lost, 'lost');
    const next = p.press(100, 200);
    expect(next.touch).toBe(0);
    p.move(next, 40, 200);
    expect(p.out.moveX).toBeLessThan(-0.5);
    p.lift(next);
    p.lift(other);
    expect(p.held()).toEqual([]);
  });

  it('where the browser has no touch events to go by, the newest finger has the stick', () => {
    p.touchEvents = false;
    p.lift(push(120, 300), 'lost');
    const f = p.press(200, 260);
    p.move(f, 250, 260);
    expect(p.out.moveX).toBeGreaterThan(0.5);
    p.lift(f);
    expect(p.held()).toEqual([]);
  });
});

it('two thumbs that come down together each keep their stick, and end one that was lost', () => {
  p.lift(push(120, 300), 'lost');
  const [left, right] = p.pressBoth([200, 260], [560, 200]);
  p.move(left, 200, 210);
  p.move(right, 560, 150);
  expect(p.out.moveY).toBeGreaterThan(0.5);
  expect(p.out.aimY).toBeGreaterThan(0.5);
  p.lift(left);
  expect(p.held()).not.toContain('stick');
  expect(p.held()).toContain('aim');
  p.lift(right);
  expect(p.held()).toEqual([]);
});

describe('a release that comes some other way', () => {
  it('counts when only the window hears of it', () => {
    for (const [x, y] of [[120, 300], [560, 200], [790, 330]]) p.lift(push(x, y), 'elsewhere');
    expect(p.held()).toEqual([]);
    p.pad.setMode('car');
    for (const [x, y] of [[744, 324], [510, 280]]) p.lift(p.press(x, y), 'elsewhere');
    expect(p.held()).toEqual([]);
  });

  it('after the capture is lost, a thumb still on the stick has it back as soon as it moves', () => {
    const f = push(120, 300);
    p.loseCapture(f);
    expect(p.held()).toEqual([]);
    p.move(f, 120, 240);
    expect(p.out.moveY).toBeGreaterThan(0.5);
    p.lift(f);
    expect(p.held()).toEqual([]);
  });

  it('reads a thumb that stayed on the pedals through a pause where the pedals are now', () => {
    p.pad.setMode('car');
    const f = p.press(744, 324); // GAS
    expect(p.out.throttle).toBe(1);
    p.pad.reset();
    p.el('pedal-pad').box = [59, 195, 204, 178];
    p.el('pedal-gas').box = [59, 275, 98, 98];
    p.el('pedal-brake').box = [183, 289, 80, 80];
    p.el('pedal-hand').box = [75, 195, 66, 66];
    p.move(f, 745, 325);
    expect(p.held()).toEqual([]);
    p.move(f, 108, 324);
    expect(p.out.throttle).toBe(1);
    p.lift(f);
    expect(p.held()).toEqual([]);
  });

  it('holds nothing over from the other hand when the sides change', () => {
    const f = push(120, 300);
    p.pad.setLeftHanded(true);
    p.move(f, 130, 220);
    expect(p.held()).toEqual([]);
    p.lift(f);
    const other = push(700, 200);
    expect(p.out.moveY).toBeGreaterThan(0.5);
    p.lift(other);
    expect(p.held()).toEqual([]);
  });
});

describe('a control answers where it is touched', () => {
  const at = (name = 'stick-base') => p.el(name).style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number);

  it.each(['foot', 'car'] as const)('the stick comes up under the thumb and at rest, %s', (mode) => {
    p.pad.setMode(mode);
    for (let x = 40; x < W / 2; x += 35) {
      for (let y = 40; y <= H - 36; y += 35) {
        if (p.hit(x, y) !== p.el('stick-zone')) continue;
        const f = p.press(x, y);
        expect(at(), `${x},${y}`).toEqual([x, y]);
        expect(p.held(), `${x},${y}`).toEqual(["stick-base"]);
        p.lift(f);
      }
    }
  });

  it('stays under a thumb pushed up over the buttons, and is fainter there', () => {
    const f = p.press(180, 300);
    expect(p.el('stick-base').names.has('over')).toBe(false);
    p.move(f, 180, 130);
    expect(at()).toEqual([180, 130 + 58]);
    p.el('door').box = [150, 120, 60, 60];
    p.pad.setMode('car');
    p.frame();
    expect(at()).toEqual([180, 130 + 58]);
    expect(p.el('stick-base').names.has('over')).toBe(true);
    p.lift(f);
    // Let go before the frame: nothing is drawn for a thumb that has gone.
    const g = p.press(180, 250);
    p.pad.setMode('foot');
    p.lift(g);
    const rest = at();
    p.frame();
    expect(at()).toEqual(rest);
  });

  it.each([false, true])('a pedal answers beside it, to the edges of the glass (left-handed: %s)', (left) => {
    p.pad.setMode('car');
    p.pad.setLeftHanded(left);
    const mirror = (x: number) => (left ? W - x : x);
    if (left) for (const n of ['pedal-pad', 'pedal-gas', 'pedal-brake', 'pedal-hand']) p.el(n).box[0] = W - p.el(n).box[0] - p.el(n).box[2];
    const reach = p.el('pedal-pad').box;
    const tap = (x: number, y: number) => {
      const own = [...reach];
      // What the skin's `.pedal-pad::before` adds.
      p.el('pedal-pad').box = left ? [0, 189, 263, 204] : [589, 189, 263, 204];
      const on = p.hit(mirror(x), y);
      p.el('pedal-pad').box = own;
      const f = p.press(mirror(x), y, on);
      const got = [p.out.throttle, p.out.held.handbrake];
      p.lift(f);
      return got;
    };
    expect(tap(744, 330)).toEqual([1, false]);
    for (const [x, y] of [[800, 330], [820, 340], [848, 320], [848, 390], [744, 388], [780, 390]]) expect(tap(x!, y!), `${x},${y}`).toEqual([1, false]);
    expect(tap(630, 388)).toEqual([-1, false]);
    for (const [x, y] of [[785, 226], [795, 226], [820, 200], [850, 226], [850, 250]]) expect(tap(x!, y!), `${x},${y}`).toEqual([0, true]);
  });
});

it('a pedal pressed again while it springs back answers as far as ever', () => {
  p.pad.setMode('car');
  p.el('pedal-hand').scale = 0.9;
  // 1.4 radii of HAND from its middle, on the inner side.
  p.lift(p.press(744 - 46, 226));
  const f = p.press(744 - 46, 226);
  expect(p.out.held.handbrake).toBe(true);
  p.lift(f);
});

it('a thumb that rests keeps the stick through any number of other touches', () => {
  const f = push(120, 300);
  for (let i = 0; i < 200; i++) {
    const g = p.press(30 + ((i * 137) % 800), 10 + ((i * 53) % 370));
    if (i % 3) p.move(g, g.x + 9, g.y - 7);
    p.lift(g, i % 5 === 0 ? 'lost' : i % 7 === 0 ? 'pointercancel' : 'pointerup');
    expect(p.out.moveY).toBeGreaterThan(0.5);
  }
  p.lift(f);
  p.lift(p.press(200, 50));
  expect(p.held()).toEqual([]);
});

/** mulberry32 */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

it.each(Array.from({ length: 40 }, (_, i) => i + 1))('random touches over the whole screen leave nothing held (run %i)', (seed) => {
  const r = random(seed);
  const any = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  for (let step = 0; step < 400; step++) {
    const what = r();
    if (what < 0.34 && p.down.length < 5) p.press(r() * W, r() * H);
    else if (what < 0.7 && p.down.length) {
      const f = any(p.down);
      p.move(f, Math.min(W, Math.max(0, f.x + (r() - 0.5) * 160)), Math.min(H, Math.max(0, f.y + (r() - 0.5) * 160)));
    } else if (what < 0.92 && p.down.length) p.lift(any(p.down), any(['pointerup', 'pointerup', 'pointercancel', 'elsewhere', 'lost'] as const));
    else if (what < 0.94) p.pad.setMode(any(['foot', 'car']));
    else if (what < 0.96) p.pad.reset(); // pause, or play goes on
    else if (what < 0.97) p.pad.setLeftHanded(r() < 0.5);
    else if (what < 0.98) p.pad.setAimMode(r() < 0.7, r() < 0.3);
    else if (what < 0.99) p.pad.endDragAim();
    else if (p.down.length) p.loseCapture(any(p.down));
  }
  while (p.down.length) p.lift(p.down[0], any(['pointerup', 'pointercancel', 'elsewhere', 'lost'] as const));
  p.lift(p.press(200, 50)); // on a button of the game's own
  p.out.aimRelease = false;
  // A throw let go of keeps its aim until it is read.
  if (!p.el('aim-base').names.has('active')) p.out.aimX = p.out.aimY = 0;
  expect(p.held()).toEqual([]);
  // And everything answers again.
  p.pad.setMode('foot');
  p.pad.setLeftHanded(false);
  const f = push(120, 300);
  expect(p.out.moveY).toBeGreaterThan(0.5);
  const g = push(560, 200);
  expect(p.out.aimY).toBeGreaterThan(0.5);
  p.lift(f);
  p.lift(g);
});
