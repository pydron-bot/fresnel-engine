/**
 * The side of one player (`ReplicationClient`). Their own entity answers at once: it is moved here with every input, and
 * put right when the server says otherwise, by playing the inputs again that it hasn't seen yet. Everything else is
 * shown a moment late, between two snapshots, so that it moves evenly whatever the network does.
 */
import type { EntityId, GameWorld } from '../../core/ecs';
import { fillGroup } from '../components/fields';
import type { ComponentData, ComponentType } from '../components/types';
import { BitReader, BitWriter } from './bits';
import { between, eachField, packComponent, replicationKey, same, unpackComponent, writeComponent, type PackedComponent, type ReplicatedComponent } from './fields';
import { BYE, checkInput, HELLO, INPUT, kind, LONGEST, NET_VERSION, readEntity, REASONS, REFUSED, SEEN, SNAPSHOT, WELCOME, type NetView, type PackedEntity, type RefusedReason } from './protocol';

export interface ReplicationClientOptions<Input = any> {
  /** A world for what the server shows. Entities of the game's own may live in it too. */
  world: GameWorld;
  /** As the server has them. */
  components: readonly ReplicatedComponent[];
  input: ReplicatedComponent<Input>;
  /** As the server has it: called to know at once what an input will do. */
  move(world: GameWorld, entity: EntityId, input: Input, dt: number): void;
  /** Something came into view, or is gone again. Its components are there both times. */
  appear?(entity: EntityId): void;
  vanish?(entity: EntityId): void;
  /** From an earlier session: the place is taken again if it is still kept. */
  token?: string;
  /** Seconds in which a correction is mostly smoothed over. Default 0.1. */
  smooth?: number;
  /** A correction of more than this, in the field's own unit, isn't smoothed but shown at once. Default 5. */
  jump?: number;
}
export type ReplicationState = 'offline' | 'joining' | 'playing' | 'refused' | 'lost';

/** Inputs sent again until the server has them, at most, and how many ticks go into one message. */
const AGAIN = 12;
const SEND_EVERY = 2;
const PENDING = 180;
const REMEMBERED = 96;
/** Without a word from the server for so long, the connection is lost, s. */
const SILENCE = 5;
/** The most others are shown late, ticks. */
const LATEST = 45;
/** So many messages in a row later than that: the server stood still, or the way there has changed. */
const SHIFTED = 5;

interface Pending { seq: number; input: PackedComponent }
interface Shown { entity: EntityId; put: PackedEntity | null }

export class ReplicationClient<Input = any> {
  state: ReplicationState = 'offline';
  /** Why the server said no. */
  refused: RefusedReason | null = null;
  /** Keep it to come back after a break or a reload. */
  token = '';
  playerId = 0;
  readonly stats = { snapshots: 0, unusable: 0, bytesIn: 0, bytesOut: 0, corrections: 0, /** The last correction of a number, in its unit. */ error: 0, /** How late others are shown, s. */ late: 0 };
  private readonly key: number;
  private send: ((bytes: Uint8Array) => void) | null = null;
  private tickRate = 60;
  private sendEvery = 3;
  private clock = 0;
  private heard = 0;
  private seq = 0;
  private pending: Pending[] = [];
  /** What the server said, by tick, oldest first. */
  private views = new Map<number, { view: NetView; own: number }>();
  private newest = 0;
  private all = false;
  /** The server's tick less ours, by the quickest messages; and how much later the slow ones are. */
  private ahead: number | null = null;
  private spread = 0;
  private late = 0;
  /** The number of this connection, so that nothing left over from the last one is taken for it. */
  private attempt = 0;
  private play = 0;
  private readonly shown = new Map<number, Shown>();
  private own = 0;
  /** The own entity's components a tick ago. */
  private before = new Map<string, any>();
  private fixes: { c: ReplicatedComponent; from: any; to: any }[] = [];
  private fading = 0;

