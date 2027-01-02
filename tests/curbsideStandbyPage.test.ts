/**
 * The page a map gets ready in behind the one being played (`standbyPage.ts`, `pageScope.ts`): what it attaches waits,
 * what it sets on the window stays its own, and it all becomes the page's in one go. On a stand-in document: enough
 * of a DOM to move a body and a canvas about.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageScope } from '../examples/curbside-city/pageScope';
import { StandbyPage } from '../examples/curbside-city/standbyPage';
import { finishLoads, keepVersionedDownloads, separateLoads } from '../examples/curbside-city/pageAssets';
import { NextPlace } from '../examples/curbside-city/travel/nextPlace';
import { retryFetch } from '../src/core/retryFetch';
import { sharePipelines } from '../src/webgpu/core/sharedPipelines';
import * as THREE from 'three/webgpu';

class Target {
  readonly on = new Map<string, Set<(e: unknown) => void>>();
  addEventListener(type: string, fn: (e: unknown) => void) {
    if (!this.on.has(type)) this.on.set(type, new Set());
    this.on.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.on.get(type)?.delete(fn);
  }
  dispatch(type: string, isTrusted = false) {
    for (const fn of [...(this.on.get(type) ?? [])]) fn({ type, isTrusted });
  }
}
class Node_ extends Target {
  parent: Node_ | null = null;
  children: Node_[] = [];
  attrs = new Map<string, string>();
  constructor(readonly tag: string, public id = '') { super(); }
  get isConnected(): boolean { return this.tag === '#root' || !!this.parent?.isConnected; }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  append(...n: Node_[]) { for (const c of n) { c.remove(); c.parent = this; this.children.push(c); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  replaceWith(...n: Node_[]) {
    const p = this.parent!;
    const i = p.children.indexOf(this);
    this.parent = null;
    for (const c of n) c.remove();
    p.children.splice(p.children.indexOf(this) >= 0 ? p.children.indexOf(this) : i, 1, ...n);
    for (const c of n) c.parent = p;
  }
  cloneNode(): Node_ { const c = new Node_(this.tag, this.id); c.attrs = new Map(this.attrs); c.append(...this.children.map((x) => x.cloneNode())); return c; }
  contains(n: Node_): boolean { return n === this || this.children.some((c) => c.contains(n)); }
  querySelector(q: string): Node_ | null {
    const id = /id="([^"]+)"/.exec(q)?.[1] ?? q.slice(1);
    for (const c of this.children) { const hit = c.id === id ? c : c.querySelector(q); if (hit) return hit; }
    return null;
  }
  querySelectorAll(): Node_[] { return []; }
}

function page() {
  const root = new Node_('#root'), html = new Node_('html'), head = new Node_('head'), body = new Node_('body'), canvas = new Node_('canvas');
  root.append(html);
  html.append(head, body);
  body.append(new Node_('div', 'hud'), canvas);
  class Doc extends Target {
    head = head;
    createElement(t: string) { return new Node_(t); }
    createComment() { return new Node_('#comment'); }
    getElementById(id: string) { return html.querySelector(`#${id}`); }
    querySelector(q: string) { return html.querySelector(q); }
    querySelectorAll() { return []; }
  }
  // (On the prototype, as a real document's: the standby page puts its own over them.)
  Object.defineProperty(Doc.prototype, 'body', { get: () => html.children.find((c) => c.tag === 'body') });
  Object.defineProperty(Doc.prototype, 'documentElement', { get: () => html });
  let id = 1;
  const timers = new Map<number, () => void>();
  const intervals = new Map<number, () => void>();
  const frames: ((t: number) => void)[] = [];
  const win = Object.assign(new Target(), {
    EventTarget: Target, Node: Node_, document: new Doc(), Promise,
    setTimeout: (fn: () => void) => (timers.set(id, fn), id++), clearTimeout: (n: number) => void timers.delete(n),
    setInterval: (fn: () => void) => (intervals.set(id, fn), id++), clearInterval: (n: number) => void intervals.delete(n),
    requestAnimationFrame: (fn: (t: number) => void) => frames.push(fn),
    console: { log: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as Record<string, unknown>,
    onerror: null as unknown, onunhandledrejection: null as unknown, curbsideDemo: undefined as unknown,
  });
  const tick = () => { const due = [...timers]; timers.clear(); for (const [, fn] of due) fn(); };
  return { win: win as unknown as Window & typeof globalThis & { curbsideDemo: unknown }, html, body, canvas, timers, intervals, frames, tick };
}

describe('the sound of a page getting ready, on the context the page keeps', () => {
  const rig = () => {
    vi.useFakeTimers();
    const p = page(), all: { stopped: boolean; wired: boolean }[] = [];
    class Source extends Target {
      stopped = false;
      wired = true;
      start() { all.push(this); }
      stop() { this.stopped = true; }
      disconnect() { this.wired = false; }
    }
    const win = Object.assign(p.win, { AudioBufferSourceNode: Source, setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) }) as typeof p.win;
    const scope = new PageScope(win), clean = StandbyPage.globalsOf(win);
    scope.open();
    return { p, scope, all, play: () => new Source().start(), prepare: () => scope.prepare([], { html: [], body: [] }, clean), on: () => all.map((s) => !s.stopped && s.wired) };
  };
  afterEach(() => vi.useRealTimers());

  it('goes on when it is on screen and the town before it is long silent, and ends with its own town', () => {
    const { p, scope, play, prepare, on } = rig();
    play();
    const next = prepare();
    next.run(() => { play(); play(); });
    scope.goLive(p.canvas as never);
    expect(on()).toEqual([true, true, true]);
    vi.advanceTimersByTime(5000);
    expect(on()).toEqual([false, true, true]);
    scope.close();
    vi.advanceTimersByTime(5000);
    expect(on()).toEqual([false, false, false]);
  });

  it('ends at once when they turn back; the town they are in plays on', () => {
    const { scope, play, prepare, on } = rig();
    play();
    prepare().run(play);
    scope.drop();
    expect(on()).toEqual([true, false]);
  });
});

describe('a page getting ready behind the one on screen', () => {
  let p: ReturnType<typeof page>;
  let scope: PageScope;
  let next: StandbyPage;
  const doc = () => p.win.document as unknown as { body: Node_; getElementById(id: string): Node_ | null };
  beforeEach(() => {
    p = page();
    scope = new PageScope(p.win);
    const clean = StandbyPage.globalsOf(p.win);
    scope.open();
    p.win.curbsideDemo = 'first';
    next = scope.prepare([new Node_('div', 'hud') as never], { html: [['lang', 'en']], body: [['data-scene', 'play']] }, clean);
  });

  it('sees its own body and window; the one on screen never does', () => {
    const mine = p.body.children[0];
    next.run(() => {
      expect(p.win.curbsideDemo).toBeUndefined();
      p.win.curbsideDemo = 'second';
      expect(doc().body).toBe(next.body);
      expect(doc().getElementById('hud')).not.toBe(mine);
      doc().body.append(new Node_('div', 'toast'));
    });
    expect(p.win.curbsideDemo).toBe('first');
    expect(doc().body).toBe(p.body);
    expect(doc().getElementById('hud')).toBe(mine);
    expect(doc().getElementById('toast')).toBeNull();
    next.run(() => expect(p.win.curbsideDemo).toBe('second'));
  });

  it('keeps its listeners and intervals waiting, and comes back to its own page from timers, frames and promises', async () => {
    const heard: string[] = [];
    const where = (what: string) => heard.push(`${what}:${p.win.curbsideDemo as string}`);
    let settled!: () => void;
    next.run(() => {
      p.win.curbsideDemo = 'second';
      p.win.addEventListener('keydown', () => where('key'));
      p.win.setInterval(() => where('interval'), 100);
      p.win.setTimeout(() => where('timeout'), 5);
      p.win.requestAnimationFrame(() => where('frame'));
      void new Promise<void>((r) => (settled = r)).then(() => where('then'));
    });
    (p.win as unknown as Target).dispatch('keydown');
    expect(p.intervals.size).toBe(0);
    p.tick();
    p.frames.splice(0).forEach((f) => f(0));
    settled();
    await new Promise((r) => setTimeout(r, 0));
    expect(heard).toEqual(['timeout:second', 'frame:second', 'then:second']);
    expect(p.win.curbsideDemo).toBe('first');
    // An element of its own takes its listener at once.
    const button = new Node_('button');
    next.run(() => button.addEventListener('click', () => where('click')));
    expect(button.on.get('click')!.size).toBe(1);
  });

  it('what waited its turn has had it: a few promises in the queue don\'t keep each other there', async () => {
    const turns: (() => void)[] = [];
    let taken = 0;
    next.inTurn = (fn) => new Promise((done) => turns.push(() => done(fn())));
    const seen: string[] = [];
    // (The test runner waits for this function too: with the page in place, that would queue as well.)
    await null;
    next.enter();
    for (const name of ['road', 'house', 'tree', 'lamp']) void Promise.resolve(name).then((n) => n.length).then((n) => seen.push(`${name} ${n}`));
    // All in one task, with the page in place throughout, as a boot leaves it between two waits.
    for (let i = 0; i < 200; i++) {
      await null;
      const turn = turns.shift();
      if (turn) next.enter(), taken++, turn();
      next.enter();
    }
    next.leave();
    expect(seen).toEqual(['road 4', 'house 5', 'tree 4', 'lamp 4']);
    expect(taken).toBe(8);
  });

  it('the game on screen draws and counts in its own page, also when the next one stopped without a word', () => {
    const heard: string[] = [];
    const where = (what: string) => heard.push(`${what}:${p.win.curbsideDemo as string}`);
    let entered = 0;
    next.onEnter = () => entered++;
    const loop = () => (where('frame'), p.win.requestAnimationFrame(loop));
    loop();
    p.win.setTimeout(() => where('timeout'), 5);
    p.win.setInterval(() => where('interval'), 100);
    scope.outside(() => p.win.setTimeout(() => where('radio'), 5));
    next.run(() => (p.win.curbsideDemo = 'second'));
    // Its code goes on after a rest, and then waits for a file: nothing says that it has stopped.
    const after = entered;
    for (const run of [() => p.frames.splice(0).forEach((f) => f(0)), () => [...p.timers.values()].forEach((f) => f()), () => [...p.intervals.values()].forEach((f) => f())]) {
      next.enter();
      run();
      expect(next.entered).toBe(false);
    }
    expect(heard).toEqual(['frame:first', 'frame:first', 'timeout:first', 'radio:first', 'interval:first']);
    // And its next frame isn't the other's.
    p.frames.splice(0).forEach((f) => f(0));
    expect(entered - after).toBe(3);
  });

  it('what the player does is heard in the page on screen; what the next one sends itself, in its own', () => {
    const heard: string[] = [];
    p.win.addEventListener('keydown', () => heard.push(p.win.curbsideDemo as string));
    next.enter();
    (p.win as unknown as Target).dispatch('keydown', true);
    expect(next.entered).toBe(false);
    next.run(() => {
      p.win.curbsideDemo = 'second';
      (p.win as unknown as Target).dispatch('keydown');
      expect(next.entered).toBe(true);
    });
    expect(heard).toEqual(['first', 'second']);
  });

  it('goes on screen in one go: the old one\'s things off, its own on, the same canvas', () => {
    let old = 0, now = 0;
    p.win.addEventListener('keydown', () => old++);
    p.win.setInterval(() => old++, 50);
    let mine = 0;
    next.run(() => {
      p.win.curbsideDemo = 'second';
      p.win.addEventListener('keydown', () => now++);
      mine = p.win.setInterval(() => now++, 100) as unknown as number;
    });
    p.html.setAttribute('data-offline', 'ready');
    p.html.setAttribute('data-old', '1');
    scope.goLive(p.canvas as never, [], ['data-offline']);
    (p.win as unknown as Target).dispatch('keydown');
    for (const fn of p.intervals.values()) fn();
    expect([old, now]).toEqual([0, 2]);
    expect(p.win.curbsideDemo).toBe('second');
    expect(doc().body).toBe(next.body);
    expect(p.canvas.isConnected).toBe(true);
    expect(Object.fromEntries(p.html.attrs)).toEqual({ 'data-offline': 'ready', lang: 'en' });
    // The number it was given for its interval still stops it.
    p.win.clearInterval(mine);
    expect(p.intervals.size).toBe(0);
    // And it goes off the page as any session does.
    expect(scope.close().listeners).toBe(1);
  });

  it('put on screen from outside the old session (by road), its things still come off when it goes', () => {
    const { win, timers, intervals, tick } = p;
    // (One more is the page's own and stays: it puts the page on screen in place first.)
    const keys = () => (win as unknown as Target).on.get('keydown')!.size - 1;
    next.run(() => {
      win.addEventListener('keydown', () => {});
      win.setInterval(() => {}, 100);
    });
    scope.outside(() => win.setTimeout(() => {
      scope.goLive(p.canvas as never);
      win.addEventListener('keydown', () => {});
      win.setTimeout(() => {}, 1000);
    }, 0));
    tick();
    expect([keys(), intervals.size, timers.size]).toEqual([2, 1, 1]);
    expect(scope.close()).toMatchObject({ listeners: 2, timers: 2 });
    expect([keys(), intervals.size, timers.size]).toEqual([0, 0, 0]);
  });

  it('what it attaches to something the page keeps comes off with it, on screen or dropped', () => {
    const kept = new Target();
    const on = () => kept.on.get('change')?.size ?? 0;
    const attach = () => (kept as unknown as EventTarget).addEventListener('change', () => {});
    next.run(attach);
    expect(on()).toBe(1);
    scope.goLive(p.canvas as never);
    expect(on()).toBe(1);
    scope.close();
    expect(on()).toBe(0);
    const other = scope.prepare([], { html: [], body: [] }, StandbyPage.globalsOf(p.win));
    other.run(attach);
    expect(on()).toBe(1);
    scope.drop();
    expect(on()).toBe(0);
  });

  describe('while a slice takes in what has arrived', () => {
    let now: number, frames: ((t: number) => void)[], place: NextPlace;
    const seen: string[] = [];
    const where = (what: string) => seen.push(`${what}: ${p.win.curbsideDemo as string}, ${(doc().body as unknown) === p.body ? 'their body' : 'its own body'}`);
    const settle = () => new Promise((r) => setTimeout(r, 2));
    /** Frames of the played game until `done`. */
    const play = async (done: () => boolean) => {
      for (let i = 0; i < 60 && !done(); i++) {
        now += 16;
        for (const fn of frames.splice(0)) fn(now);
        await settle();
      }
    };
    beforeEach(async () => {
      now = 0;
      frames = [];
      seen.length = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.stubGlobal('window', {});
      vi.stubGlobal('requestAnimationFrame', (fn: (t: number) => void) => frames.push(fn));
      const nothing = {} as never;
      place = new NextPlace('city', null, next, '', { fork: () => nothing } as never,
        { audio: nothing, heard: nothing, radio: nothing, road: { prepare: () => false, forget: () => {} } as never, switchMap: nothing } as never,
        () => ((p.win.curbsideDemo = 'second'), new Promise(() => {})));
      let begun = false;
      void Promise.resolve().then(() => (begun = true));
      await play(() => begun && next.entered === false && !!next.inTurn && (next.run(() => p.win.curbsideDemo) === 'second'));
      // (The step under way has used up its time: what arrives from here on waits for a slice.)
      next.run(() => (now += 100));
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('a promise of the played town that settles between two turns finds its own page, also where it is awaited', async () => {
      let opened!: () => void;
      const door = new Promise<void>((r) => (opened = r));
      void door.then(() => where('played, then'));
      void (async () => {
        await door;
        where('played, awaited');
        p.win.curbsideDemo = 'first, later';
      })();
      let left = 6;
      const turns = [0, 1, 2, 3, 4, 5].map((i) => () => {
        where(`turn ${i}`);
        if (i === 2) opened();
        left--;
      });
      next.run(() => { for (const t of turns) void Promise.resolve().then(t); });
      await play(() => left === 0);
      await settle();
      expect(seen.filter((x) => x.startsWith('turn'))).toEqual([0, 1, 2, 3, 4, 5].map((i) => `turn ${i}: second, its own body`));
      expect(seen.filter((x) => x.startsWith('played'))).toEqual(['played, then: first, their body', 'played, awaited: first, their body']);
      // (In the slice itself: turns came after it.)
      expect(seen.at(-1)).toBe('turn 5: second, its own body');
      expect(p.win.curbsideDemo).toBe('first, later');
      expect(next.run(() => p.win.curbsideDemo)).toBe('second');
      place.drop();
    });

    it('a turn that throws leaves the page on screen in place, and the ones after it still come', async () => {
      const told: unknown[] = [];
      let after = 0;
      next.run(() => {
        Promise.resolve().then(() => { throw new Error('a broken model'); }).catch((e: Error) => told.push(e.message));
        void Promise.resolve().then(() => (where('after it'), after++));
      });
      await play(() => after > 0 && told.length > 0);
      expect(told).toEqual(['a broken model']);
      expect(seen).toEqual(['after it: second, its own body']);
      expect([next.entered, p.win.curbsideDemo, (doc().body as unknown) === p.body]).toEqual([false, 'first', true]);
      place.drop();
    });

    it('a slice in which it goes on screen: what follows is the page\'s, once', async () => {
      let left = 4;
      next.run(() => {
        for (let i = 0; i < 4; i++) void Promise.resolve().then(() => {
          left--;
          seen.push(`turn ${i}: ${p.win.curbsideDemo as string}`);
          if (i !== 1) return;
          scope.goLive(p.canvas as never);
          place.goLive();
        });
      });
      await play(() => left === 0);
      expect(seen.sort()).toEqual([0, 1, 2, 3].map((i) => `turn ${i}: second`));
      expect([next.entered, p.win.curbsideDemo, (doc().body as unknown) === next.body]).toEqual([false, 'second', true]);
      p.win.curbsideDemo = 'second, later';
      expect(p.win.curbsideDemo).toBe('second, later');
      scope.close();
    });
  });

  it('changing pages sets nothing on the window, and what the browser calls by itself is whose page is in place', () => {
    const other = page();
    let sets = 0, handler: unknown = null;
    Object.defineProperty(other.win, 'onerror', { configurable: true, enumerable: true, get: () => handler, set: (v) => (sets++, (handler = v)) });
    const { fetch: _, ...mine } = StandbyPage.globalsOf(other.win), sessions = new PageScope(other.win), heard: string[] = [];
    sessions.open();
    const error = (who: string) => (what: unknown) => (heard.push(`${who}: ${what as string}`), who === 'second');
    const played = (other.win.onerror = error('first') as never);
    const waiting = sessions.prepare([], { html: [], body: [] }, mine);
    waiting.run(() => (other.win.onerror = error('second') as never));
    const before = sets;
    for (let i = 0; i < 1000; i++) waiting.run(() => {});
    expect(sets).toBe(before);
    // The browser's own call goes to what was put there, whatever the property says.
    const call = (what: string) => (handler as (what: string) => unknown)(what);
    expect(call('a')).toBe(false);
    expect(waiting.run(() => call('b'))).toBe(true);
    expect(heard).toEqual(['first: a', 'second: b']);
    sessions.drop();
    expect(handler).toBe(played);
    expect(other.win.onerror).toBe(played);
    sessions.close();
  });

  it('on screen or dropped, it holds on to nothing of the town that was on screen before', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const gone = async (end: (sessions: PageScope, at: ReturnType<typeof page>) => void) => {
      const at = page(), sessions = new PageScope(at.win), clean = StandbyPage.globalsOf(at.win);
      // (A town of its own function: nothing of this one's may keep it.)
      const play = () => {
        sessions.open();
        const town = { on: 'screen' }, log = () => town;
        at.win.curbsideDemo = town;
        at.win.console.log = log;
        at.win.onerror = () => !!town;
        return new WeakRef(town);
      };
      const town = play();
      const waiting = sessions.prepare([], { html: [], body: [] }, clean);
      waiting.run(() => (at.win.curbsideDemo = 'second'));
      end(sessions, at);
      for (let i = 0; i < 5 && town.deref(); i++) {
        await new Promise((r) => setTimeout(r, 0));
        collect();
      }
      // (Both are still there, as the page keeps them.)
      expect([waiting.entered, sessions.nextPage]).toEqual([false, null]);
      return !town.deref();
    };
    expect(await gone((sessions, at) => {
      sessions.goLive(at.canvas as never);
      expect(at.win.curbsideDemo).toBe('second');
    })).toBe(true);
    // Turned back, and that town left later.
    expect(await gone((sessions, at) => {
      sessions.drop();
      sessions.close();
      at.win.curbsideDemo = undefined;
    })).toBe(true);
  });

  it('left behind, its page goes also where the browser keeps the getters it had put on the document', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const at = page(), sessions = new PageScope(at.win), clean = StandbyPage.globalsOf(at.win);
    // V8 keeps a property that was taken off in the shapes the object once had, for as long as it likes.
    const kept: unknown[] = [];
    const arrive = () => {
      const town = sessions.prepare([new Node_('div', 'hud') as never], { html: [], body: [] }, clean);
      for (const o of [at.win.document, at.win, at.win.console]) kept.push(Object.getOwnPropertyDescriptors(o));
      kept.push(Promise.prototype.then);
      sessions.goLive(at.canvas as never);
      expect(doc().body).not.toBe(town.body);
      expect((at.win.document as unknown as { body: unknown }).body).toBe(town.body);
      return [new WeakRef(town), new WeakRef(town.body)];
    };
    sessions.open();
    const second = arrive();
    const third = arrive();
    for (let i = 0; i < 5 && second.some((r) => r.deref()); i++) {
      await new Promise((r) => setTimeout(r, 0));
      collect();
    }
    expect(second.map((r) => !r.deref())).toEqual([true, true]);
    expect(third.map((r) => !r.deref())).toEqual([false, false]);
    // What is kept still answers, with the page on screen.
    expect((kept[0] as { body: { get(): unknown } }).body.get()).toBe(third[1].deref());
  });

  it('dropped, none of its callbacks ever runs', async () => {
    let ran = 0;
    let settled!: () => void;
    next.run(() => {
      p.win.setTimeout(() => ran++, 5);
      p.win.requestAnimationFrame(() => ran++);
      void new Promise<void>((r) => (settled = r)).then(() => ran++);
    });
    let resumed = false;
    void next.wait(Promise.resolve()).then(() => (resumed = true));
    scope.drop();
    settled();
    p.tick();
    p.frames.splice(0).forEach((f) => f(0));
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toBe(0);
    expect(resumed).toBe(false);
    expect(p.win.curbsideDemo).toBe('first');
  });

  it('let go while a pipeline it asked for compiles, it doesn\'t keep the next one waiting for that pipeline', async () => {
    let compiled!: (p: object) => void;
    const device = {
      createPipelineLayout: () => ({}),
      createRenderPipeline: () => ({}),
      createRenderPipelineAsync: () => new Promise<object>((r) => (compiled = r)),
    };
    sharePipelines({ backend: { device } } as unknown as THREE.WebGPURenderer);
    const layout = (device.createPipelineLayout as (d: object) => object)({ bindGroupLayouts: [] });
    const want = { layout, vertex: { module: {} } };
    const ask = device.createRenderPipelineAsync as (d: object) => Promise<object>;
    next.run(() => void ask(want));
    scope.drop();
    const pipeline = {};
    let got: object | null = null;
    const again = scope.prepare([], { html: [], body: [] }, StandbyPage.globalsOf(p.win));
    again.run(() => void ask(want).then((x) => (got = x)));
    compiled(pipeline);
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toBe(pipeline);
    scope.drop();
  });

  it('asks for its files under its own name, so none waits on what a page let go had asked for', () => {
    let name!: (url: string) => string;
    separateLoads({ setURLModifier: (fn) => (name = fn) }, () => scope.session);
    const here = name('/assets/car.glb?v=1');
    const there = next.run(() => name('/assets/car.glb?v=1')) as string;
    scope.drop();
    const again = scope.prepare([], { html: [], body: [] }, StandbyPage.globalsOf(p.win));
    const third = again.run(() => name('/assets/car.glb?v=1')) as string;
    expect(new Set([here, there, third]).size).toBe(3);
    // The server is asked for the same file each time.
    for (const url of [here, there, third]) expect(new URL(url, 'http://x').search).toBe('?v=1');
    expect(new Set([here, there, third].map((u) => u.split('#')[0])).size).toBe(1);
    expect(name('blob:http://x/1')).toBe('blob:http://x/1');
    scope.drop();
  });

  it('let go while a file is on its way, it hears no more of it, and nobody after it waits on it', async () => {
    const { load } = THREE.FileLoader.prototype;
    vi.stubGlobal('ProgressEvent', class {});
    const answers: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((r) => answers.push(r)));
    try {
      finishLoads(THREE.FileLoader as never, () => scope.nextPage);
      const heard: string[] = [];
      const ask = (who: string) => new THREE.FileLoader().load('http://x/pickups.glb', () => heard.push(`${who} in ${scope.nextPage ? 'its own page' : 'the one on screen'}`));
      const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
      next.run(() => ask('waiting'));
      answers.shift()!(new Response('a'));
      await settle();
      expect(heard.splice(0)).toEqual(['waiting in its own page']);
      next.run(() => ask('let go'));
      scope.drop();
      answers.shift()!(new Response('b'));
      await settle();
      expect(heard).toEqual([]);
      // (three asks no second time for a file it still has somebody down for.)
      ask('next');
      expect(answers).toHaveLength(1);
      answers.shift()!(new Response('c'));
      await settle();
      expect(heard).toEqual(['next in the one on screen']);
    } finally {
      THREE.FileLoader.prototype.load = load;
      vi.unstubAllGlobals();
    }
  });

  it('let go, or gone from the screen, while a file waits for another try: the next one to ask gets it', async () => {
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
    const answers: Response[] = [];
    let asked = 0;
    vi.stubGlobal('location', new URL('http://x/'));
    vi.stubGlobal('fetch', async () => (asked++, answers.shift() ?? new Response('', { status: 503 })));
    // In the page's order (`main.ts`): the downloads first, then the scope that tells the sessions' timers apart.
    const own = page();
    vi.stubGlobal('setTimeout', own.win.setTimeout);
    vi.stubGlobal('clearTimeout', own.win.clearTimeout);
    try {
      retryFetch();
      const sessions = new PageScope(own.win);
      vi.stubGlobal('setTimeout', own.win.setTimeout);
      vi.stubGlobal('clearTimeout', own.win.clearTimeout);
      keepVersionedDownloads();
      const { fetch: get } = globalThis, clean = { ...StandbyPage.globalsOf(own.win), fetch: get };
      const ask = async (file: string, heard: string[]) => void heard.push(await (await get(`http://x/assets/${file}?v=1`)).text());
      sessions.open();

      const first: string[] = [], second: string[] = [];
      const waiting = sessions.prepare([], { html: [], body: [] }, clean);
      // (The test runner waits for this function too, and is not to be taken for the session.)
      await null;
      // Its code is still at it when the answer comes: what is awaited in the same task is taken for its own.
      waiting.enter();
      void ask('town.glb', first);
      for (let i = 0; i < 20; i++) await null;
      expect(waiting.entered).toBe(true);
      waiting.leave();
      expect(asked).toBe(1);
      sessions.drop();
      const again = sessions.prepare([], { html: [], body: [] }, clean);
      again.run(() => void ask('town.glb', second));
      answers.push(new Response('the town'));
      own.tick();
      await settle();
      expect(second).toEqual(['the town']);
      expect(asked).toBe(2);

      // The session on screen the same: its timers go with it.
      const third: string[] = [];
      void ask('sign.glb', first);
      await settle();
      sessions.close();
      void ask('sign.glb', third);
      answers.push(new Response('the sign'));
      own.tick();
      await settle();
      expect(third).toEqual(['the sign']);

      // What failed for good is not kept: whoever asks next has it fetched again.
      const lost = ask('late.glb', first).catch(() => 'lost');
      for (let i = 0; i < 5; i++) (await settle(), own.tick());
      await lost;
      const before = asked, fourth: string[] = [];
      answers.push(new Response('late'));
      await ask('late.glb', fourth);
      expect([asked - before, fourth]).toEqual([1, ['late']]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('what the page keeps from session to session is nobody\'s to take off', () => {
    const radio = scope.keep({ playing: false, play() { this.playing = true; p.win.setInterval(() => {}, 200); } });
    next.run(() => radio.play());
    radio.play();
    expect(radio.playing).toBe(true);
    expect(p.intervals.size).toBe(2);
    scope.close();
    expect(p.intervals.size).toBe(2);
  });
});
