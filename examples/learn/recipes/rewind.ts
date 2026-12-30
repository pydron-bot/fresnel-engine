import { Vector3 } from 'three';
import * as x from 'fresnel-engine/experimental';

/** A ball hits a wall. Two seconds back, the ball is stopped, and the wall stays up. */
export function secondChance() {
  const world = x.createPhysicsWorld(), bricks: number[] = [], at = new Vector3();
  let throws = 1;
  world.addBody({ kind: 'static', shape: { kind: 'box', size: [40, 1, 40] }, position: [0, -0.5, 0] });
  for (let i = 0; i < 12; i++) bricks.push(world.addBody({ shape: { kind: 'box', size: [0.6, 0.3, 0.3] }, position: [((i % 3) - 1) * 0.62, 0.15 + Math.floor(i / 3) * 0.3, 0] }));
  const ball = world.addBody({ shape: { kind: 'sphere', radius: 0.4 }, mass: 60, position: [0, 0.6, 10], velocity: [0, 1, -14], hitImpulse: 50 });
  const time = new x.Rewind<string>(world, { seconds: 60, parts: [{ save: () => [throws], load: ([n]) => { throws = n; } }] });
  world.on('hit', () => time.mark('hit'));
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) time.update(1 / 60); };
  const fallen = () => bricks.filter((b) => Math.abs(world.position(b, at).z) > 0.3).length;
  run(0.3);
  throws--;
  run(2.7);
  const first = fallen(), hits = time.marks.length;
  time.hold();
  time.show(0.2);
  const backAgain = throws;
  time.go();
  world.setVelocity(ball, [0, 0, 0]);
  run(3);
  return { first, hits: hits > 0, backAgain, second: fallen(), bytes: time.bytes };
}
