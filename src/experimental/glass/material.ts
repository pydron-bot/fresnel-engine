/**
 * WebGPU TSL materials for optical glass, dispersion crystal, frosted distance blur,
 * stained-glass moving sun caustics, and deep parallax frozen lake ice (`src/experimental/glass/material.ts`).
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dot, exp, float, Fn, max, mix, mx_noise_float,
  normalWorld, positionWorld, pow, screenUV, sin, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { GLASS_PRESETS } from './optics';
import type { GlassPresetId } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface OpticalGlassUniforms {
  readonly uOptical: N & { value: number }; // 0=plain alpha (Before), 1=full optical (After)
  readonly uThickness: N & { value: number };
  readonly uSunDir: N & { value: THREE.Vector3 };
  readonly uTime: N & { value: number };
}

export function createOpticalGlassUniforms(): OpticalGlassUniforms {
  return {
    uOptical: uniform(1),
    uThickness: uniform(1.0),
    uSunDir: uniform(new THREE.Vector3(0.45, 0.38, -0.81).normalize()),
    uTime: uniform(0),
  };
}

/**
 * Optical glass / crystal / frosted / amber bottle shader:
 *   - Grazing Beer-Lambert edge thickness (`exp(-sigma * pathLen)`) — soda glass turns **emerald green**!
 *   - Chromatic Fresnel rainbow dispersion on crystal prisms
 *   - Frosted milky scattering blur simulating distance attenuation behind the pane
 *   - Stack-friendly `transparent = true, depthWrite = false` so **two panes behind each other both count**!
 */
