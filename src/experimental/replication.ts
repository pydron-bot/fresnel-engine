import { PropCells } from './propCells';
import { decodeScene, encodeScene, type SceneDocument, type SceneNode } from './scene';

export const REPLICATION_PROTOCOL_VERSION = 1 as const;

export interface SceneBaselineMessage {
  protocol: typeof REPLICATION_PROTOCOL_VERSION;
  kind: 'baseline';
  session: string;
  tick: number;
  /** Validated JSON-encoded SceneDocument. */
  scene: string;
}

export interface SceneDeltaMeta {
  terrain?: SceneDocument['terrain'] | null;
  spawn?: SceneDocument['spawn'] | null;
}

export interface SceneDeltaMessage {
  protocol: typeof REPLICATION_PROTOCOL_VERSION;
  kind: 'delta';
  session: string;
  tick: number;
  /** Exact acknowledged tick this delta transforms from. */
  baseTick: number;
  /** Added or modified nodes (full SceneNode payloads). */
  upsert: SceneNode[];
  /** Node IDs removed from the visible scene. */
  remove: string[];
  /** Optional node ID order when different from remove-then-append. */
  order?: string[];
  /** Optional top-level metadata patch; null removes a field. */
  meta?: SceneDeltaMeta;
}

export interface SceneAckMessage {
  protocol: typeof REPLICATION_PROTOCOL_VERSION;
  kind: 'ack';
  session: string;
  /** Highest applied tick, or -1 before any baseline is applied. */
  tick: number;
  /** Requests a fresh full baseline from the authority. */
  needsBaseline?: boolean;
}

export type ReplicationPacket = SceneBaselineMessage | SceneDeltaMessage;

export interface ReplicatorOptions {
  /** Session identifier stamped onto every packet and required on acks. */
  session?: string;
  /** Maximum number of historical snapshots retained per client. */
  maxHistory?: number;
  /** Maximum number of tracked client sessions. */
  maxClients?: number;
  /** Optional byte ceiling above which deltas fall back to a full baseline (0 = disabled). */
  maxDeltaBytes?: number;
  /** Maximum UTF-8 bytes accepted per acknowledgement. Defaults to unlimited. */
  maxAckBytes?: number;
  /** Fall back to a full baseline when delta bytes are >= baseline bytes. Defaults to true. */
  fallbackToBaselineWhenLarger?: boolean;
}

export interface ReplicatorMetrics {
  activeClients: number;
  retainedSnapshots: number;
  /** Encoded scene bytes represented by history, excluding JS object overhead. */
  retainedSceneBytes: number;
  packetsSent: number;
  baselinesSent: number;
  deltasSent: number;
  bytesSent: number;
  baselineBytesSent: number;
  deltaBytesSent: number;
  acksAccepted: number;
  acksIgnored: number;
  resyncsTriggered: number;
}

export interface BuiltPacket {
  payload: string;
  packet: ReplicationPacket;
  kind: 'baseline' | 'delta';
  bytes: number;
  tick: number;
  baseTick: number | null;
}

export type ReceiveReason = 'invalid' | 'session_mismatch' | 'stale' | 'no_baseline' | 'base_mismatch';

export interface ReceiveResult {
  applied: boolean;
  kind?: 'baseline' | 'delta';
  reason?: ReceiveReason;
  tick: number;
  bytes: number;
  /** Serialized ack payload ready for the authority, or null if no session is known yet. */
  ack: string | null;
}

export interface ReplicaOptions {
  /** Keep the last N validated scenes so delayed acknowledgements can share a base. Default 8. */
  maxHistory?: number;
  /** Maximum received payload size in UTF-8 bytes. Defaults to unlimited. */
  maxPacketBytes?: number;
}

