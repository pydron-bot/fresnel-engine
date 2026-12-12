/**
 * Production AgX Filmic Tone-Mapping GLSL snippet (Troy Sobotka / Blender 4 / Three.js AgX).
 * Preserves true red, orange, cyan, and magenta hues through intense HDR highlights without
 * ACES Filmic's characteristic red->orange and blue->purple clipping skew.
 */
export const AGX_GLSL = /* glsl */ `
  vec3 _rlAgxDefaultContrastApprox(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return + 15.5     * x4 * x2
           - 40.14    * x4 * x
           + 31.96    * x4
           - 6.868    * x2 * x
           + 0.4298   * x2
           + 0.1191   * x
           - 0.00232;
  }

  /** Map linear HDR Rec.709 color into display-referred linear [0, 1] with AgX Punchy look. */
  vec3 rlAgxToneMapping(vec3 color, float punchy) {
    const mat3 agxMat = mat3(
      0.842479062253094, 0.0423282422610123, 0.0423756549057051,
      0.0784335999999992, 0.878468636469772, 0.0784336,
      0.0792237451477643, 0.0791661274605434, 0.879142973793104
    );
    const mat3 agxMatInv = mat3(
       1.19687900512017,  -0.0528968517574562, -0.0529716355144438,
      -0.0980208811401368, 1.15190312990417,   -0.0980434501171241,
      -0.0990297440797205, -0.0989611768448433, 1.15107367264116
    );
    const float minEv = -12.47393;
    const float maxEv = 4.026069;

    vec3 v = max(color, vec3(0.0));
    v = agxMat * v;
    v = clamp(log2(max(v, vec3(1e-6))), minEv, maxEv);
    v = (v - minEv) / (maxEv - minEv);
    v = _rlAgxDefaultContrastApprox(v);
    v = agxMatInv * v;
    v = clamp(v, 0.0, 1.0);

    // Optional AgX Punchy look (subtle toe contrast + saturation lift so neon/arcade palettes pop)
    if (punchy > 0.001) {
      float lum = dot(v, vec3(0.2126, 0.7152, 0.0722));
      vec3 p = pow(max(v, vec3(1e-5)), vec3(1.16));
      p = mix(vec3(lum), p, 1.14);
      v = mix(v, clamp(p, 0.0, 1.0), clamp(punchy, 0.0, 1.0));
    }
    return v;
  }
`;
