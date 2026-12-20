import type { BayAuthorityReceipt } from './bayAuthority';

/**
 * Validated presence and shared monotonic gate state session.
 *
 * Uses `BroadcastChannel` for same-origin browser tabs and an optional
 * `WebSocket` endpoint (for example `scripts/bay-relay.mjs`) for multi-device rooms.
 * Coordinates use Fresnel's Y-up convention on the XZ ground plane.
 */

export const BAY_PROTOCOL_VERSION = 1 as const;
export const BAY_WORLD_LIMIT = 1200;
export const BAY_MAX_PAYLOAD_BYTES = 1024;
export const BAY_MAX_PEERS = 32;
export const BAY_PEER_TTL_MS = 5000;
export const BAY_SNAPSHOT_INTERVAL_MS = 5000;
export const BAY_SEND_INTERVAL_MS = 100;
export const BAY_LERP_RATE = 10;

const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const RECONNECT_BASE_MS = 250;
const RECONNECT_MAX_MS = 4000;
const MAX_RECONNECT_ATTEMPTS = 5;
const OPEN_SYNC_COOLDOWN_MS = 250;
const SNAP_EPSILON = 1e-4;
const utf8Encoder = new TextEncoder();

export interface BayPlayer {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

export interface BayPoseMessage {
  v: typeof BAY_PROTOCOL_VERSION;
  type: 'pose';
  /** Optional per-connection input order. The relay never forwards it to peers. */
  inputSequence?: number;
  room: string;
  id: string;
  x: number;
  z: number;
  open: boolean;
}

export interface BayLeaveMessage {
  v: typeof BAY_PROTOCOL_VERSION;
  type: 'leave';
  room: string;
  id: string;
}

export type BayMessage = BayPoseMessage | BayLeaveMessage;

export type BayConnection = 'local' | 'connecting' | 'online' | 'reconnecting' | 'offline';

/** The WebSocket relay alone publishes gate snapshots. */
export interface BayGateSnapshot {
  v: typeof BAY_PROTOCOL_VERSION;
  type: 'snapshot';
  room: string;
  open: boolean;
}

export function withinPierReach(x: number, z: number) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z + 9) <= 5;
}

export interface BaySessionMetrics {
  /** Cumulative UTF-8 WebSocket application bytes. BroadcastChannel does not serialize frames. */
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly staleDropped: number;
  /** Latest round trip to the constrained authority, including scheduling delay. */
  readonly rttMs: number | null;
  readonly rttSamples: number;
}

export interface BaySession {
  readonly metrics: BaySessionMetrics;
  readonly status: BayConnection;
  /** Most recent accepted local presence on a constrained relay, cleared on disconnect. */
  readonly authority: BayAuthorityReceipt | null;
  requestGate(x: number, z: number): boolean;
  update(dt: number, x: number, z: number, open: boolean): void;
  readonly players: ReadonlyArray<BayPlayer>;
  readonly open: boolean;
  dispose(): void;
}

interface PeerState {
  id: string;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  lastSeenMs: number;
  silentSec: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID_RE.test(value);
}

function clampCoord(value: number): number {
  return Math.max(-BAY_WORLD_LIMIT, Math.min(BAY_WORLD_LIMIT, value));
}

function isBoundedCoord(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= BAY_WORLD_LIMIT;
}

function makePeerId(): string {
  const randomUuid = globalThis.crypto?.randomUUID;
  if (typeof randomUuid === 'function') {
    const id = randomUuid.call(globalThis.crypto);
    if (SAFE_ID_RE.test(id)) return id;
  }
  const fallback = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return fallback.slice(0, 64);
}

function validateRoom(room: string): string {
  if (typeof room !== 'string') throw new RangeError('Invalid room name');
  const trimmed = room.trim();
  if (!SAFE_ID_RE.test(trimmed)) {
    throw new RangeError('Room name must be 1-64 characters matching [A-Za-z0-9._:-]');
  }
  return trimmed;
}

