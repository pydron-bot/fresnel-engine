# Project 14 · Replication under loss

Open [Relay Lab](https://deeek.org/fresnel-engine/sync-lab/index.html#trial) and select **12% loss**, **20% loss · long delay** or the blackout. The lab runs two scene replicas locally using virtual time. The upper movement demonstration has separate controls. These trials do not send your scene or connect to a public server.

## Reproduce

Use Node 24 and the repository development dependencies.

```sh
npm run test:replication
npm run test:relay
npm test -- tests/replication.test.ts tests/replicationRecovery.test.ts tests/interest.test.ts tests/baySession.test.ts tests/bayAuthority.test.ts
```

The first command prints four deterministic reports and starts a constrained Bay relay and a test proxy on ephemeral loopback ports. The second checks the other socket scenarios, including persistence across a restart. The tests fail if a recovered scene differs from the authority, a stale update revives a removed object, or the retained history exceeds the configured bound.

## What changes with latency

At 20 updates per second a sender may publish several changes while waiting for an acknowledgement. Those changes can refer to the same base tick. Applying every patch to the most recent scene would preserve objects that existed only in an intermediate update. Rejecting every patch based on an older tick makes the server resend full scenes.

[SceneDeltaReplica](../../src/experimental/replication.ts) remembers eight validated scenes by default. It reconstructs each newer target from the exact acknowledged scene in the packet. A missing base requests a fresh baseline. A stale target never replaces current state. An explicit reset from a restarted client prevents pre-reset acknowledgements from cancelling recovery. The authority keeps a separate history per client and releases it with `removeClient`.

```ts
import { SceneDeltaReplica, SceneReplicator, runReplicationTrial } from 'fresnel-engine/experimental';

const authority = new SceneReplicator({
  session: 'quay', maxClients: 2, maxHistory: 12, maxAckBytes: 256,
});
const receiver = new SceneDeltaReplica('quay', { maxHistory: 8, maxPacketBytes: 65536 });

const report = runReplicationTrial({
  seed: 42, latencyMs: 85, jitterMs: 50, loss: 0.12, duplicate: 0.08,
  maxHistory: 12, replicaHistory: 8,
});
console.log(report.converged, report.bytesPerTick, report.recoveryMs);
```

The trial constructs its own scene and endpoints. See [packet exchange](networking.md) for connecting the sender and receiver above. Set byte limits to fit your largest valid baseline and acknowledgement. Both limits default to zero, which disables that limit. An oversized message is rejected before JSON parsing. Large scenes still need transport-level limits or smaller interest sets.

## Trial design and results

The [fixture](../../src/experimental/replicationTrial.ts) moves a boat past two groups of 12 props. The second client joins on tick 8. A temporary pier appears at tick 16. The clients swap interest sets at tick 30. During a 1.3-second outage beginning at tick 52, the authority removes the pier and hides a dock prop. Traffic resumes at tick 78 with delay and jitter still active. The trial checks each committed scene against that client's expected JSON, drains outstanding acknowledgements and replays an old packet after recovery.

Each direction uses independent random draws from the seeded sequence. Delay is uniform around the configured one-way latency, rounded to milliseconds and clipped at zero. Loss and duplication stop during the reliable recovery phase. In-flight packets keep their scheduled delivery times. If a final pipelined packet still misses its base, the trial allows up to two additional serial sends, including their delay and bytes in the report.

| Run | Scene bytes/tick | ACK bytes total | 95th percentile RTT | Both recovered | Peak retained bytes | Baselines / deltas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Seed 42, 12% loss, one scene retained | 3,582 | 6,369 | 253 ms | 126 ms | 59,769 | 107 / 53 |
| Seed 42, 12% loss, eight scenes | 1,876 | 5,445 | 229 ms | 126 ms | 91,948 | 46 / 114 |
| Seed 2026, 20% loss, eight scenes | 2,490 | 5,555 | 398 ms | 255 ms | 91,955 | 66 / 100 |
| Seed 42, total blackout until recovery | 4,882 | 648 | 195 ms | 115 ms | 72,048 | 156 / 4 |

Seed 42 uses 85 ± 50 ms one way and 8% duplication. Seed 2026 uses 180 ± 120 ms and 15% duplication. The default run lost 71 messages including seven acknowledgements, had eight duplicates and rebuilt 73 updates from retained scenes. Scene payloads fell 47.6% against the single-scene run. The peak retained scene data grew by 32,179 bytes. The table describes this fixture only.

- **Bytes per tick** counts the authority's UTF-8 payloads for both clients, including dropped sends. `ackBytes` counts replies separately. `bytesPerSecond` includes both directions. Injected duplicate copies, transport framing and TLS are excluded.
- **RTT** measures publication to the first accepted positive acknowledgement for each acknowledged tick. The percentile uses the nearest rank. A missing sample yields `null`.
- **Recovery** measures time from link restoration until both clients have applied a post-outage scene. Final convergence additionally requires the latest tick, exact visible state and rejection of the stale replay. A missing recovery yields `null`.
- **Peak retained bytes** sums the encoded sizes of the snapshots in both sender and receiver histories. It excludes runtime object overhead, pending messages and the test oracle. The default bound is 40 snapshots across both sides.

## Bay loopback proof

The [socket check](../../scripts/bay-recovery-test.mjs) tests Bay's separate presence and gate protocol. A local proxy delays messages by 13–43 ms, drops the first gate-opening snapshot, replays a stale pose after departure and interrupts a viewer connection. It operates on complete application messages. WebSocket normally preserves reliable order.

An optional per-connection `inputSequence` lets the relay ignore repeated and regressive poses before spending movement credit or handling a gate request. The relay stamps peer poses and departures with its own room revision. The receiver remembers up to 64 peer revisions including recent departures, and clears them on reconnect. Version 1 peers without sequencing remain compatible. The constrained relay echoes the input number for latency measurements. The receiver stores at most 64 pending send times.

Read `session.metrics` for WebSocket payload bytes, stale peer messages dropped, the latest measured round trip and sample count. Round-trip timing includes local scheduling. A missing constrained receipt leaves `rttMs` at `null`. Same-origin tab messages have no WebSocket byte count.

One local run recovered the lost gate snapshot after 5,602 ms and reconnected in 276 ms. These wall-clock results vary. The gate refresh is scheduled every five seconds and checked by the relay maintenance timer, so missing a gate message can take several seconds to repair. The relay still assumes a trusted network and self-declared participant IDs. See [Bay sessions](bay-session.md) and [movement authority](sync22.md).
