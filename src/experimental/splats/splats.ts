/**
 * Draws a captured place: every splat a soft ellipse on the screen, all of them in one instanced draw, the farthest first.
 *
 * Scans are made for pictures as a screen shows them, so they are mixed in those colours, not in light: draw them into a
 * target of display colours, after the engine's solid things, whose materials `forDisplay` turns to the same colours.
 * Solid things then hide splats by their depth, and splats cover what is behind them by their opacity.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, clamp, cos, dot, exp, float, Fn, fract, If, int, ivec2, length, mat3, max, min, mix, modelViewMatrix, modelWorldMatrix, modelWorldMatrixInverse, normalize, output,
  positionGeometry, pow, select, sin, smoothstep, sqrt, sRGBTransferEOTF, sRGBTransferOETF, textureLoad, uint, uintBitsToFloat, uniform, uniformArray, unpackHalf2x16, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import { splatBounds, thinSplats, type SplatCloud, type SplatDegree } from './cloud';
import { SplatSorter } from './order';
import { PACK_WIDTH, packSplats, shTexels, type PackedSplats } from './pack';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- node graphs mix many types

export interface SplatLimits {
  /** Most splats drawn; a bigger scan is thinned to its most important ones. */
  splats: number;
  /** Most harmonics used: how finely colours change with the view. */
  degree: SplatDegree;
}
export function splatLimitsFor(tier: QualityTier): SplatLimits {
  return { phone: { splats: 300_000, degree: 0 }, low: { splats: 400_000, degree: 0 }, medium: { splats: 900_000, degree: 1 }, high: { splats: 1_500_000, degree: 2 }, ultra: { splats: 3_000_000, degree: 3 } }[tier] as SplatLimits;
}

/** Lamps that can shine on a place at once. */
export const SPLAT_LAMPS = 4;
/** Spots at once where something solid sits close and takes light from round about away. */
export const SPLAT_CONTACTS = 4;

/** A light that shines on the splats, in the world. */
export interface SplatLamp {
  position: THREE.Vector3;
  /** Light, as three's colours; bright ones go above 1. */
  color: THREE.Color;
  /** How far it reaches, metres; 0 is off. */
  reach: number;
  /** Where a beam points, and the cosine of its half angle; -1 shines all round. */
  direction: THREE.Vector3;
  cone: number;
}

/** How the light of a place is changed. All colours multiply. */
export class SplatLook {
  readonly exposure = uniform(1);
  readonly tint = uniform(new THREE.Color(1, 1, 1));
  /** What the dark and the bright parts are multiplied by. */
  readonly shade = uniform(new THREE.Color(1, 1, 1));
  readonly light = uniform(new THREE.Color(1, 1, 1));
  readonly saturation = uniform(1);
  readonly haze = uniform(new THREE.Color(1, 1, 1));
  /** How thick the haze is, for each metre. */
  readonly thickness = uniform(0);

  /** The change, for a colour in light. */
  apply(color: N): N {
    const l = dot(color, vec3(0.2126, 0.7152, 0.0722)).toVar();
    return mix(vec3(l), color, this.saturation).max(0).mul(mix(this.shade, this.light, smoothstep(0.02, 0.5, l))).mul(this.tint).mul(this.exposure);
  }
}

export interface SplatsOptions extends Partial<SplatLimits> {
  /** Put the sorting into a worker. Default: where there are workers. */
  worker?: boolean;
  /** Share one look between several. */
  look?: SplatLook;
}

/** The way light becomes the colours of a screen, softly bent before white; `forDisplay` and glass use it. */
export const displayColor = (light: N): N => {
  const x = max(light, 0).toVar();
  // Straight up to 0.7, then ever slower towards 1.
  const bent = float(1).sub(exp(x.sub(0.7).div(-0.42)).mul(0.3));
  return sRGBTransferOETF(mix(x, max(bent, 0), smoothstep(0.55, 0.85, x)).clamp(0, 1.2));
};

/** Make a lit material of the engine come out in display colours, to stand among splats. */
export function forDisplay<M extends THREE.NodeMaterial>(material: M, exposure: N = 1): M {
  material.outputNode = vec4(displayColor((output as N).rgb.mul(exposure)), (output as N).a);
  return material;
}

const quad = (): THREE.InstancedBufferGeometry => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

