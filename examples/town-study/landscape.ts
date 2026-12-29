import * as T from 'three/webgpu';
import { texture } from 'three/tsl';
import { SeededRandom } from '../../src/core/random';
import type { Junction } from '../../src/experimental/townPlan';
import type { townBlocks } from '../../src/experimental/townBlocks';
import type { RouteService } from '../night-drive/contract';
import { exit, exitLand } from './land';
import { survey } from './survey';

export const datum = 328;
type Road = { path: Junction[]; width: number; style: 'ramp' | 'highway' | 'main' | 'lane' };
export function landscape(
  service: RouteService,
  plan: ReturnType<typeof townBlocks>,
  small: boolean,
  shade: T.Node<'vec3'>,
) {
  const land = exitLand(service),
    site = survey(land);
  const roads: Road[] = [];
  for (const way of ['wb', 'eb'] as const) {
    const path = Array.from({ length: 161 }, (_, i) =>
      site.local(service.sample({ way, s: land.station - 480 + i * 6, offset: 0 }).position),
    );
    roads.push({ path, width: 10, style: 'highway' });
  }
  const tips: Junction[] = [];
  for (const way of service.getExit(exit)!.ramps) {
    const { length } = service.getRamp(way)!;
    const path = Array.from({ length: 73 }, (_, i) =>
      site.local(service.sample({ way, s: (length * i) / 72, offset: 0 }).position),
    );
    roads.push({ path, width: 5, style: 'ramp' });
    tips.push(path.at(-1)!);
  }
  roads.push({ path: tips, width: 6, style: 'ramp' });
  for (const s of plan.streets) roads.push({ path: [s.a, s.b], width: s.width, style: s.main ? 'main' : 'lane' });

  // One continuous grade. Blend cut and fill out into the native heights on the shoulders.
  const width = 560,
    depth = 640,
    left = -280,
    near = -72,
    step = 2;
  const grid = new T.PlaneGeometry(width, depth, width / step, depth / step)
    .rotateX(-Math.PI / 2)
    .translate(0, 0, -near - depth / 2);
  const position = grid.getAttribute('position');
  for (let i = 0; i < position.count; i++)
    position.setY(i, site.height(position.getX(i), -position.getZ(i)) - datum);
  function grade(
    x: number,
    z: number,
    dx: number,
    dz: number,
    apron: number,
    height: (x: number, z: number) => number,
  ) {
    for (
      let v = Math.max(near, Math.floor((z - dz - apron) / step) * step);
      v <= Math.min(near + depth, z + dz + apron);
      v += step
    ) {
      for (
        let u = Math.max(left, Math.floor((x - dx - apron) / step) * step);
        u <= Math.min(left + width, x + dx + apron);
        u += step
      ) {
        const i = ((near + depth - v) / step) * (width / step + 1) + (u - left) / step;
        const blend = T.MathUtils.clamp(1 - Math.max(Math.abs(u - x) - dx, Math.abs(v - z) - dz) / apron, 0, 1);
        position.setY(i, T.MathUtils.lerp(position.getY(i), height(u, v) - datum, blend));
      }
    }
  }
  for (const { path, width } of roads)
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        dx = b.x - a.x,
        dz = b.z - a.z;
      grade((a.x + b.x) / 2, (a.z + b.z) / 2, (Math.abs(dx) + width) / 2, (Math.abs(dz) + width) / 2, 4, (x, z) =>
        T.MathUtils.lerp(
          a.y,
          b.y,
          T.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1),
        ),
      );
    }
  for (const lot of plan.lots) grade(lot.x, lot.z, lot.halfX, lot.halfZ, 3, () => lot.y);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = small ? 2048 : 4096;
  const c = canvas.getContext('2d')!;
  c.scale(canvas.width / width, -canvas.height / depth);
  c.translate(-left, -near - depth);
  const rect = (x: number, z: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x - w / 2, z - h / 2, w, h);
  };
  const rng = new SeededRandom(plan.seed);
  rect(0, 248, width, depth, '#98ac6b');
  for (let i = 0; i < 20000; i++)
    rect(
      rng.range(left, -left),
      rng.range(near, near + depth),
      rng.range(1, 16),
      rng.range(1, 8),
      rng.next() < 0.5 ? '#e5c56e14' : '#315f5711',
    );
  for (const { x, z, halfX, halfZ, recipe, turn, access } of plan.lots) {
    const commercial = ['motel', 'fuel', 'diner'].includes(recipe.kind);
    c.save();
    c.translate(x, z);
    c.rotate(turn);
    const side = x !== access.x,
      w = side ? halfZ : halfX,
      d = side ? halfX : halfZ;
    const reach = Math.hypot(x - access.x, z - access.z);
    rect(0, 0, w * 2, d * 2, rng.next() < 0.5 ? '#89a96a' : '#9bb774');
    if (commercial) {
      rect(0, (d - reach) / 2, w * 2 - 2, d + reach, '#888782');
      if (recipe.kind !== 'fuel')
        for (let i = -4; i <= 4; i++) rect(i * 2.9, -recipe.depth / 2 - 5, 0.21, 4.8, '#eae3c8');
    } else {
      rect(0, -reach / 2, recipe.kind === 'shop' ? w * 2 : 2.2, reach, '#c5bfa9');
      if (recipe.kind === 'keys' || recipe.kind === 'cabin') rect(w - 1.8, -reach / 2, 3, reach + 5, '#c5bfa9');
    }
    rect(0, 0, recipe.width + 1, recipe.depth + 1, '#52473688');
    c.restore();
  }
  function stroke(road: Road, size: number, color: string, dash: number[] = []) {
    c.beginPath();
    for (const p of road.path) c.lineTo(p.x, p.z);
    c.strokeStyle = color;
    c.lineCap = 'round';
    c.lineWidth = size;
    c.setLineDash(dash);
    c.stroke();
  }
  for (const r of roads) stroke(r, r.width + (r.style === 'main' ? 4 : 1.6), '#c8c1ac');
  for (const r of roads) stroke(r, r.width, r.style === 'highway' ? '#505255' : '#616164');
  for (const r of roads) {
    if (r.style === 'main') stroke(r, 0.29, '#e6b24a');
    if (r.style === 'highway') stroke(r, 0.25, '#e8e7da', [4, 8]);
  }
  for (const { b } of plan.spine) {
    rect(b.x, b.z, 8, 7, '#616164');
    for (let j = -3; j <= 3; j++) rect(j, b.z - 5, 0.55, 2, '#efeee4');
  }
  // Joint lines along the walks, breaks for the crossings and wheel wear in the lanes.
  for (const { a, b } of plan.spine) {
    for (const side of [-1, 1]) {
      for (let z = a.z + 5; z < b.z - 5; z += 2.5) rect(5 * side, z, 2, 0.15, '#938d7d');
      for (const x of [1.25, 2.7]) rect(x * side, (a.z + b.z) / 2, 0.66, b.z - a.z - 9, '#292a3230');
      rect(3.77 * side, (a.z + b.z) / 2, 0.17, b.z - a.z - 9, '#ede8ca');
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new T.MeshBasicNodeMaterial();
  mat.colorNode = texture(map).rgb.mul(shade);
  const ground = new T.Mesh(grid, mat);
  ground.receiveShadow = true;
  // The walk follows the actual triangles, including the grade into each forecourt.
  function elevation(x: number, z: number) {
    const u = (x - left) / step,
      v = (near + depth - z) / step;
    const i = Math.floor(u),
      j = Math.floor(v),
      col = u - i,
      row = v - j;
    const stride = width / step + 1,
      k = j * stride + i;
    const a = position.getY(k),
      b = position.getY(k + stride),
      c = position.getY(k + 1),
      d = position.getY(k + stride + 1);
    return col + row <= 1 ? a + (c - a) * col + (b - a) * row : d + (b - d) * (1 - col) + (c - d) * (1 - row);
  }
  return { ground, elevation };
}
