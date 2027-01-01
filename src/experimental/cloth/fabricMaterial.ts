/**
 * Engine cloth & fabric material (`src/experimental/cloth/fabricMaterial.ts`),
 * graduated from `examples/person-wardrobe/fabricShader.ts` (Job 216).
 *
 * Supports two looks sharing the same UV/world API:
 *   - `'realistic'`: woven jersey, denim twill, cotton twill, chunky ribbed knit, brushed wool
 *     with micro-weave relief, seam darkening, subtle grazing sheen, and Nyquist anti-aliasing.
 *   - `'drawn'`: clean flat two-tone illustrated/lacquer cloth with crisp ink hem/seam border
 *     and optional soft rim highlight (for stylized games like Mơ!).
 */
import * as T from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  mod,
  normalWorldGeometry,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type FabricWeaveKind = 'jersey' | 'denim' | 'twill' | 'knit' | 'coating';
export type FabricStyle = 'realistic' | 'drawn';

export interface FabricMaterialOptions {
  /** Base garment color (hex or CSS string). */
  color: T.ColorRepresentation;
  /** Secondary fade/stripe/shadow tone. Defaults to a harmonious shaded/lifted companion. */
  accentColor?: T.ColorRepresentation;
  /** `'realistic'` woven PBR fabric or `'drawn'` flat two-tone illustrated cloth. */
  style?: FabricStyle;
  /** Weave pattern for `'realistic'` mode. Default `'jersey'`. */
  weave?: FabricWeaveKind;
  /** UV tiling scale (`cm` density proxy). Default `10`. */
  uvScale?: number;
  /** Subtle rim highlight color for `'drawn'` mode (e.g. pink/blue/gold moonlight edge). */
  rimColor?: T.ColorRepresentation;
  /** Rim strength `0..1`. Default `0.35`. */
  rimStrength?: number;
  /** Hem ink border width in UV space (`'drawn'` mode). Default `0.035`. */
  inkBorder?: number;
  /** Suppress vertical seam ink border on closed 360° wrapped skirts (`'drawn'` mode). */
  closedWrap?: boolean;
  /** Draw UV-border seam groove and stitch dashes (`'realistic'` mode). Set `false` for continuous/tiled garments. */
  seams?: boolean;
}

let cachedNoiseTex: T.DataTexture | null = null;
function getNoiseTile(): T.DataTexture {
  if (cachedNoiseTex) return cachedNoiseTex;
  const s = 128;
  const d = new Uint8Array(s * s * 4);
  let seed = 1337;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const o = (y * s + x) * 4;
      d[o] = Math.round(rnd() * 255);
      d[o + 1] = Math.round((0.5 + 0.3 * Math.sin(x * 0.25 + y * 0.1) + 0.2 * rnd()) * 255);
      d[o + 2] = Math.round((0.5 + 0.5 * Math.sin(x * 0.11) * Math.cos(y * 0.14)) * 255);
      d[o + 3] = 255;
    }
  }
  const tex = new T.DataTexture(d, s, s, T.RGBAFormat);
  tex.colorSpace = T.NoColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedNoiseTex = tex;
  return tex;
}

