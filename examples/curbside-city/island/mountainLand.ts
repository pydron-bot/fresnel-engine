/**
 * The land and water of a map in relief (`terrain.ts`), over `islandGround.ts`' grounds: bare rock where it is steep,
 * snow up high, the woods' crowns where they are too far off to draw as trees, and mountain water: a still lake that
 * mirrors the hills and the sky round it, and a river that runs where the land falls.
 *
 * The far woods and the lake's mirror read one small map of the woods (`Canopy`), painted from the very trees the place
 * planted, so a gold birch wood is gold from across the valley and upside down in the lake.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { ViewFollower } from '../../../src/webgpu/core/instanceCuller';
import { FOLIAGE_KINDS, type FoliageKindId, type FoliagePlant, type FoliageSeason } from '../../../src/webgpu/index';
import { rainRippleSlope } from '../../../src/webgpu/water/ripples';
import { addWorldLight, snowSparkle, worldLight, type WorldLift } from '../../../src/kits/urban/index';
import { snowSparkleOn } from './grassTsl';
import { sharedShadersOn } from '../sharedShaders';
import { TERRAIN_CELL } from './terrain';
import { islandEnv, islandWake, srgb, ubCloudShade, ubGlint, ubHash, ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, attribute, cameraPosition, clamp, cos, dot, exp, float, floor, Fn, fract, If, Loop, max, min, mix, normalGeometry, normalize, normalLocal, positionGeometry, positionWorld, pow, select, sin, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4 } = TSL as any;

/** The woods' map: its cells, m. */
const CANOPY_CELL = 12;
/** Crowns taller than this are woods from afar, m. */
const TREE = 3;

/** The colour a kind of tree is from afar in a season, sRGB 0..1. */
function crownColour(kind: FoliageKindId, season: FoliageSeason, roll: number): THREE.Color {
  const k = FOLIAGE_KINDS[kind], c = new THREE.Color();
  const autumn = 'autumn' in k ? (k.autumn as readonly number[] | undefined) : undefined;
  if (kind === 'snag') return c.set(0x5d5650);
  if (season === 'autumn' && k.leaves === 'deciduous' && autumn?.length) c.set(autumn[Math.floor(roll * autumn.length) % autumn.length]).multiplyScalar(0.62);
  else c.set(kind === 'cedar' ? 0x2c3f2a : kind === 'pine' ? 0x34472c : 0x24382a).multiplyScalar(0.8 + roll * 0.35);
  return c;
}

