# Bay movement authority and reconciliation

[Open Relay Lab](https://deeek.org/fresnel-engine/sync-lab/index.html) on a phone or desktop. The amber boat is the predicted position. The mint boat shows the relay's accepted position on a parallel track. Both ends run locally in one page. No server connection is required.

1. Compare **0 ms** and **800 ms** round-trip delay. The gap reflects motion between the ten updates per second and the time spent in transit.
2. Choose **Jump 24 m**. The relay cuts the displacement to the available movement budget. When the reply returns, the prediction reapplies movement since that packet. Watch **Corrections** and **Last change**.
3. Choose **Drop link**. The prediction continues for 1.8 seconds. The relay marker holds its last position. When the two sides reconnect, the client uses the retained position and a new sequence. **Pause** freezes both timelines and **Reset** restarts the trial.

[The example](../../examples/sync-lab/simulation.ts) uses ordered queues with equal delay in each direction and a 10 ms clock. Changing delay preserves delivery order. This is a controlled demonstration, so the displayed timings do not measure your connection.

## Try two actual clients

Use Node 24 on a trusted machine. Start [the relay](../../scripts/bay-relay.mjs) from the repository root.

```sh
node scripts/bay-relay.mjs --constrain
```

Follow the [local room instructions](bay-session.md) with two Bay clients on localhost, the same room name and `ws://127.0.0.1:8787`. With constraints enabled, the first accepted position is the origin. Walk normally, then move quickly between distant stops. The peer marker travels toward the requested position at a bounded rate. A clipped gate request is rejected even if the corrected position crosses into range. Wait until the marker catches up and request again from within five metres of the pier gate. Omitting `--constrain` keeps the existing trusted presence protocol.

The relay uses its own elapsed time. Each client earns up to 36 metres per second and can save at most 6 metres across packets. Diagonal and axial moves spend the same budget by distance. Repeated packets at the same timestamp cannot add credit. Rejoining with the same ID in the same room restores the last accepted point for up to five seconds, capped by room expiry. At most 32 recent positions are kept per room. Reconnect resets time credit and sequence. Positions are held in memory only. The optional SQLite state persists the gate alone.

## Reuse the movement check

```ts
import { createBayAuthority } from 'fresnel-engine/experimental';

const receiver = createBayAuthority();
receiver.accept({ x: 0, z: 0 }, 1000);
const receipt = receiver.accept({ x: 3, z: 4 }, 1100);
// Requested 5 m. Accepted 3.6 m, with limited true and sequence 2.
const resumed = createBayAuthority(receipt);
const first = resumed.accept({ x: 30, z: 40 }, 4000);
// first.resumed is true. The disconnect earned no movement.
```

Use one receiver per connection, validate coordinates before calling it, and supply monotonic milliseconds from the receiver. The [Bay session](../../src/experimental/baySession.ts) exposes the latest relay receipt as `session.authority`, with `x`, `z`, `sequence`, `limited` and `resumed`. It clears the receipt on disconnect and ignores stale, malformed or unrelated replies. Local tabs and standard relays leave it null. The Bay client keeps the user's camera under local control. The remote marker and gate use the accepted pose. Relay Lab additionally demonstrates correcting the local prediction.

This relay is for trusted sessions. IDs are self-declared. The movement check cannot verify identity, obstacles, input history, vehicle dynamics or legitimate routes. The public page does not run an online service.

```sh
npm test -- tests/bayAuthority.test.ts tests/baySession.test.ts
node scripts/bay-authority-test.mjs
node scripts/bay-relay-test.mjs
```

The two Node scripts start temporary loopback servers. The first checks constrained movement, gate checks, corrected replication, resume and invalid coordinates. The second checks compatibility and gate persistence.
