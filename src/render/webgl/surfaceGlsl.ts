/**
 * Reusable GLSL surface & optical shading chunks distilled from Render Lab (v1.8.2):
 *  - HEX_TILING_GLSL:        Heitz & Neyret (2018) 3-tap stochastic hex-tiling with analytic derivatives
 *  - SPECULAR_AA_GLSL:       Kaplanyan (2016) geometric normal curvature roughness widening (0 extra textures)
 *  - METAMATERIAL_CAR_GLSL:  Dual-lobe clearcoat + Bragg structural iridescence + 3D metallic micro-flakes
 *  - RETROREFLECT_GLSL:      Corner-cube / glass-microbead cat's-eye retroreflection (solar + coaxial headlamp)
 *  - WET_PUDDLE_GLSL:        Lagarde analytic raindrop ripples + GGX Fresnel wet-puddle specular reflection
 *  - SILHOUETTE_RIM_GLSL:    Subtle view-dependent Fresnel combat/night readability rim lighting
 */

export const HEX_TILING_GLSL = /* glsl */ `
  vec2 _rlHexHash(vec2 p) {
    vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(q) * 43758.5453);
  }

  /** Sample a 2D texture with 3-tap stochastic hexagonal tiling to eliminate grid repetition. */
  vec4 rlSampleHex(sampler2D tex, vec2 uv) {
    vec2 ddx = dFdx(uv);
    vec2 ddy = dFdy(uv);
    // Skew to triangular lattice
    const mat2 skew = mat2(1.0, 0.0, -0.57735027, 1.15470054);
    vec2 s = skew * (uv * 3.4641016);
    vec2 cell = floor(s);
    vec2 f = fract(s);
    vec2 v1, v2, v3;
    vec3 w;
    if (f.x > f.y) {
      v1 = cell;
      v2 = cell + vec2(1.0, 0.0);
      v3 = cell + vec2(1.0, 1.0);
      w = vec3(1.0 - f.x, f.x - f.y, f.y);
    } else {
      v1 = cell;
      v2 = cell + vec2(0.0, 1.0);
      v3 = cell + vec2(1.0, 1.0);
      w = vec3(1.0 - f.y, f.y - f.x, f.x);
    }
    w = pow(w, vec3(7.0));
    w /= max(w.x + w.y + w.z, 1e-5);
    vec4 c1 = textureGrad(tex, uv + _rlHexHash(v1), ddx, ddy);
    vec4 c2 = textureGrad(tex, uv + _rlHexHash(v2), ddx, ddy);
    vec4 c3 = textureGrad(tex, uv + _rlHexHash(v3), ddx, ddy);
    return c1 * w.x + c2 * w.y + c3 * w.z;
  }
`;

export const SPECULAR_AA_GLSL = /* glsl */ `
  /** Kaplanyan (SIGGRAPH 2016) screen-space geometric curvature specular anti-aliasing. */
  float rlSpecularAA(vec3 worldN, float roughness, float varianceScale, float threshold) {
    vec3 dndu = dFdx(worldN);
    vec3 dndv = dFdy(worldN);
    float variance = varianceScale * (dot(dndu, dndu) + dot(dndv, dndv));
    float kernelRoughness2 = min(2.0 * variance, threshold);
    float r2 = clamp(roughness * roughness + kernelRoughness2, 0.002, 1.0);
    return sqrt(r2);
  }
`;