  constructor(private readonly o: ReplicationClientOptions<Input>) {
    this.key = replicationKey(o.components, o.input);
    checkInput(o.input);
    this.token = o.token ?? '';
  }

  /** The entity this player steers, once it is there. */
  get entity(): EntityId | null {
    return this.shown.get(this.own)?.entity ?? null;
  }
  /** The server's tick others are shown at now. */
  get shownTick(): number {
    return this.play;
  }

  /** Begin, or begin again after a break: the place is the same as long as the server keeps it. */
  connect(send: (bytes: Uint8Array) => void): void {
    this.send = send;
    this.state = 'joining';
    this.refused = null;
    this.heard = this.clock;
    this.seq = 0;
    this.pending = [];
    this.views.clear();
    this.newest = 0;
    this.ahead = null;
    this.spread = this.late = 0;
    this.all = false;
    this.attempt++;
    this.hello();
  }
  /** Leave for good: the server gives the place away at once. */
  leave(): void {
    if (this.state === 'playing') {
      const w = new BitWriter();
      kind(w, BYE);
      this.out(w);
    }
    this.end('offline');
    this.token = '';
  }
  private end(state: ReplicationState): void {
    this.state = state;
    this.send = null;
    for (const id of [...this.shown.keys()]) this.hide(id);
    this.own = 0;
  }
  private hello(): void {
    const w = new BitWriter();
    kind(w, HELLO);
    w.bits(NET_VERSION, 8);
    w.bits(this.key, 32);
    w.whole(this.attempt);
    w.flag(this.token !== '');
    if (this.token) w.string(this.token);
    this.out(w);
  }
  private out(w: BitWriter): void {
    const bytes = w.done();
    this.stats.bytesOut += bytes.length;
    this.send?.(bytes);
  }

  // ---- hearing -------------------------------------------------------------------------------
  /** Hand over every message that arrives. */
  receive(bytes: Uint8Array): void {
    if (!this.send) return;
    this.stats.bytesIn += bytes.length;
    let act: () => void;
    try {
      act = this.read(bytes);
    } catch {
      this.stats.unusable++;
      return;
    }
    this.heard = this.clock;
    // Outside: an error in the game's own `move`, `appear` or `vanish` is the game's to hear of.
    act();
  }
  /** Reads all of a message before anything is done. Throws for what no server sends. */
  private read(bytes: Uint8Array): () => void {
    const r = new BitReader(bytes), k = r.bits(3);
    if (k === WELCOME) return this.welcome(r);
    if (k === SNAPSHOT) return this.state === 'playing' ? this.snapshot(r) : () => {};
    if (k !== REFUSED) throw new Error('No server sends that.');
    const why = REASONS[r.bits(3)] ?? 'broken';
    return () => {
      // A late word from a connection that this one has replaced means nothing.
      if (why === 'replaced' && this.state === 'joining') return;
      this.refused = why;
      this.end('refused');
    };
  }
  private welcome(r: BitReader): () => void {
    const attempt = r.whole(), token = r.string(32), id = r.whole(), tick = r.whole(), rate = r.whole(), every = r.whole();
    if (!rate || !every) throw new Error('A game without time.');
    return () => {
      if (this.state !== 'joining' || attempt !== this.attempt) return;
      this.token = token;
      this.playerId = id;
      this.tickRate = rate;
      this.sendEvery = every;
      this.play = tick;
      this.state = 'playing';
    };
  }
  private snapshot(r: BitReader): () => void {
    const { components } = this.o, tick = r.whole(), back = r.whole(), seq = r.whole(), own = r.whole(), base = back ? this.views.get(tick - back) : undefined;
    if (tick <= this.newest && this.views.has(tick)) return () => this.time(tick);
    if (back && !base)
      return () => {
        // What it builds on never came, or was too long ago: ask for everything.
        this.time(tick);
        this.stats.unusable++;
        if (tick - back > this.newest || !this.views.size) this.all = true;
      };
    const view = new Map<number, PackedEntity>(base?.view);
    let id = 0;
    for (let n = r.whole(); n > 0; n--) view.delete((id += r.whole()));
    id = 0;
    while (r.flag()) {
      id += r.whole();
      view.set(id, readEntity(r, components, base?.view.get(id) ?? null));
    }
    return () => this.learn(tick, view, own, seq);
  }
  private learn(tick: number, view: NetView, own: number, seq: number): void {
    this.time(tick);
    this.stats.snapshots++;
    this.views.set(tick, { view, own });
    // One that was overtaken is still good to show, but says nothing new.
    if (tick < this.newest) {
      this.views = new Map([...this.views].sort((a, b) => a[0] - b[0]));
      return;
    }
    this.newest = tick;
    this.all = false;
    while (this.views.size > REMEMBERED) this.views.delete(this.views.keys().next().value!);
    if (own !== this.own) this.steer(own);
    if (own) this.correct(view.get(own), seq);
  }
  private time(tick: number): void {
    const a = tick - this.clock;
    this.late = this.ahead !== null && this.ahead - a > LATEST ? this.late + 1 : 0;
    if (this.late >= SHIFTED) {
      // Not one that is late but all of them. To wait for the old times to come back would take many seconds.
      this.ahead = a;
      this.spread = this.late = 0;
      if (tick < this.newest) {
        // And one that claimed to be far ahead was nonsense: begin again without it.
        this.views.clear();
        this.newest = 0;
        this.all = true;
      }
    } else if (this.ahead === null) {
      this.ahead = a;
      this.play = tick - this.sendEvery * 2;
    } else this.ahead += (a - this.ahead) * (a > this.ahead ? 0.25 : 0.01);
    this.spread = Math.max(this.spread * 0.995, this.ahead - a);
  }

