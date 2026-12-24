// Authoritative Multi-Human Dedicated Tick Server (Phase 5: 16v16 -> 32v32).
// Pure TypeScript with zero external socket deps so it runs inside Node 20/24
// WebSocket hosts AND inside automated Vitest latency/loss/load simulators.

import { Bot, COMPANY_NAMES, makeProfile, TeamBoard, UNION_NAMES, type Difficulty } from '../sim/bot.ts';
import { MAPS } from '../sim/map.ts';
import { Match } from '../sim/match.ts';
import { Rng } from '../sim/rng.ts';
import { ROLES } from '../sim/roles.ts';
import { squadIndexOf } from '../sim/squad.ts';
import { idleInput, type GameEvent, type Input } from '../sim/world.ts';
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
  lastAckTick: number;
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
  private tokenSeq = 1;
  match!: Match;

  constructor(cfg: AuthRoomConfig) {
    this.id = cfg.id;
    this.tickRate = cfg.tickRate ?? 60;
    const snapRate = Math.min(this.tickRate, cfg.snapshotRate ?? 20);
    this.snapshotEvery = Math.max(1, Math.round(this.tickRate / snapRate));
    this.maxRewindTicks = Math.max(1, Math.round(((cfg.maxRewindMs ?? 200) / 1000) * this.tickRate));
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
      const pid = this.claimBotSlot(slot.team, slot.name, slot.role, slot.loadout);
      if (pid < 0) continue;
      slot.playerId = pid;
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
    p.nextRole = role >= 0 && role < ROLES.length ? role : 0;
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

  private makeToken(): string {
    return `t${this.seed.toString(36)}_${(this.tokenSeq++).toString(36)}_${this.rng.int(1e9).toString(36)}`;
  }

  join(connId: string, req: JoinRequest, send: SendFn): ControlMessage {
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
        this.connToPlayer.set(connId, pid);
        const welcome: ControlMessage = {
          type: 'welcome',
          playerId: pid,
          team: slot.team,
          map: this.match.world.map.id,
          seed: this.seed,
          teamSize: this.teamSize,
          tickRate: this.tickRate,
          token: slot.token,
          voteOptions: this.voteOptions,
        };
        send(encodeControl(welcome));
        this.broadcastRoster();
        return welcome;
      }
    }

    // 2. Fresh drop-in join: retire a bot on the balanced (or party) team.
    const party = req.partyCode ? req.partyCode.slice(0, 16) : null;
    const team = this.pickTeam(party);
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
    if (party && !this.partyTeam.has(party)) this.partyTeam.set(party, team);
    const token = this.makeToken();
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
      lastAckTick: 0,
      baseline: null,
      baselineTick: 0,
      voteMap: null,
      bytesSent: 0,
    };
    this.clients.set(pid, slot);
    this.connToPlayer.set(connId, pid);
    this.tokenToPlayer.set(token, pid);

    const welcome: ControlMessage = {
      type: 'welcome',
      playerId: pid,
      team,
      map: this.match.world.map.id,
      seed: this.seed,
      teamSize: this.teamSize,
      tickRate: this.tickRate,
      token,
      voteOptions: this.voteOptions,
    };
    send(encodeControl(welcome));
    this.broadcastRoster();
    return welcome;
  }

  disconnect(connId: string): void {
    const pid = this.connToPlayer.get(connId);
    if (pid === undefined) return;
    this.connToPlayer.delete(connId);
    const slot = this.clients.get(pid);
    if (!slot) return;
    slot.send = null;
    slot.disconnectedAt = this.nowSec;
    slot.inputQueue = [];
  }

  handleMessage(connId: string, bytes: Uint8Array): void {
    const pid = this.connToPlayer.get(connId);
    if (pid === undefined) return;
    const slot = this.clients.get(pid);
    if (!slot) return;
    const pkt = decodeInput(bytes);
    if (pkt) {
      if (pkt.seq > slot.lastSeq) {
        slot.lastSeq = pkt.seq;
        slot.lastAckTick = Math.max(slot.lastAckTick, pkt.ackTick);
        slot.inputQueue.push(pkt);
        if (slot.inputQueue.length > 12) slot.inputQueue.shift();
      }
      return;
    }
    const ctrl = decodeControl(bytes);
    if (!ctrl) return;
    if (ctrl.type === 'loadout') {
      const p = this.match.world.players[pid];
      if (p && ctrl.role >= 0 && ctrl.role < ROLES.length) {
        p.nextRole = ctrl.role;
        p.nextLoadout = ctrl.loadout === 1 ? 1 : 0;
        slot.role = p.nextRole;
        slot.loadout = p.nextLoadout;
      }
    } else if (ctrl.type === 'vote' && this.phase === 'lobby' && this.voteOptions.includes(ctrl.map)) {
      slot.voteMap = ctrl.map;
      this.broadcastLobby();
    } else if (ctrl.type === 'ping') {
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

  /** Advance one authoritative tick. Never stalls waiting for slow/dropped clients. */
  step(dt = 1 / this.tickRate): void {
    const t0 = performance.now();
    this.nowSec += dt;

    // Expire reconnect grace windows and backfill smart bots seamlessly.
    let rosterDirty = false;
    for (const [pid, slot] of this.clients) {
      if (slot.disconnectedAt !== null && this.nowSec - slot.disconnectedAt >= this.reconnectGraceSec) {
        this.tokenToPlayer.delete(slot.token);
        this.clients.delete(pid);
        this.backfillBot(pid);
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
      }
      return;
    }

    // Build inputs array directly without stalling on missing client packets.
    const w = this.match.world;
    const inputs: (Input | undefined)[] = [];
    if (!w.dev.freezeBots) {
      for (const b of this.match.bots) inputs[b.id] = b.think(dt);
    }
    for (const slot of this.clients.values()) {
      const queued = slot.inputQueue.shift();
      if (queued) {
        slot.lastInput = queued.input;
        inputs[slot.playerId] = queued.input;
      } else {
        // Carry forward smooth movement/look without repeating one-shot triggers.
        const p = w.players[slot.playerId];
        inputs[slot.playerId] = {
          ...idleInput(slot.lastInput.yaw, slot.lastInput.pitch),
          mx: slot.disconnectedAt === null ? slot.lastInput.mx : 0,
          mz: slot.disconnectedAt === null ? slot.lastInput.mz : 0,
          crouch: slot.disconnectedAt === null ? slot.lastInput.crouch : false,
          ads: slot.disconnectedAt === null ? slot.lastInput.ads : false,
          yaw: p?.yaw ?? slot.lastInput.yaw,
          pitch: p?.pitch ?? slot.lastInput.pitch,
        };
      }
    }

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
        // Send a keyframe every 60 ticks or on first sync; otherwise delta-compressed against last ack.
        const useDelta = slot.baseline !== null && w.tick % (this.tickRate * 2) !== 0;
        const { snapshot, nextBaseline } = buildSnapshot(
          w,
          slot.playerId,
          slot.lastSeq,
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

/** Multi-room manager with proxy-aware per-IP rate limiting (X-Forwarded-For). */
export class AuthServerManager {
  readonly rooms = new Map<string, AuthRoom>();
  private rateHits = new Map<string, number[]>();
  private startedAt = Date.now();
  constructor(
    readonly maxRooms = 8,
    readonly maxConnsPerIpPerMin = 60,
    readonly trustProxy = false,
  ) {}

  clientIp(remoteAddr: string | undefined, xForwardedFor: string | string[] | undefined): string {
    if (this.trustProxy && xForwardedFor) {
      const first = (Array.isArray(xForwardedFor) ? xForwardedFor[0] : xForwardedFor).split(',')[0]?.trim();
      if (first) return first;
    }
    return remoteAddr ?? 'unknown';
  }

  allowIp(ip: string, nowMs = Date.now()): boolean {
    const arr = this.rateHits.get(ip) ?? [];
    const cutoff = nowMs - 60_000;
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
    for (const r of this.rooms.values()) r.step(dt);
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
