/**
 * Rooms behind a city's windows: real window openings on `MapCityBuilder`'s walls, in place of the tiled texture. Every window is set back in the
 * wall, so its reveal shows from the side; behind the glass is a room (walls, floor, ceiling, curtains) found by
 * following the view ray, and the glass mirrors the sky. All of it is arithmetic in the wall's own shader: no texture
 * reads, no extra draws and no extra triangles, on every tier. Windows are laid out per wall in whole bays and floors,
 * so none is cut by a corner or the roof.
 *
 * It goes under the features the city builder put on the material (ground occlusion, blast craters, mist, lamps),
 * which keep working over it. `finishBuildings` must run before the materials first compile.
 */
import { allAtOnce, type Steps } from '../core/steps';
import * as T from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, dot, float, floor, Fn, fract, fwidth, int, mat4, max, min, mix, mod,
  normalWorldGeometry, normalize, positionWorld, pow, round, select, smoothstep, step, uniform, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { interiorRoom } from './interiorRoom';
import { powerAt, worldLight, worldNoise } from './worldLight';
import { fx, fxHash, type Feature } from '../webgpu/core/shaderfx';
import { declareTwinShape } from '../webgpu/core/twinShape';

/** TSL graphs mix node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Height of the ground floor, m: the storefront kit (`facades.ts`) stands 3.2 m tall in front of it. */
export const GROUND_FLOOR = 3.3;
/** Plain wall kept over the top floor's windows, m. */
export const FRIEZE = 0.3;
export const FACADE_FEATURE = 'facade-rooms';

/** A building's footprint, m: its walls stand on these lines. */
export interface BuildingBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Which faces front a street, a bit per side (0 −z, 1 +x, 2 +z, 3 −x): they leave the ground floor to its shops. */
  street: number;
  /** Seeds its rooms. */
  lot: number;
}

export type FacadeKind = 'plaster' | 'glass' | 'brick';
const KINDS: Readonly<Record<string, FacadeKind>> = {
  'fe-city-bldg-pbr-ao': 'plaster',
  'fe-city-glass-pbr-ao': 'glass',
  'fe-city-brick-pbr-ao': 'brick',
};
/** The width each kind of window bay aims for, m (then fitted to the wall). */
const BAY: Readonly<Record<FacadeKind, number>> = { plaster: 3.1, glass: 2.6, brick: 2.5 };
const KIND_CODE: Readonly<Record<FacadeKind, number>> = { plaster: 0, glass: 1, brick: 2 };
const facadeKindCodes = new WeakMap<T.Material, number>();
const facadeWalls = new WeakMap<T.Material, N>();
let sharedFacadeKind: N = null;

/** Shared per-material uniform node (0 plaster, 1 glass, 2 brick) so all three facade kinds compile once. */
export function facadeKindNode(): N {
  if (!sharedFacadeKind) {
    sharedFacadeKind = (uniform(0) as N)
      .onReference(({ material }: { material: T.Material }) => material)
      .onObjectUpdate(({ material }: { material: T.Material }) => facadeKindCodes.get(material) ?? 0);
  }
  return sharedFacadeKind;
}

/** Solid-wall mask node (1 wall, 0 glass pane) stored outside `userData` so `twinShape` can share facade builds. */
export function facadeWallOf(m: T.Material): N | undefined {
  return facadeWalls.get(m);
}

export interface WallLayout {
  bays: number;
  /** Width of a bay, m. */
  bay: number;
  /** Floors with windows over the ground floor (0: a plain parapet wall). */
  floors: number;
}

/** Whole bays and floors for a wall `width` × `height` m. */
export function wallLayout(width: number, height: number, kind: FacadeKind): WallLayout {
  const bays = Math.max(1, Math.round(width / BAY[kind]));
  const upper = height - GROUND_FLOOR - FRIEZE;
  return { bays, bay: width / bays, floors: upper < 1.5 ? 0 : Math.max(1, Math.round(upper / 3.1)) };
}

const faceKey = (x: number, z: number, nx: number, nz: number) =>
  `${Math.round(x * 10)},${Math.round(z * 10)},${Math.round(nx)},${Math.round(nz)}`;

/** Which face of which building each wall is, by where its middle stands. */
function wallsOf(buildings: readonly BuildingBox[]): Map<string, { street: boolean; seed: number }> {
  const streets = new Map<string, { street: boolean; seed: number }>();
  for (const b of buildings) {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const seed = (b.lot * 73 + 19) & 255;
    const sides: [number, number, number, number][] = [[cx, b.minZ, 0, -1], [b.maxX, cz, 1, 0], [cx, b.maxZ, 0, 1], [b.minX, cz, -1, 0]];
    sides.forEach(([x, z, nx, nz], s) => streets.set(faceKey(x, z, nx, nz), { street: (b.street & (1 << s)) !== 0, seed }));
  }
  return streets;
}

