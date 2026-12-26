/**
 * The side that decides (`ReplicationServer`). It plays the game in a `GameWorld`, takes every player's input once a
 * tick, and tells each of them what changed among the things they may know about, against what they have confirmed.
 * It knows no transport: bytes go out through a function and come in through another.
 */
import type { EntityId, GameWorld } from '../../core/ecs';
import { fillGroup } from '../components/fields';
import type { ComponentType } from '../components/types';
import { BitReader, BitWriter } from './bits';
import { keepFields, packComponent, readComponent, replicationKey, unpackComponent, type PackedComponent, type ReplicatedComponent } from './fields';
import { BYE, checkInput, HELLO, INPUT, kind, LONGEST, NET_VERSION, REASONS, REFUSED, SEEN, SNAPSHOT, WELCOME, writeEntity, type NetView, type PackedEntity, type RefusedReason } from './protocol';

/** Somebody who plays, connected or expected back. */
export interface ReplicationPlayer {
  /** From 1, never given twice. */
  readonly id: number;
  /** The entity they steer, or null. */
  readonly entity: EntityId | null;
  readonly connected: boolean;
  /** Bytes sent to them and heard from them in the last whole second. */
  readonly rate: { readonly out: number; readonly in: number };
}
export interface ReplicationServerOptions<Input = any> {
  world: GameWorld;
  /** The same list, in the same order, on both sides. */
  components: readonly ReplicatedComponent[];
  /** What a player does in one tick, as a component of its own. What lies outside its ranges can't be sent. */
  input: ReplicatedComponent<Input>;
  /** Ticks a second. Default 60. */
  tickRate?: number;
  /** A snapshot every so many ticks. Default 3. */
  sendEvery?: number;
  /**
   * One tick of what a player's input does to their own entity. The client calls the same function to know at once what
   * the server will say, so it must use nothing the client can't know.
   */
  move(world: GameWorld, entity: EntityId, input: Input, dt: number): void;
  /**
   * Somebody new. Returns the entity they steer: made here, and given to {@link ReplicationServer.add}. To turn them away,
   * {@link ReplicationServer.kick} them here and return null.
   */
  join?(player: ReplicationPlayer): EntityId | null;
  /** They are gone for good. Their entity is taken out unless this returns true. */
  leave?(player: ReplicationPlayer): boolean | void;
  /**
   * Who gets to know what: how much `entity` matters to a player, 0 for not at all. The more, the sooner it is sent when
   * not everything fits. `known`: they know of it now. Default: everybody everything. See {@link interestByDistance}.
   */
  interest?(player: ReplicationPlayer, entity: EntityId, known: boolean): number;
  maxPlayers?: number;
  /**
   * The longest snapshot, bytes: what doesn't fit follows in the next. Default 1200, which a network passes on whole.
   * Only a single entity that needs more than half of it alone may go beyond.
   */
  maxBytes?: number;
  /** How long the place of somebody who has played is kept when they stop answering, s. Default 30. */
  keepFor?: number;
  /** How far back a shot is judged, s. Default 0.25. */
  maxRewind?: number;
}
export interface ReplicationConnection {
  /** Hand over every message that arrives. */
  receive(bytes: Uint8Array): void;
  /** The connection is gone. The player's place is kept for a while. */
  close(): void;
}

/** Limits on what is taken from outside. Messages for every tick (a client sends one every other), and how many at once, s. */
const PER_TICK = 1.5;
const BURST = 2;
/** How far a player's inputs may be ahead of the last one used, s: a client gives up after less. */
const AHEAD = 10;
/** Messages that make no sense until a connection is closed. */
const MISTAKES = 12;
/** Snapshots that are remembered for somebody who doesn't confirm them, at most, and for how long, s. */
const REMEMBERED = 64;
const REMEMBER_FOR = 2;
/** Inputs kept waiting so that a late one is no gap, and how many more before the oldest are taken together. */
const WAITING = 2;
const SLACK = 3;
/** Ticks somebody's entity waits for an input that is late. After that it goes on without one. */
const WAIT = 12;
/** Without a new snapshot confirmed for so long, a connection counts as gone, s. Whatever else it says. */
const SILENCE = 5;

