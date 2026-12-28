import { Parts, type Face } from '../../../src/experimental/buildings/parcel';
import { face, type Brand } from '../ads/face';
import type {
  BuiltPlace,
  QualityTier,
  Vec3d,
  PlaceLightSpec,
  LitWindowSpec,
  PlaceMeshChunk,
  PlaceSignSpec,
} from '../contract';

export type Point = [number, number, number];
export type Rect = [x: number, z: number, halfWidth: number, halfDepth: number];
export type Kit = 'country' | 'town' | 'truck' | 'suburb' | 'city' | 'arrival';
export interface Plan {
  exitId: string;
  origin: Vec3d;
  yaw: number;
  tier: QualityTier;
  kit: Kit;
}
export interface Lot {
  yaw: number;
  kit: Kit;
  boundary: Rect;
  solid: Rect[];
  pumps: Rect[];
}
export type Packet = Omit<BuiltPlace, 'dispose'> & { lot: Lot };
export type Place = Packet & Pick<BuiltPlace, 'dispose'>;
type Surface =
  | 'asphalt'
  | 'brick'
  | 'metal'
  | 'roof'
  | 'concrete'
  | 'glass_dark'
  | 'glass_lit'
  | 'canopy'
  | 'siding'
  | 'barrier'
  | 'glazing';
export function rotate([x, y, z]: Vec3d, a: number): Point {
  return [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)];
}
const warm: Point = [1, 0.69, 0.39],
  cool: Point = [0.81, 0.92, 1];