function table(data: Uint32Array, rows: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint32Array<ArrayBuffer>, PACK_WIDTH, rows, THREE.RGBAIntegerFormat, THREE.UnsignedIntType);
  t.needsUpdate = true;
  return t;
}

/** Where a splat ends, in standard deviations, and how much is left of it there. */
const EDGE = 2.6, RIM = Math.exp(-EDGE * EDGE * 0.5);

/** Parts of a vertex program: a splat as it is stored, and as it is seen. */
interface Splat { id: N; bits: N; place: N; size: N; shape: N; sway: N; seed: N; here: N }
interface Ellipse { fainter: N; long: N; short: N; offset: (corner: N) => N }

export class Splats {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  readonly look: SplatLook;
  readonly count: number;
  /** How many the scan had before it was thinned. */
  readonly given: number;
  readonly degree: SplatDegree;
  readonly center: THREE.Vector3;
  readonly radius: number;
  /** 0 all are drifting points, 1 the place stands. */
  readonly reveal = uniform(1);
  /** From where it gathers, in the cloud's own space, and how far away the last ones are. */
  readonly from = uniform(new THREE.Vector3());
  readonly reach = uniform(1);
  readonly time = uniform(0);
  readonly wind = uniform(1);
  /** Pixels of the target it is drawn into. */
  readonly pixels = uniform(new THREE.Vector2(1, 1));
  /** 1 writes light instead of display colours: for pictures that light other things. */
  readonly asLight = uniform(0);
  /** Splats smaller than this many pixels are drawn this big, and as much fainter. */
  readonly smallest = uniform(0.45);
  /** A lens: what is not `focus` metres away gets blurred, by up to `blur` thousandths of the picture's height. 0 is all sharp. */
  readonly focus = uniform(3);
  readonly blur = uniform(0);
  readonly lamps: SplatLamp[] = Array.from({ length: SPLAT_LAMPS }, () => ({ position: new THREE.Vector3(), color: new THREE.Color(), reach: 0, direction: new THREE.Vector3(0, -1, 0), cone: -1 }));
  /** Middle and radius of the solid things that darken the floor right under them; radius 0 is none. */
  readonly contacts: THREE.Vector4[] = Array.from({ length: SPLAT_CONTACTS }, () => new THREE.Vector4());
  /** Shadows of solid things on the splats: see `SplatShadows`. */
  readonly shadowMatrix = uniform(new THREE.Matrix4());
  readonly shadowStrength = uniform(0);
  readonly shadowColor = uniform(new THREE.Color(0.3, 0.34, 0.46));
  readonly sorter: SplatSorter;
  readonly cloud: SplatCloud;
  /** The middles of splats in closed surfaces, drawn as depths first: what is behind them costs nothing then. */
  readonly solid: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly order: THREE.InstancedBufferAttribute;
  private readonly tables: THREE.DataTexture[] = [];
  private readonly lampAt = uniformArray(Array.from({ length: SPLAT_LAMPS }, () => new THREE.Vector4()));
  private readonly lampColor = uniformArray(Array.from({ length: SPLAT_LAMPS }, () => new THREE.Vector4()));
  private readonly lampWay = uniformArray(Array.from({ length: SPLAT_LAMPS }, () => new THREE.Vector4()));
  private readonly contactAt = uniformArray(Array.from({ length: SPLAT_CONTACTS }, () => new THREE.Vector4()));
  private readonly eye = new THREE.Vector3();
  private readonly back = new THREE.Matrix4();

