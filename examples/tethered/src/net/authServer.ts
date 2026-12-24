// Authoritative Multi-Human Dedicated Tick Server (Phase 5: 16v16 -> 32v32).
// Pure TypeScript without sockets: scripts/tether-auth-server.mjs puts it behind WebSockets, and the tests drive
// it through a simulated link. Node runs these files as they are, so only syntax that strips away (no parameter
// properties, no enums).

import { Bot, COMPANY_NAMES, makeProfile, TeamBoard, UNION_NAMES, type Difficulty } from '../sim/bot.ts';
import { MAPS } from '../sim/map.ts';
import { Match } from '../sim/match.ts';
import { Rng } from '../sim/rng.ts';
import { ROLES } from '../sim/roles.ts';
import { squadIndexOf } from '../sim/squad.ts';
import { idleInput, TICK, type GameEvent, type Input } from '../sim/world.ts';
import { HistoryBuffer, withLagCompensation } from './lagComp.ts';
import {
  buildSnapshot,
  decodeControl,
  decodeInput,
  encodeControl,
  encodeSnapshot,
  type ControlMessage,
  type NetPlayerState,
} from './protocol.ts';

export type SendFn = (bytes: Uint8Array) => void;

/** Sim ticks a second. The simulation has one step length; `tickRate` is how often the server wakes up to run it. */
const SIM_HZ = Math.round(1 / TICK);
/** Inputs that may wait before the server catches up two at a time (a burst after a stall would lag for good). */
const QUEUE_SLACK = 4;
/** Messages a connection may send: 60 inputs a second and a few others, with room for a burst. */
const MSG_PER_SEC = 120;
const MSG_BURST = 240;
const PING_GAP = 0.4;
const LOBBY_GAP = 0.25;

/** Two inputs in one tick: the later one, with every press of both. */
export function mergeInputs(a: Input, b: Input): Input {
  const out: Input = { ...b };
  for (const k of ['jump', 'fire', 'alt', 'reload', 'throw', 'throwAlt', 'ability', 'use', 'ping', 'beacon', 'repair'] as const) if (a[k]) out[k] = true;
  if (!b.dodge) out.dodge = a.dodge;
  if (b.weapon < 0) out.weapon = a.weapon;
  if (b.quickChat === undefined || b.quickChat < 0) out.quickChat = a.quickChat;
  out.callVehicle = b.callVehicle ?? a.callVehicle;
  out.spawnTarget = b.spawnTarget ?? a.spawnTarget;
  return out;
}

