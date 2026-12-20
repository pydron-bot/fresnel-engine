import { createBalanceTrial } from 'fresnel-engine/characters';
import { CrowdNavigation } from 'fresnel-engine/urban';
import {
  canonicalGraph,
  createBayAuthority,
  FrameWindow,
  moonDirection,
  starterGraph,
  WheelDynamics,
} from 'fresnel-engine/experimental';

/** Headless examples from the 9.0 release guide, using only package exports. */
export function releaseChecks() {
  const trial = createBalanceTrial('recover', 32, Math.PI / 2);
  for (let tick = 0; tick < 180; tick++) trial.update(1 / 60);

  const people = new CrowdNavigation({ minX: -5, maxX: 5, minZ: -3, maxZ: 3 }, 0.31);
  people.add({ x: -4, z: 0 }, { x: 4, z: 0 }, 1.2);
  people.setObstacles([{ minX: -0.2, maxX: 0.2, minZ: -1, maxZ: 1 }]);
  for (let i = 0; i < 600; i++) people.update(1 / 60);

  const chassis = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, yawRate: 0 };
  const wheels = new WheelDynamics();
  for (let i = 0; i < 120; i++) {
    wheels.tick(chassis, 0.5, 0, false, (_x, _z, _wheel, out) => {
      out.grip = 1;
      out.height = 0;
    });
  }
  const gate = canonicalGraph(starterGraph());
  const moon = moonDirection(22.6);
  const work = new FrameWindow(3);
  for (const cost of [5, 8, 6]) work.submission(cost);
  work.resolved(9);
  const timing = work.report([16, 17, 52]);
  const relay = createBayAuthority();
  relay.accept({ x: 0, z: 0 }, 0);
  const receipt = relay.accept({ x: 24, z: 0 }, 100);
  return { trial: trial.report(), arrivals: people.arrivals, chassis, gate, moon, timing, receipt };
}