export function makeOpticalGlassMaterial(
  presetId: GlassPresetId,
  u: OpticalGlassUniforms,
  opts?: {
    thickness?: number;
    isDoubleSide?: boolean;
    extraOpacity?: number;
    /** Optional opaque scene backdrop texture for true screen-space refraction behind the glass! */
    refractTex?: THREE.Texture;
    /** UV bending distortion amount (e.g. `0.028` for hand-blown pub panes, `0.045` for thick glass). */
    refractStrength?: number;
    /** Chromatic RGB refraction spread (e.g. `0.004`). */
    refractChroma?: number;
    /** Scale grazing rainbow dispersion (default `1.0`; lower for flat architectural window panes). */
    dispersionGain?: number;
  },
): THREE.MeshBasicNodeMaterial {
  const p = GLASS_PRESETS[presetId];
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.lights = false;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = opts?.isDoubleSide ? THREE.DoubleSide : THREE.FrontSide;

  const baseThick = float(opts?.thickness ?? 1.0);
  const f0 = float(Math.pow((1 - p.ior) / (1 + p.ior), 2));
  const sigma = vec3(...p.sigmaRgb);
  const disp = float(p.dispersion * (opts?.dispersionGain ?? 1.0));
  const frostAmt = float(p.frost);
  const extraOp = float(opts?.extraOpacity ?? 0.0);
  const rStrength = float(opts?.refractStrength ?? 0.028);
  const rChroma = float(opts?.refractChroma ?? 0.004);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).fragmentNode = Fn(() => {
    const wp = positionWorld.toVar();
    const wn = normalWorld.normalize().toVar();
    const V = cameraPosition.sub(wp).normalize().toVar();
    const ndv = clamp(abs(dot(wn, V)), float(0.02), float(1.0)).toVar();
    const fres = f0.add(float(1.0).sub(f0).mul(pow(float(1.0).sub(ndv), float(4.2)))).toVar();

    // Grazing optical thickness increases dramatically along the bottle base & thick edges!
    const pathLen = baseThick.mul(u.uThickness).mul(float(0.65).add(float(1.9).mul(pow(float(1.0).sub(ndv), float(1.4)))));
    const trans = exp(sigma.negate().mul(pathLen)).toVar();

    // Subtle chromatic dispersion rainbow split across grazing crystal/glass facets!
    const phase = float(1.0).sub(ndv).mul(11.0).add(dot(wn, vec3(2.4, 1.3, 3.1)));
    const rainbow = vec3(
      sin(phase).mul(0.5).add(0.5),
      sin(phase.add(2.094)).mul(0.5).add(0.5),
      sin(phase.add(4.188)).mul(0.5).add(0.5),
    );
    const dispGlow = rainbow.mul(disp).mul(26.0).mul(pow(float(1.0).sub(ndv), float(1.2)));

    // Specular sky + warm key glint
    const H = u.uSunDir.add(V).normalize();
    const specPow = float(1.0).sub(p.roughness).mul(160.0).add(28.0);
    const spec = pow(max(float(0.0), dot(wn, H)), specPow).mul(2.4);
    // Crisp studio/bar window softbox reflection (reads immediately as polished glass, never milky plastic!)
    const R = V.negate().reflect(wn).normalize().toVar();
    const winA = smoothstep(0.68, 0.78, R.y).mul(smoothstep(0.32, 0.22, abs(R.x))).mul(smoothstep(-0.35, -0.1, R.z.negate()));
    const winB = smoothstep(0.22, 0.30, R.x).mul(smoothstep(0.58, 0.48, R.x)).mul(smoothstep(0.05, 0.14, R.y)).mul(smoothstep(0.65, 0.52, R.y));
    const winGlint = vec3(1.0, 0.96, 0.90).mul(winA.mul(2.1).add(winB.mul(1.65))).mul(float(1.0).sub(frostAmt.mul(0.85)));
    const rimSharp = pow(float(1.0).sub(ndv), float(5.2));
    const skyGlint = mix(vec3(0.18, 0.24, 0.34), vec3(0.95, 0.94, 0.90), smoothstep(-0.1, 0.75, R.y)).mul(fres).mul(0.72)
      .add(vec3(0.98, 0.99, 1.0).mul(rimSharp).mul(1.35))
      .add(winGlint);

    // Distance-blurred frosted glass milky scatter (compile-time skip when preset frost === 0!)
    const frostCol = p.frost > 0.001
      ? mix(
          vec3(0.82, 0.88, 0.94),
          vec3(0.95, 0.97, 1.0),
          clamp(mx_noise_float(wp.mul(9.5)).mul(0.18).add(0.88), float(0.0), float(1.0)),
        )
      : vec3(0.88, 0.92, 0.97);

    // Dark Beer-Lambert silhouette edge darkening (thick glass absorbs light at grazing edges!)
    const edgeDark = mix(float(0.34), float(1.0), smoothstep(0.04, 0.42, ndv));

    // Screen-space refraction genuinely bends lights, counter & bottles behind the pane!
    let opticalRgb: N;
    let opticalA: N;
    if (opts?.refractTex) {
      const wave = vec2(
        mx_noise_float(wp.xy.mul(2.4).add(wp.z.mul(1.6))),
        mx_noise_float(wp.zy.mul(2.4).add(vec2(5.1, 2.3))),
      );
      const bevelOff = wn.xy.mul(0.85).add(wave.mul(0.28)).mul(rStrength).mul(float(0.45).add(float(1.0).sub(ndv).mul(1.35)));
      const uvR = clamp(screenUV.add(bevelOff.mul(float(1.0).add(rChroma.div(max(rStrength, float(0.001)))))), vec2(0.003), vec2(0.997));
      const uvG = clamp(screenUV.add(bevelOff), vec2(0.003), vec2(0.997));
      const uvB = clamp(screenUV.add(bevelOff.mul(float(1.0).sub(rChroma.div(max(rStrength, float(0.001)))))), vec2(0.003), vec2(0.997));
      const behindG = texture(opts.refractTex, uvG).rgb;
      const behind = vec3(
        texture(opts.refractTex, uvR).r,
        behindG.g,
        texture(opts.refractTex, uvB).b,
      );
      // Simple 5-tap blur ONLY for frosted presets (`p.frost > 0.001`) so clear/amber/crystal/ruby skip 4 extra fetches!
      const refracted = p.frost > 0.001
        ? (() => {
            const fBlur = behind.add(
              texture(opts.refractTex, clamp(uvG.add(vec2(0.011, 0.004)), vec2(0.003), vec2(0.997))).rgb
                .add(texture(opts.refractTex, clamp(uvG.sub(vec2(0.011, 0.004)), vec2(0.003), vec2(0.997))).rgb)
                .add(texture(opts.refractTex, clamp(uvG.add(vec2(-0.004, 0.014)), vec2(0.003), vec2(0.997))).rgb)
                .add(texture(opts.refractTex, clamp(uvG.sub(vec2(-0.004, 0.014)), vec2(0.003), vec2(0.997))).rgb),
            ).mul(0.2);
            return mix(behind, mix(fBlur, frostCol.mul(0.65), float(0.32)), frostAmt);
          })()
        : behind;
      const tintBehind = refracted.mul(trans).mul(mix(vec3(1.0), vec3(edgeDark), float(0.75)));
      opticalRgb = tintBehind
        .add(skyGlint.mul(0.88))
        .add(dispGlow.mul(0.82))
        .add(vec3(1.0, 0.94, 0.84).mul(spec.mul(0.95)));
      opticalA = clamp(float(0.88).add(extraOp).add(rimSharp.mul(0.1)), float(0.82), float(0.99));
    } else {
      const bodyCol = mix(trans.mul(0.65).mul(edgeDark), frostCol, frostAmt.mul(0.55));
      opticalRgb = bodyCol.add(skyGlint).add(dispGlow).add(vec3(1.0, 0.97, 0.92).mul(spec));
      opticalA = clamp(
        float(0.16).add(fres.mul(0.72)).add(frostAmt.mul(0.45)).add(float(1.0).sub(trans.y.add(trans.x).mul(0.5)).mul(0.48)).add(extraOp),
        float(0.18),
        float(0.94),
      );
    }

    // Before (plain alpha): flat bland transparent plastic tint!
    const plainRgb = vec3(p.causticColor[0] * 0.75, p.causticColor[1] * 0.75, p.causticColor[2] * 0.75);
    const plainA = float(0.32);

    return vec4(mix(plainRgb, opticalRgb, u.uOptical), mix(plainA, opticalA, u.uOptical));
  })();
  return mat;
}