export interface ReplicaMetrics {
  retainedSnapshots: number;
  /** Encoded scene bytes represented by history, excluding JS object overhead. */
  retainedSceneBytes: number;
  /** Newer packets reconstructed from a prior acknowledged scene. */
  rebased: number;
  packetsReceived: number;
  packetsApplied: number;
  baselinesApplied: number;
  deltasApplied: number;
  staleDropped: number;
  gapsDetected: number;
  invalidRejected: number;
  bytesReceived: number;
  baselineBytesReceived: number;
  deltaBytesReceived: number;
  resyncCount: number;
  lastResyncTicks: number | null;
  maxResyncTicks: number;
}

const utf8 = new TextEncoder();

export function byteLength(payload: string): number {
  return utf8.encode(payload).length;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isTick(v: unknown, min = 0): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function encodePacket(packet: ReplicationPacket): string {
  return JSON.stringify(packet);
}

export function encodeAck(ack: SceneAckMessage): string {
  if (
    ack.protocol !== REPLICATION_PROTOCOL_VERSION ||
    ack.kind !== 'ack' ||
    !isNonEmptyString(ack.session) ||
    !isTick(ack.tick, -1) ||
    (ack.needsBaseline !== undefined && typeof ack.needsBaseline !== 'boolean')
  )
    throw new Error('Invalid replication ack');
  return JSON.stringify(ack);
}

export function parseAck(payload: string): SceneAckMessage {
  const raw: unknown = JSON.parse(payload);
  if (!isPlainObject(raw)) throw new Error('Invalid replication ack');
  if (
    raw.protocol !== REPLICATION_PROTOCOL_VERSION ||
    raw.kind !== 'ack' ||
    !isNonEmptyString(raw.session) ||
    !isTick(raw.tick, -1) ||
    (raw.needsBaseline !== undefined && typeof raw.needsBaseline !== 'boolean')
  )
    throw new Error('Invalid replication ack');
  return raw as unknown as SceneAckMessage;
}

function validateIdList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`Invalid ${label}`);
  const seen = new Set<string>();
  for (const item of value) {
    if (!isNonEmptyString(item) || seen.has(item)) throw new Error(`Invalid ${label}`);
    seen.add(item);
  }
  return value as string[];
}

export function parsePacket(payload: string): ReplicationPacket {
  const raw: unknown = JSON.parse(payload);
  if (!isPlainObject(raw)) throw new Error('Invalid replication packet');
  if (raw.protocol !== REPLICATION_PROTOCOL_VERSION) throw new Error('Unsupported replication protocol');
  if (!isNonEmptyString(raw.session)) throw new Error('Invalid replication session');
  if (!isTick(raw.tick, 0)) throw new Error('Invalid replication tick');

  if (raw.kind === 'baseline') {
    if (typeof raw.scene !== 'string') throw new Error('Invalid baseline scene');
    return raw as unknown as SceneBaselineMessage;
  }

  if (raw.kind === 'delta') {
    if (!isTick(raw.baseTick, 0) || raw.baseTick >= raw.tick) throw new Error('Invalid delta baseTick');
    if (!Array.isArray(raw.upsert)) throw new Error('Invalid delta upsert');
    const upsertIds = new Set<string>();
    for (const node of raw.upsert) {
      if (!isPlainObject(node) || !isNonEmptyString(node.id) || upsertIds.has(node.id))
        throw new Error('Invalid delta upsert node');
      upsertIds.add(node.id);
    }
    const remove = validateIdList(raw.remove, 'delta remove');
    for (const id of remove) {
      if (upsertIds.has(id)) throw new Error('Conflicting delta upsert/remove ID');
    }
    if (raw.order !== undefined) validateIdList(raw.order, 'delta order');
    if (raw.meta !== undefined) {
      if (!isPlainObject(raw.meta)) throw new Error('Invalid delta meta');
      for (const k of Object.keys(raw.meta)) {
        if (k !== 'terrain' && k !== 'spawn') throw new Error('Unknown delta meta field');
      }
    }
    return raw as unknown as SceneDeltaMessage;
  }

  throw new Error('Unknown replication packet kind');
}

