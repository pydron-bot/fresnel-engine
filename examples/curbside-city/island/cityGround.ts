/**
 * The City's grounds between its roads as the original draws them (`render/island/cityLotGlsl.ts` `cityLot`, read
 * per zone by `islandGround.ts`'s urban branch), ported 1:1 in TSL: the yards between the buildings (grubby concrete
 * with joints), the parks (mown lawn, gravel paths, a flower bed, the odd basketball court), the plazas (two-tone
 * slabs, a dark border, the fountain's basin) and the car parks (asphalt, white bays in double rows), each darkened
 * by the buildings' contact shadows. One mesh for the zones; the yards are the ground's (`islandGround.ts`).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { addWorldLight, worldLight, type CityMapFile } from '../../../src/kits/urban/index';
import { registerPrewarmTextures } from '../../../src/webgpu/core/prewarmTextures';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { applyReactGroundToTerrainColor } from './reactGroundHook';
import { cityLawn } from './grassTsl';
import { islandEnv, srgb, ubBand, ubCloudShade, ubFbm, ubHash, ubLine, ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, atan, attribute, dot, float, floor, fract, fwidth, If, length, max, min, mix, mod, normalize, positionWorld, select, sin, smoothstep, step, texture, vec2, vec3, vec4 } = TSL as any;

/** `URBAN_GROUNDS` order (the zones' kinds). */
const KINDS: Record<string, number> = { paved: 0, park: 1, plaza: 2, carpark: 3, waste: 4 };

/** The buildings' contact shadows and their square (min x, min z, side). */
export interface CityAo { tex: THREE.DataTexture; info: [number, number, number] }

type ParkTiles = { grass?: THREE.Texture; soil?: THREE.Texture };
const parkTiles = new WeakMap<THREE.Material, ParkTiles>();

/** Attach before warm-up. Each world owns its textures, including when two previews coexist. */
export function setParkTiles(scene: THREE.Object3D, tiles: ParkTiles) {
  const mesh = scene.getObjectByName('city-zones') as THREE.Mesh | undefined;
  if (Array.isArray(mesh?.material)) {
    parkTiles.set(mesh.material[0], tiles);
    registerPrewarmTextures(mesh.material[0], tiles.grass, tiles.soil);
  }
}

