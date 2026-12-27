import { DoubleSide, FrontSide, NodeMaterial, type LightingModel } from 'three/webgpu';
import {
  attribute, cameraPosition, cross, dot, float, floor, fract, instanceIndex, length, max, mix, modelViewMatrix, modelWorldMatrix, modelWorldMatrixInverse, normalize, pow, sin, smoothstep, step,
  varyingProperty, vec3, vec4, vertexIndex, Fn,
} from 'three/tsl';
import { withLastFrame } from '../../webgpu/core/lastFrame';
import type { BrushField } from './brush';
import { FurLightingModel, type StrandSpot } from './light';
import { pointRoot, soaked, strandAt, strandRoot, type F, type FurUniforms, type Skin, type V3, type V4 } from './strand';

class FurMaterial extends NodeMaterial {
  constructor(name: string, private readonly spot: () => StrandSpot) {
    super();
    this.name = name;
    this.lights = true;
  }
  override setupLightingModel(): LightingModel {
    return new FurLightingModel(this.spot);
  }
}

/** The colour of the fur from its three tones. */
function toned(u: FurUniforms, tone: V4): V3 {
  const light = tone.x.mul(u.marks), dark = tone.y.mul(u.marks);
  return u.main.mul(max(0, float(1).sub(light).sub(dark))).add(u.light.mul(light)).add(u.dark.mul(dark));
}

/** Close to the skin: the undercoat's colour, but light and dark fur keep more of their own. */
const rooted = (u: FurUniforms, pure: V3, tone: V4): V3 => mix(pure.mul(0.8), u.base.mul(pure.mul(0.6).add(0.4)), max(0, float(1).sub(tone.x.mul(0.8)).sub(tone.y)).mul(0.8));
/** Where to ask for the shadow: above the coat, or on the far side of a thin ear. */
const shaded = (at: V3, normal: V3, coat: F, thin: F): V3 => (modelWorldMatrix.mul(vec4(at.add(normal.mul(mix(coat.mul(0.62).add(0.004), -0.03, thin))), 1)) as unknown as V4).xyz;

/** What the vertex stage hands to the light. Plain names, one set for each material. */
const handed = () => {
  const along = varyingProperty('vec3', 'vFurAlong'), normal = varyingProperty('vec3', 'vFurNormal'), tint = varyingProperty('vec3', 'vFurTint'), spot = varyingProperty('vec4', 'vFurSpot'), shade = varyingProperty('vec3', 'vFurShade'), thin = varyingProperty('float', 'vFurThin');
  return { along, normal, tint, spot, shade, thin };
};
type Handed = ReturnType<typeof handed>;
const eye = (v: V3): V3 => { const e = (modelViewMatrix.mul(vec4(v, 0)) as unknown as V4).xyz.toVar(); return e.div(max(length(e), 1e-6)); };
const spotOf = (h: Handed, u: FurUniforms) => (): StrandSpot => ({ along: h.along.div(max(length(h.along), 1e-5)), normal: h.normal.div(max(length(h.normal), 1e-5)), height: h.spot.x, open: h.spot.y, wet: h.spot.z, shine: u.shine as unknown as F, glow: u.glow as unknown as F, thin: h.thin });

/** How deep a spot lies: 1 at the tips, less towards the skin, but in short fur nothing lies deep. */
const lit = (u: FurUniforms, high: F, coat: F): F => float(1).sub(float(1).sub(high).mul(pow(coat.mul(u.scale).div(0.03).clamp(0, 1), 0.75).mul(0.88).add(0.12)));

/** Wet hair is darker, and its colour deeper. */
const wetted = (c: V3, wet: F): V3 => mix(c, pow(c, vec3(1.45)).mul(0.5), wet);

/** Water shines on long hair; short hair just turns dark. */
const glossy = (u: FurUniforms, wet: F, coat: F): F => wet.mul(smoothstep(0.008, 0.024, coat.mul(u.scale)).mul(0.8).add(0.2));

/** Tips go white with frost, and here and there one glitters. */
function frosted(u: FurUniforms, c: V3, t: F, seed: F): V3 {
  const ice = smoothstep(0.55, 0.95, t).mul(u.frost).mul(mix(0.35, 1, fract(seed.mul(31.7))));
  return mix(c, vec3(0.93, 0.97, 1.05), ice.mul(0.85));
}