function defaultResultingOrder(
  baseIds: readonly string[],
  removeSet: ReadonlySet<string>,
  upsert: readonly SceneNode[],
) {
  const result = baseIds.filter((id) => !removeSet.has(id));
  const present = new Set(result);
  for (const node of upsert) {
    if (!present.has(node.id)) {
      result.push(node.id);
      present.add(node.id);
    }
  }
  return result;
}

/** Computes a minimal delta transforming `base` into `target`. Both inputs must be valid scenes. */
export function computeDelta(
  session: string,
  baseTick: number,
  tick: number,
  base: SceneDocument,
  target: SceneDocument,
): SceneDeltaMessage {
  if (!isNonEmptyString(session)) throw new Error('Invalid replication session');
  if (!isTick(baseTick, 0) || !isTick(tick, 0) || baseTick >= tick) throw new Error('Invalid delta tick range');

  const baseById = new Map<string, SceneNode>();
  const baseIds: string[] = [];
  for (const node of base.nodes) {
    baseById.set(node.id, node);
    baseIds.push(node.id);
  }

  const targetIds: string[] = [];
  const targetIdSet = new Set<string>();
  const upsert: SceneNode[] = [];
  for (const node of target.nodes) {
    targetIds.push(node.id);
    targetIdSet.add(node.id);
    const prev = baseById.get(node.id);
    if (!prev || stableJson(prev) !== stableJson(node)) {
      upsert.push(structuredClone(node));
    }
  }

  const remove = baseIds.filter((id) => !targetIdSet.has(id));
  const removeSet = new Set(remove);
  const impliedOrder = defaultResultingOrder(baseIds, removeSet, upsert);
  const orderChanged =
    impliedOrder.length !== targetIds.length || impliedOrder.some((id, idx) => id !== targetIds[idx]);

  const meta: SceneDeltaMeta = {};
  let hasMeta = false;
  if (stableJson(base.terrain) !== stableJson(target.terrain)) {
    meta.terrain = target.terrain === undefined ? null : structuredClone(target.terrain);
    hasMeta = true;
  }
  if (stableJson(base.spawn) !== stableJson(target.spawn)) {
    meta.spawn = target.spawn === undefined ? null : structuredClone(target.spawn);
    hasMeta = true;
  }

  const delta: SceneDeltaMessage = {
    protocol: REPLICATION_PROTOCOL_VERSION,
    kind: 'delta',
    session,
    tick,
    baseTick,
    upsert,
    remove,
  };
  if (orderChanged) delta.order = targetIds;
  if (hasMeta) delta.meta = meta;
  return delta;
}

/** Pure atomic delta application. Validates the complete resulting scene before returning. */
export function applyDelta(base: SceneDocument, delta: SceneDeltaMessage): SceneDocument {
  const removeSet = new Set(delta.remove);
  const baseById = new Map<string, SceneNode>();
  for (const node of base.nodes) baseById.set(node.id, node);

  for (const id of removeSet) {
    if (!baseById.has(id)) throw new Error(`Delta removes unknown node "${id}"`);
  }

  const nextMap = new Map<string, SceneNode>();
  const keptIds: string[] = [];
  for (const node of base.nodes) {
    if (removeSet.has(node.id)) continue;
    nextMap.set(node.id, structuredClone(node));
    keptIds.push(node.id);
  }

  for (const node of delta.upsert) {
    const id = node.id;
    if (!nextMap.has(id)) keptIds.push(id);
    nextMap.set(id, structuredClone(node));
  }

  let finalIds = keptIds;
  if (delta.order !== undefined) {
    if (delta.order.length !== nextMap.size || delta.order.some((id) => !nextMap.has(id))) {
      throw new Error('Delta order does not match resulting node set');
    }
    finalIds = delta.order;
  }

  let terrain = base.terrain !== undefined ? structuredClone(base.terrain) : undefined;
  let spawn = base.spawn !== undefined ? structuredClone(base.spawn) : undefined;

  if (delta.meta) {
    if ('terrain' in delta.meta) {
      terrain = delta.meta.terrain === null ? undefined : structuredClone(delta.meta.terrain);
    }
    if ('spawn' in delta.meta) {
      spawn = delta.meta.spawn === null ? undefined : structuredClone(delta.meta.spawn);
    }
  }

  const next: SceneDocument = {
    version: 1,
    ...(terrain !== undefined ? { terrain } : {}),
    ...(spawn !== undefined ? { spawn } : {}),
    nodes: finalIds.map((id) => nextMap.get(id)!),
  };

  return decodeScene(encodeScene(next));
}

