import * as T from 'three/webgpu';
import { lights } from 'three/tsl';
import type { BuiltPlace, Vec3d } from '../night-drive/contract';

type RoadLamp = { x: number; y: number; z: number; cd: number; r: number; g: number; b: number };

// Night Drive shades buildings and asphalt in its own lighting model.
// Feed the closest two fixtures to the sedan's physical materials, without
// lighting the road twice or changing the shader when a pole goes by.
export function sedanLights(scene: T.Scene, root: T.Group) {
  const pair = [new T.PointLight(), new T.PointLight()];
  const lighting = lights([...scene.children.filter((o): o is T.Light => o instanceof T.Light), ...pair]);
  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshPhysicalNodeMaterial) {
      o.material.lightsNode = lighting;
    }
  });

  return (
    origin: Vec3d,
    exposure: number,
    road: readonly RoadLamp[],
    place?: Pick<BuiltPlace, 'lights' | 'origin'>,
  ) => {
    // Town lamps are already relative and sorted. Canopy coordinates
    // are measured from the exit origin, with its yaw already applied.
    const bulbs = place
      ? place.lights
          .filter((l) => l.kind === 'canopy')
          .map((l) => {
            const [r, g, b] = l.color;
            const [x, y, z] = l.position;
            return {
              x: place.origin[0] - origin[0] + x,
              y: place.origin[1] - origin[1] + y,
              z: place.origin[2] - origin[2] + z,
              cd: l.candela,
              r,
              g,
              b,
              range: l.range,
            };
          })
          .filter((l) => distance(l) < l.range)
          .sort((a, b) => distance(a) - distance(b))
      : road;
    for (let i = 0; i < pair.length; i++) {
      const lamp = bulbs[i],
        point = pair[i];
      if (!lamp) {
        point.intensity = 0;
        continue;
      }
      point.color.setRGB(lamp.r, lamp.g, lamp.b);
      point.position.set(lamp.x, lamp.y, lamp.z);
      point.updateMatrixWorld();
      point.distance = place ? 14 : 32;
      point.intensity = lamp.cd * exposure;
    }
    return Math.min(bulbs.length, pair.length);
  };
}

function distance(lamp: RoadLamp) {
  return Math.hypot(lamp.x, lamp.y, lamp.z);
}
