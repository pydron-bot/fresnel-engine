# TETHER squad movement and vehicle crews

[Watch Nightfall Array](https://deeek.org/fresnel-engine/tethered/index.html?watch&map=nightfall&seed=5). The first fight is over the central relay. After 30 seconds the point shifts to one end of the array. At 60 seconds it crosses to the opposite end. Follow a squad member with the spectator arrows to see how the team changes course.

[Watch Tailings Basin](https://deeek.org/fresnel-engine/tethered/index.html?watch&map=basin&seed=5). Follow the Bastion at the start of the round. A driver heads to the forward deployment site and a second teammate can take the roof gun. If you deploy yourself and reach the vehicle ahead of either bot, you can take an open seat.

## How the decisions work

[Bot](../../examples/tethered/src/sim/bot.ts) produces the same inputs as a player. On a relay map, bots divide the circle by team order and the current relay index. Most choose distinct points around a 3.8 m ring. They look for navigation nodes within 6 m of the centre, leaving room to sidestep inside the 7 m capture boundary. In a five-bot squad, one covers a flank from 8–15 m away with a clear sightline. If the flank guard approaches an unsupported point, it moves into the circle until a teammate establishes a foothold. Low health and a losing fight can still send a bot to cover or supplies.

Each bot caches its assigned position for the active relay. A rotation invalidates the route, seat reservation and planned deployment site. Travelling drivers redirect toward the new point. The planner uses navigation data and friendly positions. Enemy detection still uses the existing sight, sound and reaction model.

The shared team board reserves approaching seats independently for 1.25 seconds at a time. An approaching gunner can move toward an empty carrier while the assigned driver closes in. The gunner waits to board until the driver's seat is occupied. Bots renew a reservation when they reconsider their goal and release it on boarding, death or giving up the approach. The simulation resolves the actual boarding order, so a human can always enter a physically available seat.

## Verify the behaviour

```sh
npm test -- tests/tethered/tactics.test.ts tests/tethered/relay.test.ts tests/tethered/apc.test.ts tests/tethered/vehicles.test.ts
```

[The tactics tests](../../tests/tethered/tactics.test.ts) check seat expiry, two-seat boarding, human access, the unsupported flank guard and occupation of all three relays across a seeded 75-second match. Use a fixed difficulty and seed when comparing playbacks.