/** 128 random bits: a token is all it takes to come back as someone, so nothing else in the match may give it away. */
function newToken(): string {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface AuthRoomConfig {
  id: string;
  map: string;
  teamSize?: number; // 8 -> 8v8, 16 -> 16v16, 32 -> 32v32
  difficulty?: Difficulty;
  tickRate?: number; // 60 Hz default, 30 Hz for large 64-player fronts
  snapshotRate?: number; // 20 Hz default
  maxRewindMs?: number; // 200 ms cap
  reconnectGraceSec?: number; // 30 s grace window
  lobbySec?: number; // 15 s post-match stay & map vote
  idleSec?: number; // 120 s without an input: the slot goes to someone who plays
  seed?: number;
  scoreLimit?: number;
  timeLimit?: number;
}

export interface JoinRequest {
  name: string;
  role?: number;
  loadout?: number;
  partyCode?: string;
  token?: string;
}

interface ClientSlot {
  connId: string;
  playerId: number;
  token: string;
  name: string;
  team: number;
  role: number;
  loadout: number;
  partyCode: string | null;
  send: SendFn | null; // null while disconnected in grace window
  disconnectedAt: number | null;
  inputQueue: { seq: number; ackTick: number; input: Input }[];
  lastInput: Input;
  lastSeq: number;
  /** The last input the simulation used: what the client may stop predicting from. */
  doneSeq: number;
  lastAckTick: number;
  budget: number;
  heardSec: number;
  pingSec: number;
  close?: () => void;
  baseline: Map<number, NetPlayerState> | null;
  baselineTick: number;
  voteMap: string | null;
  bytesSent: number;
}

export interface RoomHealth {
  id: string;
  map: string;
  phase: 'play' | 'lobby';
  teamSize: number;
  tick: number;
  humans: number;
  disconnectedGrace: number;
  bots: number;
  lastTickMs: number;
  avgTickMs: number;
  bytesPerSec: number;
}

export class AuthRoom {
  readonly id: string;
  readonly tickRate: number;
  readonly snapshotEvery: number;
  readonly maxRewindTicks: number;
  readonly reconnectGraceSec: number;
  readonly lobbySec: number;
  private difficulty: Difficulty;
  private teamSize: number;
  private scoreLimit?: number;
  private timeLimit?: number;
  private seed: number;
  private rng: Rng;
  private history = new HistoryBuffer(28);
  private boards: [TeamBoard, TeamBoard] = [new TeamBoard(), new TeamBoard()];
  private clients = new Map<number, ClientSlot>(); // keyed by playerId
  private connToPlayer = new Map<string, number>();
  private tokenToPlayer = new Map<string, number>();
  private partyTeam = new Map<string, number>();
  private pendingEvents: GameEvent[] = [];
  private nowSec = 0;
  private phase: 'play' | 'lobby' = 'play';
  private lobbyEndSec = 0;
  private voteOptions: string[] = [];
  private tickMsSum = 0;
  private tickCount = 0;
  private lastTickMs = 0;
  private bytesWindow = 0;
  private bytesWindowStart = 0;
  private bytesPerSec = 0;
  private simAcc = 0;
  private readonly idleSec: number;
  private lobbyDirty = false;
  private lobbySentSec = 0;
  private emptySinceSec = 0;
  match!: Match;

  constructor(cfg: AuthRoomConfig) {
    this.id = cfg.id;
    this.tickRate = cfg.tickRate ?? 60;
    const snapRate = Math.min(this.tickRate, cfg.snapshotRate ?? 20);
    this.snapshotEvery = Math.max(1, Math.round(SIM_HZ / snapRate));
    this.maxRewindTicks = Math.max(1, Math.round(((cfg.maxRewindMs ?? 200) / 1000) * SIM_HZ));
    this.idleSec = cfg.idleSec ?? 120;
    this.reconnectGraceSec = cfg.reconnectGraceSec ?? 30;
    this.lobbySec = cfg.lobbySec ?? 15;
    this.difficulty = cfg.difficulty ?? 'normal';
    this.teamSize = cfg.teamSize ?? 16;
    this.scoreLimit = cfg.scoreLimit;
    this.timeLimit = cfg.timeLimit;
    this.seed = cfg.seed ?? 1;
    this.rng = new Rng(this.seed * 7919 + 31);
    this.startRound(MAPS[cfg.map] ? cfg.map : 'basin', this.seed);
  }

  private pickVoteOptions(currentMap: string): string[] {
    const all = Object.keys(MAPS).filter((k) => k !== currentMap);
    const shuf = this.rng.shuffled(all);
    return shuf.slice(0, Math.min(3, shuf.length));
  }

  private startRound(mapId: string, seed: number): void {
    this.phase = 'play';
    this.simAcc = 0;
    this.history.clear();
    this.pendingEvents = [];
    this.boards = [new TeamBoard(), new TeamBoard()];
    this.match = new Match({
      map: mapId,
      teamSize: this.teamSize,
      difficulty: this.difficulty,
      humanTeam: -1,
      seed,
      ...(this.scoreLimit !== undefined ? { scoreLimit: this.scoreLimit } : {}),
      ...(this.timeLimit !== undefined ? { timeLimit: this.timeLimit } : {}),
    });
    // Wire lag compensation per human shooter tick.
    this.match.world.playerStepHook = (p, inp, run) => {
      const slot = this.clients.get(p.id);
      if (!slot || !slot.send || !(inp.fire || inp.alt)) {
        run();
        return;
      }
      withLagCompensation(this.match.world, this.history, p.id, slot.lastAckTick, this.maxRewindTicks, run);
    };
    this.voteOptions = this.pickVoteOptions(mapId);

    // Re-attach every active or grace-window human seamlessly to their team slot in the new round.
    const existing = [...this.clients.values()];
    this.clients.clear();
    this.connToPlayer.clear();
    this.tokenToPlayer.clear();
    for (const slot of existing) {
      if (slot.disconnectedAt !== null) continue;
      slot.baseline = null;
      slot.baselineTick = 0;
      slot.inputQueue = [];
      slot.voteMap = null;
      // Ticks count from 0 again: an old one would aim lag compensation at a time that hasn't come.
      slot.lastAckTick = 0;
      const pid = this.claimBotSlot(slot.team, slot.name, slot.role, slot.loadout);
      if (pid < 0) continue;
      slot.playerId = pid;
      slot.lastInput = idleInput(this.match.world.players[pid].yaw, 0);
      this.clients.set(pid, slot);
      this.connToPlayer.set(slot.connId, pid);
      this.tokenToPlayer.set(slot.token, pid);
      if (slot.send) {
        slot.send(
          encodeControl({
            type: 'roundStart',
            map: mapId,
            seed,
            teamSize: this.teamSize,
            tick: this.match.world.tick,
            playerId: pid,
            team: slot.team,
          }),
        );
      }
    }
    this.broadcastRoster();
  }

  private pickTeam(partyCode: string | null): number {
    if (partyCode) {
      const preferred = this.partyTeam.get(partyCode);
      if (preferred === 0 || preferred === 1) {
        if (this.match.world.players.some((p) => p.team === preferred && p.bot)) return preferred;
      }
    }
    let h0 = 0;
    let h1 = 0;
    for (const s of this.clients.values()) {
      if (s.team === 0) h0++;
      else h1++;
    }
    const chosen = h0 <= h1 ? 0 : 1;
    if (this.match.world.players.some((p) => p.team === chosen && p.bot)) return chosen;
    const alt = 1 - chosen;
    return this.match.world.players.some((p) => p.team === alt && p.bot) ? alt : -1;
  }

  private claimBotSlot(team: number, name: string, role: number, loadout: number): number {
    const botIdx = this.match.bots.findIndex((b) => this.match.world.players[b.id]?.team === team);
    if (botIdx < 0) return -1;
    const bot = this.match.bots.splice(botIdx, 1)[0];
    const p = this.match.world.players[bot.id];
    p.bot = false;
    p.name = name.slice(0, 20) || 'Pilot';
    p.nextRole = Number.isInteger(role) && role >= 0 && role < ROLES.length ? role : 0;
    p.nextLoadout = loadout === 1 ? 1 : 0;
    p.role = p.nextRole;
    p.loadout = p.nextLoadout;
    return p.id;
  }

  private backfillBot(playerId: number): void {
    const p = this.match.world.players[playerId];
    if (!p) return;
    const pool = p.team === 0 ? UNION_NAMES : COMPANY_NAMES;
    const botName = pool[playerId % pool.length];
    p.bot = true;
    p.name = botName;
    this.match.bots.push(
      new Bot(this.match.world, this.match.nav, this.boards[p.team], p.id, makeProfile(botName, this.difficulty, this.rng), this.rng.int(1e9)),
    );
  }

  private welcome(slot: ClientSlot): ControlMessage {
    const msg: ControlMessage = {
      type: 'welcome',
      playerId: slot.playerId,
      team: slot.team,
      map: this.match.world.map.id,
      seed: this.seed,
      teamSize: this.teamSize,
      tickRate: this.tickRate,
      token: slot.token,
      voteOptions: this.voteOptions,
    };
    slot.send?.(encodeControl(msg));
    this.broadcastRoster();
    return msg;
  }

  /** Give a slot back to a bot. */
  private release(pid: number): void {
    const slot = this.clients.get(pid);
    if (!slot) return;
    this.tokenToPlayer.delete(slot.token);
    this.connToPlayer.delete(slot.connId);
    this.clients.delete(pid);
    this.backfillBot(pid);
  }

  /** The held slot (disconnected, waiting for its pilot) that has waited longest. */
  private oldestHeld(): ClientSlot | null {
    let best: ClientSlot | null = null;
    for (const s of this.clients.values())
      if (s.disconnectedAt !== null && (!best || s.disconnectedAt < best.disconnectedAt!)) best = s;
    return best;
  }

  /** `close` ends the connection, when the room has to. */
  join(connId: string, req: JoinRequest, send: SendFn, close?: () => void): ControlMessage {
    // 1. Check reconnect grace token first.
    if (req.token && this.tokenToPlayer.has(req.token)) {
      const pid = this.tokenToPlayer.get(req.token)!;
      const slot = this.clients.get(pid);
      if (slot && slot.disconnectedAt !== null) {
        this.connToPlayer.delete(slot.connId);
        slot.connId = connId;
        slot.send = send;
        slot.disconnectedAt = null;
        slot.baseline = null;
        slot.baselineTick = 0;
        slot.close = close;
        this.freshLink(slot);
        this.connToPlayer.set(connId, pid);
        return this.welcome(slot);
      }
    }

    // 2. Fresh drop-in join: retire a bot on the balanced (or party) team.
    const party = req.partyCode ? req.partyCode.slice(0, 16) : null;
    let team = this.pickTeam(party);
    // Someone at the door goes before someone who left.
    const held = team < 0 ? this.oldestHeld() : null;
    if (held) {
      this.release(held.playerId);
      team = this.pickTeam(party);
    }
    if (team < 0) {
      const err: ControlMessage = { type: 'error', reason: 'Server full' };
      send(encodeControl(err));
      return err;
    }
    const pid = this.claimBotSlot(team, req.name, req.role ?? 0, req.loadout ?? 0);
    if (pid < 0) {
      const err: ControlMessage = { type: 'error', reason: 'No available slot' };
      send(encodeControl(err));
      return err;
    }
    if (party && !this.partyTeam.has(party)) {
      if (this.partyTeam.size >= 256) this.partyTeam.clear();
      this.partyTeam.set(party, team);
    }
    const token = newToken();
    const p = this.match.world.players[pid];
    const slot: ClientSlot = {
      connId,
      playerId: pid,
      token,
      name: p.name,
      team,
      role: p.nextRole,
      loadout: p.nextLoadout,
      partyCode: party,
      send,
      disconnectedAt: null,
      inputQueue: [],
      lastInput: idleInput(p.yaw, p.pitch),
      lastSeq: 0,
      doneSeq: 0,
      lastAckTick: 0,
      budget: MSG_BURST,
      heardSec: this.nowSec,
      pingSec: -1,
      close,
      baseline: null,
      baselineTick: 0,
      voteMap: null,
      bytesSent: 0,
    };
    this.clients.set(pid, slot);
    this.connToPlayer.set(connId, pid);
    this.tokenToPlayer.set(token, pid);

    return this.welcome(slot);
  }

  /** A new connection counts its inputs from 1 and has seen nothing yet. */
  private freshLink(slot: ClientSlot): void {
    const p = this.match.world.players[slot.playerId];
    slot.lastSeq = slot.doneSeq = slot.lastAckTick = 0;
    slot.inputQueue = [];
    slot.lastInput = idleInput(p.yaw, p.pitch);
    slot.budget = MSG_BURST;
    slot.heardSec = this.nowSec;
    slot.pingSec = -1;
  }

  disconnect(connId: string): void {
    const pid = this.connToPlayer.get(connId);
    if (pid === undefined) return;
    this.connToPlayer.delete(connId);
    const slot = this.clients.get(pid);
    if (!slot) return;
    slot.send = null;
    slot.close = undefined;
    slot.disconnectedAt = this.nowSec;
    slot.inputQueue = [];
    // Only so many frames may stand and wait for a pilot: joining and leaving again must not empty the match of bots.
    if (this.disconnectedGraceCount > Math.max(2, this.teamSize >> 1)) this.release(this.oldestHeld()!.playerId);
  }

  handleMessage(connId: string, bytes: Uint8Array): void {
    const pid = this.connToPlayer.get(connId);
    if (pid === undefined) return;
    const slot = this.clients.get(pid);
    if (!slot || slot.budget < 1) return;
    slot.budget--;
    const pkt = decodeInput(bytes);
    if (pkt) {
      if (pkt.seq > slot.lastSeq) {
        slot.lastSeq = pkt.seq;
        slot.heardSec = this.nowSec;
        slot.inputQueue.push(pkt);
        if (slot.inputQueue.length > 12) slot.inputQueue.shift();
      }
      return;
    }
    const ctrl = decodeControl(bytes);
    if (!ctrl) return;
    if (ctrl.type === 'loadout') {
      const p = this.match.world.players[pid];
      if (p && Number.isInteger(ctrl.role) && ctrl.role >= 0 && ctrl.role < ROLES.length) {
        p.nextRole = ctrl.role;
        p.nextLoadout = ctrl.loadout === 1 ? 1 : 0;
        slot.role = p.nextRole;
        slot.loadout = p.nextLoadout;
      }
    } else if (ctrl.type === 'vote' && this.phase === 'lobby' && this.voteOptions.includes(ctrl.map)) {
      if (slot.voteMap !== ctrl.map) this.lobbyDirty = true; // sent with the next step, a few times a second at most
      slot.voteMap = ctrl.map;
    } else if (ctrl.type === 'ping' && Number.isFinite(ctrl.t) && this.nowSec - slot.pingSec >= PING_GAP) {
      slot.pingSec = this.nowSec;
      slot.send?.(encodeControl({ type: 'pong', t: ctrl.t, serverTick: this.match.world.tick }));
    }
  }

  private broadcastRoster(): void {
    const msg = encodeControl({
      type: 'roster',
      players: this.match.world.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        bot: p.bot,
        squad: squadIndexOf(p),
      })),
    });
    for (const s of this.clients.values()) {
      if (s.send) {
        s.send(msg);
        this.countBytes(s, msg.byteLength);
      }
    }
  }

  private voteTallies(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const opt of this.voteOptions) counts[opt] = 0;
    for (const s of this.clients.values()) {
      if (s.voteMap && counts[s.voteMap] !== undefined) counts[s.voteMap]++;
    }
    return counts;
  }

  private broadcastLobby(): void {
    this.lobbyDirty = false;
    this.lobbySentSec = this.nowSec;
    const msg = encodeControl({
      type: 'lobby',
      map: this.match.world.map.id,
      secondsLeft: Math.max(0, Math.ceil(this.lobbyEndSec - this.nowSec)),
      options: this.voteOptions,
      votes: this.voteTallies(),
    });
    for (const s of this.clients.values()) {
      if (s.send) {
        s.send(msg);
        this.countBytes(s, msg.byteLength);
      }
    }
  }

  private countBytes(slot: ClientSlot, len: number): void {
    slot.bytesSent += len;
    this.bytesWindow += len;
  }

  /** Seconds since anyone was here, connected or held. */
  get emptySec(): number {
    return this.clients.size ? 0 : this.nowSec - this.emptySinceSec;
  }

  /** The input for this tick. Never waits for a slow or dropped client. */
  private nextInput(slot: ClientSlot): Input {
    const queued = slot.inputQueue.shift();
    if (queued) {
      let input = queued.input;
      let last = queued;
      if (slot.inputQueue.length > QUEUE_SLACK) {
        last = slot.inputQueue.shift()!;
        input = mergeInputs(input, last.input);
      }
      slot.lastInput = input;
      slot.doneSeq = last.seq;
      slot.lastAckTick = Math.min(last.ackTick, this.match.world.tick);
      return input;
    }
    // Carry forward smooth movement/look without repeating one-shot triggers.
    const p = this.match.world.players[slot.playerId];
    const here = slot.disconnectedAt === null;
    return {
      ...idleInput(p.yaw, p.pitch),
      mx: here ? slot.lastInput.mx : 0,
      mz: here ? slot.lastInput.mz : 0,
      crouch: here ? slot.lastInput.crouch : false,
      ads: here ? slot.lastInput.ads : false,
    };
  }

  /** `dt` seconds of the match: as many simulation ticks as fit in it. */
  step(dt = 1 / this.tickRate): void {
    const t0 = performance.now();
    this.nowSec += dt;
    if (this.clients.size) this.emptySinceSec = this.nowSec;

    // Expire reconnect grace windows and backfill smart bots seamlessly.
    let rosterDirty = false;
    for (const [pid, slot] of this.clients) {
      slot.budget = Math.min(MSG_BURST, slot.budget + dt * MSG_PER_SEC);
      if (slot.disconnectedAt !== null && this.nowSec - slot.disconnectedAt >= this.reconnectGraceSec) {
        this.release(pid);
        rosterDirty = true;
      } else if (slot.send && this.nowSec - slot.heardSec > this.idleSec) {
        slot.send(encodeControl({ type: 'error', reason: 'Left out: no controls for two minutes' }));
        const close = slot.close;
        this.release(pid);
        close?.();
        rosterDirty = true;
      }
    }
    if (rosterDirty) this.broadcastRoster();

    // Update rolling bytes/sec metric once per second.
    if (this.nowSec - this.bytesWindowStart >= 1.0) {
      this.bytesPerSec = Math.round(this.bytesWindow / Math.max(0.01, this.nowSec - this.bytesWindowStart));
      this.bytesWindow = 0;
      this.bytesWindowStart = this.nowSec;
    }

    if (this.phase === 'lobby') {
      if (this.nowSec >= this.lobbyEndSec) {
        const tallies = this.voteTallies();
        let bestMap = this.voteOptions[0] ?? this.match.world.map.id;
        let bestVotes = -1;
        for (const [m, c] of Object.entries(tallies)) {
          if (c > bestVotes) {
            bestVotes = c;
            bestMap = m;
          }
        }
        this.seed = this.rng.int(1e9);
        this.startRound(bestMap, this.seed);
      } else if (this.lobbyDirty && this.nowSec - this.lobbySentSec >= LOBBY_GAP) this.broadcastLobby();
      return;
    }

    // Game time follows the clock, however often the server wakes up. After a long stall it skips the rest.
    this.simAcc = Math.min(this.simAcc + dt, 4.5 * TICK);
    while (this.simAcc >= TICK - 1e-6 && !this.match.world.over) {
      this.simAcc -= TICK;
      this.tick();
    }

    const w = this.match.world;
    if (w.over) {
      this.phase = 'lobby';
      this.lobbyEndSec = this.nowSec + this.lobbySec;
      this.broadcastLobby();
    }

    const elapsed = performance.now() - t0;
    this.lastTickMs = elapsed;
    this.tickMsSum += elapsed;
    this.tickCount++;
  }

  /** One tick of the simulation, and the snapshots due after it. */
  private tick(): void {
    const w = this.match.world;
    const inputs: (Input | undefined)[] = [];
    if (!w.dev.freezeBots) {
      for (const b of this.match.bots) inputs[b.id] = b.think(TICK);
    }
    for (const slot of this.clients.values()) inputs[slot.playerId] = this.nextInput(slot);

    this.history.record(w);
    w.step(inputs);
    this.match.radio.process(w);
    if (w.events.length) this.pendingEvents.push(...w.events);

    // Broadcast binary delta snapshots on snapshot cadence (or immediately on match over).
    if (w.tick % this.snapshotEvery === 0 || w.over) {
      const evBatch = this.pendingEvents;
      this.pendingEvents = [];
      for (const slot of this.clients.values()) {
        if (!slot.send) continue;
        // Send a keyframe every two seconds or on first sync; otherwise delta-compressed against last ack.
        const useDelta = slot.baseline !== null && w.tick % (SIM_HZ * 2) !== 0;
        const { snapshot, nextBaseline } = buildSnapshot(
          w,
          slot.playerId,
          slot.doneSeq,
          useDelta ? slot.baseline : null,
          useDelta ? slot.baselineTick : 0,
          evBatch,
        );
        slot.baseline = nextBaseline;
        slot.baselineTick = w.tick;
        const bytes = encodeSnapshot(snapshot);
        slot.send(bytes);
        this.countBytes(slot, bytes.byteLength);
      }
    }
  }

  get playerCount(): number {
    return this.match.world.players.length;
  }

  get humanCount(): number {
    let n = 0;
    for (const s of this.clients.values()) if (s.send) n++;
    return n;
  }

  get disconnectedGraceCount(): number {
    let n = 0;
    for (const s of this.clients.values()) if (!s.send) n++;
    return n;
  }

  health(): RoomHealth {
    return {
      id: this.id,
      map: this.match.world.map.id,
      phase: this.phase,
      teamSize: this.teamSize,
      tick: this.match.world.tick,
      humans: this.humanCount,
      disconnectedGrace: this.disconnectedGraceCount,
      bots: this.match.bots.length,
      lastTickMs: Number(this.lastTickMs.toFixed(3)),
      avgTickMs: Number((this.tickCount ? this.tickMsSum / this.tickCount : 0).toFixed(3)),
      bytesPerSec: this.bytesPerSec,
    };
  }
}