  /** `shadows`: a depth texture that things are drawn into from the sun; leave it out where nothing casts any. */
  constructor(given: SplatCloud, options: SplatsOptions = {}, shadows: THREE.DepthTexture | null = null, packed?: PackedSplats) {
    const cloud = packed || given.count <= (options.splats ?? Infinity) ? given : thinSplats(given, options.splats!);
    this.cloud = cloud;
    this.given = given.count;
    this.count = cloud.count;
    this.look = options.look ?? new SplatLook();
    const pack = packed ?? packSplats(cloud, options.degree ?? cloud.degree), bounds = splatBounds(cloud);
    this.degree = pack.degree;
    this.center = new THREE.Vector3(...bounds.center);
    this.radius = bounds.radius;
    this.from.value.copy(this.center);
    this.reach.value = bounds.radius * 1.6;
    const geometry = quad();
    // Until the first order has come they stand as in the file.
    this.order = new THREE.InstancedBufferAttribute(Uint32Array.from({ length: Math.max(1, cloud.count) }, (_, i) => i), 1);
    this.order.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('order', this.order);
    geometry.instanceCount = cloud.count;
    const data = table(pack.data, pack.rows);
    this.tables.push(data);
    this.mesh = new THREE.Mesh(geometry, this.material(pack, data, shadows));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    const cores = quad(), some = pack.solid.length ? pack.solid : new Uint32Array(1);
    cores.setAttribute('order', new THREE.InstancedBufferAttribute(some, 1));
    cores.instanceCount = pack.solid.length;
    this.solid = new THREE.Mesh(cores, this.solidMaterial(data));
    this.solid.frustumCulled = false;
    this.solid.renderOrder = 9;
    this.solid.visible = pack.solid.length > 0;
    this.mesh.add(this.solid);
    this.sorter = new SplatSorter(cloud.position, bounds.radius * 0.5, (order) => {
      (this.order.array as Uint32Array).set(order);
      this.order.needsUpdate = true;
    }, options.worker ?? typeof Worker !== 'undefined');
  }

