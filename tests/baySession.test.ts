import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  BAY_MAX_PAYLOAD_BYTES,
  BAY_MAX_PEERS,
  BAY_PEER_TTL_MS,
  BAY_PROTOCOL_VERSION,
  BAY_WORLD_LIMIT,
  createBaySession,
  parseBayPayload,
  validateBayMessage,
} from '../src/experimental/baySession';

type Listener = (event: MessageEvent) => void;

class FakeBroadcastChannel {
  static readonly channels = new Map<string, Set<FakeBroadcastChannel>>();
  readonly name: string;
  private readonly listeners = new Set<Listener>();
  closed = false;

  constructor(name: string) {
    this.name = name;
    let group = FakeBroadcastChannel.channels.get(name);
    if (!group) {
      group = new Set();
      FakeBroadcastChannel.channels.set(name, group);
    }
    group.add(this);
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === 'message') this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    if (type === 'message') this.listeners.delete(listener);
  }

  postMessage(data: unknown): void {
    if (this.closed) throw new Error('Channel is closed');
    const group = FakeBroadcastChannel.channels.get(this.name);
    if (!group) return;
    for (const peer of group) {
      if (peer === this || peer.closed) continue;
      const event = { data } as MessageEvent;
      for (const listener of peer.listeners) listener(event);
    }
  }

  close(): void {
    this.closed = true;
    const group = FakeBroadcastChannel.channels.get(this.name);
    group?.delete(this);
    if (group && group.size === 0) FakeBroadcastChannel.channels.delete(this.name);
  }

  static reset(): void {
    FakeBroadcastChannel.channels.clear();
  }
}

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static readonly instances: FakeWebSocket[] = [];
  readonly url: string;
  readonly sent: string[] = [];
  readyState = 0;
  private readonly listeners = new Map<string, Set<(event: Event | MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event | MessageEvent) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: Event | MessageEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string): void {
    if (this.readyState !== FakeWebSocket.OPEN) throw new Error('Socket not open');
    this.sent.push(data);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.emit('close', new Event('close'));
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit('open', new Event('open'));
  }

  receive(data: unknown): void {
    this.emit('message', { data } as MessageEvent);
  }

  private emit(type: string, event: Event | MessageEvent): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) listener(event);
  }

  static reset(): void {
    FakeWebSocket.instances.length = 0;
  }
}

const originalBroadcastChannel = globalThis.BroadcastChannel;
const originalWebSocket = globalThis.WebSocket;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  FakeBroadcastChannel.reset();
  FakeWebSocket.reset();
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    value: FakeBroadcastChannel,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'WebSocket', {
    value: FakeWebSocket,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    value: originalBroadcastChannel,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'WebSocket', {
    value: originalWebSocket,
    configurable: true,
    writable: true,
  });
});