  // ---- the own entity ------------------------------------------------------------------------
  private steer(own: number): void {
    // What it was is shown like all others from now on, from where it is.
    const old = this.shown.get(this.own);
    if (old) old.put = null;
    this.own = own;
    this.before = new Map();
    this.fixes = [];
  }
  private correct(now: PackedEntity | undefined, seq: number): void {
    this.pending = this.pending.filter((p) => p.seq > seq);
    if (!now) return;
    const { world, components, move } = this.o, fresh = !this.shown.has(this.own), entity = this.show(this.own, now), was = new Map<string, any>(), seen = new Map<string, any>();
    if (!fresh) for (const c of components) {
      const d = world.getComponent(entity, c.type);
      if (!d) continue;
      was.set(c.type.name, structuredClone(d));
      seen.set(c.type.name, this.view(entity, c.type));
    }
    this.put(entity, now, null, 1);
    // What is drawn lies between the last tick and the one before: both as they are now known to have been.
    const old = this.before;
    this.copy();
    this.pending.forEach((p, i) => {
      if (i === this.pending.length - 1) this.copy();
      move(world, entity, this.unpack(p.input), 1 / this.tickRate);
    });
    if (fresh) return;
    // Where it is drawn now slides over to where it is.
    let error = 0, wrong = false;
    const fixes: typeof this.fixes = [];
    for (const c of components) {
      const to = world.getComponent<any>(entity, c.type), before = was.get(c.type.name), drawn = seen.get(c.type.name);
      if (!to || !before || !drawn) continue;
      eachField(c, before, to, (f, a, b) => {
        if (f.between === 'older') return;
        const d = distance(f.between, a, b);
        if (f.between !== 'rotation') error = Math.max(error, d);
        // Less than this is only what was rounded on the way.
        if (!(d <= f.step * 2)) wrong = true;
      });
      fixes.push({ c, from: drawn, to: structuredClone(to) });
    }
    if (!wrong) {
      // As good as right: go on from what was there, which was never rounded. But not where the player's inputs did
      // nothing to it: there the server's word is the last one, however small the difference.
      this.before = old;
      components.forEach((c, n) => {
        const to = world.getComponent<any>(entity, c.type), before = was.get(c.type.name);
        if (to && before) eachField(c, before, to, (f, a, b, set, i) => {
          if (f.between !== 'older' && (same(f.pack(a), now[n]![i]) || !same(f.pack(b), now[n]![i]))) set(a);
        });
      });
    } else {
      this.stats.corrections++;
      this.stats.error = error;
      this.fixes = fixes;
      this.fading = 1;
    }
  }
  private copy(): void {
    const e = this.entity;
    this.before = new Map();
    if (e !== null) for (const c of this.o.components) {
      const d = this.o.world.getComponent(e, c.type);
      if (d) this.before.set(c.type.name, structuredClone(d));
    }
  }
  private unpack(input: PackedComponent): Input {
    const data = fillGroup(this.o.input.type.fields, {});
    unpackComponent(this.o.input, data, input);
    return data as Input;
  }

