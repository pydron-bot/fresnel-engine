/**
 * Faces that move (`src/assets/livelyFaces.ts`): the heads of the player and the few people nearest, all in one draw.
 * The surface and its shapes come from `humanoid/face.ts`; the numbers that drive them, one row a head, are read in the
 * vertex stage, so a face costs no draw, no buffer and no pipeline of its own.
 */
import * as THREE from 'three/webgpu';
import {
  abs, acos, attribute, cameraPosition, cameraViewMatrix, clamp, dot, exp, float, Fn, If, instanceIndex, int, ivec2, length, max, min, mix, modelWorldMatrix, mx_noise_float, normalize, normalLocal, normalView, positionGeometry, normalGeometry,
  pow, positionLocal, positionPrevious, positionViewDirection, positionWorld, reflect, select, sin, smoothstep, sqrt, texture, uniform, varying, vec2, vec3, vec4, vertexIndex,
} from 'three/tsl';
import { NO_CUT, setShadowCut } from '../webgpu/core/shadowCut';
import { getPreIntegratedSssLut } from '../experimental/subsurface/lut';
import { characterSharedUniforms, crowdRim } from './crowdLight';
import { FACE_AT, FACE_HEAD, FACE_PART, FACE_SHAPES, faceGeometry, type FaceShape } from './humanoid/face';
import { humanoidHead } from './humanoid/body';
import { HAIR_COUNT, HAIR_STYLES, hairCut, hairIndex, hairTables, type HairStyle } from './humanoid/hair';
import type { HumanoidDims } from './humanoid/rig';

/** TSL graphs mix many node types; checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Somebody's own face: colours, and how it differs from the next one's. */
export interface FaceLook {
  skin: THREE.ColorRepresentation;
  hair: THREE.ColorRepresentation;
  eyes?: THREE.ColorRepresentation;
  /** 0 (as the skin) to 1 (painted). Default 0.35. */
  lipColour?: number;
  /** 0 to 1. */
  stubble?: number;
  /** How far the lids hang at rest, 0 to 1: 0.2 covers the top of the iris, as most people's do. {@link FaceMotion} keeps it. */
  lids?: number;
  /** 0 to 1: a dark line along the upper lid, for a head with a shape of its own ({@link LivelyFace.own}). */
  lashes?: number;
  /** Thickness of the brows, 1 is usual. */
  brows?: number;
  /** 0 to 1 each. */
  slim?: number;
  nose?: number;
  lips?: number;
  jaw?: number;
  full?: number;
  long?: number;
  old?: number;
  soft?: number;
  /** Its hair, as solid locks. Left out: none of its own, the body's stays. */
  hairStyle?: HairStyle;
}

const OWN = ['slim', 'nose', 'lips', 'jaw', 'full', 'long', 'old', 'soft'] as const;
/** A face for somebody nobody described: always the same for the same number, and seldom like the next one's. */
export function someFace(seed: number): Omit<FaceLook, 'skin' | 'hair' | 'hairStyle'> {
  let state = Math.imul(seed | 0, 0x9e3779b1) ^ 0x2c1b3c6d;
  const chance = (): number => { state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39 | 0; state ^= state >>> 12; return (state >>> 0) / 4294967296; };
  chance();
  // Round or narrow, young or old: one of each pair, and of most things a little.
  const width = chance() * 2 - 1, age = chance(), jaw = chance() * 2 - 1;
  return {
    eyes: [0x5a3a22, 0x3a2516, 0x3c5a72, 0x4c6040, 0x6b5030][Math.floor(chance() * 5)], full: Math.max(0, width), slim: Math.max(0, -width), old: age > 0.62 ? (age - 0.62) / 0.38 : 0,
    jaw: Math.max(0, jaw), soft: Math.max(0, -jaw), nose: chance(), lips: chance() ** 1.5, long: chance() ** 1.3, brows: 0.7 + 0.6 * chance(), lipColour: 0.28 + 0.3 * chance(),
  };
}

const paintC = new THREE.Color();

/** One head: set its numbers, then where it is. */
export class LivelyFace {
  /** Per shape of `FACE_SHAPES`. */
  readonly shapes = new Float32Array(FACE_SHAPES.length);
  /** Where the eyes look, from straight ahead: to the head's left and up, radians. */
  lookX = 0;
  lookY = 0;
  /** How far each eye turns in, radians. */
  cross = 0;
  /** White flash of a hit, as `CharacterModel` has it. */
  flash = 0;
  visible = true;
  /** Set it when the face goes over to somebody else: for that frame it has not moved (motion blur, temporal anti-aliasing). */
  fresh = true;
  /** How far the lids hang at rest, 0 to 1. */
  lids = 0;
  lashes = 0;
  readonly matrix = new THREE.Matrix4();
  readonly paint = new Float32Array(12);
  /** Which cut, how flat a hat presses it, how bare the crown and which side is shorn; the hairline; how thick the painted hair is. */
  readonly hair = new Float32Array(12);
  /** From the face's own frame to the body's. */
  readonly fit = new THREE.Matrix4();
  /**
   * Its own shape on top of the numbers: how far each point of {@link livelyFacePoints} is moved, metres, then how the
   * normals of the face change. Drawn by `LivelyFaces` made with `shaped`. Set a new array to change it.
   */
  own: Float32Array | null = null;

