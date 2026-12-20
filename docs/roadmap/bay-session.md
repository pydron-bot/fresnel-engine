# Bay shared rooms in 8.7

[Bay](https://deeek.org/fresnel-engine/bay/index.html) can show other visitors and share the pier gate. The [session](../../src/experimental/baySession.ts) uses one transport at a time. Each client runs its own physics, vehicles, weather and loose fragments.

## Choose a transport

Open **Options → Saved view & shared rooms** and enter a room name. Start with an intact pier. Choose **Join room** on each client. Look for cyan markers, then walk to the striped barrier and choose **Break gate**.

| Setting | Behaviour |
|---|---|
| Leave the endpoint blank | Same-origin tabs share presence and an open gate over BroadcastChannel. The last tab to leave ends the room. |
| Set a WebSocket endpoint | The relay sends the current gate state and recent peers on join or reconnect. It accepts an opening only from a reported position within 5 m of the gate at XZ (0, −9). |
| Relay with a local database | Open gates persist across restarts until their expiry. Positions and player identities stay in memory. |

The relay cannot close an open gate during the lifetime of a room. If a room expires while you are disconnected, rejoining the same name creates a fresh room. Reload the original district if your local scene still has a broken pier. Use a new room name for each independent demonstration.

## Run the trusted relay

Use Node 24 and the repository development dependencies. Start the showcase on the same machine with `npm run dev`. In a second terminal run the following command.

```sh
node scripts/bay-relay.mjs
```

The relay binds to loopback by default. Enter `ws://127.0.0.1:8787` in two browsers using the local HTTP showcase. The public HTTPS showcase requires a separately operated secure WebSocket endpoint for cross-device connections. GitHub Pages hosts static files only.

To preserve the open gate through a relay restart, provide a writable SQLite path outside the repository. This example retains an empty room for ten minutes.

```sh
node scripts/bay-relay.mjs --state "$HOME/fresnel-bay.sqlite" --idle-seconds 600
```

Use one process per database. The relay commits an opening before acknowledging it, periodically renews active rooms and starts the idle timer when the last participant leaves. Only open rooms are retained. The idle timer defaults to 300 seconds and accepts 1–86,400 seconds. An unclean shutdown uses the last committed expiry. A failed write prevents acknowledgment of a new opening. The `/health` path reports room and connection counts and returns HTTP 503 on a storage write failure.

For an explicitly trusted LAN trial, serve the showcase on the LAN and supply its exact browser origin. For example, if the development host is 192.168.1.25, run the following command.

```sh
node scripts/bay-relay.mjs --lan --origin http://192.168.1.25:5181 --port 8787
```

Open the showcase at that origin and enter `ws://192.168.1.25:8787` on each device. Stop the relay after the trial. The [relay](../../scripts/bay-relay.mjs) lacks authentication, operator permissions, TLS and server-side movement simulation. It trusts player positions. Keep it on a trusted network. A public game service would need those protections and independent validation of movement and actions.

## Engine API

```ts
import { createBaySession } from 'fresnel-engine/experimental';

const session = createBaySession('pier', 'ws://127.0.0.1:8787');
// Omit the second argument for same-origin tabs.

function onBreakPressed(x: number, z: number) {
  return session.requestGate(x, z);
}

function frame(dt: number, x: number, z: number) {
  session.update(dt, x, z, false);
  return { status: session.status, peers: session.players, gateOpen: session.open };
}

function leave() {
  session.dispose();
}
```

A successful WebSocket `requestGate` means the request was sent. Wait for `session.open` before removing colliders. The fourth argument to `update` accepts an existing local gate state in tab mode. In WebSocket mode a rising edge requests an opening from the current coordinates. Prefer the explicit request method when waiting for the relay. Coordinates are metres on the XZ plane. Pass elapsed seconds to `update`.

- Status values are `local`, `connecting`, `online`, `reconnecting` and `offline`. The connection becomes online after the first valid snapshot. Upgrade both client and relay together.
- Version 1 client messages are `pose` and `leave`. Only the relay sends `snapshot`. It strips gate requests from forwarded poses and sends the gate snapshot on join, acceptance and every five seconds. New clients receive one additional frame per recently seen peer.
- A snapshot timeout of five seconds during connection or 20 seconds during play triggers a reconnect. Five retries use exponential delays from 250 ms to four seconds. Leave and rejoin to retry after exhaustion. Disconnect clears peer markers immediately.
- Peer interpolation uses the latest validated coordinates within ±1,200 m. Clients expire stale markers after five seconds. The relay drops silent connections after 30 seconds and announces departures.
- The relay allows 32 rooms including retained rooms, 32 clients per room, 1,024 UTF-8 bytes per message and 60 incoming messages per second per socket. The default pose interval is 100 ms. A connection keeps a single unique participant ID per room.

## Verify

```sh
npm test -- tests/baySession.test.ts
node scripts/bay-relay-test.mjs
```

The [loopback test](../../scripts/bay-relay-test.mjs) starts its own process on an ephemeral port, uses real sockets, validates room isolation, distance checks, snapshots, disconnects and duplicate IDs, then restarts against a temporary SQLite file and checks expiry. It removes the temporary database on exit.
