import * as T from 'three/webgpu';
import { abs, cameraPosition, exp, float, fract, fwidth, length, max, min, mix, normalWorldGeometry, positionWorld, smoothstep, uniform, vec2, vec3 } from 'three/tsl';

/** 1 below `low`, 0 above `high`: a smoothstep whose edges stand the other way round has no defined result. */
const fall = (high: number, low: number, x: any) => float(1).sub(smoothstep(low, high, x)); // eslint-disable-line @typescript-eslint/no-explicit-any

/** Where a building stands while it is designed: a clear morning, a paved yard with a joint every five metres to judge
 * sizes by, and the shade that the walls lay on the ground. */
export function plot(scene: T.Scene) {
  const haze = vec3(0.71, 0.8, 0.84),
    centre = uniform(new T.Vector2()),
    half = uniform(new T.Vector2(1, 1));
  scene.backgroundNode = mix(haze, vec3(0.2, 0.42, 0.63), smoothstep(-0.02, 0.75, normalWorldGeometry.y));
  const at = positionWorld.xz,
    away = length(at.sub(cameraPosition.xz)),
    cell = at.div(5),
    width = fwidth(cell).max(1e-4),
    edge = min(fract(cell), float(1).sub(fract(cell))).div(width),
    joint = float(1).sub(min(edge.x, edge.y).min(1)).mul(fall(0.45, 0.05, max(width.x, width.y)));
  // Close to the wall it is darkest; the long side falls away from the sun.
  const q = abs(at.sub(centre).sub(vec2(half.x.mul(0.07), half.y.mul(-0.05)))).sub(half),
    out = length(max(q, vec2(0)));
  const shade = float(1).sub(exp(out.mul(-0.75)).mul(0.34)).sub(exp(out.mul(-0.12)).mul(0.16));
  const yard = mix(vec3(0.47, 0.49, 0.44), vec3(0.34, 0.37, 0.34), joint.mul(0.55)).mul(shade);
  const material = new T.MeshBasicNodeMaterial();
  material.colorNode = mix(yard, haze, smoothstep(40, 900, away));
  const ground = new T.Mesh(new T.CircleGeometry(2800, 48).rotateX(-Math.PI / 2), material);
  ground.position.y = -0.012;
  scene.add(ground);
  return {
    under(b: T.Box3) {
      centre.value.set((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
      half.value.set((b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2);
    },
    dispose() {
      ground.removeFromParent();
      ground.geometry.dispose();
      material.dispose();
    },
  };
}
