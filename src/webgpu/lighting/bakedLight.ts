/**
 * Baked light on the screen: a lightmap for walls and floors (1 texture read a pixel) and probes for whatever moves or
 * has no lightmap (16 reads a pixel for each grid). No draw calls of its own. `lightBaker.ts` makes the file.
 * How to use it and what it does not do: docs/roadmap/baked-light.md.
 */
import * as THREE from 'three/webgpu';
import {
  clamp, float, floor, Fn, length, max, min, mix, normalWorldGeometry, positionWorld, smoothstep, step, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { type BakedLightFile, type BakedProbeGridData, FACING_EDGE, openingDirection, probeGridTextureDims, ROOM_EDGE } from './lightBaker';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The file's lightmap as a texture (not flipped, as the faces' UV rects expect). Dispose of it when the place is left. */
export function createBakedAtlasTexture(file: BakedLightFile): THREE.DataTexture {
  const tex = new THREE.DataTexture(file.atlas, file.atlasWidth, file.atlasHeight, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** The live colours each channel is multiplied by, and `uBakedMix` (0 to 1) for all of it. Changing them compiles nothing. */
export interface BakedLightUniforms {
  uSkyColor: N;
  uNoonBounceColor: N;
  uDuskBounceColor: N;
  uLampColor: N;
  uBakedMix: N;
}

export function createBakedLightUniforms(): BakedLightUniforms {
  return {
    uSkyColor: uniform(new THREE.Color(0x8fb8ea)),
    uNoonBounceColor: uniform(new THREE.Color(0xffe7c2)),
    uDuskBounceColor: uniform(new THREE.Color(0xff9a54)),
    uLampColor: uniform(new THREE.Color(0xffc978)),
    uBakedMix: uniform(1.0),
  };
}

/**
 * A grid of probes as one 2D texture (RGBA8, unfiltered) that WebGPU and WebGL 2 both read. Dispose of it when the place is left.
 * - Top half (`y < sliceRows * ny`): `(sky, noonBounce, duskBounce, lampBounce)`
 * - Bottom half (`y >= sliceRows * ny`): `(valid = solid ? 0 : 255, bleedR, bleedG, bleedB)`
 */
export function createBakedProbeTexture(grid: BakedProbeGridData): THREE.DataTexture {
  const { sliceCols, sliceRows, width, height } = probeGridTextureDims(grid);
  const halfH = sliceRows * grid.ny;
  const buf = new Uint8Array(width * height * 4);
  for (let iz = 0; iz < grid.nz; iz++) {
    const sx = iz % sliceCols;
    const sy = Math.floor(iz / sliceCols);
    for (let iy = 0; iy < grid.ny; iy++) {
      for (let ix = 0; ix < grid.nx; ix++) {
        const idx = (iz * grid.ny + iy) * grid.nx + ix;
        const tx = sx * grid.nx + ix;
        const ty = sy * grid.ny + iy;
        const topOff = (ty * width + tx) * 4;
        const botOff = ((ty + halfH) * width + tx) * 4;
        buf[topOff + 0] = grid.data[idx * 4 + 0];
        buf[topOff + 1] = grid.data[idx * 4 + 1];
        buf[topOff + 2] = grid.data[idx * 4 + 2];
        buf[topOff + 3] = grid.data[idx * 4 + 3];
        buf[botOff + 0] = grid.solid[idx] ? 0 : 255;
        buf[botOff + 1] = grid.tint[idx * 3 + 0];
        buf[botOff + 2] = grid.tint[idx * 3 + 1];
        buf[botOff + 3] = grid.tint[idx * 3 + 2];
      }
    }
  }
  const tex = new THREE.DataTexture(buf, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface BakedProbeSampleOptions {
  /** World-space offset along vertex normal so faces of solid occluders sample adjacent air probes. Default `0.55 m`. */
  normalOffset?: number;
  /** Minimum sky-visibility floor (keeps unbaked surfaces from dropping below surrounding ambient sky). Default `0.18`. */
  minSkyFloor?: number;
  /** Overall multiplier on probe irradiance. Default `1.0`. */
  gain?: number;
  /** How many metres the grid's light reaches out of its room's openings, or out of a grid without a room. Default `2.5 m`. */
  fadeMargin?: number;
  /** Multiplier on painted-wall/floor RGB bounce bleed (`0..1.5`). Default `0.9`. */
  bleedStrength?: number;
  /** Share of the sky colour where the grid's light does not reach, so that what leaves the building does not go dark. Default `0`. */
  outsideSky?: number;
}

/** How much of the grid's light reaches a surface. The same as `probeGridReach`, which has the tests. */
function reachNode(grid: BakedProbeGridData, pos: N, normal: N, fadeMargin: number): N {
  const { room } = grid;
  const { min: lo, max: hi } = room ?? grid;
  const out = pos.sub(clamp(pos, vec3(...lo), vec3(...hi))).toVar();
  const dist = length(out).toVar();
  let reach: N = fadeMargin > 0 ? smoothstep(0, 1, float(1).sub(dist.div(fadeMargin))) : float(1).sub(step(1e-6, dist));
  if (room) {
    let open: N = float(0);
    for (const o of room.openings) {
      const { axis, side } = openingDirection(room, o);
      const p = [pos.x, pos.y, pos.z];
      const beyond = side > 0 ? p[axis].sub(o.max[axis]) : float(o.min[axis]).sub(p[axis]);
      const past = side > 0 ? p[axis].sub(hi[axis]) : float(lo[axis]).sub(p[axis]);
      const [u, v] = [0, 1, 2].filter((a) => a !== axis).map((a) => max(float(o.min[a]).sub(p[a]), p[a].sub(o.max[a])));
      open = max(open, clamp(float(1).sub(max(max(u, v), 0).div(max(beyond, 0.05))), 0, 1).mul(step(1e-6, past)));
    }
    reach = max(float(1).sub(smoothstep(0, ROOM_EDGE, dist)), reach.mul(open));
  }
  const away = clamp(normal.dot(out).div(max(dist, 1e-6)), 0, 1);
  return reach.mul(float(1).sub(away.mul(smoothstep(0, FACING_EDGE, dist))));
}

/**
 * The light a grid of probes gives a surface, as a node: 16 texture reads (two for each of the 8 probes round the
 * point), probes inside walls left out. Read at `worldPosNode + worldNormalNode * normalOffset`.
 */
export function createBakedProbeIrradianceNode(
  probeTex: THREE.Texture,
  grid: BakedProbeGridData,
  lu: BakedLightUniforms,
  worldPosNode: N,
  worldNormalNode: N,
  opts: BakedProbeSampleOptions = {},
): N {
  const { sliceCols, sliceRows, width, height } = probeGridTextureDims(grid);
  const nx = grid.nx, ny = grid.ny, nz = grid.nz;
  const invW = 1 / width;
  const invH = 1 / height;
  const halfH = sliceRows * ny;
  const normalOffset = opts.normalOffset ?? 0.55;
  const minSkyFloor = opts.minSkyFloor ?? 0.18;
  const gain = opts.gain ?? 1.0;
  const fadeMargin = opts.fadeMargin ?? 2.5;
  const bleedStrength = opts.bleedStrength ?? 0.9;
  const outsideSky = opts.outsideSky ?? 0;

  const spanX = Math.max(0.001, grid.max[0] - grid.min[0]);
  const spanY = Math.max(0.001, grid.max[1] - grid.min[1]);
  const spanZ = Math.max(0.001, grid.max[2] - grid.min[2]);

  return Fn(() => {
    const sp = worldPosNode.add(worldNormalNode.mul(normalOffset));
    const reach = reachNode(grid, worldPosNode, worldNormalNode, fadeMargin);

    const fx = clamp(sp.x.sub(grid.min[0]).div(spanX).mul(Math.max(1, nx - 1)), 0, Math.max(0, nx - 1.001));
    const fy = clamp(sp.y.sub(grid.min[1]).div(spanY).mul(Math.max(1, ny - 1)), 0, Math.max(0, ny - 1.001));
    const fz = clamp(sp.z.sub(grid.min[2]).div(spanZ).mul(Math.max(1, nz - 1)), 0, Math.max(0, nz - 1.001));

    const ix0 = floor(fx);
    const iy0 = floor(fy);
    const iz0 = floor(fz);
    const tx = fx.sub(ix0);
    const ty = fy.sub(iy0);
    const tz = fz.sub(iz0);

    let acc: N = vec4(0, 0, 0, 0);
    let tintAcc: N = vec3(0, 0, 0);
    let wSum: N = float(0);

    for (let dz = 0; dz <= 1; dz++) {
      const iz = min(iz0.add(dz), float(nz - 1));
      const wz = dz === 0 ? float(1).sub(tz) : tz;
      const sx = iz.mod(float(sliceCols));
      const sy = floor(iz.div(float(sliceCols)));
      for (let dy = 0; dy <= 1; dy++) {
        const iy = min(iy0.add(dy), float(ny - 1));
        const wy = dy === 0 ? float(1).sub(ty) : ty;
        const vTop = sy.mul(ny).add(iy).add(0.5).mul(invH);
        const vBot = sy.mul(ny).add(iy).add(halfH + 0.5).mul(invH);
        for (let dx = 0; dx <= 1; dx++) {
          const ix = min(ix0.add(dx), float(nx - 1));
          const wx = dx === 0 ? float(1).sub(tx) : tx;
          const u = sx.mul(nx).add(ix).add(0.5).mul(invW);
          const vals = texture(probeTex, vec2(u, vTop));
          const mask = texture(probeTex, vec2(u, vBot));
          const valid = step(0.5, mask.r);
          const w = wx.mul(wy).mul(wz).mul(valid);
          acc = acc.add(vals.mul(w));
          tintAcc = tintAcc.add(mask.gba.mul(w));
          wSum = wSum.add(w);
        }
      }
    }

    const hasValid = step(1e-4, wSum);
    const safeW = max(wSum, float(1e-4));
    const norm = acc.div(safeW);
    const rawTint = mix(vec3(1, 1, 1), tintAcc.div(safeW), hasValid);
    // The colour that painted walls and floors throw, without their brightness
    const tintMax = max(max(rawTint.r, rawTint.g), max(rawTint.b, float(0.25)));
    const bleed = mix(vec3(1, 1, 1), rawTint.div(tintMax), float(bleedStrength));
    const skyRaw = mix(float(Math.max(0.28, minSkyFloor)), norm.r, hasValid);
    const skyV = max(skyRaw, float(minSkyFloor));
    const noonV = norm.g.mul(hasValid);
    const duskV = norm.b.mul(hasValid);
    const lampV = norm.a.mul(hasValid);

    const sky = lu.uSkyColor.mul(skyV).mul(0.84).mul(mix(vec3(1, 1, 1), bleed, float(0.55)));
    const sunNoon = lu.uNoonBounceColor.mul(noonV).mul(1.12).mul(bleed);
    const sunDusk = lu.uDuskBounceColor.mul(duskV).mul(1.22).mul(bleed);
    const lamp = lu.uLampColor.mul(lampV).mul(1.38);
    const indoor = sky.add(sunNoon).add(sunDusk).add(lamp).mul(gain);
    const outdoor = lu.uSkyColor.mul(float(outsideSky));
    return clamp(mix(outdoor, indoor, reach).mul(lu.uBakedMix), 0, 2.5);
  })();
}

/**
 * Light a mesh without a lightmap (a car, a person, a pillar) from a grid of probes. It takes the material's
 * `emissiveNode`: a material that already glows adds `createBakedProbeIrradianceNode(...)` times its colour itself.
 */
export function applyBakedProbeLight(
  mat: THREE.MeshStandardNodeMaterial,
  probeTex: THREE.Texture,
  grid: BakedProbeGridData,
  lu: BakedLightUniforms,
  albedoHex: number,
  opts: BakedProbeSampleOptions = {},
): void {
  const alb = new THREE.Color(albedoHex);
  const albNode = vec3(alb.r, alb.g, alb.b);
  const irr = createBakedProbeIrradianceNode(probeTex, grid, lu, positionWorld, normalWorldGeometry, opts);
  mat.emissiveNode = clamp(irr.mul(albNode), 0, 2.5) as N;
}

/**
 * Light a wall or a floor from the lightmap with 1 texture read. It takes the material's `emissiveNode`, and holds what
 * its channels hold (`lightBaker.ts`): no real light, flat sky light included, should do the same work.
 */
export function applyBakedLightEmissive(
  mat: THREE.MeshStandardNodeMaterial,
  atlasTex: THREE.Texture,
  albedoHex: number,
  lu: BakedLightUniforms,
  /** Secondary UV index (`uv1`) — default `uv(1)` so base color maps keep `uv(0)`. */
  uvIndex = 1,
): void {
  const alb = new THREE.Color(albedoHex);
  const albNode = vec3(alb.r, alb.g, alb.b);
  mat.emissiveNode = Fn(() => {
    const lm = texture(atlasTex, uv(uvIndex));
    const sky = lu.uSkyColor.mul(max(lm.r, float(0.06))).mul(0.84);
    const sunNoon = lu.uNoonBounceColor.mul(lm.g).mul(1.15);
    const sunDusk = lu.uDuskBounceColor.mul(lm.b).mul(1.25);
    const lamp = lu.uLampColor.mul(lm.a).mul(1.38);
    const total = sky.add(sunNoon).add(sunDusk).add(lamp).mul(albNode).mul(lu.uBakedMix);
    return clamp(total, 0, 2.5);
  })() as N;
}
