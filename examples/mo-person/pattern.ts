import * as T from 'three/webgpu';
import { joints, type Joint as Bone } from './follow';

import { inkCoordinates } from './lines';
// Model-space measurements in millimetres. X points to the character's left.
export type Point = [x: number, y: number, z: number];
export type Section = [y: number, halfWidth: number, depth: number, x?: number, z?: number];
export type Binding = Bone | ((p: Point) => [Bone, Bone, number]);
export const mix = T.MathUtils.lerp;
export const fade = T.MathUtils.smoothstep;

export class Pattern {
  private points: number[] = [];
  private colors: number[] = [];
  private ids: number[] = [];
  private weights: number[] = [];
  outline = false;
  private hull: number[] = [];
  private triangles: number[] = [];
  constructor(readonly close: boolean) {}

  surface(
    cols: number,
    rows: number,
    binding: Binding,
    color: number,
    at: (u: number, v: number, i: number, j: number) => Point,
    loop = false,
  ) {
    const c = new T.Color(color);
    const base = this.points.length / 3;
    const stride = loop ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < stride; i++) {
        const p = at(i / cols, j / rows, i, j);
        const [a, b, t] = typeof binding === 'string' ? ([binding, binding, 0] as const) : binding(p);
        this.points.push(p[0] * 0.001, p[1] * 0.001, p[2] * 0.001);
        this.ids.push(joints.indexOf(a), joints.indexOf(b), 0, 0);
        this.weights.push(1 - t, t, 0, 0);
        this.colors.push(c.r, c.g, c.b);
        if (i < cols && j < rows) {
          const k = base + j * stride + i,
            right = i + 1 === stride ? k + 1 - stride : k + 1;
          (this.outline ? this.hull : this.triangles).push(
            k,
            k + stride,
            right,
            right,
            k + stride,
            right + stride,
          );
        }
      }
    }
  }

  loft(binding: Binding, color: number, sections: Section[], sides = 10) {
    this.surface(
      this.close ? sides * 2 : sides,
      sections.length - 1,
      binding,
      color,
      (u, _v, _i, j) => {
        const [y, w, d, x = 0, z = 0] = sections[j],
          angle = u * 2 * Math.PI;
        return [x + w * Math.sin(angle), y, z + d * Math.cos(angle)];
      },
      true,
    );
  }

  // Tapered strokes with depth for the flyaways, piping and laces.
  stroke(binding: Binding, color: number, path: Point[], radius: number, end = radius, sides = 4) {
    const guide = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)));
    const steps = (path.length - 1) * (this.close ? 3 : 1);
    const frames = guide.computeFrenetFrames(steps, false);
    this.surface(
      sides,
      steps,
      binding,
      color,
      (u, t, _i, j) => {
        const a = u * 2 * Math.PI,
          r = mix(radius, end, t);
        return guide
          .getPointAt(t)
          .addScaledVector(frames.normals[j], r * Math.cos(a))
          .addScaledVector(frames.binormals[j], r * Math.sin(a))
          .toArray();
      },
      true,
    );
  }

  geometry(night = false, gameFit = false) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.ids, 4));
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.weights, 4));
    const coords = [];
    for (let i = 0; i < this.points.length; i += 3) {
      coords.push(
        ...inkCoordinates([this.points[i] * 1000, this.points[i + 1] * 1000, this.points[i + 2] * 1000], night),
      );
    }
    g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2));
    // Fit the game silhouette about the eye line and each grip, after
    // UV assignment. Props and the kitchen version keep real scale.
    if (gameFit && !this.close) {
      const pos = g.attributes.position;
      const p = new T.Vector3();
      const anchors = new Map([
        [joints.indexOf('head'), new T.Vector3(0, 1.4, 0)],
        [joints.indexOf('handL'), new T.Vector3(0.178, 0.7, 0)],
        [joints.indexOf('handR'), new T.Vector3(-0.178, 0.7, 0)],
      ]);
      for (let i = 0; i < pos.count; i++) {
        const key = joints[this.ids[i * 4]];
        const anchor = anchors.get(
          joints.indexOf(
            key === 'tail' || key === 'locks' || key === 'eyes' || key === 'smile' || key === 'brows'
              ? 'head'
              : key === 'fingers'
                ? 'handL'
                : key,
          ),
        );
        if (!anchor) continue;
        p.fromBufferAttribute(pos, i).sub(anchor).multiplyScalar(1.12).add(anchor);
        pos.setXYZ(i, p.x, p.y, p.z);
      }
    }
    g.setIndex(this.hull.concat(this.triangles));
    g.userData.hull = this.hull.length;
    g.computeVertexNormals();
    return g;
  }
}