/**
 * Give a merged mesh of buildings (`BoxGeometry` each: four vertices a face, or six once
 * it has no index) its wall layout: `aFace` = the position
 * along the wall in bays, a bay's width, the wall's height, and a packed code (seed 0–255, +256 on a street, +512 per
 * floor). Whole numbers survive interpolation when the shader rounds them.
 */
export function layOutWalls(geometry: T.BufferGeometry, kind: FacadeKind, buildings: readonly BuildingBox[], streets = wallsOf(buildings)): number {
  const pos = geometry.getAttribute('position'), nrm = geometry.getAttribute('normal');
  const face = new Float32Array(pos.count * 4);
  const per = geometry.index ? 4 : 6;
  let walls = 0;
  for (let v = 0; v + per <= pos.count; v += per) {
    if (Math.abs(nrm.getY(v)) > 0.5) continue;
    const nx = nrm.getX(v), nz = nrm.getZ(v);
    let lo = Infinity, hi = -Infinity, top = 0;
    for (let i = v; i < v + per; i++) {
      const along = pos.getX(i) * nz - pos.getZ(i) * nx;
      lo = Math.min(lo, along);
      hi = Math.max(hi, along);
      top = Math.max(top, pos.getY(i));
    }
    // The wall's middle: halfway along it, on its plane.
    const out = pos.getX(v) * nx + pos.getZ(v) * nz, mid = (lo + hi) / 2;
    const x = mid * nz + out * nx, z = out * nz - mid * nx;
    const l = wallLayout(hi - lo, top, kind);
    const at = streets.get(faceKey(x, z, nx, nz));
    const seed = at?.seed ?? (Math.abs(Math.round(x * 7 + z * 13)) & 255);
    const code = seed + (at?.street ? 256 : 0) + l.floors * 512;
    for (let i = v; i < v + per; i++) {
      const along = pos.getX(i) * nz - pos.getZ(i) * nx;
      face.set([((along - lo) / (hi - lo)) * l.bays, l.bay, top, code], i * 4);
    }
    walls++;
  }
  geometry.setAttribute('aFace', new T.BufferAttribute(face, 4));
  return walls;
}