/**
 * Stained-glass cathedral floor shader that projects the moving sun straight through the
 * stained-glass texture onto the checkered stone floor (`ray-plane intersection`!) for vivid colored caustics!
 */
export function makeStainedCausticFloorMaterial(
  windowTex: THREE.Texture,
  u: OpticalGlassUniforms,
  opts: { windowCenter: [number, number, number]; windowSize: [number, number] },
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.lights = false;
  const wCenter = vec3(...opts.windowCenter);
  const wHalf = vec2(opts.windowSize[0] * 0.5, opts.windowSize[1] * 0.5);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).fragmentNode = Fn(() => {
    const wp = positionWorld.toVar();
    // Classic muted nave checkered stone tiles
    const cx = wp.x.mul(0.85).floor();
    const cz = wp.z.mul(0.85).floor();
    const checker = abs(cx.add(cz).mod(2.0));
    const grain = clamp(mx_noise_float(wp.xz.mul(4.5)).mul(0.12).add(0.94), float(0.0), float(1.0));
    const stone = mix(vec3(0.20, 0.21, 0.24), vec3(0.34, 0.33, 0.31), checker).mul(grain);

    // Intersect ray from floor point `wp` toward `uSunDir` with window plane `z = windowCenter.z`!
    const tHit = wCenter.z.sub(wp.z).div(clamp(u.uSunDir.z, float(-2.0), float(-0.08)));
    const hitX = wp.x.add(u.uSunDir.x.mul(tHit));
    const hitY = wp.y.add(u.uSunDir.y.mul(tHit));
    const lUv = vec2(
      hitX.sub(wCenter.x).div(wHalf.x.mul(2.0)).add(0.5),
      hitY.sub(wCenter.y).div(wHalf.y.mul(2.0)).add(0.5),
    );
    const inWin = smoothstep(0.0, 0.04, lUv.x).mul(smoothstep(1.0, 0.96, lUv.x))
      .mul(smoothstep(0.0, 0.04, lUv.y)).mul(smoothstep(1.0, 0.96, lUv.y))
      .mul(smoothstep(0.0, 0.5, tHit));
    const winRgb = texture(windowTex, clamp(lUv, vec2(0.01), vec2(0.99))).rgb;

    // Slight glowing softness across the floor + warm ambient bounce
    const caustic = winRgb.mul(inWin).mul(1.85).mul(u.uOptical);
    const lit = stone.mul(0.72).add(caustic);
    return vec4(lit, 1.0);
  })();
  return mat;
}