const PRIVATE_IP = /^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|::ffff:(?:10|127)\.|f[cd][0-9a-f]{2}:|fe80:)/i;

/** Multi-room manager with proxy-aware per-IP rate limiting (X-Forwarded-For). */
export class AuthServerManager {
  readonly maxRooms: number;
  readonly maxConnsPerIpPerMin: number;
  readonly trustProxy: boolean;
  /** Seconds an empty room keeps running before it makes place. */
  readonly emptyRoomSec: number;
  readonly rooms = new Map<string, AuthRoom>();
  private rateHits = new Map<string, number[]>();
  private startedAt = Date.now();
  constructor(maxRooms = 8, maxConnsPerIpPerMin = 60, trustProxy = false, emptyRoomSec = 20) {
    this.maxRooms = maxRooms;
    this.maxConnsPerIpPerMin = maxConnsPerIpPerMin;
    this.trustProxy = trustProxy;
    this.emptyRoomSec = emptyRoomSec;
  }

  /**
   * Who is connecting. Each proxy adds the address it saw at the end of X-Forwarded-For; what comes before that is
   * whatever the caller wrote. So read it from the end, past our own (private) proxies.
   */
  clientIp(remoteAddr: string | undefined, xForwardedFor: string | string[] | undefined): string {
    if (this.trustProxy && xForwardedFor) {
      const hops = (Array.isArray(xForwardedFor) ? xForwardedFor.join(',') : xForwardedFor)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const seen = [...hops].reverse().find((ip) => !PRIVATE_IP.test(ip)) ?? hops.at(-1);
      if (seen) return seen;
    }
    return remoteAddr ?? 'unknown';
  }

