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
import { BYE, HELLO, INPUT, kind, NET_VERSION, REASONS, REFUSED, SEEN, SNAPSHOT, WELCOME, writeEntity, type NetView, type PackedEntity, type RefusedReason } from './protocol';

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
  input: ReplicatedComponent;
  /** Ticks a second. Default 60. */
  tickRate?: number;
  /** A snapshot every so many ticks. Default 3. */
  sendEvery?: number;
  /**
   * One tick of what a player's input does to their own entity. The client calls the same function to know at once what
   * the server will say, so it must use nothing the client can't know.
   */
  move(world: GameWorld, entity: EntityId, input: Input, dt: number): void;
  /** Somebody new. Returns the entity they steer: made here, and given to {@link ReplicationServer.add}. */
  join?(player: ReplicationPlayer): EntityId | null;
  /** They are gone for good. Their entity is taken out unless this returns true. */
  leave?(player: ReplicationPlayer): boolean | void;
  /**
   * Who gets to know what: how much `entity` matters to a player, 0 for not at all. The more, the sooner it is sent when
   * not everything fits. `known`: they know of it now. Default: everybody everything. See {@link interestByDistance}.
   */
  interest?(player: ReplicationPlayer, entity: EntityId, known: boolean): number;
  maxPlayers?: number;
  /** The longest snapshot, bytes: what doesn't fit follows in the next. Default 1200, which a network passes on whole. */
  maxBytes?: number;
  /** How long somebody's place is kept when they stop answering, s. Default 30. */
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

/** Limits on what is taken from outside. */
const LONGEST = 400;
const PER_SECOND = 90;
const BURST = 180;
/** Messages that make no sense until a connection is closed. */
const MISTAKES = 12;
/** Snapshots that are remembered for somebody who doesn't confirm them. */
const REMEMBERED = 64;
/** Inputs kept waiting so that a late one is no gap, and how many more before the oldest are taken together. */
const WAITING = 2;
const SLACK = 3;
/** Ticks somebody's entity waits for an input that is late. After that it goes on without one. */
const WAIT = 12;
/** Silence after which a connection counts as gone, s. */
const SILENCE = 5;