/**
 * Frozen alpine lake shader: deep Beer-Lambert glacial blue ice with multi-layer parallax cracks,
 * trapped white air bubbles frozen beneath the clear surface, and crisp low-sun sky glint!
 */
export function makeFrozenLakeMaterial(u: OpticalGlassUniforms): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.lights = false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).fragmentNode = Fn(() => {
    const wp = positionWorld.toVar();
    const V = cameraPosition.sub(wp).normalize().toVar();
    const ndv = clamp(abs(V.y), float(0.05), float(1.0)).toVar();
    const fres = float(0.02).add(float(0.98).mul(pow(float(1.0).sub(ndv), float(4.2)))).toVar();

    // Parallax offset into deep ice strata (`0.25 m` & `0.65 m` down!)
    const p1 = wp.xz.sub(V.xz.div(max(V.y, float(0.28))).mul(0.22));
    const p2 = wp.xz.sub(V.xz.div(max(V.y, float(0.28))).mul(0.62));

    // Crisp spiderweb stress fractures & frozen methane bubbles
    const n1 = abs(mx_noise_float(p1.mul(1.45)));
    const n2 = abs(mx_noise_float(p2.mul(2.35).add(vec2(7.1, 3.4))));
    const crack1 = float(1.0).sub(smoothstep(0.0, 0.045, n1));
    const crack2 = float(1.0).sub(smoothstep(0.0, 0.065, n2)).mul(0.65);

    const bubNoise = mx_noise_float(p1.mul(9.5).add(vec2(4.2, 8.7)));
    const bubbles = smoothstep(0.62, 0.72, bubNoise).mul(0.75);
    const bubblesDeep = smoothstep(0.66, 0.74, mx_noise_float(p2.mul(7.0))).mul(0.45);

    // Beer-Lambert glacial blue core fading to misty snow-frosted banks
    const dist = wp.xz.length();
    const depth = clamp(float(1.0).sub(dist.div(16.0)), float(0.18), float(1.0));
    const glacial = vec3(
      exp(float(-0.58).mul(depth.mul(2.2))),
      exp(float(-0.16).mul(depth.mul(2.2))),
      exp(float(-0.035).mul(depth.mul(2.2))),
    ).mul(vec3(0.46, 0.78, 0.96));
    const bankSnow = smoothstep(9.0, 14.5, dist);

    // Sharp specular sun streak across smooth surface
    const H = u.uSunDir.add(V).normalize();
    const spec = pow(max(float(0.0), H.y), float(90.0)).mul(1.4);
    const skyRef = mix(vec3(0.72, 0.85, 0.96), vec3(0.26, 0.48, 0.78), clamp(V.y, float(0.0), float(1.0))).mul(fres).mul(0.85);

    const optical = glacial
      .add(vec3(0.88, 0.96, 1.0).mul(crack1.add(crack2).mul(0.68)))
      .add(vec3(0.92, 0.98, 1.0).mul(bubbles.add(bubblesDeep).mul(0.65)))
      .add(skyRef)
      .add(vec3(1.0, 0.95, 0.86).mul(spec));
    const finalOptical = mix(optical, vec3(0.86, 0.90, 0.96), bankSnow.mul(0.82));

    // Plain alpha comparison (`Before`)
    const plain = mix(vec3(0.22, 0.44, 0.62), vec3(0.75, 0.82, 0.88), bankSnow.mul(0.75));
    return vec4(mix(plain, finalOptical, u.uOptical), 1.0);
  })();
  return mat;
}