/** Where the woods are, how tall and what colour, every {@link CANOPY_CELL} m: rgb their crowns, a their height / 40. */
export class Canopy {
  readonly texture: THREE.DataTexture;
  private readonly cols: number;
  private readonly rows: number;
  private readonly uRect: N;
  constructor(private readonly lift: WorldLift) {
    const { cols, rows, cell, minX, minZ } = lift.grid;
    this.cols = Math.ceil(((cols - 1) * cell) / CANOPY_CELL);
    this.rows = Math.ceil(((rows - 1) * cell) / CANOPY_CELL);
    this.uRect = uniform(new THREE.Vector4(minX, minZ, this.cols * CANOPY_CELL, this.rows * CANOPY_CELL));
    this.texture = new THREE.DataTexture(new Uint8Array(this.cols * this.rows * 4), this.cols, this.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.userData.keepCpuData = true;
    this.texture.name = 'canopy';
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /** Paint it from the trees planted. */
  paint(plants: readonly FoliagePlant[], season: FoliageSeason): void {
    const { minX, minZ } = this.lift.grid, n = this.cols * this.rows;
    const sum = new Float32Array(n * 4), c = new THREE.Color(), data = this.texture.image.data as Uint8Array;
    for (const p of plants) {
      const k = FOLIAGE_KINDS[p.kind], tall = k.height * (p.tall ?? p.scale);
      if (tall < TREE || k.trunk <= 0 || k.height < TREE) continue;
      const col = Math.floor((p.x - minX) / CANOPY_CELL), row = Math.floor((p.z - minZ) / CANOPY_CELL);
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) continue;
      const i = (row * this.cols + col) * 4;
      c.copy(crownColour(p.kind, season, p.seed));
      sum[i] += c.r * tall;
      sum[i + 1] += c.g * tall;
      sum[i + 2] += c.b * tall;
      sum[i + 3] += tall;
    }
    const count = new Uint16Array(n);
    for (const p of plants) {
      const col = Math.floor((p.x - minX) / CANOPY_CELL), row = Math.floor((p.z - minZ) / CANOPY_CELL);
      if (col >= 0 && row >= 0 && col < this.cols && row < this.rows && FOLIAGE_KINDS[p.kind].height >= TREE) count[row * this.cols + col]++;
    }
    for (let i = 0; i < n; i++) {
      const w = sum[i * 4 + 3];
      if (!w) continue;
      for (let j = 0; j < 3; j++) data[i * 4 + j] = Math.round(Math.sqrt(Math.min(1, sum[i * 4 + j] / w)) * 255);
      data[i * 4 + 3] = Math.round(Math.min(1, w / count[i] / 40) * 255 * Math.min(1, count[i] / 1.5));
    }
    this.texture.needsUpdate = true;
  }

  /** Linear crown colour (rgb) and how high the crowns stand, m (a), at xz. `uniformBounds` (Job 341 trial, default false) reads `uRect` instead of baking map bounds. */
  at(xz: N, uniformBounds = false): N {
    const { minX, minZ } = this.lift.grid;
    const uvCoord = uniformBounds
      ? xz.sub(this.uRect.xy).div(this.uRect.zw)
      : xz.sub(vec2(minX, minZ)).div(vec2(this.cols * CANOPY_CELL, this.rows * CANOPY_CELL));
    const t = (texture(this.texture, uvCoord) as N).level(0).toVar();
    return vec4(t.rgb.mul(t.rgb), t.a.mul(40));
  }

  dispose(): void { this.texture.dispose(); }
}

/** How far the place draws its trees as trees, m: past it the ground wears their crowns. */
export const treesTo = uniform(400);

/** Rock by its lie: grey granite in beds, warm where it weathers, dark in its cracks. */
export const rock = (w: N, y: N): N => {
  const beds = fract(y.div(3.4).add(ubNoise(w.mul(0.05)).mul(2.2)));
  const base = mix(srgb(0.36, 0.36, 0.37), srgb(0.56, 0.54, 0.5), ubNoise(w.mul(0.13).add(vec2(0, y.mul(0.21)))));
  const warm = mix(base, srgb(0.5, 0.42, 0.33), smoothstep(0.55, 0.85, ubNoise(w.mul(0.021).add(3))).mul(0.55));
  // Its beds part here and there, never in one line round the hill, and water has stained it on its way down.
  const crack = float(1).sub(float(1).sub(smoothstep(0, 0.12, beds)).mul(smoothstep(0.46, 0.72, ubNoise(w.mul(0.16).add(vec2(y.mul(0.4), 7))))).mul(0.42));
  const stain = smoothstep(0.5, 0.8, ubNoise(vec2(w.x.sub(w.y).mul(0.31), w.x.add(w.y).mul(0.31)).add(vec2(0, y.mul(0.05))))).mul(0.26);
  const lumps = ubNoise(w.mul(0.42).add(y.mul(0.31))).mul(0.34).add(ubNoise(w.mul(1.7).add(y)).mul(0.3)).add(0.68);
  return warm.mul(crack).mul(float(1).sub(stain)).mul(lumps);
};

/** A country ground (`c`) as it lies on the hills. `bed`: how much of it is river bed. `litter`: strew leaves under the woods that turned. */
export function mountainLand(c: N, w: N, lift: WorldLift, canopy: Canopy, bed: N, litter = false, cached?: { y?: N; n?: N; lazyBase?: () => N }): N {
  const y = (cached?.y ?? lift.heightNode(w, true)).toVar(), up = (cached?.n ? cached.n.y : lift.normalNode(w, true).y).toVar();
  const far = cameraPosition.xz.sub(w).length().toVar();
  // The crowns from afar: clumps lit from above, dark between.
  const woods = canopy.at(w, sharedShadersOn()).toVar();
  const wooded = smoothstep(3, 8, woods.a).mul(smoothstep(treesTo.mul(0.72), treesTo.mul(1.02), far)).toVar();
  const steep = float(1).sub(smoothstep(0.7, 0.8, up.add(ubNoise(w.mul(0.12)).sub(0.5).mul(0.1)))).mul(float(1).sub(bed)).toVar();
  const above = smoothstep(150, 190, y.add(ubNoise(w.mul(0.02)).mul(36))).toVar();
  const snow = select(above.greaterThan(0.003), smoothstep(0, 16, y.sub(212).add(ubNoise(w.mul(0.03)).mul(40)).sub(20)).mul(smoothstep(0.62, 0.84, up)), float(0)).toVar();
  const out = vec3(0).toVar();
  if (cached?.lazyBase) {
    // Skip the expensive rural/grass ground stack whenever rock, snow, river bed, or distant canopy covers the pixel.
    If(bed.lessThan(0.999).and(wooded.lessThan(0.999)).and(steep.lessThan(0.999)).and(snow.lessThan(0.999)), () => {
      out.assign(cached.lazyBase!());
    });
  } else {
    out.assign(c);
  }
  If(wooded.greaterThan(0.003), () => {
    const clump = ubNoise(w.mul(0.19)).mul(0.6).add(ubNoise(w.mul(0.47).add(5)).mul(0.4)).toVar();
    out.assign(mix(out, woods.rgb.mul(smoothstep(0.25, 0.75, clump).mul(1.05).add(0.38)), wooded));
  });
  // Their leaves on the ground under the ones that turned, each a fleck of its own, until they are too small to see.
  if (litter) {
    const turned = smoothstep(1.12, 1.7, woods.r.div(max(woods.g, 0.002))).mul(smoothstep(1.5, 5, woods.a)).mul(smoothstep(110, 45, far)).mul(float(1).sub(bed)).toVar();
    If(turned.greaterThan(0.01), () => {
      const cell = w.mul(5.2).add(vec2(ubNoise(w.mul(3.1)), ubNoise(w.mul(3.3).add(8))).mul(0.8)).toVar(), id = floor(cell).toVar();
      const own = ubHash(id).toVar(), off = fract(cell).sub(0.5).sub(vec2(ubHash(id.add(17)), ubHash(id.add(31))).sub(0.5).mul(0.5)).toVar();
      // Drifts of them, thick by the trunks and thin between.
      const lies = step(own, turned.mul(ubNoise(w.mul(0.42)).mul(0.9).add(0.32))).mul(smoothstep(0.36, 0.26, off.length()));
      const leaf = woods.rgb.mul(own.mul(1.9).add(1.5)).mul(vec3(1.05, 0.95, 0.8));
      out.assign(mix(out, mix(woods.rgb.mul(1.5), leaf, smoothstep(60, 14, far)), max(lies.mul(smoothstep(70, 18, far)), turned.mul(0.34))));
    });
  }
  // Bare where nothing holds: rock, with scree at its foot.
  If(steep.greaterThan(0.003), () => {
    out.assign(mix(out, rock(w, y), steep));
  });
  If(above.greaterThan(0.003), () => {
    out.assign(mix(out, rock(w, y).mul(1.1), above.mul(0.85)));
    out.assign(mix(out, srgb(0.93, 0.95, 0.98), snow));
    out.addAssign(snowSparkle({
      worldXZ: w,
      toCamera: cameraPosition.sub(vec3(w.x, y, w.y)),
      lightDir: islandEnv.lightDir,
      snowMask: snow,
      night: worldLight.night,
      enabled: snowSparkleOn,
      intensity: 1.4,
      maxDist: 70,
      compact: !litter,
    }));
  });
  return out;
}

/** Job 484 trial switch (`?lakePlus=1`), strictly OFF by default. */
export const lakePlusOn = (search = typeof location === 'undefined' ? '' : location.search): boolean =>
  new URLSearchParams(search).get('lakePlus') === '1';

/** Per-tier `mountainWater` feature flags (Phone & Low always stay identical to default). */
export function mountainWaterFeatures(tier: string, lakePlus: boolean): { phone: boolean; refineShore: boolean; rainRings: boolean } {
  const phone = tier === 'phone' || tier === 'low';
  if (!lakePlus || phone) return { phone, refineShore: false, rainRings: false };
  return {
    phone: false,
    rainRings: true,
    refineShore: tier === 'high' || tier === 'ultra',
  };
}

export interface MountainWaterOptions {
  lift: WorldLift;
  canopy: Canopy;
  phone: boolean;
  y?: N;
  n?: N;
  /** Refine the mirror ray's first shore hit by 4 halving steps (`?lakePlus=1`, High/Ultra only). */
  refineShore?: boolean;
  /** Add analytic raindrop rings from `islandEnv.rain` (`?lakePlus=1`, Medium+ only). */
  rainRings?: boolean;
}

/**
 * Mountain water at `w`, `off` m out from the shore (negative on land). Returns its colour (rgb) and how much is water
 * (a); its shine goes to `glow`. Looking across it you see the far shore in it: a ray off the surface is walked over
 * the land and its woods, so it costs no second drawing of the scene.
 */
export function mountainWater(w: N, off: N, glow: N, o: MountainWaterOptions): N {
  const { lift, canopy } = o, time = worldLight.time, night = worldLight.night;
  const y = (o.y ?? lift.heightNode(w, true)).toVar();
  // How the water falls here: a lake lies level.
  const fall = (o.n ? o.n.xz : lift.normalNode(w, true).xz).toVar(), run = fall.length().toVar();
  const rough = smoothstep(0.004, 0.05, run).toVar();
  const flow = fall.div(max(run, 1e-4)).mul(rough).toVar();
  const depth = off.mul(0.16).min(9).toVar();
  const still = float(1).sub(rough).toVar();

  // Ripples: breaths of wind on the lake, standing waves on the river that ride down it.
  const drift = w.sub(flow.mul(time.mul(2.6))).toVar();
  const gust = smoothstep(0.42, 0.75, ubNoise(w.mul(0.018).sub(time.mul(vec2(0.031, 0.012))))).toVar();
  const near = float(1).div(cameraPosition.xz.sub(w).length().mul(0.018).add(1)).toVar();
  const lap = vec2(ubNoise(drift.mul(1.7).add(vec2(time.mul(0.5), 0))), ubNoise(drift.mul(1.9).sub(vec2(0, time.mul(0.45))).add(9))).sub(0.5).toVar();
  const slow = vec2(ubNoise(w.mul(0.23).add(time.mul(0.11))), ubNoise(w.mul(0.21).sub(time.mul(0.09)).add(4))).sub(0.5);
  const wake = vec3(0).toVar();
  If(islandWake.on.greaterThan(0), () => {
    const q = w.sub(islandWake.center).div(islandWake.span).add(0.5).toVar();
    If(q.x.greaterThan(0.02).and(q.y.greaterThan(0.02)).and(q.x.lessThan(0.98)).and(q.y.lessThan(0.98)), () => {
      const e = islandWake.texel, at = (d: N): N => islandWake.tex.sample(q.add(d)).level(0);
      wake.assign(vec3(at(vec2(e, 0)).r.sub(at(vec2(e.negate(), 0)).r), at(vec2(0, e)).r.sub(at(vec2(0, e.negate())).r), at(vec2(0)).b));
    });
  });
  const tilt = lap.mul(near).mul(gust.mul(0.055).add(0.012).add(rough.mul(0.42))).add(slow.mul(0.016)).sub(wake.xy.mul(1.6)).toVar();
  if (o.rainRings) {
    const rainDist = cameraPosition.xz.sub(w).length();
    const rSlope = rainRippleSlope(w, time, islandEnv.rain, rainDist, 42.0, o.refineShore ? 2 : 1);
    // Crisp expanding rings on calm lakes, damped on tumbling river rapids.
    tilt.addAssign(rSlope.mul(still.mul(0.85).add(0.15)));
  }
  const n = normalize(vec3(tilt.x.add(fall.x), 1, tilt.y.add(fall.y))).toVar();

  // What is under it: stones in the shallows, green, then black.
  const stones = mix(srgb(0.36, 0.33, 0.27), srgb(0.56, 0.52, 0.43), ubNoise(w.mul(2.3)).mul(0.6).add(ubNoise(w.mul(0.7)).mul(0.4)));
  const through = exp(depth.negate().mul(vec3(0.95, 0.42, 0.5))).toVar();
  const deep = mix(srgb(0.06, 0.24, 0.25), srgb(0.16, 0.36, 0.33), rough);
  const body = stones.mul(through).mul(0.8).add(deep.mul(float(1).sub(through))).toVar();

  // What it mirrors.
  const eye = cameraPosition.sub(positionWorld).toVar(), v = normalize(eye).toVar();
  const facing = max(dot(n, v), 0.02).toVar();
  // Where it lies still it mirrors more than water does: it is the lake's name.
  const fres = pow(float(1).sub(facing), mix(5, 3, still)).mul(0.93).add(0.045).toVar();
  const r: N = TSL.reflect(v.negate(), n).toVar();
  r.y.assign(max(r.y, 0.012));
  r.assign(normalize(r));
  const up = r.y, sky = worldLight.skyTint;
  const mirror = mix(sky.mul(1.02), mix(vec3(0.09, 0.25, 0.6), vec3(0.004, 0.008, 0.03), night), pow(up, 0.6)).toVar();
  const lowSun = float(1).sub(smoothstep(0.05, 0.45, islandEnv.sunDir.y.abs())).mul(float(1).sub(night));
  mirror.assign(mix(mirror, vec3(1, 0.45, 0.16), lowSun.mul(exp(up.mul(-6))).mul(max(dot(normalize(r.xz.add(1e-5)), normalize(islandEnv.sunDir.xz.add(1e-5))), 0).mul(0.55).add(0.2))));
  const steps = o.phone ? 9 : 18;
  const reach = max(off.mul(0.7), 5).toVar();
  const prevReach = o.refineShore ? float(0).toVar() : null;
  const firstRefined = o.refineShore ? float(0).toVar() : null;
  const found = float(0).toVar(), seen = vec3(0).toVar();
  If(fres.greaterThan(0.06).and(still.greaterThan(0.2)), () => {
    Loop(steps, () => {
      If(found.lessThan(0.99), () => {
        const p = w.add(r.xz.mul(reach)).toVar();
        const h = y.add(up.mul(reach)).toVar();
        const wood = canopy.at(p, sharedShadersOn()).toVar();
        const crowns = wood.a.mul(ubNoise(p.mul(0.23)).mul(0.55).add(0.62)).toVar();
        const land = lift.heightNode(p, true).toVar();
        const hit = smoothstep(-0.4, float(0.6).add(reach.mul(0.02)), land.add(crowns).sub(h)).mul(float(1).sub(found)).toVar();
        If(hit.greaterThan(0.01), () => {
          // Keep zero extra TSL vars/instructions when refineShore is off (default-off invariance).
          const hitReach = o.refineShore ? reach.toVar() : reach;
          const hitP = o.refineShore ? p.toVar() : p;
          const hitLand = o.refineShore ? land.toVar() : land;
          const hitWood = o.refineShore ? wood.toVar() : wood;
          if (o.refineShore && prevReach && firstRefined) {
            If(firstRefined.lessThan(0.5), () => {
              firstRefined.assign(1);
              const lo = prevReach.toVar();
              const hi = reach.toVar();
              Loop(4, () => {
                const mid = lo.add(hi).mul(0.5).toVar();
                const pm = w.add(r.xz.mul(mid)).toVar();
                const hm = y.add(up.mul(mid));
                const wm = canopy.at(pm, sharedShadersOn()).toVar();
                const cm = wm.a.mul(ubNoise(pm.mul(0.23)).mul(0.55).add(0.62));
                const lm = lift.heightNode(pm, true);
                If(lm.add(cm).sub(hm).greaterThan(-0.4), () => {
                  hi.assign(mid);
                }).Else(() => {
                  lo.assign(mid);
                });
              });
              hitReach.assign(hi);
              hitP.assign(w.add(r.xz.mul(hi)));
              hitLand.assign(lift.heightNode(hitP, true));
              hitWood.assign(canopy.at(hitP, sharedShadersOn()));
            });
          }
          const lit = float(0.5).add(max(dot(lift.normalNode(hitP, true), islandEnv.sunDir), 0).mul(0.75)).mul(float(1).sub(night.mul(0.93)));
          // Woods, bare rock over them, snow over that.
          const bare = mix(srgb(0.42, 0.4, 0.36), srgb(0.93, 0.95, 0.98), smoothstep(196, 236, hitLand.add(ubNoise(hitP.mul(0.03)).mul(40)).sub(20)));
          const c = mix(bare, hitWood.rgb.mul(ubNoise(hitP.mul(0.3)).mul(0.7).add(0.6)), smoothstep(2, 6, hitWood.a)).mul(lit).toVar();
          // As hazy as it is far.
          c.assign(mix(c, sky, smoothstep(300, 2200, hitReach).mul(0.6)));
          seen.addAssign(c.mul(hit));
          found.addAssign(hit);
        });
        if (prevReach) prevReach.assign(reach);
        reach.mulAssign(o.phone ? 1.72 : 1.32);
        reach.addAssign(2);
      });
    });
  });
  mirror.assign(mirror.mul(float(1).sub(found)).add(seen));

  // White where it tumbles, and a thread of it along the stones.
  const lace = ubNoise(drift.mul(vec2(1.1, 1.1))).mul(0.55).add(ubNoise(drift.mul(3.1).add(3)).mul(0.45)).toVar();
  const steepness = smoothstep(0.03, 0.2, run).toVar();
  const foam = max(max(smoothstep(mix(0.86, 0.32, steepness), mix(1, 0.72, steepness), lace).mul(rough), wake.z.mul(0.9)), smoothstep(0.55, 0.8, lace).mul(rough).mul(float(1).sub(smoothstep(0.2, 2.2, off))).mul(0.7)).clamp(0, 1).toVar();
  // What a boat or a swimmer leaves behind (`WaterWakes`): a broken net of it, thick at the stern and thinning out.
  If(islandWake.foamOn.greaterThan(0), () => {
    const to = abs(w.sub(islandWake.foamCenter)).toVar();
    const left = (islandWake.foam.sample(w.div(islandWake.foamSpan)).level(0) as N).r.mul(float(1).sub(smoothstep(0.36, 0.48, max(to.x, to.y).div(islandWake.foamSpan)))).min(1).toVar();
    const wide = ubNoise(w.mul(2.3)).toVar(), fine = ubNoise(w.mul(7.1).add(3)).toVar();
    // Threads where two noises cross, and froth closing between them where there is most of it.
    const threads = float(1).sub(smoothstep(0.02, 0.2, abs(wide.sub(fine)))).mul(smoothstep(0.02, 0.4, left)).mul(0.55);
    const froth = smoothstep(float(0.86).sub(left.mul(0.5)), float(1.2).sub(left.mul(0.5)), wide.mul(0.45).add(fine.mul(0.3)).add(ubNoise(w.mul(15.7)).mul(0.25))).mul(smoothstep(0, 0.25, left));
    foam.assign(max(foam, max(threads, froth).mul(mix(0.85, 0.42, night))));
  });
  body.assign(mix(body, srgb(0.9, 0.95, 0.96), foam.mul(0.9)));
  const calm = float(1).sub(foam);
  glow.addAssign(mirror.mul(fres).mul(calm).mul(mix(0.55, 1, still)));
  body.mulAssign(float(1).sub(fres.mul(calm)));
  const ns = normalize(n.add(vec3(lap.x, 0, lap.y).mul(0.12)));
  glow.addAssign(vec3(1, 0.93, 0.8).mul(ubGlint(positionWorld, ns, 420)).mul(calm).mul(1.6).mul(ubCloudShade(w)));
  return body;
}

// --- The far woods ---------------------------------------------------------------------------------------------------

/** A crown: a broadleaf's dome, a fir's cone or a palm's tuft on its trunk, all from one mesh (`aLook.w` picks) in 16 triangles, 20 where most are palms. */
function crownGeometry(sides: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.02, 0.5, 1, sides, 2, true);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  return g;
}