type SurfaceFace = Face & { glow: number };
export class Site {
  private layers = new Map<Surface, SurfaceFace[]>();
  private parts = new Parts(1);
  readonly windows: LitWindowSpec[] = [];
  readonly lights: PlaceLightSpec[] = [];
  readonly signs: PlaceSignSpec[] = [];
  readonly lot: Lot;
  readonly phone: boolean;
  constructor(
    readonly plan: Plan,
    area: Rect,
  ) {
    this.phone = plan.tier === 'phone' || plan.tier === 'low';
    this.lot = { kit: plan.kit, yaw: plan.yaw, boundary: area, solid: [], pumps: [] };
  }
  private flush(key: Surface, glow: number) {
    let layer = this.layers.get(key);
    if (!layer) this.layers.set(key, (layer = []));
    for (const f of this.parts.faces) layer.push(Object.assign(f, { glow }));
    this.parts.faces.length = 0;
  }
  box(key: Surface, color: number, x: number, y: number, z: number, w: number, h: number, d: number, glow = 0) {
    this.parts.block(color, x, y, z, w, h, d);
    this.flush(key, glow);
  }
  quad(key: Surface, color: number, vertices: Point[], glow = 0) {
    this.parts.face(color, vertices);
    this.flush(key, glow);
  }
  solid(x: number, z: number, w: number, d: number) {
    this.lot.solid.push([x, z, w / 2, d / 2]);
  }
  pane(x: number, y: number, z: number, w: number, h: number, lit: boolean) {
    this.box(lit ? 'glass_lit' : 'glass_dark', lit ? 0xffda96 : 0x253b51, x, y, z, w, h, 0.05, lit ? 5 : 0.12);
    if (lit)
      this.windows.push({ position: [x, y, z], normal: [0, 0, 1], size: [w, h], luminance: 5, color: warm });
  }
  lamp(
    kind: PlaceLightSpec['kind'],
    x: number,
    y: number,
    z: number,
    power: number,
    range: number,
    amber = false,
  ) {
    this.lights.push({
      position: [x, y, z],
      kind,
      color: amber ? warm : cool,
      candela: power,
      range,
      direction: [0, -1, 0],
    });
  }
  board(brand: Brand, x: number, y: number, z: number, w: number, yaw = 0) {
    const id = this.plan.exitId + '-' + this.signs.length;
    const position = rotate([x, y, z], this.plan.yaw),
      size = [w, w / 4] as const;
    yaw += this.plan.yaw;
    this.signs.push({
      id,
      position,
      yaw,
      size,
      ad: {
        ...face(brand, '', '', 0, 'shop', true),
        id,
        size,
        placement: {
          kind: 'world',
          position: [
            this.plan.origin[0] + position[0],
            this.plan.origin[1] + y,
            this.plan.origin[2] + position[2],
          ],
          heightY: 0,
          yaw,
          mount: 'wall',
        },
      },
    });
  }
  // Square metres per texture repeat are independent of block dimensions.
  finish(): Packet {
    const { exitId, origin, yaw, tier } = this.plan;
    const turn = (p: Vec3d) => rotate(p, yaw);
    const transferables: ArrayBuffer[] = [],
      meshes: PlaceMeshChunk[] = [];
    for (const [material, faces] of this.layers) {
      const positions = new Float32Array(faces.length * 12),
        normals = new Float32Array(positions.length),
        colors = new Float32Array(positions.length),
        uvs = new Float32Array(faces.length * 8);
      const indices =
        faces.length * 4 < 65536 ? new Uint16Array(faces.length * 6) : new Uint32Array(faces.length * 6);
      let n = 0,
        j = 0;
      for (const { color, p, glow } of faces) {
        const [a, b, c] = p,
          u = b.map((v, i) => v - a[i]),
          v = c.map((t, i) => t - a[i]);
        const normal: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const len = Math.hypot(...normal) || 1;
        const worldNormal = turn([normal[0] / len, normal[1] / len, normal[2] / len]);
        const top = Math.abs(normal[1]) > len * 0.7,
          side = Math.abs(normal[0]) > len * 0.7;
        const tint = [16, 8, 0].map((k) => (((color >> k) & 255) / 255) ** 2.2);
        indices.set([n, n + 1, n + 2, n, n + 2, n + 3], j);
        j += 6;
        for (const pt of p) {
          const [x, y, z] = pt;
          positions.set(turn(pt), 3 * n);
          normals.set(worldNormal, 3 * n);
          uvs.set([(side ? z : x) / 4, (top ? z : y) / 4], 2 * n);
          let r = 0.027,
            g = 0.039,
            b = 0.069;
          if (!glow)
            for (const light of this.lights) {
              const dx = x - light.position[0],
                dy = y - light.position[1],
                dz = z - light.position[2];
              const d = dx * dx + dy * dy + dz * dz;
              if (d >= light.range ** 2 || dy > 0.2) continue;
              const k = (0.018 * light.candela * (1 - d / light.range ** 2) ** 2) / (d + 2);
              r += k * light.color[0];
              g += k * light.color[1];
              b += k * light.color[2];
            }
          if (material === 'asphalt') {
            let ao = 1;
            for (const [cx, cz, w, d] of this.lot.solid) {
              const dist = Math.max(Math.abs(x - cx) - w, Math.abs(z - cz) - d);
              if (dist < 2) ao = Math.min(ao, 0.22 + 0.39 * Math.max(0, dist));
            }
            r *= ao;
            g *= ao;
            b *= ao;
          }
          const e = glow * 0.09;
          colors.set([tint[0] * (e || r), tint[1] * (e || g), tint[2] * (e || b)], 3 * n);
          n++;
        }
      }
      transferables.push(positions.buffer, normals.buffer, colors.buffer, uvs.buffer, indices.buffer);
      meshes.push({ id: exitId + '-' + material, material, positions, normals, colors, uvs, indices });
    }
    return {
      exitId,
      origin,
      tier,
      meshes,
      transferables,
      lot: this.lot,
      signs: this.signs,
      ads: [],
      windows: this.windows.map((w) => ({ ...w, position: turn(w.position), normal: turn(w.normal) })),
      lights: this.lights.map((l) => ({ ...l, position: turn(l.position) })),
    };
  }
}
