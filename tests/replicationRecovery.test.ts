import { describe, expect, it } from 'vitest';
import { SceneReplicator, SceneDeltaReplica, encodeAck, byteLength } from '../src/experimental/replication';
import { runReplicationTrial } from '../src/experimental/replicationTrial';
import { box, encodeScene, type SceneDocument } from '../src/experimental/scene';

function fixture(): SceneDocument {
  return { version: 1, nodes: Array.from({ length: 10 }, (_, i) => box('prop-' + i)) };
}
describe('Acknowledged scene recovery', () => {
  it('reconstructs newer targets from the exact retained scene without retaining incidental additions', () => {
    const sender = new SceneReplicator();
    const receiver = new SceneDeltaReplica('default', { maxHistory: 2 });
    const doc = fixture();
    const initial = receiver.receive(sender.buildPacket('pilot', 0, doc).payload);
    sender.ack('pilot', initial.ack!);
    doc.nodes.push(box('temporary'));
    const transient = sender.buildPacket('pilot', 1, doc);
    expect(receiver.receive(transient.payload).applied).toBe(true);
    doc.nodes.pop();
    doc.nodes.shift();
    const next = sender.buildPacket('pilot', 2, doc);
    expect(next.baseTick).toBe(0);
    expect(receiver.receive(next.payload).applied).toBe(true);
    expect(receiver.read()).toEqual(doc);
    expect(receiver.metrics).toMatchObject({ rebased: 1, gapsDetected: 0, retainedSnapshots: 2 });
    expect(receiver.receive(transient.payload).reason).toBe('stale');
    const missing = sender.buildPacket('pilot', 3, doc);
    const r = receiver.receive(missing.payload);
    expect(r.reason).toBe('base_mismatch');
    expect(receiver.currentTick).toBe(2);
    expect(sender.ack('pilot', r.ack!)).toBe(true);
    const resync = sender.buildPacket('pilot', 4, doc);
    expect(resync.kind).toBe('baseline');
    expect(receiver.receive(resync.payload).applied).toBe(true);
    expect(receiver.metrics).toMatchObject({ resyncCount: 1, gapsDetected: 1 });
    expect(receiver.metrics.retainedSceneBytes).toBe(2 * byteLength(encodeScene(doc)));
  });
  it('handles a fresh receiver and rejects a delayed ack that could cancel the reset', () => {
    const server = new SceneReplicator({ session: 'pier' });
    const first = new SceneDeltaReplica('pier');
    const doc = fixture();
    server.ack('a', first.receive(server.buildPacket('a', 0, doc).payload).ack!);
    const pending = first.receive(server.buildPacket('a', 1, doc).payload);
    const restarted = new SceneDeltaReplica('pier');
    const gap = restarted.receive(server.buildPacket('a', 2, doc).payload);
    expect(gap.reason).toBe('no_baseline');
    expect(server.ack('a', gap.ack!)).toBe(true);
    expect(server.ack('a', pending.ack!)).toBe(false);
    const fresh = server.buildPacket('a', 3, doc);
    expect(fresh.kind).toBe('baseline');
    expect(server.ack('a', restarted.receive(fresh.payload).ack!)).toBe(true);
    expect(server.buildPacket('a', 4, doc).kind).toBe('delta');
    expect(
      server.ack('a', encodeAck({ protocol: 1, kind: 'ack', session: 'pier', tick: 99, needsBaseline: true })),
    ).toBe(false);
    expect(server.clientStats('a')).toMatchObject({ ackedTick: 3, needsBaseline: false });
  });
  it('bounds frame sizes in UTF-8 and leaves slots available after a failed first send', () => {
    const server = new SceneReplicator({ session: '⛵', maxClients: 1, maxAckBytes: 100 });
    expect(() => server.buildPacket('bad', 0, '{}')).toThrow();
    expect(server.metrics.activeClients).toBe(0);
    const packet = server.buildPacket('a', 0, fixture());
    const receiver = new SceneDeltaReplica('⛵', { maxPacketBytes: packet.payload.length });
    expect(receiver.receive(packet.payload).reason).toBe('invalid');
    expect(receiver.metrics.retainedSnapshots).toBe(0);
    const ack = new SceneDeltaReplica('⛵').receive(packet.payload).ack!;
    expect(server.ack('a', ack + ' '.repeat(100))).toBe(false);
    expect(server.ack('a', ack)).toBe(true);
    expect(() => new SceneDeltaReplica(undefined, { maxHistory: 0 })).toThrow();
    expect(() => new SceneReplicator({ maxAckBytes: -1 })).toThrow();
    expect(() => new SceneDeltaReplica(undefined, { maxPacketBytes: Infinity })).toThrow();
  });
  it('recovers through a valid newer delta even if an older base is unavailable', () => {
    const s = new SceneReplicator();
    const r = new SceneDeltaReplica('default', { maxHistory: 1 });
    const doc = fixture();
    s.ack('p', r.receive(s.buildPacket('p', 0, doc).payload).ack!);
    const first = r.receive(s.buildPacket('p', 1, doc).payload);
    expect(r.receive(s.buildPacket('p', 2, doc).payload).reason).toBe('base_mismatch');
    s.ack('p', first.ack!);
    expect(r.receive(s.buildPacket('p', 3, doc).payload).applied).toBe(true);
    expect(r.metrics.resyncCount).toBe(1);
    expect(JSON.parse(r.createAck()!)).not.toHaveProperty('needsBaseline');
  });
});

