// #region marble
import * as THREE from 'three/webgpu';
import { InterpolatedPose } from 'fresnel-engine';

const axle = new THREE.Vector3(0, 0, -1); // what it rolls round

export class Marble {
  pose = new InterpolatedPose(); // the last two places
  place = new THREE.Vector3(-7, 1, 0);
  turn = new THREE.Quaternion();
  speed = 6; // meters a second
  constructor(readonly mesh: THREE.Object3D) {
    this.pose.commit(this.place, this.turn, 0);
    this.pose.snap(); // or it would slide in from 0, 0, 0
  }

  step(dt: number): void {
    this.pose.capturePrevious(); // where it was
    this.place.x += this.speed * dt;
    if (Math.abs(this.place.x) > 7) this.speed = -6 * Math.sign(this.place.x);
    this.turn.setFromAxisAngle(axle, this.place.x);
    this.pose.commit(this.place, this.turn, 0); // where it is
  }
  draw(alpha: number): void {
    this.pose.apply(this.mesh, alpha); // somewhere between the two
  }
}
// #endregion marble

/** Puts it somewhere else at once, without a glide across the screen. */
export function jumpTo(marble: Marble, x: number, z = 0): void {
  marble.place.set(x, 1, z);
  marble.pose.commit(marble.place, marble.turn, 0);
  marble.pose.snap();
}
