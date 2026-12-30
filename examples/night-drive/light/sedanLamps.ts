import { PointLight } from 'three/webgpu';
import type { BuiltPlace, PlaceLightSpec, Vec3d } from '../contract';
import type { ExtraLamp } from '../world/exitTownHost';

// These two lights are private to the paint material. Reuse them on every
// vehicle change and floating-origin shift. Never add them to the scene.
export class SedanLamps {
  readonly pair = [new PointLight(0xffffff, 0), new PointLight(0xffffff, 0)];

  update(
    origin: Vec3d,
    exposure: number,
    road: readonly ExtraLamp[],
    lot?: Pick<BuiltPlace, 'lights' | 'origin'>,
  ) {
    let first: PlaceLightSpec | undefined;
    let second: PlaceLightSpec | undefined;
    if (lot) {
      let a = Infinity,
        b = Infinity;
      for (const lamp of lot.lights) {
        if (lamp.kind !== 'canopy') continue;
        const x = lot.origin[0] - origin[0] + lamp.position[0];
        const y = lot.origin[1] - origin[1] + lamp.position[1];
        const z = lot.origin[2] - origin[2] + lamp.position[2];
        const d = x * x + y * y + z * z;
        if (d >= lamp.range ** 2 || d >= b) continue;
        if (d < a) {
          second = first;
          b = a;
          first = lamp;
          a = d;
        } else {
          second = lamp;
          b = d;
        }
      }
    }
    // Town already supplies a sorted camera-relative list for traffic.
    for (let i = 0; i < 2; i++) {
      const light = this.pair[i];
      const canopy = i === 0 ? first : second;
      const pole = road[i];
      if (lot && canopy) {
        light.position.fromArray(canopy.position);
        light.position.x += lot.origin[0] - origin[0];
        light.position.y += lot.origin[1] - origin[1];
        light.position.z += lot.origin[2] - origin[2];
        light.color.setRGB(...canopy.color);
        light.distance = canopy.range;
        light.intensity = canopy.candela * exposure;
      } else if (!lot && pole) {
        light.position.set(pole.x, pole.y, pole.z);
        light.color.setRGB(pole.r, pole.g, pole.b);
        light.distance = 32;
        light.intensity = pole.cd * exposure;
      } else {
        light.intensity = 0;
        continue;
      }
      light.updateMatrixWorld();
    }
  }
}