interface Waiting { seq: number; view: number; input: PackedComponent }
interface Line {
  send: (bytes: Uint8Array) => void;
  closed: () => void;
  player: Player | null;
  budget: number;
  mistakes: number;
  /** The tick of the last sign that somebody plays at the other end. */
  heard: number;
  /** The number of their last HELLO: they may begin again on the same line, and an old one may come late. */
  attempt: number;
  open: boolean;
}
interface Player extends ReplicationPlayer {
  entity: EntityId | null;
  rate: { out: number; in: number };
  token: string;
  line: Line | null;
  /** The tick their line was lost at. */
  gone: number;
  /** They have confirmed a snapshot once. Nobody else's place is kept. */
  met: boolean;
  inputs: Waiting[];
  last: PackedComponent;
  /** The last input that was used, and the tick they saw the others at when they gave it. */
  seq: number;
  view: number;
  held: number;
  started: boolean;
  acked: number;
  sent: Map<number, NetView>;
  debt: Map<number, number>;
  count: { out: number; in: number };
}
interface Entry {
  id: number;
  entity: EntityId;
  now: PackedEntity;
  /** The tick of `now`. */
  at: number;
  /** This tick's changes as they are sent, by what a player knew: many know the same. */
  told: Map<PackedEntity | null, BitWriter>;
}

export class ReplicationServer<Input = any> {
  /** The tick that was played last. */
  tick = 0;
  readonly tickRate: number;
  private readonly key: number;
  private readonly players = new Map<number, Player>();
  private readonly lines = new Set<Line>();
  private readonly entries = new Map<EntityId, Entry>();
  private readonly past: { tick: number; at: Map<EntityId, PackedEntity> }[] = [];
  private readonly rewinds: boolean;
  private nextPlayer = 1;
  private nextEntity = 1;

  constructor(private readonly o: ReplicationServerOptions<Input>) {
    this.tickRate = o.tickRate ?? 60;
    for (const [name, v, from] of [['tickRate', this.tickRate, 1], ['sendEvery', o.sendEvery ?? 3, 1], ['maxPlayers', o.maxPlayers ?? 64, 0], ['maxBytes', o.maxBytes ?? 1200, 64]] as const)
      if (!Number.isSafeInteger(v) || v < from) throw new Error(`ReplicationServer: ${name} must be a whole number from ${from}.`);
    checkInput(o.input);
    this.key = replicationKey(o.components, o.input);
    this.rewinds = o.components.some((c) => c.rewinds);
  }

  /** Everybody who has a place. */
  get playing(): Iterable<ReplicationPlayer> {
    return this.players.values();
  }

  /** From now on this entity is replicated: its components of the list, whichever it has. */
  add(entity: EntityId): void {
    if (this.entries.has(entity)) return;
    const e: Entry = { id: this.nextEntity++, entity, now: [], at: this.tick, told: new Map() };
    this.entries.set(entity, e);
    this.look(e);
  }
  /** No longer, for example because it was destroyed. Destroyed entities are also noticed by themselves. */
  remove(entity: EntityId): void {
    this.entries.delete(entity);
  }
  /** Somebody else steers it, or nobody. */
  steer(playerId: number, entity: EntityId | null): void {
    const p = this.players.get(playerId);
    if (p) p.entity = entity;
  }

