/**
 * The original's ground (`render/island/islandGround.ts`), ported 1:1 for the graph maps (Low Key, Northridge, Test
 * Lake): one big plane painted from the map's baked distance fields (`islandField.ts`): lush patchy grass with a pale
 * rim at the shore, the beach's sand going dark and wet at the waterline, the swash and its lace of foam, breakers,
 * the sea (or a lake) from turquoise shallows over a rippled sandy bed with seagrass and dancing caustics to deep
 * blue, the sky's sheen and the sun's glitter on it; by night dark, with the moon's path and
 * the town's lights lying on it, and at its far edge the sky's own colour there (`seaHorizon`), so no line shows; on a
 * country map the grounds of `ruralGlsl.ts` (forest floor, open woods, meadow, gravel, packed dirt, the lawns round the homes and the verges stamped by `countryGround.ts`).
 * The paving draws over it (`islandPaving.ts`).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { addWorldLight, liftedGroundGeometry, worldLight, type CityMapFile, type WorldLift } from '../../../src/kits/urban/index';
import { lampGlints } from '../../../src/world/lampStreaks';
import { cityYardColour, type CityAo } from './cityGround';
import { createCoastGroundSteps } from './coastGround';
import { islandGrass, ruralGround } from './grassTsl';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { Canopy, groundCells, mountainLand, mountainWater, rock } from './mountainLand';
import { islandFieldSteps, RURAL, RURAL_CELL, isRuralKind, landKind, type IslandField } from './islandField';
import type { RoadGraph } from './roadGraph';
import { LOW_SUN, islandEnv, islandWake, seaHorizon, srgb, ubBand, ubCloudShade, ubFbm, ubGlint, ubMist, ubMistColour, ubNoise, type N } from './ubTsl';
import { WAVE_PERIOD } from './waterline';
import { placeFor } from '../places/index';
import { sharedShadersOn } from '../sharedShaders';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { applyReactGroundToTerrainColor } from './reactGroundHook';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, cameraPosition, clamp, dot, exp, float, floor, fract, fwidth, If, ivec2, length, max, min, mix, normalize, pow, positionView, positionWorld, property, reflect, select, sin, smoothstep, step, texture, textureLoad, uniform, vec2, vec3, vec4 } = TSL as any;

/** The plane's side, m: well past the fog in every view, so the sea meets the sky. */
const SEA_SIZE = 6000;
/** Cells along each side of it (~94 m each). */
const SEA_CELLS = 64;
const WAVE_SPACING = 13.0;
/** How far a linked road's run-on reaches past its crossing (`game/crossing.ts` LINK_RUN_ON, MIST_FROM). */
const LINK_RUN_ON = 250;
const MIST_FROM = 140;

/** The map's extent as the original's `finishIsland` takes it (its land, not the mountains; the roads' ends). */
export function islandBounds(map: CityMapFile, graph: RoadGraph): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  };
  for (const s of map.surfaces) if (landKind(s.kind) && s.kind !== 'mountain') for (const [x, z] of s.poly) add(x, z);
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  graph.nodes.forEach((n, i) => {
    if (!n.linked || n.edges.length !== 1) return add(n.x, n.z);
    const E = graph.edges[n.edges[0]];
    const runOn = Math.max(0, Math.min(LINK_RUN_ON, E.length - MIST_FROM - 20));
    graph.centre(n.edges[0], E.b === i ? E.length - runOn : runOn, P);
    add(P.x, P.z);
  });
  return { minX: minX - 60, minZ: minZ - 60, maxX: maxX + 60, maxZ: maxZ + 60 };
}

/** `stampCountryGround`: a lawn round every lot, a grassy verge along every road (over forest floor and open woods). */
export function* stampCountryGround(field: IslandField, lots: CityMapFile['lots'], graph: RoadGraph): Steps<void> {
  const u = field.rural;
  if (!u) return;
  const LAWN_SIDE = 7, LAWN_FRONT = 12, VERGE = 4.5;
  const { cols, rows, cell, minX, minZ } = field;
  const set = (c: number, r: number, code: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (u[i] === RURAL.forest || u[i] === RURAL.woods || (code === RURAL.lawn && u[i] === RURAL.meadow)) u[i] = code;
  };
  for (const l of lots) {
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    const hw = l.w / 2 + LAWN_SIDE;
    const back = -l.d / 2 - LAWN_SIDE, front = l.d / 2 + LAWN_FRONT;
    const reach = Math.hypot(hw, Math.max(-back, front));
    const c0 = Math.floor((l.x - reach - minX) / cell), c1 = Math.floor((l.x + reach - minX) / cell);
    const r0 = Math.floor((l.z - reach - minZ) / cell), r1 = Math.floor((l.z + reach - minZ) / cell);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = minX + (c + 0.5) * cell - l.x, dz = minZ + (r + 0.5) * cell - l.z;
        const a = dx * tx + dz * tz, b = dx * fx + dz * fz;
        if (Math.abs(a) <= hw && b >= back && b <= front) set(c, r, RURAL.lawn);
      }
    }
  }
  for (const [e, E] of graph.edges.entries()) {
    if (e % 8 === 0) yield 'the ground field: lawns, verges';
    const reach = E.width / 2 + VERGE;
    const span = Math.ceil(reach / cell);
    for (let i = 0; i < E.xs.length; i++) {
      const pc = Math.floor((E.xs[i] - minX) / cell), pr = Math.floor((E.zs[i] - minZ) / cell);
      for (let r = pr - span; r <= pr + span; r++) {
        for (let c = pc - span; c <= pc + span; c++) {
          const dx = minX + (c + 0.5) * cell - E.xs[i], dz = minZ + (r + 0.5) * cell - E.zs[i];
          if (dx * dx + dz * dz <= reach * reach) set(c, r, RURAL.meadow);
        }
      }
    }
  }
}

