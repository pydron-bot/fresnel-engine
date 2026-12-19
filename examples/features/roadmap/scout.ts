import * as T from 'three/webgpu';
import { locomotion, FootLock } from '../../../src/experimental/locomotion';
import { solveTwoBone } from '../../../src/experimental/motion';

/** A small walking machine whose body samples two clips and feet solve in world space. */
export function makeScout(scene: T.Scene) {
  const shell = new T.MeshStandardMaterial({ color: 0xf3f4d3, metalness: 0.35, roughness: 0.4 });
  const frame = new T.MeshStandardMaterial({ color: 0x172737 });
  const light = new T.MeshBasicMaterial({ color: 0x55ffdf });
  const cube = new T.BoxGeometry();
  function part(material: T.Material, w: number, h: number, d: number) {
    const mesh = new T.Mesh(cube, material);
    mesh.scale.set(w, h, d);
    scene.add(mesh);
    return mesh;
  }
  const body = part(shell, 0.57, 0.38, 0.49);
  const visor = part(frame, 0.59, 0.16, 0.52);
  const lamp = part(light, 0.31, 0.055, 0.53);
  const legs = [-1, 1].map((sign) => ({
    sign,
    lock: new FootLock(),
    foot: part(frame, 0.17, 0.12, 0.31),
    upper: part(shell, 0.115, 0.39, 0.125),
    lower: part(frame, 0.09, 0.39, 0.09),
  }));
  const clips = [1, 0.65].map(
    (period, i) =>
      new T.AnimationClip('stride' + i, period, [
        new T.NumberKeyframeTrack(
          '.position[y]',
          [0, 0.25 * period, 0.5 * period, 0.75 * period, period],
          [0.84, 0.87 + i * 0.03, 0.84, 0.87 + i * 0.03, 0.84],
        ),
      ]),
  );
  const gait = locomotion(body, clips, [1, 2], { blendDuration: 0.1 });
  const up = new T.Vector3(0, 1, 0);
  function bone(mesh: T.Mesh, a: T.Vector3, b: T.Vector3) {
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  }
  body.position.set(0, 0.84, 3);
  let contacts = 0;
  return {
    step(dt: number, open: boolean) {
      if (!open) {
        body.position.z = 3;
        contacts = 0;
      }
      const walking = open && body.position.z > -3;
      if (walking) {
        body.position.z = Math.max(-3, body.position.z - dt * 1.6);
        contacts += gait.step(1.6, dt).length;
      }
      visor.position.copy(body.position);
      lamp.position.copy(body.position);
      for (const l of legs) {
        const phase = (gait.phase() + (l.sign > 0 ? 0.5 : 0)) % 1;
        const hip = body.position.clone().add(new T.Vector3(0.18 * l.sign, -0.12, 0));
        const pole = hip.clone().add(new T.Vector3(0, 0, -1));
        const target = new T.Vector3(hip.x, 0.06, hip.z);
        if (walking) {
          target.z -= 0.29 * Math.cos(phase * 2 * Math.PI);
          target.y += 0.17 * Math.max(0, -Math.sin(phase * 2 * Math.PI));
        }
        const pose =
          l.lock.sample('animation', walking && phase < 0.5, hip, target, pole, 0.39, 0.39) ??
          solveTwoBone(hip, target, pole, 0.39, 0.39);
        bone(l.upper, hip, pose.joint);
        bone(l.lower, pose.joint, pose.end);
        l.foot.position.copy(pose.end);
      }
      return contacts;
    },
    dispose: gait.dispose,
  };
}