  constructor(look: FaceLook, dims?: HumanoidDims) {
    this.setLook(look);
    if (dims) this.setHead(dims);
  }

  setLook(look: FaceLook): void {
    const c = paintC;
    c.set(look.skin).toArray(this.paint, 0);
    this.paint[3] = look.stubble ?? 0;
    c.set(look.hair).toArray(this.paint, 4);
    this.paint[7] = look.brows ?? 1;
    c.set(look.eyes ?? 0x5a3a22).toArray(this.paint, 8);
    this.paint[11] = look.lipColour ?? 0.35;
    this.lids = look.lids ?? 0;
    this.lashes = look.lashes ?? 0;
    this.setHair(look.hairStyle ?? null);
    for (const s of OWN) this.set(s, look[s] ?? 0);
  }

  /** Null: the scalp isn't painted either, for a body that brings its own hair. */
  setHair(style: HairStyle | null, underHat = 0): void {
    const cut = style && hairCut(style), h = this.hair;
    h.fill(0);
    if (!cut) return;
    h.set([HAIR_STYLES.indexOf(style), underHat, cut.paint[1], cut.paint[2], ...cut.line, cut.paint[0]]);
  }

  set(shape: FaceShape, amount: number): void {
    this.shapes[FACE_SHAPES.indexOf(shape)] = amount;
  }

  /** The body whose head this is: the face is made to its size. */
  setHead(dims: HumanoidDims): void {
    const h = humanoidHead(dims);
    this.fit.makeScale(h.ax / FACE_HEAD.ax, h.ay / FACE_HEAD.ay, h.az / FACE_HEAD.az).setPosition(h.c);
  }

  /** Put it where the head is: `bone` is the head's matrix, `bindInverse` its rest inverted (both as a skin has them). */
  place(bone: THREE.Matrix4, bindInverse: THREE.Matrix4): void {
    this.matrix.multiplyMatrices(bone, bindInverse).multiply(this.fit);
  }
}

/** Texels of one head's row: its matrix (3), paint (3), look and flash (1), shapes, and whether it is new there. */
const PAINT = 3, LOOK = 6, SHAPES = 7, HAIR = SHAPES + Math.ceil(FACE_SHAPES.length / 4), FRESH = HAIR + 2, ROW = HAIR + 3;
const PER_LINE = 64, STEP = FACE_SHAPES.length * 2;

const HAIR_LINES = Math.ceil(HAIR_COUNT / PER_LINE);

