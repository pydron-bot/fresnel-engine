/** What replication costs a server on this machine: `npm run bench:replication`. Nothing is drawn, and the line is good. */
import { cpus } from 'node:os';
import { interestByDistance, MemoryLink, ReplicationClient, ReplicationServer } from '../src/experimental/net';
import { GameWorld, type EntityId } from '../src/core/ecs';
import { Car, car, COMPONENTS, Crate, crate, INPUT, move, type Input } from '../tests/netGame';

const TICKS = 600, SIZE = 800, RADIUS = 200;
console.log(`${cpus()[0]?.model}, Node ${process.version}. ${TICKS} ticks, ${SIZE} × ${SIZE} m, players know what is within ${RADIUS} m, a third of the things move.`);
console.log('players  things  ms a tick  95th percentile  worst  known to each  kB/s to each  kB/s from each');
for (const [players, things] of [[8, 100], [32, 400], [64, 1000]]) {
  let seed = 7;
  const r = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * SIZE;
  const world = new GameWorld(), at = (e: EntityId) => {
    const [x, , z] = (world.getComponent(e, Car) ?? world.getComponent(e, Crate))!.position;
    return { x, z };
  };
  // Not `move` of the test's game, which asks every crate: what the game costs isn't meant here.
  const drive = (w: GameWorld, e: EntityId, i: Input, dt: number) => move(DRIVE_ALONE(w), e, i, dt);
  const DRIVE_ALONE = (w: GameWorld): GameWorld => ({ getComponent: w.getComponent.bind(w), each: () => {} }) as never;
  const server = new ReplicationServer({ world, components: COMPONENTS, input: INPUT, move: drive, interest: interestByDistance({ radius: RADIUS, at }), join: () => {
    const e = car(world, r(), r());
    server.add(e);
    return e;
  } });
  const all = Array.from({ length: things }, () => crate(world, r(), r()));
  for (const e of all) server.add(e);
  const link = new MemoryLink({ delay: 50 }), clients = Array.from({ length: players }, () => {
    const c = new ReplicationClient({ world: new GameWorld(), components: COMPONENTS, input: INPUT, move: drive });
    const line = server.connect(link.to((b) => c.receive(b)));
    c.connect(link.to((b) => line.receive(b)));
    return c;
  });
  const times: number[] = [];
  let out = 0, back = 0, known = 0, seconds = 0;
  for (let t = 0; t < TICKS + 180; t++) {
    link.advance(1000 / 60);
    clients.forEach((c, i) => c.update({ throttle: 0.6, steer: Math.sin(t / 90 + i), horn: false }));
    const from = performance.now();
    server.update(() => {
      for (let i = 0; i < all.length; i += 3) {
        const c = world.getComponent(all[i], Crate)!;
        c.position = [c.position[0] + Math.sin(t / 50 + i) * 0.1, 0, c.position[2] + Math.cos(t / 50 + i) * 0.1];
      }
    });
    if (t < 180) continue;
    times.push(performance.now() - from);
    if (server.tick % 60 === 0) {
      seconds++;
      for (const p of server.playing) {
        out += p.rate.out;
        back += p.rate.in;
      }
    }
  }
  for (const c of clients) known += c.stats.unusable ? NaN : [...((c as any).shown as Map<number, unknown>).keys()].length;
  times.sort((a, b) => a - b);
  const col = (v: number | string, n: number) => String(typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(1) : v).padStart(n);
  console.log([col(players, 7), col(things, 7), (times.reduce((a, b) => a + b, 0) / times.length).toFixed(2).padStart(10), times[Math.floor(times.length * 0.95)].toFixed(2).padStart(16), times.at(-1)!.toFixed(1).padStart(6), col(Math.round(known / players), 14), (out / seconds / players / 1000).toFixed(1).padStart(13), (back / seconds / players / 1000).toFixed(2).padStart(15)].join(' '));
}