/** One evaluation a pixel: `[colour, roughness]`, `[emission, glass]`, as the columns of a matrix. */
function facade(small: boolean): N {
  const kindCode = facadeKindNode();
  return Fn(() => {
    const isGlass = step(0.5, kindCode).mul(step(kindCode, 1.5)).toVar();
    const isBrick = step(1.5, kindCode).toVar();
    const isPlaster = float(1).sub(max(isGlass, isBrick)).toVar();
    const a = attribute('aFace', 'vec4') as N;
    const bay = a.y, height = a.z;
    const code = round(a.w).toVar();
    const floors = floor(code.div(512)).toVar();
    const street = mod(floor(code.div(256)), 2).toVar();
    const seed = mod(code, 256).toVar();
    const y = positionWorld.y as N;
    const ng = normalWorldGeometry as N;

    // Pixel size on the wall, m: every edge is blended over it, and detail finer than a pixel fades to its average.
    const px = max(fwidth(a.x.mul(bay)), 0.002).toVar();
    const py = max(fwidth(y), 0.002).toVar();
    const far = smoothstep(0.16, 0.7, max(px, py)).toVar();

    // The view ray in the wall's own axes: along it, up it, and into the building.
    const ray = normalize(positionWorld.sub(cameraPosition)).toVar();
    const rx = dot(ray, vec3(ng.z, 0, ng.x.negate())).toVar();
    const ry = ray.y as N;
    const rz = max(dot(ray, ng).negate(), 0.06).toVar();

    // Which bay and floor.
    const col = floor(a.x).toVar();
    const X = fract(a.x).sub(0.5).mul(bay).toVar();
    const ground = step(y, GROUND_FLOOR).toVar();
    const rise = max(height.sub(GROUND_FLOOR + FRIEZE), 0.1).div(max(floors, 1)).toVar();
    const up = floor(y.sub(GROUND_FLOOR).div(rise)).toVar();
    const Y = mix(y.sub(GROUND_FLOOR).sub(up.mul(rise)), y, ground).toVar();
    const H = mix(rise, float(GROUND_FLOOR), ground).toVar();
    const above = float(1).sub(ground);
    const id = vec2(col.add(seed.mul(17)), up.add(ground.mul(-9)).add(seed.mul(5))).toVar();
    // Neighbouring walls of one building differ too.
    id.addAssign(vec2(floor(ng.x.add(1.5)).mul(31), floor(ng.z.add(1.5)).mul(47)));
    const h1 = fxHash(id).toVar();
    const h2 = fract(h1.mul(57.31)).toVar();
    const h3 = fract(h1.mul(173.7)).toVar();
    const style = fract(seed.mul(0.3819)).toVar();

    // The opening: half width, bottom, top (m).
    const plasterHalf = select(style.lessThan(0.35), bay.mul(0.5).sub(0.2), select(style.lessThan(0.7), float(0.98), float(0.74)));
    const upperHalf = plasterHalf.mul(isPlaster).add(bay.mul(0.5).sub(0.05).mul(isGlass)).add(float(0.56).mul(isBrick));
    const upperLow = select(style.lessThan(0.35), float(0.3), float(0.22)).mul(isPlaster).add(float(0.17).mul(isGlass)).add(float(0.2).mul(isBrick));
    const upperHigh = mix(float(0.84), float(0.95), isGlass);
    const door = step(mod(col.add(seed), 3), 0.5).mul(ground).toVar();
    const half = mix(upperHalf, mix(float(0.5), bay.mul(0.5).sub(0.22), street), ground).toVar();
    const lo = mix(rise.mul(upperLow), mix(float(1.55), mix(float(0.5), float(0.06), door), street), ground).toVar();
    const hi = mix(rise.mul(upperHigh), float(2.42), ground).toVar();
    // Service sides keep a few small windows; a low building has a plain parapet over its shop.
    const has = mix(step(0.5, floors).mul(step(up, floors.sub(0.5))), mix(step(0.55, h2), float(1), street), ground);

    const edge = (d: N, w: N): N => clamp(d.div(w).add(0.5), 0, 1);
    const inside = (x: N, v: N, inset: number | N): N => edge(half.sub(inset).sub(abs(x)), px)
      .mul(edge(v.sub(lo).sub(inset), py)).mul(edge(hi.sub(inset).sub(v), py));
    const open = inside(X, Y, 0).mul(has).toVar();

    // Follow the ray to the glass, set back in the wall.
    const back = float(0.2).mul(isPlaster).add(float(0.1).mul(isGlass)).add(float(0.24).mul(isBrick)).mul(float(1).sub(far)).div(rz);
    const gx = X.add(rx.mul(back)).toVar();
    const gy = Y.add(ry.mul(back)).toVar();
    const seen = inside(gx, gy, 0).toVar();
    const brickBars = edge(abs(gy.sub(lo.add(hi).mul(0.5))).sub(0.035), py);
    const otherBars = edge(abs(gx).sub(0.03), px).mul(edge(abs(gy.sub(mix(lo, hi, 0.72))).sub(0.025), py));
    const bars = mix(otherBars, brickBars, isBrick);
    const pane = inside(gx, gy, mix(float(0.07), float(0.04), isGlass)).mul(mix(bars, float(0.93), far)).toVar();
    const glass = open.mul(pane).toVar();

    // --- The room: a box behind the glass, as deep as it is lit (`interiorRoom.ts`).
    const night = worldLight.night as N, late = worldLight.late as N, time = worldLight.time as N;
    const hour = step(h1, night.mul(0.34).add(0.1)).mul(step(late.mul(0.85), h2));
    const shopLit = ground.mul(street).mul(step(late.mul(0.8), h2.add(0.25)));
    const lit = max(hour.mul(above), shopLit).mul(smoothstep(0.02, 0.35, night)).mul(powerAt(positionWorld.xz)).toVar();
    const rm = interiorRoom({
      gx, gy, width: bay, height: H, depth: 3.4, rx, ry, rz, h1, h2, h3, px, far, half, lo, hi, above,
      noCurtains: isGlass, blindDrop: mix(float(0.42), float(0.8), isGlass), small,
      night, time, lit, dayGain: 0.11, lampGain: 0.72, lampOrb: !small,
    });
    const lampHue = rm.lampHue;
    const interior = rm.radiance;

    // --- What the glass mirrors: the sky above, the street and the skyline opposite below it.
    const skyDay = mix(vec3(0.15, 0.19, 0.27), vec3(0.012, 0.06, 0.17), smoothstep(0, 0.45, ry));
    const skyNight = mix(vec3(0.045, 0.03, 0.08), vec3(0.009, 0.014, 0.042), smoothstep(0, 0.5, ry));
    const sky = mix(skyDay, skyNight, night);
    let mirror: N = mix(mix(vec3(0.03, 0.035, 0.055), vec3(0.012, 0.011, 0.022), night), sky, smoothstep(-0.06, 0.05, ry));
    if (!small) {
      const across = a.x.mul(bay).add(rx.div(rz).mul(16)).mul(0.11).add(seed);
      const roofs = fxHash(vec2(floor(across), 3.7)).mul(0.24).add(0.05).mul(rz.add(0.3));
      mirror = mix(mirror, mix(vec3(0.03, 0.045, 0.085), vec3(0.01, 0.01, 0.022), night), edge(roofs.sub(ry), fwidth(ry).add(0.004)).mul(step(0, ry)).mul(0.75));
    }
    // Each pane sits a little differently, so a tower's reflection breaks up from window to window.
    // At night it is the city's glow they mirror.
    mirror = mirror.mul(h2.mul(0.3).add(0.85)).mul(mix(float(1), mix(float(0.22), float(1), worldLight.cityGlow as N), night));
    const facing = pow(float(1).sub(rz), 3);
    const shine = clamp(facing.mul(0.75).add(mix(float(0.2), float(0.42), isGlass)), 0, 0.92).mul(mix(float(1), float(0.4), lit));
    const shade = mix(float(0.5), float(1), smoothstep(0, 0.42, hi.sub(gy)));
    const paneLight = mix(interior, mirror, shine).mul(shade);

    // --- The wall around it. The slot is before the wall's own paint multiplies in: other colours are divided by it.
    const own = max(vertexColor().rgb as N, vec3(0.02));
    const metres = vec2(a.x.mul(bay), y).toVar();
    const stain = worldNoise(vec2(metres.x.mul(0.55), y.mul(0.06)).add(seed)).mul(0.16).add(0.92);
    const mottle = worldNoise(metres.mul(0.9).add(seed)).mul(0.1).add(0.95);
    const baseFace: N = vec3(0.66).mul(stain).mul(mottle).toVar();
    const near = float(1).sub(smoothstep(0.012, 0.045, max(px, py)));
    // Brick coursing, plaster panel joints, and glass tower spandrels selected by `facadeKindNode()`.
    const row = floor(y.mul(11));
    const across = metres.x.mul(3.6).add(mod(row, 2).mul(0.5));
    const brickJoint = step(0.13, fract(y.mul(11))).mul(step(0.045, fract(across)));
    const brickVal = fxHash(vec2(floor(across), row)).mul(0.34).add(0.8);
    const brickFace = baseFace.mul(mix(float(0.95), mix(float(1.24), brickVal, brickJoint), near));
    const panelJoint = step(0.02, abs(Y.sub(0.03))).mul(step(0.012, abs(X.abs().sub(bay.mul(0.5)))));
    const plasterFace = baseFace.mul(mix(float(1), mix(float(0.78), float(1), panelJoint), near.mul(step(0.45, style))));
    const glassFace = mix(baseFace, vec3(0.8).mul(stain), 0.6);
    let face: N = plasterFace.mul(isPlaster).add(glassFace.mul(isGlass)).add(brickFace.mul(isBrick));
    // Sill and lintel, a course over the shops, and dirt washed down from both.
    const wide = edge(half.add(0.12).sub(abs(X)), px).mul(has);
    const sill = wide.mul(edge(lo.sub(Y), py)).mul(edge(Y.sub(lo.sub(0.13)), py));
    const lintel = wide.mul(edge(Y.sub(hi), py)).mul(edge(hi.add(0.14).sub(Y), py));
    const streak = wide.mul(smoothstep(0.75, 0, lo.sub(0.13).sub(Y))).mul(step(Y, lo.sub(0.13)));
    const trimOn = mix(float(1), ground, isGlass);
    face = face.mul(mix(float(1), float(0.86), streak.mul(trimOn)));
    face = mix(face, vec3(mix(float(0.86), float(0.92), isBrick)), max(sill, lintel).mul(trimOn).mul(0.85));
    face = face.mul(mix(float(1), float(0.6), edge(y.sub(GROUND_FLOOR - 0.12), py).mul(edge(float(GROUND_FLOOR).sub(y), py)).mul(0.8)));
    // The stall riser under a shop's window and its painted fascia, seen past the storefront kit's reach.
    const accent = select(style.lessThan(0.25), vec3(0.02, 0.2, 0.24), select(style.lessThan(0.5), vec3(0.42, 0.06, 0.12), select(style.lessThan(0.75), vec3(0.09, 0.07, 0.3), vec3(0.6, 0.32, 0.08))));
    const fascia = ground.mul(street).mul(edge(Y.sub(2.52), py)).mul(edge(float(3.08).sub(Y), py));
    const riser = ground.mul(street).mul(edge(lo.sub(Y), py)).mul(float(1).sub(door));
    const painted = max(fascia, riser);
    face = mix(face, accent.div(own), painted);

    // The reveal: dark under the lintel, mid at the sides, light on the sill.
    const reveal = select(gy.greaterThan(hi), float(0.3), select(gy.lessThan(lo), float(1.05), float(0.56)));
    const barPlaster = mix(vec3(0.6, 0.6, 0.58), vec3(0.035, 0.045, 0.06), step(0.5, style));
    const barBrick = mix(vec3(0.62, 0.58, 0.5), vec3(0.05, 0.09, 0.08), step(0.5, style));
    const bar = barPlaster.mul(isPlaster).add(vec3(0.2, 0.23, 0.27).mul(isGlass)).add(barBrick.mul(isBrick)).div(own);
    const hole = mix(face.mul(reveal), bar, seen);
    const solid = mix(face, hole, open);
    const colour: N = mix(solid, vec3(0.018, 0.022, 0.03).div(own), glass);
    const rough: N = mix(mix(mix(float(0.88), float(0.55), isGlass), float(0.45), max(open.mul(seen), painted.mul(0.8))), float(0.16), glass);
    // A lit shop front washes its own reveal and sill.
    const spill = open.mul(float(1).sub(pane)).mul(lit).mul(0.1);
    const glow: N = paneLight.mul(glass).add(lampHue.mul(spill));
    return mat4(vec4(colour, rough), vec4(glow, glass), vec4(0), vec4(0));
  })();
}