describe('Two-client link trial', () => {
  it('uses fewer bytes and detects fewer gaps on the same seeded impairment trace', () => {
    const run = runReplicationTrial();
    const strict = runReplicationTrial({ replicaHistory: 1 });
    expect(run).toEqual(runReplicationTrial());
    expect(run.converged && strict.converged).toBe(true);
    expect(run.bytes).toBeLessThan(strict.bytes);
    expect(run.gaps).toBeLessThan(strict.gaps);
    expect(run.rebased).toBeGreaterThan(0);
    expect(run.ackDrops).toBeGreaterThan(0);
    expect(run.dropped).toBeGreaterThan(run.outageDrops);
    expect(run.reordered).toBeGreaterThan(0);
    expect(run.duplicates).toBeGreaterThan(0);
    expect(run.p95RttMs).toBeGreaterThan(0);
    expect(run.recoveryMs).toBeLessThanOrEqual(135);
    expect(run.maxRetainedSnapshots).toBeLessThanOrEqual(2 * (12 + 8));
  });
  it.each([0, 1])('converges through the reliable tail at loss %s without a forced reset', (loss) => {
    const run = runReplicationTrial({ seed: 0, loss, latencyMs: 0, jitterMs: 0, duplicate: 0 });
    expect(run.converged).toBe(true);
    expect(run.recoveryMs).toBe(0);
    expect(run.p95RttMs).toBe(0);
    expect(run.stale).toBeGreaterThanOrEqual(2);
  });
  it('drains delayed ACKs before retrying a final pipelined miss', () => {
    const run = runReplicationTrial({
      seed: 3,
      maxHistory: 8,
      replicaHistory: 1,
      latencyMs: 85,
      jitterMs: 40,
      loss: 0.2,
    });
    expect(run.converged).toBe(true);
    expect(run.recoveryRounds).toBeGreaterThan(0);
  });

  it('rejects unbounded or non-finite trial parameters', () => {
    expect(() => runReplicationTrial({ latencyMs: Infinity })).toThrow();
    expect(() => runReplicationTrial({ loss: -1 })).toThrow();
    expect(() => runReplicationTrial({ seed: 1.5 })).toThrow();
    expect(() => runReplicationTrial({ replicaHistory: 257 })).toThrow();
  });
});
