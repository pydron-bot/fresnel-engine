import { describe, expect, test } from 'vitest';
import { PropCells } from '../src/experimental/propCells';
import {
  REPLICATION_PROTOCOL_VERSION,
  SceneDeltaReplica,
  SceneReplicator,
  applyDelta,
  byteLength,
  computeDelta,
  encodeAck,
  encodePacket,
  type SceneDeltaMessage,
} from '../src/experimental/replication';
import { box, encodeScene, type SceneDocument } from '../src/experimental/scene';

function makeRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function worldFixture(propCount = 24): SceneDocument {
  const nodes = [
    box('root'),
    { ...box('child'), parent: 'root', prop: 'rock' as const },
    ...Array.from({ length: propCount }, (_, i) => ({
      ...box(`prop_${i}`),
      prop: (i % 2 === 0 ? 'pine' : 'rock') as 'pine' | 'rock',
      position: [i % 2 === 0 ? (i % 6) + 0.5 : -((i % 6) + 0.5), 0, Math.floor(i / 6) * 2] as [number, number, number],
    })),
  ];
  return { version: 1, spawn: [0, 0], nodes };
}

describe('SceneReplicator and SceneDeltaReplica', () => {
  test('delivers baseline then compact deltas preserving exact node order and metadata', () => {
    const doc = worldFixture(30);
    const server = new SceneReplicator({ session: 's1', maxHistory: 8 });
    const client = new SceneDeltaReplica('s1');

    const p0 = server.buildPacket('c1', 0, doc);
    expect(p0.kind).toBe('baseline');
    const r0 = client.receive(p0.payload);
    expect(r0).toMatchObject({ applied: true, kind: 'baseline', tick: 0 });
    expect(encodeScene(client.read())).toBe(encodeScene(doc));
    expect(server.ack('c1', r0.ack!)).toBe(true);

    // Mutate one node, insert a new node in the middle, and change spawn metadata.
    const next: SceneDocument = structuredClone(doc);
    next.spawn = [2, -3];
    next.nodes[2].position = [9, 0, 1];
    next.nodes.splice(3, 0, { ...box('inserted'), prop: 'rock' });

    const p1 = server.buildPacket('c1', 1, next);
    expect(p1.kind).toBe('delta');
    expect(p1.bytes).toBeLessThan(p0.bytes);
    const r1 = client.receive(p1.payload);
    expect(r1).toMatchObject({ applied: true, kind: 'delta', tick: 1 });
    expect(encodeScene(client.read())).toBe(encodeScene(next));
    expect(server.ack('c1', r1.ack!)).toBe(true);

    // Removing spawn metadata via null patch and verifying exact match.
    const noSpawn: SceneDocument = structuredClone(next);
    delete noSpawn.spawn;
    const p2 = server.buildPacket('c1', 2, noSpawn);
    expect(p2.kind).toBe('delta');
    const r2 = client.receive(p2.payload);
    expect(r2).toMatchObject({ applied: true, kind: 'delta', tick: 2 });
    expect(encodeScene(client.read())).toBe(encodeScene(noSpawn));
    expect(client.read().spawn).toBeUndefined();

    // No-op delta stays valid and tiny.
    expect(server.ack('c1', r2.ack!)).toBe(true);
    const p3 = server.buildPacket('c1', 3, noSpawn);
    expect(p3.kind).toBe('delta');
    expect(p3.bytes).toBeLessThan(120);
    expect(client.receive(p3.payload)).toMatchObject({ applied: true, kind: 'delta', tick: 3 });

    expect(server.metrics.bytesSent).toBe(server.metrics.baselineBytesSent + server.metrics.deltaBytesSent);
    expect(server.metrics.packetsSent).toBe(server.metrics.baselinesSent + server.metrics.deltasSent);
    expect(client.metrics.bytesReceived).toBe(server.metrics.bytesSent);
  });

  test('detects lost delta, requests baseline, and recovers with resync metrics', () => {
    const doc = worldFixture(12);
    const server = new SceneReplicator({ session: 'loss', maxHistory: 8 });
    const client = new SceneDeltaReplica('loss');

    const p0 = server.buildPacket('c1', 0, doc);
    const r0 = client.receive(p0.payload);
    expect(server.ack('c1', r0.ack!)).toBe(true);

    // Packet 1 is applied on the server history and acked later — simulate client missing p1.
    const v1 = structuredClone(doc);
    v1.nodes[2].position = [3, 0, 0];
    server.buildPacket('c1', 1, v1);

    // Fake client ack of 1? No: simulate server sending delta against acked 0 at tick 2 after losing tick 1?
    // Real gap: client acked 0, server sent p1 (base 0) which is LOST, then client receives delta whose baseTick is 1.
    const fakeAck1 = encodeAck({ protocol: REPLICATION_PROTOCOL_VERSION, kind: 'ack', session: 'loss', tick: 1 });
    expect(server.ack('c1', fakeAck1)).toBe(true);
    const v2 = structuredClone(v1);
    v2.nodes[2].position = [5, 0, 0];
    const p2 = server.buildPacket('c1', 2, v2);
    expect(p2.kind).toBe('delta');
    expect(p2.baseTick).toBe(1);

    const r2 = client.receive(p2.payload);
    expect(r2).toMatchObject({ applied: false, reason: 'base_mismatch', tick: 0 });
    expect(client.read().nodes[2].position).toEqual(doc.nodes[2].position);
    expect(server.ack('c1', r2.ack!)).toBe(true);
    expect(server.clientStats('c1')?.needsBaseline).toBe(true);

    const p3 = server.buildPacket('c1', 3, v2);
    expect(p3.kind).toBe('baseline');
    const r3 = client.receive(p3.payload);
    expect(r3).toMatchObject({ applied: true, kind: 'baseline', tick: 3 });
    expect(encodeScene(client.read())).toBe(encodeScene(v2));

    expect(client.metrics.gapsDetected).toBe(1);
    expect(client.metrics.resyncCount).toBe(1);
    expect(client.metrics.lastResyncTicks).toBe(3);
    expect(server.metrics.resyncsTriggered).toBe(1);
  });

  test('bounds history and automatically falls back to baseline after eviction', () => {
    const doc = worldFixture(10);
    const server = new SceneReplicator({ session: 'evict', maxHistory: 3, maxClients: 2 });
    const client = new SceneDeltaReplica('evict');

    const p0 = server.buildPacket('c1', 0, doc);
    expect(server.ack('c1', client.receive(p0.payload).ack!)).toBe(true);

    // Advance beyond maxHistory without any new acks so tick 0 is evicted.
    for (let tick = 1; tick <= 3; tick++) {
      const p = server.buildPacket('c1', tick, doc);
      expect(p.kind).toBe('delta');
      expect(server.clientStats('c1')?.historySize).toBeLessThanOrEqual(3);
    }
    expect(server.metrics.retainedSnapshots).toBe(3);

    const p4 = server.buildPacket('c1', 4, doc);
    expect(p4.kind).toBe('baseline');
    expect(server.metrics.resyncsTriggered).toBe(1);
    expect(client.receive(p4.payload)).toMatchObject({ applied: true, kind: 'baseline', tick: 4 });

    // Client capacity is bounded and freed by removeClient.
    server.buildPacket('c2', 0, doc);
    expect(() => server.buildPacket('c3', 0, doc)).toThrow('Client limit reached');
    server.removeClient('c2');
    expect(server.clientStats('c2')).toBeNull();
    expect(server.buildPacket('c3', 0, doc).kind).toBe('baseline');
    expect(() => server.buildPacket('c1', 4, doc)).toThrow(RangeError);
  });

  test('falls back to baseline when delta exceeds maxDeltaBytes', () => {
    const doc = worldFixture(8);
    const server = new SceneReplicator({ session: 'cap', maxDeltaBytes: 10 });
    const client = new SceneDeltaReplica('cap');

    const p0 = server.buildPacket('c1', 0, doc);
    expect(server.ack('c1', client.receive(p0.payload).ack!)).toBe(true);

    const next = structuredClone(doc);
    next.nodes[2].position = [4, 0, 0];
    const p1 = server.buildPacket('c1', 1, next);
    expect(p1.kind).toBe('baseline');
    expect(server.metrics.resyncsTriggered).toBe(1);
  });

  test('rejects invalid, wrong-session, stale, and cycle-forming packets atomically', () => {
    const doc = worldFixture(6);
    const server = new SceneReplicator({ session: 'valid', maxHistory: 4 });
    const client = new SceneDeltaReplica('valid');

    const p0 = server.buildPacket('c1', 0, doc);
    const r0 = client.receive(p0.payload);
    expect(r0.applied).toBe(true);
    expect(server.ack('c1', r0.ack!)).toBe(true);
    const snapshot = encodeScene(client.read());

    // Malformed JSON and bad protocol version.
    expect(client.receive('{not json').reason).toBe('invalid');
    expect(client.receive(JSON.stringify({ protocol: 99, kind: 'baseline', session: 'valid', tick: 1, scene: snapshot })).reason).toBe('invalid');

    // Wrong session.
    const wrongSession = encodePacket({ protocol: 1, kind: 'baseline', session: 'other', tick: 1, scene: snapshot });
    expect(client.receive(wrongSession).reason).toBe('session_mismatch');

    // Corrupt baseline.
    const badBaseline = encodePacket({ protocol: 1, kind: 'baseline', session: 'valid', tick: 1, scene: '{"version":2,"nodes":[]}' });
    expect(client.receive(badBaseline).reason).toBe('invalid');

    // Delta that introduces a parent cycle.
    const cycleDelta: SceneDeltaMessage = {
      protocol: 1,
      kind: 'delta',
      session: 'valid',
      tick: 1,
      baseTick: 0,
      upsert: [{ ...box('root'), parent: 'child' }],
      remove: [],
    };
    expect(client.receive(encodePacket(cycleDelta)).reason).toBe('invalid');

    // Delta removing an unknown node.
    const missingRemove: SceneDeltaMessage = {
      protocol: 1,
      kind: 'delta',
      session: 'valid',
      tick: 1,
      baseTick: 0,
      upsert: [],
      remove: ['does-not-exist'],
    };
    expect(client.receive(encodePacket(missingRemove)).reason).toBe('invalid');

    // Conflicting upsert/remove IDs.
    const conflictDelta: SceneDeltaMessage = {
      protocol: 1,
      kind: 'delta',
      session: 'valid',
      tick: 1,
      baseTick: 0,
      upsert: [box('prop_0')],
      remove: ['prop_0'],
    };
    expect(client.receive(encodePacket(conflictDelta)).reason).toBe('invalid');

    // Live state and tick remain completely untouched.
    expect(client.currentTick).toBe(0);
    expect(encodeScene(client.read())).toBe(snapshot);

    // Pure applyDelta rejects invalid order permutation without mutating base.
    const delta = computeDelta('valid', 0, 1, doc, doc);
    delta.order = ['root'];
    expect(() => applyDelta(doc, delta)).toThrow();
    expect(encodeScene(doc)).toBe(snapshot);

    // Server rejects forged/wrong-session/stale acks.
    expect(server.ack('unknown', r0.ack!)).toBe(false);
    expect(
      server.ack('c1', encodeAck({ protocol: 1, kind: 'ack', session: 'wrong', tick: 0 })),
    ).toBe(false);
    expect(
      server.ack('c1', encodeAck({ protocol: 1, kind: 'ack', session: 'valid', tick: 999 })),
    ).toBe(false);
  });

  test('adversarial seeded transport converges two clients with PropCells interest and blocks resurrection', () => {
    function runScenario(seed: number) {
      const cells = new PropCells(worldFixture(24), 6);
      const authority = new SceneReplicator({ session: `sim-${seed}`, maxHistory: 8 });
      const clients = [new SceneDeltaReplica(`sim-${seed}`), new SceneDeltaReplica(`sim-${seed}`)];
      const rng = makeRng(seed);

      const packetQueue: Array<{ due: number; clientIndex: number; payload: string }> = [];
      const ackQueue: Array<{ due: number; clientIndex: number; payload: string }> = [];
      let packetDrops = 0;
      let packetDuplicates = 0;
      let ackDrops = 0;
      let fullSnapshotBytes = 0;

      const interest = (i: number, tick: number) => {
        if (i === 0) return new Set(tick < 20 ? ['0,0'] : ['-1,0']);
        return new Set(tick < 15 ? ['-1,0'] : ['0,0', '0,1']);
      };

      const totalTicks = 40;
      for (let tick = 0; tick < totalTicks; tick++) {
        if (tick === 12) cells.setHidden('prop_0', true);
        if (tick === 24) cells.setHidden('prop_1', true);
        if (tick === 30) cells.setHidden('prop_0', false);

        clients.forEach((_, i) => {
          // Late join for client 1.
          if (i === 1 && tick < 6) return;
          const set = interest(i, tick);
          const visibleRaw = cells.visibleScene(set);
          fullSnapshotBytes += byteLength(visibleRaw);

          const built = authority.buildForPropCells(`c${i}`, tick, cells, set);
          if (rng() < 0.25) {
            packetDrops++;
            return;
          }
          const delay = Math.floor(rng() * 5);
          packetQueue.push({ due: tick + delay, clientIndex: i, payload: built.payload });
          if (rng() < 0.35) {
            packetDuplicates++;
            packetQueue.push({ due: tick + delay + 1 + Math.floor(rng() * 6), clientIndex: i, payload: built.payload });
          }
        });

        // Deliver due packets in adversarial reversed order.
        for (let j = packetQueue.length - 1; j >= 0; j--) {
          if (packetQueue[j].due <= tick) {
            const msg = packetQueue.splice(j, 1)[0];
            const res = clients[msg.clientIndex].receive(msg.payload);
            if (res.ack) {
              if (rng() < 0.2) {
                ackDrops++;
              } else {
                ackQueue.push({ due: tick + Math.floor(rng() * 4), clientIndex: msg.clientIndex, payload: res.ack });
              }
            }
          }
        }

        // Deliver due acks.
        for (let j = ackQueue.length - 1; j >= 0; j--) {
          if (ackQueue[j].due <= tick) {
            const msg = ackQueue.splice(j, 1)[0];
            authority.ack(`c${msg.clientIndex}`, msg.payload);
          }
        }
      }

      // Reliable resync round to prove convergence.
      const finalTick = totalTicks;
      clients.forEach((client, i) => {
        const set = interest(i, finalTick);
        // Send a fresh packet and allow one baseline recovery round if the client asks.
        let pkt = authority.buildForPropCells(`c${i}`, finalTick, cells, set);
        let res = client.receive(pkt.payload);
        if (res.ack) authority.ack(`c${i}`, res.ack);
        if (!res.applied) {
          pkt = authority.buildForPropCells(`c${i}`, finalTick + 1, cells, set);
          res = client.receive(pkt.payload);
          expect(res.applied).toBe(true);
          if (res.ack) authority.ack(`c${i}`, res.ack);
        }
        expect(encodeScene(client.read())).toBe(cells.visibleScene(set));
      });

      // Every remaining old packet must be rejected as stale and must not resurrect removed props.
      const snapshotsBeforeStale = clients.map((c) => encodeScene(c.read()));
      for (const old of packetQueue) {
        const res = clients[old.clientIndex].receive(old.payload);
        expect(res.applied).toBe(false);
        expect(res.reason).toBe('stale');
      }
      clients.forEach((c, i) => {
        expect(encodeScene(c.read())).toBe(snapshotsBeforeStale[i]);
        // prop_1 was hidden at tick 24 and must stay absent for both clients.
        expect(c.read().nodes.some((n) => n.id === 'prop_1')).toBe(false);
      });

      return {
        packetDrops,
        packetDuplicates,
        ackDrops,
        fullSnapshotBytes,
        server: authority.metrics,
        clients: clients.map((c) => c.metrics),
      };
    }

    const first = runScenario(42);
    const second = runScenario(42);
    expect(first).toEqual(second);

    expect(first.packetDrops).toBeGreaterThan(0);
    expect(first.packetDuplicates).toBeGreaterThan(0);
    expect(first.ackDrops).toBeGreaterThan(0);
    expect(first.server.deltasSent).toBeGreaterThan(0);
    expect(first.server.baselinesSent).toBeGreaterThan(2);
    expect(first.server.resyncsTriggered).toBeGreaterThan(0);
    expect(first.server.bytesSent).toBe(first.server.baselineBytesSent + first.server.deltaBytesSent);
    expect(first.server.bytesSent).toBeLessThan(first.fullSnapshotBytes);
    expect(first.server.retainedSnapshots).toBeLessThanOrEqual(16);
  });
});
