# Replication: a game for several players

One side decides (`ReplicationServer`), everybody else has a `ReplicationClient`. You say which fields of your [components](components.md) go over the network, and give both sides the one function that moves a player. The rest is done: only changes are sent, a player's own entity answers at once, everything else moves evenly, and nobody has to be believed. It uses no particular transport and lives in `fresnel-engine/experimental`, so it may still change.

## Use it

```ts
import { GameWorld } from 'fresnel-engine';
import { component, field, interestByDistance, MemoryLink, replicated, ReplicationClient, ReplicationServer } from 'fresnel-engine/experimental';

const Car = component('car', { fields: { position: field.vector3(), yaw: field.number(), speed: field.number(), fuel: field.number(1) } });
const Drive = component('drive', { fields: { throttle: field.number(0, { min: -1, max: 1 }), steer: field.number(0, { min: -1, max: 1 }) } });

// What goes over the network, how finely and between which values. `fuel` isn't named: only the server knows it.
const components = [
  replicated(Car, { position: { step: 0.01, min: -2000, max: 2000 }, yaw: { step: 0.002, between: 'angle' }, speed: { step: 0.05, min: -80, max: 80 } }, { rewinds: true }),
];
const input = replicated(Drive, { throttle: { step: 0.05 }, steer: { step: 0.05 } });

// One tick of what a player does to their own entity. Both sides call it.
type Input = { throttle: number; steer: number };
function move(world: GameWorld, entity: number, { throttle, steer }: Input, dt: number) {
  const car = world.getComponent(entity, Car)!;
  car.speed += (throttle * 14 - car.speed * 0.6) * dt;
  car.yaw += steer * dt;
  const [x, y, z] = car.position;
  car.position = [x + Math.sin(car.yaw) * car.speed * dt, y, z + Math.cos(car.yaw) * car.speed * dt];
}

// ---- the server
const world = new GameWorld();
const server = new ReplicationServer<Input>({
  world, components, input, move,
  join: (player) => {
    const car = world.createEntity();
    world.addComponent(car, Car, { position: [player.id * 4, 0, 0], yaw: 0, speed: 0, fuel: 1 });
    server.add(car);
    return car;
  },
  interest: interestByDistance({ radius: 300, at: (e) => { const p = world.getComponent(e, Car)?.position; return p ? { x: p[0], z: p[2] } : null; } }),
});

// ---- a player, here over a bad line in memory
const link = new MemoryLink({ delay: 75, jitter: 20, loss: 0.05, seed: 1 });
const client = new ReplicationClient<Input>({ world: new GameWorld(), components, input, move });
const line = server.connect(link.to((bytes) => client.receive(bytes)));
client.connect(link.to((bytes) => line.receive(bytes)));

// 60 times a second, each on its own machine:
for (let tick = 0; tick < 120; tick++) {
  link.advance(1000 / 60);
  client.update({ throttle: 1, steer: 0 });
  server.update((dt) => { /* the rest of the game: crates, shots, bots */ });
}
const mine = client.entity !== null ? client.view(client.entity, Car) : undefined; // what to draw
```

With a real connection, give `connect` a function that sends bytes, and `receive` the bytes that arrive. Messages may get lost, arrive twice or in another order, so an unreliable channel is best. Over a reliable one it works too, but one lost packet then holds up the rest.

## Fields

| Option | |
|---|---|
| `step` | The finest difference that is sent. Needed for numbers that aren't whole and for vectors. |
| `min`, `max` | The range, unless the field has one. A value outside is sent as the end of it. |
| `every` | Looked at only every so many ticks, for what hardly matters or hardly changes. |
| `between` | What is shown between two snapshots: `mix` (numbers and vectors), `angle` in radians, the short way round, or `older` (all others). |

Numbers, vectors, rotations, booleans, choices, colours, texts and entity paths can be replicated, also inside a group (`'lights.on'`). Lists, maps and references can't: give each entry an entity of its own. The server and the client must have the same list. A build that differs isn't let in (`refused: 'version'`).

`rewinds` keeps the component for `maxRewind` seconds, for shots.

## What the server does

- **Input.** One a tick for each player, never two, so sending more makes nobody faster. If one is late their entity waits for up to 12 ticks. After a pause several become one, and no button pressed in between is lost.
- **Snapshots** to each player every third tick (`sendEvery`), to a third of them at a time, at most 1200 bytes (`maxBytes`). Each holds the differences to the last one the player has confirmed, or everything if there is none. What doesn't fit follows, the most important first, and nothing waits for ever.
- **`interest(player, entity, known)`** says how much an entity matters to a player. 0 means that no byte about it leaves the server, so it can't be cheated out of the client. `interestByDistance` does it by distance.
- **`asSeenBy(playerId, look)`** calls `look` with everything else where that player saw it when they pulled the trigger, at most `maxRewind` back (0.25 s). Afterwards all is as it was. Call it from `move` or from `update`'s function, on the server only.
- **Joining** (`join`) and **leaving** (`leave`). Somebody who stops answering keeps their place for `keepFor` seconds (30) and gets it back with `client.token`. A second window with the same token takes over from the first.
- **Limits.** How many connections an address may open is for the transport to say. Here it is 400 bytes a message, 90 messages a second and every number within its range, and a line that keeps sending nonsense is closed.

## What a client does

- `update(input)` moves the own entity at once. When the server's answer differs by more than rounding, the entity is set to it and the inputs since then are played again. `view` slides over that within about 0.1 s (`smooth`), or jumps if it is too far (`jump`).
- Everything else is shown 0.1 s late and more on a line that jitters (`stats.late`). If a snapshot is missing it goes on as it went, for as long as one takes.
- `state` is `joining`, `playing`, `refused` or `lost` (5 s without a word). After `lost`, `connect` again.

`move` must not use anything the client can't know: no random numbers, no hidden fields. Where it meets things that others move, the client's guess is corrected a moment later.

## Measured

`npx vitest run tests/netAcceptance.test.ts`: a server and two players, 75 ms each way and up to 25 ms more, 5 % lost, over seven seeds. One car drives through a gate and into a crate at up to 23 m/s.

| | |
|---|---|
| The others, against the server at the tick shown | within 0.35 m for more than 99 % of all ticks, 1.6 m at worst, when three snapshots in a row are lost |
| The own car, corrected | under 0.3 m while driving, up to 1.8 m on hitting the crate |
| At rest | all three within 0.05 m |
| To each player | under 700 bytes a second for two cars and a crate |
| From each player | under 600 bytes a second |

The server's work, on a six-year-old desktop processor that was busy with other things (one run each):

| Players | Things | A tick | Worst tick | To each player |
|---:|---:|---:|---:|---:|
| 8 | 100 | 0.4 ms | 4 ms | 0.7 kB/s |
| 32 | 400 | 3.4 ms | 8 ms | 2.3 kB/s |
| 64 | 1,000 | 14.9 ms | 21 ms | 3.8 kB/s |

A tick may take 16.7 ms at 60 a second, so the last row is the limit. Most of it is asking who gets to know what, players times things.

## Not there

A transport and a dedicated server program, matchmaking, load tests with many players, voice or chat, events that aren't fields, and replicating what an `EntityScene` document holds by itself. Compression is by differences and steps only.