/** `cityLot(w, lp, hl, kind, seed, fount, px)`: a zone's ground at w, lp from its middle, hl its half size. */
function cityLotPark(w: N, lp0: N, hl: N, seed: N, px: N, maps?: ParkTiles, reactGround: ReactingGround | null = null): N {
  const q = abs(lp0);
  const edge = max(q.x.sub(hl.x), q.y.sub(hl.y)).toVar();
  const lp = lp0.toVar();
  // World-space UVs keep blades and gravel at the same scale along both axes.
  // Sample outside conditional branches so GPU derivatives are valid on the path edges.
  const turf = maps?.grass ? texture(maps.grass, w.mul(0.25)).rgb : null;
  const mulch = maps?.soil ? texture(maps.soil, w.mul(0.5)).rgb.toVar() : null;
  const c = turf
    ? turf.mul(vec3(0.76, 0.93, 0.81)).mul(ubNoise(w.mul(0.16)).mul(0.4).add(0.82)).toVar()
    : cityLawn(w, lp.x, 0).toVar();
  const ring = ubBand(edge, -3.4, -1.8, px);
  const diag = ubLine(abs(lp.x).sub(abs(lp.y)), 1.1, px).mul(step(edge, -2));
  const bed = length(lp).toVar();
  const path = max(ring, diag).mul(step(5.6, bed));
  const bedEdge = ubBand(bed, 5, 5.6, px);
  const gravelMix = max(path, bedEdge).toVar();
  If(gravelMix.greaterThan(0.001), () => {
    const stone = srgb(0.64, 0.55, 0.42).mul(ubNoise(w.mul(3)).mul(0.2).add(0.88));
    const gravel = mulch ? stone.mul(mulch.g.mul(8).add(0.75).clamp(0.62, 1.34)) : stone;
    c.assign(mix(c, gravel, gravelMix));
  });
  const bedFill = ubBand(bed, 2.2, 5, px).toVar();
  If(bedFill.greaterThan(0.001), () => {
    const soil = mulch ?? srgb(0.29, 0.2, 0.13).mul(ubNoise(w.mul(6)).mul(0.48).add(0.76));
    c.assign(mix(c, soil, bedFill));
  });
  const soft = float(1).toVar();
  If(fract(seed.mul(7.13)).lessThan(0.22), () => {
    const cp = vec2(lp.x, lp.y.sub(select(fract(seed.mul(3.31)).lessThan(0.5), float(15), float(-15)))).toVar();
    const cq = abs(cp).toVar();
    const apron = ubLine(cq.x, 13, px).mul(ubLine(cq.y, 8, px));
    const court = ubLine(cq.x, 11.4, px).mul(ubLine(cq.y, 6.6, px)).toVar();
    const surf = mix(srgb(0.24, 0.34, 0.5), srgb(0.62, 0.38, 0.28), court).toVar();
    const lw = 0.06;
    const lines = ubLine(abs(cq.x.sub(11.4)), lw, px).mul(step(cq.y, 6.66))
      .add(ubLine(abs(cq.y.sub(6.6)), lw, px).mul(step(cq.x, 11.46)))
      .add(ubLine(cp.x, lw, px).mul(step(cq.y, 6.6)))
      .add(ubLine(abs(length(cp).sub(1.8)), lw, px))
      .add(ubLine(abs(cq.y.sub(2.45)), lw, px).mul(step(11.4 - 5.8, cq.x)).mul(step(cq.x, 11.4)))
      .add(ubLine(abs(cq.x.sub(11.4 - 5.8)), lw, px).mul(step(cq.y, 2.45)))
      .add(ubLine(abs(length(vec2(cq.x.sub(10.2), cp.y)).sub(6.75)), lw, px).mul(step(cq.x, 10.2)).mul(step(cq.y, 6.6)));
    surf.assign(mix(surf, srgb(0.86, 0.86, 0.82), min(1, lines).mul(court)));
    c.assign(mix(c, surf, apron));
    soft.assign(float(1).sub(apron));
  });
  return reactGround ? applyReactGroundToTerrainColor(reactGround, c, w, smoothstep(0.05, 0.4, islandEnv.snow), soft) : c;
}