/** The strands themselves: ribbons that face the eye, never narrower than a pixel; of thinner ones only a share is drawn. */
export function strandMaterial(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean, longest: number, reach: number, o: { shadow?: boolean; rim?: boolean; count: number; under?: (share: F) => F; curls?: number }): NodeMaterial {
  const h = handed(), m = new FurMaterial(o.shadow ? 'fur-strand-shadow' : 'fur-strands', spotOf(h, u));
  m.side = DoubleSide;
  m.positionNode = withLastFrame(() => {
    const shape = attribute<'vec2'>('position', 'vec2'), t = shape.y, { root, tone } = strandRoot(field, u, skin, skinned, longest, reach);
    if (o.under) root.under = o.under(root.under);
    root.curls = o.curls ?? 1;
    const s = strandAt(root, t, u), at = s.at.toVar(), along = s.along.div(max(length(s.along), 1e-6)).toVar();
    const from = (modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)) as unknown as V4).xyz.sub(at).toVar(), far = length(from).toVar(), look = from.div(far), side = normalize(cross(along, look));
    const rank = float(instanceIndex).div(o.count), stays = smoothstep(0, 0.12, u.keep.mul(1.12).sub(rank));
    // Shorter hair is finer. A strand is widest past its middle and ends in a point.
    const fine = pow(root.long.mul(u.scale).div(0.035).clamp(0.02, 2), 0.34), body = mix(0.62, 1, smoothstep(0, 0.4, t)).mul(pow(max(0, float(1).sub(pow(t, 2.6))), 0.8).mul(0.94).add(0.06));
    let wide: F = u.width.mul(fine).mul(mix(1, 0.72, s.under)).mul(body).mul(mix(0.75, 1.3, fract(root.seed.mul(17.9)))).mul(s.wet.mul(0.5).add(1)).div(max(u.keep, 0.02).sqrt()).mul(stays);
    if (o.rim) wide = wide.mul(mix(1.25, 0.35, smoothstep(0.15, 0.8, dot(root.normal, look).abs())));
    if (o.shadow) {
      wide = wide.mul(4);
      return at.add(side.mul(shape.x).mul(wide).div(u.scale).mul(0.5));
    }
    const pixel = far.mul(u.pixel).mul(u.scale).toVar(), seen = max(wide, pixel).toVar();
    // Thinner than a pixel it would cover a share of it. Were all of them to cover the same share, the same samples of each
    // pixel would stay empty and one would see through the thickest coat; so some cover it whole, and others not at all.
    const part = wide.div(seen).toVar(), share = part.sub(fract(root.seed.mul(41.7))).mul(2.4).add(0.5).add(smoothstep(0.8, 1, part).mul(1.9)).clamp(0, 1);
    // Light and colour.
    const high = t.mul(s.own).div(max(s.coat, 1e-5)).mul(1.02).min(1).toVar(), own = fract(root.seed.mul(23.3));
    const ticked = step(float(1).sub(u.ticking), fract(root.seed.mul(71.9))).mul(float(1).sub(s.under)).mul(smoothstep(0.5, 0.82, t)).mul(float(1).sub(tone.x));
    // One tuft is a little lighter than the next.
    const pure = toned(u, tone).mul(mix(0.78, 1.18, own)).mul(mix(0.8, 1.2, fract(root.tuftSeed.mul(7.31)))).toVar();
    const grown = mix(rooted(u, pure, tone), pure, smoothstep(s.under.mul(0.3).add(0.05), s.under.mul(0.4).add(0.5), t)).toVar();
    const colour = frosted(u, mix(grown, u.dark, ticked.mul(0.75)), t, root.seed);
    h.tint.assign(wetted(colour, s.wet));
    h.along.assign((modelViewMatrix.mul(vec4(along, 0)) as unknown as V4).xyz);
    h.normal.assign(eye(root.normal));
    h.spot.assign(vec4(lit(u, high, s.coat).mul(0.76).add(0.24), tone.z, glossy(u, s.wet, s.coat), share.mul(stays)));
    h.thin.assign(0);
    h.shade.assign(shaded(root.at, root.normal, s.coat, float(0)));
    return at.add(side.mul(shape.x).mul(seen).div(u.scale).mul(0.5));
  });
  if (o.shadow) return m;
  m.colorNode = h.tint;
  m.normalNode = normalize(h.normal);
  m.opacityNode = h.spot.w.mul(1.06).min(1);
  m.receivedShadowPositionNode = h.shade;
  m.alphaToCoverage = true;
  return m;
}