interface ClientState {
  ackedTick: number | null;
  lastSentTick: number;
  lastBaselineTick: number;
  needsBaseline: boolean;
  /** Ignore delayed positive acknowledgements predating a reset request. */
  resetThrough: number;
  history: Map<number, { doc: SceneDocument; bytes: number }>;
}

/**
 * Authoritative replication tracker with per-client bounded history and acked delta baselines.
 * Transport-independent: callers deliver returned JSON payloads and feed back client acks.
 */
export class SceneReplicator {
  readonly session: string;
  private readonly maxHistory: number;
  private readonly maxClients: number;
  private readonly maxDeltaBytes: number;
  private readonly maxAckBytes: number;
  private readonly fallbackToBaselineWhenLarger: boolean;
  private readonly clients = new Map<string, ClientState>();

  private packetsSent = 0;
  private baselinesSent = 0;
  private deltasSent = 0;
  private bytesSent = 0;
  private baselineBytesSent = 0;
  private deltaBytesSent = 0;
  private acksAccepted = 0;
  private acksIgnored = 0;
  private resyncsTriggered = 0;

  constructor(options: ReplicatorOptions = {}) {
    const session = options.session ?? 'default';
    const maxHistory = options.maxHistory ?? 16;
    const maxClients = options.maxClients ?? 64;
    const maxDeltaBytes = options.maxDeltaBytes ?? 0;
    if (!isNonEmptyString(session)) throw new RangeError('Invalid session');
    if (!Number.isSafeInteger(maxHistory) || maxHistory < 1) throw new RangeError('Invalid maxHistory');
    if (!Number.isSafeInteger(maxClients) || maxClients < 1) throw new RangeError('Invalid maxClients');
    if (!Number.isSafeInteger(maxDeltaBytes) || maxDeltaBytes < 0) throw new RangeError('Invalid maxDeltaBytes');

    this.maxAckBytes = options.maxAckBytes ?? 0;
    if (!isTick(this.maxAckBytes)) throw new RangeError('Invalid maxAckBytes');
    this.session = session;
    this.maxHistory = maxHistory;
    this.maxClients = maxClients;
    this.maxDeltaBytes = maxDeltaBytes;
    this.fallbackToBaselineWhenLarger = options.fallbackToBaselineWhenLarger ?? true;
  }

  private ensureClient(clientId: string): ClientState {
    if (!isNonEmptyString(clientId)) throw new Error('Invalid clientId');
    let state = this.clients.get(clientId);
    if (!state) {
      if (this.clients.size >= this.maxClients) throw new Error('Client limit reached');
      state = {
        ackedTick: null,
        lastSentTick: -1,
        lastBaselineTick: -1,
        needsBaseline: true,
        resetThrough: -1,
        history: new Map(),
      };
      this.clients.set(clientId, state);
    }
    return state;
  }