  // ---- one tick ------------------------------------------------------------------------------
  /** One tick of the game, `tickRate` times a second, with what the player does. */
  update(input?: Input): void {
    this.clock++;
    if (!this.send) return;
    if (this.clock - this.heard > SILENCE * this.tickRate) return this.end('lost');
    if (this.state === 'joining') {
      if (this.clock % 15 === 0) this.hello();
      return;
    }
    // As the server will read it, or the two would never agree.
    const packed = packComponent(this.o.input, input ?? fillGroup(this.o.input.type.fields, {}), undefined, 0), entity = this.entity;
    this.pending.push({ seq: ++this.seq, input: packed });
    if (this.pending.length > PENDING) this.pending.shift();
    if (entity !== null) {
      this.copy();
      this.o.move(this.o.world, entity, this.unpack(packed), 1 / this.tickRate);
    }
    this.fading *= Math.exp(-1 / (this.tickRate * Math.max(1e-3, (this.o.smooth ?? 0.1) / 2)));
    this.others();
    if (this.seq % SEND_EVERY === 0) this.say();
  }
  private say(): void {
    const w = new BitWriter(), last = this.pending.slice(-AGAIN).reverse(), body = new BitWriter();
    let n = 0;
    for (const p of last) {
      const one = new BitWriter(32);
      writeComponent(one, this.o.input, p.input, n ? last[n - 1].input : null);
      // Big inputs are sent again less often, or the server would take none of them.
      if (n && body.length + one.length > LONGEST * 8 - 128) break;
      body.append(one);
      n++;
    }
    kind(w, INPUT);
    w.whole(this.newest);
    w.flag(this.all);
    w.whole(last[0].seq);
    w.whole(Math.min(2 ** 20, Math.max(0, Math.round((this.newest + SEEN - this.play) * 256))));
    w.bits(n - 1, 4);
    w.append(body);
    this.out(w);
  }

