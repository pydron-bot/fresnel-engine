import * as T from 'three/webgpu';

export const unit = 1 / 3200;
export const xyz = (x: number, y: number, d: number) =>
  new T.Vector3(x * unit, (425 - y) * unit, (1200 - d) * unit);
export const lerp = T.MathUtils.lerp;
export const smooth = T.MathUtils.smoothstep;
export const clamp = (s: number) => Math.min(1, Math.max(0, s));
export function curve(keys: number[], values: number[], x: number) {
  let i = 0;
  while (i + 2 < keys.length && keys[i + 1] < x) i++;
  const j = i + 1,
    l = Math.max(0, i - 1),
    r = Math.min(keys.length - 1, j + 1);
  const h = keys[j] - keys[i],
    t = clamp((x - keys[i]) / h);
  const tangent = (a: number, b: number, c: number) => {
    const d = (values[b] - values[a]) / (keys[b] - keys[a] || 1);
    const e = (values[c] - values[b]) / (keys[c] - keys[b] || 1);
    return d * e > 0 ? (2 * d * e) / (d + e) : 0;
  };
  return (
    lerp(values[i], values[j], t * t * (3 - 2 * t)) +
    h * t * (1 - t) * ((1 - t) * tangent(l, i, j) - t * tangent(i, j, r))
  );
}
export type Vertex = {
  p: T.Vector3;
  uv?: number[];
  color?: T.Color;
  side?: number[];
  smile?: T.Vector3;
  blink?: T.Vector3;
  seal?: T.Vector3;
  gaze?: number;
  follow?: number;
  arm?: number;
};
export type Pose = { smile: number; blink: number; look: number; turn: number };
export class Surface {
  vertices: Vertex[] = [];
  indices: number[] = [];
  grid(
    cols: number,
    rows: number,
    point: (u: number, v: number, i: number, j: number) => Vertex,
    reverse = false,
  ) {
    const offset = this.vertices.length;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        const vertex = point(u, v, i, j);
        vertex.uv ??= [u, 1 - v];
        this.vertices.push(vertex);
        if (i && j) {
          const c = offset + j * (cols + 1) + i,
            b = c - cols - 1,
            a = b - 1,
            d = c - 1;
          if (reverse) this.indices.push(a, b, d, d, b, c);
          else this.indices.push(a, d, b, b, d, c);
        }
      }
  }
  build(material: T.Material, name: string, follow = 1) {
    const g = new T.BufferGeometry();
    const attr = (key: string, n: number, read: (v: Vertex) => number[]) =>
      g.setAttribute(key, new T.Float32BufferAttribute(this.vertices.flatMap(read), n));
    attr('position', 3, (v) => v.p.toArray());
    attr('uv', 2, (v) => v.uv ?? [0, 0]);
    if (this.vertices.some((v) => v.side)) attr('portraitSide', 3, (v) => v.side ?? [0, 0, 0]);
    if (this.vertices.some((v) => v.color)) attr('color', 3, (v) => v.color?.toArray() ?? [1, 1, 1]);
    if (this.vertices.some((v) => v.arm)) attr('armWeight', 1, (v) => [v.arm ?? 0]);
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    const pos = g.attributes.position,
      uv = g.attributes.uv;
    const offset = xyz(0, 590, 1170);
    const rigid = this.vertices.every(
      (v) => v.follow === undefined && !v.blink && !v.smile && v.gaze === undefined,
    );
    function pose({ smile, blink, look, turn }: Pose) {
      if (rigid) {
        mesh.rotation.y = turn * follow;
        mesh.position.copy(offset).sub(offset.clone().applyQuaternion(mesh.quaternion));
        return;
      }
      const p = new T.Vector3();
      let changedUV = false;
      for (let i = 0; i < pos.count; i++) {
        const v = vertices[i];
        p.copy(v.p);
        if (v.smile) p.addScaledVector(v.smile, smile);
        if (v.blink) p.addScaledVector(v.blink, blink);
        if (v.seal && blink) p.addScaledVector(v.seal, smile * blink);
        if (v.gaze) {
          uv.setX(i, v.uv![0] - v.gaze * look);
          changedUV = true;
        }
        const a = turn * (v.follow ?? follow),
          c = Math.cos(a),
          s = Math.sin(a);
        pos.setXYZ(i, c * p.x + s * (p.z - offset.z), p.y, offset.z + c * (p.z - offset.z) - s * p.x);
      }
      pos.needsUpdate = true;
      if (changedUV) uv.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    }
    const vertices = this.vertices;
    return { mesh, pose, vertices };
  }
}
export function canvasMap(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
