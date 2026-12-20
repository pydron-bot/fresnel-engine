# TETHER 0.31 · Quick play

The [showcase client](https://deeek.org/fresnel-engine/tethered/index.html?online=1) accepts an operator's WebSocket address. GitHub Pages only serves files. No public match server is configured there. A dedicated host serves the same game at its root with its own match address filled in automatically.

## Play a round

1. Open the same host in two separate browsers. For a 10v10 round try `/?map=rift&online=1`. The globe in the lobby opens the same panel. To choose another arena, close Options and use the arrows before joining.
2. Tap **Find match** on each phone. The first waiting pilot chooses the map. Each user takes one Assault slot on an opposing team. Bots fill the other slots. A solo game remains available via **Deploy**.
3. On desktop click Resume. On touch, play starts as soon as the partner connects. A pause leaves your character vulnerable. Leaving the round closes it for both pilots.
4. Complete the round for 60 online XP, 10 per net elimination (0–40), plus 100 for a win or 40 for a draw. The server records games, wins, kills and deaths. The globe shows this account separately from the device's existing flight log. Solo games and private rooms do not affect it.

**Pilot recovery** provides a portable login. Copy your key to a password manager and keep it private. Whoever has the key can play as you. On the new device open the same trusted server, expand Pilot recovery, paste the key and select Find match. Sign out removes the browser's copy. There is no email reset. Losing every copy loses access. Clearing site data or using private browsing can also remove saved logins. A server change requires a different pilot or a separate restore. Use only a trusted host with a dedicated origin.

## Local verification

Use Node 24. After `npm ci`, run these commands from the repository root.

```sh
npm run test:tether:online
npm run test:tether:room
npm run build:tether
node scripts/tether-room.mjs --client --database :memory: --port 8792 --origin http://127.0.0.1:8792
```

In another terminal run `node scripts/tether-online-smoke.mjs` with Chromium and a display. It creates two disposable pilots, cancels a search, restores the login after reload, joins two touch clients on Rift Crossing and checks both clients through two simulation checkpoints and a disconnect. The separate protocol test shortens the match clock on both ends, verifies the last frame and XP, restarts storage and checks the returning pilots.

## Deploy to an HTTPS host

Use a dedicated hostname and a writable persistent SQLite volume. From a clean checkout run `npm ci` followed by `npm run build:tether:host`. The command writes a new `dist-tether-host/` with a standalone game, server, simulation and pinned WebSocket dependency. It refuses to overwrite an existing release. To make a different directory run `npm run build:tether && node scripts/tether-package.mjs /path/to/new-release`.

For a Node host, copy the bundle and run from its root. Replace the sample hostname with the actual HTTPS origin.

```sh
umask 077
mkdir -p "$HOME/tether-data"
node scripts/tether-room.mjs --client --port 8792 \
  --database "$HOME/tether-data/pilots.sqlite" --origin https://play.example.org
```

Alternatively, from the generated bundle run the container with a persistent volume.

```sh
docker build -t tether:0.31 .
docker run -d --name tether --restart unless-stopped \
  -p 127.0.0.1:8792:8792 -v tether-data:/data tether:0.31 --origin https://play.example.org
```

Terminate HTTPS and WSS at the reverse proxy. For example, a Caddy site block can serve the bundle and WebSocket together.

```caddyfile
play.example.org {
    reverse_proxy 127.0.0.1:8792
}
```

Use `GET /health` to check the installed version and the numbers of waiting players and active rooms. Drain matches before upgrading. Keep the database outside the static build and back it up using SQLite's backup API or with the server stopped. A server without `--client` serves only the WebSocket and health endpoints. Give it the exact HTTPS origin of the game page. The browser expects a bare `wss://` origin and adds `/quick` itself.

For an isolated Tailscale test, `--bind` selects one private IPv4 address and requires `--origin`. A direct HTTP preview allows WS only on the same literal 100.64/10 address and port, or on localhost for development. Use this only over an established private tailnet. Secure browser features such as WebGPU, installation and clipboard access may require HTTPS. Do not expose that preview on the public internet.

## Limits and authority

The Node server owns the seed, teams, game clock, bots, damage, destructible gates and outcomes. It accepts bounded, sequential controls. Clients consume the same pairs in order and check state every second. Both pilots receive one transactional award from the completed server world. The recovery key is sent in the initial WebSocket exchange and stored as a digest in SQLite. Keep reverse proxy logs free of message bodies.

One process supports four simultaneous pairs and 10,000 accounts. It limits upgrade attempts to 60 per minute and registrations to 12 per minute across the instance. Login times out after eight seconds, waiting after two minutes, and stalled games after 30 seconds. The five-tick input window favors nearby peers. High latency and suspended tabs slow the round. There is no mid-round rejoin, skill matching or cross-region coordination. Use one instance per queue and add edge rate limiting and monitoring before broad public rollout.