  /** Builds a baseline or delta packet for `clientId` at `tick`. */
  buildPacket(clientId: string, tick: number, scene: SceneDocument | string): BuiltPacket {
    if (!isTick(tick, 0)) throw new RangeError('Invalid tick');
    // Never consume a client slot when a malformed initial scene fails validation.
    const raw = typeof scene === 'string' ? scene : encodeScene(scene);
    const doc = decodeScene(raw);
    const state = this.ensureClient(clientId);
    if (tick <= state.lastSentTick) throw new RangeError('Tick must strictly advance per client');

    const baseEntry =
      !state.needsBaseline && state.ackedTick !== null ? state.history.get(state.ackedTick) : undefined;
    const hadPrevious = state.lastSentTick >= 0;

    let packet: ReplicationPacket;
    let payload: string;
    let bytes: number;
    let kind: 'baseline' | 'delta';
    let baseTick: number | null = null;

    if (!baseEntry || state.ackedTick === null) {
      packet = {
        protocol: REPLICATION_PROTOCOL_VERSION,
        kind: 'baseline',
        session: this.session,
        tick,
        scene: raw,
      };
      payload = encodePacket(packet);
      bytes = byteLength(payload);
      kind = 'baseline';
      if (hadPrevious) this.resyncsTriggered++;
    } else {
      const delta = computeDelta(this.session, state.ackedTick, tick, baseEntry.doc, doc);
      const deltaPayload = encodePacket(delta);
      const deltaBytes = byteLength(deltaPayload);

      const baselinePacket: SceneBaselineMessage = {
        protocol: REPLICATION_PROTOCOL_VERSION,
        kind: 'baseline',
        session: this.session,
        tick,
        scene: raw,
      };
      const needsFallback =
        (this.maxDeltaBytes > 0 && deltaBytes > this.maxDeltaBytes) ||
        (this.fallbackToBaselineWhenLarger && deltaBytes >= byteLength(encodePacket(baselinePacket)));

      if (needsFallback) {
        packet = baselinePacket;
        payload = encodePacket(baselinePacket);
        bytes = byteLength(payload);
        kind = 'baseline';
        this.resyncsTriggered++;
      } else {
        packet = delta;
        payload = deltaPayload;
        bytes = deltaBytes;
        kind = 'delta';
        baseTick = state.ackedTick;
      }
    }

    state.lastSentTick = tick;
    if (kind === 'baseline') state.lastBaselineTick = tick;
    state.history.set(tick, { doc, bytes: byteLength(raw) });
    while (state.history.size > this.maxHistory) {
      const oldest = state.history.keys().next().value!;
      state.history.delete(oldest);
    }

    this.packetsSent++;
    this.bytesSent += bytes;
    if (kind === 'baseline') {
      this.baselinesSent++;
      this.baselineBytesSent += bytes;
    } else {
      this.deltasSent++;
      this.deltaBytesSent += bytes;
    }

    return { payload, packet, kind, bytes, tick, baseTick };
  }

  /** Builds a packet for a client's Track 06 spatial interest set over PropCells. */
  buildForPropCells(clientId: string, tick: number, cells: PropCells, interest: ReadonlySet<string>): BuiltPacket {
    return this.buildPacket(clientId, tick, cells.visibleScene(interest));
  }

  /** Processes a serialized client ack. Returns true if the ack updated server state. */
  ack(clientId: string, payload: string): boolean {
    const state = this.clients.get(clientId);
    if (!state || (this.maxAckBytes && byteLength(payload) > this.maxAckBytes)) {
      this.acksIgnored++;
      return false;
    }
    let parsed: SceneAckMessage;
    try {
      parsed = parseAck(payload);
    } catch {
      this.acksIgnored++;
      return false;
    }
    if (parsed.session !== this.session) {
      this.acksIgnored++;
      return false;
    }

    if (parsed.needsBaseline) {
      // A restarted replica knows its session but no baseline (tick -1). A
      // negative acknowledgement is never proof that a newer tick was applied.
      if (
        state.needsBaseline ||
        (parsed.tick !== -1 && (parsed.tick < state.lastBaselineTick || !state.history.has(parsed.tick)))
      ) {
        this.acksIgnored++;
        return false;
      }
      state.needsBaseline = true;
      state.resetThrough = state.lastSentTick;
      this.acksAccepted++;
      return true;
    }

    if (parsed.tick <= state.resetThrough || !state.history.has(parsed.tick)) {
      this.acksIgnored++;
      return false;
    }
    if (state.ackedTick !== null && parsed.tick <= state.ackedTick) {
      this.acksIgnored++;
      return false;
    }

    state.ackedTick = parsed.tick;
    state.needsBaseline = false;
    this.acksAccepted++;
    return true;
  }

