# Bay Session (7.60)

Small, validated presence and shared monotonic gate state session in [`src/experimental/baySession.ts`](../../src/experimental/baySession.ts), with an optional WebSocket development relay in [`scripts/bay-relay.mjs`](../../scripts/bay-relay.mjs).

## API

```ts
import { createBaySession } from '../src/experimental/baySession';

const session = createBaySession('bay-1'); // BroadcastChannel (same-origin tabs)
// Or with optional WebSocket room relay:
// const session = createBaySession('bay-1', 'ws://127.0.0.1:8787');

// Each frame (Y-up, XZ ground plane):
session.update(dt, playerX, playerZ, localGateOpened);

for (const peer of session.players) {
  // Interpolated peer pose: { id, x, z }
}

if (session.open) {
  // Gate opened by any peer in the room (monotonic; never closes)
}

// Clean leave & socket/channel teardown (idempotent):
session.dispose();
```

## Running the local relay

Use Node 24 and the repository development dependencies. Open **Options → Saved view & shared rooms**. Two tabs on the same origin can join a named room directly. For separate browsers, run the relay on the development host.

```sh
node scripts/bay-relay.mjs
```

This listens on `127.0.0.1:8787`. Use the local HTTP showcase and enter `ws://127.0.0.1:8787` in both tabs before joining. A trusted LAN trial requires an explicit allowed browser origin and `--lan`. For example, on a development host with LAN address 192.168.1.25 and an HTTP showcase on port 5181, use the following command.

```sh
node scripts/bay-relay.mjs --lan --origin http://192.168.1.25:5181 --port 8787
```

Open the showcase from that origin on both devices and join via `ws://192.168.1.25:8787`. The public HTTPS showcase requires a separately operated secure WebSocket endpoint for cross-device connections. No relay runs on GitHub Pages. The development relay accepts up to 32 rooms and 32 connections per room. Stop it after the trial.

## Validation & Bounds

- Protocol version: `1` (`pose` and `leave` JSON messages).
- Room and peer IDs: 1–64 ASCII characters matching `/^[A-Za-z0-9._:-]{1,64}$/`.
- Coordinates (`x`, `z`): finite numbers clamped locally and rejected remotely outside `[-200, 200]`.
- Payload ceiling: `1024` UTF-8 bytes.
- Peer table cap: `32` peers per session.
- Stale peer expiration: `5000 ms` (or equivalent elapsed `dt`).
- Send cadence: `100 ms` (immediate on first update, gate open transition, and reconnect).
- WebSocket reconnect: up to 5 capped backoff attempts; cancelled immediately on `dispose()`.

## Limitations & Security

- **Trusted networks only**: `scripts/bay-relay.mjs` has **no authentication**, **no authorization**, and **no TLS**. Do not expose it to the public internet or untrusted networks.
- **No server authority**: peers report their own poses and gate state; any peer sending `open: true` permanently latches the room's gate open for connected clients.
- **No rendering or physics**: this module only tracks validated peer coordinates and the shared monotonic `open` boolean.
- **Room-scoped state**: late joiners converge to `open: true` when an existing peer with `open: true` receives their pose, or on the peer's next heartbeat.
