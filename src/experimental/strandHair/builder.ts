/**
 * WebGPU follower-strand / ribbon / lock mesh builder + `FurLightingModel` hair shader
 * (`src/experimental/strandHair/`).
 *
 * Uses the engine's real Kajiya-Kay + Marschner `FurLightingModel` (`src/experimental/fur/light.ts`)
 * for shifted white root highlights, hair-colored secondary sheen, golden backlit rim, self-occlusion,
 * and wetness highlight tightening + clumping!
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, NodeMaterial, type LightingModel } from 'three/webgpu';
import {
  attribute, float, length, max, mix, modelViewMatrix, uniform, vec3, vec4,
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

interface FollowerBind {
  g0: number;
  g1: number;
  w1: number;
  offX: number;
  offY: number;
  offZ: number;
  width: number;
  shade: number;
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

  private readonly lod: HairLod;
  private readonly count: number;
  private readonly segs: number;
  private readonly binds: FollowerBind[] = [];
  private readonly posAttr: BufferAttribute;
  private readonly normAttr: BufferAttribute;
  private readonly alongAttr: BufferAttribute;
  private readonly geo: BufferGeometry;

  constructor(sim: StrandHairSim, lod: HairLod, color: HairColorKind = 'dark_brown', seed = 77) {
    this.lod = lod;
    this.segs = lod === 'strands' ? 7 : lod === 'ribbons' ? 6 : 5;
    this.count = lod === 'strands' ? 2000 : lod === 'ribbons' ? 240 : 64;

    const rng = seededRng(seed + lod.length * 197);
    const G = sim.guideCount;
    // Pair each guide strictly with its spatially closest SAME-SIDE neighbor (never bridges across the face!)
    const nearestGuide = new Int32Array(G);
    for (let a = 0; a < G; a++) {
      const pa = sim.guides[a].root.pos;
      let best = a, bestD = 0.0036; // max 6 cm root span
      for (let b = 0; b < G; b++) {
        if (b === a) continue;
        const pb = sim.guides[b].root.pos;
        if ((pa[0] >= 0) !== (pb[0] >= 0)) continue;
        const d = (pb[0] - pa[0]) ** 2 + (pb[1] - pa[1]) ** 2 + (pb[2] - pa[2]) ** 2;
        if (d < bestD) { bestD = d; best = b; }
      }
      nearestGuide[a] = best;
    }
    for (let i = 0; i < this.count; i++) {
      const g0 = Math.floor(rng() * G);
      const g1 = nearestGuide[g0];
      const w1 = rng() * 0.55;
      const spread = lod === 'strands' ? 0.011 : lod === 'ribbons' ? 0.008 : 0.006;
      const width = lod === 'strands' ? (0.0028 + rng() * 0.0018)
        : lod === 'ribbons' ? (0.016 + rng() * 0.007)
          : (0.032 + rng() * 0.010);
      this.binds.push({
        g0, g1, w1,
        offX: (rng() * 2 - 1) * spread,
        offY: (rng() * 2 - 1) * spread * 0.5,
        offZ: (rng() * 2 - 1) * spread,
        width,
        shade: 0.78 + rng() * 0.36,
      });
    }

    const vertsPerStrand = this.segs * 2;
    const totalV = this.count * vertsPerStrand;
    const totalIdx = this.count * (this.segs - 1) * 6;
    const positions = new Float32Array(totalV * 3);
    const normals = new Float32Array(totalV * 3);
    const alongs = new Float32Array(totalV * 3);
    const heights = new Float32Array(totalV);
    const shades = new Float32Array(totalV);
    const indices = new Uint32Array(totalIdx);

    let ii = 0;
    for (let i = 0; i < this.count; i++) {
      const vBase = i * vertsPerStrand;
      for (let s = 0; s < this.segs; s++) {
        const h = s / (this.segs - 1);
        heights[vBase + s * 2] = h;
        heights[vBase + s * 2 + 1] = h;
        shades[vBase + s * 2] = this.binds[i].shade;
        shades[vBase + s * 2 + 1] = this.binds[i].shade;
        if (s < this.segs - 1) {
          const a = vBase + s * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          indices[ii++] = a; indices[ii++] = b; indices[ii++] = c;
          indices[ii++] = b; indices[ii++] = d; indices[ii++] = c;
        }
      }
    }

    this.geo = new BufferGeometry();
    this.posAttr = new BufferAttribute(positions, 3);
    this.normAttr = new BufferAttribute(normals, 3);
    this.alongAttr = new BufferAttribute(alongs, 3);
    this.posAttr.setUsage(35048); // DynamicDrawUsage
    this.normAttr.setUsage(35048);
    this.alongAttr.setUsage(35048);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('normal', this.normAttr);
    this.geo.setAttribute('aAlong', this.alongAttr);
    this.geo.setAttribute('aHeight', new BufferAttribute(heights, 1));
    this.geo.setAttribute('aShade', new BufferAttribute(shades, 1));
    this.geo.setIndex(new BufferAttribute(indices, 1));

    const aHeight: N = attribute('aHeight', 'float');
    const aShade: N = attribute('aShade', 'float');
    const aAlong: N = attribute('aAlong', 'vec3');
    const aNorm: N = attribute('normal', 'vec3');
    const toViewUnit = (v: N): N => {
      const e: N = modelViewMatrix.mul(vec4(v, 0)).xyz;
      return e.div(max(length(e), 1e-6));
    };

    const mat = new HairMaterial(`strand-hair-${lod}`, () => ({
      along: toViewUnit(aAlong),
      normal: toViewUnit(aNorm),
      height: aHeight,
      open: mix(float(0.62), float(1.0), aHeight),
      wet: this.uWet as N,
      shine: this.uShine as N,
      glow: this.uGlow as N,
      thin: float(0.0),
    }));
    const wetDark = float(1.0).sub(this.uWet.mul(0.34));
    mat.colorNode = mix(
      vec3(this.uRootCol.r, this.uRootCol.g, this.uRootCol.b),
      vec3(this.uTipCol.r, this.uTipCol.g, this.uTipCol.b),
      aHeight.pow(0.75),
    ).mul(aShade).mul(wetDark) as N;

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
    this.uShine.value = p.shine;
    this.uGlow.value = p.glow;
  }

  /** Rebuild ribbon/strand vertices from the current simulated guide positions (zero heap allocations!). */
  sync(sim: StrandHairSim, wetness: number, headCenter: readonly [number, number, number]): void {
    this.uWet.value = wetness;
    const pos = this.posAttr.array as Float32Array;
    const nrm = this.normAttr.array as Float32Array;
    const alg = this.alongAttr.array as Float32Array;
    const GS = sim.segments;
    const gp = sim.pos;
    const wetTight = 1.0 - wetness * 0.56;
    const hcx = headCenter[0], hcy = headCenter[1], hcz = headCenter[2];
    const vertsPerStrand = this.segs * 2;

    for (let i = 0; i < this.count; i++) {
      const b = this.binds[i];
      const vBase = i * vertsPerStrand;

      for (let s = 0; s < this.segs; s++) {
        const t = s / (this.segs - 1);
        const fgs = t * (GS - 1);
        const gs0 = Math.min(GS - 2, Math.floor(fgs));
        const ft = fgs - gs0;

        const a0 = (b.g0 * GS + gs0) * 3, a1 = a0 + 3;
        const p0x = gp[a0] + (gp[a1] - gp[a0]) * ft;
        const p0y = gp[a0 + 1] + (gp[a1 + 1] - gp[a0 + 1]) * ft;
        const p0z = gp[a0 + 2] + (gp[a1 + 2] - gp[a0 + 2]) * ft;

        const c0 = (b.g1 * GS + gs0) * 3, c1 = c0 + 3;
        const p1x = gp[c0] + (gp[c1] - gp[c0]) * ft;
        const p1y = gp[c0 + 1] + (gp[c1 + 1] - gp[c0 + 1]) * ft;
        const p1z = gp[c0 + 2] + (gp[c1 + 2] - gp[c0 + 2]) * ft;

        const spread = (1.0 - t * 0.25) * wetTight;
        const cx = p0x + (p1x - p0x) * b.w1 + b.offX * spread;
        const cy = p0y + (p1y - p0y) * b.w1 + b.offY * spread;
        const cz = p0z + (p1z - p0z) * b.w1 + b.offZ * spread;

        let nx = cx - hcx, ny = cy - hcy, nz = cz - hcz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        let tx = gp[a1] - gp[a0], ty = gp[a1 + 1] - gp[a0 + 1], tz = gp[a1 + 2] - gp[a0 + 2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;

        let sx = ty * nz - tz * ny;
        let sy = tz * nx - tx * nz;
        let sz = tx * ny - ty * nx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        sx /= sl; sy /= sl; sz /= sl;

        const w = b.width * (s === 0 ? 0.85 : (1.0 - Math.pow(t, 1.55) * 0.86));
        const vo = (vBase + s * 2) * 3;
        pos[vo] = cx - sx * w; pos[vo + 1] = cy - sy * w; pos[vo + 2] = cz - sz * w;
        pos[vo + 3] = cx + sx * w; pos[vo + 4] = cy + sy * w; pos[vo + 5] = cz + sz * w;

        nrm[vo] = nx; nrm[vo + 1] = ny; nrm[vo + 2] = nz;
        nrm[vo + 3] = nx; nrm[vo + 4] = ny; nrm[vo + 5] = nz;

        alg[vo] = tx; alg[vo + 1] = ty; alg[vo + 2] = tz;
        alg[vo + 3] = tx; alg[vo + 4] = ty; alg[vo + 5] = tz;
      }
    }
    this.posAttr.needsUpdate = true;
    this.normAttr.needsUpdate = true;
    this.alongAttr.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}