  removeClient(clientId: string): void {
    this.clients.delete(clientId);
  }

  clientStats(clientId: string) {
    const state = this.clients.get(clientId);
    if (!state) return null;
    return {
      ackedTick: state.ackedTick,
      lastSentTick: state.lastSentTick,
      needsBaseline: state.needsBaseline,
      historySize: state.history.size,
    };
  }

  get metrics(): ReplicatorMetrics {
    let retainedSnapshots = 0;
    let retainedSceneBytes = 0;
    for (const state of this.clients.values()) {
      retainedSnapshots += state.history.size;
      for (const entry of state.history.values()) retainedSceneBytes += entry.bytes;
    }
    return {
      activeClients: this.clients.size,
      retainedSnapshots,
      retainedSceneBytes,
      packetsSent: this.packetsSent,
      baselinesSent: this.baselinesSent,
      deltasSent: this.deltasSent,
      bytesSent: this.bytesSent,
      baselineBytesSent: this.baselineBytesSent,
      deltaBytesSent: this.deltaBytesSent,
      acksAccepted: this.acksAccepted,
      acksIgnored: this.acksIgnored,
      resyncsTriggered: this.resyncsTriggered,
    };
  }
}

/**
 * Validated atomic client replica for baseline and delta scene packets.
 * Rejects malformed, stale, wrong-session, and mismatched-base packets without mutating live state.
 */
export class SceneDeltaReplica {
  private session: string | null;
  private tick = -1;
  private current: SceneDocument = { version: 1, nodes: [] };
  private readonly history = new Map<number, { doc: SceneDocument; bytes: number }>();
  private readonly maxHistory: number;
  private readonly maxPacketBytes: number;
  private retainedSceneBytes = 0;
  private rebased = 0;
  private needsBaseline = true;
  private resyncStartTick: number | null = null;

  private packetsReceived = 0;
  private packetsApplied = 0;
  private baselinesApplied = 0;
  private deltasApplied = 0;
  private staleDropped = 0;
  private gapsDetected = 0;
  private invalidRejected = 0;
  private bytesReceived = 0;
  private baselineBytesReceived = 0;
  private deltaBytesReceived = 0;
  private resyncCount = 0;
  private lastResyncTicks: number | null = null;
  private maxResyncTicks = 0;

  constructor(session?: string, options: ReplicaOptions = {}) {
    this.maxHistory = options.maxHistory ?? 8;
    this.maxPacketBytes = options.maxPacketBytes ?? 0;
    if (!isTick(this.maxHistory, 1)) throw new RangeError('Invalid maxHistory');
    if (!isTick(this.maxPacketBytes)) throw new RangeError('Invalid maxPacketBytes');
    if (session !== undefined && !isNonEmptyString(session)) throw new RangeError('Invalid session');
    this.session = session ?? null;
  }

  private commit(tick: number, doc: SceneDocument) {
    // These snapshots never escape: read() clones and applyDelta is pure.
    // A newer target can safely refer to an older, exact acknowledged tick.
    const bytes = byteLength(JSON.stringify(doc));
    this.history.set(tick, { doc, bytes });
    this.retainedSceneBytes += bytes;
    if (this.history.size > this.maxHistory) {
      const first = this.history.keys().next().value!;
      this.retainedSceneBytes -= this.history.get(first)!.bytes;
      this.history.delete(first);
    }
    this.tick = tick;
    this.current = doc;
    this.needsBaseline = false;
    this.packetsApplied++;
    if (this.resyncStartTick !== null) {
      const elapsed = Math.max(0, tick - this.resyncStartTick);
      this.resyncCount++;
      this.lastResyncTicks = elapsed;
      this.maxResyncTicks = Math.max(this.maxResyncTicks, elapsed);
      this.resyncStartTick = null;
    }
  }