  allowIp(ip: string, nowMs = Date.now()): boolean {
    const cutoff = nowMs - 60_000;
    // Addresses that stopped calling are forgotten.
    if (this.rateHits.size > 1000) for (const [k, hits] of this.rateHits) if (!hits.length || hits.at(-1)! <= cutoff) this.rateHits.delete(k);
    const arr = this.rateHits.get(ip) ?? [];
    while (arr.length && arr[0] <= cutoff) arr.shift();
    if (arr.length >= this.maxConnsPerIpPerMin) return false;
    arr.push(nowMs);
    this.rateHits.set(ip, arr);
    return true;
  }

  getOrCreateRoom(id: string, cfg: Omit<AuthRoomConfig, 'id'>): AuthRoom | null {
    const cur = this.rooms.get(id);
    if (cur) return cur;
    if (this.rooms.size >= this.maxRooms) return null;
    const room = new AuthRoom({ id, ...cfg });
    this.rooms.set(id, room);
    return room;
  }

  stepAll(dt?: number): void {
    for (const [id, r] of this.rooms) {
      r.step(dt);
      if (r.emptySec >= this.emptyRoomSec) this.rooms.delete(id);
    }
  }

  health() {
    const rooms = [...this.rooms.values()].map((r) => r.health());
    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      rooms: rooms.length,
      humans: rooms.reduce((s, r) => s + r.humans, 0),
      bots: rooms.reduce((s, r) => s + r.bots, 0),
      bytesPerSec: rooms.reduce((s, r) => s + r.bytesPerSec, 0),
      details: rooms,
    };
  }
}