export function createFabricMaterial(opts: FabricMaterialOptions): T.MeshPhysicalNodeMaterial | T.MeshBasicNodeMaterial {
  const style = opts.style ?? 'realistic';
  const baseCol = new T.Color(opts.color);
  const accent = new T.Color(opts.accentColor ?? baseCol.clone().multiplyScalar(style === 'drawn' ? 0.62 : 1.18));
  const uvNode: N = uv();
  const nW: N = normalize(normalWorldGeometry);
  const V: N = normalize(cameraPosition.sub(positionWorld));
  const ndv: N = clamp(dot(nW, V), 0, 1);

  if (style === 'drawn') {
    const mat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
    mat.name = 'fabric-drawn';
    // Flat two-tone lit/shadow band from fixed upper-right moonlight direction
    const keyDir: N = normalize(vec2(0.45, 0.85));
    const ndl: N = nW.x.mul(keyDir.x).add(nW.y.mul(keyDir.y)).add(nW.z.mul(0.35));
    const litMask: N = smoothstep(-0.08, 0.08, ndl);
    const twoTone: N = mix(color(accent), color(baseCol), litMask);
    // Crisp ink hem (& side seam border on open panels; suppressed on closed 360° skirts)
    const edgeX: N = minEdge(uvNode.x);
    const edgeY: N = minEdge(uvNode.y);
    const borderEdge: N = opts.closedWrap ? edgeY : edgeX.min(edgeY);
    const borderW = opts.inkBorder ?? 0.035;
    const inkMask: N = float(1).sub(smoothstep(borderW * 0.65, borderW, borderEdge));
    // Subtle decorative horizontal stitch/hem line near bottom of panel
    const hemLine: N = exp(abs(uvNode.y.sub(0.11)).mul(-75.0)).mul(0.42);
    const rim: N = pow(max(float(1).sub(ndv), float(0.0001)), 3.0).mul(opts.rimStrength ?? 0.35);
    const rimCol: N = color(new T.Color(opts.rimColor ?? 0xffe4b8));
    const shaded: N = mix(twoTone, color(0x140d0a), inkMask.mul(0.85).max(hemLine));
    mat.colorNode = shaded.add(rimCol.mul(rim));
    return mat;
  }

  // ---- Realistic woven fabric material (jersey, denim twill, cotton twill, knit, wool coating) ----
  const weave = opts.weave ?? 'jersey';
  const q: N = uvNode.mul(opts.uvScale ?? 12.0);
  const nMacro: N = texture(getNoiseTile(), q.mul(0.08));
  const nFine: N = texture(getNoiseTile(), q.mul(0.45));

  let weaveShade: N;
  let sheenStr = 0.16;
  let baseRough = 0.88;
  if (weave === 'denim') {
    const tp: N = q.mul(4.5);
    const twill: N = step(mod(floor(tp.x).add(floor(tp.y)), 3.0), 0.5);
    weaveShade = mix(float(0.92), float(1.08), sin(q.x.add(q.y).mul(16.0)).mul(0.5).add(0.5)).mul(mix(float(1.0), float(0.86), twill.mul(0.5)));
    sheenStr = 0.10;
    baseRough = 0.85;
  } else if (weave === 'twill') {
    weaveShade = mix(float(0.93), float(1.06), sin(q.x.add(q.y).mul(14.0)).mul(0.5).add(0.5));
    sheenStr = 0.14;
    baseRough = 0.84;
  } else if (weave === 'knit') {
    const kp: N = q.mul(1.8);
    const leg: N = cos(abs(fract(kp.x).sub(0.5)).sub(0.24).mul(4.8)).max(0);
    const loop: N = cos(fract(kp.y.add(abs(fract(kp.x).sub(0.5)).mul(1.1))).sub(0.5).mul(2.8)).mul(0.5).add(0.5);
    weaveShade = mix(float(0.82), float(1.12), leg.mul(loop.mul(0.45).add(0.55)));
    sheenStr = 0.38;
    baseRough = 0.96;
  } else if (weave === 'coating') {
    weaveShade = nMacro.g.mul(0.18).add(nFine.r.mul(0.12)).add(0.86);
    sheenStr = 0.44;
    baseRough = 0.95;
  } else {
    // jersey
    const jp: N = q.mul(3.2);
    const jh: N = cos(abs(fract(jp.x).sub(0.5)).sub(0.25).mul(4.5)).max(0);
    weaveShade = mix(float(0.92), float(1.06), jh);
    sheenStr = 0.16;
    baseRough = 0.91;
  }

  // Seam & hem darkening + stitched border lines + grazing sheen.
  // Clamp edgeD >= 0 so tiled UVs outside [0, 1] never blow up exp(-28 * edgeD) to black.
  const edgeD: N = max(minEdge(uvNode.x).min(minEdge(uvNode.y)), float(0));
  const useSeams = opts.seams !== false;
  const seamGroove: N = useSeams ? exp(edgeD.mul(-28.0)).mul(0.28) : float(0);
  const stitchDash: N = smoothstep(0.65, 0.4, abs(fract(uvNode.x.add(uvNode.y).mul(32.0)).sub(0.5)).mul(2.0));
  const stitchLine: N = useSeams ? exp(abs(edgeD.sub(0.032)).mul(-110.0)).mul(stitchDash).mul(0.42) : float(0);
  const pxScale: N = length(vec2(uvNode.x.dFdx(), uvNode.y.dFdy())).max(0.001);
  const seeWeave: N = clamp(float(1).sub(smoothstep(0.008, 0.04, pxScale)), 0, 1);

  const mottle: N = nMacro.r.sub(0.5).mul(0.08).add(1.0);
  const col0: N = color(baseCol).mul(mix(float(1.0), weaveShade, seeWeave)).mul(mottle);
  const col1: N = mix(col0, color(accent), stitchLine);
  const col2: N = col1.mul(float(1).sub(seamGroove));
  const fres: N = pow(max(float(1).sub(ndv), float(0.0001)), 2.5);
  const lit: N = mix(col2, col2.mul(1.28).add(0.025), fres.mul(sheenStr));

  const mat = new T.MeshPhysicalNodeMaterial({ side: T.DoubleSide });
  mat.name = `fabric-${weave}`;
  mat.colorNode = clamp(lit, color(0x000000), color(0xffffff));
  mat.roughnessNode = float(baseRough);
  mat.metalnessNode = float(0);
  return mat;
}

function minEdge(coord: N): N {
  return coord.min(float(1).sub(coord));
}