export const METAMATERIAL_CAR_GLSL = /* glsl */ `
  float _rlFlakeHash(vec3 p) {
    vec3 q = fract(p * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  /**
   * Dual-lobe clearcoat + angle-dependent Bragg structural iridescence + 3D metallic micro-flakes.
   * Returns additive glossy highlight + subtle flop tint to layer cleanly over car paint basecoat.
   */
  vec3 rlMetamaterialCarCoat(
    vec3 baseCol,
    vec3 worldN,
    vec3 viewDir,
    vec3 sunDir,
    vec3 sunCol,
    vec3 localPos,
    float coatStrength,
    float flopAmount
  ) {
    float ndv = clamp(dot(worldN, viewDir), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.2);
    // Subtle photonic thin-film hue shift along grazing curvature
    vec3 flopTint = mix(baseCol, baseCol.gbr * 0.72 + vec3(0.10, 0.18, 0.32), fres * flopAmount);
    // Crisp clearcoat GGX-style specular highlight
    vec3 H = normalize(viewDir + normalize(sunDir));
    float ndh = max(dot(worldN, H), 0.0);
    float coatSpec = pow(ndh, 96.0) * (0.04 + 0.96 * fres) * 1.45;
    // 3D cell-hashed metallic micro-flakes catching sun glints
    vec3 fc = floor(localPos * 68.0);
    float f1 = _rlFlakeHash(fc);
    float f2 = _rlFlakeHash(fc + vec3(19.3, 41.7, 7.1));
    vec3 flakeN = normalize(worldN + vec3(f1 - 0.5, f2 - 0.5, 0.25) * 0.26);
    float flakeGlint = smoothstep(0.62, 0.98, f1) * pow(max(dot(flakeN, H), 0.0), 42.0) * 0.55;
    return (flopTint - baseCol) * coatStrength + sunCol * (coatSpec + flakeGlint) * coatStrength;
  }
`;

export const RETROREFLECT_GLSL = /* glsl */ `
  /**
   * Corner-cube / glass-microbead cat's-eye optical retroreflection:
   * returns intense light tightly back along dot(V, L) and coaxial camera axis.
   */
  float rlRetroreflect(vec3 worldN, vec3 viewDir, vec3 lightDir, vec3 localPos, float nightBoost) {
    float ndv = max(dot(worldN, viewDir), 0.0);
    float ndl = max(dot(worldN, lightDir), 0.0);
    float vdl = max(dot(viewDir, lightDir), 0.0);
    // Diamond corner-cube micro-prism pattern
    vec3 pc = localPos * 42.0;
    float px = abs(fract(pc.x + pc.z) - 0.5) * 2.0;
    float py = abs(fract(pc.y - pc.z) - 0.5) * 2.0;
    float prism = 0.72 + smoothstep(0.12, 0.85, max(px, py)) * 0.52;
    float solarBack = pow(vdl, 48.0) * ndl * 4.5;
    float coaxReturn = smoothstep(0.18, 0.72, ndv) * pow(ndv, 0.55) * mix(0.35, 1.35, nightBoost);
    return (solarBack + coaxReturn) * prism;
  }
`;

export const WET_PUDDLE_GLSL = /* glsl */ `
  /** Lagarde-style analytic raindrop ripple normal perturbation in XZ plane. */
  vec2 rlRainRippleSlope(vec2 xz, float time, float rainAmt) {
    if (rainAmt < 0.04) return vec2(0.0);
    vec2 cell = floor(xz * 1.45);
    vec2 f = fract(xz * 1.45) - 0.5;
    vec2 h = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
    vec2 off = (h - 0.5) * 0.45;
    vec2 d = f - off;
    float dist = length(d) + 1e-4;
    float phase = fract(time * 0.85 + h.x * 7.3);
    float ring = sin((dist - phase * 0.48) * 42.0) * exp(-dist * 7.5) * (1.0 - phase) * smoothstep(0.0, 0.08, phase);
    return (d / dist) * ring * 0.22 * rainAmt;
  }
`;

export const SILHOUETTE_RIM_GLSL = /* glsl */ `
  /** Subtle view-dependent Fresnel silhouette rim for night/combat figure-ground readability. */
  vec3 rlSilhouetteRim(vec3 worldN, vec3 viewDir, vec3 rimColor, float strength) {
    float ndv = clamp(dot(normalize(worldN), normalize(viewDir)), 0.0, 1.0);
    float upBias = clamp(worldN.y * 0.5 + 0.5, 0.2, 1.0);
    return rimColor * pow(1.0 - ndv, 3.0) * upBias * strength;
  }
`;