  // ---- connections ---------------------------------------------------------------------------
  /** A new connection. `send` gives bytes to whoever is at the other end, `closed` ends it from this side. */
  connect(send: (bytes: Uint8Array) => void, closed: () => void = () => {}): ReplicationConnection {
    const line: Line = { send, closed, player: null, budget: BURST * PER_TICK * this.tickRate, mistakes: 0, heard: this.tick, attempt: 0, open: true };
    this.lines.add(line);
    return {
      receive: (bytes) => this.receive(line, bytes),
      close: () => this.drop(line),
    };
  }
  /** Out of the game, at once and for good. */
  kick(playerId: number): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.line) this.refuse(p.line, 'removed');
    this.end(p);
  }

  private receive(line: Line, bytes: Uint8Array): void {
    if (!line.open || line.budget < 1) return;
    line.budget--;
    let act: () => void;
    try {
      act = this.read(line, bytes);
    } catch {
      // Damaged, or somebody tries what happens. Once is an accident.
      if (++line.mistakes >= MISTAKES) this.refuse(line, 'broken');
      return;
    }
    // Outside: an error in the game's own `join` or `leave` is the game's to hear of.
    act();
  }
  /** Reads all of a message before anything is done. Throws for what no client sends. */
  private read(line: Line, bytes: Uint8Array): () => void {
    if (!ArrayBuffer.isView(bytes) || bytes.length > LONGEST) throw new Error('That is no message.');
    if (line.player) line.player.count.in += bytes.length;
    const r = new BitReader(bytes), k = r.bits(3), p = line.player;
    if (k === HELLO) {
      if (r.bits(8) !== NET_VERSION || r.bits(32) !== this.key) return () => this.refuse(line, 'version');
      const attempt = r.whole(), token = r.flag() ? r.string(32) : '';
      return () => this.hello(line, attempt, token);
    }
    if (k !== INPUT && k !== BYE) throw new Error('Nobody sends that.');
    // It may have overtaken the HELLO.
    if (!p) return () => {};
    if (k === INPUT) return this.input(line, p, r);
    return () => {
      this.drop(line);
      this.end(p);
      line.closed();
    };
  }
  private hello(line: Line, attempt: number, token: string): void {
    if (line.player && attempt < line.attempt) return;
    let p = line.player;
    if (!p && token) for (const q of this.players.values()) if (q.token === token) p = q;
    if (!p) {
      if (this.players.size >= (this.o.maxPlayers ?? 64)) return this.refuse(line, 'full');
      const id = this.nextPlayer++, idle = packComponent(this.o.input, fillGroup(this.o.input.type.fields, {}), undefined, 0);
      const made = (p = {
        id, entity: null, get connected() { return this.line !== null; }, rate: { out: 0, in: 0 }, token: secret(), line, gone: this.tick, met: false,
        inputs: [], last: idle, seq: 0, view: 0, held: 0, started: false, acked: 0, sent: new Map(), debt: new Map(), count: { out: 0, in: 0 },
      } as Player);
      this.players.set(id, made);
      line.player = made;
      try {
        made.entity = this.o.join?.(made) ?? null;
      } catch (e) {
        this.players.delete(id);
        line.player = null;
        throw e;
      }
      if (!this.players.has(id)) return this.takeOut(made);
    } else if (p.line !== line || attempt > line.attempt) {
      // Back again, or from another window: the old connection makes room.
      if (p.line && p.line !== line) this.refuse(p.line, 'replaced');
      p.inputs = [];
      p.seq = p.acked = 0;
      p.started = false;
      p.sent.clear();
      p.debt.clear();
    }
    if (attempt > line.attempt || !line.player) line.heard = this.tick;
    line.attempt = attempt;
    p.line = line;
    line.player = p;
    const w = new BitWriter();
    kind(w, WELCOME);
    w.whole(attempt);
    w.string(p.token);
    w.whole(p.id);
    w.whole(this.tick);
    w.whole(this.tickRate);
    w.whole(this.o.sendEvery ?? 3);
    this.send(line, w);
  }
  private input(line: Line, p: Player, r: BitReader): () => void {
    const acked = r.whole(), all = r.flag(), newest = r.whole(), view = acked + SEEN - r.whole() / 256, n = r.bits(4) + 1;
    // Nobody is that far ahead of what they have sent so far.
    if (newest > p.seq + AHEAD * this.tickRate) throw new Error('Inputs from nowhere.');
    const read: Waiting[] = [];
    let last: PackedComponent | null = null;
    for (let i = 0; i < n; i++) read.push({ seq: newest - i, view: view - i, input: (last = readComponent(r, this.o.input, last)) });
    return () => {
      if (all) p.acked = 0;
      else if (acked > p.acked && p.sent.has(acked)) {
        p.acked = acked;
        p.met = true;
        line.heard = this.tick;
        for (const t of p.sent.keys()) if (t < acked) p.sent.delete(t);
      }
      for (const w of read.reverse()) {
        const at = p.inputs.length ? p.inputs[p.inputs.length - 1].seq : p.seq;
        if (w.seq > at) p.inputs.push(w);
      }
    };
  }
  private refuse(line: Line, why: RefusedReason): void {
    const w = new BitWriter();
    kind(w, REFUSED);
    w.bits(REASONS.indexOf(why), 3);
    this.send(line, w);
    this.drop(line);
    line.closed();
  }
  private drop(line: Line): void {
    line.open = false;
    this.lines.delete(line);
    const p = line.player;
    if (p?.line === line) {
      p.line = null;
      p.gone = this.tick;
      p.sent.clear();
      p.debt.clear();
    }
    line.player = null;
  }
  private end(p: Player): void {
    if (p.line) this.drop(p.line);
    if (!this.players.delete(p.id)) return;
    if (!this.o.leave?.(p)) this.takeOut(p);
  }
  /** Nobody steers what is no longer there. */
  private letGo(p: Player): void {
    if (p.entity !== null && !this.o.world.hasEntity(p.entity)) p.entity = null;
  }
  private takeOut(p: Player): void {
    if (p.entity === null) return;
    this.remove(p.entity);
    this.o.world.destroyEntity(p.entity);
  }
  private send(line: Line, w: BitWriter): void {
    const bytes = w.done();
    if (line.player) line.player.count.out += bytes.length;
    try {
      line.send(bytes);
    } catch {
      // Closed or full: as good as lost on the way. If it stays like that, the line is given up like any silent one.
    }
  }

  // ---- one tick ------------------------------------------------------------------------------
  /**
   * Play one tick: everybody's input moves their entity, `step` does the rest of the game, and what changed goes out.
   */
  update(step?: (dt: number) => void): void {
    const dt = 1 / this.tickRate;
    this.tick++;
    for (const line of [...this.lines]) {
      line.budget = Math.min(BURST * PER_TICK * this.tickRate, line.budget + PER_TICK);
      if (this.tick - line.heard > SILENCE * this.tickRate) {
        this.drop(line);
        line.closed();
      }
    }
    for (const p of [...this.players.values()]) {
      // Somebody's move may have cost somebody else their entity, or their place.
      if (!this.players.has(p.id)) continue;
      this.letGo(p);
      if (!p.line && (!p.met || this.tick - p.gone > (this.o.keepFor ?? 30) * this.tickRate)) this.end(p);
      else this.play(p, dt);
    }
    step?.(dt);
    for (const p of this.players.values()) this.letGo(p);
    // Players are told by turns, so that no tick has all the work. Nobody's turn, and no shot that may ask: no need to look.
    const turn = [...this.players.values()].filter((p) => p.line && (this.tick + p.id) % (this.o.sendEvery ?? 3) === 0);
    if (turn.length || this.rewinds) for (const e of this.entries.values()) {
      if (this.o.world.hasEntity(e.entity)) this.look(e);
      else this.entries.delete(e.entity);
    }
    this.remember();
    // Sending may have closed somebody else's line.
    for (const p of turn) if (p.line) this.snapshot(p, p.line);
    if (this.tick % this.tickRate === 0)
      for (const p of this.players.values()) {
        p.rate.out = p.count.out;
        p.rate.in = p.count.in;
        p.count.out = p.count.in = 0;
      }
  }
  /** One input a tick, never two: nobody gets more time than the others by sending more. */
  private play(p: Player, dt: number): void {
    const { inputs } = p, { input, world } = this.o;
    if (!p.started && inputs.length > WAITING) p.started = true;
    if (p.started && inputs.length) {
      let next = inputs.shift()!;
      // A heap of them after a pause: several become one, and no press gets lost.
      while (inputs.length > WAITING + SLACK) {
        const more = inputs.shift()!;
        next = { ...more, input: pressed(input, next.input, more.input) };
      }
      p.last = next.input;
      p.seq = next.seq;
      p.view = next.view;
      p.held = 0;
    } else {
      p.view++;
      // They have moved on where they are, and the server can't know how: a guess would only have to be put right.
      if (++p.held <= WAIT) return;
      p.last = packComponent(input, fillGroup(input.type.fields, {}), undefined, 0);
    }
    if (p.entity === null) return;
    const data = fillGroup(input.type.fields, {});
    unpackComponent(input, data, p.last);
    this.o.move(world, p.entity, data as Input, dt);
  }
  private look(e: Entry): void {
    e.told.clear();
    const { world, components } = this.o;
    let same = e.now.length > 0;
    const now = components.map((c, i) => {
      const data = world.getComponent(e.entity, c.type), p = data === undefined ? undefined : packComponent(c, data, e.now[i], this.tick + e.id, e.at + e.id);
      if (p !== e.now[i]) same = false;
      return p;
    });
    e.at = this.tick;
    if (!same) e.now = now;
  }

  private snapshot(p: Player, line: Line): void {
    const { o } = this, base = p.acked ? (p.sent.get(p.acked) ?? null) : null, view = new Map<number, PackedEntity>(), late = new Set<number>(), changed: { e: Entry; before: PackedEntity | null; weight: number }[] = [], debt = new Map<number, number>();
    const own = p.entity === null ? undefined : this.entries.get(p.entity);
    for (const e of this.entries.values()) {
      const before = base?.get(e.id) ?? null, matters = e === own ? Infinity : o.interest ? o.interest(p, e.entity, before !== null) : 1;
      if (!(matters > 0)) continue;
      if (before === e.now) view.set(e.id, before);
      else {
        // What has waited longer comes first in the end, however little it matters.
        changed.push({ e, before, weight: (p.debt.get(e.id) ?? 0) + matters });
        late.add(e.id);
      }
    }
    // What is waiting now, and nothing else: things come and go for as long as the server runs.
    p.debt = debt;
    const room = (o.maxBytes ?? 1200) * 8 - 8, w = new BitWriter();
    let gone = base ? [...base.keys()].filter((id) => !view.has(id) && !late.has(id)).sort((a, b) => a - b) : [];
    // A whole town out of sight at once doesn't fit either. They go on knowing the rest for a moment.
    const most = Math.floor(room / 2 / bitsOf(gone.at(-1) ?? 0));
    for (const id of gone.slice(most)) view.set(id, base!.get(id)!);
    gone = gone.slice(0, most);
    kind(w, SNAPSHOT);
    w.whole(this.tick);
    w.whole(base ? this.tick - p.acked : 0);
    w.whole(p.seq);
    w.whole(own?.id ?? 0);
    w.whole(gone.length);
    let last = 0;
    for (const id of gone) {
      w.whole(id - last);
      last = id;
    }
    // As much as fits, the most important first; then by number, since near numbers are short.
    const fits: { id: number; bits: BitWriter }[] = [];
    let used = w.length;
    for (const { e, before, weight } of changed.sort((a, b) => b.weight - a.weight || a.e.id - b.e.id)) {
      let bits = e.told.get(before);
      if (!bits) {
        writeEntity((bits = new BitWriter(32)), o.components, e.now, before);
        e.told.set(before, bits);
      }
      const size = bits.length + 1 + bitsOf(e.id);
      if (used + size > room && fits.length) {
        // They go on knowing what they knew.
        if (before) view.set(e.id, before);
        debt.set(e.id, weight);
        continue;
      }
      used += size;
      fits.push({ id: e.id, bits });
      view.set(e.id, e.now);
    }
    last = 0;
    for (const { id, bits } of fits.sort((a, b) => a.id - b.id)) {
      w.flag(true);
      w.whole(id - last);
      last = id;
      w.append(bits);
    }
    w.flag(false);
    p.sent.set(this.tick, view);
    for (const t of p.sent.keys()) if (p.sent.size > REMEMBERED || t < this.tick - REMEMBER_FOR * this.tickRate) p.sent.delete(t);
    this.send(line, w);
  }

  // ---- as they saw it ------------------------------------------------------------------------
  private remember(): void {
    if (!this.rewinds) return;
    const at = new Map<EntityId, PackedEntity>();
    for (const e of this.entries.values()) at.set(e.entity, e.now);
    this.past.push({ tick: this.tick, at });
    while (this.past.length > 2 && this.past[1].tick <= this.tick - Math.ceil((this.o.maxRewind ?? 0.25) * this.tickRate)) this.past.shift();
  }
  /**
   * Do something with everything else where this player saw it when they gave the input that is played now: ask whether a
   * shot hits. Only components with `rewinds`, at most `maxRewind` back. All is as it was afterwards, whatever happens,
   * so change nothing about others' places in there.
   */
  asSeenBy<T>(playerId: number, look: () => T): T {
    const p = this.players.get(playerId), { past } = this;
    if (!p || !past.length) return look();
    const want = Math.min(this.tick - 1, Math.max(this.tick - (this.o.maxRewind ?? 0.25) * this.tickRate, past[0].tick, p.view));
    let i = past.length - 1;
    while (i > 0 && past[i].tick > want) i--;
    const a = past[i], b = past[i + 1] ?? a, k = b === a ? 1 : Math.min(1, Math.max(0, (want - a.tick) / (b.tick - a.tick))), undo: (() => void)[] = [], { world, components } = this.o;
    for (const [entity, older] of a.at) {
      if (entity === p.entity) continue;
      components.forEach((c, n) => {
        const data = c.rewinds ? world.getComponent(entity, c.type as ComponentType<any>) : undefined, was = older[n];
        if (!data || !was) return;
        undo.push(keepFields(c, data));
        const next = b.at.get(entity)?.[n];
        unpackComponent(c, data, next ?? was, next && was, k);
      });
    }
    try {
      return look();
    } finally {
      for (const f of undo) f();
    }
  }
}

/** Bits a number up to this takes at most. */
const bitsOf = (n: number): number => 5 * Math.ceil(Math.log2(n + 2) / 4);
/** The later input, with every button either of them pressed. */
function pressed(c: ReplicatedComponent, a: PackedComponent, b: PackedComponent): PackedComponent {
  return b.map((v, i) => (c.codecs[i].button && a[i][0] === 1 ? a[i] : v));
}
/** All it takes to come back as somebody: nothing else in the game may give it away. */
const secret = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Everything within `radius` m of what a player steers, the nearer the more. What they know of is only forgotten
 * `margin` further out, so that nothing flickers at the edge. `at` returns null for things that are everywhere.
 */
export function interestByDistance(o: { at(entity: EntityId): { x: number; z: number } | null; radius: number; margin?: number }): (player: ReplicationPlayer, entity: EntityId, known: boolean) => number {
  return (player, entity, known) => {
    const p = o.at(entity);
    if (!p) return 1;
    const me = player.entity === null ? null : o.at(player.entity);
    if (!me) return 0;
    const d = Math.hypot(p.x - me.x, p.z - me.z), far = o.radius + (known ? (o.margin ?? o.radius * 0.15) : 0);
    return d > far ? 0 : 0.1 + (1 - d / far);
  };
}
