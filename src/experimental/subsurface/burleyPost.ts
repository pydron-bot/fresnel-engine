/**
 * Ultra-only generalized Golubev 21-tap Fibonacci disk Burley screen-space subsurface blur (`PostEffect`).
 * Unlike Render Lab's single-bust `BurleySssNode`, this tracks up to `MAX_BURLEY_TARGETS = 8` arbitrary dynamic
 * world-space SSS bounding spheres (heads, hands, wax/jade/fruit objects) and **early-outs completely** when no
 * SSS pixels occupy the current view or screen region (zero cost on background pixels!).
 *
 * Uses bilateral luma/chroma edge preservation (`exp(-|Δluma| * k)`) so eyes, lips, fingers, and sharp shadow
 * silhouettes stay crisp alongside shadows, TAA, bloom, and moving/skinned meshes.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, dot, exp, float, Fn, fract, If, length, max, mix, screenUV, sin, smoothstep,
  uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { PostEffect } from '../../webgpu/game/gamePipeline';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface BurleyTarget {
  readonly worldCenter: THREE.Vector3;
  readonly worldRadius: number;
  readonly mfpMm: readonly [number, number, number];
}

export interface BurleySssPostHandle {
  readonly effect: PostEffect;
  enabled: boolean;
  strength: number;
  /** Project up to 8 dynamic SSS targets into screen-space mask circles (0 cost when none visible). */
  updateTargets(camera: THREE.PerspectiveCamera, targets: readonly BurleyTarget[], aspect?: number): number;
  readonly activeTargets: number;
}

const MAX_TARGETS = 8;

/** Precompute 21 Fibonacci disk offsets matching Render Lab's Golubev disk layout. */
const FIB_TAPS: readonly [number, number, number][] = (() => {
  const arr: [number, number, number][] = [];
  const goldenAng = 2.39996323;
  for (let i = 0; i < 21; i++) {
    const r = Math.pow((i + 0.5) / 21, 0.78);
    const a = i * goldenAng;
    arr.push([Math.cos(a) * r, Math.sin(a) * r, r]);
  }
  return arr;
})();