  // ---- everything else -----------------------------------------------------------------------
  private others(): void {
    if (this.ahead === null) return;
    // Late enough that the next snapshot is mostly there, even after one was lost.
    const late = Math.min(LATEST, this.sendEvery * 2 + this.spread), want = this.clock + this.ahead - late, off = want - this.play;
    this.play = Math.abs(off) > 30 ? want : this.play + 1 + Math.max(-0.25, Math.min(0.25, off * 0.1));
    this.stats.late = late / this.tickRate;
    let a: NetView | null = null, b: NetView | null = null, from = 0, to = 0;
    for (const [tick, { view }] of this.views) {
      if (tick <= this.play || !a) {
        a = view;
        from = tick;
      } else {
        b = view;
        to = tick;
        break;
      }
    }
    if (!a) return;
    let k = b ? Math.max(0, (this.play - from) / (to - from)) : 1;
    if (!b && this.views.size > 1) {
      // The next one is late or lost: go on as it went, for no longer than one takes.
      const [[t0, v0]] = [...this.views].slice(-2);
      b = a;
      a = v0.view;
      k = 1 + Math.min(this.sendEvery, this.play - from) / (from - t0);
      if (k < 1) k = 1;
    }
    const there = k >= 1 && b ? b : a;
    for (const id of this.shown.keys()) if (id !== this.own && !there.has(id)) this.hide(id);
    for (const [id, now] of there) {
      if (id === this.own) continue;
      const was = a.get(id) ?? now, next = b?.get(id) ?? was, s = this.shown.get(id);
      if (s && was === next && s.put === was) continue;
      const entity = this.show(id, was);
      this.put(entity, next, was, k);
      this.shown.get(id)!.put = was === next ? was : null;
    }
  }
  private show(id: number, now: PackedEntity): EntityId {
    const known = this.shown.get(id);
    if (known) return known.entity;
    const { world } = this.o, entity = world.createEntity();
    this.shown.set(id, { entity, put: null });
    this.put(entity, now, null, 1);
    this.o.appear?.(entity);
    return entity;
  }
  private hide(id: number): void {
    const s = this.shown.get(id);
    if (!s) return;
    this.shown.delete(id);
    this.o.vanish?.(s.entity);
    this.o.world.destroyEntity(s.entity);
  }
  private put(entity: EntityId, now: PackedEntity, older: PackedEntity | null, k: number): void {
    const { world, components } = this.o;
    components.forEach((c, i) => {
      // What the older snapshot had is there until the newer one's time has come.
      const p = now[i] ?? (k < 1 ? older?.[i] : undefined);
      if (!p || (older && !older[i] && k < 1)) return world.removeComponent(entity, c.type);
      const data = world.getComponent(entity, c.type) ?? world.addComponent(entity, c.type, fillGroup(c.type.fields, {}) as never);
      unpackComponent(c, data, p, older?.[i], k);
    });
  }

  /**
   * What to draw of an entity. For the player's own this is smooth where the component itself is right: corrections fade,
   * and `alpha` (0 … 1) lies between the last tick and this one, for screens faster than the game.
   */
  view<C extends ComponentType<any>>(entity: EntityId, type: C, alpha = 1): ComponentData<C> | undefined {
    const sim = this.o.world.getComponent<any>(entity, type);
    if (!sim || entity !== this.entity) return sim;
    const c = this.o.components.find((x) => x.type.name === type.name), before = this.before.get(type.name);
    if (!c) return sim;
    const out = structuredClone(sim), fix = this.fixes.find((f) => f.c === c), w = this.fading < 0.01 ? 0 : this.fading, jump = this.o.jump ?? 5;
    if (before) eachField(c, before, out, (f, a, b, set) => set(between(f.between, a, b, alpha)));
    if (fix && w) {
      const to = structuredClone(fix.to), offs: { from: any; to: any }[] = [];
      eachField(c, fix.from, to, (_, a, b) => offs.push({ from: a, to: b }));
      eachField(c, out, out, ({ between: how }, _, b, set, i) => {
        const { from, to: t } = offs[i];
        if (how === 'rotation') return set(between('rotation', b, from, w));
        if (how === 'older' || distance(how, from, t) > jump) return;
        const slide = (x: number, p: number, q: number): number => x + (how === 'angle' ? Math.atan2(Math.sin(p - q), Math.cos(p - q)) : p - q) * w;
        set(typeof b === 'number' ? slide(b, from, t) : b.map((x: number, n: number) => slide(x, from[n], t[n])));
      });
    }
    return out;
  }
}

/** How far apart two values of a field that mixes are. */
function distance(how: string, a: any, b: any): number {
  // The same turn can be written with either sign.
  if (how === 'rotation') return Math.min(...[1, -1].map((s) => Math.hypot(...(a as number[]).map((x, i) => x - s * b[i]))));
  const d = (x: number, y: number): number => (how === 'angle' ? Math.atan2(Math.sin(x - y), Math.cos(x - y)) : x - y);
  return typeof a === 'number' ? Math.abs(d(a, b)) : Math.hypot(...(a as number[]).map((x, i) => d(x, b[i])));
}
