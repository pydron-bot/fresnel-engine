/**
 * Skin and clothes of a `MeasuredSkin` in one material (`src/experimental/people/clothesMaterial.ts`): a weave that stays
 * on the cloth, creases that come at the elbows and knees as they bend, and what the weather and the ground leave on it.
 * One for all the people there are.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, cos, cross, dot, exp, float, mix, mx_noise_float, normalize, normalView, positionView, sign, smoothstep, uniform, varying, vec3 } from 'three/tsl';

/** TSL graphs mix many node types; checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export class ClothesMaterial extends THREE.MeshStandardNodeMaterial {
  private readonly damp = uniform(0);
  private readonly mud = uniform(0);

  /** `creases`: false leaves out the folds, for phones. */
  constructor(options: { creases?: boolean } = {}) {
    super();
    const rest: N = varying(attribute('rest', 'vec4')), at: N = rest.xyz, cloth: N = rest.w, colour: N = varying(attribute('color', 'vec3'));
    // Threads, as long as they are wider than a pixel.
    const near = float(1).sub(smoothstep(0.0015, 0.006, abs(at.y.fwidth()).add(abs(at.x.fwidth())))), weave = mx_noise_float(at.mul(vec3(420, 60, 420))).add(mx_noise_float(at.mul(vec3(60, 420, 60)).add(9))).mul(0.06).mul(near).mul(cloth), worn = mx_noise_float(at.mul(6)).mul(0.05).mul(cloth);
    // Mud splashes up from the ground, and thins out.
    const high = this.mud.mul(0.75), dirt = this.mud.greaterThan(0).select(smoothstep(high, high.mul(0.15), at.y.add(mx_noise_float(at.mul(14)).mul(0.12)).add(mx_noise_float(at.mul(60)).mul(0.07))), 0).mul(cloth).mul(0.85);
    this.colorNode = mix(colour.mul(float(1).add(weave).add(worn)), vec3(0.11, 0.075, 0.045), dirt).mul(float(1).sub(this.damp.mul(cloth).mul(0.45)));
    this.roughnessNode = mix(float(0.62).sub(this.damp.mul(0.3)), float(0.9).sub(this.damp.mul(0.45)), cloth);
    if (options.creases === false) return;
    const bend: N = (uniform(new THREE.Vector4()) as N).onObjectUpdate(({ object }: { object: THREE.Object3D }) => (object.userData.bend as THREE.Vector4 | undefined) ?? STRAIGHT), fold: N = attribute('fold', 'vec3'), which = fold.z;
    const bent: N = varying(which.lessThan(-0.5).select(0, which.lessThan(0.5).select(bend.x, which.lessThan(1.5).select(bend.y, which.lessThan(2.5).select(bend.z, bend.w))))), along: N = varying(fold.x), inside: N = varying(fold.y);
    // Across the limb where it closes, wavy, a few of them; and the soft rumples cloth always has.
    const wide = along.div(0.075), much = exp(wide.mul(wide).negate()).mul(smoothstep(0.15, 1.6, bent)).mul(smoothstep(-0.5, 0.7, inside)), ridges = cos(along.mul(230).add(mx_noise_float(at.mul(vec3(26, 8, 26))).mul(3.2)));
    const h: N = ridges.mul(much).mul(0.0032).add(mx_noise_float(at.mul(vec3(13, 7, 13))).mul(0.0035)).mul(cloth).toVar();
    const dx: N = positionView.dFdx(), dy: N = positionView.dFdy(), r1 = cross(dy, normalView), r2 = cross(normalView, dx), det = dot(dx, r1).toVar(), slope = r1.mul(h.dFdx()).add(r2.mul(h.dFdy())).mul(sign(det)), most = abs(det).add(1e-12);
    // At the outline a pixel spans a whole fold: there it stays smooth.
    const steep = slope.div(most), tilt = steep.div(clamp(steep.length(), 1, 1e6));
    this.normalNode = normalize(normalView.sub(tilt.mul(0.8)));
  }

  /** How wet the clothes are, 0 to 1. */
  get wet(): number { return this.damp.value; }
  set wet(v: number) { this.damp.value = Math.min(1, Math.max(0, v)); }

  /** Mud from the ground up, 0 to 1. */
  get dirt(): number { return this.mud.value; }
  set dirt(v: number) { this.mud.value = Math.min(1, Math.max(0, v)); }
}

const STRAIGHT = new THREE.Vector4();
