/**
 * A camera that goes through the surface (`WaterOnLens`): the waterline across the glass, the film and the drops when it
 * comes up; and what drifts in the water (`WaterSpecks`). What the water does to the view below, its colour, haze and
 * shafts of light, is `GamePipeline`'s (`underwater`, `underwaterDepth`).
 *
 *   const lens = new WaterOnLens();
 *   const pipeline = await GamePipeline.create(scene, camera, { waterline: lens.line });
 *   pipeline.addPostEffect('water on the lens', lens.effect);
 *   each frame: lens.update(dt, sea.time, camera, (x, z) => sea.heightAt(x, z));
 *               pipeline.render(dt, undefined, { underwater: lens.under, underwaterDepth: lens.depth });
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, float, floor, Fn, fract, If, length, max, mix, positionGeometry, pow, screenUV, sin, smoothstep, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { PostEffectContext } from '../game/gamePipeline';
import { WATER_TYPES, type WaterTypeName } from './waterOptics';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Cosine of water→air critical angle (48.6° from straight up). */
export const SNELL_CRITICAL_COS = Math.cos(Math.asin(1 / 1.333));

/** How much of the world above shows from below at an angle: 0 the water mirrors itself … 1 the bright window overhead. */
export function snellWindowTransmission(cosTheta: number): number {
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return sm(SNELL_CRITICAL_COS - 0.08, SNELL_CRITICAL_COS + 0.06, cosTheta);
}

/** When the camera comes up: a film of water runs off the glass (0.7 s), then drops stay on it and dry (3.8 s). */
export class LensDropsController {
  private wasUnder = false;
  /** The drops, 1 … 0. */
  wetness = 0;
  /** The film, 1 … 0. */
  sheet = 0;
  age = 0;

  step(dt: number, eyeY: number, waterY: number): number {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    const isUnder = eyeY < waterY;
    if (isUnder) {
      this.wasUnder = true;
      this.wetness = 1;
      this.sheet = 0;
      this.age = 0;
      return 0; // no lens drops while completely submerged
    }
    if (this.wasUnder) {
      this.wasUnder = false;
      this.wetness = 1;
      this.sheet = 1;
      this.age = 0;
    }
    if (this.wetness > 0) {
      this.age += safeDt;
      this.sheet = Math.max(0, 1 - this.age / 0.72);
      this.wetness = Math.max(0, 1 - this.age / 3.8);
    }
    return this.wetness;
  }

  dry(): void {
    this.wasUnder = false;
    this.wetness = this.sheet = 0;
  }

  /** Wet it as if it had just come up. */
  trigger(): void {
    this.wasUnder = false;
    this.wetness = 1;
    this.sheet = 1;
    this.age = 0;
  }
}

/** One size of drop: how many across the picture, how many of the places are taken, how large, how fast they run. */
interface Drops {
  across: number;
  turn: number;
  seed: number;
  empty: number;
  small: number;
  large: number;
  run: number;
}
const SIZES: readonly Drops[] = [
  { across: 17, turn: 0.47, seed: 1.3, empty: 0.86, small: 0.05, large: 0.14, run: 0 },
  { across: 9, turn: -0.71, seed: 5.9, empty: 0.8, small: 0.06, large: 0.19, run: 0 },
  { across: 6.5, turn: -0.06, seed: 3.7, empty: 0.68, small: 0.09, large: 0.2, run: 0.26 },
];

const tint = new THREE.Color();

export interface WaterOnLensOptions {
  /** How far before the eye the glass is, m. The camera's `near` should be the same, so that nothing is drawn before it (default 0.5). */
  glass?: number;
  /** Bend the picture in the drops. It takes a copy of the picture while the glass is wet (default true). */
  bend?: boolean;
}

export class WaterOnLens {
  readonly drops = new LensDropsController();
  /** Which part of the picture is under water: for `GamePipeline`'s `waterline`. */
  readonly line = uniform(new THREE.Vector3(0, 0, 1));
  /** What water that is: for `GamePipeline`'s `waterKind`. {@link setWaterType} changes it. */
  readonly kind = uniform(new THREE.Vector4(1, 1, 1, 1));
  /** 0 … 1: any of the glass is under. */
  under = 0;
  /** How deep the eye is, m. */
  depth = 0;
  private readonly glass: number;
  private readonly bend: boolean;
  private readonly uTime = uniform(0);
  private readonly uDrops = uniform(0);
  private readonly uFilm = uniform(0);
  private readonly uAge = uniform(0);
  private readonly uAspect = uniform(1);
  private readonly uCross = uniform(0);
  private readonly uDay = uniform(1);
  private copy: { autoUpdate?: boolean; needsUpdate?: boolean } | null = null;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor(opts: WaterOnLensOptions = {}) {
    this.glass = opts.glass ?? 0.5;
    this.bend = opts.bend !== false;
  }

