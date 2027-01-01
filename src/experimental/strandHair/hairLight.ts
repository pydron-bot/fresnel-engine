/**
 * Dual-lobe hair shading extending `FurLightingModel` (`src/experimental/fur/light.ts`).
 * Adds per-hair cuticle tilt (soft satin band rather than a mirror highlight), narrower uncolored
 * root-shifted primary lobe (R), wider melanin-colored tip-shifted secondary lobe (TRT),
 * and Beer-Lambert self-shadow transmission (golden in fair hair, near-black in dark hair).
 */
import { type NodeBuilder } from 'three/webgpu';
import { diffuseColor, dot, exp, float, max, mix, normalize, positionViewDirection, pow, sqrt, vec3 } from 'three/tsl';
import { FurLightingModel, type StrandSpot } from '../fur/light';
import type { F, V3 } from '../fur/strand';

type Direct = Parameters<FurLightingModel['direct']>[0];
type Sum = { addAssign(n: unknown): void };

export interface HairSpot extends StrandSpot {
  /** Per-strand tangent jitter / cuticle tilt offset (`-1..1` scaled to radians). */
  tilt: F;
  /** Beer-Lambert RGB light transmission from screen-space depth walk (`1` = unshadowed). */
  shadowTint: V3;
  /** Scalar self-shadow visibility (`0..1`) for specular dimming. */
  shadowVis: F;
  /** How deep this strand sits inside the hair volume (`0` outer .. `1` inner). */
  depthInHair: F;
}

const bell = (x: F, at: number | F, wide: number | F): F => {
  const d = x.sub(at).div(wide);
  return exp(d.mul(d).mul(-0.5));
};

export class HairLightingModel extends FurLightingModel {
  constructor(private readonly hairSpot: () => HairSpot) {
    super(hairSpot);
  }

  override direct({ lightDirection, lightColor, reflectedLight }: Direct): void {
    const s = this.hairSpot();
    const { along, normal, height, open, wet, shine, glow, tilt, shadowTint, shadowVis, depthInHair } = s;
    const T = along;
    const L = lightDirection as V3;
    const V = positionViewDirection as unknown as V3;
    const tint = diffuseColor.rgb as unknown as V3;

    const tl = dot(T, L).clamp(-0.999, 0.999).toVar();
    const tv = dot(T, V).clamp(-0.999, 0.999).toVar();
    const sl = sqrt(max(0.0001, float(1).sub(tl.mul(tl)))).toVar();
    const sv = sqrt(max(0.0001, float(1).sub(tv.mul(tv)))).toVar();
    const sum = tl.add(tv).toVar();
    // Azimuthal cosine around strand: +1 same side (reflection), -1 opposite side (transmission).
    const round = dot(L.sub(T.mul(tl)), V.sub(T.mul(tv))).div(sl.mul(sv)).clamp(-1, 1).toVar();

    // Cheap Beer-Lambert hair-depth term (always active; carries full self-shadow on Phone).
    const nl = dot(normal, L).toVar();
    const deep = float(1).sub(height).mul(0.55).add(depthInHair.mul(0.65));
    const path = deep.div(max(nl, 0).mul(0.85).add(0.24)).add(max(nl.negate().sub(0.10), 0).mul(5.5)).toVar();
    const through = exp(path.mul(vec3(1).sub(tint.clamp(0, 0.95)).mul(0.55).add(0.28)).negate()).toVar();
    const clear = exp(path.mul(-0.82)).toVar();

    // Screen-space shadowed direct light carries golden melanin transmission in fair hair!
    const light = (lightColor as V3).mul(pow(open, 1.4).mul(0.82).add(0.18)).toVar();
    const shadowedLight = light.mul(shadowTint).toVar();

    // Per-hair shifted dual lobes:
    //   R   (primary): narrow, uncolored, shifted toward root (-0.11 + small cuticle tilt).
    //   TRT (secondary): wide, tinted with strand melanin, shifted toward tip (+0.18 + tilt).
    const primaryShift = float(-0.11).add(tilt.mul(0.065));
    const secondaryShift = float(0.18).add(tilt.mul(0.095));
    const primaryWidth = mix(0.115, 0.068, wet);
    const secondaryWidth = mix(0.29, 0.19, wet);

    const lobeR = bell(sum, primaryShift, primaryWidth)
      .mul(sqrt(round.mul(0.5).add(0.5)))
      .mul(mix(0.22, 0.42, wet));
    const lobeTRT = bell(sum, secondaryShift, secondaryWidth)
      .mul(exp(round.mul(2.4).sub(2.1)))
      .mul(0.62);

    // Back-transmitted rim (TT) when backlit.
    const edge = float(1).sub(max(dot(normal, V), 0));
    const past = exp(deep.mul(-0.85).sub(max(nl.negate().sub(0.45), 0).mul(4.5))).mul(pow(edge, 4.2).mul(1.6).add(0.06));
    const lobeTT = bell(sum, 0.03, 0.34).mul(exp(round.mul(-3.2).sub(3.0))).mul(glow).mul(3.2).mul(wet.mul(-0.4).add(1));

    // Soft multiple scattering across strands (slightly warmer deeper inside).
    const soft = mix(sl, 1, 0.62).mul(nl.mul(0.76).add(0.24).max(0)).mul(0.3183);
    const r = reflectedLight as unknown as Record<'directDiffuse' | 'directSpecular', Sum>;
    const front = max(nl.add(0.45), 0).min(1).toVar();

    r.directDiffuse.addAssign(shadowedLight.mul(tint).mul(soft).mul(through));
    // Specular: R is uncolored white, TRT is colored by deeper warmer tint (tint^0.85).
    const trtCol = pow(tint.add(0.002), vec3(0.85)).mul(vec3(1.06, 0.94, 0.84));
    const specVis = clear.mul(front).mul(shadowVis.mul(0.82).add(0.18));
    const lobeRCol = mix(vec3(1.0), pow(tint.add(0.004), vec3(0.45)), float(0.42));
    r.directSpecular.addAssign(light.mul(lobeRCol.mul(lobeR.mul(0.75)).add(trtCol.mul(lobeTRT.mul(0.78)))).mul(shine).mul(specVis).min(1.6));
    const rim = light.mul(pow(tint.add(0.004), vec3(0.62))).mul(lobeTT).mul(past).toVar();
    r.directSpecular.addAssign(rim.div(max(max(rim.x, rim.y), rim.z).mul(mix(0.45, 0.88, tint.z)).add(1)));
  }

  override indirect(builder: NodeBuilder): void {
    const { height, open, along, normal, depthInHair } = this.hairSpot();
    const { irradiance, reflectedLight } = builder.context as unknown as {
      irradiance: V3;
      reflectedLight: Record<'indirectDiffuse', Sum>;
    };
    const tint = diffuseColor.rgb as unknown as V3;
    const reach = mix(0.54, 0.96, pow(height, 0.9)).mul(mix(1.0, 0.52, depthInHair)).mul(open);
    const edge = float(1).sub(max(dot(normal, positionViewDirection as unknown as V3), 0));
    const sheen = sqrt(max(0, float(1).sub(pow(dot(along, normalize(normal.add(positionViewDirection as unknown as V3))), 2))))
      .mul(0.026)
      .mul(edge.add(0.35));
    // Slightly warmer indirect bounce deep in hair from light scattering through neighbors.
    const bounceTint = mix(tint, tint.mul(vec3(1.12, 0.92, 0.76)), depthInHair.mul(0.45));
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul(bounceTint.mul(0.3183).add(tint.mul(sheen))).mul(reach));
  }
}
