# Traffic and crowds · integration notes

[Current guide](../guides/traffic.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 6.1 Roads, traffic and crowds

> **7.0 Split Note:** `RoadGraph`, `TrafficSystem`, `CrowdSystem`, and `SidewalkCrowdSim` (sidewalks, crosswalks, kerbs) are urban-genre systems and moved to **`fresnel-engine/urban`** in 7.0. Generic AI primitives (`FlowFieldGrid`, `SpatialHash2D`, steering) stay in core. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

```ts
const graph = RoadGraph.createGrid({ cols: 6, rows: 6, spacing: 48 });
const path = graph.findPath(0, graph.nodes.length - 1); // A* node ids
const route = graph.findRoutePoints(player.x, player.z, 120, 80); // polyline for a GPS line

const rng = new SeededRandom(42);
const traffic = new TrafficSystem(scene, graph, 24, heightAt, { parkedCount: 6, rng: () => rng.next() });
const crowd = new SidewalkCrowdSim(graph, 60, { seed: 7 });
traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId); // cars yield to crossings

traffic.update(dt, simTime, player, /* night */ 0, collision);
const events = crowd.update(dt, simTime, 17.5, 0, { x: player.x, z: player.z, inCar: false, alive: true }, [], null, collision);
for (const ev of traffic.consumeEvents()) console.info(ev);
```

**`RoadGraph`** builds a road network with `createGrid(opts)`, or `fromNetwork(nodes, edges)` for map data. It has
signalled junctions (`getSignalState`) and A* pathfinding on a binary heap. Empty graphs and dead ends are handled.
`nearestLane` finds the carriageway at a place, and `edgesNear` every road within a distance, both without trying every road.
Map data can shut a road: give an edge `access: 'closed'` or `'pedestrian'`, or a dead end `barrier: true` (without a
`link` to another map). Such a road is in `graph.shut`, not in `graph.edges`: no route, lane, parking spot or new car is
on it. The radar, the maps, the paving and the pavements read both lists. Placing the barriers and making them solid is up to the game.

**`TrafficSystem`** drives cars along lanes:

- **Driving:** corner slow-down, traffic signals, following-gap braking, junction arbitration (right-of-way),
  overtaking that checks oncoming traffic, and pulling over for sirens within 40 m.
- **Where a road ends:** a car that meets a barrier or a dead end turns round in the road, one at a time, forwards and
  back on full lock as its size and the road's width ask for. Few cars go up such a road, long ones none.
- **Cars at the kerb:** on a road 13 m wide or less, a vehicle too wide for the room beside a parked car keeps nearer the
  middle of the road as it passes.
- **Data:** all of it comes from a **`TrafficProfile`**: archetypes, spawn mix, parkable set, paints and driver-trait
  tunings. `DEFAULT_TRAFFIC_PROFILE` is a neutral single-archetype profile; Curbside's is in
  `examples/curbside-city/trafficProfile.ts`.
- **GLB cars:** `attachVehicleArchetypes(geometries, decals)` swaps the procedural boxes for GLB archetypes, one
  draw per archetype.

**`SidewalkCrowdSim`** runs pedestrians on a sidewalk network that `buildSidewalkNetwork(graph)` derives from the
roads:

- **Behaviour:** crosswalks, a day/night/rain mood (`CityMood`), separation through a spatial hash, dodging cars,
  stagger/knockdown/KO states, and calm/fighter/armed responses.
- **Data:** a **`CrowdProfile`** supplies district densities, temper odds and loot (`DEFAULT_CROWD_PROFILE`, or
  Curbside's `examples/curbside-city/crowdProfile.ts`).
- **Rendering:** the sim draws nothing. Render pedestrians with `CharacterBodies` (§7.2).

`CrowdSystem` is the simpler crowd that draws its own stick figures and is driven by the road graph.

### 6.2 Autopilot, flow fields, steering

> **7.0 Split Note:** `FlowFieldGrid`, `SpatialHash2D`, and steering stay in core; `AutopilotDriver` moved to **`fresnel-engine/vehicles`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

`AutopilotDriver` steers a vehicle toward a target using 11 context-steering rays, holds its chosen direction to
avoid dithering, and reverses out when stuck. It returns a `VehicleInput`:

```ts
const autopilot = new AutopilotDriver({ rayRange: 17, cruiseThrottle: 0.86, allowBoost: true });
const input = autopilot.update({ dt, x: car.position.x, z: car.position.z, yaw: car.yaw, speed: car.speed, targetX: goalX, targetZ: goalZ, collision });
car.update(dt, input, sunDir, sunColor, 0, [], collision);
```

`FlowFieldGrid` is a breadth-first field over a grid: compute it once per goal, then every agent samples it
bilinearly. `SpatialHash2D` and `steerSeparation` keep agents apart without O(n²) neighbour checks:

```ts
const flow = new FlowFieldGrid({ minX: -80, minZ: -80, maxX: 80, maxZ: 80, cellSize: 2 });
flow.bakeFromCollision(collision, 0.65);
flow.computeField(goalX, goalZ); // once per goal change, not per agent
const near: { x: number; z: number }[] = [];
const hash = new SpatialHash2D(3);
hash.rebuild(bots);
for (const b of bots) {
  const dir = flow.sample(b.x, b.z);
  const push = steerSeparation(b.x, b.z, hash.queryInto(b.x, b.z, 3, near, b), 3, 6);
  b.x += (dir.x * 4 + push.x) * (1 / 60);
  b.z += (dir.z * 4 + push.z) * (1 / 60);
}
```

The other steering primitives are `steerSeek`, `steerArrive`, `steerFlee` and `steerPursuit`.

### 6.3 Unexpected events: `EventDirector`

`EventDirector` decides which surprise comes next and when. It knows nothing about three.js or your game: you register
events with a `weight` for this moment and a `start` that stages them.

```ts
const events = new EventDirector<Game>({
  seed: 7,
  tracks: [{ name: 'big', gap: [70, 160] }, { name: 'small', gap: [40, 90] }],
});
events.register({
  id: 'power-cut', track: 'big', group: 'utilities', cooldown: 1200,
  weight: (game) => (game.night ? 1 : 0),
  start: (game, rand) => (game.hasDistrict() ? new PowerCut(game, rand) : null), // null: nowhere for it, try another
});

events.held = game.missionRunning;   // the clocks stand still
events.excite(0.8);                  // a chase: no big surprise on top of it
events.step(dt, game);               // every frame; an event's own `step` returns false when it is over
music.set(events.intensity);
const memory = events.save();        // restore() it on the next map
```

An event keeps off for its `cooldown`, one of the same `group` is unlikely straight after another, and one never seen
is favoured. `end` is called exactly once however an event stops, so put everything back there. `force(id, ctx)` starts
one now, for a debug menu. [Curbside's 35 events](../curbside-events.md) are built on it.

To keep cars out of a road while something goes on, add its edges to `TrafficSystem.closedRoads`. To darken a district,
call `setPowerCut(x, z, radius)` from `fresnel-engine/urban`: windows, neon, signals and lamps within it go out, and
`hasPower(x, z)` tells you which. For a cut of any shape, `setPowerGrid(minX, minZ, cell, cols, rows, bytes)` takes a
byte for each square: 0 dark, 255 lit, between the two flickering. `clearPowerGrid()` lights everything again, and
`setCityGlow(0..1)` is how much of the city's light is left on the sky.