  /** The post effect: `pipeline.addPostEffect(id, lens.effect)`. */
  readonly effect = (input: N, ctx: PostEffectContext): N => {
    const copy: N = this.bend ? ctx.toTexture(input) : null;
    // A copy that is a pass of its own rests while the glass is dry.
    this.copy = copy && copy !== input && 'autoUpdate' in copy ? copy : null;
    const picture: N = this.copy ? input : copy ?? input;
    return Fn(() => {
      const out: N = vec4(picture).toVar();
      const p: N = vec2(screenUV.x, screenUV.y.oneMinus()), t = this.uTime;
      If(this.uDrops.greaterThan(0.01), () => {
        const at: N = vec2(p.x.sub(0.5).mul(this.uAspect), p.y.sub(0.5));
        const off: N = vec2(0).toVar(), cover: N = float(0).toVar(), edge: N = float(0).toVar(), shine: N = float(0).toVar();
        for (const d of SIZES) {
          const c = Math.cos(d.turn), s = Math.sin(d.turn);
          const g: N = vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c))).mul(d.across).add(vec2(d.seed, d.seed * 0.63)).toVar();
          const cell: N = floor(g).toVar(), f: N = fract(g).sub(0.5).toVar();
          const h = (a: number, b: number): N => fract(sin(cell.x.mul(a + d.seed).add(cell.y.mul(b))).mul(43758.5453)).toVar();
          const h1 = h(127.1, 311.7), h2 = h(269.5, 183.3), h3 = h(419.2, 97.7);
          const x: N = h1.sub(0.5).mul(0.6), y: N = d.run ? float(0.3).sub(fract(this.uAge.mul(d.run).mul(h3.mul(0.5).add(0.7)).add(h2)).mul(0.6)) : h2.sub(0.5).mul(0.6);
          const r: N = mix(float(d.small), float(d.large), h3.mul(h3)).toVar();
          const to: N = f.sub(vec2(x, y)).toVar(), far: N = length(to.mul(vec2(1, d.run ? 0.85 : 1))).div(r).toVar();
          // Each dries in its own time.
          const there: N = smoothstep(d.empty, d.empty + 0.02, fract(h1.add(h2))).mul(smoothstep(h3.mul(0.7), h3.mul(0.7).add(0.12), this.uDrops));
          const on: N = smoothstep(1, 0.86, far).mul(there).toVar();
          off.addAssign(to.div(r).mul(on).mul(far.mul(far).mul(0.5).add(0.5)).mul(r).mul(-1.7 / d.across * 4));
          cover.assign(max(cover, on));
          edge.assign(max(edge, smoothstep(0.62, 1, far).mul(on)));
          shine.addAssign(pow(clamp(float(1).sub(length(to.div(r).add(vec2(0.32, -0.36))).mul(2.6)), 0, 1), 1.5).mul(on));
        }
        const inDrop: N = copy ? copy.sample(clamp(screenUV.add(vec2(off.x.div(this.uAspect), off.y.negate())), 0.002, 0.998)).rgb : out.rgb.mul(1.12);
        out.rgb.assign(mix(out.rgb, inDrop.mul(float(1).sub(edge.mul(0.42))).add(shine.mul(0.5).mul(this.uDay)), cover));
        // The film: its lower edge slides down the glass.
        const lip: N = float(1.12).sub(this.uFilm.mul(1.25)).add(sin(p.x.mul(9).add(t.mul(3))).mul(0.03)).add(sin(p.x.mul(23).sub(t.mul(2.1))).mul(0.014)).oneMinus();
        const film: N = smoothstep(lip.add(0.02), lip.sub(0.05), p.y).mul(smoothstep(0, 0.1, this.uFilm)).toVar();
        const bent: N = vec2(sin(p.y.mul(21).add(p.x.mul(6)).add(t.mul(5))).mul(0.016), sin(p.x.mul(17).add(t.mul(4))).mul(0.022));
        const through: N = copy ? copy.sample(clamp(screenUV.add(bent), 0.002, 0.998)).rgb : out.rgb;
        out.rgb.assign(mix(out.rgb, through.mul(vec3(0.8, 0.95, 0.99)), film.mul(0.9)));
        out.rgb.addAssign(smoothstep(0.03, 0, abs(p.y.sub(lip))).mul(smoothstep(0, 0.1, this.uFilm)).mul(0.14).mul(this.uDay));
      });
      // Where the surface meets the glass it climbs a little and gathers the light.
      If(this.uCross.greaterThan(0.5), () => {
        const l = this.line, far: N = l.x.mul(screenUV.x).add(l.y.mul(screenUV.y)).add(l.z).div(max(length(vec2(l.x.div(this.uAspect), l.y)), 0.0001)).toVar();
        const dark: N = smoothstep(0.011, 0.001, abs(far.sub(0.004))), bright: N = smoothstep(0.004, 0.0008, abs(far.add(0.002)));
        out.rgb.assign(out.rgb.mul(float(1).sub(dark.mul(0.5))).add(vec3(0.62, 0.86, 0.9).mul(bright).mul(0.42).mul(this.uDay)));
      });
      return out;
    })();
  };

  /** The water round the lens: the same name as `OpenWaterPro.setWaterType` takes. */
  setWaterType(name: WaterTypeName): void {
    const to = WATER_TYPES[name], clear = WATER_TYPES.lagoon, a = tint.set(to.underFogColor), k = this.kind.value;
    k.set(a.r, a.g, a.b, to.underFogDensity / clear.underFogDensity);
    a.set(clear.underFogColor);
    k.x /= a.r;
    k.y /= a.g;
    k.z /= a.b;
  }

  /** Wipe the glass: the camera is somewhere else. */
  dry(): void {
    this.drops.dry();
  }

  /** `heightAt` is the sea's surface now, m; `day` 0 … 1 how bright a highlight may be. */
  update(dt: number, time: number, camera: THREE.PerspectiveCamera, heightAt: (x: number, z: number) => number, day = 1): void {
    const { right, up, ahead, glass } = this, e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14];
    right.set(e[0], e[1], e[2]);
    up.set(e[4], e[5], e[6]);
    ahead.set(-e[8], -e[9], -e[10]);
    // The water at the glass, as a plane: its height and slopes from three places.
    const gx = x + ahead.x * glass, gz = z + ahead.z * glass, step = 0.3, h = heightAt(gx, gz);
    const sx = (heightAt(gx + step, gz) - h) / step, sz = (heightAt(gx, gz + step) - h) / step;
    // Height over that plane is linear across the glass: a·u + b·v + c. The projection may be off-centre.
    const m = camera.projectionMatrix.elements, tx = glass / m[0], ty = glass / m[5];
    const over = (vx: number, vy: number, vz: number): number => vy - sx * vx - sz * vz;
    const perX = over(right.x, right.y, right.z) * tx, perY = over(up.x, up.y, up.z) * ty;
    const middle = over(x - gx + ahead.x * glass, y - h + ahead.y * glass, z - gz + ahead.z * glass) + perX * m[8] + perY * m[9];
    // From -1 … 1 to u, v; v runs down.
    const a = perX * 2, b = perY * -2, c = middle - perX + perY;
    const size = Math.max(1e-4, Math.hypot(a, b));
    this.line.value.set(a / size, b / size, c / size);
    let most = -Infinity, least = Infinity;
    for (let i = 0; i < 4; i++) {
      const v = a * (i & 1) + b * (i >> 1) + c;
      most = Math.max(most, v);
      least = Math.min(least, v);
    }
    this.under = least < 0 ? 1 : 0;
    this.uCross.value = least < 0 && most > 0 ? 1 : 0;
    this.depth = Math.max(0, h - y);
    const wet = this.drops.step(dt, most > 0 ? 1 : -1, 0);
    this.uTime.value = time;
    this.uDrops.value = wet;
    this.uFilm.value = this.drops.sheet;
    this.uAge.value = this.drops.age;
    this.uAspect.value = camera.aspect;
    this.uDay.value = day;
    if (this.copy) this.copy.autoUpdate = wet > 0;
  }
}