/** The map's field (`buildIslandWorld`'s): 4 m on a country map, else 2 m; the country's grounds stamped. */
export const bakeMapField = (map: CityMapFile, graph: RoadGraph): IslandField => allAtOnce(mapFieldSteps(map, graph));

/** {@link bakeMapField} in small steps. */
export function* mapFieldSteps(map: CityMapFile, graph: RoadGraph): Steps<IslandField> {
  const shapes = map.surfaces.map((s) => {
    const poly = new Float32Array(s.poly.length * 2);
    s.poly.forEach(([x, z], i) => { poly[i * 2] = x; poly[i * 2 + 1] = z; });
    return { kind: s.kind, poly };
  });
  const field = yield* islandFieldSteps(shapes, islandBounds(map, graph), shapes.some((s) => isRuralKind(s.kind)) ? RURAL_CELL : 2);
  yield* stampCountryGround(field, map.lots, graph);
  yield 'the ground field: lawns, verges';
  return field;
}

function* fieldTexture(f: IslandField): Steps<THREE.DataTexture> {
  const data = new Uint16Array(f.cols * f.rows * 2);
  for (let i = 0; i < f.cols * f.rows; i++) {
    if (i % 16384 === 16383) yield 'the ground';
    data[i * 2] = THREE.DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.coast[i])));
    data[i * 2 + 1] = THREE.DataUtils.toHalfFloat(Math.max(-200, Math.min(200, f.sand.length === 1 ? f.sand[0] : f.sand[i])));
  }
  const tex = new THREE.DataTexture(data, f.cols, f.rows, THREE.RGFormat, THREE.HalfFloatType);
  tex.userData.staticCpuData = true;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function ruralTexture(f: IslandField): THREE.DataTexture {
  const data = new Uint8Array(f.cols * f.rows);
  for (let i = 0; i < f.cols * f.rows; i++) {
    data[i] = f.rural![i];
  }
  const tex = new THREE.DataTexture(data, f.cols, f.rows, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** `foamLace`: calm high-frequency stipple at night so open water never reads as scattered white confetti. */
function foamLace(w: N, night: N): N {
  const t = worldLight.time;
  const a = ubNoise(w.mul(1.85).add(vec2(t.mul(0.31), t.mul(-0.17))));
  const b = ubNoise(w.mul(4.1).sub(vec2(t.mul(0.23), t.mul(0.29))).add(11));
  return smoothstep(0.28, 0.76, a.mul(mix(0.65, 0.88, night)).add(b.mul(mix(0.35, 0.12, night))));
}

/**
 * The lights that lie on the sea at night at `w`, `off` metres from the shore, its surface tilted by `n`, seen along
 * `v`: the moon's broken path, the lamps along the quay, drawn out toward the viewer, and the lit town across the
 * water, whose columns of light reach in from the horizon.
 */
const nightLights = TSL.Fn(([w, off, n, v, waves]: [N, N, N, N, N]): N => {
  const t = worldLight.time;
  const flat = length(w.sub(cameraPosition.xz)).toVar();
  const fine = float(1).sub(smoothstep(25, 90, flat)).toVar();
  // Wavelets, longer across the view with distance so that they do not turn to grain.
  const long = ubNoise(w.mul(vec2(0.55, 0.62)).sub(vec2(t.mul(0.3), t.mul(-0.35)))).toVar();
  const rip = long.toVar();
  const fleck = smoothstep(0.46, 0.82, long).toVar();
  // Close by, keep moonlight ribbons smooth and continuous rather than high-frequency confetti specks.
  If(fine.greaterThan(0), () => {
    const a = ubNoise(w.mul(vec2(1.9, 2.2)).add(vec2(t.mul(0.55), t.mul(-0.32)))).toVar();
    const b = ubNoise(w.mul(2.8).sub(vec2(t.mul(0.4), t.mul(0.5)))).toVar();
    const threads = float(1).sub(smoothstep(0.05, 0.28, abs(a.sub(long)))).mul(smoothstep(0.34, 0.8, b));
    rip.assign(mix(long, a.add(long).mul(0.5), fine));
    fleck.assign(mix(fleck, threads, fine.mul(0.7)));
  });
  const moon = seaHorizon.light;
  const back = reflect(v.negate(), normalize(n.add(vec3(rip.sub(0.5).mul(0.24), 0, waves.sub(0.5).mul(0.24))))).toVar();
  // Spread more up and down than sideways, as a path on moving water is.
  const side = back.x.mul(moon.z).sub(back.z.mul(moon.x)).toVar();
  const rise = back.y.sub(moon.y).toVar();
  const ahead = step(0, back.x.mul(moon.x).add(back.z.mul(moon.z)));
  const path = exp(side.mul(side).mul(-40).sub(rise.mul(rise).mul(7))).mul(ahead).mul(step(0.02, moon.y));
  const sum = vec3(0.5, 0.64, 0.95).mul(path).mul(fleck.mul(0.42).add(0.06)).toVar();
  If(off.lessThan(20).and(flat.lessThan(80)), () => {
    const q = w.add(vec2(rip.sub(0.5).mul(1.3), waves.sub(0.5).mul(1.3)));
    sum.addAssign(worldLight.lampColor.mul(min(lampGlints(q), 0.55)).mul(fleck.mul(0.45).add(0.28)));
  });
  If(seaHorizon.clear.greaterThan(0.02), () => {
    const to = w.sub(cameraPosition.xz).div(max(flat, 0.1));
    const angle = (TSL.atan as N)(to.x, to.y).toVar();
    const column = ubNoise(vec2(angle.mul(46).add(rip.mul(0.5)), 3.7)).mul(0.6).add(ubNoise(vec2(angle.mul(131).add(rip), 9.1)).mul(0.4)).toVar();
    const reachIn = smoothstep(45, 220, flat);
    const tint = mix(vec3(1, 0.56, 0.24), vec3(0.6, 0.62, 1), smoothstep(0.5, 0.6, ubNoise(vec2(angle.mul(23), 21.5))));
    sum.addAssign(tint.mul(smoothstep(0.42, 0.9, column)).mul(reachIn).mul(fleck.mul(0.28).add(0.14)).mul(seaHorizon.clear).mul(0.26));
  });
  return sum;
});

export interface IslandGround {
  mesh: THREE.Mesh;
  field: IslandField;
  /** The woods as the hills across the valley and the lake show them; on a map in relief. */
  canopy: Canopy | null;
  dispose(): void;
}

/** Which field cells are a city ground (`IslandField.urban`), read unfiltered. */
function urbanTexture(f: IslandField): THREE.DataTexture {
  const data = new Uint8Array(f.cols * f.rows);
  for (let i = 0; i < f.cols * f.rows; i++) {
    data[i] = f.urban![i] > 0 ? 255 : 0;
  }
  const tex = new THREE.DataTexture(data, f.cols, f.rows, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A map's ground, every map's (6.10.1: the City's too, its land its own surfaces, the sea all round it out to the
 * fog). On a city ground (`IslandField.urban`) the land is the City's yards (`cityGround.ts`, darkened round the
 * buildings by `cityAo`); its parks, plazas and car parks draw over it (`buildCityZones`), as the original's urban
 * branch draws them (`URBAN_GROUND_GLSL`).
 */
export function createIslandGround(map: CityMapFile, graph: RoadGraph, tier: string, cityAo: CityAo | null = null, lift: WorldLift | null = null, hasStormSea = false): IslandGround {
  return allAtOnce(islandGroundSteps(map, graph, tier, cityAo, null, lift, hasStormSea));
}

/** {@link createIslandGround} in small steps; `made`: the map's field, where someone has baked it already. */
export function* islandGroundSteps(map: CityMapFile, graph: RoadGraph, tier: string, cityAo: CityAo | null = null, made: IslandField | null = null, lift: WorldLift | null = null, hasStormSea = false, reactGround: ReactingGround | null = null): Steps<IslandGround> {
  const field = made ?? (yield* mapFieldSteps(map, graph));
  const tex = yield* fieldTexture(field);
  const rural = field.rural ? ruralTexture(field) : null;
  // By the sea in relief: this shader's water and sand on lifted ground, a resort's land between.
  const shore = lift && map.terrain?.sea ? yield* createCoastGroundSteps(map, field, lift) : null;
  const urban = field.urban && !shore ? urbanTexture(field) : null;
  yield 'the ground';
  const shared = sharedShadersOn();
  const origin = shared ? uniform(new THREE.Vector2(field.minX, field.minZ)) : vec2(field.minX, field.minZ);
  const fsize = shared ? uniform(new THREE.Vector2(field.cols * field.cell, field.rows * field.cell)) : vec2(field.cols * field.cell, field.rows * field.cell);
  const fieldCell = shared ? uniform(field.cell) : field.cell;
  const maxFieldCell = shared ? uniform(new THREE.Vector2(field.cols - 1, field.rows - 1)) : vec2(field.cols - 1, field.rows - 1);
  const caustics = tier !== 'phone' && tier !== 'low';

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = 'curbside-island-ground';
  mat.userData.prePassSkipColor = true;
  const { quay } = placeFor(map.id).ground;
  if (quay) mat.userData.quaySurface = true;
  const glow = property('vec3', 'islGroundGlow');
  const soft = property('float', 'islGroundSoft');
  /** How much of the pixel is water, and the lights that lie on it (added over the haze: they carry through it). */
  const isSea = property('float', 'islSea');
  const lights = property('vec3', 'islSeaLights');
  const night = worldLight.night;
  const time = worldLight.time;
  const skyTint = worldLight.skyTint;

  const phone = tier === 'phone' || tier === 'low';
  const landOnly = TSL.Fn(([w, sand, wpx]: [N, N, N]): N => {
    if (shore) return shore.land(w, sand, wpx, glow, soft);
    if (rural) {
      const c = ruralGround(w, wpx, (cell: N) => (textureLoad(rural, ivec2(clamp(cell, vec2(0), maxFieldCell))) as N).r, origin, fieldCell, phone);
      const m = ubMist(w, float(0), 0.9);
      glow.addAssign(ubMistColour().mul(m).mul(0.08));
      return mix(c, ubMistColour(), m.mul(0.55));
    }
    if (urban) {
      const cell = floor(w.sub(origin).div(fieldCell));
      const onCity = (textureLoad(urban, ivec2(clamp(cell, vec2(0), maxFieldCell))) as N).r.greaterThan(0.5);
      const c = vec3(0).toVar();
      If(onCity, () => {
        soft.assign(0);
        c.assign(cityYardColour(w, wpx, cityAo));
      }).Else(() => {
        c.assign(islandGrass(w, sand));
      });
      return c;
    }
    if (quay) {
      const wear = ubNoise(w.mul(0.21)).toVar();
      const verge = smoothstep(124, 143, abs(w.y).add(wear.mul(9)));
      soft.assign(verge);
      const grit = ubNoise(w.mul(7.2)).sub(0.5).mul(float(1).sub(smoothstep(0.07, 0.25, wpx)));
      const ballast = mix(srgb(0.38, 0.39, 0.4), srgb(0.52, 0.5, 0.45), wear).mul(grit.mul(0.32).add(1));
      return mix(ballast, islandGrass(w, sand), verge);
    }
    return islandGrass(w, sand);
  });

  const colour = TSL.Fn(() => {
    const w = positionWorld.xz.toVar();
    // The sea's surface in the drawn world: on lifted ground, as far below as whoever is followed stands above it.
    const spot = lift ? positionWorld : vec3(w.x, 0, w.y);
    glow.assign(vec3(0));
    soft.assign(1);
    isSea.assign(0);
    lights.assign(vec3(0));
    const uv = w.sub(origin).div(fsize);
    const inField = uv.x.greaterThan(0).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1));
    const fd = select(inField, texture(tex, uv).rg, vec2(-200, -200)).toVar();
    const sand = select(fd.y.greaterThan(-20), fd.y.add(ubNoise(w.mul(0.12)).sub(0.5).mul(6)), float(-100)).toVar();
    const dw = fwidth(w);
    const wpx = max(dw.x, dw.y).toVar();
    const out = vec3(0).toVar();
    const water = float(0).toVar();
    const isInland = fd.x.greaterThan(12).and(fd.y.lessThan(-12)).toVar();
    const coast = float(0).toVar();
    const px = float(0.02).toVar();
    const beachK = float(0).toVar();
    const wave = float(0).toVar();
    const reach = float(0.5).toVar();
    const edge = float(0).toVar();
    const seaK = float(0).toVar();
    If(isInland.not(), () => {
      const ragged = ubFbm(w.mul(0.09)).sub(0.5).mul(3).add(ubNoise(w.mul(0.6)).sub(0.5).mul(0.8));
      // A quay's edge is its wall's: the water comes right up under it.
      coast.assign(shore ? fd.x.add(ragged.mul(float(1).sub(shore.kept(w)))).sub(shore.kept(w).mul(0.8)) : fd.x.add(ragged));
      px.assign(clamp(fwidth(coast), 0.02, 1));
      beachK.assign(float(1).sub(smoothstep(3, 20, coast.sub(sand))));
      wave.assign(fract(time.div(WAVE_PERIOD).add(ubNoise(w.mul(0.017)).mul(0.9)).add(ubNoise(w.mul(0.07)).mul(0.08))));
      const run = select(wave.lessThan(0.2), sin(wave.div(0.2).mul(1.5708)), float(1).sub(smoothstep(0.2, 0.95, wave)));
      reach.assign(mix(0.5, 4, beachK).add(islandEnv.stormSurge.mul(beachK.mul(0.8).add(0.2))));
      edge.assign(reach.mul(run).sub(0.6).add(ubNoise(w.mul(0.9).add(vec2(0, time.mul(0.15)))).sub(0.5).mul(0.7).mul(beachK)));
      seaK.assign(hasStormSea ? float(0) : smoothstep(px.negate(), px, edge.sub(coast)));
      water.assign(seaK);
    });
    const landC = vec3(0).toVar();
    // Single `landOnly` instantiation (previously inlined twice — once inland, once on the shore).
    If(isInland.or(seaK.lessThan(1)), () => {
      landC.assign(landOnly(w, sand, wpx));
    });
    If(isInland, () => {
      out.assign(landC);
    }).Else(() => {
      const day = float(1).sub(night);
      const c = vec3(landC).toVar();
      const wetSand = srgb(0.42, 0.36, 0.25).mul(mix(vec3(1), vec3(0.22, 0.25, 0.32), night));
      const sheen = float(0).toVar();
      If(seaK.lessThan(1), () => {
        const ripple = sin(dot(w, vec2(0.83, 0.55)).mul(4).add(ubNoise(w.mul(0.35)).mul(6))).mul(0.5).add(0.5);
        // Darken beach sand material itself at night so it stops glowing chalk-white (exposure untouched).
        const dry = srgb(0.93, 0.84, 0.6).mul(float(0.93).add(ubNoise(w.mul(1.7).add(vec2(0, ubNoise(w.mul(0.4)).mul(3)))).mul(0.07)).add(ripple.mul(0.03))).mul(mix(vec3(1), vec3(0.3, 0.32, 0.38), night));
        const rim = float(1).sub(smoothstep(1.5, 4.5, coast));
        const beach = max(smoothstep(px.negate(), px, sand), rim).toVar();
        // Away from the beach the shore is rock, green and dark where the water reaches.
        const strand = shore ? mix(dry, rock(w, coast.mul(0.4)).mul(mix(vec3(0.42, 0.45, 0.36), vec3(1.1, 1, 0.86), smoothstep(0.4, 2.4, coast))), smoothstep(-6, -16, sand)) : dry;
        c.assign(mix(c, strand, beach));
        const tideLine = reach.add(0.4);
        const wet = float(1).sub(smoothstep(tideLine.sub(1.2), tideLine.add(0.4), coast)).toVar();
        const fresh = select(wave.greaterThan(0.2), exp(max(coast.sub(edge), 0).mul(-0.8)).mul(float(1).sub(smoothstep(0.55, 1, wave))), float(0)).toVar();
        c.assign(mix(c, wetSand, clamp(wet.mul(0.75).add(fresh.mul(0.4)), 0, 1).mul(beach)));
        c.mulAssign(float(1).sub(fresh.mul(0.18).mul(beach)));
        const wrack = ubBand(coast, tideLine.sub(0.1), tideLine.add(0.4), 0.3).mul(smoothstep(0.72, 0.85, ubNoise(w.mul(2.3)))).mul(beachK);
        c.assign(mix(c, srgb(0.55, 0.47, 0.32), wrack.mul(0.3)));
        if (hasStormSea) {
          // Subtle sand ripples & shallow caustic shimmer visible right through `StormSea`'s alpha-feathered shallows.
          const off = max(coast.negate(), 0).toVar();
          const dSh = off.mul(0.18).toVar();
          const submerged = smoothstep(0.2, -0.35, coast).toVar();
          const c1 = ubNoise(w.mul(1.3).add(vec2(time.mul(0.27), time.mul(0.11)))).toVar();
          const bed = srgb(0.86, 0.78, 0.58).mul(sin(dot(w, vec2(0.4, 0.92)).mul(2.2).add(c1.mul(4))).mul(0.1).add(0.9)).mul(mix(vec3(1), vec3(0.22, 0.25, 0.32), night)).toVar();
          if (caustics) {
            const c2 = ubNoise(w.mul(2.1).add(vec2(time.mul(-0.2), time.mul(0.24))).add(5.3));
            const ca = pow(float(1).sub(abs(c1.sub(c2))), 14).mul(smoothstep(0.05, 0.3, dSh)).mul(smoothstep(0.25, 0.6, islandEnv.sunDir.y)).mul(day);
            bed.mulAssign(ca.mul(0.42).add(1));
          }
          c.assign(mix(c, bed, submerged.mul(beachK.mul(0.8).add(0.2))));
        }
        sheen.assign(wet.mul(0.35).add(fresh.mul(0.6)).mul(beach));
      });
      const sea = vec3(0).toVar();
      if (!hasStormSea) If(seaK.greaterThan(0), () => {
        const off = coast.negate().toVar();
        const d = max(off, 0).mul(0.18).add(smoothstep(30, 65, off).mul(14)).toVar();
        // Off a quay it is deep at once: no sand shows through.
        if (shore) d.addAssign(smoothstep(-8, -20, sand).mul(smoothstep(0, 2, off)).mul(6));
        const c1 = ubNoise(w.mul(1.3).add(vec2(time.mul(0.27), time.mul(0.11)))).toVar();
        const caustic = float(0).toVar();
        if (caustics) {
          If(d.lessThan(6).and(islandEnv.sunDir.y.greaterThan(0.25)), () => {
            const c2 = ubNoise(w.mul(2.1).add(vec2(time.mul(-0.2), time.mul(0.24))).add(5.3));
            caustic.assign(pow(float(1).sub(abs(c1.sub(c2))), 14).mul(smoothstep(0.1, 0.6, d)).mul(float(1).sub(smoothstep(1.5, 6, d))).mul(smoothstep(0.25, 0.6, islandEnv.sunDir.y)).mul(ubNoise(w.mul(0.04)).mul(0.8).add(0.6)));
          });
        }
        const bottom = srgb(0.86, 0.78, 0.58).mul(sin(dot(w, vec2(0.4, 0.92)).mul(2.2).add(c1.mul(4))).mul(0.1).add(0.9)).toVar();
        const grassBed = select(d.greaterThan(1.2).and(d.lessThan(16)), smoothstep(0.55, 0.7, ubFbm(w.mul(0.05).add(3))).mul(smoothstep(1.2, 3, d)).mul(float(1).sub(smoothstep(12, 16, d))), float(0));
        bottom.assign(mix(bottom, srgb(0.2, 0.3, 0.16), grassBed.mul(0.8)));
        bottom.mulAssign(caustic.mul(0.35).add(1));
        const through = exp(d.negate().mul(vec3(1.1, 0.3, 0.22))).toVar();
        const lagoon = shore ? mix(srgb(0.1, 0.6, 0.66), srgb(0.05, 0.4, 0.46), smoothstep(-8, -20, sand)) : srgb(0.1, 0.6, 0.66);
        const deepWater = mix(lagoon, srgb(0.03, 0.22, 0.45), smoothstep(30, 70, off));
        sea.assign(bottom.mul(through).add(deepWater.mul(float(1).sub(through))));
        sea.assign(mix(sea, mix(wetSand, srgb(0.45, 0.78, 0.7), 0.3), float(1).sub(smoothstep(0, 1.5, off)).mul(beachK).mul(0.6)));
        const waves = ubNoise(w.mul(0.3).add(vec2(time.mul(0.22), time.mul(0.08)))).mul(0.6).add(ubNoise(w.mul(0.9).sub(vec2(time.mul(0.35), time.mul(-0.12)))).mul(0.4)).toVar();
        sea.mulAssign(waves.mul(0.12).add(0.93));
        // At night the ocean stays dark with faint moonlight & shore translucency instead of glowing cyan.
        sea.mulAssign(mix(vec3(1), mix(vec3(0.14, 0.14, 0.18), vec3(0.05, 0.06, 0.095), smoothstep(2, 26, off)), night));
        // Phase 6: the bodies' wake (`WaterDisturbers`): break up its smooth linear wave-grid shock cone with
        // animated choppy wavelets and soft amplitude clamping so V-arms read as frothy sea, not painted rails.
        const wake = vec2(0).toVar();
        const wakeFoam = float(0).toVar();
        If(islandWake.on.greaterThan(0), () => {
          const q = w.sub(islandWake.center).div(islandWake.span).add(0.5).toVar();
          const edgeW = smoothstep(0.04, 0.2, min(min(q.x, q.y), min(float(1).sub(q.x), float(1).sub(q.y)))).toVar();
          If(edgeW.greaterThan(0), () => {
            const e = islandWake.texel;
            const at = (o: N): N => islandWake.tex.sample(q.add(o)).level(0);
            const c0 = at(vec2(0, 0)).toVar();
            const hx = at(vec2(e, 0)).r.sub(at(vec2(e.negate(), 0)).r);
            const hz = at(vec2(0, e)).r.sub(at(vec2(0, e.negate())).r);
            const chopA = ubNoise(w.mul(1.15).add(vec2(time.mul(0.55), time.mul(-0.4)))).toVar();
            const chopB = ubNoise(w.mul(3.4).sub(vec2(time.mul(0.7), time.mul(-0.5)))).toVar();
            const chop = chopA.mul(0.6).add(chopB.mul(0.4)).mul(0.85).add(0.22).toVar();
            const rawSlope = vec2(hx, hz).mul(edgeW).toVar();
            const hClamped = clamp(c0.r, -0.32, 0.32);
            wake.assign(rawSlope.mul(0.5).mul(chop));
            // Keep trough darkening subtle and broken up; let crests catch choppy foam lace instead of a smooth rail.
            sea.mulAssign(hClamped.mul(0.14).mul(edgeW).mul(chop).add(1));
            const crest = smoothstep(0.08, 0.28, length(rawSlope).add(max(hClamped, 0).mul(0.5))).mul(edgeW);
            wakeFoam.assign(crest.mul(smoothstep(0.42, 0.84, chopA.mul(0.55).add(chopB.mul(0.45)))).mul(0.52));
          });
        });
        // The foam they leave (`WaterWakes`): by day a crisp lacy net over aerated water; at night a clearly visible
        // soft grey-blue continuous wake ribbon following the car (never glowing white, never sparse confetti).
        const spume = float(wakeFoam).toVar();
        const wakeRibbon = float(wakeFoam.mul(0.55)).toVar();
        const airTint = mix(srgb(0.48, 0.72, 0.74), srgb(0.24, 0.3, 0.39), night).toVar();
        If(islandWake.foamOn.greaterThan(0), () => {
          const far = abs(w.sub(islandWake.foamCenter)).toVar();
          const inside = float(1).sub(smoothstep(0.36, 0.48, max(far.x, far.y).div(islandWake.foamSpan)));
          const left = (islandWake.foam.sample(w.div(islandWake.foamSpan)).level(0) as N).toVar();
          const cover = left.r.mul(inside).toVar();
          If(cover.greaterThan(0.01), () => {
            const drift = vec2(time.mul(0.13), time.mul(-0.09));
            const large = ubNoise(w.mul(1.85).add(drift)).toVar();
            const small = ubNoise(w.mul(4.9).sub(drift)).toVar();
            const bubbles = ubNoise(w.mul(13.1).add(drift.yx)).toVar();
            const web = large.mul(0.4).add(small.mul(0.35)).add(bubbles.mul(0.25)).toVar();
            const from = float(0.84).sub(min(cover, 1).mul(0.5));
            const froth = smoothstep(from, from.add(0.26), web).mul(bubbles.mul(0.55).add(0.45));
            const strings = float(1).sub(smoothstep(0.01, 0.14, abs(large.sub(small)))).mul(smoothstep(0.28, 0.64, bubbles)).mul(smoothstep(0.02, 0.45, cover)).mul(0.48);
            const thick = smoothstep(0.04, 0.65, cover);
            spume.assign(max(spume, max(froth.mul(smoothstep(0, 0.18, cover)).mul(0.88), strings).mul(mix(0.62, 1, thick))));
            const softSheet = smoothstep(0.03, 0.52, cover).mul(large.mul(0.32).add(0.68)).mul(inside);
            wakeRibbon.assign(max(wakeRibbon, softSheet));
            const aerated = clamp(left.g.mul(inside).mul(0.62).add(softSheet.mul(0.48)), 0, 0.78);
            sea.assign(mix(sea, sea.mul(mix(0.65, 0.52, night)).add(airTint.mul(mix(0.42, 0.68, night))), aerated));
          });
        });
        const lace = foamLace(w, night).toVar();
        const offW = off.add(ubNoise(w.mul(0.045)).sub(0.5).mul(4.0)).add(ubNoise(w.mul(0.13).add(3.1)).sub(0.5).mul(1.1));
        const u = fract(offW.div(WAVE_SPACING).add(wave));
        const breakK = smoothstep(-26, -8, coast).mul(float(1).sub(smoothstep(-1, 0.5, coast))).mul(mix(0.25, 1, beachK));
        const face = smoothstep(0.88, 0.99, u).mul(float(1).sub(smoothstep(0.99, 1, u))).mul(mix(0.42, 1, lace));
        const trail = float(1).sub(smoothstep(0, 0.22, u));
        const breakers = face.mul(0.85).add(trail.mul(0.62).mul(lace)).mul(breakK).mul(smoothstep(0.25, 0.62, ubNoise(w.mul(0.11).add(vec2(time.mul(0.05), 0))))).mul(mix(1, 0.45, night));
        const lip = float(1).sub(smoothstep(0, beachK.mul(0.75).add(0.55), edge.sub(coast))).mul(mix(0.28, 0.88, lace)).mul(mix(1, 0.72, night));
        const left = select(wave.greaterThan(0.2), float(1).sub(smoothstep(0, 2.8, edge.sub(coast))).mul(lace).mul(float(1).sub(smoothstep(0.36, 0.88, wave))).mul(beachK).mul(mix(0.78, 0.5, night)), float(0));
        const surf = float(1).sub(smoothstep(0, 2.2, off)).mul(lace).mul(float(1).sub(beachK)).mul(mix(0.52, 0.36, night));
        const shoreFoam = clamp(max(max(breakers, lip), max(left, surf)), 0, 1).toVar();
        const foam = clamp(max(shoreFoam, spume), 0, 1).toVar();
        // Keep distant shoreline surf calm at night; lift the car's own wake to a soft moonlit grey-blue ribbon.
        const shoreTint = mix(srgb(0.93, 0.97, 0.96), srgb(0.16, 0.2, 0.26), night);
        sea.assign(mix(sea, shoreTint, shoreFoam.mul(mix(0.82, 0.52, night))));
        const wakeNight = srgb(0.32, 0.39, 0.48);
        const wakeTint = mix(srgb(0.93, 0.97, 0.96), wakeNight, night);
        sea.assign(mix(sea, wakeTint, wakeRibbon.mul(night).mul(0.72)));
        sea.assign(mix(sea, mix(srgb(0.94, 0.98, 0.97), srgb(0.38, 0.46, 0.56), night), spume.mul(mix(0.84, 0.68, night))));
        const n = normalize(vec3(waves.sub(0.5).mul(0.3).sub(wake.x.mul(2)), 1, ubNoise(w.mul(0.5).add(time.mul(0.3))).sub(0.5).mul(0.3).sub(wake.y.mul(2)))).toVar();
        // At night a coast town's water is its dark mirror, whatever the moon would make of it.
        if (shore) sea.mulAssign(mix(vec3(1), vec3(0.2, 0.25, 0.42), night));
        const v = normalize(cameraPosition.sub(spot));
        const fres = pow(float(1).sub(max(dot(n, v), 0)), 5).mul(0.5).add(0.03);
        const calm = float(1).sub(foam);
        glow.addAssign(seaK.mul(calm).mul(skyTint).mul(waves.mul(0.03).add(0.03).add(fres)).mul(float(1).sub(night.mul(0.85))));
        If(night.greaterThan(0.02), () => {
          lights.assign(nightLights(w, off, n, v, waves).mul(night).mul(calm).mul(seaK));
        });
        If(night.lessThan(0.98), () => {
          const rip = vec2(ubNoise(w.mul(3.1).add(vec2(time.mul(0.9), 0))), ubNoise(w.mul(3.7).sub(vec2(0, time.mul(0.8))).add(7))).sub(0.5);
          const ns = normalize(n.add(vec3(rip.x, 0, rip.y).mul(0.35)));
          glow.addAssign(seaK.mul(calm).mul(vec3(1, 0.95, 0.85)).mul(ubGlint(spot, ns, 600)).mul(2.5));
        });
      });
      glow.addAssign(float(1).sub(seaK).mul(sheen).mul(skyTint.mul(0.05).mul(day).add(vec3(1, 0.95, 0.85).mul(ubGlint(spot, vec3(0, 1, 0), 60)).mul(0.5))));
      out.assign(mix(c, sea, seaK));
    });
    if (quay) {
      // Keep the working channel deep grey-green, including the wake at the waterline.
      out.mulAssign(mix(vec3(1), vec3(.57,.65,.74), water));
      If(worldLight.mist.greaterThan(.01), () => {
        const drift = ubMist(w, float(0), .74).mul(float(1).sub(smoothstep(10, 42, fd.x)));
        out.assign(mix(out, ubMistColour(), drift.mul(.55)));
      });
    }
    out.mulAssign(mix(ubCloudShade(w), 1, water.mul(0.5)));
    if (reactGround) {
      // Single shared softness gate: 0 on concrete yards, tiles, wave mosaic, boardwalk & car parks; * (1 - water).
      // (Under StormSea `water` is 0, so there the tracks end at the waterline.)
      const dry = hasStormSea ? select(isInland, float(1), smoothstep(-0.35, 0.2, coast)) : float(1);
      const softLand = soft.mul(float(1).sub(water)).mul(dry);
      out.assign(applyReactGroundToTerrainColor(reactGround, out, w, smoothstep(0.05, 0.4, islandEnv.snow), softLand));
    }
    isSea.assign(water);
    return vec4(out, 1);
  });
  // In relief: land to the horizon, no beaches, and mountain water.
  const canopy = lift && !shore ? new Canopy(lift) : null;
  const mountainColour = lift && canopy ? TSL.Fn(() => {
    const w = positionWorld.xz.toVar();
    glow.assign(vec3(0));
    soft.assign(1);
    // (The haze reads them: unset, they hold anything in WebGL 2.)
    isSea.assign(0);
    lights.assign(vec3(0));
    const uv = w.sub(origin).div(fsize);
    const inField = uv.x.greaterThan(0).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1));
    const coast = select(inField, texture(tex, uv).level(0).r.add(ubNoise(w.mul(0.45)).sub(0.5).mul(1.5)), float(200)).toVar();
    const dw = fwidth(w);
    const wpx = max(dw.x, dw.y).toVar();
    const water = smoothstep(0.25, -0.25, coast).toVar();
    const y0 = lift.heightNode(w, true).toVar();
    const n0 = lift.normalNode(w, true).toVar();
    // None on a wall: an outline may run a little way into the rock behind a fall.
    If(water.greaterThan(0), () => { water.mulAssign(smoothstep(0.55, 0.78, n0.y)); });
    const out = vec3(0).toVar();
    If(water.lessThan(1), () => {
      const bank = float(1).sub(smoothstep(0.6, 4.5, coast.add(ubNoise(w.mul(0.8)).mul(2)))).toVar();
      const c = mountainLand(vec3(0), w, lift, canopy, bank, !phone, { y: y0, n: n0, lazyBase: () => landOnly(w, float(-100), wpx) }).toVar();
      // Shingle at the water's edge, dark where it is wet.
      const pebble = ubNoise(w.mul(3.1)).mul(0.6).add(ubNoise(w.mul(7.3)).mul(0.4));
      const shingle = mix(srgb(0.34, 0.33, 0.31), srgb(0.6, 0.57, 0.52), pebble).mul(smoothstep(0.1, 1.6, coast).mul(0.45).add(0.55));
      out.assign(mix(c, shingle, bank));
    });
    If(water.greaterThan(0), () => {
      const shine = vec3(0).toVar();
      const c = mountainWater(w, max(coast.negate(), 0), shine, { lift, canopy, phone, y: y0, n: n0 });
      out.assign(mix(out, c, water));
      glow.addAssign(shine.mul(water));
    });
    out.mulAssign(ubCloudShade(w));
    if (reactGround) {
      out.assign(applyReactGroundToTerrainColor(reactGround, out, w, smoothstep(0.05, 0.4, islandEnv.snow), soft.mul(float(1).sub(water))));
    }
    return vec4(out, 1);
  }) : null;
  mat.colorNode = (mountainColour ?? colour)();
  if (hasStormSea && !canopy) {
    // Keep the StormSea cutout in `maskNode` rather than `colorNode` so `prePassSlim` still discards submerged ground
    // when `colorNode` is skipped in the depth/normals pre-pass (`NodeMaterial.setupDiffuseColor` runs `maskNode` first).
    mat.maskNode = TSL.Fn(() => {
      const w = positionWorld.xz.toVar();
      const uv = w.sub(origin).div(fsize);
      const inField = uv.x.greaterThan(0).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1));
      const fd = select(inField, texture(tex, uv).rg, vec2(-200, -200)).toVar();
      const isInland = fd.x.greaterThan(12).and(fd.y.lessThan(-12));
      // StormSea renders alpha-feathered clear shallows over the rippled sandy seabed only on sandy beaches (fd.y > -2);
      // on harbour walls/quays (City, Port Sterling, rocky shores), discard right at the edge (-0.15 m) so no flat
      // y = 0 concrete tabs poke through wave troughs.
      const isBeach = smoothstep(float(-10), float(-2), fd.y);
      const keep = shore ? shore.kept(w) : float(0);
      const cutAt = mix(float(-0.15), float(-3.8), isBeach.mul(float(1).sub(smoothstep(0.15, 0.55, keep))));
      return isInland.not().and(fd.x.lessThan(cutAt)).not();
    })();
  }
  mat.emissiveNode = glow;
  // The land fades into the fog as everything does; the sea into what the sky shows where the two meet.
  mat.setupFog = (builder: THREE.NodeBuilder, lit: N): N => {
    if (!(builder as N).fogNode) return lit;
    const c = vec4(lit).toVar();
    const f = smoothstep(seaHorizon.near, seaHorizon.reach, positionView.z.negate()).toVar();
    const to = normalize(positionWorld.xz.sub(cameraPosition.xz));
    const sun = max(dot(to, seaHorizon.sun), 0).toVar();
    // (On a phone the held light leaves next to nothing of the band, and the land has never had it.)
    const land = phone ? seaHorizon.land : mix(seaHorizon.land, vec3(...LOW_SUN), seaHorizon.low.mul(sun.mul(sun).mul(0.65).add(0.35)));
    const far = mix(land, mix(seaHorizon.away, seaHorizon.toward, sun.mul(sun)), isSea);
    return vec4(mix(c.rgb, far, f).add(lights.mul(float(1).sub(f.mul(0.45)))), c.a);
  };
  // A beam goes into the sea more than it lies on it.
  addWorldLight(mat, { sirens: true, blasts: true, headlightTake: mix(float(1), float(0.3), isSea) });
  // In cells (6.10.1): one quad 6 km across lost the depth across it in the low views' clipping, so the paving 7 cm
  // above it (no depth writes, drawn after it) failed its depth test and the bridges vanished into the sea.
  const geo = lift ? liftedGroundGeometry(groundCells(phone)) : new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, SEA_CELLS, SEA_CELLS);
  if (lift) lift.asGround(mat);
  else geo.rotateX(-Math.PI / 2);
  if (!lift) geo.translate((field.minX + field.minX + field.cols * field.cell) / 2, 0, (field.minZ + field.minZ + field.rows * field.cell) / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'island-ground';
  if (lift) mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  void step;
  return {
    mesh,
    field,
    canopy,
    dispose() {
      canopy?.dispose();
      geo.dispose();
      mat.dispose();
      tex.dispose();
      rural?.dispose();
      shore?.dispose();
      urban?.dispose();
    },
  };
}
