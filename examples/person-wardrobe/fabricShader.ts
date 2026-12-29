/**
 * Unified TSL cloth material (1 GPU pipeline across ALL 5 garment fabrics:
 * jersey/stripes, indigo denim twill, cotton twill, chunky ribbed knit, brushed wool coating).
 *
 * All threads, stripes, topstitching, seam puckers, pocket SDFs, and denim indigo fades
 * live in flat-pattern centimetre coordinates (`aUvCm.xy`) so weave grain bends cleanly with
 * folds, meets at seams, and fades smoothly before Nyquist (zero moiré / shimmer).
 *
 * Also adds a super-cheap runtime pendulum sway on vertices with `aSwing > 0`
 * (skirt hem & long wool coat hem ONLY — zero cloth physics running on the phone!).
 */
import * as T from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  mod,
  normalView,
  normalWorldGeometry,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sign,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface WardrobeClothUniforms {
  uSwingPhase: { value: number };
  uSwingAmp: { value: number };
  uSwingSide: { value: number };
}

/** Shared procedural micro-weave tile for low-frequency fabric mottle/slub (no moiré). */
let cachedNoiseTex: T.DataTexture | null = null;
function getFabricNoiseTex(): T.DataTexture {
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

/** Mikkelsen (2010) surface-gradient bump from scalar height in world space. */
function bumpNormalNode(height: N, strength: N): N {
  const nW = normalize(normalWorldGeometry);
  const dPdx = dFdx(positionWorld);
  const dPdy = dFdy(positionWorld);
  const r1 = cross(dPdy, nW);
  const r2 = cross(nW, dPdx);
  const det = dot(dPdx, r1);
  const safeDet = max(abs(det), float(1e-6));
  const grad = r1.mul(dFdx(height)).add(r2.mul(dFdy(height))).mul(sign(det));
  return transformNormalToView(normalize(nW.mul(safeDet).sub(grad.mul(strength))));
}

export function createWardrobeClothMaterial(
  detailTex: T.Texture,
  spanCm = 2.5,
): { material: T.MeshPhysicalNodeMaterial; uniforms: WardrobeClothUniforms } {
  const uSwingPhase = uniform(0);
  const uSwingAmp = uniform(0);
  const uSwingSide = uniform(0);
  const noiseTex = getFabricNoiseTex();

  const aCloth0: N = attribute('aCloth0', 'vec4'); // (col.rgb, patType)
  const aCloth1: N = attribute('aCloth1', 'vec4'); // (alt.rgb, ao)
  const aCloth2: N = attribute('aCloth2', 'vec4'); // (uCm, vCm, detailU, detailV)
  const aCloth3: N = attribute('aCloth3', 'vec4'); // (seamCm, hemCm, waistCm, squeeze)
  const aCloth4: N = attribute('aCloth4', 'vec4'); // (fabricId, partTag, swing, 0)

  const aCol: N = aCloth0.xyz;
  const patType: N = aCloth0.w;
  const aAlt: N = aCloth1.xyz;
  const ao: N = aCloth1.w;
  const q: N = aCloth2.xy;
  const duv: N = aCloth2.zw;
  const seamVert: N = aCloth3.x;
  const hemCm: N = aCloth3.y;
  const waistCm: N = aCloth3.z;
  const squeeze: N = aCloth3.w;
  const fabricId: N = aCloth4.x;
  const partTag: N = aCloth4.y;
  const aSwing: N = aCloth4.z;

  // Fabric selectors (0 jersey, 1 denim, 2 twill, 3 knit, 4 coating).
  const sel = (k: number): N => float(1).sub(smoothstep(0.0, 0.45, abs(fabricId.sub(k))));
  const isJersey = sel(0);
  const isDenim = sel(1);
  const isTwill = sel(2);
  const isKnit = sel(3);
  const isCoat = sel(4);
  const isRib = float(1).sub(smoothstep(0.0, 0.4, abs(partTag.sub(1))));
  const isBand = float(1).sub(smoothstep(0.0, 0.4, abs(partTag.sub(2))));

  // Crisp pattern-space SDF atlas (`R`: seam dist, `G`: signed patch pocket, `B`: slit dist, `A`: stitch dist).
  const det: N = texture(detailTex, duv);
  const seamAtlas: N = det.r.mul(spanCm);
  const patchSd: N = det.g.sub(0.5).mul(spanCm); // >0 inside pocket, 0 at pocket rim
  const slitDist: N = det.b.mul(spanCm);
  const stitchDist: N = det.a.mul(spanCm);
  const seamDist: N = min(seamVert, seamAtlas);

  // Pixel footprint in pattern cm for anti-aliased fade (zero moiré at 4 m / 15 m!).
  const pxCm: N = max(length(dFdx(q)), length(dFdy(q)));
  const seeFine: N = clamp(float(1).sub(smoothstep(0.06, 0.24, pxCm)), 0, 1);
  const seeRib: N = clamp(float(1).sub(smoothstep(0.18, 0.52, pxCm)), 0, 1);
  const seeFold: N = clamp(float(1).sub(smoothstep(0.35, 1.35, pxCm)), 0, 1);

  // Low-frequency cloth mottle & slub.
  const nMacro: N = texture(noiseTex, q.mul(0.045));
  const nFine: N = texture(noiseTex, q.mul(0.28));

  // ---- Pattern-space weave height fields ----
  // Plain jersey knit V-loops
  const jp: N = q.div(vec2(0.16, 0.12));
  const jh: N = cos(fract(jp.x).sub(0.5).abs().sub(0.25).mul(4.5)).max(0).mul(cos(fract(jp.y.add(abs(fract(jp.x).sub(0.5)).mul(1.2))).sub(0.5).mul(2.8)).mul(0.5).add(0.5));
  // Diagonal 3/1 indigo denim / cotton twill
  const tp: N = q.div(vec2(0.13, 0.13));
  const twillStep: N = step(mod(floor(tp.x).add(floor(tp.y)), 3.0), 0.5);
  const twillWave: N = sin(q.x.add(q.y).mul(26.0)).mul(0.5).add(0.5);
  const th: N = mix(twillWave, float(0.22), twillStep.mul(0.55));
  // Chunky sweater/cardigan knit columns (soft, cohesive knit — zero noisy static!).
  const kp: N = q.div(vec2(0.72, 0.48));
  const kLeg: N = cos(abs(fract(kp.x).sub(0.5)).sub(0.24).mul(4.8)).max(0);
  const kLoop: N = cos(fract(kp.y.add(abs(fract(kp.x).sub(0.5)).mul(1.1))).sub(0.5).mul(2.8)).mul(0.5).add(0.5);
  const kh: N = kLeg.mul(kLoop.mul(0.45).add(0.55)).mul(0.72).add(nFine.g.mul(0.08));
  // Brushed wool coat felt
  const ch: N = nMacro.g.mul(0.45).add(nFine.r.mul(0.35));

  // Ribbed cuffs, neckbands, waistbands, cardigan button placket (subtle knit ribbing prevents sawtooth aliasing!).
  const ribPitch = mix(float(0.46), float(0.95), isKnit);
  const ribH: N = pow(float(1).sub(abs(fract(q.x.div(ribPitch)).mul(2.0).sub(1.0))), mix(float(1.7), float(1.1), isKnit));

  const plainH: N = jh.mul(isJersey).add(th.mul(isDenim.add(isTwill))).add(kh.mul(isKnit)).add(ch.mul(isCoat));
  const weaveH: N = mix(mix(float(0.5), plainH, clamp(seeFine.mul(float(1).sub(isKnit)).add(seeRib.mul(isKnit)), 0, 1)), mix(float(0.5), ribH, seeRib), isRib);

  // Subtle compression crease ripples baked from offline XPBD squeeze!
  const creaseWave: N = sin(q.y.mul(1.75).add(q.x.mul(0.42)).add(nMacro.b.mul(4.5))).mul(0.5).add(0.5);
  const creaseH: N = creaseWave.mul(clamp(squeeze.mul(6.0), 0, 1)).mul(seeFold).mul(float(1).sub(isRib));

  // Patch pocket edge step relief.
  const pocketStep: N = smoothstep(-0.08, 0.14, patchSd);
  const seamGroove: N = exp(seamDist.mul(-3.2));
  const height: N = weaveH.mul(mix(float(0.45), float(0.68), isKnit)).add(creaseH.mul(mix(float(0.35), float(0.16), isKnit))).add(pocketStep.mul(0.45)).sub(seamGroove.mul(0.42));

  // ---- Pure immutable color synthesis (zero `assign` outside `Fn()`!) ----
  const isStriped: N = step(0.5, patType).mul(isJersey).mul(float(1).sub(isRib));
  const stripeSoft: N = max(float(0.06), fwidth(q.y).mul(0.9));
  const stripeDist: N = abs(fract(q.y.div(4.2)).sub(0.5)).mul(4.2);
  const stripeMask: N = smoothstep(float(0.84).add(stripeSoft), float(0.84).sub(stripeSoft), stripeDist);
  const c0: N = mix(aCol, aAlt, stripeMask.mul(isStriped));

  // Indigo denim wash & wear (light white cotton weft flecks, worn thighs/knees/seams/pocket rims!).
  const isJeansWear: N = isDenim.mul(step(0.5, patType));
  const kneeWear: N = exp(pow(q.y.add(52.0).div(13.0), 2).negate()).mul(0.36);
  const thighWear: N = exp(pow(q.y.add(28.0).div(16.0), 2).negate()).mul(0.28);
  const seamWear: N = exp(abs(seamDist.sub(0.45)).mul(-2.2)).mul(0.26);
  const hemWear: N = exp(hemCm.mul(-0.95)).mul(0.30);
  const pocketRimWear: N = exp(abs(patchSd).mul(-3.4)).mul(0.26);
  const totalWear: N = clamp(
    seamWear
      .add(hemWear)
      .add(pocketRimWear)
      .add(kneeWear.add(thighWear).mul(isJeansWear))
      .add(squeeze.mul(1.8))
      .mul(nMacro.g.mul(0.55).add(0.62))
      .mul(isDenim),
    0,
    0.72,
  );
  const c1: N = mix(c0, aAlt, totalWear.mul(0.60));
  const c2: N = mix(c1, vec3(0.42, 0.48, 0.56), twillStep.mul(seeFine).mul(isDenim).mul(0.22));

  // Soft knit melange & gentle rib groove shading (prevents picket-fence hem teeth!).
  const c3: N = mix(c2, aAlt, smoothstep(0.36, 0.78, nFine.r).mul(0.14).mul(isKnit));
  const c4: N = c3
    .mul(mix(float(1), ribH.mul(mix(float(0.36), float(0.16), isKnit)).add(mix(float(0.70), float(0.88), isKnit)), isRib.mul(seeRib)))
    .mul(mix(float(1), plainH.mul(0.16).add(0.90), isKnit.mul(seeRib).mul(float(1).sub(isRib))));

  // Fine dashed topstitching lines (amber on denim, tonal light thread elsewhere!).
  const stitchW: N = max(float(0.055), pxCm.mul(0.65));
  const stLine = (d: N, at: number): N => exp(pow(d.sub(at).div(stitchW), 2).negate()).mul(float(0.055).div(stitchW));
  const dash: N = mix(float(0.65), smoothstep(0.68, 0.45, abs(fract(q.x.add(q.y).mul(2.5)).sub(0.5)).mul(2.0)), seeFine);
  const rawStitch: N = stLine(seamDist, 0.34)
    .add(stLine(seamDist, 0.85).mul(isDenim))
    .add(stLine(hemCm, 1.85))
    .add(stLine(waistCm, 0.45).mul(isBand))
    .add(stLine(stitchDist, 0))
    .add(stLine(patchSd, 0.24));
  const stitchAmt: N = clamp(rawStitch, 0, 1).mul(dash).mul(float(1).sub(isKnit.mul(0.85)));
  const stitchCol: N = mix(c4.mul(1.25).add(0.02), vec3(0.42, 0.14, 0.02), isDenim);
  const baseCol: N = mix(c4, stitchCol, stitchAmt.mul(mix(float(0.48), float(0.95), isDenim)));

  // Pocket rim shadow, slit dark gap, seam groove darkening, low-freq cloth shade & baked AO.
  const patchLipShadow: N = exp(min(patchSd, float(0)).mul(4.5)).mul(step(patchSd, 0)).mul(0.28);
  const slitShadow: N = exp(slitDist.mul(-5.0)).mul(0.68);
  const mottle: N = nMacro.r.sub(0.5).mul(0.08).add(1.0);
  const finalCol: N = baseCol
    .mul(mottle)
    .mul(float(1).sub(seamGroove.mul(0.32)))
    .mul(float(1).sub(patchLipShadow))
    .mul(float(1).sub(slitShadow))
    .mul(float(1).sub(creaseH.mul(0.10)))
    .mul(ao);

  // Retro grazing sheen (strongest on wool coating & chunky knit, mild on cotton/denim!).
  const nW: N = normalize(normalWorldGeometry);
  const V: N = normalize(cameraPosition.sub(positionWorld));
  const ndv: N = clamp(dot(nW, V), 0, 1);
  const fres: N = pow(max(float(1).sub(ndv), float(0.0001)), 2.5);
  const sheenStr: N = float(0.14).mul(isJersey).add(float(0.08).mul(isDenim)).add(float(0.14).mul(isTwill)).add(float(0.40).mul(isKnit)).add(float(0.46).mul(isCoat));
  const sheenLit: N = mix(finalCol, finalCol.mul(1.32).add(0.025), fres.mul(sheenStr));

  // Distance-safe roughness handover (prevents shimmering highlights when weave fades out).
  const baseRough: N = float(0.91).mul(isJersey).add(float(0.86).mul(isDenim)).add(float(0.84).mul(isTwill)).add(float(0.96).mul(isKnit)).add(float(0.95).mul(isCoat));
  const rough: N = clamp(baseRough.add(float(1).sub(seeFine).mul(0.03)).sub(creaseH.mul(0.04)), 0.72, 0.99);

  const material = new T.MeshPhysicalNodeMaterial({ side: T.DoubleSide });
  material.name = 'wardrobe-cloth';
  material.colorNode = clamp(sheenLit, vec3(0), vec3(1));
  material.roughnessNode = rough;
  material.metalnessNode = float(0);
  material.normalNode = bumpNormalNode(height, mix(float(0.012), float(0.018), clamp(isKnit.add(isDenim.mul(0.45)), 0, 1)).mul(max(seeFine, seeFold.mul(0.35))));

  // Cheap runtime hem swing ONLY for coat hem & skirt hem (`aSwing > 0`).
  const swingZ: N = sin(uSwingPhase).mul(uSwingAmp).mul(aSwing);
  const swingX: N = cos(uSwingPhase.mul(0.5)).mul(uSwingSide).mul(aSwing);
  material.positionNode = positionLocal.add(vec3(swingX, abs(swingZ).mul(0.08), swingZ));

  void normalView;
  return {
    material,
    uniforms: { uSwingPhase, uSwingAmp, uSwingSide },
  };
}
