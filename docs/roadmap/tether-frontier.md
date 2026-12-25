# TETHER 0.32 · The Frontier

Squad orders, vehicles you call in, a Kestrel to fly, and a war that remembers who won. Everything here works against bots, offline. Private rooms and Quick play keep the rules they had: the map opens there but gives no orders, and there is no Scrap.

## Give orders

Open the tactical map with **M**, by tapping the small map on a phone, or from the pause screen. The match goes on behind it.

| Order | On the map | Key |
|---|---|---|
| Choose where you come back: anywhere safe, the base, a deployed Bastion, a beacon or a drop pod | Come-back buttons. Tap the map to aim the pod | |
| Call a vehicle | Vehicle buttons, with their price in Scrap | |
| Place a squad beacon, at most one, every 45 seconds | **Place a beacon** | N |
| Mark what you are looking at for your team | **Mark** | T |
| One of six callouts, with a mark | Callout buttons | V, then 1–6 |

You start with 120 Scrap and can hold 300. It comes in by itself, 2 a second, and faster for eliminations, repairs, spotting and taking a relay. A relay pays when it changes hands, not each time you step into it.

A vehicle arrives near you, in sight, where it has room to drive away. If no place fits, it is put at your base. If that is blocked too, the game says so and keeps your Scrap. Attack/Defend has no drop pods and no aircraft, since both would cross the gates.

The **Kestrel** carries two and fires from the nose. Space or **Up** climbs, C or **Down** descends. It stays over the arena. Drivers of the Anvil and Kestrel aim with the view, and a mark shows where the shot will hit. On a phone the Fire button works for the driver as well.

An engineer who holds **R** (X on a pad, the **Repair** button on a phone) mends the vehicle, sentry or gate generator in front of them.

## The war

The eight arenas are sectors on one map. Win on the front line and the sector changes hands. A win anywhere else counts for you, not for the war. After each battle the front may shift by one more sector, fought by others. Whoever holds both headquarters, Terminal and Deepcut, wins the war, and a new one starts. The state is kept on this device, like the flight log. Lessons, the range, watching and online matches don't move the front.

Three orders a day pay XP and certificate points. Points also come with XP, one for every 250. They buy looks: a tint at the edge of the view, trim for the readouts, a patch on the scoreboard, names of your Bastions on the small map. None of them makes you stronger.

## First sortie

**Sortie** in the menu starts a match with a card that asks for one thing at a time, in words for the keys, touch or pad in use. It pays once. The match counts for nothing else.

## Settings

Keys can be changed. A key that is taken swaps with the old one, and the hints on screen follow. There are three palettes for colour-blind players, used on the small map and the tactical map too, a crosshair editor, and a music volume. **Pace: Classic** runs about 15% faster, in solo matches.

## The shared server, in testing

`npm run tether:server` starts a server where everyone who joins plays one match, up to 32 a side with bots in the free places. It decides everything and sends each player snapshots. **It is not ready to play on:** the client doesn't show shots in flight, all of the vehicles' state or the match clock. The panel for it is therefore hidden, unless the address has `?server=1`. [Quick play and private rooms](tether-quick.md) are the ways to play with someone.

```sh
npm run tether:server -- --port 8791
# in another terminal
npm run dev -- --host 127.0.0.1   # then open /tethered/index.html?server=1
```

It listens on this computer only. To let others in, give it `--host` and the page's own address with `--origin`, and put it behind HTTPS. `--trust-proxy` is for a reverse proxy of your own. It limits connections per address, message sizes and rates, lets go of players who stop answering or playing, and closes empty rooms. It has no accounts and records nothing.

## Checks

```sh
npm test -- tests/tethered                                   # the simulation, the server and the menus' rules
npm run build:tether && npm run test:tether:phone            # every order with fingers alone, at four screen sizes
```

[landing.test.ts](../../tests/tethered/landing.test.ts) calls a vehicle from every spawn of every arena and drives it. The phone check runs in CI on both renderers. The server test starts the script and joins it with one player on the same machine. Nobody has played on it over a real network, and how the Kestrel feels in the hand needs a person.
