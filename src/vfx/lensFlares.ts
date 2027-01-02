/**
 * Fresnel Engine — `LensFlares` (`src/vfx/lensFlares.ts`): the glare a camera sees round a light it looks into, for any
 * number of lights of any kind (sun, moon, headlights, lamps, searchlights, sirens, flares, blasts) in ONE draw.
 *
 * A flare is a soft glow with a hot core and a few uneven rays, for a headlight a thin short streak across it, and for
 * the strongest lights two to five faint reflections of the lens on the line through the middle of the picture. All of
 * it is worked out in the shader: no texture file, crisp at any size.
 *
 * ```ts
 * const flares = new LensFlares({ tier: pipeline.tier });
 * pipeline.setLateLayer(flares);                       // before pipeline.prewarm()
 * // …or beside the explosions, in their layer:
 * const flares = new LensFlares({ tier, sceneDepth: fx.sceneDepth, sceneClouds: fx.sceneClouds });
 * fx.addExtra(flares, flares.mesh);
 *
 * // every frame, before pipeline.render:
 * flares.begin();
 * flares.offer({ key: 'sun', kind: FLARES.sun, far: true, x: dir.x, y: dir.y, z: dir.z, level: 1, r: 1, g: 0.9, b: 0.7 });
 * flares.offer({ key: car, kind: FLARES.headlight, x, y, z, dx, dy, dz, level: 1, r: 1, g: 0.93, b: 0.8 });
 * flares.update(dt, camera);                           // (EffectsSystem.update does this for its extras)
 * ```
 *
 * **Hidden lights.** Each light has a pixel in a strip one pixel high. Before the late layer draws, one small draw
 * looks at the scene's depth at twelve points on every light and writes how much of it is in sight, blended with what
 * was there: a light that goes behind a house fades out in about 0.1 s and comes back as softly, half hidden it is half
 * as bright. The flares' vertex shader reads the strip. The GPU keeps all of it, so nothing waits for a read-back, and
 * it works alike on both renderers and on every quality level: the chain hands every late layer a depth (the
 * pre-pass's, or on phones the scene pass's own). A light's own lamp or bodywork doesn't hide it: what stands less than
 * `clear` metres in front of it doesn't count. The volumetric clouds the pipeline draws hide a `far` light as they
 * hide the sky behind them; a sky with clouds of its own gives them as `sky`.
 *
 * **Where it draws.** In the late layer: after temporal anti-aliasing and motion blur (nothing smears), in HDR before
 * bloom and tone mapping. Only the pipeline's own camera has that layer, so mirrors, probes and thumbnails never have
 * flares. Several views: one `LensFlares` for each pipeline.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, clamp, dot, exp, float, Fn, fract, If, int, ivec2, length, Loop, max, mix, normalize, perspectiveDepthToViewZ, positionLocal, screenCoordinate, select, sin, smoothstep, step,
  textureLoad, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { QualityTier } from '../core/quality';
import { placeholderCloudsNode } from '../webgpu/post/clearSky';
import { placeholderDepthNode, type LateLayer } from '../webgpu/post/lateLayer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What a light does to the lens. Sizes are shares of the picture's height, so they stay the same at any distance. */
export interface FlareKind {
  /** Radius of the glow. */
  size: number;
  /** How bright the glow, the hot core and the rays are (linear light, times the light's own level and colour). */
  glow: number;
  core: number;
  rays: number;
  /** Brightness and half the length of the thin streak across it (0: none). */
  streak: number;
  streakLength: number;
  /** Reflections of the lens (0 … 5), and how bright. They come with strong light only: by the square of its level. */
  ghosts: number;
  ghost: number;
  /** Metres at which it is half as strong, and at which it is gone (of no use to a light that is `far`). */
  half: number;
  reach: number;
  /**
   * Degrees between the beam and the camera: the whole strength within the first, none past the second. null: it shines
   * all round. (Two lamps side by side look alike from close by if the game works out one {@link flareBeam} for both,
   * from between them, and gives it as their `level`.)
   */
  beam: readonly [number, number] | null;
  /** Degrees the camera looks down on it: the whole strength below the first, none past the second. */
  above: readonly [number, number];
  /** Size of the light itself, m (a `far` one: radians). Partly hidden it is partly as bright. */
  radius: number;
  /** What is less than this in front of it doesn't hide it, m: its own glass, bars and bodywork. */
  clear: number;
  /** How far outside the picture it still glares, as a share of half the picture. */
  edge: number;
  /** Seconds to fade when it goes out of sight and to come back. */
  fade: number;
}

const LAMP: FlareKind = {
  size: 0.1, glow: 0.12, core: 1.2, rays: 0.03, streak: 0, streakLength: 0, ghosts: 0, ghost: 0, half: 22, reach: 90, beam: null, above: [22, 48], radius: 0.16, clear: 0.7, edge: 0.05, fade: 0.1,
};

