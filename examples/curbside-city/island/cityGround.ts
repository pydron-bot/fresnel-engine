/**
 * The City's grounds between its roads as the original draws them (`render/island/cityLotGlsl.ts` `cityLot`, read
 * per zone by `islandGround.ts`'s urban branch), ported 1:1 in TSL: the yards between the buildings (grubby concrete
 * with joints), the parks (mown lawn, gravel paths, a flower bed, the odd basketball court), the plazas (two-tone
 * slabs, a dark border, the fountain's basin) and the car parks (asphalt, white bays in double rows), each darkened
 * by the buildings' contact shadows. One mesh for the zones; the yards are the ground's (`islandGround.ts`).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { addWorldLight, type CityMapFile } from '../../../src/kits/urban/index';
import { cityZoneOtherNative, cityZoneParkNative } from './cityGroundNative';
import { islandEnv, srgb, ubFbm, ubLine, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, dot, float, floor, fract, fwidth, length, max, mix, normalize, positionWorld, texture, vec2, vec3, vec4 } = TSL as any;

/** `URBAN_GROUNDS` order (the zones' kinds). */
const KINDS: Record<string, number> = { paved: 0, park: 1, plaza: 2, carpark: 3, waste: 4 };

/** The buildings' contact shadows and their square (min x, min z, side). */
export interface CityAo { tex: THREE.DataTexture; info: [number, number, number] }

type ParkTiles = { grass?: THREE.Texture; soil?: THREE.Texture };
const parkTiles = new WeakMap<THREE.Material, ParkTiles>();

/** Attach before warm-up. Each world owns its textures, including when two previews coexist. */
export function setParkTiles(scene: THREE.Object3D, tiles: ParkTiles) {
  const mesh = scene.getObjectByName('city-zones') as THREE.Mesh | undefined;
  if (Array.isArray(mesh?.material)) parkTiles.set(mesh.material[0], tiles);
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
export function buildCityZones(map: CityMapFile, ao: CityAo | null, y = 0.058): THREE.Mesh | null {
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
    const w = positionWorld.xz;
    const dw = fwidth(w);
    const px = max(dw.x, dw.y);
    const lp = w.sub(aZone.xy);
    const hl = aZone.zw;
    const aoVal = aoAt(ao, w);
    if (park) {
      mat.colorNode = TSL.Fn(() => {
        const maps = parkTiles.get(mat);
        const hasGrass = maps?.grass ? float(1) : float(0);
        const grassMap = maps?.grass ? texture(maps.grass, w.mul(0.25)).rgb : vec3(0);
        const hasSoil = maps?.soil ? float(1) : float(0);
        const soilMap = maps?.soil ? texture(maps.soil, w.mul(0.5)).rgb : vec3(0);
        return vec4(cityZoneParkNative(w, lp, hl, aKind.y, px, length(dw), aoVal, hasGrass, grassMap, hasSoil, soilMap), 1);
      })();
    } else {
      mat.colorNode = vec4(cityZoneOtherNative(w, lp, hl, floor(aKind.x.add(0.5)), aKind.y, vec3(aKind.z, aKind.w, aFount.x), px, aoVal), 1);
    }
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