/** Non-park city zones: plaza (2), car park (3), waste (4). */
function cityLotOther(w: N, lp0: N, hl: N, kind: N, seed: N, fount: N, px: N): N {
  const q = abs(lp0);
  const edge = max(q.x.sub(hl.x), q.y.sub(hl.y)).toVar();
  const c = vec3(0).toVar();
  const lp = lp0.toVar();
  If(kind.lessThan(2.5), () => {
    const cell = floor(lp.div(2)).toVar();
    const fr = fract(lp.div(2));
    const slab = ubLine(fr.x.sub(0.5), 0.485, px.div(2)).mul(ubLine(fr.y.sub(0.5), 0.485, px.div(2)));
    c.assign(select(mod(cell.x.add(cell.y), 2).lessThan(0.5), srgb(0.72, 0.68, 0.6), srgb(0.6, 0.56, 0.5)));
    c.mulAssign(ubHash(cell).mul(0.08).add(0.95).mul(float(1).sub(float(1).sub(slab).mul(0.25))));
    c.assign(mix(c, srgb(0.42, 0.4, 0.38), ubBand(edge, -1.2, 1, px)));
    If(fount.z.greaterThan(0.5), () => {
      lp.subAssign(fount.xy);
      const rr = length(lp).toVar();
      const spokes = step(0.5, fract(atan(lp.y, lp.x).mul(3.8197))).mul(0.4).add(0.6);
      c.assign(mix(c, srgb(0.5, 0.5, 0.52), ubBand(rr, 6, 8, px).mul(spokes)));
      const water = float(1).sub(smoothstep(float(4.4).sub(px), px.add(4.4), rr));
      const ripple = sin(rr.mul(5).sub(worldLight.time.mul(2.2))).mul(0.5).add(0.5);
      c.assign(mix(c, srgb(0.78, 0.76, 0.72), ubBand(rr, 4.4, 5, px)));
      c.assign(mix(c, srgb(0.12, 0.3, 0.38).mul(ripple.mul(0.25).add(0.85)), water));
    });
  }).ElseIf(kind.greaterThan(3.5), () => {
    const n1 = ubFbm(w.mul(0.18));
    const n2 = ubNoise(w.mul(1.3).add(seed.mul(17))).toVar();
    const dirt = mix(srgb(0.36, 0.3, 0.23), srgb(0.47, 0.41, 0.33), n1);
    const gravel = srgb(0.52, 0.5, 0.46).mul(ubHash(floor(w.mul(4))).mul(0.25).add(0.85));
    c.assign(mix(dirt, gravel, smoothstep(0.55, 0.75, ubFbm(w.mul(0.09).add(3)))));
    const weeds = smoothstep(0.5, 0.72, ubFbm(w.mul(0.33).add(seed.mul(5)))).mul(n2.mul(0.45).add(0.55)).toVar();
    c.assign(mix(c, srgb(0.27, 0.34, 0.15).mul(n2.mul(0.3).add(0.8)), weeds.mul(0.85)));
  }).Else(() => {
    // Car park: asphalt with white bays in double rows either side of aisles.
    const base = srgb(0.32, 0.33, 0.35).mul(ubFbm(w.mul(0.2)).mul(0.15).add(0.9)).toVar();
    const span = hl.sub(1.5).toVar();
    const inside = step(edge, -1.5).toVar();
    const rowCoord = mod(lp.y.add(span.y), 16).toVar();
    const inBays = ubBand(rowCoord, 0, 5, px).add(ubBand(rowCoord, 11, 16, px)).toVar();
    const sep = ubLine(fract(lp.x.add(span.x).div(2.6)).sub(0.5), 0.48, px.div(2.6));
    const ends = ubLine(rowCoord.sub(5), 0.06, px).add(ubLine(rowCoord.sub(11), 0.06, px));
    const paint = float(1).sub(sep).mul(inBays).add(ends).clamp(0, 1).mul(inside).mul(ubNoise(w.mul(3)).mul(0.25).add(0.75));
    const bayU = fract(lp.x.add(span.x).div(2.6)).sub(0.5).mul(2.6);
    const bayV = select(rowCoord.lessThan(8), rowCoord.sub(3.7), rowCoord.sub(12.3));
    const bay = vec2(floor(lp.x.add(span.x).div(2.6)), floor(lp.y.add(span.y).div(8)));
    const stain = float(1).sub(smoothstep(0.3, 1, length(vec2(bayU.div(0.55), bayV.div(0.8))).add(ubNoise(w.mul(3)).mul(0.2))))
      .mul(step(ubHash(bay.add(seed.mul(61))), 0.55)).mul(inBays).mul(inside);
    base.mulAssign(float(1).sub(stain.mul(0.2)));
    c.assign(mix(base, srgb(0.86, 0.85, 0.8), paint));
  });
  return c;
}

/** The contact shadows at w. */
const aoAt = (ao: CityAo | null, w: N): N => (ao ? texture(ao.tex, w.sub(vec2(ao.info[0], ao.info[1])).div(ao.info[2])).r : float(1));

/** Wet: everything darker in the rain. */
const wetDark = (c: N): N => c.mul(float(1).sub(islandEnv.wetness.mul(0.25)));

/** The yards' ground at w (the City's paved ground between its zones and buildings), darkened round the buildings. */
export function cityYardColour(w: N, px: N, ao: CityAo | null): N {
  // Direct kind=0 (`paved`) expression instead of calling `cityLot` (avoids compiling park/plaza/waste/carpark branches into islandGround).
  const fr = fract(w.div(4));
  const slab = ubLine(fr.x.sub(0.5), 0.496, px.div(4)).mul(ubLine(fr.y.sub(0.5), 0.496, px.div(4)));
  const paved = srgb(0.46, 0.45, 0.43).mul(ubFbm(w.mul(0.3)).mul(0.2).add(0.85)).mul(float(1).sub(float(1).sub(slab).mul(0.3)));
  return wetDark(paved.mul(mix(0.5, 1, aoAt(ao, w))));
}

