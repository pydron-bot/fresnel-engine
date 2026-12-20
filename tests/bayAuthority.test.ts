import { expect, it, vi } from 'vitest';
import { createBaySession } from '../src/experimental/baySession';
import { createBayAuthority } from '../src/experimental/bayAuthority';
import { createCrossing } from '../examples/sync-lab/simulation';

it('spends distance only once, including diagonal movement, idle time and packet bursts', () => {
  const receiver = createBayAuthority();
  expect(receiver.accept({ x: 4, z: 7 }, 100)).toMatchObject({ x: 0, z: 0, limited: true, sequence: 1 });
  const diag = receiver.accept({ x: 3, z: 4 }, 200);
  expect(Math.hypot(diag.x, diag.z)).toBeCloseTo(3.6);
  for (let i = 0; i < 60; i++) expect(receiver.accept({ x: -5, z: 0 }, 200).x).toBe(diag.x);
  expect(receiver.accept({ x: diag.x, z: 200 }, 1e8).z - diag.z).toBeCloseTo(6);
  expect(() => receiver.accept({ x: 0, z: 0 }, 10)).toThrow(RangeError);
  expect(() => receiver.accept({ x: Infinity, z: 0 }, 1e9)).toThrow(RangeError);
});
it('resumes at the last accepted location with a fresh sequence and no stored movement', () => {
  const receiver = createBayAuthority({ x: -7, z: 3 });
  expect(receiver.accept({ x: 40, z: 3 }, 1e7)).toEqual({
    x: -7,
    z: 3,
    limited: true,
    sequence: 1,
    resumed: true,
  });
  expect(receiver.accept({ x: -4, z: 3 }, 1e7 + 100)).toEqual({
    x: -4,
    z: 3,
    limited: false,
    sequence: 2,
    resumed: false,
  });
});
it.each([0, 320, 1200])('corrects a jump and reconnects in the crossing example at %i ms', (lag) => {
  const crossing = createCrossing();
  crossing.lag(lag);
  const advance = (n: number) => {
    for (let i = 0; i < n; i++) crossing.tick();
  };
  advance(250);
  const before = crossing.read();
  expect(before.corrections).toBe(0);
  crossing.jump();
  expect(Math.abs(crossing.read().x - before.x)).toBe(24);
  advance(430);
  const after = crossing.read();
  expect(after.corrections).toBeGreaterThan(before.corrections);
  expect(after.pending).toBeLessThanOrEqual(14);
  crossing.drop();
  advance(160);
  expect(crossing.read()).toMatchObject({ offline: true, pending: 0, accepted: after.accepted });
  advance(450);
  expect(crossing.read().resumes).toBe(1);
  expect(crossing.read().offline).toBe(false);
});

it('accepts only ordered local receipts after the relay snapshot and clears them on disconnect', () => {
  let socket: FakeSocket;
  class FakeSocket extends EventTarget {
    bufferedAmount = 0;
    readyState = 1;
    id = '';
    constructor() {
      super();
      socket = this;
    }
    close() {}
    send(text: string) {
      this.id = JSON.parse(text).id;
    }
    receive(data: unknown) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
    }
  }
  vi.stubGlobal('WebSocket', FakeSocket);
  const session = createBaySession('quay', 'ws://localhost/');
  try {
    socket!.dispatchEvent(new Event('open'));
    const frame = {
      v: 1,
      room: 'quay',
      type: 'authority',
      id: socket!.id,
      x: 4,
      z: 3,
      limited: true,
      resumed: false,
      sequence: 2,
    };
    socket!.receive(frame);
    expect(session.authority).toBeNull();
    socket!.receive({ v: 1, room: 'quay', type: 'snapshot', open: false });
    socket!.receive(frame);
    expect(session.authority).toMatchObject({ x: 4, z: 3, limited: true, sequence: 2 });
    for (const invalid of [
      { sequence: 1 },
      { room: 'other' },
      { id: 'peer' },
      { x: -1300 },
      { sequence: 3.5 },
      { limited: 'yes' },
      { resumed: 0 },
    ]) {
      socket!.receive({ ...frame, x: 1, sequence: 3, ...invalid });
      expect(session.authority?.sequence).toBe(2);
      expect(session.authority?.x).toBe(4);
    }
    expect(session.players).toHaveLength(0);
    socket!.dispatchEvent(new Event('close'));
    expect(session.authority).toBeNull();
  } finally {
    session.dispose();
    vi.unstubAllGlobals();
  }
});
