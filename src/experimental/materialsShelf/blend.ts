import * as T from 'three/webgpu';
import {
  abs,
  clamp,
  float,
  mix,
  max,
  min,
  normalGeometry,
  normalWorldGeometry,
  positionLocal,
  select,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  mx_noise_float,
} from 'three/tsl';
import { brushSize, type Stratum } from './stack';
import type { ShelfSample } from './shelfMaterial';

// TSL inference varies by backend. All mask calculations return a single scalar node.
type N = any;
export function chart(kind: 'box' | 'uv'): N {
  if (kind === 'uv') return uv();
  // BoxGeometry has six overlapping UV islands. Pack opposite faces in two rows.
  const n: N = normalGeometry;
  const x = select(
    abs(n.x).greaterThan(0.5),
    float(0),
    select(abs(n.y).greaterThan(0.5), float(1), float(2)),
  );
  const y = select(n.x.add(n.y).add(n.z).greaterThan(0), float(1), float(0));
  return vec2(x, y).add(uv().mul(0.966).add(0.017)).div(vec2(3, 2));
}
export function paintMap(value = '') {
  const a = new Uint8Array(brushSize ** 2);
  for (let i = 0; i < a.length; i++) a[i] = 17 * parseInt(value[i] ?? '0', 16);
  const tex = new T.DataTexture(a, brushSize, brushSize, T.RedFormat);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
function mask(kind: Stratum['mask'], local: N, coverage: T.Texture | undefined, under: N): N {
  const d: N = abs(local.sub(0.5)).mul(2);
  const hi = max(d.x, max(d.y, d.z)),
    lo = min(d.x, min(d.y, d.z));
  const edge = d.x.add(d.y).add(d.z).sub(hi).sub(lo);
  switch (kind) {
    case 'paint':
      return texture(coverage!, vec2(uv().x, float(1).sub(uv().y))).r;
    case 'above':
      return smoothstep(0.12, 0.88, normalWorldGeometry.y);
    case 'height':
      return smoothstep(0.15, 0.86, local.y);
    case 'edges':
      return smoothstep(0.68, 0.98, edge);
    case 'corners': {
      // A damp patch spreads further along one side than the other. Break up the
      // outer edge in object space so moving the wall cannot slide the mask.
      const point = positionLocal.add(local.mul(1.7));
      const growth = mx_noise_float(point.mul(0.68)).mul(0.38)
        .add(mx_noise_float(point.mul(5.7)).mul(0.21));
      const shelter = local.y.oneMinus().mul(0.17).add(float(0.5).sub(under).mul(0.36));
      const reach = lo.mul(0.68).add(edge.mul(0.32)).add(shelter).add(growth);
      const pits = float(1).sub(smoothstep(0.08, 0.32, under)).mul(0.78);
      return max(smoothstep(0.52, 1.12, reach), pits);
    }
    case 'noise': {
      const point = positionLocal.mul(4.1);
      const detail = mx_noise_float(point.mul(3.7)).mul(0.44);
      return smoothstep(-0.12, 0.6, mx_noise_float(point).add(detail));
    }
  }
}
export function localBounds(geometry?: T.BufferGeometry): N {
  if (geometry && !geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry?.boundingBox;
  const size = bounds ? bounds.getSize(new T.Vector3()) : new T.Vector3(1, 1, 1);
  const origin = bounds ? bounds.min.clone() : new T.Vector3(-0.5, -0.5, -0.5);
  return clamp(
    positionLocal.sub(uniform(origin)).div(uniform(size.max(new T.Vector3(0.00001, 0.00001, 0.00001)))),
    vec3(0),
    vec3(1),
  );
}
export function blendSurface(
  lower: ShelfSample,
  upper: ShelfSample,
  s: Stratum,
  local: N,
  paint?: T.Texture,
) {
  const coverage = mask(s.mask, local, paint, lower.height).mul(uniform(s.amount));
  // Higher grains break through first. Keep the endpoints exact even on a full-height step.
  const heightDelta = clamp(upper.height.sub(lower.height), -1, 1);
  const weight = smoothstep(0.22, 0.78, coverage.add(heightDelta.mul(0.21)));
  const sample = {
    col: mix(lower.col, upper.col, weight),
    rough: mix(lower.rough, upper.rough, weight),
    metal: mix(lower.metal, upper.metal, weight),
    height: mix(lower.height, upper.height, weight),
  };
  return { sample, weight };
}
