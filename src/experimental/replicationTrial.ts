import { PropCells } from './propCells';
import {
  SceneDeltaReplica,
  SceneReplicator,
  byteLength,
  encodePacket,
  REPLICATION_PROTOCOL_VERSION,
} from './replication';
import { box, encodeScene, type SceneDocument } from './scene';

export interface ReplicationTrialOptions {
  /** Unsigned 32-bit seed. */
  seed?: number;
  /** One-way delay in ms, before jitter. */
  latencyMs?: number;
  /** Uniform jitter of +/- this many ms on each leg. */
  jitterMs?: number;
  /** Per-direction packet and acknowledgement loss probability. */
  loss?: number;
  /** Probability of one extra copy, independently delayed. */
  duplicate?: number;
  /** Snapshots retained per peer by the authority. */
  maxHistory?: number;
  /** Validated scenes retained per receiver. Set to 1 for the current-scene-only comparison. */
  replicaHistory?: number;
}

interface Delivery {
  direction: 'update' | 'ack';
  due: number;
  client: number;
  tick: number;
  payload: string;
}

function bounded(n: number, max: number, label: string, integer = false) {
  if (!Number.isFinite(n) || n < 0 || n > max || (integer && !Number.isInteger(n)))
    throw RangeError('Invalid ' + label);
  return n;
}

/**
 * Deterministic in-memory trial. Time advances in virtual milliseconds. Both
 * directions share a seeded impairment model. A reliable recovery phase retains
 * latency, jitter and queued packets. The fixture includes a late join,
 * movement, changes in spatial interest and an object removed during an outage.
 */