/** Which of the three a kind is from far away. */
const CROWN = { lump: 0, cone: 1, palm: 2 } as const;
export const farCrown = (kind: FoliageKindId): number =>
  kind === 'palm' || kind === 'palmTall' || kind === 'fanPalm' ? CROWN.palm : kind === 'flameTree' || FOLIAGE_KINDS[kind].leaves === 'deciduous' ? CROWN.lump : CROWN.cone;

export interface FarWoods extends ViewFollower { mesh: THREE.Mesh; root?: THREE.Object3D; count: number; dispose(): void }
/** Up to this many crowns are sorted by what is in view (a phone's and a small computer's): more would be too much to send whenever the camera turns. */
const SORTED = 4000;
/** How far above or below the camera a crown may stand, m. */
const HEIGHTS = 400;

/**
 * Trees past where they are drawn as trees: a few thousand plain crowns, each for a clump, so ridges and shores keep a
 * tree line against the sky. One draw, and where a triangle counts only of those in view (have the culler `follow` it).
 * Near ones shrink into the ground as the real ones take over.
 */
export function createFarWoods(plants: readonly FoliagePlant[], season: FoliageSeason, most: number): FarWoods | null {
  const trees = plants.filter((p) => FOLIAGE_KINDS[p.kind].height >= TREE && FOLIAGE_KINDS[p.kind].trunk > 0);
  if (!trees.length || most <= 0) return null;
  const count = Math.min(most, trees.length), every = trees.length / count;
  // (A forest has up to eleven thousand of them in one draw: a third ring would double what the hills cost.)
  // A clump is as wide as the trees it stands for, no taller; wider than it is tall it would look like a tent.
  const wide = Math.min(2.1, Math.sqrt(every)), base = crownGeometry(trees.filter((p) => farCrown(p.kind) === CROWN.palm).length * 2 > trees.length ? 5 : 4);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.attributes.position = base.attributes.position;
  g.attributes.normal = base.attributes.normal;
  const place = new Float32Array(count * 4), look = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = trees[Math.floor(i * every)], k = FOLIAGE_KINDS[p.kind], tall = k.height * (p.tall ?? p.scale), c = crownColour(p.kind, season, p.seed);
    const crown = farCrown(p.kind), lump = crown === CROWN.lump;
    place.set([p.x, p.z, Math.min(k.radius * p.scale * 2 * wide * (lump ? 1.15 : 0.95), tall * (lump ? 1.15 : 0.8)), tall * (0.92 + 0.2 * p.seed)], i * 4);
    look.set([c.r, c.g, c.b, crown], i * 4);
  }
  const placed = new THREE.InstancedBufferAttribute(place, 4), looked = new THREE.InstancedBufferAttribute(look, 4);
  g.setAttribute('aPlace', placed);
  g.setAttribute('aLook', looked);
  g.instanceCount = count;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, flatShading: false });
  mat.name = 'curbside-far-woods';
  mat.userData.prePassSkipColor = true;
  const at: N = attribute('aPlace', 'vec4'), looks: N = attribute('aLook', 'vec4');
  const away = cameraPosition.xz.sub(at.xy).length();
  const size = smoothstep(treesTo.mul(0.8), treesTo.mul(1.04), away);
  // A palm from the same mesh: the fringe of its fronds, the top of them, and down inside to its foot.
  const palm: N = looks.a.greaterThan(1.5), foot: N = positionGeometry.y.greaterThan(0.75), fringe: N = positionGeometry.y.lessThan(0.25);
  mat.positionNode = Fn(() => {
    const p = positionGeometry.toVar(), h = p.y.toVar(), own = ubHash(at.xy).toVar(), cone = min(looks.a, 1);
    // A dome: widest below its middle, round on top, and no two alike.
    const bump = ubHash(vec2(p.x.add(h).mul(37).add(own.mul(91)), p.z.mul(53))).mul(0.34).add(0.86);
    const round = sin(clamp(h.mul(0.82).add(0.2), 0, 1).mul(3.05)).mul(0.54).div(max(p.xz.length(), 0.02)).mul(bump);
    const s = mix(round, float(1), cone).toVar();
    const turn = own.mul(6.283), c = cos(turn).toVar(), n = sin(turn).toVar(), out = normalGeometry;
    normalLocal.assign(normalize(vec3(out.x.mul(c).sub(out.z.mul(n)), mix(h.mul(1.8).sub(0.35), out.y, cone), out.x.mul(n).add(out.z.mul(c)))));
    If(palm, () => {
      s.assign(select(fringe, float(1.05), select(foot, float(3), float(0.7))));
      h.assign(select(fringe, float(0.74), select(foot, float(0), float(1))));
    });
    return vec3(p.x.mul(c).sub(p.z.mul(n)).mul(s.mul(at.z)), h.mul(at.w), p.x.mul(n).add(p.z.mul(c)).mul(s.mul(at.z))).mul(size).add(vec3(at.x, 0, at.y));
  })();
  const h: N = varying(select(palm, select(fringe, float(0.2), select(foot, float(-0.1), float(0.7))), positionGeometry.y), 'vCrown'), tone: N = varying(looks.rgb, 'vCrownTone');
  mat.colorNode = Fn(() => {
    const w = positionWorld.xz;
    const leaf = ubNoise(w.mul(0.9).add(positionWorld.y.mul(0.8))).mul(0.7).add(0.62);
    return vec4(tone.mul(leaf).mul(smoothstep(-0.1, 0.75, h).mul(0.75).add(0.35)).mul(ubCloudShade(w)), 1);
  })();
  addWorldLight(mat);
  const sorted = count <= SORTED;
  if (!sorted) {
    // High/ultra have more crowns than are worth re-uploading every camera turn: split into a static 4×4 spatial grid
    // so Three's frustum culling drops behind-camera and side cells in both scenePass and prePass with zero CPU upload.
    const GRID = 4;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = place[i * 4], z = place[i * 4 + 1];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const spanX = Math.max(1, maxX - minX), spanZ = Math.max(1, maxZ - minZ);
    const buckets: number[][] = Array.from({ length: GRID * GRID }, () => []);
    for (let i = 0; i < count; i++) {
      const cx = Math.min(GRID - 1, Math.max(0, Math.floor(((place[i * 4] - minX) / spanX) * GRID)));
      const cz = Math.min(GRID - 1, Math.max(0, Math.floor(((place[i * 4 + 1] - minZ) / spanZ) * GRID)));
      buckets[cz * GRID + cx].push(i);
    }
    const group = new THREE.Group();
    group.name = 'curbside-far-woods';
    const geos: THREE.InstancedBufferGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    for (const ids of buckets) {
      if (!ids.length) continue;
      const n = ids.length;
      const cp = new Float32Array(n * 4), cl = new Float32Array(n * 4);
      let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity, maxH = 0;
      for (let k = 0; k < n; k++) {
        const i = ids[k], o = i * 4, d = k * 4;
        const x = place[o], z = place[o + 1], w = place[o + 2], h = place[o + 3];
        const r = w * 1.15;
        cp[d] = x; cp[d + 1] = z; cp[d + 2] = w; cp[d + 3] = h;
        cl[d] = look[o]; cl[d + 1] = look[o + 1]; cl[d + 2] = look[o + 2]; cl[d + 3] = look[o + 3];
        if (x - r < bx0) bx0 = x - r; if (x + r > bx1) bx1 = x + r;
        if (z - r < bz0) bz0 = z - r; if (z + r > bz1) bz1 = z + r;
        if (h > maxH) maxH = h;
      }
      const cg = new THREE.InstancedBufferGeometry();
      cg.index = base.index;
      cg.attributes.position = base.attributes.position;
      cg.attributes.normal = base.attributes.normal;
      cg.setAttribute('aPlace', new THREE.InstancedBufferAttribute(cp, 4));
      cg.setAttribute('aLook', new THREE.InstancedBufferAttribute(cl, 4));
      cg.instanceCount = n;
      const cx = (bx0 + bx1) * 0.5, cy = maxH * 0.5, cz = (bz0 + bz1) * 0.5;
      cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.hypot(bx1 - cx, cy, bz1 - cz));
      const cm = new THREE.Mesh(cg, mat);
      cm.name = 'curbside-far-woods';
      cm.frustumCulled = true;
      cm.castShadow = cm.receiveShadow = false;
      geos.push(cg);
      meshes.push(cm);
      group.add(cm);
    }
    g.dispose();
    return {
      mesh: meshes[0],
      root: group,
      count,
      view() {},
      dispose() {
        for (const cg of geos) cg.dispose();
        base.dispose();
        mat.dispose();
        group.removeFromParent();
      },
    };
  }
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'curbside-far-woods';
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  // Every crown, to pick the ones in view from, and which are drawn now.
  const all = place.slice(), looksAll = look.slice(), drawn = new Uint16Array(count);
  let shown = count;
  drawn.forEach((_, i) => { drawn[i] = i; });
  for (const a of [placed, looked]) a.setUsage(THREE.DynamicDrawUsage);
  return {
    mesh, count,
    view(frustum, eye) {
      const near = frustum ? treesTo.value * 0.8 : 0;
      let n = 0, same = true;
      for (let i = 0; i < count; i++) {
        const x = all[i * 4], z = all[i * 4 + 1], r = all[i * 4 + 2] * 0.6 + 2;
        if (frustum) {
          if ((x - eye.x) ** 2 + (z - eye.z) ** 2 < near * near) continue;
          // To the left and right only, at any height the land may have.
          let out = false;
          for (let k = 0; k < 2 && !out; k++) { const { normal: q, constant } = frustum.planes[k]; out = q.x * x + q.z * z + constant + q.y * eye.y + Math.abs(q.y) * HEIGHTS < -r; }
          if (out) continue;
        }
        if (drawn[n] !== i) { drawn[n] = i; same = false; }
        n++;
      }
      if (same && n === shown) return;
      shown = n;
      for (let k = 0; k < n; k++) { const i = drawn[k] * 4, o = k * 4; for (let j = 0; j < 4; j++) { place[o + j] = all[i + j]; look[o + j] = looksAll[i + j]; } }
      // (None in view: one of no size, as a draw of nothing is a warning.)
      if (!n) place[2] = place[3] = 0;
      g.instanceCount = Math.max(1, n);
      for (const a of [placed, looked]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * 4); a.needsUpdate = true; }
    },
    dispose() { g.dispose(); base.dispose(); mat.dispose(); mesh.removeFromParent(); },
  };
}

/** The ground's cells across its middle, by tier: the middle square is this many {@link TERRAIN_CELL}s wide. */
export const groundCells = (phone: boolean): { cell: number; across: number; rings: number } => ({ cell: TERRAIN_CELL, across: phone ? 40 : 72, rings: 5 });