/** The map's parks, plazas and car parks, one multi-material mesh split by park vs paved zones (null on a map with none). */
export function buildCityZones(map: CityMapFile, ao: CityAo | null, y = 0.058, reactGround: ReactingGround | null = null): THREE.Mesh | null {
  const buckets = [
    { pos: [] as number[], z0: [] as number[], z1: [] as number[], z2: [] as number[] }, // 0: park
    { pos: [] as number[], z0: [] as number[], z1: [] as number[], z2: [] as number[] }, // 1: plaza, carpark, waste
  ];
  const fountains = (map.fountains ?? []) as ReadonlyArray<{ x: number; z: number }>;
  for (const s of map.surfaces) {
    const kind = KINDS[s.kind];
    if (kind === undefined || kind === 0 || s.poly.length < 3) continue;
    const b = buckets[kind === 1 ? 0 : 1];
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of s.poly) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const f = kind === 2 ? fountains.find((q) => q.x >= minX && q.x <= maxX && q.z >= minZ && q.z <= maxZ) : undefined;
    const contour = s.poly.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) {
      // Wound to face up (+y): clockwise in (x, z) seen from above.
      const [a, bPt, c] = t.map((i) => contour[i]);
      const cross = (bPt.x - a.x) * (c.y - a.y) - (bPt.y - a.y) * (c.x - a.x);
      for (const p of cross > 0 ? [a, c, bPt] : [a, bPt, c]) {
        b.pos.push(p.x, y, p.y);
        b.z0.push(cx, cz, (maxX - minX) / 2, (maxZ - minZ) / 2);
        b.z1.push(kind, s.seed ?? 0.5, f ? f.x - cx : 0, f ? f.z - cz : 0);
        b.z2.push(f ? 1 : 0, 0, 0, 0);
      }
    }
  }
  const parkVerts = buckets[0].pos.length / 3;
  const otherVerts = buckets[1].pos.length / 3;
  if (parkVerts + otherVerts === 0) return null;
  const pos = [...buckets[0].pos, ...buckets[1].pos];
  const z0 = [...buckets[0].z0, ...buckets[1].z0];
  const z1 = [...buckets[0].z1, ...buckets[1].z1];
  const z2 = [...buckets[0].z2, ...buckets[1].z2];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  geo.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(z0), 4));
  geo.setAttribute('aZoneKind', new THREE.BufferAttribute(new Float32Array(z1), 4));
  geo.setAttribute('aZoneFount', new THREE.BufferAttribute(new Float32Array(z2), 4));
  if (parkVerts > 0) geo.addGroup(0, parkVerts, 0);
  if (otherVerts > 0) geo.addGroup(parkVerts, otherVerts, 1);

  const makeZoneMat = (name: string, park: boolean): THREE.MeshStandardNodeMaterial => {
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    mat.name = name;
    mat.userData.prePassSkipColor = true;
    const aZone = attribute('aZone', 'vec4') as N;
    const aKind = attribute('aZoneKind', 'vec4') as N;
    const aFount = attribute('aZoneFount', 'vec4') as N;
    mat.colorNode = TSL.Fn(() => {
      const w = positionWorld.xz.toVar();
      const dw = fwidth(w);
      const px = max(dw.x, dw.y).toVar();
      const c = park
        ? cityLotPark(w, w.sub(aZone.xy), aZone.zw, aKind.y, px, parkTiles.get(mat), reactGround)
        : cityLotOther(w, w.sub(aZone.xy), aZone.zw, floor(aKind.x.add(0.5)), aKind.y, vec3(aKind.z, aKind.w, aFount.x), px);
      return vec4(wetDark(c.mul(mix(0.5, 1, aoAt(ao, w)))).mul(ubCloudShade(w)), 1);
    })();
    addWorldLight(mat, { sirens: true, blasts: true });
    return mat;
  };
  const mats = [makeZoneMat('curbside-zones-park', true), makeZoneMat('curbside-zones-paved', false)];
  const mesh = new THREE.Mesh(geo, mats);
  mesh.name = 'city-zones';
  mesh.receiveShadow = true;
  void dot; void normalize;
  return mesh;
}