function roomsFeature(small: boolean): { feature: Feature; wall: N } {
  const f = facade(small);
  const solid = float(1).sub((f.element(int(1)) as N).w);
  return {
    wall: solid,
    feature: {
      id: FACADE_FEATURE,
      shape: small ? 'sm' : 'lg',
      slots: {
        color: () => vec4((f.element(int(0)) as N).xyz, 1),
        roughness: () => (f.element(int(0)) as N).w,
        emissive: () => (f.element(int(1)) as N).xyz,
      },
    },
  };
}

/** Put a building material's windows under the features it already has, and drop the tiled window texture's. */
export function finishFacadeMaterial(m: T.MeshStandardNodeMaterial, kind: FacadeKind, small: boolean): void {
  const set = fx(m);
  if (set.has(FACADE_FEATURE)) return;
  const kept = set.features().filter((f) => f.id !== 'living-windows');
  for (const id of set.ids()) set.remove(id);
  // The builder owns and disposes these textures.
  m.map = m.roughnessMap = m.bumpMap = m.emissiveMap = null;
  m.metalness = 0;
  facadeKindCodes.set(m, KIND_CODE[kind]);
  const { feature, wall } = roomsFeature(small);
  facadeWalls.set(m, wall);
  set.add(feature);
  for (const f of kept) set.add(f);
  declareTwinShape(m, `fe-city-facade-${small ? 'sm' : 'lg'}`);
}

/** Every City wall under `root`; returns how many walls were laid out, by kind. */
export const finishBuildings = (root: T.Object3D, buildings: readonly BuildingBox[], small: boolean): Record<FacadeKind, number> => allAtOnce(finishBuildingSteps(root, buildings, small));

/** {@link finishBuildings} in small steps. */
export function* finishBuildingSteps(root: T.Object3D, buildings: readonly BuildingBox[], small: boolean): Steps<Record<FacadeKind, number>> {
  const walls: Record<FacadeKind, number> = { plaster: 0, glass: 0, brick: 0 };
  const meshes: T.Mesh[] = [];
  root.traverse((o) => void ((o as T.Mesh).isMesh && meshes.push(o as T.Mesh)));
  const streets = wallsOf(buildings);
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) continue;
    const kind = KINDS[mesh.material.name];
    if (!kind || !(mesh.material instanceof T.MeshStandardNodeMaterial)) continue;
    walls[kind] += layOutWalls(mesh.geometry, kind, buildings, streets);
    finishFacadeMaterial(mesh.material, kind, small);
    yield 'the walls: rooms behind the windows';
  }
  return walls;
}

