import { ArticulatedHumanoid, DmsSupervisor } from 'fresnel-engine/characters';
import * as x from 'fresnel-engine/experimental';
import body from 'fresnel-engine/human.body';
import { Vector3 } from 'three/webgpu';

/** A tall and a heavy person from one file, each with their own weights and strength, take the same shove. In a game, fetch the file (`fresnel-engine/human.body?url`). */
export function twoBuilds() {
  const model = new x.BodyModel(body.slice().buffer);
  return ([{ height: 1.93, weight: -0.2 }, { height: 1.74, weight: 1.8 }] satisfies x.BodyBuild[]).map((build) => {
    const person = new x.MeasuredPerson(model, build), shape = x.measureBody(person), rig = new ArticulatedHumanoid(undefined, undefined, x.bodyMeasures(person, shape)), dms = new DmsSupervisor(rig);
    dms.tunables.load(x.MEASURED_BODY_TUNE);
    for (let i = 0; i < 240; i++) {
      if (i === 30) rig.applyImpulseAtBody(2, new Vector3(0, 0, 45));
      dms.step(1 / 60, { heightAt: () => 0 });
    }
    return { kg: Math.round(rig.totalMass), strength: +x.bodyStrength(person, shape).toFixed(2), head: +rig.bodies[4].pos.y.toFixed(2) };
  });
}
