/**
 * `src/webgpu/materials/opticalEffects.ts` — Core reusable TSL optical surface helpers
 * (photonic metamaterial paint flop + corner-cube retroreflection).
 * Shared by `surfaceFx.ts` (core) and `carShowcase.ts` (game-specific) without core -> game-specific edges.
 */
import {
  Fn, abs, cameraPosition, clamp, dot, float, floor, fract,
  length, max, mix, normalWorld, positionLocal, positionWorld,
  pow, smoothstep, vec3,
} from 'three/tsl';
import { normalize } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const hash31 = Fn(([p]: [N]) => {
  const q: N = fract(p.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
});

/** Options of {@link metamaterialPaintColor}. */
export interface MetamaterialPaintOptions {
  sunDir: N;
  paintMode: N;
  customColor?: N;
  flakeScale?: number;
}

/** Photonic metamaterial chameleon car paint (colour node). */
export function metamaterialPaintColor(o: MetamaterialPaintOptions): N {
  const uSunDir = o.sunDir;
  const uPaintMode = o.paintMode;
  const flakeScale = o.flakeScale ?? 95.0;
  return Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld));
    const Nn = normalize(normalWorld);
    const ndv = clamp(dot(Nn, V), 0.0, 1.0).toVar();
    const fres = pow(float(1.0).sub(ndv), float(1.75)).toVar();

    const cCore = vec3(0.02, 0.44, 0.42);
    const cMid = vec3(0.06, 0.20, 0.72);
    const cEdge = vec3(0.56, 0.12, 0.64);
    const cGraze = vec3(0.88, 0.46, 0.12);
    const flop01 = mix(cCore, cMid, smoothstep(0.05, 0.42, fres));
    const flop02 = mix(flop01, cEdge, smoothstep(0.38, 0.72, fres));
    const metaPaint = mix(flop02, cGraze, smoothstep(0.68, 0.96, fres));

    const rallyWhite = mix(vec3(0.88, 0.90, 0.92), vec3(0.76, 0.88, 0.98), fres.mul(0.55));
    const obsidian = mix(vec3(0.025, 0.028, 0.036), vec3(0.14, 0.22, 0.34), fres.mul(0.85));

    const isWhite = uPaintMode.greaterThan(0.5).and(uPaintMode.lessThan(1.5));
    const isObs = uPaintMode.greaterThan(1.5).and(uPaintMode.lessThan(2.5));
    let basePaint: N = isObs.select(obsidian, isWhite.select(rallyWhite, metaPaint));
    if (o.customColor) {
      const c = o.customColor;
      const custom = mix(c, c.gbr.mul(0.72).add(vec3(0.10, 0.18, 0.32)), fres.mul(0.85));
      basePaint = uPaintMode.greaterThan(2.5).select(custom, basePaint);
    }

    const flakeCell = floor(positionLocal.mul(flakeScale));
    const fh: N = hash31(flakeCell);
    const fh2: N = hash31(flakeCell.add(vec3(17.3, 41.9, 9.1)));
    const sparkleDir = normalize(vec3(fh.sub(0.5), fh2.sub(0.5), float(0.85)));
    const H = normalize(V.add(normalize(uSunDir)));
    const glint = pow(max(dot(normalize(Nn.add(sparkleDir.mul(0.28))), H), float(0.0)), float(42.0));
    const flakeSparkle = smoothstep(0.55, 0.98, fh).mul(glint).mul(0.95);
    const flakeTint = isWhite.select(vec3(0.95, 0.98, 1.0), mix(vec3(0.35, 0.95, 0.85), vec3(1.0, 0.75, 0.35), fres));

    return basePaint.add(flakeTint.mul(flakeSparkle));
  })();
}

/** Options of {@link retroreflectEmissive}. */
export interface RetroreflectOptions {
  sunDir: N;
  night: N;
  baseColor: N;
  prismScale?: number;
}

/** Corner-cube / glass-microbead optical retroreflection (emissive node). */
export function retroreflectEmissive(o: RetroreflectOptions): N {
  const prismScale = o.prismScale ?? 48.0;
  return Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld));
    const Nn = normalize(normalWorld);
    const L = normalize(o.sunDir);
    const ndv = max(dot(Nn, V), float(0.0)).toVar();
    const pCell = positionLocal.mul(prismScale);
    const px = abs(fract(pCell.x.add(pCell.z)).sub(0.5)).mul(2.0);
    const py = abs(fract(pCell.y.sub(pCell.z)).sub(0.5)).mul(2.0);
    const prismFacet = float(0.72).add(smoothstep(0.1, 0.85, max(px, py)).mul(0.55));
    const sunAlign = max(dot(V, L), float(0.0));
    const solarRetro = pow(sunAlign, float(48.0)).mul(max(dot(Nn, L), float(0.0))).mul(6.5);
    const camDist = length(cameraPosition.sub(positionWorld));
    const headlampAtten = float(1.0).div(float(1.0).add(camDist.mul(camDist).mul(0.008)));
    const coaxEnvelope = smoothstep(0.18, 0.72, ndv).mul(pow(ndv, float(0.55)));
    const nightBoost = mix(float(0.95), float(2.8), o.night);
    const coaxRetro = coaxEnvelope.mul(headlampAtten).mul(nightBoost).mul(1.65);
    return o.baseColor.mul(coaxRetro.add(solarRetro).mul(prismFacet));
  })();
}