  private markResync(atTick: number) {
    this.needsBaseline = true;
    if (this.resyncStartTick === null) this.resyncStartTick = Math.max(0, atTick);
  }

  createAck(): string | null {
    if (this.session === null) return null;
    const ack: SceneAckMessage = {
      protocol: REPLICATION_PROTOCOL_VERSION,
      kind: 'ack',
      session: this.session,
      tick: this.tick,
    };
    if (this.needsBaseline) ack.needsBaseline = true;
    return encodeAck(ack);
  }

  receive(payload: string): ReceiveResult {
    const bytes = byteLength(payload);
    this.packetsReceived++;
    this.bytesReceived += bytes;

    let packet: ReplicationPacket;
    try {
      if (this.maxPacketBytes && bytes > this.maxPacketBytes) throw new Error('Packet too large');
      packet = parsePacket(payload);
    } catch {
      this.invalidRejected++;
      return { applied: false, reason: 'invalid', tick: this.tick, bytes, ack: this.createAck() };
    }

    if (this.session !== null && packet.session !== this.session) {
      this.invalidRejected++;
      return { applied: false, reason: 'session_mismatch', tick: this.tick, bytes, ack: this.createAck() };
    }

    if (packet.tick <= this.tick) {
      this.staleDropped++;
      return { applied: false, reason: 'stale', tick: this.tick, bytes, ack: this.createAck() };
    }

    if (packet.kind === 'baseline') {
      let next: SceneDocument;
      try {
        next = decodeScene(packet.scene);
      } catch {
        this.invalidRejected++;
        this.markResync(packet.tick);
        return { applied: false, reason: 'invalid', tick: this.tick, bytes, ack: this.createAck() };
      }

      this.session = packet.session;
      this.commit(packet.tick, next);
      this.baselinesApplied++;
      this.baselineBytesReceived += bytes;
      return { applied: true, kind: 'baseline', tick: packet.tick, bytes, ack: this.createAck() };
    }

    const base = this.history.get(packet.baseTick);
    if (!base) {
      this.gapsDetected++;
      this.markResync(this.tick);
      return {
        applied: false,
        reason: this.history.size ? 'base_mismatch' : 'no_baseline',
        tick: this.tick,
        bytes,
        ack: this.createAck(),
      };
    }

    let next: SceneDocument;
    try {
      next = applyDelta(base.doc, packet);
    } catch {
      this.invalidRejected++;
      this.markResync(this.tick);
      return { applied: false, reason: 'invalid', tick: this.tick, bytes, ack: this.createAck() };
    }

    if (packet.baseTick !== this.tick) this.rebased++;
    this.commit(packet.tick, next);
    this.deltasApplied++;
    this.deltaBytesReceived += bytes;

    return { applied: true, kind: 'delta', tick: packet.tick, bytes, ack: this.createAck() };
  }

  read(): SceneDocument {
    return structuredClone(this.current);
  }

  get currentTick(): number {
    return this.tick;
  }

  get metrics(): ReplicaMetrics {
    return {
      retainedSnapshots: this.history.size,
      retainedSceneBytes: this.retainedSceneBytes,
      rebased: this.rebased,
      packetsReceived: this.packetsReceived,
      packetsApplied: this.packetsApplied,
      baselinesApplied: this.baselinesApplied,
      deltasApplied: this.deltasApplied,
      staleDropped: this.staleDropped,
      gapsDetected: this.gapsDetected,
      invalidRejected: this.invalidRejected,
      bytesReceived: this.bytesReceived,
      baselineBytesReceived: this.baselineBytesReceived,
      deltaBytesReceived: this.deltaBytesReceived,
      resyncCount: this.resyncCount,
      lastResyncTicks: this.lastResyncTicks,
      maxResyncTicks: this.maxResyncTicks,
    };
  }
}