/** Kinds to start from: spread one and change what you like. */
export const FLARES = {
  /** The sun, by its direction (`far`). The moon is the same with a tenth of the level. */
  sun: { ...LAMP, size: 0.52, glow: 0.42, core: 9, rays: 0.11, ghosts: 3, ghost: 0.02, half: Infinity, reach: Infinity, above: [180, 180], radius: 0.012, clear: 0, edge: 0.22 },
  /** A pair of headlights or one of them: only when it points at the camera. */
  headlight: { ...LAMP, size: 0.17, glow: 0.3, core: 5, rays: 0.07, streak: 0.09, streakLength: 0.24, ghosts: 2, ghost: 0.012, half: 30, reach: 150, beam: [6, 40], above: [14, 34], radius: 0.11, clear: 0.9 },
  /** A street lamp, a lantern, a boat's or harbour light. */
  lamp: LAMP,
  /** A searchlight, a lighthouse: a narrow beam that dazzles for a moment. */
  spotlight: { ...LAMP, size: 0.36, glow: 0.4, core: 9, rays: 0.12, streak: 0.09, streakLength: 0.38, ghosts: 3, ghost: 0.018, half: 160, reach: 900, beam: [3, 20], above: [40, 65], radius: 0.4, clear: 1.6, edge: 0.12 },
} as const satisfies Record<string, FlareKind>;

/** One light this frame. The object may be the same one every time: its values are copied. */
export interface FlareLight {
  /** Which light it is, the same every frame (an object, a string, a number): its fading belongs to it. */
  key: unknown;
  kind: FlareKind;
  /** Where it is; for a `far` one, which way. */
  x: number;
  y: number;
  z: number;
  far?: boolean;
  /** Which way its beam goes (unit length; only read if the kind has a `beam`). */
  dx?: number;
  dy?: number;
  dz?: number;
  /** How strong it is now: 1 as the kind says. */
  level: number;
  /** Its colour, linear, brightest channel about 1. */
  r: number;
  g: number;
  b: number;
}

/** What each quality level draws: lights at most, and how much of the picture their quads may cover (1: all of it, once). */
export const FLARE_TIERS: Record<QualityTier, { lights: number; cover: number; resolutionScale: number }> = {
  phone: { lights: 10, cover: 0.55, resolutionScale: 0.5 },
  low: { lights: 10, cover: 0.6, resolutionScale: 0.5 },
  medium: { lights: 14, cover: 0.8, resolutionScale: 0.75 },
  high: { lights: 20, cover: 1.2, resolutionScale: 1 },
  ultra: { lights: 28, cover: 1.6, resolutionScale: 1 },
};

export interface LensFlaresOptions {
  tier?: QualityTier;
  /** Lights at most, and the cover (see {@link FLARE_TIERS}). */
  lights?: number;
  cover?: number;
  /** As a late layer of its own: the size it draws at. */
  resolutionScale?: number;
  /** Inside another late layer (`EffectsSystem.addExtra`): that layer's `sceneDepth`. */
  sceneDepth?: N;
  /** …and its `sceneClouds`, if the sky has the engine's volumetric clouds. */
  sceneClouds?: N;
  /**
   * How much of a `far` light the sky lets through toward this direction, 0 … 1 (a TSL node, given one): the clouds.
   * Worked out for a few pixels in all, so the sky's own cloud shader will do.
   */
  sky?: ((toLight: N) => N) | null;
}

const RAD = Math.PI / 180;
/** Quads a light may need: glow, streak, five reflections. */
const QUADS = 7;
const SHAPE = { glow: 0, streak: 1, ghost: 2 } as const;
/** Points on a light looked at: even over a disc. */
const LOOKS = Array.from({ length: 12 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 12), a = i * 2.39996;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
});
/** The reflections: where on the line (1 the light, 0 the middle), radius, strength, tint. */
const GHOSTS = [
  [-0.42, 0.055, 1, 1, 0.86, 0.66], [-0.92, 0.12, 0.5, 0.82, 0.94, 1], [0.46, 0.028, 1.1, 0.9, 1, 0.92], [-1.35, 0.2, 0.32, 1, 0.9, 0.8], [-0.2, 0.018, 1.3, 0.86, 0.9, 1],
] as const;
/** Least radius looked at, as a share of the picture's height: a couple of pixels. */
const LEAST = 0.0022;
/** As far as this share of the far plane is the sky. */
const SKY = 0.9;