describe('createBaySession', () => {
  test('validates room name and WebSocket endpoint', () => {
    expect(() => createBaySession('')).toThrow(RangeError);
    expect(() => createBaySession('   ')).toThrow(RangeError);
    expect(() => createBaySession('bad room/with spaces')).toThrow(RangeError);
    expect(() => createBaySession('bay-1', 'http://127.0.0.1:8787')).toThrow(RangeError);
    expect(() => createBaySession('bay-1', 'not a url')).toThrow(RangeError);

    const s = createBaySession('bay-1', 'ws://127.0.0.1:8787/relay');
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0].url).toBe('ws://127.0.0.1:8787/relay?room=bay-1');
    s.dispose();
  });

  test('syncs presence across tabs, isolates rooms, and supports clean close/rejoin', () => {
    const a = createBaySession('bay-a');
    const b = createBaySession('bay-a');
    const other = createBaySession('bay-b');

    a.update(0.016, 3, -4, false);
    b.update(0.016, -2, 5, false);
    other.update(0.016, 9, 9, true);

    expect(a.players).toHaveLength(1);
    expect(a.players[0].x).toBe(-2);
    expect(a.players[0].z).toBe(5);
    expect(b.players).toHaveLength(1);
    expect(b.players[0].x).toBe(3);
    expect(b.players[0].z).toBe(-4);
    expect(a.open).toBe(false);
    expect(b.open).toBe(false);
    expect(other.open).toBe(true);
    expect(other.players).toHaveLength(0);

    // Clean leave removes peer immediately and double dispose is safe.
    b.dispose();
    b.dispose();
    expect(a.players).toHaveLength(0);
    expect(FakeBroadcastChannel.channels.get('fresnel-bay:bay-a')?.size).toBe(1);

    // Rejoin creates a fresh peer cleanly.
    const bRejoin = createBaySession('bay-a');
    bRejoin.update(0.016, 1, 2, false);
    expect(a.players).toHaveLength(1);
    expect(a.players[0].x).toBe(1);
    expect(a.players[0].z).toBe(2);

    a.dispose();
    bRejoin.dispose();
    other.dispose();
    expect(FakeBroadcastChannel.channels.size).toBe(0);
  });

  test('gate open is monotonic across local, remote, leave, and late join', () => {
    const a = createBaySession('gate-room');
    const b = createBaySession('gate-room');

    a.update(0.016, 0, 0, false);
    b.update(0.016, 0, 0, false);
    expect(a.open).toBe(false);
    expect(b.open).toBe(false);

    // Remote opening latches both sessions permanently.
    a.update(0.016, 0, 0, true);
    expect(a.open).toBe(true);
    expect(b.open).toBe(true);

    // Subsequent false does not close the gate.
    a.update(0.2, 0, 0, false);
    b.update(0.2, 0, 0, false);
    expect(a.open).toBe(true);
    expect(b.open).toBe(true);

    // Leaving does not close the gate.
    a.dispose();
    expect(b.open).toBe(true);

    // Late joiner converges to open = true when announcing itself.
    const c = createBaySession('gate-room');
    c.update(0.016, 4, 4, false);
    expect(c.open).toBe(true);

    b.dispose();
    c.dispose();
  });

  test('snaps initial peer pose and interpolates subsequent updates smoothly', () => {
    const a = createBaySession('lerp-room');
    const b = createBaySession('lerp-room');

    // First packet snaps straight to (10, -6).
    b.update(0.016, 10, -6, false);
    expect(a.players).toHaveLength(1);
    expect(a.players[0].x).toBe(10);
    expect(a.players[0].z).toBe(-6);

    // Move target after send interval elapses.
    vi.advanceTimersByTime(150);
    b.update(0.15, 20, 4, false);

    // Before stepping update, interpolated pose is still at prior position.
    expect(a.players[0].x).toBe(10);
    expect(a.players[0].z).toBe(-6);

    // Partial step moves monotonically toward target without overshooting.
    a.update(0.05, 0, 0, false);
    expect(a.players[0].x).toBeGreaterThan(10);
    expect(a.players[0].x).toBeLessThan(20);
    expect(a.players[0].z).toBeGreaterThan(-6);
    expect(a.players[0].z).toBeLessThan(4);

    // Large step converges to target.
    a.update(1.5, 0, 0, false);
    expect(a.players[0].x).toBe(20);
    expect(a.players[0].z).toBe(4);

    a.dispose();
    b.dispose();
  });

  test('expires stale peers after TTL', () => {
    const a = createBaySession('ttl-room');
    const b = createBaySession('ttl-room');

    b.update(0.016, 2, 3, false);
    expect(a.players).toHaveLength(1);

    vi.advanceTimersByTime(BAY_PEER_TTL_MS - 100);
    a.update(0.016, 0, 0, false);
    expect(a.players).toHaveLength(1);

    vi.advanceTimersByTime(200);
    a.update(0.016, 0, 0, false);
    expect(a.players).toHaveLength(0);

    // Also expires when simulated dt exceeds TTL.
    b.update(0.016, 5, 6, false);
    expect(a.players).toHaveLength(1);
    a.update(BAY_PEER_TTL_MS / 1000 + 0.5, 0, 0, false);
    expect(a.players).toHaveLength(0);

    a.dispose();
    b.dispose();
  });

  test('enforces bounds, payload size, peer limit, and message validation', () => {
    expect(validateBayMessage(null, 'r')).toBeNull();
    expect(
      validateBayMessage({ v: 99, type: 'pose', room: 'r', id: 'p', x: 0, z: 0, open: false }, 'r'),
    ).toBeNull();
    expect(
      validateBayMessage(
        { v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'other', id: 'p', x: 0, z: 0, open: false },
        'r',
      ),
    ).toBeNull();
    expect(
      validateBayMessage(
        { v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'r', id: 'bad id!', x: 0, z: 0, open: false },
        'r',
      ),
    ).toBeNull();
    expect(
      validateBayMessage(
        { v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'r', id: 'p', x: Number.NaN, z: 0, open: false },
        'r',
      ),
    ).toBeNull();
    expect(
      validateBayMessage(
        { v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'r', id: 'p', x: BAY_WORLD_LIMIT + 1, z: 0, open: false },
        'r',
      ),
    ).toBeNull();
    expect(
      validateBayMessage(
        { v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'r', id: 'p', x: 0, z: 0, open: 'yes' },
        'r',
      ),
    ).toBeNull();

    const oversized = JSON.stringify({
      v: BAY_PROTOCOL_VERSION,
      type: 'pose',
      room: 'r',
      id: 'p',
      x: 0,
      z: 0,
      open: false,
      pad: 'x'.repeat(BAY_MAX_PAYLOAD_BYTES),
    });
    expect(parseBayPayload(oversized, 'r')).toBeNull();
    expect(parseBayPayload('{bad json', 'r')).toBeNull();
    expect(
      parseBayPayload(JSON.stringify({ v: BAY_PROTOCOL_VERSION, type: 'snapshot', room: 'r', open: true }), 'r'),
    ).toBeNull();

    // Local coordinates are clamped and non-finite inputs ignored safely.
    const a = createBaySession('bounds-room');
    const b = createBaySession('bounds-room');
    a.update(0.016, 9999, -9999, false);
    expect(b.players[0]).toMatchObject({ x: BAY_WORLD_LIMIT, z: -BAY_WORLD_LIMIT });

    vi.advanceTimersByTime(150);
    a.update(0.016, Number.NaN, Number.POSITIVE_INFINITY, false);
    b.update(1, 0, 0, false);
    expect(b.players[0]).toMatchObject({ x: BAY_WORLD_LIMIT, z: -BAY_WORLD_LIMIT });

    // Peer count is capped at BAY_MAX_PEERS.
    const spoof = new FakeBroadcastChannel('fresnel-bay:cap-room');
    const capSession = createBaySession('cap-room');
    for (let i = 0; i < BAY_MAX_PEERS + 10; i++) {
      spoof.postMessage({
        v: BAY_PROTOCOL_VERSION,
        type: 'pose',
        room: 'cap-room',
        id: `peer-${i}`,
        x: i,
        z: 0,
        open: false,
      });
    }
    expect(capSession.players).toHaveLength(BAY_MAX_PEERS);

    spoof.close();
    capSession.dispose();
    a.dispose();
    b.dispose();
  });

  test('relay sessions stay isolated from same-origin tabs and wait for the correct snapshot', () => {
    const remote = createBaySession('pier', 'ws://localhost:8787');
    const local = createBaySession('pier');
    const ws = FakeWebSocket.instances[0];
    expect(local.status).toBe('local');
    expect(FakeBroadcastChannel.channels.get('fresnel-bay:pier')?.size).toBe(1);
    local.update(0.1, 0, -9, true);
    ws.open();
    ws.receive(JSON.stringify({ type: 'snapshot', v: 1, room: 'other', open: true }));
    ws.receive(JSON.stringify({ type: 'snapshot', v: 1, room: 'pier', open: 1 }));
    expect(remote.status).toBe('connecting');
    expect(remote.open).toBe(false);
    expect(remote.players).toEqual([]);
    expect(remote.requestGate(0, -9)).toBe(false);
    ws.receive(JSON.stringify({ type: 'snapshot', v: 1, room: 'pier', open: false }));
    remote.update(0.1, 1200, -1200, true);
    expect(remote.open).toBe(false);
    expect(JSON.parse(ws.sent.at(-1)!)).toMatchObject({ x: 1200, z: -1200, open: false });
    remote.dispose();
    local.dispose();
    expect(remote.status).toBe('offline');
  });

  test('a silent connected relay triggers reconnect without carrying stale peers', () => {
    const session = createBaySession('pier', 'ws://localhost:8787');
    const ws = FakeWebSocket.instances[0];
    ws.open();
    ws.receive(JSON.stringify({ type: 'snapshot', v: BAY_PROTOCOL_VERSION, room: 'pier', open: false }));
    ws.receive(
      JSON.stringify({
        type: 'pose',
        v: BAY_PROTOCOL_VERSION,
        room: 'pier',
        open: false,
        id: 'runner',
        x: 50,
        z: 50,
      }),
    );
    expect(session.players.length).toBe(1);
    vi.advanceTimersByTime(21000);
    session.update(0.016, 0, 0, false);
    expect(session.status).toBe('reconnecting');
    expect(session.players.length).toBe(0);
    session.dispose();
    vi.advanceTimersByTime(30000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  test('a missing relay snapshot times out with a bounded retry budget', () => {
    const session = createBaySession('pier', 'ws://localhost:8787');
    vi.advanceTimersByTime(60000);
    expect(FakeWebSocket.instances).toHaveLength(6);
    expect(session.status).toBe('offline');
    expect(session.requestGate(0, -9)).toBe(false);
    session.dispose();
  });

  test('supports WebSocket room transport, rejects invalid frames, and reconnects cleanly', () => {
    const session = createBaySession('ws-room', 'ws://127.0.0.1:8787');
    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeDefined();

    ws.open();
    expect(ws.sent).toHaveLength(1);
    const initial = JSON.parse(ws.sent[0]) as { v: number; type: string; room: string; id: string; open: boolean };
    expect(initial).toMatchObject({ v: BAY_PROTOCOL_VERSION, type: 'pose', room: 'ws-room', open: false });

    const snap = (open: boolean) =>
      JSON.stringify({ type: 'snapshot', v: BAY_PROTOCOL_VERSION, room: 'ws-room', open });
    expect(session.status).toBe('connecting');
    ws.receive(snap(false));
    expect(session.status).toBe('online');
    // Presence is independent of the relay's gate snapshot.
    ws.receive(
      JSON.stringify({
        v: BAY_PROTOCOL_VERSION,
        type: 'pose',
        room: 'ws-room',
        id: 'remote-1',
        x: 7,
        z: -3,
        open: true,
      }),
    );
    expect(session.players).toEqual([{ id: 'remote-1', x: 7, z: -3 }]);
    expect(session.open).toBe(false);
    expect(session.requestGate(0, 0)).toBe(false);
    expect(session.requestGate(0, -9)).toBe(true);
    expect(JSON.parse(ws.sent.at(-1)!)).toMatchObject({ type: 'pose', x: 0, z: -9, open: true });
    expect(session.open).toBe(false);
    ws.receive(snap(true));
    expect(session.open).toBe(true);
    ws.receive(snap(false));
    expect(session.open).toBe(true);

    // Invalid frames are ignored safely.
    ws.receive('{not-json');
    ws.receive(
      JSON.stringify({
        v: BAY_PROTOCOL_VERSION,
        type: 'pose',
        room: 'wrong-room',
        id: 'evil',
        x: 0,
        z: 0,
        open: false,
      }),
    );
    ws.receive(
      JSON.stringify({
        v: BAY_PROTOCOL_VERSION,
        type: 'pose',
        room: 'ws-room',
        id: 'evil-bounds',
        x: 99999,
        z: 0,
        open: false,
      }),
    );
    expect(session.players).toEqual([{ id: 'remote-1', x: 7, z: -3 }]);

    // A reconnect requests fresh state, never resurrecting a room that expired.
    ws.close();
    expect(session.status).toBe('reconnecting');
    expect(session.players).toEqual([]);
    vi.advanceTimersByTime(300);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws2 = FakeWebSocket.instances[1];
    ws2.open();
    const rejoin = JSON.parse(ws2.sent[0]) as { type: string; open: boolean };
    expect(rejoin).toMatchObject({ type: 'pose', open: false });
    ws2.receive(snap(false));
    expect(session.open).toBe(false);
    expect(session.status).toBe('online');

    // Dispose sends leave and stops further reconnect attempts.
    session.dispose();
    const lastSent = JSON.parse(ws2.sent[ws2.sent.length - 1]) as { type: string; room: string };
    expect(lastSent).toMatchObject({ type: 'leave', room: 'ws-room' });
    vi.advanceTimersByTime(10000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

test('relay revisions block stale poses and leave frames, reset on reconnect, and measure echoed input', () => {
  const session = createBaySession('pier', 'ws://127.0.0.1/');
  const ws = FakeWebSocket.instances[0];
  ws.open();
  const snap = JSON.stringify({ v: 1, room: 'pier', type: 'snapshot', open: false });
  ws.receive(snap);
  const initial = JSON.parse(ws.sent[0]);
  expect(initial.inputSequence).toBe(1);
  vi.advanceTimersByTime(30);
  ws.receive(
    JSON.stringify({
      v: 1,
      type: 'authority',
      room: 'pier',
      id: initial.id,
      inputSequence: 1,
      sequence: 1,
      x: 0,
      z: 0,
      limited: false,
      resumed: false,
    }),
  );
  expect(session.metrics).toMatchObject({
    rttMs: 30,
    rttSamples: 1,
    bytesSent: new TextEncoder().encode(ws.sent[0]).length,
  });
  const pose = (revision: number) =>
    JSON.stringify({ v: 1, type: 'pose', room: 'pier', id: 'guest', x: 2, z: 4, open: false, revision });
  const leave = JSON.stringify({ v: 1, type: 'leave', room: 'pier', id: 'guest', revision: 3 });
  ws.receive(pose(2));
  ws.receive(leave);
  ws.receive(pose(2));
  expect(session.players).toHaveLength(0);
  ws.receive(pose(4));
  ws.receive(leave);
  expect(session.players).toHaveLength(1);
  expect(session.metrics.staleDropped).toBe(2);
  expect(session.metrics.bytesReceived).toBeGreaterThan(0);
  ws.close();
  vi.advanceTimersByTime(300);
  const next = FakeWebSocket.instances[1];
  next.open();
  next.receive(snap);
  next.receive(pose(1));
  expect(session.players).toHaveLength(1);
  expect(session.metrics.rttMs).toBeNull();
  expect(JSON.parse(next.sent[0]).inputSequence).toBe(1);
  session.dispose();
});
