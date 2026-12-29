import * as T from 'three/webgpu';
import { attribute, uniform, instanceIndex, positionGeometry, positionLocal, vec3 } from 'three/tsl';
import { Paper, sheet, shadow, gold, wine, type P } from './paper';

export function whispers() {
  const g = new Paper();
  for (const side of [-1, 1]) {
    for (const jaw of [-1, 1]) {
      g.hinge = jaw;
      const hinge: P = [side * 0.3, 0, 0],
        ridge: P = [0, jaw * 0.144, 0.078],
        nose: P = [0, 0, 0.197];
      g.face(jaw === side ? sheet : 0xffebc5, hinge, ridge, nose);
      g.face(shadow, hinge, [0, 0, -0.06], ridge);
      g.face(0x531119, hinge, nose, [0, jaw * 0.003, -0.06]);
      // Ruled paper and a gold cut edge cling to the moving folds.
      const ink = (u: number, t: number): P => [
        side * 0.299 * u,
        jaw * (t * (1 - u) * 0.144 + 0.002),
        (0.197 - 0.119 * t) * (1 - u) + 0.002,
      ];
      for (const t of [0.36, 0.73]) g.face(wine, ink(0, t), ink(0.86, t), ink(0.86, t + 0.046), ink(0, t + 0.046));
      g.face(gold, ink(0, 0), ink(1, 0), ink(0.96, 0.066), ink(0, 0.066));
    }
    g.hinge = 0;
    const a: P = [side * 0.295, 0, 0],
      b: P = [side * 0.376, 0.06, -0.065],
      c: P = [side * 0.34, 0.214, 0.016],
      d: P = [side * 0.548, 0.341, -0.096],
      e: P = [side * 0.452, 0.128, -0.114];
    g.face(shadow, a, b, c);
    g.face(sheet, b, c, d);
    g.face(0xe8c79b, b, d, e);
    g.face(
      wine,
      [side * 0.35, 0.17, -0.002],
      [side * 0.462, 0.237, -0.059],
      [side * 0.466, 0.25, -0.058],
      [side * 0.35, 0.18, 0],
    );
  }
  const geometry = g.build();
  geometry.boundingSphere!.radius += 0.18;
  const material = new T.MeshStandardNodeMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.9,
    flatShading: true,
  });
  const clock = uniform(0);
  // Rotate the folded halves about the line through the two hinges.
  // instanceIndex staggers the flock without streaming per-frame vertices.
  const phase = clock.mul(5.4).add(instanceIndex.toFloat().mul(2.39996));
  const angle = phase.sin().add(1).mul(0.31).mul(attribute('hinge', 'float'));
  const c = angle.cos(),
    s = angle.sin(),
    p = positionGeometry;
  // Three applies the instance transform before positionNode. Writing
  // object-space coordinates there would stack every mouth at the origin.
  const setup = material.setupPosition.bind(material);
  material.setupPosition = (builder) => {
    positionLocal.assign(vec3(p.x, p.y.mul(c).add(p.z.mul(s)), p.z.mul(c).sub(p.y.mul(s))));
    return setup(builder);
  };
  const mesh = new T.InstancedMesh(geometry, material, 10);
  mesh.name = 'Whispers';
  return {
    mesh,
    setTime(seconds: number) {
      clock.value = seconds;
    },
  };
}
