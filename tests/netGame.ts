/** A small game to replicate: cars, a wall with a gate in it, and crates. Played the same on both sides. */
import { component, field, MemoryLink, replicated, ReplicationClient, ReplicationServer, type MemoryLinkOptions, type ReplicationClientOptions, type ReplicationServerOptions } from '../src/experimental/index';
import { GameWorld, type EntityId } from '../src/core/ecs';

export const Car = component('car', { fields: { position: field.vector3(), yaw: field.number(), speed: field.number(), name: field.text('', { max: 12 }), secret: field.text('only here') } });
export const Crate = component('crate', { fields: { position: field.vector3(), velocity: field.vector2(), color: field.color('#8a5a2a'), open: field.boolean() } });
export const Drive = component('drive', { fields: { throttle: field.number(0, { min: -1, max: 1 }), steer: field.number(0, { min: -1, max: 1 }), horn: field.boolean() } });
const place = { step: 0.01, min: -1000, max: 1000 };
export const COMPONENTS = [
  replicated(Car, { position: place, yaw: { step: 0.002, between: 'angle' }, speed: { step: 0.01, min: -60, max: 60 }, name: {} }, { rewinds: true }),
  replicated(Crate, { position: place, velocity: { step: 0.02, min: -40, max: 40 }, color: { every: 6 }, open: {} }, { rewinds: true }),
];
export const INPUT = replicated(Drive, { throttle: { step: 0.05 }, steer: { step: 0.05 }, horn: {} });
export interface Input { throttle: number; steer: number; horn: boolean }

/** The wall runs along x at z = 40, open for 6 m round x = 0. */
export const WALL = 40, GATE = 3, CAR = 1, CRATE = 0.8;
export function move(world: GameWorld, entity: EntityId, input: Input, dt: number): void {
  const car = world.getComponent(entity, Car)!;
  car.speed += (input.throttle * 14 - car.speed * 0.6) * dt;
  car.yaw += input.steer * Math.min(1, Math.abs(car.speed) / 4) * 1.6 * dt;
  let [x, y, z] = car.position;
  const before = z;
  x += Math.sin(car.yaw) * car.speed * dt;
  z += Math.cos(car.yaw) * car.speed * dt;
  // Through the gate, or not at all.
  if (Math.abs(x) > GATE - CAR && Math.abs(z - WALL) < CAR) {
    z = before < WALL ? WALL - CAR : WALL + CAR;
    car.speed *= 0.2;
  }
  // A crate gives way, but it is heavy.
  world.each(Crate, (_, crate) => {
    const dx = x - crate.position[0], dz = z - crate.position[2], d = Math.hypot(dx, dz) || 1, deep = CAR + CRATE - d;
    if (deep <= 0) return;
    x += (dx / d) * deep * 0.5;
    z += (dz / d) * deep * 0.5;
    car.speed *= 1 - 2 * dt;
  });
  car.position = [x, y, z];
}
/** What only the server does. */
export function step(world: GameWorld, dt: number): void {
  world.each(Crate, (_, crate) => {
    world.each(Car, (_e, car) => {
      const dx = crate.position[0] - car.position[0], dz = crate.position[2] - car.position[2], d = Math.hypot(dx, dz) || 1, deep = CAR + CRATE - d;
      if (deep <= -0.01) return;
      const push = Math.max(0, car.speed) * 0.9;
      crate.velocity = [(dx / d) * push, (dz / d) * push];
    });
    crate.position = [crate.position[0] + crate.velocity[0] * dt, crate.position[1], crate.position[2] + crate.velocity[1] * dt];
    const slow = Math.exp(-1.5 * dt);
    crate.velocity = [crate.velocity[0] * slow, crate.velocity[1] * slow];
  });
}
export const car = (world: GameWorld, x: number, z: number, name = ''): EntityId => {
  const e = world.createEntity();
  world.addComponent(e, Car, { position: [x, 0, z], yaw: 0, speed: 0, name, secret: 'the server’s own' });
  return e;
};
export const crate = (world: GameWorld, x: number, z: number): EntityId => {
  const e = world.createEntity();
  world.addComponent(e, Crate, { position: [x, 0, z], velocity: [0, 0], color: '#8a5a2a', open: false });
  return e;
};

export const NONE: Input = { throttle: 0, steer: 0, horn: false };
/** A server and players on links of their own, all in one test. */
export class Session {
  readonly world = new GameWorld();
  readonly server: ReplicationServer<Input>;
  readonly players: { client: ReplicationClient<Input>; world: GameWorld; link: MemoryLink; input: (tick: number) => Input; close: () => void; seen: EntityId[]; gone: EntityId[] }[] = [];
  constructor(options: Partial<ReplicationServerOptions<Input>> = {}, private readonly line: MemoryLinkOptions = {}) {
    let n = 0;
    const server: ReplicationServer<Input> = (this.server = new ReplicationServer<Input>({
      world: this.world, components: COMPONENTS, input: INPUT, move,
      join: (p) => {
        const e = car(this.world, n++ * 3, 0, `P${p.id}`);
        server.add(e);
        return e;
      },
      ...options,
    }));
  }
  /** Another player. */
  join(input: (tick: number) => Input = () => NONE, options: Partial<ReplicationClientOptions<Input>> = {}, line: MemoryLinkOptions = this.line) {
    const world = new GameWorld(), link = new MemoryLink({ ...line, seed: (line.seed ?? 1) + this.players.length * 101 }), seen: EntityId[] = [], gone: EntityId[] = [];
    const client = new ReplicationClient<Input>({ world, components: COMPONENTS, input: INPUT, move, appear: (e) => void seen.push(e), vanish: (e) => void gone.push(e), ...options });
    const p = { client, world, link, input, close: () => {}, seen, gone };
    this.players.push(p);
    this.connect(p);
    return p;
  }
  connect(p: { client: ReplicationClient<Input>; link: MemoryLink; close: () => void }): void {
    const up = this.server.connect(p.link.to((b) => p.client.receive(b)), () => {});
    p.close = up.close;
    p.client.connect(p.link.to((b) => up.receive(b)));
  }
  /** Ticks go by for everybody. */
  run(ticks: number, each?: (tick: number) => void): void {
    for (let i = 0; i < ticks; i++) {
      for (const p of this.players) p.link.advance(1000 / 60);
      for (const p of this.players) p.client.update(p.input(this.server.tick));
      this.server.update((dt) => step(this.world, dt));
      each?.(this.server.tick);
    }
  }
}
