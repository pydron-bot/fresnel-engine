import * as T from 'three/webgpu';
export type P = [number, number, number];

export const sheet = 0xf2dab0,
  shadow = 0xb28b61,
  gold = 0xffbe45,
  wine = 0x982619;
export const plus = (p: P, x: number, y: number, z: number): P => [p[0] + x, p[1] + y, p[2] + z];

// Keep the folded faces flat. Colors, rules and worn edges go into
// one vertex buffer per enemy, including the jaw hinge on the flock.
export class Paper {
  private points: number[] = [];
  private colors: number[] = [];
  private joints: number[] = [];
  hinge = 0;
  face(color: number, ...points: P[]) {
    const c = new T.Color(color);
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [points[0], points[i], points[i + 1]]) {
        this.points.push(...p);
        this.colors.push(c.r, c.g, c.b);
        this.joints.push(this.hinge);
      }
    }
  }
  box(color: number, p: P, w: number, h: number, d: number, bevel = 0) {
    const side = (x: number, y: number, z: number) => plus(p, (x * w) / 2 - bevel * y, (y * h) / 2, (z * d) / 2);
    for (const s of [-1, 1]) {
      this.face(color, side(s, 1, 1), side(s, 1, -1), side(s, -1, -1), side(s, -1, 1));
      this.face(color, side(1, s, 1), side(1, s, -1), side(-1, s, -1), side(-1, s, 1));
      this.face(color, side(1, 1, s), side(1, -1, s), side(-1, -1, s), side(-1, 1, s));
    }
  }
  ring(color: number, p: P, radius: number, r: number, n = 8) {
    for (let i = 0; i < n; i++) {
      const at = (j: number, size: number) =>
        plus(p, size * Math.cos((j * 2 * Math.PI) / n), size * Math.sin((j * 2 * Math.PI) / n), 0);
      this.face(color, at(i, radius), at(i + 1, radius), at(i + 1, r), at(i, r));
    }
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    if (this.joints.some((x) => x !== 0)) g.setAttribute('hinge', new T.Float32BufferAttribute(this.joints, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
