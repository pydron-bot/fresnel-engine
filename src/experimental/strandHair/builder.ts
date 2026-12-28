/**
 * Job 162 — GPU-driven follower-strand / ribbon / lock mesh builder + `FurLightingModel` hair shader
 * (`src/experimental/strandHair/`).
 *
 * ALL 2,000 follower strand vertices (positions, tangents, normals, true 3D helical curls, and
 * wetness clumping) are computed **purely on the GPU in a TSL vertex shader** reading a tiny
 * `128 × 8` `FloatType` `DataTexture` (16 KB uploaded once per frame, `< 0.05 ms` CPU!).
 */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, FloatType, Mesh,
  NearestFilter, NodeMaterial, RGBAFormat, Vector3, type LightingModel,
} from 'three/webgpu';
import {
  attribute, cos, cross, float, floor, fract, length, max, min, mix, modelViewMatrix,
  normalize, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { FurLightingModel, type StrandSpot } from '../fur/light';
import { HAIR_PALETTES, type HairColorKind, type HairLod } from './types';
import type { StrandHairSim } from './sim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

class HairMaterial extends NodeMaterial {
  constructor(name: string, private readonly spot: () => StrandSpot) {
    super();
    this.name = name;
    this.lights = true;
    this.side = DoubleSide;
  }
  override setupLightingModel(): LightingModel {
    return new FurLightingModel(this.spot);
  }
}

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class StrandHairMesh {
  readonly mesh: Mesh;
  readonly material: NodeMaterial;
  readonly uWet = uniform(0.0);
  readonly uRootCol = uniform(new Color(0x22150e));
  readonly uTipCol = uniform(new Color(0x4c2f1d));
  readonly uShine = uniform(1.05);
  readonly uGlow = uniform(0.65);
  readonly uHeadCenter = uniform(new Vector3(0, 1.5, 0));

  private readonly lod: HairLod;
  private readonly count: number;
  private readonly segs: number;
  private readonly guideSegs: number;
  private readonly guideCount: number;
  private readonly guideData: Float32Array;
  private readonly guideTex: DataTexture;
  private readonly geo: BufferGeometry;

  constructor(sim: StrandHairSim, lod: HairLod, color: HairColorKind = 'dark_brown', seed = 77) {
    this.lod = lod;
    this.guideSegs = sim.segments;
    this.guideCount = sim.guideCount;
    // Higher segment count for strands so GPU helical coils curl smoothly in 3D!
    this.segs = lod === 'strands' ? 12 : lod === 'ribbons' ? 8 : 6;
    this.count = lod === 'strands' ? 2000 : lod === 'ribbons' ? 240 : 64;

    // Tiny `guideSegs × guideCount` RGBA32F texture (`8 × 128 × 16 B = 16 KB`!).
    this.guideData = new Float32Array(this.guideSegs * this.guideCount * 4);
    this.guideTex = new DataTexture(this.guideData, this.guideSegs, this.guideCount, RGBAFormat, FloatType);
    this.guideTex.minFilter = NearestFilter;
    this.guideTex.magFilter = NearestFilter;
    this.guideTex.generateMipmaps = false;

    const rng = seededRng(seed + lod.length * 197);
    const G = this.guideCount;
    // Pair each guide with its nearest same-side scalp neighbor (zero bridging across the face!).
    const nearestGuide = new Int32Array(G);
    for (let a = 0; a < G; a++) {
      const pa = sim.guides[a].root.pos;
      let best = a, bestD = 0.0040;
      for (let b = 0; b < G; b++) {
        if (b === a) continue;
        const pb = sim.guides[b].root.pos;
        if ((pa[0] >= 0) !== (pb[0] >= 0)) continue;
        const d = (pb[0] - pa[0]) ** 2 + (pb[1] - pa[1]) ** 2 + (pb[2] - pa[2]) ** 2;
        if (d < bestD) { bestD = d; best = b; }
      }
      nearestGuide[a] = best;
    }

    const vertsPerStrand = this.segs * 2;
    const totalV = this.count * vertsPerStrand;
    const totalIdx = this.count * (this.segs - 1) * 6;
    const positions = new Float32Array(totalV * 3);
    const normals = new Float32Array(totalV * 3);
    const aBind = new Float32Array(totalV * 4);
    const aOff = new Float32Array(totalV * 4);
    const aMeta = new Float32Array(totalV * 4);
    const indices = new Uint32Array(totalIdx);

    let ii = 0;
    for (let i = 0; i < this.count; i++) {
      const g0 = Math.floor(rng() * G);
      const g1 = nearestGuide[g0];
      const w1 = rng() * 0.62;
      const gMeta = sim.guides[g0];
      const spread = lod === 'strands' ? 0.014 : lod === 'ribbons' ? 0.009 : 0.006;
      const width = lod === 'strands' ? (0.0036 + rng() * 0.0024)
        : lod === 'ribbons' ? (0.009 + rng() * 0.004)
          : (0.024 + rng() * 0.008);
      const ox = (rng() * 2 - 1) * spread;
      const oy = (rng() * 2 - 1) * spread * 0.5;
      const oz = (rng() * 2 - 1) * spread;
      const curlAmp = gMeta.curlAmp;
      const curlPhase = gMeta.curlPhase + rng() * 1.4;
      const shade = 0.72 + rng() * 0.42;
      const g0v = (g0 + 0.5) / G;
      const g1v = (g1 + 0.5) / G;

      const vBase = i * vertsPerStrand;
      for (let s = 0; s < this.segs; s++) {
        const t = s / (this.segs - 1);
        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
          const vi = vBase + s * 2 + sideIdx;
          const v3 = vi * 3;
          const v4 = vi * 4;
          positions[v3 + 1] = 1.5; // safe bounding seed
          normals[v3 + 2] = 1.0;
          aBind[v4] = g0v; aBind[v4 + 1] = g1v; aBind[v4 + 2] = w1; aBind[v4 + 3] = curlAmp;
          aOff[v4] = ox; aOff[v4 + 1] = oy; aOff[v4 + 2] = oz; aOff[v4 + 3] = width;
          aMeta[v4] = t; aMeta[v4 + 1] = sideIdx === 0 ? -1 : 1; aMeta[v4 + 2] = curlPhase; aMeta[v4 + 3] = shade;
        }
        if (s < this.segs - 1) {
          const a = vBase + s * 2;
          indices[ii++] = a; indices[ii++] = a + 1; indices[ii++] = a + 2;
          indices[ii++] = a + 1; indices[ii++] = a + 3; indices[ii++] = a + 2;
        }
      }
    }

    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(positions, 3));
    this.geo.setAttribute('normal', new BufferAttribute(normals, 3));
    this.geo.setAttribute('aBind', new BufferAttribute(aBind, 4));
    this.geo.setAttribute('aOff', new BufferAttribute(aOff, 4));
    this.geo.setAttribute('aMeta', new BufferAttribute(aMeta, 4));
    this.geo.setIndex(new BufferAttribute(indices, 1));

    // GPU vertex shader: fetch simulated guide texture, interpolate, coil helical curls & expand ribbon!
    const bindAttr: N = attribute('aBind', 'vec4');
    const offAttr: N = attribute('aOff', 'vec4');
    const metaAttr: N = attribute('aMeta', 'vec4');

    const g0v: N = bindAttr.x;
    const g1v: N = bindAttr.y;
    const w1: N = bindAttr.z;
    const curlAmp: N = bindAttr.w;

    const tParam: N = metaAttr.x;
    const sideSign: N = metaAttr.y;
    const curlPhase: N = metaAttr.z;
    const shade: N = metaAttr.w;

    const fS = float(this.guideSegs);
    const fMax = float(this.guideSegs - 1);
    const fgs: N = tParam.mul(fMax);
    const s0: N = min(floor(fgs), float(this.guideSegs - 2));
    const s1: N = s0.add(1.0);
    const ft: N = fract(fgs);
    const u0: N = s0.add(0.5).div(fS);
    const u1: N = s1.add(0.5).div(fS);

    const pA0: N = texture(this.guideTex, vec2(u0, g0v)).level(float(0)).xyz;
    const pA1: N = texture(this.guideTex, vec2(u1, g0v)).level(float(0)).xyz;
    const pB0: N = texture(this.guideTex, vec2(u0, g1v)).level(float(0)).xyz;
    const pB1: N = texture(this.guideTex, vec2(u1, g1v)).level(float(0)).xyz;

    const p0: N = mix(pA0, pA1, ft);
    const p1: N = mix(pB0, pB1, ft);

    const wetTight: N = float(1.0).sub(this.uWet.mul(0.58));
    const spread: N = float(1.0).sub(tParam.mul(0.22)).mul(wetTight);
    const baseCenter: N = mix(p0, p1, w1).add(offAttr.xyz.mul(spread));

    const tanVec: N = normalize(pA1.sub(pA0).add(vec3(0.0, -1e-4, 0.0)));
    const radDiff: N = baseCenter.sub(this.uHeadCenter);
    const nrmVec: N = radDiff.div(max(length(radDiff), 1e-4));
    const sideRaw: N = cross(tanVec, nrmVec).add(vec3(1e-4, 0.0, 0.0));
    const sideVec: N = sideRaw.div(max(length(sideRaw), 1e-4));

    // True 3D helical spring coils driven cleanly on the GPU (curly cut bursts into defined ringlets!).
    const coilTurns = float(28.0); // ~4.5 full helical turns root->tip
    const coilAngle: N = tParam.mul(coilTurns).add(curlPhase);
    const coilMask: N = smoothstep(float(0.08), float(0.32), tParam).mul(float(1.0).sub(this.uWet.mul(0.52)));
    const coilRad: N = curlAmp.mul(coilMask);
    const curledCenter: N = baseCenter
      .add(sideVec.mul(cos(coilAngle).mul(coilRad)))
      .add(nrmVec.mul(sin(coilAngle).mul(coilRad.mul(0.76))));

    const taper: N = mix(float(0.88), float(0.14), tParam.pow(1.45));
    const ribbonW: N = offAttr.w.mul(taper);
    const worldPos: N = curledCenter.add(sideVec.mul(sideSign.mul(ribbonW)));

    const vAlong: N = varying(tanVec, 'vHairAlong');
    const vNorm: N = varying(nrmVec, 'vHairNorm');
    const vHeight: N = varying(tParam, 'vHairHeight');
    const vShade: N = varying(shade, 'vHairShade');

    const toViewUnit = (v: N): N => {
      const e: N = modelViewMatrix.mul(vec4(v, 0)).xyz;
      return e.div(max(length(e), 1e-6));
    };

    const mat = new HairMaterial(`strand-hair-${lod}`, () => ({
      along: toViewUnit(vAlong),
      normal: toViewUnit(vNorm),
      height: vHeight,
      open: mix(float(0.60), float(1.0), vHeight),
      wet: this.uWet as N,
      shine: this.uShine as N,
      glow: this.uGlow as N,
      thin: float(0.0),
    }));
    mat.positionNode = worldPos as N;
    mat.normalNode = vNorm as N;

    const wetDark = float(1.0).sub(this.uWet.mul(0.30));
    mat.colorNode = mix(
      vec3(this.uRootCol.r, this.uRootCol.g, this.uRootCol.b),
      vec3(this.uTipCol.r, this.uTipCol.g, this.uTipCol.b),
      vHeight.pow(0.75),
    ).mul(vShade.mul(0.85)).mul(wetDark) as N;

    this.material = mat;
    this.mesh = new Mesh(this.geo, this.material);
    this.mesh.name = `strand-hair-mesh-${lod}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = lod !== 'locks';
    this.mesh.receiveShadow = true;
    this.setColor(color);
    this.sync(sim, 0, [0, 1.5, 0]);
  }

  get strandCount(): number { return this.count; }
  get triangleCount(): number { return this.count * (this.segs - 1) * 2; }
  get lodName(): HairLod { return this.lod; }

  setColor(kind: HairColorKind): void {
    const p = HAIR_PALETTES[kind];
    this.uRootCol.value.setHex(p.rootHex);
    this.uTipCol.value.setHex(p.tipHex);
    this.uShine.value = p.shine * 0.72;
    this.uGlow.value = p.glow * 0.42;
  }

  /** Upload the 16 KB simulated guide table to the GPU — ZERO CPU per-strand vertex work! */
  sync(sim: StrandHairSim, wetness: number, headCenter: readonly [number, number, number]): void {
    this.uWet.value = wetness;
    this.uHeadCenter.value.set(headCenter[0], headCenter[1], headCenter[2]);
    const gp = sim.pos;
    const dst = this.guideData;
    const n = this.guideSegs * this.guideCount;
    for (let i = 0; i < n; i++) {
      const s3 = i * 3;
      const d4 = i * 4;
      dst[d4] = gp[s3];
      dst[d4 + 1] = gp[s3 + 1];
      dst[d4 + 2] = gp[s3 + 2];
      dst[d4 + 3] = 1.0;
    }
    this.guideTex.needsUpdate = true;
  }

  dispose(): void {
    this.guideTex.dispose();
    this.geo.dispose();
    this.material.dispose();
  }
}
