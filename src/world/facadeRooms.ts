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
  normalWorldGeometry, normalize, positionWorld, pow, round, select, sin, smoothstep, step, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { powerAt, worldLight, worldNoise } from './worldLight';
import { fx, fxHash, type Feature } from '../webgpu/core/shaderfx';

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
function facade(kind: FacadeKind, small: boolean): N {
  return Fn(() => {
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
    const upperHalf = kind === 'glass' ? bay.mul(0.5).sub(0.05)
      : kind === 'brick' ? float(0.56)
        : select(style.lessThan(0.35), bay.mul(0.5).sub(0.2), select(style.lessThan(0.7), float(0.98), float(0.74)));
    const upperLow = kind === 'glass' ? float(0.17) : kind === 'brick' ? float(0.2) : select(style.lessThan(0.35), float(0.3), float(0.22));
    const upperHigh = kind === 'glass' ? float(0.95) : float(0.84);
    const door = step(mod(col.add(seed), 3), 0.5).mul(ground).toVar();
    const half = mix(upperHalf, mix(float(0.5), bay.mul(0.5).sub(0.22), street), ground).toVar();
    const lo = mix(rise.mul(upperLow), mix(float(1.55), mix(float(0.5), float(0.06), door), street), ground).toVar();
    const hi = mix(rise.mul(upperHigh), float(2.42), ground).toVar();
    // Service sides keep a few small windows; a low building has a plain parapet over its shop.
    const has = mix(step(0.5, floors).mul(step(up, floors.sub(0.5))), mix(step(0.55, h2), float(1), street), ground);

    const edge = (d: N, w: N): N => clamp(d.div(w).add(0.5), 0, 1);
    const inside = (x: N, v: N, inset: number): N => edge(half.sub(inset).sub(abs(x)), px)
      .mul(edge(v.sub(lo).sub(inset), py)).mul(edge(hi.sub(inset).sub(v), py));
    const open = inside(X, Y, 0).mul(has).toVar();

    // Follow the ray to the glass, set back in the wall.
    const back = float(kind === 'glass' ? 0.1 : kind === 'brick' ? 0.24 : 0.2).mul(float(1).sub(far)).div(rz);
    const gx = X.add(rx.mul(back)).toVar();
    const gy = Y.add(ry.mul(back)).toVar();
    const seen = inside(gx, gy, 0).toVar();
    const bars = kind === 'brick'
      ? edge(abs(gy.sub(lo.add(hi).mul(0.5))).sub(0.035), py)
      : edge(abs(gx).sub(0.03), px).mul(edge(abs(gy.sub(mix(lo, hi, 0.72))).sub(0.025), py));
    const pane = inside(gx, gy, kind === 'glass' ? 0.04 : 0.07).mul(mix(bars, float(0.93), far)).toVar();
    const glass = open.mul(pane).toVar();

    // --- The room: a box behind the glass, as deep as it is lit.
    const D = 3.4;
    const sx = select(rx.lessThan(0), float(-1), float(1));
    const tx = bay.mul(0.5).mul(sx).sub(gx).div(max(abs(rx), 0.001).mul(sx));
    const ty = select(ry.lessThan(0), gy.div(max(ry.negate(), 0.001)), H.sub(gy).div(max(ry, 0.001)));
    const tz = float(D).div(rz);
    const t = max(min(min(tx, ty), tz), 0).toVar();
    const hx: N = gx.add(rx.mul(t)).toVar(), hy: N = gy.add(ry.mul(t)).toVar(), hz: N = rz.mul(t).toVar();
    const isBack = step(tz.sub(0.001), t), isLevel = step(ty.sub(0.001), t).mul(float(1).sub(isBack));
    const paint = mix(vec3(0.78, 0.6, 0.42), mix(vec3(0.46, 0.62, 0.62), vec3(0.7, 0.42, 0.4), step(0.72, h2)), step(0.45, h2)).toVar();
    // On the far wall: a framed picture or a run of shelves, and a sofa or counter low down.
    let decor: N = vec3(1);
    if (!small) {
      const frame = step(abs(hx.sub(h3.sub(0.5).mul(1.1))), 0.42).mul(step(abs(hy.sub(H.mul(0.6))), 0.3));
      const shelf = step(0.24, fract(hy.mul(2.4))).mul(step(0.12, fract(hx.mul(3.1)))).mul(0.5).add(0.5);
      decor = mix(vec3(1), mix(vec3(0.35, 0.5, 0.75), vec3(1.2, 0.8, 0.35), h3), frame);
      decor = mix(decor, vec3(0.55, 0.42, 0.34).mul(shelf).mul(1.5), step(0.62, h3).mul(step(hy, H.mul(0.72))));
    }
    const low = step(hy, 0.85).mul(step(abs(hx.sub(h2.sub(0.5))), 0.85)).mul(isBack);
    const wallIn = mix(paint.mul(0.8), paint.mul(decor), isBack);
    const level = select(ry.lessThan(0), vec3(0.34, 0.2, 0.11), vec3(0.86, 0.8, 0.7));
    const room = mix(mix(wallIn, level, isLevel), mix(vec3(0.3, 0.12, 0.14), vec3(0.1, 0.22, 0.26), step(0.5, h3)), low.mul(0.85)).toVar();
    // A ceiling light, and corners that fall away from it.
    const lampAt = vec3(hx, hy.sub(H.sub(0.35)), hz.sub(1.5));
    const lampFall = float(1).div(dot(lampAt, lampAt).mul(0.24).add(0.62)).toVar();
    // Curtains to the sides, or an office blind from the top, hung just behind the glass.
    const drape = step(half.mul(mix(float(1.02), float(0.5), fract(h2.mul(7.7)))), abs(gx)).mul(above)
      .mul(kind === 'glass' ? 0 : 1);
    const blind = step(mix(hi, lo, fract(h3.mul(5.3)).mul(kind === 'glass' ? 0.8 : 0.42)), gy).mul(above).mul(step(0.4, h1));
    const folds = sin(gx.mul(34)).mul(0.13).mul(float(1).sub(smoothstep(0.03, 0.09, px))).add(0.87);
    const cloth = mix(vec3(0.72, 0.62, 0.5), vec3(0.62, 0.34, 0.36), step(0.75, h3)).mul(folds);
    const covered = max(drape, blind).toVar();
    const seenRoom = mix(room, select((drape as N).greaterThan(blind), cloth as N, vec3(0.62, 0.6, 0.55) as N) as N, covered).toVar();

    // --- Light in the room: daylight falling in from the window; at night its own lamp, or a television.
    const night = worldLight.night as N, late = worldLight.late as N, time = worldLight.time as N;
    const day = float(1).sub(night);
    const hour = step(h1, night.mul(0.34).add(0.1)).mul(step(late.mul(0.85), h2));
    const shopLit = ground.mul(street).mul(step(late.mul(0.8), h2.add(0.25)));
    const lit = max(hour.mul(above), shopLit).mul(smoothstep(0.02, 0.35, night)).mul(powerAt(positionWorld.xz)).toVar();
    const tv = step(h3, 0.13).mul(above);
    const flicker = sin(time.mul(9).add(h1.mul(40))).mul(sin(time.mul(3.7).add(h1.mul(11)))).mul(0.3).add(0.6);
    const lampHue = mix(mix(vec3(1, 0.64, 0.33), vec3(1, 0.8, 0.55), h3), vec3(0.32, 0.5, 1).mul(flicker), tv);
    const daylight = mix(vec3(0.075, 0.08, 0.09), vec3(0.014, 0.016, 0.025), clamp(hz.div(D), 0, 1)).mul(day);
    const lamp = lampHue.mul(mix(lampFall, float(0.72), covered)).mul(lit).mul(0.7);
    const averaged = mix(seenRoom, paint.mul(0.72), far);
    const interior = averaged.mul(daylight.add(lamp)).add(averaged.mul(vec3(0.006, 0.008, 0.018).mul(night))).toVar();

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
    const shine = clamp(facing.mul(0.75).add(kind === 'glass' ? 0.42 : 0.2), 0, 0.92).mul(mix(float(1), float(0.4), lit));
    const shade = mix(float(0.5), float(1), smoothstep(0, 0.42, hi.sub(gy)));
    const paneLight = mix(interior, mirror, shine).mul(shade);

    // --- The wall around it. The slot is before the wall's own paint multiplies in: other colours are divided by it.
    const own = max(vertexColor().rgb as N, vec3(0.02));
    const metres = vec2(a.x.mul(bay), y).toVar();
    const stain = worldNoise(vec2(metres.x.mul(0.55), y.mul(0.06)).add(seed)).mul(0.16).add(0.92);
    const mottle = worldNoise(metres.mul(0.9).add(seed)).mul(0.1).add(0.95);
    let face: N = vec3(0.66).mul(stain).mul(mottle);
    const near = float(1).sub(smoothstep(0.012, 0.045, max(px, py)));
    if (kind === 'brick') {
      const row = floor(y.mul(11));
      const across = metres.x.mul(3.6).add(mod(row, 2).mul(0.5));
      const joint = step(0.13, fract(y.mul(11))).mul(step(0.045, fract(across)));
      const brick = fxHash(vec2(floor(across), row)).mul(0.34).add(0.8);
      face = face.mul(mix(float(0.95), mix(float(1.24), brick, joint), near));
    } else if (kind === 'plaster') {
      // Panel joints on some buildings, bare render on the others.
      const joint = step(0.02, abs(Y.sub(0.03))).mul(step(0.012, abs(X.abs().sub(bay.mul(0.5)))));
      face = face.mul(mix(float(1), mix(float(0.78), float(1), joint), near.mul(step(0.45, style))));
    } else {
      // Spandrel panels between a tower's floors, in a lighter metal.
      face = mix(face, vec3(0.8).mul(stain), 0.6);
    }
    // Sill and lintel, a course over the shops, and dirt washed down from both.
    const wide = edge(half.add(0.12).sub(abs(X)), px).mul(has);
    const sill = wide.mul(edge(lo.sub(Y), py)).mul(edge(Y.sub(lo.sub(0.13)), py));
    const lintel = wide.mul(edge(Y.sub(hi), py)).mul(edge(hi.add(0.14).sub(Y), py));
    const streak = wide.mul(smoothstep(0.75, 0, lo.sub(0.13).sub(Y))).mul(step(Y, lo.sub(0.13)));
    const trimOn = kind === 'glass' ? ground : float(1);
    face = face.mul(mix(float(1), float(0.86), streak.mul(trimOn)));
    face = mix(face, vec3(kind === 'brick' ? 0.92 : 0.86), max(sill, lintel).mul(trimOn).mul(0.85));
    face = face.mul(mix(float(1), float(0.6), edge(y.sub(GROUND_FLOOR - 0.12), py).mul(edge(float(GROUND_FLOOR).sub(y), py)).mul(0.8)));
    // The stall riser under a shop's window and its painted fascia, seen past the storefront kit's reach.
    const accent = select(style.lessThan(0.25), vec3(0.02, 0.2, 0.24), select(style.lessThan(0.5), vec3(0.42, 0.06, 0.12), select(style.lessThan(0.75), vec3(0.09, 0.07, 0.3), vec3(0.6, 0.32, 0.08))));
    const fascia = ground.mul(street).mul(edge(Y.sub(2.52), py)).mul(edge(float(3.08).sub(Y), py));
    const riser = ground.mul(street).mul(edge(lo.sub(Y), py)).mul(float(1).sub(door));
    const painted = max(fascia, riser);
    face = mix(face, accent.div(own), painted);

    // The reveal: dark under the lintel, mid at the sides, light on the sill.
    const reveal = select(gy.greaterThan(hi), float(0.3), select(gy.lessThan(lo), float(1.05), float(0.56)));
    const bar = (kind === 'brick' ? mix(vec3(0.62, 0.58, 0.5), vec3(0.05, 0.09, 0.08), step(0.5, style))
      : kind === 'glass' ? vec3(0.2, 0.23, 0.27)
        : mix(vec3(0.6, 0.6, 0.58), vec3(0.035, 0.045, 0.06), step(0.5, style))).div(own);
    const hole = mix(face.mul(reveal), bar, seen);
    const solid = mix(face, hole, open);
    const colour: N = mix(solid, vec3(0.018, 0.022, 0.03).div(own), glass);
    const rough: N = mix(mix(float(kind === 'glass' ? 0.55 : 0.88), float(0.45), max(open.mul(seen), painted.mul(0.8))), float(0.16), glass);
    // A lit shop front washes its own reveal and sill.
    const spill = open.mul(float(1).sub(pane)).mul(lit).mul(0.1);
    const glow: N = paneLight.mul(glass).add(lampHue.mul(spill));
    return mat4(vec4(colour, rough), vec4(glow, glass), vec4(0), vec4(0));
  })();
}

function roomsFeature(kind: FacadeKind, small: boolean): { feature: Feature; wall: N } {
  const f = facade(kind, small);
  const solid = float(1).sub((f.element(int(1)) as N).w);
  return {
    wall: solid,
    feature: {
      id: FACADE_FEATURE,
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
  const { feature, wall } = roomsFeature(kind, small);
  m.userData.facadeWall = wall;
  set.add(feature);
  for (const f of kept) set.add(f);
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