/** A round spot in each cell of a grid through space: where strands go through the skin, on a mesh without a mapping. */
function sprouts(p: V3, up: V3, size: F | number): { near: F; own: F; other: F } {
  // The grid lies askew, so that its rows run along no limb.
  const q = vec3(dot(p, vec3(0.8138, 0.4698, -0.3420)), dot(p, vec3(-0.5438, 0.8232, -0.1632)), dot(p, vec3(0.2049, 0.3188, 0.9254))).div(size), way = vec3(dot(up, vec3(0.8138, 0.4698, -0.3420)), dot(up, vec3(-0.5438, 0.8232, -0.1632)), dot(up, vec3(0.2049, 0.3188, 0.9254))), cell = floor(q), r = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))).mul(43758.5453));
  // Measured across the hair, not along it, or the cells of the grid would show as rings.
  const off = fract(q).sub(r.sub(0.5).mul(0.56).add(0.5)), d = off.sub(way.mul(dot(off, way)));
  return { near: length(d), own: r.x, other: r.y };
}

/** Layers of the coat, one over the other, with a spot for every hair. */
export function shellMaterial(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean, layers: number): NodeMaterial {
  const h = handed(), rest = varyingProperty('vec4', 'vFurRest'), layer = varyingProperty('float', 'vFurLayer'), grown = varyingProperty('vec3', 'vFurUp'), up = normalize(grown), m = new FurMaterial('fur-shells', spotOf(h, u));
  m.positionNode = withLastFrame(() => {
    const t = float(instanceIndex).add(1).div(layers), { root, tone } = pointRoot(field, u, skin, skinned, vertexIndex), s = strandAt(root, t.mul(0.94), u), pure = toned(u, tone).toVar();
    h.tint.assign(mix(rooted(u, pure, tone), pure, smoothstep(0.1, 0.6, t)));
    h.along.assign(eye(s.along));
    h.normal.assign(eye(root.normal));
    h.spot.assign(vec4(lit(u, t, s.coat), tone.w.min(1), soaked(u, float(0.5)), tone.z));
    h.thin.assign(0);
    h.shade.assign(shaded(root.at, root.normal, s.coat, float(0)));
    rest.assign(vec4(attribute<'vec3'>('position', 'vec3'), root.long.mul(u.scale)));
    layer.assign(t);
    grown.assign(attribute<'vec3'>('normal', 'vec3'));
    return s.at;
  });
  const fine = smoothstep(0.004, 0.02, rest.w).mul(0.5).add(0.5), t = layer, p = rest.xyz.mul(u.scale) as unknown as V3, hair = sprouts(p, up, fine.mul(0.0021)), tuft = sprouts(p, up, fine.mul(0.0085));
  // A strand ends at its own height, and lower the further it stands from the middle of its tuft.
  const together = mix(u.clump.mul(0.75), 1, h.spot.z), ends = mix(float(1).sub(u.vary.mul(0.9)), 1, hair.own).mul(float(1).sub(tuft.near.mul(together).mul(1.05)).clamp(0.05, 1)), round = mix(0.62, 0.24, t.div(max(ends, 0.05)).min(1));
  const seen = smoothstep(0.06, -0.06, t.sub(ends)).mul(smoothstep(round.mul(1.18), round.mul(0.55), hair.near));
  m.colorNode = frosted(u, wetted(h.tint.mul(mix(0.84, 1.14, hair.other)), h.spot.z), t, hair.own);
  m.normalNode = normalize(h.normal);
  m.opacityNode = seen.mul(u.layers).mul(step(0.3, h.spot.w));
  m.alphaTest = 0.04;
  m.receivedShadowPositionNode = h.shade;
  m.side = FrontSide;
  // Drawn from the skin outwards, so that each layer may simply be laid over the last.
  m.transparent = m.depthWrite = true;
  return m;
}

/** The mesh itself: dark skin deep under the fur, or, far away, all there is of the coat. */
export function skinMaterial(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean): NodeMaterial {
  // Light from behind lights hairs, not the skin under them, or the body would show as a line inside its glow.
  const h = handed(), spot = spotOf(h, u), m = new FurMaterial('fur-skin', () => { const s = spot(); return { ...s, glow: s.glow.mul(u.plain) }; });
  m.positionNode = Fn(() => {
    // `positionLocal` of a skinned mesh has gone through three's own skinning already; this does it again from the start.
    const { root, tone } = pointRoot(field, u, skin, skinned, vertexIndex), s = strandAt(root, float(0.6), u), pure = toned(u, tone);
    // Between short hairs the skin shows, so there it takes on their colour.
    const short = smoothstep(0.02, 0.006, s.coat.mul(u.scale));
    h.tint.assign(mix(wetted(mix(rooted(u, pure, tone).mul(0.62), pure.mul(0.8), short), soaked(u, float(0.5))), pure, u.plain));
    h.along.assign(eye(s.along));
    h.normal.assign(eye(root.normal));
    h.spot.assign(vec4(mix(lit(u, float(0.12), s.coat), 0.85, max(u.plain, float(1).sub(tone.z).mul(0.8))), tone.w.min(1), glossy(u, soaked(u, float(0.5)), s.coat), 1));
    const thin = max(tone.w.sub(1), 0);
    h.thin.assign(thin);
    h.shade.assign(shaded(root.at, root.normal, s.coat, thin));
    return mix(root.at, s.at, u.plain.mul(0.8));
  })();
  m.colorNode = h.tint;
  m.normalNode = normalize(h.normal);
  m.receivedShadowPositionNode = h.shade;
  // The body throws the shadow of its coat, not of its skin.
  m.castShadowPositionNode = Fn(() => {
    const { root } = pointRoot(field, u, skin, skinned, vertexIndex);
    return root.at.add(root.normal.mul(root.long.mul(u.length).mul(0.38)));
  })();
  return m;
}

