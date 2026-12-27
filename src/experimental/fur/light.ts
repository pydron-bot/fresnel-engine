import { LightingModel, type Node, type NodeBuilder } from 'three/webgpu';
import { diffuseColor, dot, exp, float, max, mix, normalize, positionViewDirection, pow, sqrt, vec3 } from 'three/tsl';
import type { F, V3 } from './strand';

type Direct = Parameters<LightingModel['direct']>[0];
type Sum = { addAssign(n: Node): void };

/** What the light needs to know about a spot on a strand, in view space. */
export interface StrandSpot {
  along: V3;
  normal: V3;
  /** 0 at the skin, 1 where the coat ends. */
  height: F;
  /** How much light the body lets through to this place at all. */
  open: F;
  wet: F;
  shine: F;
  glow: F;
  /** 1 where the skin itself is thin enough for light to shine through, as in an ear. */
  thin: F;
}

/** A bell curve with its middle at `at`. */
const bell = (x: F, at: number | F, wide: number | F): F => {
  const d = x.sub(at).div(wide);
  return exp(d.mul(d).mul(-0.5));
};

/**
 * Light on hair, after Kajiya and Kay and, in short, Marschner: a white highlight thrown back from the surface and shifted
 * towards the root, a second one in the hair's own colour from its back wall, light that comes straight through from
 * behind, and what is scattered from strand to strand. How deep a spot lies in the coat, measured towards the light, decides
 * how much of it arrives; of the colour of the fur more than of the others.
 */
export class FurLightingModel extends LightingModel {
  constructor(private readonly spot: () => StrandSpot) {
    super();
  }

  override direct({ lightDirection, lightColor, reflectedLight }: Direct): void {
    const { along, normal, height, open, wet, shine, glow, thin } = this.spot(), T = along, L = lightDirection as V3, V = positionViewDirection as unknown as V3, tint = diffuseColor.rgb as unknown as V3;
    const tl = dot(T, L).clamp(-0.999, 0.999).toVar(), tv = dot(T, V).clamp(-0.999, 0.999).toVar(), sl = sqrt(max(0.0001, float(1).sub(tl.mul(tl)))).toVar(), sv = sqrt(max(0.0001, float(1).sub(tv.mul(tv)))), sum = tl.add(tv).toVar();
    // Of the angle round the strand between the light and the eye: 1 the same side, -1 behind it.
    const round = dot(L.sub(T.mul(tl)), V.sub(T.mul(tv))).div(sl.mul(sv)).clamp(-1, 1).toVar();
    // How much fur lies between this spot and the light.
    const nl = dot(normal, L).toVar(), deep = float(1).sub(height), path = deep.div(max(nl, 0).mul(0.85).add(0.2)).add(max(nl.negate().sub(0.06), 0).mul(9)).toVar();
    const through = exp(path.mul(vec3(1).sub(tint.clamp(0, 0.96)).mul(0.5).add(0.36)).negate()).toVar(), clear = exp(path.mul(-0.95)).toVar();
    // Light from behind is seen where the eye looks past the body: along its edge, where only fur is in the way.
    const edge = float(1).sub(max(dot(normal, V), 0)), past = exp(deep.mul(-0.95).sub(max(nl.negate().sub(0.48), 0).mul(6))).mul(pow(edge, 6).mul(1.7).add(0.04));
    const light = (lightColor as V3).mul(pow(open, 1.6).mul(0.85).add(0.15)).toVar();
    // Dry hair is rough and every one a little askew, so its highlight is wide and weak; water makes it sharp.
    const tight = mix(0.34, 0.13, wet);
    const white = bell(sum, -0.1, tight).mul(sqrt(round.mul(0.5).add(0.5))).mul(wet.mul(0.24).add(0.05));
    const second = bell(sum, 0.16, 0.42).mul(exp(round.mul(3).sub(2.7))).mul(0.35);
    const behind = bell(sum, 0.02, 0.36).mul(exp(round.mul(-3.4).sub(3.4))).mul(glow).mul(12).mul(wet.mul(-0.45).add(1));
    // Most of what one sees has gone from hair to hair: it hardly knows which way a single one points.
    const soft = mix(sl, 1, 0.55).mul(nl.mul(0.88).add(0.12).max(0)).mul(0.3183);
    const r = reflectedLight as unknown as Record<'directDiffuse' | 'directSpecular', Sum>, front = max(nl.add(0.35), 0).min(1).toVar();
    r.directDiffuse.addAssign(light.mul(tint).mul(soft).mul(through));
    r.directSpecular.addAssign(light.mul(white.add(tint.mul(second))).mul(shine).mul(clear).mul(front).min(4));
    // Kept from burning out as a whole: cut off channel by channel, orange would turn to lemon. White fur gets there first.
    const rim = light.mul(pow(tint, vec3(0.65))).mul(behind).mul(past).toVar();
    r.directSpecular.addAssign(rim.div(max(max(rim.x, rim.y), rim.z).mul(mix(0.5, 0.9, tint.z)).add(1)));
    r.directDiffuse.addAssign(light.mul(pow(tint.add(0.02), vec3(0.8))).mul(vec3(1, 0.5, 0.26)).mul(max(nl.negate(), 0)).mul(thin).mul(0.4));
  }

  override indirect(builder: NodeBuilder): void {
    const { height, open, along, normal } = this.spot(), { irradiance, reflectedLight } = builder.context as unknown as { irradiance: V3; reflectedLight: Record<'indirectDiffuse', Sum> };
    // The sky reaches the tips and little of the roots.
    const reach = mix(0.16, 1, pow(height, 1.3)).mul(open), edge = float(1).sub(max(dot(normal, positionViewDirection as unknown as V3), 0));
    const sheen = sqrt(max(0, float(1).sub(pow(dot(along, normalize(normal.add(positionViewDirection as unknown as V3))), 2)))).mul(0.05).mul(edge.add(0.4));
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul((diffuseColor.rgb as unknown as V3).mul(0.3183).add(sheen)).mul(reach));
  }
}
