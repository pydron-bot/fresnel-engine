# Networking Prototype (Tracks 06 & 14)

TETHER has servers of its own: [Quick play](tether-quick.md) for pairs, and a [shared server](tether-frontier.md#the-shared-server-in-testing) with snapshots, prediction and lag compensation that is still in testing.

`src/experimental/replication.ts` adds transport-independent, bounded, acknowledged scene delta replication on top of the existing `SceneDocument` validator (`src/experimental/scene.ts`) and spatial `PropCells` interest sets (`src/experimental/propCells.ts`).

Use the preview entry point `fresnel-engine/experimental` in a built package.

To replicate a game's own components, with prediction and lag compensation, see [Replication](replication.md). What follows is about whole scene documents.

## Key primitives

- `REPLICATION_PROTOCOL_VERSION` (`1`) — versioned independently from `SceneDocument.version` (`1`).
- `SceneReplicator` — authoritative sender that retains a bounded per-client snapshot history (`maxHistory`), caps tracked sessions (`maxClients`), diffs against each client's acknowledged baseline, and falls back to a full baseline when:
  - the client is new or explicitly requests resync (`needsBaseline: true`),
  - the acknowledged tick was evicted from `maxHistory`,
  - the serialized delta exceeds `maxDeltaBytes` (when `> 0`), or
  - `fallbackToBaselineWhenLarger` is enabled (default) and the delta is at least as large as a baseline.
- `SceneDeltaReplica` — validated atomic receiver that checks protocol version, session ID, monotonic tick, `baseTick` continuity, and full `SceneDocument` validity (`decodeScene` / `encodeScene`) before committing state.
- `computeDelta`, `applyDelta`, `parsePacket`, `encodePacket`, `parseAck`, `encodeAck`, `byteLength` — pure protocol and measurement helpers.

## Usage example

```ts
import { PropCells } from 'fresnel-engine/experimental';
import { SceneDeltaReplica, SceneReplicator } from 'fresnel-engine/experimental';
import { box, type SceneDocument } from 'fresnel-engine/experimental';

const doc: SceneDocument = {
  version: 1,
  spawn: [0, 0],
  nodes: [
    box('root'),
    { ...box('pine_a'), prop: 'pine', position: [1, 0, 1] },
    { ...box('pine_b'), prop: 'pine', position: [-2, 0, 1] },
  ],
};

const cells = new PropCells(doc, 6);
const authority = new SceneReplicator({ session: 'match-1', maxHistory: 8, maxClients: 32 });
const client = new SceneDeltaReplica('match-1');

// Tick 0: initial baseline for the client's visible PropCells interest set.
const interest = new Set(['0,0']);
const p0 = authority.buildForPropCells('c1', 0, cells, interest);
const r0 = client.receive(p0.payload);
if (r0.ack) authority.ack('c1', r0.ack);

// Tick 1: compact delta after hiding a streamed prop.
cells.setHidden('pine_a', true);
const p1 = authority.buildForPropCells('c1', 1, cells, interest);
const r1 = client.receive(p1.payload);
if (r1.ack) authority.ack('c1', r1.ack);

// Inspect serialized wire bytes and resync telemetry.
console.log(authority.metrics);
console.log(client.metrics);
```

## Recovery and validation semantics

- **Atomic application**: Every baseline is decoded with `decodeScene`, and every delta is applied to a clone and re-validated via `encodeScene` / `decodeScene` (catching duplicate IDs, cycles, orphan parents, bad transforms, invalid materials, and metadata errors). On failure, `client.read()` and `client.currentTick` are unchanged. An unusable scene or missing base requests a fresh baseline when a session is known. Malformed envelopes and wrong-session frames preserve the existing acknowledgement state.
- **Order preservation**: When node order changes beyond remove-then-append, deltas carry an explicit `order` permutation validated against the resulting ID set.
- **Lost deltas & stale packets**: The receiver applies a newer delta to the exact retained `baseTick` scene. It keeps eight validated scenes by default. An unavailable base triggers `base_mismatch` or `no_baseline`, records `gapsDetected`, and requests a baseline. Packets with `tick <= currentTick` are dropped as `stale` and cannot resurrect removed entities.
- **Forged or stale acks**: `SceneReplicator.ack()` ignores unknown clients, wrong sessions, unknown/evicted ticks, and regressive acks.

## Verification

Use [the two-client trial](replication-trials.md) to measure traffic, latency, recovery and retained scene data with seeded loss and a separate loopback relay.

```bash
npm test -- tests/replication.test.ts tests/interest.test.ts
```

## Limitations

- JSON wire encoding only; no binary packing, quantization, or compression yet.
- Only static leaf props without colliders, gravity, or children are culled by `PropCells`.
- No interpolation buffer, client-side prediction, rollback, or real network transport (WebSocket/WebRTC/WebTransport).
- Deltas send full `SceneNode` objects for modified entities rather than per-field patches.
- `SceneReplicator` stores per-client snapshot copies in memory bounded by `maxHistory * maxClients`.