/** Fine things that hang in the water round the camera and drift: one instanced draw, moved in the shader. */
export class WaterSpecks {
  readonly mesh: THREE.InstancedMesh;
  private readonly uTime = uniform(0);
  private readonly uLight = uniform(new THREE.Color(0.7, 0.85, 0.9));
  private readonly uLevel = uniform(0);

  constructor(count = 240, span = 14) {
    const g = new THREE.PlaneGeometry(1, 1), at = new Float32Array(count * 4);
    let seed = 9187;
    const rand = (): number => {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < at.length; i++) at[i] = rand();
    g.setAttribute('aSpeck', new THREE.InstancedBufferAttribute(at, 4));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    m.name = 'sea: specks';
    m.lights = false;
    const a: N = attribute('aSpeck', 'vec4'), t = this.uTime;
    const drift: N = vec3(t.mul(0.05).add(sin(t.mul(0.3).add(a.w.mul(40))).mul(0.12)), t.mul(-0.03).add(sin(t.mul(0.24).add(a.x.mul(30))).mul(0.1)), t.mul(0.03));
    // A block of water that repeats, with the camera always in its middle.
    const world: N = fract(a.xyz.add((drift as N).sub(cameraPosition).div(span))).sub(0.5).mul(span).add(cameraPosition).toVar();
    const near: N = length(world.sub(cameraPosition));
    const size: N = a.w.mul(a.w).mul(0.022).add(0.006), corner: N = positionGeometry.xy;
    m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(world, 1)).add(vec4(corner.mul(size), 0, 0)));
    const seen: N = varying(smoothstep(span * 0.5, span * 0.2, near).mul(smoothstep(0.6, 1.6, near)).mul(smoothstep(0, 0.5, this.uLevel.sub(world.y))));
    m.colorNode = this.uLight as N;
    m.opacityNode = smoothstep(0.5, 0.1, length(uv().sub(0.5))).mul(seen).mul(0.55);
    this.mesh = new THREE.InstancedMesh(g, m, count);
    this.mesh.name = 'sea: specks';
    this.mesh.frustumCulled = false;
    const one = new THREE.Matrix4();
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, one);
  }

  /** `level` is the height of the surface over the camera, m; `light` the light down there, linear. */
  update(time: number, under: boolean, level: number, light: THREE.Color): void {
    this.mesh.visible = under;
    this.uTime.value = time;
    this.uLevel.value = level;
    this.uLight.value.copy(light);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