export function runReplicationTrial(options: ReplicationTrialOptions = {}) {
  const seed = bounded(options.seed ?? 42, 0xffffffff, 'seed', true);
  const latencyMs = bounded(options.latencyMs ?? 85, 1000, 'latencyMs');
  const jitterMs = bounded(options.jitterMs ?? 50, 1000, 'jitterMs');
  const loss = bounded(options.loss ?? 0.12, 1, 'loss');
  const duplicate = bounded(options.duplicate ?? 0.08, 1, 'duplicate');
  const maxHistory = bounded(options.maxHistory ?? 12, 128, 'maxHistory', true);
  const replicaHistory = bounded(options.replicaHistory ?? 8, 128, 'replicaHistory', true);
  let state = seed;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const session = 'pier';
  const server = new SceneReplicator({ session, maxHistory, maxClients: 2, maxAckBytes: 256 });
  const actor = box('boat');
  const doc: SceneDocument = { version: 1, spawn: [0, 0], nodes: [actor] };
  for (let i = 0; i < 24; i++) {
    const prop = box('dock-' + i);
    prop.prop = i % 2 ? 'rock' : 'pine';
    prop.position = [(i % 2 ? 1 : -1) * ((i % 6) + 1), 0, Math.floor(i / 6)];
    doc.nodes.push(prop);
  }
  const cells = new PropCells(doc, 8);
  const clients = ['north', 'south'].map((id) => ({
    id,
    receiver: new SceneDeltaReplica(session, { maxHistory: replicaHistory, maxPacketBytes: 65536 }),
    expected: new Map<number, string>(),
    recoveredAt: -1,
    lastUpdate: -1,
    lastAck: -1,
    replay: '',
  }));
  const stepMs = 50;
  const outageStart = 52 * stepMs,
    restored = 78 * stepMs;
  let lastTick = 78 + Math.ceil((latencyMs + jitterMs) / stepMs) + 2;
  const queue: Delivery[] = [];
  let dropped = 0,
    ackDrops = 0,
    outageDrops = 0,
    duplicates = 0,
    reordered = 0,
    ackBytes = 0,
    fullBytes = 0;
  let maxRetainedBytes = 0,
    maxRetainedSnapshots = 0;
  const rtts: number[] = [];
  const sentAt: number[] = [];
  let lastArrival = 0;
  const sampleHistory = () => {
    const authority = server.metrics;
    const peers = clients.map((c) => c.receiver.metrics);
    maxRetainedBytes = Math.max(
      maxRetainedBytes,
      peers.reduce((n, m) => n + m.retainedSceneBytes, authority.retainedSceneBytes),
    );
    maxRetainedSnapshots = Math.max(
      maxRetainedSnapshots,
      peers.reduce((n, m) => n + m.retainedSnapshots, authority.retainedSnapshots),
    );
  };
  function send(direction: Delivery['direction'], client: number, tick: number, payload: string, now: number) {
    if (direction === 'ack') ackBytes += byteLength(payload);
    const outage = now >= outageStart && now < restored;
    if (outage || (now < restored && random() < loss)) {
      dropped++;
      if (direction === 'ack') ackDrops++;
      if (outage) outageDrops++;
      return;
    }
    const copy = () =>
      queue.push({
        direction,
        client,
        tick,
        payload,
        due: now + Math.max(0, Math.round(latencyMs + (random() * 2 - 1) * jitterMs)),
      });
    copy();
    if (now < restored && random() < duplicate) {
      duplicates++;
      copy();
    }
  }
  function deliver(until: number) {
    while (queue.length) {
      queue.sort((a, b) => a.due - b.due);
      if (queue[0].due > until) break;
      const { direction, client, tick, payload, due } = queue.shift()!;
      lastArrival = due;
      const c = clients[client];
      if (direction === 'ack') {
        if (tick < c.lastAck) reordered++;
        c.lastAck = Math.max(tick, c.lastAck);
        if (
          server.ack(c.id, payload) &&
          server.clientStats(c.id)?.ackedTick === tick &&
          !server.clientStats(c.id)?.needsBaseline
        )
          rtts.push(due - sentAt[tick]);
      } else {
        if (tick < c.lastUpdate) reordered++;
        c.lastUpdate = Math.max(c.lastUpdate, tick);
        const result = c.receiver.receive(payload);
        if (result.applied) {
          if (encodeScene(c.receiver.read()) !== c.expected.get(tick)) throw Error('Scene drift at tick ' + tick);
          if (c.recoveredAt < 0 && tick * stepMs >= restored) c.recoveredAt = due;
        }
        if (result.ack) send('ack', client, result.tick, result.ack, due);
      }
      sampleHistory();
    }
  }
  function publish(tick: number, time: number) {
    sentAt[tick] = time;
    actor.position[0] = Math.min(tick, 78) / 20;
    if (tick === 16) doc.nodes.push(box('temporary-pier'));
    if (tick === 60) {
      doc.nodes.pop();
      cells.setHidden('dock-0', true);
    }
    clients.forEach((c, i) => {
      if (i === 1 && tick < 8) return;
      const west = tick < 30 ? i === 0 : i === 1;
      const interest = new Set([west ? '-1,0' : '0,0']);
      const scene = cells.visibleScene(interest);
      c.expected.set(tick, scene);
      fullBytes += byteLength(
        encodePacket({ protocol: REPLICATION_PROTOCOL_VERSION, kind: 'baseline', session, tick, scene }),
      );
      const packet = server.buildForPropCells(c.id, tick, cells, interest);
      if (tick === 16) c.replay = packet.payload;
      send('update', i, tick, packet.payload, time);
    });
    sampleHistory();
  }
  for (let tick = 0; tick <= lastTick; tick++) {
    const time = tick * stepMs;
    deliver(time);
    publish(tick, time);
  }
  deliver(Infinity);
  // A one-slot receiver can reject the final pipelined delta even over a
  // reliable link. Give the sender up to two serial attempts after all
  // outstanding ACKs drain. Preserve delay and charge every recovery byte.
  let recoveryRounds = 0;
  while (recoveryRounds < 2 && clients.some((c) => c.receiver.currentTick !== lastTick)) {
    recoveryRounds++;
    const nextTime = Math.max(sentAt[lastTick], lastArrival) + stepMs;
    publish(++lastTick, nextTime);
    deliver(Infinity);
  }
  const converged = clients.every((c) => {
    const snapshot = encodeScene(c.receiver.read());
    // Explicit replay after convergence must neither mutate nor resurrect.
    return (
      c.receiver.currentTick === lastTick &&
      snapshot === c.expected.get(lastTick) &&
      c.receiver.receive(c.replay).reason === 'stale' &&
      encodeScene(c.receiver.read()) === snapshot &&
      !c.receiver.read().nodes.some((node) => node.id === 'temporary-pier' || node.id === 'dock-0')
    );
  });
  const metrics = server.metrics;
  const replicas = clients.map((c) => c.receiver.metrics);
  rtts.sort((a, b) => a - b);
  const ticks = lastTick + 1;
  return {
    seed,
    ticks,
    stepMs,
    converged,
    recoveryRounds,
    bytes: metrics.bytesSent,
    ackBytes,
    fullBytes,
    bytesPerTick: Math.round(metrics.bytesSent / ticks),
    bytesPerSecond: Math.round(((metrics.bytesSent + ackBytes) * 1000) / (sentAt[lastTick] + stepMs)),
    savedPercent: Math.round((1 - metrics.bytesSent / fullBytes) * 1000) / 10,
    p95RttMs: rtts[Math.ceil(0.95 * rtts.length) - 1] ?? null,
    rttSamples: rtts.length,
    recoveryMs: clients.some((c) => c.recoveredAt < 0)
      ? null
      : Math.max(...clients.map((c) => c.recoveredAt)) - restored,
    maxRetainedBytes,
    maxRetainedSnapshots,
    dropped,
    ackDrops,
    outageDrops,
    duplicates,
    reordered,
    stale: replicas.reduce((n, m) => n + m.staleDropped, 0),
    rebased: replicas.reduce((n, m) => n + m.rebased, 0),
    gaps: replicas.reduce((n, m) => n + m.gapsDetected, 0),
    baselines: metrics.baselinesSent,
    deltas: metrics.deltasSent,
  };
}