function validateEndpoint(endpoint: string, room: string): string {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new RangeError('Invalid WebSocket endpoint URL');
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new RangeError('WebSocket endpoint must use ws: or wss: protocol');
  }
  url.searchParams.set('room', room);
  return url.toString();
}

/** Validates an inbound bay message object for the expected room. Returns null if invalid. */
export function validateBayMessage(raw: unknown, expectedRoom: string): BayMessage | null {
  if (!isPlainObject(raw)) return null;
  if (raw.v !== BAY_PROTOCOL_VERSION) return null;
  if (raw.room !== expectedRoom || !isSafeId(raw.room)) return null;
  if (!isSafeId(raw.id)) return null;

  if (raw.type === 'leave') {
    return {
      v: BAY_PROTOCOL_VERSION,
      type: 'leave',
      room: raw.room,
      id: raw.id,
    };
  }

  if (raw.type === 'pose') {
    if (!isBoundedCoord(raw.x) || !isBoundedCoord(raw.z)) return null;
    if (typeof raw.open !== 'boolean') return null;
    const input = raw.inputSequence;
    if (input !== undefined && (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 1))
      return null;
    return {
      v: BAY_PROTOCOL_VERSION,
      type: 'pose',
      room: raw.room,
      id: raw.id,
      x: raw.x,
      z: raw.z,
      open: raw.open,
      ...(input === undefined ? {} : { inputSequence: input }),
    };
  }

  return null;
}

