import * as T from 'three/webgpu';
import {
  abs,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  max,
  mix,
  modelScale,
  normalize,
  normalViewGeometry,
  positionView,
  texture,
  uv,
  vec2,
  uniform,
} from 'three/tsl';
import type { Finish, MapName } from './pictures';
import type { MaterialRecipe } from './recipes';

type N = any;
export interface PictureSurface {
  finish: Finish;
  textures: Partial<Record<MapName, T.Texture>>;
  /** Local meters spanned by the model's UVs, or zero for shelf projection. */
  uvMeters: number;
  bakedChart?: N;
}

export function copyRecipe(r: MaterialRecipe, f: Finish): MaterialRecipe {
  const mm = f.sssMm;
  return {
    ...r,
    baseColor: f.color ? parseInt(f.color.slice(1), 16) : r.baseColor,
    tileMeters: f.tileMeters ?? r.tileMeters,
    roughness: f.roughness ?? r.roughness,
    metalness: f.metalness ?? r.metalness,
    clearcoat: f.clearcoat ?? r.clearcoat,
    clearcoatRoughness: f.clearcoatRoughness ?? r.clearcoatRoughness,
    sheen: f.sheen ?? r.sheen,
    transmission: f.transmission ?? r.transmission,
    ior: f.ior ?? r.ior,
    iridescence: f.iridescence ?? r.iridescence,
    relief: f.relief ?? r.relief,
    sssMm: mm === undefined ? r.sssMm : [mm, mm, mm],
  };
}
export function physicalFinish(r: MaterialRecipe, f: Finish) {
  return !!(r.clearcoat || r.sheen || r.transmission || r.iridescence || f.anisotropy || r.ior !== 1.5);
}
export function turn(p: N, degrees = 0): N {
  if (!degrees) return p;
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
}

// The tangent frame must follow the *rotated* sample coordinates. Geometry
// tangents can be absent altogether on a projected box or imported mesh.
function mappedNormal(base: N, p: N, sample: N, f: Finish): N {
  const n = normalViewGeometry;
  const x = cross(dFdy(positionView), n),
    y = cross(n, dFdx(positionView));
  const dx: N = dFdx(p),
    dy: N = dFdy(p);
  const t = x.mul(dx.x).add(y.mul(dy.x)),
    b = x.mul(dx.y).add(y.mul(dy.y));
  const strength = float(f.normalStrength ?? 1).div(max(max(dot(t, t), dot(b, b)), float(1e-16)).sqrt());
  const v = sample.xyz.mul(2).sub(1);
  return normalize(
    base.mul(max(v.z, float(0.01))).add(
      t
        .mul(v.x)
        .add(b.mul(v.y).mul(f.directX ? -1 : 1))
        .mul(strength),
    ),
  );
}

export function paint(
  surface: PictureSurface,
  mat: T.MeshStandardNodeMaterial,
  metric: N,
  tile: N,
  col: N,
  rough: N,
  metal: N,
  height: N,
) {
  const { finish: f, textures, uvMeters } = surface;
  const p = surface.bakedChart ?? turn(uvMeters ? uv().mul(abs(modelScale.x).mul(uvMeters).div(tile)) : metric, f.rotation);
  const sample = (key: MapName): N => (textures[key] ? texture(textures[key]!, p) : undefined);
  const orm = sample('orm'),
    albedo = sample('color'),
    ao = sample('occlusion')?.r ?? orm?.r;
  if (albedo) col = f.color ? albedo.rgb.mul(uniform(new T.Color(f.color))) : albedo.rgb;
  const r = sample('roughness')?.r ?? orm?.g,
    m = sample('metalness')?.r ?? orm?.b;
  if (r) rough = r.mul(f.roughness ?? 1);
  if (m) metal = m.mul(f.metalness ?? 1);
  height = sample('height')?.r ?? height;
  if (ao && (f.occlusionStrength ?? 1) > 0)
    mat.aoNode = mix(float(1), ao, float(f.occlusionStrength ?? 1)) as never;
  const glow = f.glow ?? (textures.glow ? 1 : 0);
  if (glow > 0) mat.emissiveNode = (sample('glow')?.rgb ?? col).mul(glow);
  if (textures.opacity) {
    mat.opacityNode = sample('opacity').r;
    mat.transparent = true;
    mat.depthWrite = false;
  }
  const normal = sample('normal');
  return { col, rough, metal, height, perturb: (base: N) => (normal ? mappedNormal(base, p, normal, f) : base) };
}
