import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { gpu } from 'fresnel-engine';
import * as x from 'fresnel-engine/experimental';

/** A mooring line on a boat that rocks, a power line and a string of lamps: one draw for the ropes, one for the lamps. */
export async function harbourLines() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const scene = new Scene(), camera = new PerspectiveCamera(50, 1, 0.1, 200), boat = { position: new Vector3(4, 0.4, 0), quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  const ropes = new x.RopeSim({ capacity: 8, ground: () => 0 }), view = new x.RopeView(ropes, { lamps: 32 });
  camera.position.set(3, 3, 12);
  scene.add(view.object);
  const line = ropes.add({ from: { x: 0, y: 1, z: 0 }, to: { on: boat, at: [0, 0.5, 0] }, length: 4.6 });
  const power = ropes.add({ kind: 'power', from: { x: -9, y: 7, z: -5 }, to: { x: 12, y: 7, z: -5 } });
  view.dress(ropes.add({ kind: 'lights', from: { x: 0, y: 4, z: -2 }, to: { x: 6, y: 4, z: -2 } }), { lamps: 8 });
  view.glow.value = 2.6;
  ropes.settle(20);
  for (let i = 0; i < 60; i++) {
    boat.position.y = 0.4 + 0.1 * Math.sin(i / 10);
    ropes.update(1 / 60);
    view.update(1 / 60, camera, renderer.domElement.height);
    renderer.render(scene, camera);
  }
  const result = { ropes: view.mesh.count, lamps: view.lamps.count, moves: !ropes.asleep(line), sleeps: ropes.asleep(power) };
  view.dispose();
  renderer.dispose();
  return result;
}

/** One body pulls another. The rope is slack at first and never pushes. */
export function towing() {
  const world = x.createPhysicsWorld({ gravity: [0, 0, 0] }), shape = { kind: 'box', size: [1, 1, 1] } as const;
  const car = world.addBody({ shape, mass: 1200 }), trailer = world.addBody({ shape, mass: 300, position: [-3, 0, 0] });
  const tow = new x.TowRope(world, { a: car, atA: [-0.5, 0, 0], b: trailer, atB: [0.5, 0, 0], length: 2.5 });
  const slack = tow.pull === 0, speed = new Vector3();
  let most = 0;
  for (let i = 0; i < 180; i++) {
    world.applyImpulse(car, [40, 0, 0]);
    world.step(1 / 60);
    most = Math.max(most, tow.pull);
  }
  const follows = world.velocity(trailer, speed).x > 1;
  tow.dispose();
  return { slack, pulls: most > 400, follows };
}