interface Waiting { seq: number; view: number; input: PackedComponent }
interface Line {
  send: (bytes: Uint8Array) => void;
  closed: () => void;
  player: Player | null;
  budget: number;
  mistakes: number;
  heard: number;
  open: boolean;
}
interface Player extends ReplicationPlayer {
  entity: EntityId | null;
  rate: { out: number; in: number };
  token: string;
  line: Line | null;
  /** The tick they were last heard at. */
  gone: number;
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
    const line: Line = { send, closed, player: null, budget: BURST, mistakes: 0, heard: this.tick, open: true };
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
    if (line.player) line.player.count.in += bytes.length;
    try {
      if (bytes.length > LONGEST) throw new Error('The message is too long.');
      const r = new BitReader(bytes), k = r.bits(3);
      if (k === HELLO) this.hello(line, r);
      else if (k === INPUT && line.player) this.input(line.player, r);
      else if (k === BYE && line.player) {
        const p = line.player;
        this.drop(line);
        this.end(p);
      } else if (k !== INPUT && k !== BYE) throw new Error('Nobody sends that.');
      line.heard = this.tick;
    } catch {
      // Damaged, or somebody tries what happens. Once is an accident.
      if (++line.mistakes >= MISTAKES) this.refuse(line, 'broken');
    }
  }
  private hello(line: Line, r: BitReader): void {
    if (r.bits(8) !== NET_VERSION || r.bits(32) !== this.key) return this.refuse(line, 'version');
    const token = r.flag() ? r.string(32) : '';
    let p = line.player;
    if (!p && token) for (const q of this.players.values()) if (q.token === token) p = q;
    if (!p) {
      if (this.players.size >= (this.o.maxPlayers ?? 64)) return this.refuse(line, 'full');
      const id = this.nextPlayer++, idle = packComponent(this.o.input, fillGroup(this.o.input.type.fields, {}), undefined, 0);
      p = {
        id, entity: null, get connected() { return this.line !== null; }, rate: { out: 0, in: 0 }, token: secret(), line, gone: this.tick,
        inputs: [], last: idle, seq: 0, view: 0, held: 0, started: false, acked: 0, sent: new Map(), debt: new Map(), count: { out: 0, in: 0 },
      } as Player;
      this.players.set(id, p);
      p.entity = this.o.join?.(p) ?? null;
    } else if (p.line !== line) {
      // Back again, or from another window: the old connection makes room.
      if (p.line) this.refuse(p.line, 'replaced');
      p.inputs = [];
      p.seq = p.acked = 0;
      p.started = false;
      p.sent.clear();
      p.debt.clear();
    }
    p.line = line;
    line.player = p;
    const w = new BitWriter();
    kind(w, WELCOME);
    w.string(p.token);
    w.whole(p.id);
    w.whole(this.tick);
    w.whole(this.tickRate);
    w.whole(this.o.sendEvery ?? 3);
    this.send(line, w);
  }
  private input(p: Player, r: BitReader): void {
    const acked = r.whole(), all = r.flag(), newest = r.whole(), view = acked + SEEN - r.whole() / 256, n = r.bits(4) + 1;
    const read: Waiting[] = [];
    let last: PackedComponent | null = null;
    for (let i = 0; i < n; i++) read.push({ seq: newest - i, view: view - i, input: (last = readComponent(r, this.o.input, last)) });
    if (all) p.acked = 0;
    else if (acked > p.acked && p.sent.has(acked)) {
      p.acked = acked;
      for (const t of p.sent.keys()) if (t < acked) p.sent.delete(t);
    }
    // Nobody is that far ahead of what they have sent so far.
    if (newest > p.seq + 600 && p.started) throw new Error('Inputs from nowhere.');
    for (const w of read.reverse()) {
      const at = p.inputs.length ? p.inputs[p.inputs.length - 1].seq : p.seq;
      if (w.seq > at) p.inputs.push(w);
    }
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
    const stays = this.o.leave?.(p);
    if (p.entity !== null && !stays) {
      this.remove(p.entity);
      this.o.world.destroyEntity(p.entity);
    }
  }
  private send(line: Line, w: BitWriter): void {
    const bytes = w.done();
    if (line.player) line.player.count.out += bytes.length;
    line.send(bytes);
  }

  // ---- one tick ------------------------------------------------------------------------------
  /**
   * Play one tick: everybody's input moves their entity, `step` does the rest of the game, and what changed goes out.
   */
  update(step?: (dt: number) => void): void {
    const dt = 1 / this.tickRate;
    this.tick++;
    for (const line of [...this.lines]) {
      line.budget = Math.min(BURST, line.budget + PER_SECOND * dt);
      if (this.tick - line.heard > SILENCE * this.tickRate) {
        this.drop(line);
        line.closed();
      }
    }
    for (const p of [...this.players.values()]) {
      if (!p.line && this.tick - p.gone > (this.o.keepFor ?? 30) * this.tickRate) this.end(p);
      else this.play(p, dt);
    }
    step?.(dt);
    // Players are told by turns, so that no tick has all the work. Nobody's turn, and no shot that may ask: no need to look.
    const turn = [...this.players.values()].filter((p) => p.line && (this.tick + p.id) % (this.o.sendEvery ?? 3) === 0);
    if (turn.length || this.rewinds) for (const e of this.entries.values()) {
      if (this.o.world.hasEntity(e.entity)) this.look(e);
      else this.entries.delete(e.entity);
    }
    this.remember();
    for (const p of turn) this.snapshot(p, p.line!);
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
    if (p.entity === null || !world.hasEntity(p.entity)) return;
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
    const { o } = this, base = p.acked ? (p.sent.get(p.acked) ?? null) : null, view = new Map<number, PackedEntity>(), late = new Set<number>(), changed: { e: Entry; before: PackedEntity | null; weight: number }[] = [];
    const own = p.entity === null ? undefined : this.entries.get(p.entity);
    for (const e of this.entries.values()) {
      const before = base?.get(e.id) ?? null, matters = e === own ? Infinity : o.interest ? o.interest(p, e.entity, before !== null) : 1;
      if (!(matters > 0)) {
        p.debt.delete(e.id);
        continue;
      }
      if (before === e.now) view.set(e.id, before);
      else {
        // What has waited longer comes first in the end, however little it matters.
        const weight = (p.debt.get(e.id) ?? 0) + matters;
        p.debt.set(e.id, weight);
        changed.push({ e, before, weight });
        late.add(e.id);
      }
    }
    const gone = base ? [...base.keys()].filter((id) => !view.has(id) && !late.has(id)) : [];
    const w = new BitWriter();
    kind(w, SNAPSHOT);
    w.whole(this.tick);
    w.whole(base ? this.tick - p.acked : 0);
    w.whole(p.seq);
    w.whole(own?.id ?? 0);
    w.whole(gone.length);
    let last = 0;
    for (const id of gone.sort((a, b) => a - b)) {
      w.whole(id - last);
      last = id;
    }
    // As much as fits, the most important first; then by number, since near numbers are short.
    const room = (o.maxBytes ?? 1200) * 8 - 8, fits: { id: number; bits: BitWriter }[] = [];
    let used = w.length;
    for (const { e, before } of changed.sort((a, b) => b.weight - a.weight || a.e.id - b.e.id)) {
      let bits = e.told.get(before);
      if (!bits) {
        writeEntity((bits = new BitWriter(32)), o.components, e.now, before);
        e.told.set(before, bits);
      }
      const size = bits.length + 1 + 5 * Math.ceil(Math.log2(e.id + 2) / 4);
      if (used + size > room && fits.length) {
        // They go on knowing what they knew.
        if (before) view.set(e.id, before);
        continue;
      }
      used += size;
      fits.push({ id: e.id, bits });
      view.set(e.id, e.now);
      p.debt.delete(e.id);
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
    if (p.sent.size > REMEMBERED) p.sent.delete(p.sent.keys().next().value!);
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
    const want = Math.min(this.tick - 1, Math.max(past[0].tick, p.view));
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
