import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { AnimalWalker, ANIMAL_BONE_PARENTS as parents } from '../../../src/experimental/animals';
import { moves, parameters, scaleOf, type Design } from './design';

// The gait solver produces skin matrices. Undo the bind offset, then
// express each joint in its parent's frame for a standard glTF animation.
export function animalClips(d: Design) {
  const p = parameters(d),
    walker = new AnimalWalker(p);
  const scale = scaleOf(d);
  const bind = walker.skeleton.restPos.map((v) => new Vector3(v.x, v.y, v.z));
  const world = bind.map(() => new Matrix4());
  const local = new Matrix4(),
    pos = new Vector3(),
    rot = new Quaternion(),
    unit = new Vector3(1, 1, 1);
  function resting(sleep: boolean, phase: number) {
    const h = p.shoulderHeight,
      breath = Math.sin(phase * Math.PI * 2) * 0.009;
    const paws = p.footBlend > 0.5;
    const low = sleep || !paws;
    const hip = h * (paws ? 0.21 : 0.28);
    const spine = low ? -0.04 : -0.68;
    const base = bind[0].clone();
    base.y = hip;
    const xAxis = new Vector3(1, 0, 0);
    function pivot(i: number, from: number, angle: number) {
      const t = bind[i]
        .clone()
        .sub(bind[from])
        .applyAxisAngle(xAxis, angle)
        .add(new Vector3().setFromMatrixPosition(world[from]));
      world[i].makeRotationX(angle).setPosition(t);
    }
    world[0].makeRotationX(spine).setPosition(base);
    for (let i = 1; i <= 3; i++) pivot(i, i - 1, spine - breath);
    const bow = sleep ? Math.min(p.neckPitchRad + 0.32, 1.65) : 0.08 + breath;
    pivot(4, 3, bow);
    pivot(5, 4, bow);
    world[3].makeRotationX(bow).setPosition(new Vector3().setFromMatrixPosition(world[3]));
    const head = new Vector3().setFromMatrixPosition(world[5]);
    head.y = Math.max(head.y, p.headHeight * 0.69);
    world[5].makeRotationX(sleep ? 0.18 : 0).setPosition(head);
    // Tail rests along the ground. The joints follow the slope of the dock.
    for (let i = 6; i < 9; i++) {
      pivot(i, parents[i], i === 6 ? 0 : -p.tailPitchRad - 0.28);
      const tail = new Vector3().setFromMatrixPosition(world[i]);
      tail.y = Math.max(tail.y, p.tailWidth * 1.2);
      world[i].setPosition(tail);
    }
    for (const first of [9, 13, 17, 21]) {
      const front = first < 17;
      pivot(first, parents[first], spine);
      const start = new Vector3().setFromMatrixPosition(world[first]);
      const folded = low || !front;
      const points = [start];
      // Front paws stretch forward, hocks fold under the rump. Hooves
      // fold under the chest even for Sit, as they do at rest in pasture.
      for (let k = 1; k <= 3; k++) {
        const pt = bind[first + k].clone();
        if (folded) {
          const dir = front ? 1 : -1;
          const offset = front && paws ? [0, 0.04, 0.36, 0.52] : [0, -0.19, 0.09, -0.14];
          pt.z = start.z + h * dir * offset[k];
          pt.y = [0, 0.14, 0.071, 0][k] * h;
          pt.x *= front ? 1.12 : 1.38;
        } else {
          pt.y *= start.y / bind[first].y;
          pt.z += start.z - bind[first].z;
        }
        points.push(pt);
      }
      for (let k = 0; k < 3; k++) {
        const from = bind[first + k + 1]
          .clone()
          .sub(bind[first + k])
          .normalize();
        const to = points[k + 1].clone().sub(points[k]).normalize();
        world[first + k].makeRotationFromQuaternion(rot.setFromUnitVectors(from, to)).setPosition(points[k]);
      }
      world[first + 3].makeTranslation(points[3]);
    }
  }
  const clips = moves.map((name) => {
    const count = name === 'Stand' ? 1 : name === 'Sit' || name === 'Sleep' ? 8 : 24;
    const seconds = { Walk: 1.04, Trot: 0.69, Run: 0.48, Stand: 2, Sit: 2.8, Sleep: 3.7 }[name];
    const time = Float32Array.from({ length: count + 1 }, (_, j) => (seconds * j) / count);
    const tracks = bind.map(() => ({
      position: new Float32Array(time.length * 3),
      rotation: new Float32Array(time.length * 4),
    }));
    for (let j = 0; j <= count; j++) {
      const phase = (j % count) / count;
      if (name === 'Sit' || name === 'Sleep') resting(name === 'Sleep', phase);
      else {
        walker.poseAtPhase(
          phase,
          ({ Stand: 'stand', Walk: 'walk', Trot: 'trot', Run: 'run' } as const)[name],
          0,
        );
        world.forEach((m, i) =>
          m.fromArray(walker.skinMatrices, i * 16).multiply(local.makeTranslation(bind[i])),
        );
      }
      tracks.forEach(({ position, rotation }, i) => {
        if (parents[i] < 0) local.copy(world[i]);
        else local.copy(world[parents[i]]).invert().multiply(world[i]);
        local.decompose(pos, rot, unit);
        pos.multiplyScalar(scale).toArray(position, j * 3);
        rot.normalize().toArray(rotation, j * 4);
        if (j && rot.dot(new Quaternion().fromArray(rotation, (j - 1) * 4)) < 0)
          for (let k = 0; k < 4; k++) rotation[j * 4 + k] *= -1;
      });
    }
    return { name, time, tracks };
  });
  return { clips, bind: bind.map((v) => v.multiplyScalar(scale)) };
}
