import { Color, Vector3, type Node, type Texture } from 'three/webgpu';
import { attribute, buffer, cross, dot, float, fract, int, ivec2, length, max, min, mix, mod, normalize, pow, select, sin, smoothstep, step, textureLoad, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { BrushField } from './brush';
import type { ReadyLook } from './coat';

export type F = Node<'float'>;
export type V3 = Node<'vec3'>;
export type V4 = Node<'vec4'>;

/** All that changes in play, shared by everything the coat draws. */
export function furUniforms(look: ReadyLook, bones: number) {
  const numbers = {} as { [K in keyof ReadyLook as ReadyLook[K] extends number ? K : never]: ReturnType<typeof number> }, colours = {} as { [K in keyof ReadyLook as ReadyLook[K] extends Color ? K : never]: ReturnType<typeof colour> };
  for (const [k, v] of Object.entries(look)) {
    if (typeof v === 'number') (numbers as Record<string, unknown>)[k] = number(v);
    else (colours as Record<string, unknown>)[k] = colour(v);
  }
  return {
    ...numbers, ...colours,
    time: number(0), hold: number(3), rise: number(2.5), wet: number(0),
    /** Seconds since drops were shaken off. */
    fling: number(1e3),
    /** Which way is down, and the wind (its length how strong), in the mesh's own space. */
    down: uniform(new Vector3(0, -1, 0)), wind: uniform(new Vector3()),
    /** Metres that one pixel covers, one metre away. */
    pixel: number(0.001),
    /** Metres of the world for one of the mesh. */
    scale: number(1),
    /** How much of the strands is drawn, and how far layers and skin have taken over. */
    keep: number(1), layers: number(0), plain: number(0),
    /** For each bone where it is, and where the fur, which lags behind, thinks it is. */
    bones: { data: new Float32Array(bones * 32).fill(0), count: bones },
  };
}
const number = (v: number) => uniform(v);
const colour = (v: Color) => uniform(v.clone()) as unknown as V3 & { value: Color };
export type FurUniforms = ReturnType<typeof furUniforms>;

export interface Skin {
  now: (bones: Node<'uvec4'>, weights: V4) => Node<'mat4'>;
  late: (bones: Node<'uvec4'>, weights: V4) => Node<'mat4'>;
}
/** Weighted bone matrices; the second half of the table is the lagging one. */
export function furSkin(u: FurUniforms): Skin {
  const table = buffer(u.bones.data, 'mat4', u.bones.count * 2) as unknown as { element(i: Node): Node<'mat4'> };
  const from = (first: number) => (b: Node<'uvec4'>, w: V4): Node<'mat4'> => {
    const one = (i: Node<'uint'>, s: F): Node<'mat4'> => (table.element(first ? int(i).add(first) : int(i)) as unknown as { mul(s: F): Node<'mat4'> }).mul(s);
    return (one(b.x, w.x) as unknown as { add(...m: Node[]): Node<'mat4'> }).add(one(b.y, w.y), one(b.z, w.z), one(b.w, w.w));
  };
  return { now: from(0), late: from(u.bones.count) };
}
export const turn = (m: Node<'mat4'>, v: V3): V3 => (m.mul(vec4(v, 0)) as V4).xyz;
export const move = (m: Node<'mat4'>, v: V3): V3 => (m.mul(vec4(v, 1)) as V4).xyz;

/** What the finger did at a point of the skin: a direction as long as the pressure that is left. `late` 0 to 1 sets how soon this strand rises. */
export function pressed(field: BrushField, u: FurUniforms, point: Node, late: F): V3 {
  const i = int(point as Node<'int'>), w = field.width, t = textureLoad(field.texture as Texture, ivec2(mod(i, int(w)) as unknown as Node<'int'>, i.div(int(w)) as unknown as Node<'int'>)) as unknown as V4;
  const age = u.time.sub(t.w).sub(u.hold.mul(late.mul(0.7).add(0.65)));
  // Risen, it swings a little past where it stood.
  const x = age.div(u.rise).clamp(0, 1), left = float(1).sub(x.mul(x).mul(x.mul(-2).add(3)));
  return t.xyz.mul(left);
}

/** One strand where it grows, moved by the bones, in the mesh's own space. */
export interface StrandRoot {
  at: V3;
  normal: V3;
  /** Which way it is groomed. */
  comb: V3;
  /** To the middle of its tuft. */
  tuft: V3;
  /** The groom's length, metres. */
  long: F;
  /** The share of strands like this one that are undercoat, and how much of the coat's curl this one can show. */
  under: F;
  curls: number;
  /** 0 to 1: of its own, and of its tuft. */
  seed: F;
  tuftSeed: F;
  /** From {@link pressed}, moved by the bones. */
  press: V3;
  /** How far it lags behind the skin, metres. */
  lag: V3;
}
export interface StrandShape {
  /** The point `t` of the way up. */
  at: V3;
  along: V3;
  /** Its own length, and how high the coat stands here. */
  own: F;
  coat: F;
  wet: F;
  under: F;
}

/** Three numbers from -1 to 1 out of one from 0 to 1. */
export const spread = (seed: F, by = 1): V3 => fract(vec3(seed.mul(113.17 * by), seed.mul(271.93 * by), seed.mul(413.71 * by))).mul(2).sub(1);

/** How wet a tuft is: some take longer than others. */
export const soaked = (u: FurUniforms, tuftSeed: F): F => smoothstep(tuftSeed.mul(0.4), tuftSeed.mul(0.4).add(0.6), u.wet);

/** Wind at a place: waves that run through the coat, and a flutter of each strand. */
export function gust(u: FurUniforms, at: V3, seed: F): V3 {
  const strong = length(u.wind), way = u.wind.div(max(strong, 1e-4)), across = cross(way, vec3(0, 1, 0)), p = at.mul(u.scale);
  const run = dot(p, way).mul(15).sub(u.time.mul(3.4)).add(sin(dot(p, across).mul(11).add(p.y.mul(6)).add(u.time.mul(0.6))).mul(1.4));
  const wave = sin(run).mul(0.5).add(0.5), small = sin(run.mul(2.7).add(p.y.mul(23))).mul(0.18);
  return u.wind.mul(wave.mul(wave).mul(1.15).add(0.12).add(small).add(sin(u.time.mul(9).add(seed.mul(40))).mul(0.1)));
}

/** A strand is a curve with three points, pulled towards the middle of its tuft, with a curl round it. */
export function strandAt(r: StrandRoot, t: F, u: FurUniforms): StrandShape {
  const other = fract(r.seed.mul(57.31)), under = step(r.seed, r.under), wet = soaked(u, r.tuftSeed);
  const coat = r.long.mul(u.length).toVar(), own = coat.mul(mix(1, other, u.vary)).mul(mix(1, u.underLength, under)).mul(mix(0.88, 1.12, r.tuftSeed)).toVar();
  const push = min(length(r.press), 1).toVar();
  // Lying the way it is groomed, or the way it was brushed.
  const lay = r.comb.mul(u.lie).mul(float(1).sub(push)).mul(wet.mul(0.18).add(1)).add(r.press.mul(0.97)).toVar();
  const lean = min(length(lay), 0.96).toVar(), side = lay.div(max(length(lay), 1e-3));
  const stray = spread(r.tuftSeed.add(0.013)).mul(0.45).add(spread(r.seed)).mul(u.frizz).mul(float(1).sub(wet.mul(0.8))).mul(float(1).sub(push.mul(0.6))).toVar();
  const heavy = u.droop.add(wet.mul(0.3)).mul(coat.mul(u.scale).div(0.035)).min(1.3);
  const blow = gust(u, r.at, r.seed).mul(u.soft).mul(float(1).sub(wet.mul(0.75))).mul(coat.mul(u.scale).div(0.03).min(1.4));
  const first = normalize(r.normal.mul(float(1).sub(push.mul(0.8))).add(side.mul(lean).mul(push.mul(0.9).add(0.55))).add(stray.mul(0.4))).toVar();
  const raw = r.normal.mul(float(1).sub(lean)).add(side.mul(lean).mul(1.45)).add(stray).add(u.down.mul(heavy)).add(blow).toVar();
  // Never into the skin.
  const second = normalize(raw.add(r.normal.mul(max(0, float(0.07).sub(dot(raw, r.normal)))))).toVar();
  const knee = first.mul(own.mul(0.42)).toVar(), tip = knee.add(second.mul(own.mul(0.58))).toVar();
  const s = float(1).sub(t);
  const curve = knee.mul(s.mul(t).mul(2)).add(tip.mul(t.mul(t))), slope = knee.mul(s.sub(t).mul(2)).add(tip.mul(t.mul(2)));
  // Into the tuft.
  const together = mix(u.clump.mul(fract(r.seed.mul(91.7)).mul(0.5).add(0.6)), 0.95, wet).toVar(), into = r.tuft.mul(together);
  // Round itself, all of a tuft alike.
  const e1 = normalize(cross(second, r.normal.add(vec3(0.013, 0.007, 0.011)))).toVar(), e2 = cross(second, e1).toVar();
  const spin = u.turns.mul(6.2832).mul(select(r.tuftSeed.greaterThan(0.5), 1, -1)), angle = r.tuftSeed.mul(47).add(r.seed.mul(0.9)).add(t.mul(spin)).toVar();
  const wide = u.curl.mul(r.curls).mul(own).mul(float(1).sub(wet.mul(0.5))).mul(float(1).sub(push.mul(0.5))).toVar(), rise = smoothstep(0, 0.45, t);
  const curl = e1.mul(angle.cos()).add(e2.mul(angle.sin())).mul(wide.mul(rise)), curlSlope = e2.mul(angle.cos()).sub(e1.mul(angle.sin())).mul(wide.mul(spin).mul(rise));
  const lagged = r.lag.mul(u.soft.min(1.3));
  return {
    at: r.at.add(curve).add(into.mul(pow(t, 1.3))).add(curl).add(lagged.mul(t.mul(t))),
    along: slope.add(into.mul(pow(t, 0.3).mul(1.3))).add(curlSlope).add(lagged.mul(t.mul(2))),
    own, coat, wet, under,
  };
}

/** The bend from movement: how far the lagging bones carry this spot from where it is, but no further than the fur is long. */
export function lagOf(skin: Skin, bones: Node<'uvec4'>, weights: V4, rest: V3, at: V3, long: F): V3 {
  const d = move(skin.late(bones, weights), rest).sub(at), l = length(d);
  return d.mul(min(1, long.mul(0.9).div(max(l, 1e-5))));
}

/** The groom of a mesh's own points, for the skin and the layers. */
export function pointRoot(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean, vertex: Node<'uint'>): { root: StrandRoot; tone: V4 } {
  const rest = attribute<'vec3'>('position', 'vec3'), comb = attribute<'vec4'>('furComb', 'vec4'), tone = attribute<'vec4'>('furTone', 'vec4');
  const bones = skinned ? attribute<'uvec4'>('skinIndex', 'uvec4') : (null as unknown as Node<'uvec4'>), weights = skinned ? attribute<'vec4'>('skinWeight', 'vec4') : (null as unknown as V4);
  const m = skinned ? skin.now(bones, weights).toVar() : (null as unknown as Node<'mat4'>);
  const at = (skinned ? move(m, rest) : rest).toVar(), turned = (v: V3): V3 => (skinned ? turn(m, v) : v);
  const root: StrandRoot = {
    at, normal: normalize(turned(attribute<'vec3'>('normal', 'vec3'))).toVar(), comb: turned(comb.xyz).toVar(), tuft: vec3(0), long: comb.w, under: float(0), curls: 1, seed: float(0.999), tuftSeed: float(0.5),
    press: turned(pressed(field, u, vertex, float(0.5))).toVar(), lag: skinned ? lagOf(skin, bones, weights, rest, at, comb.w).toVar() : vec3(0),
  };
  return { root, tone };
}

/** The groom at a strand, from {@link growRoots}'s buffers. */
export function strandRoot(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean, longest: number, reach: number): { root: StrandRoot; tone: V4 } {
  const place = attribute<'vec4'>('furPlace', 'vec4'), up = attribute<'vec4'>('furNormal', 'vec4'), comb = attribute<'vec4'>('furLie', 'vec4'), tuft = attribute<'vec4'>('furTuft', 'vec4'), tone = attribute<'vec4'>('furTint', 'vec4');
  const corner = attribute<'uvec4'>('furCorner', 'uvec4'), share = vec2(float(corner.w.bitAnd(255)), float(corner.w.shiftRight(8))).div(255).toVar();
  const bones = skinned ? attribute<'uvec4'>('furBones', 'uvec4') : (null as unknown as Node<'uvec4'>), weights = skinned ? attribute<'vec4'>('furWeights', 'vec4') : (null as unknown as V4);
  const m = skinned ? skin.now(bones, weights).toVar() : (null as unknown as Node<'mat4'>), turned = (v: V3): V3 => (skinned ? turn(m, v) : v);
  const at = (skinned ? move(m, place.xyz) : place.xyz).toVar(), late = place.w, long = tone.w.mul(longest).toVar();
  const press = pressed(field, u, corner.x, late).mul(float(1).sub(share.x).sub(share.y)).add(pressed(field, u, corner.y, late).mul(share.x)).add(pressed(field, u, corner.z, late).mul(share.y));
  return {
    tone,
    root: {
      at, normal: normalize(turned(up.xyz)).toVar(), comb: turned(comb.xyz).toVar(), tuft: turned(tuft.xyz.mul(reach)).toVar(), long, under: u.under as unknown as F, curls: 1, seed: place.w, tuftSeed: tuft.w.mul(0.5).add(0.5).toVar(),
      press: turned(press).toVar(), lag: skinned ? lagOf(skin, bones, weights, place.xyz, at, long).toVar() : vec3(0),
    },
  };
}