export function createBurleySssPostEffect(): BurleySssPostHandle {
  const uEnabled = uniform(0);
  const uStrength = uniform(0.65);
  const uAspect = uniform(16 / 9);
  const uScale = uniform(1.0);
  // Screen circles: `(uvX, uvY, uvRadius, active)` for up to 8 dynamic targets!
  const uCircles: N[] = Array.from({ length: MAX_TARGETS }, () => uniform(new THREE.Vector4(-10, -10, 0, 0)));
  // Normalized RGB MFP profile for each target (`dVec`).
  const uMfp: N[] = Array.from({ length: MAX_TARGETS }, () => uniform(new THREE.Vector3(1.0, 0.34, 0.17)));
  const projTmp = new THREE.Vector3();
  const rightTmp = new THREE.Vector3();
  let activeCount = 0;

  const effect: PostEffect = (input, ctx) => {
    const srcTex = ctx.toTexture(input);
    return Fn(() => {
      const c0 = input.rgb.toVar();
      const outRgb = c0.toVar();

      If(uEnabled.greaterThan(0.5), () => {
        // Compute tight union mask over all visible SSS bounding circles on screen.
        const mask = float(0.0).toVar();
        const radScale = float(0.0).toVar();
        const prof = vec3(1.0, 0.34, 0.17).toVar();

        for (let i = 0; i < MAX_TARGETS; i++) {
          const ci = uCircles[i];
          const dx = screenUV.x.sub(ci.x).mul(uAspect);
          const dy = screenUV.y.sub(ci.y);
          const dist = length(vec2(dx, dy));
          const rad = max(ci.z, float(0.0001));
          const m = float(1.0).sub(smoothstep(rad.mul(0.58), rad, dist)).mul(ci.w);
          const beat = m.greaterThan(mask);
          mask.assign(max(mask, m));
          radScale.assign(selectNode(beat, clamp(ci.z.mul(0.11), float(0.002), float(0.015)), radScale));
          prof.assign(selectNode(beat, uMfp[i], prof));
        }

        // Strict early-out: 0 texture taps outside visible SSS target regions!
        If(mask.greaterThan(0.02), () => {
          const px = screenUV.mul(vec2(1280.0, 720.0));
          const rot = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715))))).mul(6.2831853);
          const ca = cos(rot).toVar();
          const sa = sin(rot).toVar();
          const luma0 = dot(c0, vec3(0.2126, 0.7152, 0.0722)).toVar();
          const dVec = max(prof, vec3(0.08)).toVar();
          const rUv = radScale.mul(uScale).toVar();

          const acc = c0.mul(0.58).toVar();
          const wAcc = vec3(0.58).toVar();
          for (const [ox, oy, rr] of FIB_TAPS) {
            const rx = float(ox).mul(ca).sub(float(oy).mul(sa));
            const ry = float(ox).mul(sa).add(float(oy).mul(ca));
            const suv = clamp(screenUV.add(vec2(rx.div(uAspect), ry).mul(rUv)), vec2(0.002), vec2(0.998));
            const sc = srcTex.sample(suv).rgb;
            // Bilateral luma/edge guard keeps eyes, nostrils, lips, and shadows sharp!
            const sl = dot(sc, vec3(0.2126, 0.7152, 0.0722));
            const edgeW = exp(abs(sl.sub(luma0)).mul(11.0).negate());
            const rScaled = float(rr).mul(2.1);
            const burley = exp(rScaled.negate().div(dVec)).add(exp(rScaled.negate().div(dVec.mul(3.0)))).mul(edgeW);
            acc.addAssign(sc.mul(burley));
            wAcc.addAssign(burley);
          }
          const diffused = acc.div(max(wAcc, vec3(1e-4)));
          outRgb.assign(mix(c0, diffused, mask.mul(uStrength)));
        });
      });

      return vec4(outRgb, input.a);
    })();
  };

  function selectNode(cond: N, a: N, b: N): N {
    return mix(b, a, cond.toFloat());
  }

  return {
    effect,
    get enabled() { return uEnabled.value > 0.5; },
    set enabled(v: boolean) { uEnabled.value = v ? 1 : 0; },
    get strength() { return uStrength.value; },
    set strength(v: number) { uStrength.value = v; },
    get activeTargets() { return activeCount; },
    updateTargets(camera, targets, aspect = camera.aspect) {
      uAspect.value = aspect;
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      camera.updateMatrixWorld();
      rightTmp.setFromMatrixColumn(camera.matrixWorld, 0);

      let slot = 0;
      for (let i = 0; i < targets.length && slot < MAX_TARGETS; i++) {
        const t = targets[i];
        projTmp.copy(t.worldCenter).project(camera);
        if (projTmp.z < -1 || projTmp.z > 1) continue;
        const uvX = projTmp.x * 0.5 + 0.5;
        const uvY = 1 - (projTmp.y * 0.5 + 0.5);
        const camDist = Math.max(0.25, camera.position.distanceTo(t.worldCenter));
        const uvRad = Math.min(0.45, Math.max(0.015, (t.worldRadius / (camDist * tanHalfFov)) * 0.55));
        // Skip completely off-screen circles.
        if (uvX + uvRad < 0 || uvX - uvRad > 1 || uvY + uvRad < 0 || uvY - uvRad > 1) continue;
        uCircles[slot].value.set(uvX, uvY, uvRad, 1);
        const mMax = Math.max(t.mfpMm[0], t.mfpMm[1], t.mfpMm[2], 0.5);
        uMfp[slot].value.set(t.mfpMm[0] / mMax, t.mfpMm[1] / mMax, t.mfpMm[2] / mMax);
        slot++;
      }
      activeCount = slot;
      for (let i = slot; i < MAX_TARGETS; i++) {
        uCircles[i].value.set(-10, -10, 0, 0);
      }
      return slot;
    },
  };
}