const smooth = (x: number, a: number, b: number): number => {
  if (a === b) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How strong a light is at `distance` m: half at `half`, nothing past `reach`. */
export function flareFalloff(distance: number, half: number, reach: number): number {
  if (distance >= reach) return 0;
  const q = Number.isFinite(half) ? distance / half : 0;
  return (1 / (1 + q * q)) * (Number.isFinite(reach) ? 1 - smooth(distance, reach * 0.6, reach) : 1);
}

/** How much of a beam points at the camera: `cos` is that of the angle between the two. */
export function flareBeam(cos: number, beam: readonly [number, number] | null): number {
  if (!beam) return 1;
  const k = 1 - smooth(Math.acos(Math.min(1, Math.max(-1, cos))) / RAD, beam[0], beam[1]);
  return k * k;
}

/**
 * How much each of `strengths` (strongest first) counts when only `most` can be drawn: all of it well above the first
 * one left out and none at its strength, so that a light never jumps in or out.
 */
export function flareShare(strength: number, firstLeftOut: number): number {
  return firstLeftOut <= 0 ? 1 : smooth(strength, firstLeftOut, firstLeftOut * 1.6);
}

/**
 * How far flares that shrank to fit may grow again, 0 … 1, when some of their lights are out of sight. `covered`: what
 * those in sight cover at their shrunk size, a third and two thirds of the way back, and at their whole size.
 */
export function flareRoom(covered: readonly number[], cover: number): number {
  let room = 0;
  for (let k = 0; k < 3; k++) room += Math.min(1, Math.max(0, (cover - covered[k]) / Math.max(1e-5, covered[k + 1] - covered[k])));
  return room / 3;
}

interface Offered extends Required<FlareLight> {
  s: number;
}

const quad = new THREE.QuadMesh(new THREE.NodeMaterial());
let state = undefined as unknown as THREE.RendererUtils.RendererState;

export class LensFlares implements LateLayer {
  /** Its own scene, for {@link LateLayer} use; in another layer only {@link mesh} is taken. */
  readonly scene = new THREE.Scene();
  readonly sceneDepth: N;
  readonly sceneColor = null;
  readonly sceneColorNeeded = false;
  readonly sceneClouds?: N;
  readonly resolutionScale: number;
  readonly mesh: THREE.Mesh;
  /** The player's setting: 0 none, 1 as made. */
  strength = 1;
  /** What the picture is exposed with (a grade's exposure): flares then look as bright at any. */
  exposure = 1;
  /** Reduced motion: no rays and nothing that slides across the picture, and it fades more slowly. */
  calm = false;
  /** Wet or misty air, 0 … 1: glows are wider and softer, and lamps carry less far. */
  air = 0;
  readonly lights: number;
  readonly cover: number;
  /** Draw calls while anything glares: the look at the depth, and the flares. */
  readonly drawCalls = 2;
  private readonly slots: number;
  private readonly offers: Offered[] = [];
  private offered = 0;
  private readonly order: Offered[] = [];
  private readonly bySlot: (unknown | undefined)[];
  private readonly slotOf = new Map<unknown, number>();
  private readonly kept: { x: number; y: number; z: number; far: boolean; kind: FlareKind; s: number; level: number; r: number; g: number; b: number; seen: boolean; fresh: boolean }[] = [];
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly more: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material = new THREE.MeshBasicNodeMaterial();
  private readonly strip: THREE.RenderTarget;
  private readonly stripMaterial = new THREE.NodeMaterial();
  /** Per slot: where on the picture (x, y down), how far (view depth, m), radius (share of the height). */
  private readonly aim: THREE.Vector4[];
  /** Per slot: toward a far light (x, y, z), and how much of the new look to take (0 … 1; one more for a new light). */
  private readonly way: THREE.Vector4[];
  private readonly uNear = uniform(0.1);
  private readonly uFar = uniform(1000);
  private readonly uAspect = uniform(1);
  private readonly muted = new WeakMap<THREE.Camera, number>();
  private count = 0;
  private covered = 0;
  /** Per slot: how much of the picture its quads would cover, and what is left of their size beside all the others. */
  private readonly wants: Float32Array;
  private readonly share: Float32Array;
  /** Per slot: how much they cover at that size, at the whole one and at two in between ({@link flareRoom}). */
  private readonly areas: THREE.Vector4[];
  private readonly uCover = uniform(1);
  /** 1 while they shrink. */
  private readonly uTight = uniform(0);
  private cleared = false;
  /** The camera's zoom: half picture heights a unit of slope makes. */
  private scale = 1;
  private readonly eye = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly viewProjection = new THREE.Matrix4();

  constructor(o: LensFlaresOptions = {}) {
    const tier = FLARE_TIERS[o.tier ?? 'high'];
    this.lights = Math.max(1, o.lights ?? tier.lights);
    this.cover = o.cover ?? tier.cover;
    this.resolutionScale = o.resolutionScale ?? tier.resolutionScale;
    this.sceneDepth = o.sceneDepth ?? placeholderDepthNode();
    this.sceneClouds = o.sceneClouds ?? (o.sceneDepth ? undefined : placeholderCloudsNode());
    // Room for lights that are fading out while others come in.
    const slots = (this.slots = Math.ceil(this.lights * 1.5));
    this.bySlot = new Array(slots).fill(undefined);
    this.wants = new Float32Array(slots);
    this.share = new Float32Array(slots);
    this.areas = Array.from({ length: slots }, () => new THREE.Vector4());
    this.aim = Array.from({ length: slots }, () => new THREE.Vector4());
    this.way = Array.from({ length: slots }, () => new THREE.Vector4());
    for (let i = 0; i < slots; i++) this.kept.push({ x: 0, y: 0, z: 0, far: false, kind: FLARES.lamp, s: 0, level: 0, r: 0, g: 0, b: 0, seen: false, fresh: true });

    this.strip = new THREE.RenderTarget(slots, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.strip.texture.name = 'lens flares: in sight';
    this.strip.texture.minFilter = this.strip.texture.magFilter = THREE.NearestFilter;
    this.strip.texture.generateMipmaps = false;
    this.buildStrip(o.sky ?? null);

    const quads = slots * QUADS;
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const instanced = (name: string): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(quads * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      g.setAttribute(name, a);
      return a;
    };
    this.place = instanced('aPlace');
    this.look = instanced('aLook');
    this.more = instanced('aMore');
    g.instanceCount = 0;
    this.buildFlares();
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'lens flares';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 900; // On the lens: over everything else in the layer.
    this.scene.name = 'vfx: lens flares';
    this.scene.add(this.mesh);
  }

  /** How much of every light is in sight: one draw, a pixel a light, eased into what the strip holds. */
  private buildStrip(sky: ((toLight: N) => N) | null): void {
    const m = this.stripMaterial;
    m.name = 'fe-lens-flares-in-sight';
    m.transparent = true;
    m.depthTest = m.depthWrite = false;
    m.toneMapped = false;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    const aims: N = uniformArray(this.aim, 'vec4'), ways: N = uniformArray(this.way, 'vec4');
    m.fragmentNode = Fn(() => {
      const i = int(uv().x.mul(this.slots)).toVar();
      const aim = aims.element(i).toVar(), way = ways.element(i).toVar();
      // Past the picture's edge there is nothing to look at: the edge nearest to it answers, over a wider piece.
      const past = max(max(aim.x.sub(1), aim.x.negate()), max(aim.y.sub(1), aim.y.negate())).max(0);
      const round = aim.w.add(past.mul(0.25)).toVar();
      const spread = vec2(round.div(this.uAspect), round).toVar();
      const middle = clamp(aim.xy, spread, vec2(1).sub(spread)).toVar();
      const open = float(0).toVar();
      for (const [x, y] of LOOKS) {
        const at = middle.add(vec2(x, y).mul(spread));
        const z = perspectiveDepthToViewZ(this.sceneDepth.sample(clamp(at, 0.0005, 0.9995)).r, this.uNear, this.uFar).negate();
        // (Written so that a depth of exactly 1, the sky, is in sight whatever the division makes of it.)
        open.addAssign(select(z.lessThan(aim.z), float(0), float(1)));
      }
      let seen: N = open.div(LOOKS.length);
      const inSky = aim.z.greaterThanEqual(this.uFar.mul(SKY * 0.999));
      if (sky) seen = seen.mul(select(inSky, clamp(sky(normalize(way.xyz.add(vec3(0, 1e-5, 0)))), 0, 1), float(1)));
      if (this.sceneClouds) {
        const clear = float(0).toVar();
        for (let k = 0; k < LOOKS.length; k += 3) clear.addAssign(this.sceneClouds.sample(clamp(middle.add(vec2(...LOOKS[k]).mul(spread)), 0.0005, 0.9995)).a);
        seen = seen.mul(select(inSky, clamp(clear.div(LOOKS.length / 3), 0, 1), float(1)));
      }
      // A light that has just come starts from nothing, whatever its pixel held (its share is written 1 … 2).
      const fresh = step(1, way.w);
      return vec4(vec3(clamp(seen, 0, 1).mul(mix(float(1), way.w.sub(1), fresh))), clamp(way.w, 0, 1));
    })();
  }

  private buildFlares(): void {
    const m = this.material;
    m.name = 'fe-lens-flares';
    m.transparent = true;
    m.depthTest = m.depthWrite = false;
    m.side = THREE.DoubleSide;
    m.forceSinglePass = true;
    // The late layer's premultiplied "over"; light only (alpha 0).
    m.blending = THREE.CustomBlending;
    m.blendEquation = m.blendEquationAlpha = THREE.AddEquation;
    m.blendSrc = m.blendSrcAlpha = THREE.OneFactor;
    m.blendDst = m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.lights = false;
    m.fog = false;
    m.toneMapped = false;
    const place: N = attribute('aPlace', 'vec4'), look: N = attribute('aLook', 'vec4'), more: N = attribute('aMore', 'vec4');
    const seen: N = textureLoad(this.strip.texture, ivec2(int(more.x), int(0))).r;
    const areas: N = uniformArray(this.areas, 'vec4');
    m.vertexNode = Fn(() => {
      const size = float(1).toVar();
      // The lights shrank as if all were in sight. Those out of sight leave their room to the others.
      If(this.uTight.greaterThan(0.5), () => {
        const all = vec4(0).toVar();
        Loop(this.slots, ({ i }: { i: N }) => {
          all.addAssign(areas.element(i).mul(clamp(textureLoad(this.strip.texture, ivec2(int(i), int(0))).r.mul(8), 0, 1)));
        });
        const room = clamp(this.uCover.sub(all.xyz).div(max(all.yzw.sub(all.xyz), vec3(1e-5))), 0, 1).toVar();
        size.assign(mix(float(1), more.w, room.x.add(room.y).add(room.z).div(3)));
      });
      // Out of sight the quad is a point: it covers nothing.
      return vec4(place.xy.add(positionLocal.xy.mul(place.zw).mul(step(0.004, seen)).mul(size)), 0.5, 1);
    })();
    const vAt: N = varying(positionLocal.xy, 'vFlareAt');
    const vLook: N = varying(vec4(look.rgb.mul(seen), look.w), 'vFlareLook');
    const vMore: N = varying(more, 'vFlareMore');
    m.fragmentNode = Fn(() => {
      const p = vAt.toVar(), shape = vLook.w, light = vLook.rgb.toVar();
      const r2 = dot(p, p).toVar();
      const rim = clamp(float(1).sub(r2), 0, 1).toVar();
      const out = vec3(0).toVar();
      If(shape.lessThan(0.5), () => {
        const r = r2.sqrt().toVar();
        const edge = rim.mul(rim).toVar();
        // The glow of a lens: bright near the light, long and thin further out; its heart burns out into it without a rim.
        const glow = float(0.9).div(r2.mul(90).add(1)).add(exp(r.mul(-4.2)).mul(0.16)).mul(edge);
        const near = float(1).div(r2.mul(2600).add(1)).toVar();
        const core = near.mul(near.sqrt()).add(float(0.02).div(r2.mul(300).add(1)).mul(edge));
        // Rays as an eye or an old lens has them: many, thin, no two alike, none opposite another, and no two lights with the same.
        const own = vMore.x.mul(2.4).toVar();
        const a = atan(p.y, p.x.add(1e-5)).toVar();
        const comb = (times: number, from: number): N => sin(a.mul(times).add(from)).mul(0.5).add(0.5);
        const broad = comb(7, 0.9).mul(comb(13, 2.2)).toVar(), fine = comb(23, 0.4).mul(comb(9, 4.1)).toVar(), long = sin(a.mul(3).add(own)).mul(sin(a.mul(2).add(own.mul(1.7)))).mul(0.4).add(0.9).toVar();
        const reach = clamp(float(1).sub(r.div(broad.mul(0.48).add(fine.mul(0.32)).mul(long).add(0.1))), 0, 1).toVar();
        const ray = broad.mul(broad).mul(broad).add(fine.mul(fine).mul(fine).mul(0.8)).mul(reach).mul(reach).mul(clamp(r.mul(14), 0, 1));
        const white = max(max(light.r, light.g), light.b);
        out.assign(light.mul(glow.add(ray.mul(vMore.z).mul(edge))).add(mix(light, vec3(white), 0.5).mul(core).mul(vMore.y)));
      }).ElseIf(shape.lessThan(1.5), () => {
        const fall = clamp(float(1).sub(abs(p.x)), 0, 1).toVar();
        out.assign(light.mul(exp(p.y.mul(p.y).mul(-9))).mul(fall.mul(fall).mul(fall).mul(fall)).mul(clamp(float(1).sub(p.y.mul(p.y)), 0, 1)));
      }).Else(() => {
        // A reflection: a disc without a rim, a little brighter further out.
        const r = length(p);
        out.assign(light.mul(smoothstep(1, 0.4, r)).mul(r2.mul(0.35).add(0.65)));
      });
      // A grain finer than a step of the screen's brightness: long faint slopes don't show as rings.
      const grain = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
      return vec4(max(out.mul(grain.sub(0.5).mul(0.12).add(1)), vec3(0)), 0);
    })();
  }

  /** A new frame: then {@link offer} every light that shines, then {@link update}. */
  begin(): void {
    this.offered = 0;
  }

  /** A light that shines this frame. Offer all of them: the strongest are picked in {@link update}. */
  offer(l: FlareLight): void {
    if (!(l.level > 0)) return;
    let o = this.offers[this.offered];
    if (!o) this.offers.push(o = { key: null, kind: FLARES.lamp, x: 0, y: 0, z: 0, far: false, dx: 0, dy: 0, dz: 1, level: 0, r: 0, g: 0, b: 0, s: 0 });
    this.offered++;
    o.key = l.key;
    o.kind = l.kind;
    o.x = l.x;
    o.y = l.y;
    o.z = l.z;
    o.far = l.far === true;
    o.dx = l.dx ?? 0;
    o.dy = l.dy ?? 0;
    o.dz = l.dz ?? 0;
    o.level = l.level;
    o.r = l.r;
    o.g = l.g;
    o.b = l.b;
  }

  /** How much of it one camera sees (0: none), for a view that should stay clean. */
  setCameraStrength(camera: THREE.Camera, strength: number): void {
    this.muted.set(camera, Math.max(0, strength));
  }

  /** How strong `l` is seen from `eye`, whether or not anything hides it. */
  strengthAt(l: FlareLight, eye: { x: number; y: number; z: number }): number {
    if (l.far) return l.level;
    const k = l.kind, x = eye.x - l.x, y = eye.y - l.y, z = eye.z - l.z, d = Math.max(1e-3, Math.hypot(x, y, z));
    const less = 1 - 0.35 * this.air;
    const fall = flareFalloff(d, k.half * less, k.reach * less);
    if (fall <= 0) return 0;
    const steep = Math.asin(Math.min(1, Math.max(-1, y / d))) / RAD;
    const beam = k.beam ? flareBeam((x * (l.dx ?? 0) + y * (l.dy ?? 0) + z * (l.dz ?? 0)) / d, k.beam) : 1;
    return l.level * fall * beam * (1 - smooth(steep, k.above[0], k.above[1]));
  }

  /** Pick the lights, place their flares. `dt` 0 (a paused game) still lets them fade. */
  update(dt: number, camera: THREE.Camera): void {
    const step = Math.min(0.1, dt > 0 ? dt : 1 / 60);
    camera.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const lens = camera as THREE.PerspectiveCamera;
    this.uNear.value = lens.near;
    this.uFar.value = lens.far;
    // (The picture's own shape, whatever `aspect` says.)
    const p = camera.projectionMatrix.elements;
    const aspect = (this.uAspect.value = p[5] / p[0]);
    this.scale = p[5];
    const much = this.strength * (this.muted.get(camera) ?? 1);

    this.order.length = 0;
    if (much > 0) {
      for (let i = 0; i < this.offered; i++) {
        const o = this.offers[i];
        o.s = this.strengthAt(o, this.eye) * this.onPicture(o);
        if (o.s > 0.004) this.order.push(o);
      }
    }
    this.order.sort(strongest);
    const leftOut = this.order.length > this.lights ? this.order[this.lights].s : 0;
    for (const k of this.kept) k.seen = false;
    for (let i = 0; i < Math.min(this.lights, this.order.length); i++) {
      const o = this.order[i];
      const slot = this.slotOf.get(o.key) ?? this.take(o.key);
      if (slot < 0) continue;
      const k = this.kept[slot];
      k.seen = true;
      k.x = o.x; k.y = o.y; k.z = o.z;
      k.far = o.far;
      k.kind = o.kind;
      k.level = o.level;
      k.s = o.s * flareShare(o.s, leftOut);
      k.r = o.r; k.g = o.g; k.b = o.b;
    }
    this.count = 0;
    this.covered = 0;
    this.wants.fill(0);
    for (let slot = 0; slot < this.slots; slot++) {
      if (this.bySlot[slot] === undefined) {
        this.way[slot].w = 0;
        continue;
      }
      const k = this.kept[slot];
      if (!k.seen) {
        // Switched off, broken, or others are stronger: it dies down where it was.
        k.s *= Math.exp(-step / 0.045);
        if (k.s < 0.004 || much <= 0) {
          this.free(slot);
          continue;
        }
      }
      this.draw(slot, k, step, much, aspect, lens.far);
    }
    this.fit();
    this.offered = 0;
    this.mesh.visible = this.count > 0;
    this.geometry.instanceCount = this.count;
    if (this.count) this.place.needsUpdate = this.look.needsUpdate = this.more.needsUpdate = true;
  }

  /** Into {@link v}: where on the picture (−1 … 1, up), z its view depth. False: behind the camera. */
  private project(l: { x: number; y: number; z: number; far?: boolean }, distance: number): boolean {
    const v = this.v, m = this.viewProjection.elements;
    if (l.far) v.set(l.x, l.y, l.z).normalize().multiplyScalar(distance).add(this.eye);
    else v.set(l.x, l.y, l.z);
    const w = m[3] * v.x + m[7] * v.y + m[11] * v.z + m[15];
    if (w <= 0.05) return false;
    v.set((m[0] * v.x + m[4] * v.y + m[8] * v.z + m[12]) / w, (m[1] * v.x + m[5] * v.y + m[9] * v.z + m[13]) / w, w);
    return true;
  }

  /** 1 in the picture, 0 behind the camera, and little by little less past the picture's edge. */
  private onPicture(o: Offered): number {
    if (!this.project(o, 1000)) return 0;
    return 1 - smooth(Math.max(Math.abs(this.v.x), Math.abs(this.v.y)), 0.96, 1 + o.kind.edge);
  }

  private take(key: unknown): number {
    const slot = this.bySlot.indexOf(undefined);
    if (slot < 0) return -1;
    this.bySlot[slot] = key;
    this.slotOf.set(key, slot);
    this.kept[slot].fresh = true;
    return slot;
  }

  private free(slot: number): void {
    this.slotOf.delete(this.bySlot[slot]);
    this.bySlot[slot] = undefined;
    this.kept[slot].s = 0;
    this.way[slot].w = 0;
  }

  private draw(slot: number, l: LensFlares['kept'][number], step: number, much: number, aspect: number, far: number): void {
    if (!this.project(l, 1000)) {
      this.way[slot].w = 0;
      return;
    }
    const { v } = this, k = l.kind, s = l.s, bright = much / Math.max(1e-3, this.exposure);
    const x = v.x, y = v.y, depth = v.z;
    // The size of the light on the picture, as a share of its height.
    const radius = Math.max(LEAST, (l.far ? k.radius : k.radius / depth) * this.scale * 0.5);
    this.aim[slot].set(x * 0.5 + 0.5, 0.5 - y * 0.5, l.far ? far * SKY : Math.min(far * SKY * 0.998, Math.max(0, depth - k.clear)), radius);
    const fade = k.fade * (this.calm ? 2.5 : 1);
    // (2.3 time constants in `fade`: nine tenths of the way.)
    const ease = Math.min(0.99, 1 - Math.exp((-2.3 * step) / Math.max(1e-3, fade)));
    if (l.far) this.way[slot].set(l.x, l.y, l.z, ease);
    else this.way[slot].set(0, 1, 0, ease);
    if (l.fresh) this.way[slot].w += 1;
    l.fresh = false;
    // In portrait the picture's width is what counts.
    const unit = 2 * Math.min(1, aspect * 1.15), wide = 1 + 0.35 * this.air;
    const grown = 0.72 + 0.28 * Math.min(1, Math.sqrt(Math.max(0, l.s / Math.max(1e-3, l.level))));
    const size = k.size * unit * wide * grown;
    const glow = k.glow * s * bright * (1 + 0.25 * this.air);
    this.quad(x, y, size / aspect, size, l.r * glow, l.g * glow, l.b * glow, SHAPE.glow, slot, k.core / Math.max(1e-4, k.glow), this.calm ? 0 : k.rays / Math.max(1e-4, k.glow));
    if (k.streak > 0) {
      const c = k.streak * s * bright, long = k.streakLength * unit * wide * grown;
      this.quad(x, y, long / aspect, 0.013 * unit, l.r * c * 0.9, l.g * c * 0.96, l.b * c, SHAPE.streak, slot, 0, 0);
    }
    const n = this.calm ? 0 : Math.min(GHOSTS.length, k.ghosts);
    const c = k.ghost * Math.min(4, s * s) * bright;
    if (k.ghost * s * s < 0.0015) return;
    for (let i = 0; i < n; i++) {
      const [at, big, bright, r, g, b] = GHOSTS[i];
      this.quad(x * at, y * at, (big * unit) / aspect, big * unit, l.r * c * bright * r, l.g * c * bright * g, l.b * c * bright * b, SHAPE.ghost, slot, 0, 0);
    }
  }

  private quad(x: number, y: number, w: number, h: number, r: number, g: number, b: number, shape: number, slot: number, core: number, rays: number): void {
    const i = this.count++;
    this.place.setXYZW(i, x, y, w, h);
    this.look.setXYZW(i, r, g, b, shape);
    this.more.setXYZW(i, slot, core, rays, 1);
    const area = onScreen(x, w) * onScreen(y, h);
    this.covered += area;
    this.wants[slot] += area;
  }

  /** What a light may claim of the picture beside the others: more than its strength, the strong ones matter most. */
  private due(slot: number): number {
    return Math.max(1e-4, this.kept[slot].s ** 2);
  }

  /**
   * Too much of the picture covered: each light gets a share by its strength, and those that would cover more than
   * theirs shrink to it. The strongest keep their size longest, and nothing jumps as a light comes or goes. Which
   * lights are in sight only the GPU knows: it gives the room of the hidden ones to the others ({@link flareRoom}).
   */
  private fit(): void {
    const tight = this.covered > this.cover;
    this.uTight.value = tight ? 1 : 0;
    this.uCover.value = this.cover;
    if (!tight) return;
    const { share, wants } = this;
    let most = 0;
    for (let slot = 0; slot < this.slots; slot++) if (wants[slot] > 0) most = Math.max(most, wants[slot] / this.due(slot));
    let low = 0;
    for (let round = 0; round < 14; round++) {
      const each = (low + most) / 2;
      let sum = 0;
      for (let slot = 0; slot < this.slots; slot++) sum += Math.min(wants[slot], each * this.due(slot));
      if (sum > this.cover) most = each;
      else low = each;
    }
    for (let slot = 0; slot < this.slots; slot++) share[slot] = wants[slot] > 0 ? Math.sqrt(Math.min(1, (low * this.due(slot)) / wants[slot])) : 1;
    // (More than once: of a quad that is half outside the picture less is saved than its size says.)
    for (let round = 0; round < 8; round++) {
      this.covered = this.measure(0);
      if (this.covered <= this.cover) break;
      const less = Math.sqrt(this.cover / this.covered) * 0.995;
      for (let slot = 0; slot < this.slots; slot++) share[slot] *= less;
    }
    for (let k = 0; k < 4; k++) this.measure(k);
    for (let i = 0; i < this.count; i++) {
      const k = share[this.more.getX(i)];
      this.place.setZ(i, this.place.getZ(i) * k).setW(i, this.place.getW(i) * k);
      this.more.setW(i, 1 / k);
    }
  }

  /** How much all of them cover `k` thirds of the way from what is left of their size to the whole of it; into {@link areas}. */
  private measure(k: number): number {
    const { areas, share } = this;
    let sum = 0;
    for (const a of areas) a.setComponent(k, 0);
    for (let i = 0; i < this.count; i++) {
      const slot = this.more.getX(i), size = share[slot] + ((1 - share[slot]) * k) / 3;
      const area = onScreen(this.place.getX(i), this.place.getZ(i) * size) * onScreen(this.place.getY(i), this.place.getW(i) * size);
      areas[slot].setComponent(k, areas[slot].getComponent(k) + area);
      sum += area;
    }
    return sum;
  }

  /** How big light `slot` is drawn when `seen` of each light is in sight: 1 its whole size (tests: the vertex shader's sum). */
  sizeOf(slot: number, seen: (slot: number) => number): number {
    if (this.uTight.value < 0.5) return 1;
    const all = [0, 0, 0, 0];
    this.areas.forEach((a, i) => all.forEach((_, k) => (all[k] += a.getComponent(k) * Math.min(1, seen(i) * 8))));
    return this.share[slot] + (1 - this.share[slot]) * flareRoom(all, this.cover);
  }

  /** Called by the late pass before it draws, once the scene's depth is there. */
  beforeDraw(renderer: THREE.Renderer, prewarm = false): void {
    if (this.count === 0 && !prewarm) return;
    state = THREE.RendererUtils.resetRendererState(renderer, state);
    renderer.setRenderTarget(this.strip);
    renderer.autoClear = !this.cleared;
    this.cleared = true;
    quad.material = this.stripMaterial;
    quad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, state);
  }

  /** Anything to draw this frame. */
  get active(): boolean {
    return this.count > 0;
  }

  /** Quads this frame (two triangles each), before what is out of sight is left out. */
  get drawn(): number {
    return this.count;
  }

  /** How much of the picture they cover, 1 all of it once, with every light in sight. Never more than `cover`, in sight or not. */
  get coverage(): number {
    return this.covered;
  }

  /** Quad `i`: where, how big and how bright (tests). */
  quadAt(i: number): { x: number; y: number; w: number; h: number; r: number; g: number; b: number; shape: number; slot: number } {
    const p = this.place, l = this.look;
    return { x: p.getX(i), y: p.getY(i), w: p.getZ(i), h: p.getW(i), r: l.getX(i), g: l.getY(i), b: l.getZ(i), shape: l.getW(i), slot: this.more.getX(i) };
  }

  forPrewarm(): () => void {
    const { visible } = this.mesh, { instanceCount } = this.geometry;
    if (instanceCount === 0) {
      this.place.setXYZW(0, 0, 0, 0, 0);
      this.place.needsUpdate = true;
      this.geometry.instanceCount = 1;
    }
    this.mesh.visible = true;
    return () => {
      this.mesh.visible = visible;
      this.geometry.instanceCount = instanceCount;
    };
  }

  /** Forget every light: another place, a cut to another camera. */
  clear(): void {
    this.offered = this.count = this.covered = 0;
    for (let i = 0; i < this.slots; i++) if (this.bySlot[i] !== undefined) this.free(i);
    this.mesh.visible = false;
    this.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.clear();
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.stripMaterial.dispose();
    this.strip.dispose();
  }
}

const strongest = (a: Offered, b: Offered): number => b.s - a.s;
/** Of a span `half` wide each way round `at`, how much of the picture's width it covers. */
const onScreen = (at: number, half: number): number => Math.max(0, Math.min(1, at + half) - Math.max(-1, at - half)) / 2;