interface Shared { geometry: THREE.BufferGeometry; count: number; shapes: THREE.DataTexture; hair: THREE.DataTexture; tables: readonly Float32Array[]; index: Uint32Array }
let shared: Shared | null = null;
function sharedFace(): Shared {
  if (shared) return shared;
  const { geometry, count, shapes } = faceGeometry(), lines = Math.ceil(count / PER_LINE), data = new Float32Array(PER_LINE * STEP * lines * 4);
  for (let s = 0; s < FACE_SHAPES.length; s++) for (let i = 0; i < count; i++) {
    const from = (s * count + i) * 6, to = (Math.floor(i / PER_LINE) * PER_LINE * STEP + (i % PER_LINE) * STEP + s * 2) * 4;
    for (let c = 0; c < 3; c++) {
      data[to + c] = shapes[from + c];
      data[to + 4 + c] = shapes[from + 3 + c];
    }
  }
  const tex = new THREE.DataTexture(data, PER_LINE * STEP, lines, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  // The hair hangs on the same geometry: places of the first cut, which the shader changes for those of the cut worn.
  const index = hairIndex(), tables = hairTables(index), cuts = new Float32Array(PER_LINE * 3 * HAIR_LINES * tables.length * 4);
  tables.forEach((t, i) => cuts.set(t, i * PER_LINE * 3 * HAIR_LINES * 4));
  const hair = new THREE.DataTexture(cuts, PER_LINE * 3, HAIR_LINES * tables.length, THREE.RGBAFormat, THREE.FloatType);
  hair.minFilter = hair.magFilter = THREE.NearestFilter;
  hair.generateMipmaps = false;
  hair.needsUpdate = true;
  const grow = (name: string, size: number, more: (i: number) => readonly number[]): void => {
    const was = geometry.getAttribute(name).array, out = new Float32Array((count + HAIR_COUNT) * size);
    out.set(was);
    for (let i = 0; i < HAIR_COUNT; i++) out.set(more(i), (count + i) * size);
    geometry.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  grow('position', 3, (i) => Array.from(tables[0].subarray(i * 12, i * 12 + 3)));
  grow('normal', 3, (i) => Array.from(tables[0].subarray(i * 12 + 4, i * 12 + 7)));
  grow('aAt', 2, () => [0, 0]);
  grow('aPart', 2, () => [FACE_PART.HAIR, 1]);
  const own = Uint32Array.from(geometry.index!.array);
  geometry.setIndex([...own, ...index.map((i) => i + count)]);
  return (shared = { geometry, count, shapes: tex, hair, tables, index: own });
}

/** What {@link LivelyFace.own} moves: the face at rest and, after its `count` points, the hair of a cut. Metres, in the face's own frame. */
export interface LivelyFacePoints {
  readonly count: number;
  /** x y z of the face's points, then of the hair's. */
  readonly points: Float32Array;
  readonly normals: Float32Array;
  /** Of each point of the face: {@link FACE_PART} and shade. */
  readonly part: ArrayLike<number>;
  /** The face's triangles. */
  readonly index: Uint32Array;
}
export function livelyFacePoints(style: HairStyle | null = null): LivelyFacePoints {
  const { geometry, count, tables, index } = sharedFace(), points = Float32Array.from(geometry.getAttribute('position').array), cut = tables[Math.max(0, HAIR_STYLES.indexOf(style ?? 'none') - 1)];
  for (let i = 0; i < HAIR_COUNT; i++) for (let c = 0; c < 3; c++) points[(count + i) * 3 + c] = cut[i * 12 + c];
  return { count, points, normals: Float32Array.from(geometry.getAttribute('normal').array).subarray(0, count * 3), part: geometry.getAttribute('aPart').array, index };
}
/** Lines and width of one head's own shape in its texture. */
const OWN_WIDE = 1024;

type Built = THREE.MeshStandardNodeMaterial & { faceNormal: N; facePrevious: N };
/** The normals of a face are the shapes' too, and so is where it was a frame ago. */
const withNormals = <T extends new (...args: N[]) => THREE.NodeMaterial>(Base: T): N => class extends Base {
  faceNormal: N = null;
  facePrevious: N = null;
  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    const p = super.setupPosition(builder);
    if (this.faceNormal) normalLocal.assign(this.faceNormal);
    if (this.facePrevious && (builder as N).needsPreviousData()) positionPrevious.assign(this.facePrevious);
    return p;
  }
}

/** 1 below `low`, 0 above `high`: a smoothstep whose edges are the wrong way round means nothing in WGSL. */
const fall = (high: N, low: N, v: N): N => float(1).sub(smoothstep(low, high, v));

function faceNodes(rows: N, shapes: N, cuts: N, count: number, owns: N = null, lines = 0): { position: N; previous: N; normal: N; color: N; roughness: N; emissive: N; rim: N } {
  const row = int(instanceIndex), texel = (i: number): N => rows.load(ivec2(int(i), row));
  const at0 = ivec2(int(vertexIndex).mod(int(PER_LINE)).mul(int(STEP)), int(vertexIndex).div(int(PER_LINE)));
  // Most of a face's numbers are 0 most of the time: those cost no more than a look.
  const add = (to: N, normals: 0 | 1): void => {
    for (let k = 0; k < FACE_SHAPES.length; k += 4) {
      const four: N = texel(SHAPES + k / 4).toVar();
      for (let c = 0; c < 4; c++) {
        const much: N = [four.x, four.y, four.z, four.w][c];
        If(abs(much).greaterThan(0.002), () => { to.addAssign(shapes.load(at0.add(ivec2((k + c) * 2 + normals, 0))).xyz.mul(much)); });
      }
    }
  };
  const isHair = int(vertexIndex).greaterThanEqual(int(count)), strand: N = select(isHair, int(vertexIndex).sub(int(count)), int(0)), worn: N = texel(HAIR);
  const cutAt = ivec2(strand.mod(int(PER_LINE)).mul(int(3)), strand.div(int(PER_LINE)).add(int(max(worn.x.sub(0.5), 0)).mul(int(HAIR_LINES)))), cut = (i: number): N => cuts.load(cutAt.add(ivec2(i, 0)));
  const mineAt = (from: N): N => { const i: N = from; return ivec2(i.mod(int(OWN_WIDE)), i.div(int(OWN_WIDE)).add(int(texel(FRESH).z.add(0.5)).sub(1).mul(int(lines)))); }, shaped: N = owns && texel(FRESH).z.greaterThan(0.5);
  const moved: N = Fn(() => {
    const p: N = positionGeometry.toVar();
    If(isHair, () => {
      const q: N = cut(0).xyz.toVar();
      // Under a hat it lies flat on the skull, down to where the hat ends.
      const out = length(q.div(vec3(FACE_HEAD.ax, FACE_HEAD.ay, FACE_HEAD.az * 1.03))), flat = worn.y.mul(smoothstep(-0.016, 0.014, q.y));
      // (Pressed to a fifth, so that what lay on top stays on top.)
      q.mulAssign(mix(1, min(float(1), out.sub(1).max(0).mul(0.18).add(1.012).div(out)), flat));
      p.assign(select(worn.x.lessThan(0.5), vec3(0), q));
    }).Else(() => add(p, 0));
    if (owns) If(shaped, () => { p.addAssign(owns.load(mineAt(int(vertexIndex))).xyz); });
    return p;
  })();
  const turned: N = Fn(() => {
    const n: N = normalGeometry.toVar();
    If(isHair, () => { n.assign(cut(1).xyz); }).Else(() => {
      add(n, 1);
      if (owns) If(shaped, () => { n.addAssign(owns.load(mineAt(int(vertexIndex).add(int(count + HAIR_COUNT)))).xyz); });
    });
    return normalize(n);
  })();
  const m0 = texel(0), m1 = texel(1), m2 = texel(2), v4 = vec4(moved, 1);
  const position = vec3(dot(m0, v4), dot(m1, v4), dot(m2, v4)), normal = normalize(vec3(dot(m0.xyz, turned), dot(m1.xyz, turned), dot(m2.xyz, turned)));
  // three has put the still face where this row was a frame ago: what the shapes add goes on top. A head that is new in
  // its row was somebody else's place then, so it counts as standing still.
  const g4 = vec4(positionGeometry, 1), still = vec3(dot(m0, g4), dot(m1, g4), dot(m2, g4));
  const previous = select(texel(FRESH).x.greaterThan(0.5), positionLocal, positionPrevious.add(positionLocal).sub(still));

  // ---- Paint, by the spot on the still face, so it moves with the skin.
  // (What a head has once is read again for each pixel by its row: there is room for 16 values between the stages, and a
  // game's shadows and fog need some.)
  const atPart: N = varying(vec4(attribute('aAt', 'vec2'), attribute('aPart', 'vec2'))), at = atPart.xy, part = atPart.zw;
  const mine: N = varying(float(row)), own = (i: number): N => rows.load(ivec2(int(i), int(mine.add(0.5))));
  const skinIn: N = own(PAINT).toVar(), hairIn: N = own(PAINT + 1).toVar(), eyeIn: N = own(PAINT + 2).toVar(), gaze: N = own(LOOK).toVar();
  const is = (k: number): N => fall(0.5, 0.4, abs(part.x.sub(k)));
  const x = at.x, y = at.y, shade = part.y;
  const spot: N = varying(vec3(select(isHair, moved, positionGeometry)).mul(1000));
  // The back of the head has the same spots as the front: nothing of a face is painted there.
  const u = abs(x).add(fall(8, -8, spot.z).mul(is(FACE_PART.SKIN)).mul(400));
  const bell = (dx: N, dy: N, sx: number, sy: number): N => exp(float(dx).div(sx).pow2().add(float(dy).div(sy).pow2()).mul(-0.5));
  const skin = skinIn.rgb;
  // Lips: a bow above, a bowl below.
  const m = u.div(FACE_AT.mouth.half), wide = max(float(1).sub(m.mul(m)), 0), dy = y.sub(FACE_AT.mouth.y);
  const top = sqrt(wide).mul(5.4).add(bell(u.sub(6), 0, 4.5, 1).mul(1.7)).sub(bell(u, 0, 2.4, 1).mul(0.6)), low = sqrt(wide).mul(8.6);
  const lip = fall(top.add(0.5), top.sub(0.7), dy).mul(smoothstep(low.negate().sub(0.6), low.negate().add(1), dy)).mul(fall(1.02, 0.95, m));
  // (Each pixel works out only what it shows: the noise in here is most of what a face costs.)
  const skinColour = (): N => {
    const grain: N = mx_noise_float(vec3(at.mul(0.16), 3));

    // Blood nearer the surface on cheeks, nose, ears and round the eyes.
    const warm = bell(u.sub(38), y.add(20), 15, 12).mul(0.55).add(bell(u, y.add(27), 11, 7).mul(0.5)).add(is(FACE_PART.EAR).mul(0.6)).add(bell(u.sub(31), y.sub(13), 17, 9).mul(0.3)).clamp(0, 1);
    const face: N = skin.mul(mix(vec3(1), vec3(1.08, 0.83, 0.78), warm)).mul(grain.mul(0.035).add(1)).toVar();
    // Stubble.
    const beard = fall(-34, -56, y).mul(fall(92, 60, u)).mul(smoothstep(-122, -96, y)).mul(float(1).sub(bell(u, y.add(48), 5, 4).mul(0.3)));
    If(beard.mul(skinIn.a).greaterThan(0.004), () => { face.assign(mix(face, mix(hairIn.rgb, skin, 0.45), beard.mul(skinIn.a).mul(mx_noise_float(vec3(at.mul(1.3), 9)).mul(0.25).add(0.6)))); });
    const lipColour = mix(skin.mul(vec3(0.93, 0.62, 0.58)), vec3(0.5, 0.075, 0.085).mul(skin.g.add(0.5)), eyeIn.a.sub(0.35).max(0).mul(1.3));
    face.assign(mix(face, lipColour.mul(select(dy.greaterThan(0), 0.84, 1)), lip.mul(eyeIn.a.mul(0.6).add(0.45).min(1))));
    // (A mouth at rest isn't pressed shut: on a head of its own the line between the lips is softer, and the lips have more color.)
    if (owns) face.assign(mix(face, mix(skin.mul(vec3(1.02, 0.6, 0.56)), vec3(0.62, 0.13, 0.13).mul(skin.g.mul(1.5).add(0.24)), eyeIn.a.sub(0.45).max(0).mul(2.6).min(1)).mul(select(dy.greaterThan(0), 0.86, 1)), lip.mul(eyeIn.a.sub(0.2).max(0).mul(0.9).add(0.22).min(0.7))));
    face.assign(face.mul(float(1).sub(fall(1.3, 0, abs(dy)).mul(fall(1.1, 0.98, m)).mul(owns ? 0.34 : 0.5))));
    // Nostrils and the crease over the lid.
    face.assign(face.mul(float(1).sub(fall(1.15, 0.6, length(vec2(u.sub(6.6).div(3.6), y.add(36.4).div(2.2)))).mul(0.8))));
    const e = u.sub(FACE_AT.eye.x).div(FACE_AT.eye.half);
    face.assign(face.mul(float(1).sub(bell(y.sub(float(17.6).sub(e.mul(e).mul(1.4))), 0, 0.7, 1).mul(fall(1.15, 0.8, abs(e))).mul(0.34))));
    // Lashes seen from the front: a dark line on the edge of the upper lid, stronger toward the outer corner.
    if (owns) face.assign(face.mul(float(1).sub(bell(y.sub(float(15.6).sub(e.mul(e).mul(0.5))), 0, 0.8, 1).mul(fall(1.2, 0.95, abs(e))).mul(smoothstep(-1.1, 0.6, e).mul(0.5).add(0.4)).mul(own(FRESH).w).mul(0.85))));
    // Brows: strokes that lean outward, thin at the ends.
    If(abs(y.sub(34)).lessThan(16).and(u.lessThan(56)), () => {
      const b = u.sub(30).div(21), bow = b.sub(0.3), middle = float(37.8).sub(bow.mul(bow).mul(select(bow.greaterThan(0), 9, 1)));
      const thick = hairIn.a.mul(3.1).mul(fall(1.04, 0.05, b)).mul(smoothstep(-1.15, -0.6, b)), stroke = mx_noise_float(vec3(u.mul(1.9).sub(y.mul(1.05)), y.mul(0.2), 5));
      const brow = fall(thick.add(0.9), thick.sub(1.1), abs(y.sub(middle)).add(stroke.mul(1.1))).mul(smoothstep(0.1, 1, thick)).mul(stroke.mul(0.28).add(0.86));
      face.assign(mix(face, hairIn.rgb.mul(0.62).add(skin.mul(0.03)), brow.mul(0.88)));
    });
    // Hair on the scalp: roots that thin out toward a hairline of strokes, so that the locks do not end in an edge.
    const lineIn: N = own(HAIR + 1), wornIn: N = own(HAIR), dense = own(FRESH).y;
    const round2 = abs(x).atan(spot.z.add(4)).mul(180 / Math.PI), high = spot.y.div(FACE_HEAD.ay * 1000);
    const line = mix(mix(lineIn.x, lineIn.y, smoothstep(0, 48, round2)), mix(lineIn.z, lineIn.w, smoothstep(84, 180, round2)), smoothstep(48, 84, round2));
    If(dense.greaterThan(0).and(high.sub(line).greaterThan(-0.13)), () => {
      const roots = mx_noise_float(vec3(round2.mul(0.55), high.mul(3), 11)).mul(0.055).add(mx_noise_float(vec3(spot.mul(0.9))).mul(0.03)), over = high.sub(line).add(roots);
      const shorn = wornIn.w.mul(smoothstep(8, 20, x)).mul(0.32), bald = wornIn.z.mul(smoothstep(0.5, 0.74, high.add(roots)));
      const scalp = smoothstep(-0.035, 0.085, over).mul(dense.sub(shorn)).mul(float(1).sub(bald)).mul(is(FACE_PART.SKIN)).clamp(0, 1);
      face.assign(mix(face, hairIn.rgb.mul(mx_noise_float(vec3(spot.mul(1.1))).mul(0.3).add(0.72)).add(skin.mul(0.04)), scalp));
    });
    face.assign(face.mul(mix(vec3(1), vec3(0.93, 0.66, 0.6), float(1).sub(shade).mul(1.1).clamp(0, 1))).mul(mix(1, shade, 0.62)));
    return face;
  };

  // Eyes: the ball's own direction against where it looks.
  const eyeColour = (): N => {
    const d2: N = vec2(u.sub(FACE_AT.eye.x).mul(select(x.lessThan(0), -1, 1)), y.sub(FACE_AT.eye.y)).div(FACE_AT.eye.ball), dir = vec3(d2, sqrt(max(float(1).sub(dot(d2, d2)), 0.0001)));
    const turn: N = gaze.x.sub(select(x.lessThan(0), gaze.w.negate(), gaze.w)), ahead: N = vec3(turn.sin().mul(gaze.y.cos()), gaze.y.sin(), turn.cos().mul(gaze.y.cos())), off = acos(clamp(dot(dir, ahead), -1, 1)), iris = off.div(0.415);
    const round: N = normalize(dir.xy.sub(ahead.xy).add(1e-5)), rays = mx_noise_float(vec3(round.mul(4.3).add(0.41), 2.5)).mul(0.2).add(1);
    const inIris = mix(eyeIn.rgb.mul(1.5), eyeIn.rgb.mul(0.7), smoothstep(0.35, 0.95, iris)).mul(rays).mul(mix(1, 0.3, smoothstep(0.78, 1, iris)));
    const white = mix(vec3(0.8, 0.765, 0.73), vec3(0.72, 0.5, 0.45), smoothstep(0.55, 0.98, abs(d2.x)).mul(0.7));
    const lidShadow = mix(0.42, 1, fall(7.6, 1.5, y.sub(FACE_AT.eye.y)));
    const eye = mix(inIris.mul(smoothstep(0.4, 0.46, iris)), white, smoothstep(0.95, 1.04, iris)).mul(lidShadow);
    return eye;
  };

  const teeth = vec3(0.78, 0.74, 0.66).mul(mix(0.55, 1, smoothstep(0, 0.12, abs(sin(x.mul(0.42)))))).mul(shade).mul(mix(0.35, 1, fall(20, 8, u)));
  const inside = vec3(0.2, 0.035, 0.035).mul(shade);
  const rim = skin.mul(vec3(1.0, 0.68, 0.62)), lash = mix(hairIn.rgb.mul(0.2), vec3(0.012), 0.5);
  const eyeK = is(FACE_PART.EYE), teethK = is(FACE_PART.TEETH), insideK = is(FACE_PART.MOUTH);
  // Hair: fine lines along the lock, darker at the root, and a soft streak of sky across it.
  const lockA: N = varying(vec3(cut(0).w, cut(1).w, cut(2).w)), runs: N = varying(cut(2).xyz), hairK = is(FACE_PART.HAIR);
  const hairColour = (): N => {
    const run3 = normalize(runs), fine: N = mx_noise_float(vec3(lockA.y.mul(0.8), dot(spot, run3).mul(0.02), lockA.z.mul(40)));
    const inWorld = normalize(modelWorldMatrix.mul(vec4(dot(own(0).xyz, run3), dot(own(1).xyz, run3), dot(own(2).xyz, run3), 0)).xyz), halfway = normalize(cameraPosition.sub(positionWorld).normalize().add(vec3(0.25, 0.9, 0.2)));
    const cross1 = dot(inWorld, halfway).add(fine.mul(0.16)).add(lockA.z.sub(0.5).mul(0.18));
    const streak = pow(max(float(1).sub(cross1.mul(cross1)), 0), 14).mul(0.55);
    return hairIn.rgb.mul(lockA.x).mul(fine.mul(0.32).add(1)).mul(streak.add(1)).add(hairIn.rgb.add(0.045).mul(streak).mul(0.16));
  };
  const color: N = Fn(() => {
    // (Read before any branch: what a branch reads first, the next one doesn't have.)
    for (const n of [skinIn, hairIn, eyeIn, gaze]) n.toStack();
    const c: N = vec3(0).toVar();
    If(hairK.greaterThan(0.5), () => { c.assign(hairColour()); })
      .ElseIf(eyeK.greaterThan(0.5), () => { c.assign(eyeColour()); })
      .ElseIf(is(FACE_PART.SKIN).add(is(FACE_PART.EAR)).greaterThan(0.5), () => { c.assign(skinColour()); })
      .Else(() => { c.assign(mix(mix(mix(teeth, inside, insideK), lash, is(FACE_PART.LASH)), rim, is(FACE_PART.RIM))); });
    return c;
  })();

  const roughness = mix(mix(mix(0.66, 0.42, lip), 0.09, eyeK), 0.35, teethK);
  // The sky in a wet eye, wherever the light is.
  const up = cameraViewMatrix.transformDirection(vec3(0, 1, 0)), bounce = reflect(positionViewDirection.negate(), normalView);
  const glint = smoothstep(0.972, 0.985, dot(bounce, normalize(up.mul(0.62).add(vec3(-0.34, 0, 0.72))))).mul(eyeK).mul(uGlint).mul(float(1).sub(characterSharedUniforms.uNight));
  const worldNormal = varying(normalize(modelWorldMatrix.mul(vec4(normal, 0)).xyz));
  const skinMask = float(1).sub(eyeK).sub(teethK).sub(insideK).sub(is(FACE_PART.LASH)).sub(hairK).max(0);
  // Optional millimeter-parameterized subsurface scattering (default `uFaceSssMode = 0` -> off!).
  // Keep N, V, and L consistently in view space so shadow terminator & ear glow stay symmetric!
  const lView = normalize(cameraViewMatrix.transformDirection(normalize(uFaceSssLight)));
  const nView = normalize(normalView);
  const vView = normalize(positionViewDirection);
  const ndl = dot(nView, lView);
  const ndv = clamp(dot(nView, vView), 0.0, 1.0);
  const mfpW = clamp(uFaceSssMfpMm.div(16.0), vec3(0.0), vec3(1.5));
  const wrapBand = clamp(clamp(ndl.add(0.42).div(1.42), 0.0, 1.0).sub(max(ndl, 0.0)), 0.0, 1.0);
  const wrapSss = mfpW.mul(wrapBand).mul(0.28);
  const curv = clamp(is(FACE_PART.EAR).mul(0.45).add(0.32).add(bell(u, y.add(27), 12, 8).mul(0.28)), 0.14, 0.92);
  const lutCol = texture(getPreIntegratedSssLut(), vec2(clamp(ndl.mul(0.5).add(0.5), 0.01, 0.99), curv)).rgb.div(2.4);
  const earNoseThin = clamp(is(FACE_PART.EAR).mul(0.85).add(bell(u, y.add(27), 13, 9).mul(0.42)).add(float(1).sub(shade).mul(0.10)), 0.04, 1.0);
  const backDot = pow(max(dot(vView, lView.negate()), float(0.0001)), 2.6);
  const lutSss = lutCol.mul(mfpW).mul(0.58).add(mfpW.mul(earNoseThin).mul(backDot.mul(0.75).add(pow(max(float(1).sub(ndv), float(0.0001)), 2.8).mul(0.12))));
  const faceSss = select(uFaceSssMode.lessThan(0.5), vec3(0.0), select(uFaceSssMode.lessThan(1.5), wrapSss, lutSss));
  const sssEmissive = clamp(faceSss.mul(uFaceSssStrength).mul(skinMask), vec3(0.0), vec3(0.45)).mul(float(1).sub(characterSharedUniforms.uNight.mul(0.75)));
  const emissive = vec3(gaze.z).add(glint).add(sssEmissive);
  return { position, previous, normal, color, roughness, emissive, rim: crowdRim(worldNormal).mul(mix(1, 0.3, hairK)).mul(float(1).sub(eyeK).sub(teethK).sub(insideK).max(0)) };
}

/** How bright the sky's reflection in the eyes is by day; the crowd's `setLighting` takes it away at night. */
export const uGlint: N = uniform(0.9);
/** Live SSS controls for all `LivelyFaces` (0=off [default], 1=wrap, 2=pre-integrated Burley LUT). */
export const uFaceSssMode: N = uniform(0);
export const uFaceSssStrength: N = uniform(1.0);
export const uFaceSssMfpMm: N = uniform(new THREE.Vector3(12.0, 4.0, 2.2));
export const uFaceSssLight = uniform(new THREE.Vector3(0.45, 0.55, 0.70).normalize());

/** Configure subsurface scattering for all lively faces (zero shader recompile!). */
export function setFaceSss(mode: 'off' | 'wrap' | 'lut', opts: { strength?: number; mfpMm?: readonly [number, number, number]; lightDir?: THREE.Vector3 } = {}): void {
  uFaceSssMode.value = mode === 'off' ? 0 : mode === 'wrap' ? 1 : 2;
  if (opts.strength !== undefined) uFaceSssStrength.value = opts.strength;
  if (opts.mfpMm) uFaceSssMfpMm.value.set(opts.mfpMm[0], opts.mfpMm[1], opts.mfpMm[2]);
  if (opts.lightDir) uFaceSssLight.value.copy(opts.lightDir).normalize();
}

/** Every lively face of a game: add `mesh` to the scene once, `update()` after the heads have their places. */
export class LivelyFaces {
  readonly mesh: THREE.InstancedMesh;
  readonly faces: LivelyFace[] = [];
  /** Whose each row was in the last frame. */
  private readonly rows: LivelyFace[] = [];
  private readonly data: Float32Array;
  private readonly table: THREE.DataTexture;
  /** Whose own shape each place holds. */
  private readonly owns: (Float32Array | null)[] = [];
  private readonly ownTable: THREE.DataTexture | null = null;

  /**
   * `like`: shaded as a `CharacterBatch` is (the default), or as a body with a standard material. `shaped`: heads may have
   * a shape of their own ({@link LivelyFace.own}), for 0.1 MB a head.
   */
  constructor(readonly capacity = 8, like: 'crowd' | 'standard' = 'crowd', shaped = false) {
    const { geometry, shapes, hair, count } = sharedFace(), lines = Math.ceil((count * 2 + HAIR_COUNT) / OWN_WIDE);
    if (shaped) {
      this.ownTable = new THREE.DataTexture(new Uint16Array(OWN_WIDE * lines * capacity * 4), OWN_WIDE, lines * capacity, THREE.RGBAFormat, THREE.HalfFloatType);
      this.ownTable.minFilter = this.ownTable.magFilter = THREE.NearestFilter;
      this.ownTable.generateMipmaps = false;
      this.ownTable.needsUpdate = true;
    }
    this.data = new Float32Array(ROW * capacity * 4);
    this.table = new THREE.DataTexture(this.data, ROW, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.table.minFilter = this.table.magFilter = THREE.NearestFilter;
    this.table.generateMipmaps = false;
    this.table.needsUpdate = true;
    const nodes = faceNodes(texture(this.table), texture(shapes), texture(hair), count, this.ownTable && texture(this.ownTable), lines), material: Built = new (withNormals<N>(like === 'crowd' ? THREE.MeshLambertNodeMaterial : THREE.MeshStandardNodeMaterial))();
    material.name = 'lively-faces';
    material.positionNode = nodes.position;
    material.faceNormal = nodes.normal;
    material.facePrevious = nodes.previous;
    material.colorNode = vec4(nodes.color, 1);
    if (like === 'standard') material.roughnessNode = nodes.roughness;
    material.emissiveNode = like === 'crowd' ? nodes.emissive.add(nodes.rim) : nodes.emissive;
    material.side = THREE.DoubleSide;
    setShadowCut(material, NO_CUT);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = 'lively-faces';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  add(face: LivelyFace): LivelyFace {
    if (this.faces.length >= this.capacity) throw new Error(`LivelyFaces: room for ${this.capacity} faces`);
    this.faces.push(face);
    return face;
  }

  remove(face: LivelyFace): void {
    const i = this.faces.indexOf(face);
    if (i >= 0) this.faces.splice(i, 1);
  }

  update(): void {
    let row = 0;
    for (const f of this.faces) {
      if (!f.visible) continue;
      const m = f.matrix.elements, o = row * ROW * 4, d = this.data;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) d[o + r * 4 + c] = m[c * 4 + r];
      d.set(f.paint, o + PAINT * 4);
      d[o + LOOK * 4] = f.lookX;
      d[o + LOOK * 4 + 1] = f.lookY;
      d[o + LOOK * 4 + 2] = f.flash;
      d[o + LOOK * 4 + 3] = f.cross;
      d.set(f.shapes, o + SHAPES * 4);
      d.set(f.hair, o + HAIR * 4);
      d[o + FRESH * 4 + 1] = f.hair[8];
      d[o + FRESH * 4 + 2] = this.shapeOf(f);
      d[o + FRESH * 4 + 3] = f.lashes;
      d[o + FRESH * 4] = f.fresh || this.rows[row] !== f ? 1 : 0;
      f.fresh = false;
      this.rows[row] = f;
      this.mesh.setMatrixAt(row++, f.matrix);
    }
    this.rows.length = row;
    this.mesh.count = row;
    this.mesh.visible = row > 0;
    if (!row) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.table.needsUpdate = true;
  }

  /** Where a head's own shape lies, from 1; 0: it has none. */
  private shapeOf(f: LivelyFace): number {
    const own = f.own, t = this.ownTable;
    if (!own || !t) return 0;
    const has = this.owns.indexOf(own);
    if (has >= 0) return has + 1;
    let at = 0;
    while (at < this.capacity && this.owns[at] && this.faces.some((g) => g.own === this.owns[at])) at++;
    this.owns[at] = own;
    const from = at * (t.image.data!.length / this.capacity), to = t.image.data as Uint16Array;
    for (let i = 0; i < own.length / 3; i++) for (let c = 0; c < 3; c++) to[from + i * 4 + c] = THREE.DataUtils.toHalfFloat(own[i * 3 + c]);
    t.needsUpdate = true;
    return at + 1;
  }

  dispose(): void {
    this.ownTable?.dispose();
    this.mesh.removeFromParent();
    (this.mesh.material as THREE.Material).dispose();
    this.table.dispose();
    this.mesh.dispose();
    this.faces.length = this.rows.length = 0;
  }
}