/** Drops of water: they hang on the tips of tufts, some fall, and all fly off when the animal shakes itself. */
export function dropMaterial(field: BrushField, u: FurUniforms, skin: Skin, skinned: boolean, longest: number, reach: number): NodeMaterial {
  const corner = varyingProperty('vec3', 'vFurDrop'), behind = varyingProperty('vec3', 'vFurDropTint'), m = new NodeMaterial();
  m.name = 'fur-drops';
  m.positionNode = withLastFrame(() => {
    const shape = attribute<'vec2'>('position', 'vec2'), { root, tone } = strandRoot(field, u, skin, skinned, longest, reach), s = strandAt(root, float(1), u), r = fract(root.seed.mul(7.77)), r2 = fract(root.seed.mul(131.3));
    // Hanging: it grows, lets go now and then, and starts again.
    const cycle = fract(u.time.mul(mix(0.05, 0.13, r)).add(r2)), falls = max(0, cycle.sub(0.86)).div(0.14).mul(step(0.45, r2)), hang = smoothstep(0, 0.5, cycle);
    // Shaken off: straight out from the coat, each at its own moment.
    const since = u.fling.sub(r.mul(0.9)).toVar(), flies = step(0, since), out = root.normal.add(root.lag.mul(14)).add(vec3(r.sub(0.5), r2.sub(0.2), fract(root.seed.mul(311.1)).sub(0.5)).mul(0.9)).mul(mix(0.55, 1.5, r2)).div(u.scale);
    const drop = u.down.mul(4.9).div(u.scale), time = mix(falls.mul(0.42), since, flies);
    const at = s.at.add(out.mul(since.mul(flies))).add(drop.mul(time.mul(time))).toVar(), world = (modelWorldMatrix.mul(vec4(at, 1)) as unknown as V4).xyz;
    const size = mix(0.0009, 0.0021, r.mul(r)).mul(hang).mul(max(step(0.3, s.wet).mul(float(1).sub(flies)), flies.mul(smoothstep(1.1, 0.8, since)).mul(1.7))).mul(step(0.002, world.y)).mul(step(0.4, tone.w.mul(longest / 0.03)));
    const from = (modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)) as unknown as V4).xyz.sub(at), look = normalize(from), side = normalize(cross(vec3(0, 1, 0), look)), up = cross(look, side), long = mix(1.15, 1.5, max(flies, step(0.001, falls)));
    corner.assign(vec3(shape, flies));
    behind.assign(toned(u, tone));
    return at.add(side.mul(shape.x.mul(size)).add(up.mul(shape.y.mul(size).mul(long))).div(u.scale)).add(look.mul(size.div(u.scale)));
  });
  const r = length(corner.xy), n = vec3(corner.xy, max(0, float(1).sub(r.mul(r))).sqrt());
  // A drop shows what is behind it upside down: bright low, dark high, a rim, and a point of light.
  const low = smoothstep(0.7, -0.9, n.y), rim = pow(r, 6), point = smoothstep(0.3, 0.12, length(corner.xy.sub(vec3(-0.32, 0.42, 0).xy)));
  m.colorNode = vec4(mix(mix(behind.mul(0.16), vec3(0.22, 0.2, 0.14), corner.z), vec3(1, 0.86, 0.62), low.mul(low).mul(0.85)).mul(corner.z.mul(1.2).add(1)).add(vec3(1, 0.95, 0.85).mul(point.mul(2.6))).add(rim.mul(0.25)), 1);
  m.opacityNode = step(r, 1);
  m.alphaTest = 0.5;
  return m;
}