function parseFrame(payload: unknown): unknown {
  if (
    typeof payload !== 'string' ||
    payload.length > BAY_MAX_PAYLOAD_BYTES ||
    utf8Encoder.encode(payload).byteLength > BAY_MAX_PAYLOAD_BYTES
  )
    return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

function isSnapshot(raw: unknown, room: string): raw is BayGateSnapshot {
  return (
    isPlainObject(raw) &&
    raw.type === 'snapshot' &&
    raw.v === BAY_PROTOCOL_VERSION &&
    raw.room === room &&
    typeof raw.open === 'boolean'
  );
}

/** Parses a client frame. Only the relay may send gate snapshots. */
export function parseBayPayload(payload: unknown, expectedRoom: string): BayMessage | null {
  return validateBayMessage(parseFrame(payload), expectedRoom);
}

/**
 * Creates a lightweight presence and shared monotonic gate-state session.
 * Uses exactly one transport. WebSocket sessions apply gate snapshots from the
 * relay and never publish the local gate state as a fact to the other players.
 */
export function createBaySession(room: string, endpoint?: string): BaySession {
  const normalizedRoom = validateRoom(room);
  const wsUrl = endpoint !== undefined ? validateEndpoint(endpoint, normalizedRoom) : null;
  const selfId = makePeerId();
  const peers = new Map<string, PeerState>();

  // Bounded reply times and peer revisions. Retain recent departures so a
  // delayed pose cannot resurrect a player after the relay announced leave.
  const outstanding = new Map<number, number>();
  const revisions = new Map<string, number>();
  let sequence = 0,
    bytesSent = 0,
    bytesReceived = 0,
    staleDropped = 0,
    rttSamples = 0;
  let rttMs: number | null = null;
  let localX = 0;
  let localZ = 0;
  let gateOpen = false;
  let authority: BayAuthorityReceipt | null = null;
  let lastLocalOpen = false;
  let lastSnapshotMs = 0;
  let status: BayConnection = 'offline';
  let handshake: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let hasSentOnce = false;
  let lastSendMs = -Infinity;
  let timeSinceSendSec = Infinity;
  let lastOpenSyncMs = -Infinity;
  let snapshot: BayPlayer[] = [];
  let snapshotDirty = false;

  let channel: BroadcastChannel | null = null;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;

  const rebuildSnapshot = (): void => {
    const next: BayPlayer[] = Array.from(peers.values(), (peer) => ({
      id: peer.id,
      x: peer.x,
      z: peer.z,
    }));
    next.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    snapshot = next;
    snapshotDirty = false;
  };

  const buildPoseMessage = (): BayPoseMessage => ({
    v: BAY_PROTOCOL_VERSION,
    type: 'pose',
    room: normalizedRoom,
    id: selfId,
    x: localX,
    z: localZ,
    open: !wsUrl && gateOpen,
  });

  const buildLeaveMessage = (): BayLeaveMessage => ({
    v: BAY_PROTOCOL_VERSION,
    type: 'leave',
    room: normalizedRoom,
    id: selfId,
  });

  const broadcast = (message: BayMessage): boolean => {
    if (channel) {
      try {
        channel.postMessage(message);
        return true;
      } catch {
        // Channel may already be closed externally.
      }
    }
    if (socket && socket.readyState === 1) {
      try {
        const pose = message.type === 'pose';
        const encoded = JSON.stringify(pose ? { ...message, inputSequence: sequence + 1 } : message);
        const size = utf8Encoder.encode(encoded).byteLength;
        if (size <= BAY_MAX_PAYLOAD_BYTES) {
          if (socket.bufferedAmount > 65536) return false;
          const sentAt = performance.now();
          socket.send(encoded);
          bytesSent += size;
          if (pose) {
            outstanding.set(++sequence, sentAt);
            if (outstanding.size > 64) outstanding.delete(outstanding.keys().next().value!);
          }
          return true;
        }
      } catch {
        // Ignore transient send errors on closing sockets.
      }
    }
    return false;
  };

  const requestGate = (x: number, z: number) => {
    if (disposed || !withinPierReach(x, z) || gateOpen) return false;
    if (wsUrl) {
      if (status !== 'online') return false;
      return broadcast({ ...buildPoseMessage(), x, z, open: true });
    }
    gateOpen = true;
    sendPose(Date.now());
    return true;
  };

  const sendPose = (nowMs: number): void => {
    broadcast(buildPoseMessage());
    hasSentOnce = true;
    lastSendMs = nowMs;
    timeSinceSendSec = 0;
  };

  const handleMessage = (message: BayMessage | null): void => {
    if (disposed || !message || message.id === selfId) return;

    if (message.type === 'leave') {
      if (peers.delete(message.id)) snapshotDirty = true;
      return;
    }

    const nowMs = Date.now();
    if (!wsUrl && message.open) {
      gateOpen = true;
    } else if (!wsUrl && gateOpen && nowMs - lastOpenSyncMs >= OPEN_SYNC_COOLDOWN_MS) {
      // Help late joiners converge promptly when our gate is already open.
      lastOpenSyncMs = nowMs;
      sendPose(nowMs);
    }

    const existing = peers.get(message.id);
    if (existing) {
      existing.targetX = message.x;
      existing.targetZ = message.z;
      existing.lastSeenMs = nowMs;
      existing.silentSec = 0;
      return;
    }

    if (peers.size >= BAY_MAX_PEERS) return;

    peers.set(message.id, {
      id: message.id,
      x: message.x,
      z: message.z,
      targetX: message.x,
      targetZ: message.z,
      lastSeenMs: nowMs,
      silentSec: 0,
    });
    snapshotDirty = true;
  };

  const onChannelMessage = (event: MessageEvent): void => {
    handleMessage(validateBayMessage(event.data, normalizedRoom));
  };

  const clearReconnectTimer = (): void => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const closeSocket = (sendLeave: boolean): void => {
    clearReconnectTimer();
    clearTimeout(handshake);
    if (!socket) return;
    const current = socket;
    socket = null;
    current.removeEventListener('open', onSocketOpen);
    current.removeEventListener('message', onSocketMessage);
    current.removeEventListener('close', onSocketClose);
    current.removeEventListener('error', onSocketError);
    if (sendLeave && current.readyState === 1) {
      try {
        current.send(JSON.stringify(buildLeaveMessage()));
      } catch {
        // Best-effort leave notification.
      }
    }
    try {
      current.close();
    } catch {
      // Ignore already-closed sockets.
    }
  };

  const onSocketOpen = (): void => {
    if (disposed) return;
    sendPose(Date.now());
  };

  const onSocketMessage = (event: MessageEvent): void => {
    if (disposed) return;
    if (typeof event.data === 'string') bytesReceived += utf8Encoder.encode(event.data).length;
    const raw = parseFrame(event.data);
    if (isSnapshot(raw, normalizedRoom)) {
      clearTimeout(handshake);
      // The first snapshot on each connection may represent a newly created room.
      gateOpen = status === 'online' ? gateOpen || raw.open : raw.open;
      status = 'online';
      lastSnapshotMs = Date.now();
      reconnectAttempts = 0;
      return;
    }
    if (status !== 'online') return;
    if (isPlainObject(raw) && raw.type === 'authority') {
      if (
        raw.v === BAY_PROTOCOL_VERSION &&
        raw.room === normalizedRoom &&
        raw.id === selfId &&
        isBoundedCoord(raw.x) &&
        isBoundedCoord(raw.z) &&
        typeof raw.sequence === 'number' &&
        Number.isSafeInteger(raw.sequence) &&
        raw.sequence > (authority?.sequence ?? 0) &&
        typeof raw.limited === 'boolean' &&
        typeof raw.resumed === 'boolean'
      ) {
        authority = { x: raw.x, z: raw.z, sequence: raw.sequence, limited: raw.limited, resumed: raw.resumed };
        if (typeof raw.inputSequence === 'number') {
          const sentAt = outstanding.get(raw.inputSequence);
          if (sentAt !== undefined) {
            rttMs = Math.max(0, performance.now() - sentAt);
            rttSamples++;
            outstanding.delete(raw.inputSequence);
          }
        }
      }
      return;
    }
    const message = validateBayMessage(raw, normalizedRoom);
    if (!message || !isPlainObject(raw)) return;
    if (raw.revision !== undefined || revisions.has(message.id)) {
      const prior = revisions.get(message.id) ?? 0;
      const revision = raw.revision;
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return;
      if (revision <= prior) {
        staleDropped++;
        return;
      }
      revisions.delete(message.id);
      revisions.set(message.id, revision);
      if (revisions.size > 2 * BAY_MAX_PEERS) {
        for (const id of revisions.keys()) {
          if (!peers.has(id)) {
            revisions.delete(id);
            break;
          }
        }
      }
    }
    handleMessage(message);
  };

  const onSocketError = (): void => {
    // Wait for close event to handle cleanup / reconnect.
  };

  const onSocketClose = (): void => {
    if (socket) {
      socket.removeEventListener('open', onSocketOpen);
      socket.removeEventListener('message', onSocketMessage);
      socket.removeEventListener('close', onSocketClose);
      socket.removeEventListener('error', onSocketError);
      socket = null;
    }
    clearTimeout(handshake);
    authority = null;
    outstanding.clear();
    revisions.clear();
    sequence = 0;
    rttMs = null;
    peers.clear();
    snapshot = [];
    snapshotDirty = false;
    status = 'offline';
    if (disposed || !wsUrl || reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) return;
    status = 'reconnecting';
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** reconnectAttempts);
    reconnectAttempts++;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectSocket();
    }, delay);
  };

  const connectSocket = (): void => {
    if (disposed || !wsUrl || typeof WebSocket === 'undefined') return;
    let nextSocket: WebSocket;
    try {
      nextSocket = new WebSocket(wsUrl);
    } catch {
      status = 'offline';
      return;
    }
    status = reconnectAttempts ? 'reconnecting' : 'connecting';
    socket = nextSocket;
    handshake = setTimeout(() => {
      closeSocket(false);
      onSocketClose();
    }, 5000);
    nextSocket.addEventListener('open', onSocketOpen);
    nextSocket.addEventListener('message', onSocketMessage);
    nextSocket.addEventListener('close', onSocketClose);
    nextSocket.addEventListener('error', onSocketError);
  };

  if (!wsUrl && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(`fresnel-bay:${normalizedRoom}`);
      channel.addEventListener('message', onChannelMessage);
      status = 'local';
    } catch {
      channel = null;
    }
  }

  if (wsUrl) {
    connectSocket();
  }

  return {
    get metrics() {
      return { bytesSent, bytesReceived, staleDropped, rttMs, rttSamples };
    },
    get status() {
      return status;
    },
    get authority() {
      return authority;
    },
    requestGate,
    update(dt: number, x: number, z: number, open: boolean): void {
      if (disposed) return;

      const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
      const nowMs = Date.now();
      if (status === 'online' && nowMs - lastSnapshotMs > 4 * BAY_SNAPSHOT_INTERVAL_MS) {
        closeSocket(false);
        onSocketClose();
      }
      const prevOpen = gateOpen;

      if (Number.isFinite(x)) localX = clampCoord(x);
      if (Number.isFinite(z)) localZ = clampCoord(z);
      if (wsUrl) {
        if (open && !lastLocalOpen) requestGate(x, z);
        lastLocalOpen = open;
      } else if (open === true) gateOpen = true;

      const ttlSec = BAY_PEER_TTL_MS / 1000;
      const lerpAlpha = safeDt > 0 ? 1 - Math.exp(-BAY_LERP_RATE * safeDt) : 0;

      for (const [id, peer] of peers) {
        peer.silentSec += safeDt;
        if (nowMs - peer.lastSeenMs >= BAY_PEER_TTL_MS || peer.silentSec >= ttlSec) {
          peers.delete(id);
          snapshotDirty = true;
          continue;
        }
        if (lerpAlpha > 0) {
          const dx = peer.targetX - peer.x;
          const dz = peer.targetZ - peer.z;
          const nextX = Math.abs(dx) * (1 - lerpAlpha) <= SNAP_EPSILON ? peer.targetX : peer.x + dx * lerpAlpha;
          const nextZ = Math.abs(dz) * (1 - lerpAlpha) <= SNAP_EPSILON ? peer.targetZ : peer.z + dz * lerpAlpha;
          if (nextX !== peer.x || nextZ !== peer.z) {
            peer.x = clampCoord(nextX);
            peer.z = clampCoord(nextZ);
            snapshotDirty = true;
          }
        }
      }

      if (snapshotDirty) rebuildSnapshot();

      timeSinceSendSec += safeDt;
      const sendIntervalSec = BAY_SEND_INTERVAL_MS / 1000;
      const openedNow = !prevOpen && gateOpen;
      if (
        !hasSentOnce ||
        openedNow ||
        nowMs - lastSendMs >= BAY_SEND_INTERVAL_MS ||
        timeSinceSendSec >= sendIntervalSec
      ) {
        sendPose(nowMs);
      }
    },

    get players(): ReadonlyArray<BayPlayer> {
      if (snapshotDirty) rebuildSnapshot();
      return snapshot;
    },

    get open(): boolean {
      return gateOpen;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      authority = null;
      outstanding.clear();
      revisions.clear();
      rttMs = null;
      status = 'offline';

      if (channel) {
        try {
          channel.postMessage(buildLeaveMessage());
        } catch {
          // Best-effort leave notification.
        }
        channel.removeEventListener('message', onChannelMessage);
        try {
          channel.close();
        } catch {
          // Ignore already-closed channel.
        }
        channel = null;
      }

      closeSocket(true);
      peers.clear();
      snapshot = [];
      snapshotDirty = false;
    },
  };
}