  /** Before each frame: sends the lamps, and asks for a new order when the eye has moved by `moved` metres. */
  update(camera: THREE.Camera, moved = 0.01): void {
    const lampAtArr = this.lampAt.array as THREE.Vector4[];
    const lampColorArr = this.lampColor.array as THREE.Vector4[];
    const lampWayArr = this.lampWay.array as THREE.Vector4[];
    const contactAtArr = this.contactAt.array as THREE.Vector4[];
    for (let i = 0; i < SPLAT_LAMPS; i++) {
      const l = this.lamps[i];
      lampAtArr[i].set(l.position.x, l.position.y, l.position.z, l.reach);
      lampColorArr[i].set(l.color.r, l.color.g, l.color.b, l.cone);
      lampWayArr[i].set(l.direction.x, l.direction.y, l.direction.z, 0);
    }
    for (let i = 0; i < SPLAT_CONTACTS; i++) contactAtArr[i].copy(this.contacts[i]);
    this.mesh.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.back.copy(this.mesh.matrixWorld).invert());
    this.sorter.look(this.eye.x, this.eye.y, this.eye.z, moved / Math.max(1e-6, this.mesh.matrixWorld.getMaxScaleOnAxis()));
  }

  dispose(): void {
    this.sorter.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.solid.geometry.dispose();
    this.solid.material.dispose();
    for (const t of this.tables) t.dispose();
  }

  /** One splat out of the tables. */
  private read(data: THREE.DataTexture): Splat {
    const id: N = (attribute('order', 'uint') as N).toVar(), at = ivec2(int(id.bitAnd(uint(PACK_WIDTH / 2 - 1)).mul(uint(2))), int(id.div(uint(PACK_WIDTH / 2))));
    const a: N = (textureLoad(data, at) as N).toVar(), b: N = (textureLoad(data, at.add(ivec2(1, 0))) as N).toVar();
    const place: N = vec3(uintBitsToFloat(a.x) as N, uintBitsToFloat(a.y) as N, uintBitsToFloat(a.z) as N).toVar();
    const s0: N = unpackHalf2x16(b.x), s1: N = unpackHalf2x16(b.y), s2: N = unpackHalf2x16(b.z), size: N = (unpackHalf2x16(b.w.bitAnd(uint(0xffff))) as N).x.toVar();
    const shape: N = mat3(s0.x, s0.y, s1.x, s0.y, s1.y, s2.x, s1.x, s2.x, s2.y).toVar(), sway: N = float(b.w.shiftRight(uint(16)).bitAnd(uint(255))).div(255);
    // Its turn while the place gathers: from the middle outwards.
    const seed: N = fract(float(id.bitAnd(uint(0xffff))).mul(0.61803399)).toVar(), late: N = min(length(place.sub(this.from)).div(this.reach), 1).mul(0.55).add(seed.mul(0.18));
    const here: N = clamp((this.reveal as N).mul(1.001).sub(late).div(0.27), 0, 1).toVar();
    return { id, bits: a.w, place, size, shape, sway, seed, here };
  }
  /** The ellipsoid seen on the screen, in pixels: J (M Σ Mᵀ) Jᵀ. `wide` is its size squared, `dot` adds a round one of that size squared, `aa` so many pixels squared. */
  private ellipse(view: N, far: N, shape: N, wide: N, dot2: N, aa: N): Ellipse {
    const V: N = modelViewMatrix, M: N = mat3(V[0].xyz, V[1].xyz, V[2].xyz).toVar();
    const P: N = cameraProjectionMatrix, half: N = (this.pixels as N).mul(0.5);
    const fx: N = P[0].x.mul(half.x).div(far).toVar(), fy: N = P[1].y.mul(half.y).div(far).toVar();
    const jx: N = vec3(fx, 0, fx.mul(view.x).div(far)), jy: N = vec3(0, fy, fy.mul(view.y).div(far));
    // Rows of J M; the quadratic form with Σ gives the three numbers of the ellipse.
    const u: N = vec3(dot(jx, M[0]), dot(jx, M[1]), dot(jx, M[2])).toVar(), v: N = vec3(dot(jy, M[0]), dot(jy, M[1]), dot(jy, M[2])).toVar();
    const su: N = shape.mul(u).toVar(), sv: N = shape.mul(v).toVar();
    const xx: N = dot(u, su).mul(wide).add(dot(u, u).mul(dot2)).toVar(), xy: N = dot(u, sv).mul(wide).add(dot(u, v).mul(dot2)).toVar(), yy: N = dot(v, sv).mul(wide).add(dot(v, v).mul(dot2)).toVar();
    // Below a pixel: as wide as one, and as much fainter, so nothing sparkles.
    const was: N = max(xx.mul(yy).sub(xy.mul(xy)), 1e-8).toVar();
    xx.addAssign(aa);
    yy.addAssign(aa);
    const now: N = max(xx.mul(yy).sub(xy.mul(xy)), 1e-8);
    const mean: N = xx.add(yy).mul(0.5), spread: N = sqrt(max(pow(xx.sub(yy).mul(0.5), 2).add(xy.mul(xy)), 0)).toVar();
    const long: N = sqrt(mean.add(spread)).min(900), short: N = sqrt(max(mean.sub(spread), 0.01)).min(900);
    const way: N = select(xy.abs().greaterThan(1e-5), normalize(vec2(xy, mean.add(spread).sub(xx))), select(xx.greaterThanEqual(yy), vec2(1, 0), vec2(0, 1))).toVar();
    return { fainter: sqrt(was.div(now)).min(1), long, short, offset: (corner: N): N => way.mul(corner.x.mul(long)).add(vec2(way.y.negate(), way.x).mul(corner.y.mul(short))).div(half) };
  }
  /** Pixels that the lens blurs something at this distance by, squared. */
  private circle(far: N): N {
    const c: N = far.sub(this.focus).abs().div(far).mul(this.blur).min(12).mul((this.pixels as N).y).mul(0.001);
    return c.mul(c);
  }

  private solidMaterial(data: THREE.DataTexture): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial();
    m.colorWrite = false;
    m.side = THREE.DoubleSide;
    m.fog = m.lights = m.toneMapped = false;
    m.vertexNode = Fn(() => {
      const s = this.read(data), view: N = modelViewMatrix.mul(vec4(s.place, 1)).toVar(), clip: N = cameraProjectionMatrix.mul(view).toVar(), far: N = view.z.negate().toVar(), result: N = vec4(0, 0, 2, 1).toVar(), edge: N = clip.w.mul(1.1);
      If(s.here.greaterThanEqual(1).and(far.greaterThan(0.4)).and(clip.x.abs().lessThan(edge)).and(clip.y.abs().lessThan(edge)), () => {
        const blur: N = this.circle(far).toVar(), e = this.ellipse(view, far, s.shape, s.size.mul(s.size), float(0), float(0));
        // A blurred surface is no longer closed near its rim, so only sharp ones count.
        If(blur.lessThan(e.short.mul(e.short).mul(0.6).add(0.4)), () => {
          // A square that lies well inside, and behind: what overlaps in the same surface must still mix. The more the
          // surface leans away, the further back its next splats lie, so the square goes back by the splat's own depth.
          const V: N = modelViewMatrix, lean: N = vec3(V[0].z, V[1].z, V[2].z).toVar(), deep: N = sqrt(max(dot(lean, s.shape.mul(lean)), 0)).mul(7).add(length(V[0].xyz).mul(3)).mul(s.size);
          const back: N = cameraProjectionMatrix.mul(vec4(view.xy, view.z.sub(deep), 1)).toVar();
          result.assign(vec4(clip.xy.div(clip.w).add(e.offset((positionGeometry as N).xy.mul(0.8))), back.z.div(back.w), 1));
        });
      });
      return result;
    })();
    m.fragmentNode = vec4(0, 0, 0, 1);
    return m;
  }

  private material(pack: PackedSplats, data: THREE.DataTexture, shadows: THREE.DepthTexture | null): THREE.NodeMaterial {
    const harmonics = pack.sh ? table(pack.sh, pack.shRows) : null, texels = shTexels(pack.degree);
    if (harmonics) this.tables.push(harmonics);
    // Where on the ellipse, and how much it covers: a drifting one only adds its light.
    const vColor: N = varying(vec4(), 'vSplat'), vAt: N = varying(vec3(), 'vSplatAt');
    const m = new THREE.NodeMaterial();
    m.transparent = true;
    m.depthWrite = false;
    m.depthTest = true;
    m.side = THREE.DoubleSide;
    // Or three draws see-through things with two sides twice, back sides first.
    m.forceSinglePass = true;
    m.blending = THREE.CustomBlending;
    m.blendSrc = m.blendSrcAlpha = THREE.OneFactor;
    m.blendDst = m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.blendEquation = m.blendEquationAlpha = THREE.AddEquation;
    m.fog = m.lights = m.toneMapped = false;

    // The more there are, the less each one glows while it drifts, or together they would be plain white.
    const share = Math.min(1, 52_000 / Math.max(1, this.count));
    m.vertexNode = Fn(() => {
      const { id, bits, place, size, shape, sway, seed, here } = this.read(data);
      const c8 = (shift: number): N => float(bits.shiftRight(uint(shift)).bitAnd(uint(255))).div(255);
      const color: N = vec4(c8(0), c8(8), c8(16), c8(24)).toVar();

      // ---- Gathering: each drifts as a small dot until its turn comes.
      const seed2: N = fract(seed.mul(71.7)), set: N = here.mul(here).mul(float(3).sub(here.mul(2))).toVar(), away: N = float(1).sub(set).toVar();
      If(away.greaterThan(0), () => {
        const drift: N = vec3(
          sin((this.time as N).mul(0.31).add(seed.mul(40)).add(place.z.div(this.reach).mul(5))),
          sin((this.time as N).mul(0.23).add(seed2.mul(40))).mul(0.6).add(0.45),
          cos((this.time as N).mul(0.27).add(seed.mul(63)).add(place.x.div(this.reach).mul(5))),
        ).mul(this.reach).mul(away.mul(away)).mul(seed2.mul(0.16).add(0.03));
        const angle: N = away.mul(away).mul(0.7), px: N = place.x.sub((this.from as N).x), pz: N = place.z.sub((this.from as N).z);
        const turned: N = vec3(px.mul(cos(angle)).sub(pz.mul(sin(angle))).add((this.from as N).x), place.y, px.mul(sin(angle)).add(pz.mul(cos(angle))).add((this.from as N).z));
        place.assign(turned.add(drift));
      });
      // ---- Wind.
      If(sway.greaterThan(0), () => {
        const gust: N = sin((this.time as N).mul(1.7).add(place.x.mul(0.9)).add(place.z.mul(0.7))).mul(0.6).add(sin((this.time as N).mul(4.3).add(place.x.mul(3.1)).add(place.y.mul(2.3)).add(seed.mul(3))).mul(0.3)).add(0.35);
        place.addAssign(vec3(1, -0.18, 0.55).mul(gust).mul(sway).mul(this.wind).mul(0.045));
      });

      const view: N = modelViewMatrix.mul(vec4(place, 1)).toVar(), world: N = modelWorldMatrix.mul(vec4(place, 1)).xyz.toVar(), clip: N = cameraProjectionMatrix.mul(view).toVar(), far: N = view.z.negate().toVar();
      const result: N = vec4(0, 0, 2, 1).toVar();
      vColor.assign(vec4(0));
      vAt.assign(vec3(0));
      const edge: N = clip.w.mul(1.25);
      // Close to the eye they fade, or one leaf would fill the picture.
      const near: N = smoothstep(0.06, 0.3, far);
      If(far.greaterThan(0.05).and(clip.x.abs().lessThan(edge)).and(clip.y.abs().lessThan(edge)), () => {
        const dotSize: N = (this.reach as N).mul(0.00075).mul(seed2.mul(0.9).add(0.4));
        const e = this.ellipse(view, far, shape, size.mul(size).mul(set).toVar(), dotSize.mul(dotSize).mul(away).toVar(), (this.smallest as N).mul(this.smallest).add(this.circle(far)).toVar());
        const alpha: N = color.a.mul(e.fainter).mul(near).mul(mix(0.75, 1, set)).toVar();
        // Faint ones end sooner: no pixels for what cannot be seen.
        const cut: N = sqrt(max((alpha.mul(255).max(1.01)).log().mul(2), 0)).min(EDGE).toVar();
        const corner: N = (positionGeometry as N).xy.mul(cut).toVar();
        result.assign(vec4(clip.xy.add(e.offset(corner).mul(clip.w)), clip.zw));
        vAt.assign(vec3(corner, mix(1, 0.06, smoothstep(0.02, 0.6, away))));

        // ---- Colour.
        if (harmonics && texels) color.rgb.addAssign(this.harmonics(harmonics, texels, pack.degree, id, normalize(place.sub(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz))));
        const base: N = (sRGBTransferEOTF(color.rgb.clamp(0, 1)) as N).toVar(), lit: N = this.look.apply(base).toVar();
        if (shadows) lit.mulAssign(this.shadow(shadows, world, base));
        for (let i = 0; i < SPLAT_CONTACTS; i++) {
          const at: N = this.contactAt.element(i);
          If(at.w.greaterThan(0), () => {
            lit.mulAssign(smoothstep(0.35, 1.5, length(world.sub(at.xyz)).div(at.w.max(1e-4))).mul(0.5).add(0.5));
          });
        }
        lit.addAssign(this.lampLight(world, base, shape));
        lit.assign(mix(this.look.haze, lit, exp((this.look.thickness as N).mul(far).negate())));
        // Drifting they are lights of their own; a short glow as each one lands.
        lit.assign(mix(lit, lit.mul(1.3).add(vec3(0.075, 0.05, 0.028)), smoothstep(0, 0.5, away)));
        lit.mulAssign(here.mul(float(1).sub(here)).mul(4).mul(0.4).add(1));
        const shine: N = pow(fract(seed.mul(913.7)), 7).mul(8 * share).min(1);
        vColor.assign(vec4(mix(sRGBTransferOETF(lit.clamp(0, 4)) as N, lit, this.asLight), alpha.mul(mix(1, shine, smoothstep(0.03, 0.55, away)))));
      });
      return result;
    })();

    m.fragmentNode = Fn(() => {
      const r: N = dot(vAt.xy, vAt.xy);
      // Down to exactly nothing at the rim, so that no edge shows.
      const alpha: N = max(exp(r.mul(-0.5)).sub(RIM), 0).mul(1 / (1 - RIM)).mul(vColor.a);
      return vec4(vColor.rgb.mul(alpha), alpha.mul(vAt.z));
    })();
    return m;
  }

  /** The part of the colour that depends on where it is seen from. */
  private harmonics(table: THREE.DataTexture, texels: number, degree: SplatDegree, id: N, d: N): N {
    const first: N = id.mul(uint(texels)).toVar(), words: N[] = [];
    for (let t = 0; t < texels; t++) {
      const i: N = first.add(uint(t));
      words.push((textureLoad(table, ivec2(int(i.bitAnd(uint(PACK_WIDTH - 1))), int(i.div(uint(PACK_WIDTH))))) as N).toVar());
    }
    const value = (j: number): N => float(words[j >> 4][['x', 'y', 'z', 'w'][(j >> 2) & 3]].shiftRight(uint((j & 3) * 8)).bitAnd(uint(255))).sub(128).div(128);
    const { x, y, z }: { x: N; y: N; z: N } = d, xx = x.mul(x), yy = y.mul(y), zz = z.mul(z);
    // The signs and the order are those of the program that trains the scans.
    const basis: N[] = [y.mul(-0.4886025), z.mul(0.4886025), x.mul(-0.4886025)];
    if (degree > 1) basis.push(x.mul(y).mul(1.0925484), y.mul(z).mul(-1.0925484), zz.mul(2).sub(xx).sub(yy).mul(0.3153916), x.mul(z).mul(-1.0925484), xx.sub(yy).mul(0.5462742));
    if (degree > 2) {
      basis.push(
        y.mul(xx.mul(3).sub(yy)).mul(-0.5900436), x.mul(y).mul(z).mul(2.8906114), y.mul(zz.mul(4).sub(xx).sub(yy)).mul(-0.4570458), z.mul(zz.mul(2).sub(xx.mul(3)).sub(yy.mul(3))).mul(0.3731763),
        x.mul(zz.mul(4).sub(xx).sub(yy)).mul(-0.4570458), z.mul(xx.sub(yy)).mul(1.4453057), x.mul(xx.sub(yy.mul(3))).mul(-0.5900436),
      );
    }
    let sum: N = vec3(0);
    basis.forEach((b, i) => { sum = sum.add(vec3(value(i * 3), value(i * 3 + 1), value(i * 3 + 2)).mul(b)); });
    return sum;
  }

  /** What is left of a splat's light where a solid thing stands between it and the sun: only parts that were lit get darker. */
  private shadow(depth: THREE.DepthTexture, world: N, base: N): N {
    const p: N = (this.shadowMatrix as N).mul(vec4(world, 1)).toVar(), wide = depth.image.width, texel: N = p.xy.mul(wide).toVar();
    const inside: N = p.x.greaterThan(0.01).and(p.x.lessThan(0.99)).and(p.y.greaterThan(0.01)).and(p.y.lessThan(0.99)).and(p.z.greaterThan(0)).and(p.z.lessThan(1));
    const dark: N = float(0).toVar();
    If(inside.and((this.shadowStrength as N).greaterThan(0)), () => {
      for (const [x, y] of [[0.4, -1.3], [-1.3, -0.4], [1.3, 0.4], [-0.4, 1.3], [0, 0]]) {
        const d: N = (textureLoad(depth, ivec2(texel.add(vec2(x, y)))) as N).r;
        dark.addAssign(select(d.lessThan(p.z.sub(0.0015)), 0.2, 0));
      }
    });
    const lit: N = smoothstep(0.02, 0.3, dot(base, vec3(0.2126, 0.7152, 0.0722)));
    return mix(vec3(1), mix(vec3(0.78), this.shadowColor, lit), dark.mul(this.shadowStrength));
  }

  /** Light of the lamps. The flat side of a splat is its surface: across it light counts fully, along it not at all. */
  private lampLight(world: N, base: N, shape: N): N {
    const l: N = dot(base, vec3(0.2126, 0.7152, 0.0722)), own: N = base.div(l.mul(0.8).add(0.1)).mul(0.42).toVar();
    const round: N = smoothstep(1.9, 2.9, shape[0].x.add(shape[1].y).add(shape[2].z)).toVar(), W: N = modelWorldMatrix, M: N = mat3(W[0].xyz, W[1].xyz, W[2].xyz);
    const unit: N = max(length(W[0].xyz), 1e-6), sum: N = vec3(0).toVar();
    for (let i = 0; i < SPLAT_LAMPS; i++) {
      const at: N = this.lampAt.element(i), color: N = this.lampColor.element(i), way: N = this.lampWay.element(i);
      If(at.w.greaterThan(0), () => {
        const to: N = at.xyz.sub(world).toVar(), d: N = length(to).toVar();
        If(d.lessThan(at.w), () => {
          const L: N = to.div(max(d, 1e-3)).toVar(), local: N = L.mul(M).div(unit).toVar();
          const flat: N = sqrt(clamp(float(1).sub(dot(local, shape.mul(local))), 0, 1)), facing: N = mix(flat, 0.6, round);
          const edge: N = clamp(float(1).sub(pow(d.div(at.w), 4)), 0, 1), fall: N = edge.mul(edge).div(d.mul(d).add(0.3));
          const beam: N = select(color.w.greaterThan(-0.999), smoothstep(color.w, mix(color.w, 1, 0.55), dot(L.negate(), way.xyz)), 1);
          sum.addAssign(color.rgb.mul(facing.mul(fall).mul(beam)));
        });
      });
    }
    return sum.mul(own);
  }
}
