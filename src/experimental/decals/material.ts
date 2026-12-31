/**
 * Lit PBR material for persistent placed decals (`MeshStandardNodeMaterial`):
 * receives sun, lamps, shadows, fog, optional normal & roughness atlas maps, seeded wear erosion,
 * smooth distance fade (zero shimmer), and optional caller-driven wetness uniform.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, cameraPosition, clamp, dot, float, fract, length, mix, normalMap, positionWorld, sin, smoothstep, texture, uniform, uv, vec2 } = TSL as any;

export interface PlacedDecalMaterialOptions {
  albedo: THREE.Texture;
  normal?: THREE.Texture | null;
  roughness?: THREE.Texture | null;
  /** Optional external wetness uniform (`0..1`), shared with the street/scene. */
  wetness?: ReturnType<typeof uniform>;
  /** Extra alpha softness factor (default `1`). */
  alphaScale?: number;
}

export interface PlacedDecalMaterialHandle {
  readonly material: THREE.MeshStandardNodeMaterial;
  readonly wetness: { value: number };
}

/** Build the single shared lit material drawn by all decals sharing an atlas. */
export function createPlacedDecalMaterial(opts: PlacedDecalMaterialOptions): PlacedDecalMaterialHandle {
  const wetU = opts.wetness ?? uniform(0);
  const mat = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    side: THREE.FrontSide,
    roughness: 0.78,
    metalness: 0.0,
  });
  mat.name = 'fe-placed-decals';

  // Per-vertex batched decal attributes
  const aCell = attribute('aDecalCell', 'vec4'); // (u0, v0, uScale, vScale)
  const aTint = attribute('aDecalTint', 'vec4'); // (linR, linG, linB, opacity)
  const aParams = attribute('aDecalParams', 'vec2'); // (wear, seed)
  const aFade = attribute('aDecalFade', 'vec2'); // (fadeStart, fadeEnd)

  const localUv = uv();
  const atlasUv = aCell.xy.add(localUv.mul(aCell.zw));
  const texSample = texture(opts.albedo, atlasUv);

  // Deterministic wear breakup seeded per decal (zero extra texture fetch!)
  const wPos = localUv.mul(13.7).add(vec2(aParams.y.mul(0.37), aParams.y.mul(0.71)));
  const chip = fract(sin(dot(wPos, vec2(12.9898, 78.233))).mul(43758.5453));
  const coarse = fract(sin(dot(localUv.mul(4.1).add(aParams.y.mul(0.19)), vec2(39.346, 11.135))).mul(24634.6345));
  const wearField = chip.mul(0.45).add(coarse.mul(0.55));
  const wearKeep = smoothstep(aParams.x.mul(0.75).sub(0.08), aParams.x.mul(0.75).add(0.18), wearField);
  const keep = mix(float(1), wearKeep, smoothstep(0.001, 0.05, aParams.x));

  const camDist = length(cameraPosition.sub(positionWorld));
  const distFade = smoothstep(aFade.y, aFade.x, camDist);

  // Wetness darkens albedo slightly and lowers roughness so decals sit *in* the wet wall/road.
  const wetDark = float(1).sub(wetU.mul(0.22));
  mat.colorNode = texSample.rgb.mul(aTint.rgb).mul(wetDark);
  mat.opacityNode = texSample.a.mul(aTint.a).mul(keep).mul(distFade).mul(opts.alphaScale ?? 1);

  if (opts.roughness) {
    const rTex = texture(opts.roughness, atlasUv).r;
    mat.roughnessNode = clamp(rTex.mul(float(1).sub(wetU.mul(0.55))), 0.08, 1.0);
  } else {
    mat.roughnessNode = clamp(float(0.78).sub(wetU.mul(0.45)), 0.12, 1.0);
  }

  if (opts.normal) {
    // Sample the normal atlas at `atlasUv` (same cell transform as albedo/roughness), not raw local `uv()`.
    mat.normalNode = normalMap(texture(opts.normal, atlasUv), vec2(0.75, 0.75));
  }

  return { material: mat, wetness: wetU };
}
