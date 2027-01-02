/**
 * Northpass's own things (`parkLayout.ts` says where): the lodge, the bridges, the mill, the lookout and what stands by
 * the trails; the falls and their spray; the hot springs' steam; the hill over the tunnel; the signs; leaves coming down
 * in the wind, and the low sun coming through the big trees. One material for all the models, one for the hill and the
 * cliff, one draw each for the falls, the vapour, the signs, the leaves and the light.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { allAtOnce, inSteps, type CollisionWorld, type QualityTier, type Rest, type Steps } from '../../src/index';
import { addWorldLight, worldLight, type CityMapFile, type WorldLift } from '../../src/kits/urban/index';
import { CURBSIDE_GAME_VERSION, curbsideAssetUrl } from './curbsideRelease';
import { graphFromMap } from './island/islandMap';
import { rock, type Canopy } from './island/mountainLand';
import { sharedShadersOn } from './sharedShaders';
import { alongSpan } from './island/terrain';
import { islandEnv, srgb, ubCloudShade, ubNoise, type N } from './island/ubTsl';
import { FALLS, HILL_SIDE, SPRINGS, SPRING_POOLS, hillOver, parkScenes, parkSolids, straight, type HillOver, type ParkPiece, type ParkSolid } from './parkLayout';
import type { PlaceKit } from './places/types';
import { textureContext } from '../../src/core/paper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, attribute, cameraPosition, clamp, cos, cross, dot, float, Fn, fract, max, min, mix, mod, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3, vec4, texture } = TSL as any;

/** How much of the moving air each tier draws: leaves, shafts of light. */
const AIR: Readonly<Record<QualityTier, { leaves: number; shafts: number }>> = {
  phone: { leaves: 110, shafts: 0 }, low: { leaves: 160, shafts: 0 }, medium: { leaves: 320, shafts: 26 }, high: { leaves: 620, shafts: 60 }, ultra: { leaves: 1100, shafts: 90 },
};
/** The leaves fall in a box this wide and tall round the camera, m. */
const LEAF_BOX = 46, LEAF_TALL = 15;

export interface ParkContext {
  parent: THREE.Group;
  map: CityMapFile;
  tier: QualityTier;
  collision?: CollisionWorld;
  lift?: WorldLift | null;
  canopy?: Canopy | null;
  /** Called between the pieces of what it loads (`inSteps`); what it returns is waited for. */
  rest?: Rest;
}

const uTime = uniform(0), uDawn = uniform(0);

// --- The kit's one material ------------------------------------------------------------------------------------------

/** Wood, shingle, stone, metal and glass by the finish in the colour's alpha (`curbside_park.py` FINISH). */
function parkMaterial(standing: N): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = 'northpass-park';
  const paint = varying(attribute('color', 'vec4'), 'vParkPaint'), kind = paint.a.mul(255);
  const is = (f: number): N => step(abs(kind.sub(f)), 8.9);
  const lamp = is(0), glass = is(36), pool = is(72), metal = is(108), stone = is(144), shingle = is(180), plank = is(216), bark = is(234), log = is(255);
  const p = standing, up = TSL.normalWorld.y, w = positionWorld.xz;
  const run = p.x.add(p.z).mul(0.7);
  m.colorNode = Fn(() => {
    const c = pow(paint.rgb, vec3(2.2)).toVar();
    // Grain along the timber, weather down the boards, courses in the shakes, lichen on the stone.
    const grain = ubNoise(vec2(run.mul(0.9), p.y.mul(13))).mul(0.5).add(ubNoise(vec2(run.mul(3.1), p.y.mul(31))).mul(0.5));
    const boards = ubNoise(vec2(run.mul(11), p.y.mul(0.7))).mul(0.65).add(ubNoise(vec2(run.mul(29), p.y.mul(2.3))).mul(0.35));
    const course = fract(p.y.mul(3.6).add(ubNoise(vec2(run.mul(2.6), p.y.mul(0.2))).mul(0.5)));
    const shakes = smoothstep(0, 0.22, course).mul(0.45).add(0.55).mul(ubNoise(vec2(run.mul(5.3), p.y.mul(3.6))).mul(0.5).add(0.72));
    const grit = ubNoise(vec2(run.mul(1.9), p.y.mul(2.4))).mul(0.7).add(ubNoise(vec2(run.mul(7), p.y.mul(8))).mul(0.4)).add(0.42);
    const tone = float(1).toVar();
    tone.assign(mix(tone, grain.mul(0.75).add(0.6), log));
    // Bark: rich furrowed plates that run up the trunk, darker along the fissures (also smooths fake blob shading on TunnelTree).
    const plates = ubNoise(vec2(p.x.sub(p.z).mul(2.1), p.y.mul(0.24)).add(ubNoise(vec2(run.mul(1.3), p.y.mul(0.9))).mul(0.6)));
    tone.assign(mix(tone, smoothstep(0.015, 0.14, abs(plates.sub(0.5))).mul(0.62).add(0.42).mul(plates.mul(0.45).add(0.75)).mul(ubNoise(vec2(run.mul(13), p.y.mul(2.7))).mul(0.4).add(0.8)), bark));
    tone.assign(mix(tone, boards.mul(0.75).add(0.6), plank));
    tone.assign(mix(tone, shakes, shingle));
    tone.assign(mix(tone, grit, stone));
    tone.assign(mix(tone, ubNoise(vec2(run.mul(2.2), p.y.mul(5))).mul(0.35).add(0.82), metal));
    c.mulAssign(tone);
    // Darker weathered bark and mineral-mottled sinter rims (hot springs pools look too flat-orange/cyan otherwise).
    const rustRim = smoothstep(0.14, 0.3, paint.r.sub(paint.b)).mul(stone).mul(smoothstep(0.5, 0.9, up).add(0.3).clamp(0, 1));
    c.assign(mix(c, c.mul(ubNoise(w.mul(1.9).add(p.y.mul(3))).mul(0.55).add(0.52)), rustRim.mul(0.8)));
    // Moss where it stays wet, and this week's leaves on whatever lies flat enough to hold them.
    const flat = smoothstep(0.35, 0.8, up);
    const moss = smoothstep(0.52, 0.74, ubNoise(w.mul(0.61).add(p.y.mul(0.13)))).mul(smoothstep(0.1, 0.6, up)).mul(max(stone, shingle)).mul(0.6);
    c.assign(mix(c, srgb(0.27, 0.31, 0.15), moss));
    const litter = smoothstep(0.71, 0.79, ubNoise(w.mul(3.7)).mul(0.6).add(ubNoise(w.mul(0.43)).mul(0.5))).mul(flat).mul(max(shingle, max(plank, stone))).mul(0.85);
    c.assign(mix(c, mix(srgb(0.72, 0.42, 0.12), srgb(0.55, 0.22, 0.1), ubNoise(w.mul(2.1))), litter));
    c.assign(mix(c, vec3(0.012, 0.018, 0.022), glass));
    // Hot springs: deeper turquoise-emerald radial sheen with subtle caustics instead of flat baby blue.
    const swirl = ubNoise(w.mul(0.9).add(uTime.mul(0.12))).mul(0.45).add(0.72);
    const caustic = smoothstep(0.55, 0.9, ubNoise(w.mul(2.6).add(vec2(uTime.mul(0.18), uTime.mul(-0.14))))).mul(0.35);
    c.assign(mix(c, c.mul(swirl).mul(vec3(0.62, 0.92, 0.94)).add(vec3(0.12, 0.26, 0.28).mul(caustic)), pool));
    c.mulAssign(float(1).sub(islandEnv.wetness.mul(0.34).mul(max(max(log, bark), max(plank, max(stone, shingle))))));
    return vec4(c.mul(ubCloudShade(w)), 1);
  })();
  const wet = islandEnv.wetness;
  m.roughnessNode = clamp(float(0.86).sub(metal.mul(0.38)).sub(glass.mul(0.74)).sub(pool.mul(0.78)).sub(shingle.mul(0.04)).sub(wet.mul(0.3)), 0.06, 1);
  m.metalnessNode = metal.mul(0.25);
  // Rooms with a lamp on: warm, dimmer at the top, each pane a little different. By day the sky lies in them.
  const pane = ubNoise(vec2(run.mul(0.31), p.y.mul(0.27)).add(3));
  const lit = worldLight.night.mul(step(0.3, pane)).mul(pane.mul(0.7).add(0.55));
  const view = normalize(cameraPosition.sub(positionWorld)), graze = pow(float(1).sub(max(dot(TSL.normalWorld, view), 0)), 3);
  const sky = worldLight.skyTint.mul(graze.mul(0.75).add(0.1)).mul(float(1).sub(worldLight.night.mul(0.9)));
  m.emissiveNode = glass.mul(mix(sky, vec3(1.1, 0.56, 0.22), clamp(lit, 0, 1))).add(lamp.mul(pow(paint.rgb, vec3(2.2))).mul(worldLight.night.mul(3.2).add(0.12))).add(pool.mul(sky.mul(0.38)));
  addWorldLight(m, { sirens: true });
  return m;
}

/** What stands upright on a slope. The rest lies on it, or goes along it: tracks, bridges, crags, canoes. */
const UPRIGHT = new Set(['Lodge', 'Cabin0', 'Cabin1', 'Mill', 'Lookout', 'Gateway', 'TunnelTree', 'Kiosk', 'Camper', 'Locker', 'MotelSign']);

/** Models put down where they stand, in one mesh. A bridge comes as its half: the other is the same, turned about. */
function* joinSteps(put: readonly ParkPiece[], models: ReadonlyMap<string, THREE.Mesh>): Steps<THREE.BufferGeometry> {
  const pieces = put.flatMap((p) => (models.get(p.model)!.userData.half ? [p, { ...p, rot: p.rot + Math.PI }] : [p]));
  let corners = 0, turns = 0;
  for (const p of pieces) { const g = models.get(p.model)!.geometry; corners += g.attributes.position.count; turns += g.index!.count; }
  const place = new Float32Array(corners * 3), facing = new Int8Array(corners * 4), paint = new Uint8Array(corners * 4), foot = new Float32Array(corners * 2), index = corners > 65535 ? new Uint32Array(turns) : new Uint16Array(turns);
  let c = 0, i = 0;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (const p of pieces) {
    const mesh = models.get(p.model)!, g = mesh.geometry, { position, normal, color } = g.attributes, cs = Math.cos(p.rot), sn = Math.sin(p.rot);
    for (let k = 0; k < g.index!.count; k++) index[i++] = c + g.index!.getX(k);
    for (let k = 0; k < position.count; k++, c++) {
      v.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(normal, k);
      const x = p.x + v.x * cs + v.z * sn, z = p.z - v.x * sn + v.z * cs;
      place.set([x, v.y + (p.y ?? 0), z], c * 3);
      foot.set(UPRIGHT.has(p.model) ? [p.x, p.z] : [x, z], c * 2);
      facing.set([(n.x * cs + n.z * sn) * 127, n.y * 127, (-n.x * sn + n.z * cs) * 127, 0], c * 4);
      for (let j = 0; j < 4; j++) paint[c * 4 + j] = Math.round(color.getComponent(k, j) * 255);
      if (c % 1500 === 1499) yield 'northpass: its models';
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(place, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(facing, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(paint, 4, true));
  out.setAttribute('aFoot', new THREE.BufferAttribute(foot, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

// --- Stone the land's own grid is too coarse for ---------------------------------------------------------------------

/** A sheet of points over the land, `rows` × `cols`, each at its own height above the sea. */
function sheet(rows: number, cols: number, at: (r: number, c: number) => [number, number, number], ground: (x: number, z: number) => number): THREE.BufferGeometry {
  const real = new Float32Array(rows * cols * 3), low = new Float32Array(rows * cols * 3), idx: number[] = [], uvs = new Float32Array(rows * cols * 2);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c, [x, y, z] = at(r, c);
      real.set([x, y, z], i * 3);
      low.set([x, y - ground(x, z), z], i * 3);
      uvs.set([c / (cols - 1), r / (rows - 1)], i * 2);
      if (r && c) { const a = i - cols - 1, b = i - cols, d = i - 1; idx.push(a, d, b, b, d, i); }
    }
  }
  // Lit as it stands, drawn as it lies on the land.
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(real, 3));
  g.computeVertexNormals();
  g.setAttribute('position', new THREE.BufferAttribute(low, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

const swell = (x: number, z: number): number => Math.sin(x * 0.31 + 1.3) * Math.cos(z * 0.27) * 0.5 + Math.sin(x * 0.73 - z * 0.61) * 0.3 + Math.sin(x * 1.7 + z * 1.3) * 0.2;

/** Stone thrust abutments at both ends of the arch bridge, seated deep into the gorge walls. */
function archAbutments(from: readonly [number, number], to: readonly [number, number], lift: WorldLift): THREE.BufferGeometry {
  const dx = to[0] - from[0], dz = to[1] - from[1], len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len, rx = -uz, rz = ux;
  const pos: number[] = [], idx: number[] = [];
  const addBox = (cx: number, cz: number, top: number, bottom: number, along: number, across: number) => {
    const base = pos.length / 3;
    const pts: [number, number, number][] = [];
    for (const y of [bottom, top]) {
      const flare = y === bottom ? 1.25 : 1;
      for (const [sa, sr] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const px = cx + ux * sa * along * 0.5 * flare + rx * sr * across * 0.5 * flare;
        const pz = cz + uz * sa * along * 0.5 * flare + rz * sr * across * 0.5 * flare;
        pts.push([px, y - lift.height(px, pz), pz]);
      }
    }
    for (const p of pts) pos.push(...p);
    // Outward CCW winding: p0..p3 is CW viewed from +Y, so top is (4,7,6,5) and sides run (i, i+4, j+4, j).
    const q = (a: number, b: number, c: number, d: number) => idx.push(base + a, base + b, base + c, base + a, base + c, base + d);
    q(0, 4, 5, 1); q(1, 5, 6, 2); q(2, 6, 7, 3); q(3, 7, 4, 0); q(4, 7, 6, 5);
  };
  const deckY = Math.min(lift.height(from[0], from[1]), lift.height(to[0], to[1])) - 1.2;
  // Place thrust piers at the gorge rims (k = 0.26 and 0.77) where the steel arch ribs meet the canyon walls.
  for (const k of [0.26, 0.77]) {
    addBox(from[0] + dx * k, from[1] + dz * k, deckY, deckY - 34, 10, 16);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** The cliff the falls go over: a shelf out from the lip, level with the land on either hand, and a wall down to the pool. */
export function cliff(lift: WorldLift): THREE.BufferGeometry {
  const { x, z, dx, dz, edge, top, foot, wide } = FALLS, SIDE = 50, COLS = 34, SHELF = 5, WALL = 13;
  return sheet(SHELF + WALL, COLS, (r, c) => {
    const u = (c / (COLS - 1) - 0.5) * 2 * SIDE, off = Math.max(0, Math.abs(u) - wide / 2 - 1);
    const aside = Math.min(1, off / 9), land = (o: number) => lift.height(x + dx * o + dz * u, z + dz * o - dx * u);
    // By the water the lip itself; away from it, what the land there comes to, and a little stone on that.
    const crown = (o: number) => (top - 0.9) * (1 - aside) + (land(o) + 0.5 + 0.9 * swell(u, 3)) * aside;
    // It comes forward on both sides of the water, and further out it bends round into the gorge's walls.
    const forward = off > 0 ? Math.max(0, 7 - off * 0.3) * 0.35 + Math.max(0, Math.abs(u) - 26) * 0.16 : 0;
    let out: number, y: number;
    if (r < SHELF) {
      out = -6 + ((edge + 6) * r) / (SHELF - 1) + forward;
      y = crown(out);
    } else {
      const k = (r - SHELF + 1) / WALL;
      const lip = crown(edge + forward);
      y = lip + (foot - 6 - lip) * k;
      // It leans out in ledges, and stands back from the water.
      out = edge + k * 7 + Math.floor(k * 4.2) * 0.9 + swell(u * 1.2, y * 0.6) * (off > 0 ? 3 : 0.8) + forward;
    }
    const px = x + dx * out + dz * u, pz = z + dz * out - dx * u;
    return [px, y, pz];
  }, (px, pz) => lift.height(px, pz));
}

/** The hill over the tunnel, laid on what is drawn there, with a face down to the portal at both ends. */
export function hillMesh(hill: HillOver, lift: WorldLift): THREE.BufferGeometry[] {
  return hill.spans.map((s) => {
    const length = Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]), rows = Math.round(length / 3) + 1, cols = Math.round((HILL_SIDE * 2) / 3) + 1;
    const dx = (s.to[0] - s.from[0]) / length, dz = (s.to[1] - s.from[1]) / length;
    return sheet(rows + 2, cols, (row, c) => {
      const r = Math.min(rows - 1, Math.max(0, row - 1)), face = row !== r + 1;
      const run = 0.02 + ((length - 0.04) * r) / (rows - 1), side = (c / (cols - 1) - 0.5) * 2 * (HILL_SIDE - 0.05), x = s.from[0] + dx * run + dz * side, z = s.from[1] + dz * run - dx * side;
      const over = hill.over(x, z);
      // The face stops over the bore, behind the portal's head.
      if (face) return [x, lift.height(x, z) + (over > 0.4 && Math.abs(side) < 9 ? Math.min(over, 8.4) : -0.6), z];
      return [x, lift.height(x, z) + (over > 0.4 ? over + swell(x, z) * 0.35 * Math.min(1, over / 6) : -0.6), z];
    }, (x, z) => lift.height(x, z));
  });
}

/** Turf where it is flat enough, rock where it isn't; wet and dark by the falls. */
function hillMaterial(lift: WorldLift): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  m.name = 'northpass-rock';
  const w = positionWorld.xz, y = lift.heightNode(w).add(varying(positionGeometry.y, 'vOverLand')), up = TSL.normalWorld.y;
  m.colorNode = Fn(() => {
    const turf = mix(srgb(0.33, 0.3, 0.15), srgb(0.5, 0.4, 0.2), ubNoise(w.mul(0.35))).mul(ubNoise(w.mul(2.7)).mul(0.5).add(0.7));
    const bare = float(1).sub(smoothstep(0.62, 0.82, up.add(ubNoise(w.mul(0.3)).sub(0.5).mul(0.2))));
    const c = mix(turf, rock(w.add(vec2(y.mul(0.23), 0)), y), bare).toVar();
    const spray = float(1).sub(smoothstep(8, 34, w.sub(vec2(FALLS.x + FALLS.dx * 34, FALLS.z + FALLS.dz * 34)).length())).toVar();
    const moss = smoothstep(0.42, 0.7, ubNoise(vec2(w.x.add(w.y).mul(0.4), y.mul(0.19)))).mul(spray);
    c.assign(mix(c.mul(float(1).sub(spray.mul(0.22))), srgb(0.27, 0.37, 0.16), moss.mul(0.6)));
    return vec4(c.mul(float(1).sub(islandEnv.wetness.mul(0.3))).mul(ubCloudShade(w)), 1);
  })();
  addWorldLight(m);
  return m;
}

// --- Water in the air ------------------------------------------------------------------------------------------------

/** The falls: a sheet that runs off the shelf and drops, torn into threads that stretch as they go. */
function falls(lift: WorldLift): THREE.Mesh {
  const { x, z, dx, dz, edge, top, foot, wide } = FALLS, COLS = 13, ROWS = 26, G = 9.81, drop = Math.sqrt((2 * (top - foot)) / G);
  const geo = sheet(ROWS, COLS, (r, c) => {
    const u = (c / (COLS - 1) - 0.5) * wide, t = (r / (ROWS - 1)) * (drop + 1.6) - 1.6;
    const out = t < 0 ? edge + t * 7.5 : edge + t * 4.4, y = t < 0 ? top + 0.1 : top + 0.1 - (G * t * t) / 2;
    const spread = 1 + Math.max(0, t) * 0.06;
    return [x + dx * out + dz * u * spread, y + Math.cos((u / wide) * Math.PI) * 0.5, z + dz * out - dx * u * spread];
  }, (px, pz) => lift.height(px, pz));
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.55, side: THREE.DoubleSide, forceSinglePass: true });
  m.name = 'northpass-falls';
  const t = uv().y.mul(drop + 1.6).sub(1.6), across = uv().x.mul(wide), when = uTime.sub(t);
  // Noise by when the water left the lip: it holds together, and stretches as it speeds up.
  const threads = ubNoise(vec2(across.mul(1.8), when.mul(1.1))).mul(0.45).add(ubNoise(vec2(across.mul(5.1).add(7), when.mul(2.7))).mul(0.35)).add(ubNoise(vec2(across.mul(11.3).add(19), when.mul(4.5))).mul(0.2));
  const side = smoothstep(0, 0.18, uv().x).mul(smoothstep(1, 0.82, uv().x)), late = smoothstep(0, drop, t);
  const lipFoam = float(1).sub(smoothstep(-0.6, 0.6, t)).mul(smoothstep(-1.6, -0.5, t));
  m.colorNode = Fn(() => {
    const foam = clamp(smoothstep(0.48, 0.78, threads).add(lipFoam.mul(0.38)), 0, 1);
    const body = mix(srgb(0.18, 0.36, 0.42), srgb(0.84, 0.90, 0.94), foam);
    const torn = smoothstep(late.mul(0.32).add(0.16), late.mul(0.2).add(0.54), threads.add(side.mul(0.24)).sub(0.08));
    const a = max(torn.mul(side).mul(0.92), lipFoam.mul(side).mul(0.68));
    return vec4(body.mul(ubCloudShade(positionWorld.xz)), max(a, smoothstep(-0.2, -1.4, t).mul(side).mul(0.42)));
  })();
  m.emissiveNode = worldLight.skyTint.mul(0.05).mul(float(1).sub(worldLight.night.mul(0.75)));
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'northpass-falls';
  mesh.renderOrder = 3;
  return mesh;
}

/** Spray and steam: soft puffs that rise, spread and thin, each in its own time. One draw. */
function vapour(lift: WorldLift, phone: boolean): THREE.Mesh {
  const puffs: number[][] = [];
  let seed = 7;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // x, z, above the ground, size; rise, seconds, phase, how thick; dawn (steam shows in cold air, spray always).
  const spray = phone ? 16 : 34, steam = phone ? 3 : 7;
  for (let i = 0; i < spray; i++) {
    const a = rand() * Math.PI * 2, r = 5 + rand() * 13, out = FALLS.edge + 15;
    puffs.push([FALLS.x + FALLS.dx * out + Math.cos(a) * r, FALLS.z + FALLS.dz * out + Math.sin(a) * r * 0.7, 1 + rand() * 4, 6 + rand() * 9, 5 + rand() * 16, 5 + rand() * 4, rand(), 0.2, 0]);
  }
  for (const [px, pz, r] of SPRING_POOLS) {
    for (let i = 0; i < steam; i++) {
      const a = rand() * Math.PI * 2, k = Math.sqrt(rand()) * r * 0.8;
      puffs.push([SPRINGS.x + px + Math.cos(a) * k, SPRINGS.z + pz + Math.sin(a) * k, 0.9, 1.6 + rand() * 2, 3.2 + rand() * 4, 5 + rand() * 5, rand(), 0.17, 1]);
    }
  }
  const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.attributes.position = quad.attributes.position;
  g.attributes.uv = quad.attributes.uv;
  g.attributes.normal = quad.attributes.normal;
  g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => [p[0], p[1], p[2], p[3]])), 4));
  g.setAttribute('aGo', new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => [p[4], p[5], p[6], p[7] * (p[8] ? -1 : 1)])), 4));
  g.instanceCount = puffs.length;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  m.name = 'northpass-vapour';
  m.userData.unlifted = true;
  const at: N = attribute('aPuff', 'vec4'), go: N = attribute('aGo', 'vec4');
  const life = fract(uTime.div(go.y).add(go.z)), cold = step(go.w, 0);
  const size = at.w.mul(life.mul(1.5).add(0.6));
  const wind = vec2(0.7, 0.35).mul(life.mul(go.y));
  const middle = vec3(at.x.add(wind.x), at.z.add(go.x.mul(life)).add(lift.liftNode(at.xy)), at.y.add(wind.y));
  const facing = normalize(vec3(cameraPosition.x.sub(middle.x), 0.0001, cameraPosition.z.sub(middle.z))), right = vec3(facing.z, 0, facing.x.negate());
  m.positionNode = middle.add(right.mul(positionGeometry.x.mul(size))).add(vec3(0, positionGeometry.y.mul(size), 0));
  const thick = varying(abs(go.w).mul(smoothstep(0, 0.18, life)).mul(smoothstep(1, 0.45, life)).mul(mix(float(1), uDawn.mul(1.5).add(worldLight.night.mul(0.7)).add(0.5), cold)), 'vPuff');
  const own = varying(go.z.mul(19), 'vPuffOwn');
  m.colorNode = Fn(() => {
    const q = uv().sub(0.5), soft = smoothstep(0.5, 0.05, q.length()), wisp = ubNoise(uv().mul(2.6).add(vec2(own, own.mul(1.7).sub(uTime.mul(0.12))))).mul(0.8).add(0.35);
    // Lit through from behind by a low sun.
    const v = normalize(positionWorld.sub(cameraPosition)), through = pow(max(dot(v, islandEnv.sunDir), 0), 6);
    const day = float(1).sub(worldLight.night.mul(0.9));
    const c = worldLight.skyTint.mul(0.75).add(0.22).mul(day).add(vec3(1, 0.72, 0.45).mul(through).mul(day).mul(0.8));
    return vec4(c, clamp(soft.mul(wisp).mul(thick), 0, 0.6));
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'northpass-vapour';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Leaves coming down where the woods turn: a box of them goes with the camera, each the colour of the tree it left. */
function leaves(count: number, lift: WorldLift, canopy: Canopy): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(count * 4);
  let seed = 41;
  for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0, 0, -0.42, 0.62, 0, 0, 0, 0, 0.42], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.75 });
  m.name = 'northpass-leaves';
  m.userData.unlifted = true;
  const s: N = attribute('aSeed', 'vec4');
  const drift = vec2(1.1, 0.6).mul(uTime).add(vec2(sin(uTime.mul(0.9).add(s.x.mul(40))), cos(uTime.mul(0.8).add(s.y.mul(40)))).mul(0.8));
  const flat = mod(s.xy.mul(LEAF_BOX).add(drift).sub(cameraPosition.xz), LEAF_BOX).sub(LEAF_BOX / 2).add(cameraPosition.xz);
  const high = mod(s.z.mul(LEAF_TALL).sub(uTime.mul(s.w.mul(0.5).add(0.75))), LEAF_TALL);
  const wood = canopy.at(flat, sharedShadersOn()), gold = smoothstep(1.15, 1.6, wood.r.div(max(wood.g, 0.002))).mul(smoothstep(2.5, 5, wood.a));
  const size = step(s.w, gold).mul(s.w.mul(0.06).add(0.085)).mul(smoothstep(0, 0.4, high));
  const a = uTime.mul(s.w.mul(2.2).add(1.4)).add(s.x.mul(30)), b = s.y.mul(6.28).add(uTime.mul(0.7));
  const p = positionGeometry.mul(size);
  const rolled = vec3(p.x, p.z.mul(sin(a)), p.z.mul(cos(a)));
  const turned = vec3(rolled.x.mul(cos(b)).add(rolled.z.mul(sin(b))), rolled.y.add(rolled.x.mul(sin(a.mul(0.7))).mul(0.6)), rolled.z.mul(cos(b)).sub(rolled.x.mul(sin(b))));
  m.positionNode = vec3(flat.x, high.add(lift.liftNode(flat)), flat.y).add(turned);
  const tone = varying(mix(vec3(1, 0.52, 0.08), wood.rgb.mul(3.4), 0.55).mul(s.z.mul(0.7).add(0.65)), 'vLeafTone');
  m.colorNode = vec4(clamp(tone, 0, 1), 1);
  m.emissiveNode = tone.mul(0.18).mul(float(1).sub(worldLight.night));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'northpass-leaves';
  mesh.frustumCulled = false;
  return mesh;
}

/** The low sun between the trunks: long soft blades of light, seen best looking toward it. */
function shafts(count: number, map: CityMapFile, lift: WorldLift): THREE.Mesh | null {
  const woods = map.surfaces.filter((s) => s.id === 'old-growth' || s.id === 'birch-wood');
  if (!woods.length) return null;
  const at: number[] = [];
  let seed = 23;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    const { poly } = woods[i % 3 === 2 ? woods.length - 1 : 0], a = poly[Math.floor(rand() * poly.length)], cx = poly.reduce((n, p) => n + p[0], 0) / poly.length, cz = poly.reduce((n, p) => n + p[1], 0) / poly.length, k = Math.sqrt(rand()) * 0.95;
    at.push(cx + (a[0] - cx) * k, cz + (a[1] - cz) * k, 1.1 + rand() * 2.6, rand());
  }
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1, 1, 1).translate(0, 0.5, 0);
  g.index = quad.index;
  g.attributes.position = quad.attributes.position;
  g.attributes.normal = quad.attributes.normal;
  g.attributes.uv = quad.attributes.uv;
  g.setAttribute('aShaft', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.instanceCount = count;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'northpass-shafts';
  m.userData.unlifted = true;
  const s: N = attribute('aShaft', 'vec4'), sun = islandEnv.sunDir;
  const foot = vec3(s.x, lift.liftNode(s.xy), s.y), way = normalize(vec3(sun.x, max(sun.y, 0.16), sun.z));
  const toEye = normalize(cameraPosition.sub(foot)), side = normalize(cross(way, toEye));
  m.positionNode = foot.add(way.mul(positionGeometry.y.mul(34))).add(side.mul(positionGeometry.x.mul(s.z)));
  const own = varying(s.w, 'vShaft'), far = varying(cameraPosition.sub(foot).length(), 'vShaftFar');
  m.colorNode = Fn(() => {
    const v = normalize(positionWorld.sub(cameraPosition)), toward = pow(max(dot(v, normalize(sun)), 0), 3);
    const low = smoothstep(0.02, 0.12, sun.y).mul(float(1).sub(smoothstep(0.5, 0.85, sun.y))).mul(float(1).sub(worldLight.night));
    const blade = smoothstep(0, 0.45, uv().x).mul(smoothstep(1, 0.55, uv().x)).mul(smoothstep(0, 0.12, uv().y)).mul(smoothstep(1, 0.5, uv().y));
    const dust = ubNoise(vec2(uv().x.mul(3).add(own.mul(31)), uv().y.mul(5).sub(uTime.mul(0.05)))).mul(0.6).add(0.55);
    const breath = ubNoise(vec2(own.mul(17), uTime.mul(0.045))).mul(0.8).add(0.35);
    const reach = smoothstep(4, 14, far).mul(smoothstep(170, 70, far));
    const much = blade.mul(dust).mul(breath).mul(reach).mul(low).mul(toward.mul(1.1).add(0.16)).mul(float(1).sub(islandEnv.wetness.mul(0.85))).mul(0.3);
    return vec4(vec3(1, 0.74, 0.42).mul(much), 1);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'northpass-shafts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

// --- The signs -------------------------------------------------------------------------------------------------------

const SIGNS: readonly { text: string; ground: string; ink: string; neon?: boolean }[] = [
  { text: 'NORTHPASS  NATIONAL  PARK', ground: '#2f4a3a', ink: '#f2dfae' },
  { text: 'MIRROR LAKE LODGE  ·  1926', ground: '#3a2415', ink: '#f0cf8d' },
  { text: 'PINE  MOTOR  LODGE', ground: '#7c2a22', ink: '#ffd9a0', neon: true },
  { text: 'VACANCY  ·  COLOUR TV', ground: '#2b4436', ink: '#7dffd0', neon: true },
  { text: 'TRAILHEAD', ground: '#33503f', ink: '#f2dfae' },
  { text: 'EAGLE CREEK LUMBER CO.', ground: '#80766a', ink: '#40362c' },
  { text: 'NORTHPASS TUNNEL  1928', ground: '#d2c6ad', ink: '#4a4238' },
  { text: 'TUNNEL TREE  ·  2,140 YEARS  ·  CLEARANCE 5.9 m', ground: '#4c3524', ink: '#f2dfae' },
];
/** Panels on a model: the row, its middle, how wide and tall, and which way it looks (0: the model's front). */
const PANELS: Readonly<Record<string, readonly (readonly [number, number, number, number, number, number, number])[]>> = {
  Gateway: [[0, 0, 5.4, 0.13, 8.4, 1.05, 0], [0, 0, 5.4, -0.13, 8.4, 1.05, Math.PI]],
  Lodge: [[1, 0, 6.85, 14.24, 7.4, 0.86, 0]],
  MotelSign: [[2, 0, 7.55, 0.29, 7, 1.5, 0], [2, 0, 7.55, -0.29, 7, 1.5, Math.PI], [3, 0, 5.4, 0.24, 4.3, 0.66, 0], [3, 0, 5.4, -0.24, 4.3, 0.66, Math.PI]],
  Kiosk: [[4, 0, 1.98, 0.12, 2, 0.24, 0]],
  Mill: [[5, 3.5, 5.3, 7.72, 13, 1.5, 0]],
  Portal: [[6, 0, 10.45, 1.13, 9.4, 1, 0]],
  TunnelTree: [[7, 0, 7.1, 7.3, 6.6, 0.6, 0], [7, 0, 7.1, -7.3, 6.6, 0.6, Math.PI]],
};

/** Paintings on the shops' side walls, by what the shop's sign says: two to a band, under the signs in the atlas. */
const MURALS: Readonly<Record<string, number>> = { 'GENERAL STORE': 0, 'TIMBER DINER': 1, OUTFITTERS: 2, 'RIDGE GAS': 3, 'STUMP BAR': 1, HARDWARE: 0, 'TRADING POST': 2 };
const MURAL_W = 512, MURAL_H = 192;

/** One of the four, faded by a few dozen winters. */
function paintMural(ctx: CanvasRenderingContext2D, k: number): void {
  const W = MURAL_W, H = MURAL_H;
  const range = (y: number, tall: number, step: number, seed: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i <= W / step; i++) ctx.lineTo(i * step, y - (Math.abs(Math.sin((i + seed) * 2.4)) * 0.6 + Math.abs(Math.sin((i + seed) * 1.1)) * 0.4) * tall);
    ctx.lineTo(W, H);
    ctx.fill();
  };
  const firs = (y: number, tall: number, step: number, colour: string) => {
    ctx.fillStyle = colour;
    for (let i = 0; i * step < W + step; i++) {
      const x = i * step + Math.sin(i * 7.3) * step * 0.3, t = tall * (0.7 + 0.3 * Math.sin(i * 3.7));
      for (const [up, half] of [[0, 0.34], [0.28, 0.27], [0.55, 0.18]]) { ctx.beginPath(); ctx.moveTo(x - t * half, y - t * up); ctx.lineTo(x, y - t * (up + 0.46)); ctx.lineTo(x + t * half, y - t * up); ctx.fill(); }
    }
  };
  const words = (text: string, x: number, y: number, size: number, ink: string, shade: string, wide = W - 40) => {
    ctx.font = `700 ${size}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = shade;
    ctx.fillText(text, x + 3, y + 3, wide);
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y, wide);
  };
  if (k === 0) {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    for (const [at, c] of [[0, '#3f7f94'], [0.55, '#efb571'], [1, '#e8794a']] as const) sky.addColorStop(at, c);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fbe3a4';
    ctx.beginPath();
    ctx.arc(W * 0.7, H * 0.5, 30, 0, Math.PI * 2);
    ctx.fill();
    range(H * 0.78, 92, 34, 2, '#7d5f74');
    range(H * 0.82, 52, 26, 5, '#4a4a5e');
    ctx.fillStyle = '#2f7c86';
    ctx.fillRect(0, H * 0.8, W, H);
    ctx.fillStyle = 'rgba(251,227,164,.55)';
    for (let i = 0; i < 7; i++) ctx.fillRect(W * 0.7 - 34 + i * 3, H * 0.82 + i * 5, 68 - i * 6, 2);
    firs(H * 0.86, 44, 26, '#1f3f35');
    words('NORTHPASS', W * 0.42, H * 0.42, 74, '#fff2d2', '#7a2f22');
    words('greetings from', W * 0.24, H * 0.15, 25, '#fff2d2', '#2c5a68');
  } else if (k === 1) {
    ctx.fillStyle = '#8f2f25';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#efe0bd';
    ctx.beginPath();
    ctx.ellipse(W * 0.2, H * 0.62, 74, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d8953f';
    ctx.beginPath();
    ctx.moveTo(W * 0.09, H * 0.58);
    ctx.lineTo(W * 0.31, H * 0.58);
    ctx.quadraticCurveTo(W * 0.27, H * 0.33, W * 0.2, H * 0.33);
    ctx.quadraticCurveTo(W * 0.13, H * 0.33, W * 0.09, H * 0.58);
    ctx.fill();
    ctx.strokeStyle = '#efe0bd';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const x of [0.16, 0.2, 0.24]) { ctx.beginPath(); ctx.moveTo(W * x, H * 0.27); ctx.quadraticCurveTo(W * (x + 0.025), H * 0.2, W * x, H * 0.14); ctx.stroke(); }
    words('HUCKLEBERRY PIE', W * 0.66, H * 0.35, 40, '#efe0bd', '#4f1712', W * 0.6);
    words('a slice, a coffee, a view', W * 0.66, H * 0.62, 25, '#f0b75f', '#4f1712', W * 0.6);
  } else if (k === 2) {
    ctx.fillStyle = '#d9c9a0';
    ctx.fillRect(0, 0, W, H);
    range(H * 0.72, 70, 40, 1, '#8aa39a');
    firs(H * 0.76, 48, 30, '#47685a');
    ctx.fillStyle = '#3c6f78';
    ctx.fillRect(0, H * 0.74, W, H);
    ctx.fillStyle = '#b8402b';
    ctx.beginPath();
    ctx.moveTo(W * 0.16, H * 0.68);
    ctx.quadraticCurveTo(W * 0.5, H * 0.86, W * 0.84, H * 0.68);
    ctx.quadraticCurveTo(W * 0.8, H * 0.95, W * 0.5, H * 0.95);
    ctx.quadraticCurveTo(W * 0.2, H * 0.95, W * 0.16, H * 0.68);
    ctx.fill();
    words('BOOTS · MAPS · CANOES', W * 0.5, H * 0.2, 44, '#33463d', '#f1e6c6');
  } else {
    ctx.fillStyle = '#27463f';
    ctx.fillRect(0, 0, W, H);
    range(H, 58, 38, 4, '#1b332e');
    ctx.fillStyle = '#e2a43c';
    ctx.beginPath();
    ctx.arc(W * 0.17, H * 0.5, 62, 0, Math.PI * 2);
    ctx.fill();
    firs(H * 0.72, 88, 200, '#27463f');
    words('LAST GAS', W * 0.64, H * 0.36, 66, '#f3e3bd', '#10201c', W * 0.62);
    words('BEFORE THE PASS', W * 0.64, H * 0.68, 32, '#e2a43c', '#10201c', W * 0.6);
  }
  // Boards, and where the weather got at them.
  for (let y = 0; y < H; y += 12) { ctx.fillStyle = 'rgba(20,12,6,.16)'; ctx.fillRect(0, y, W, 1.5); }
  for (let i = 0; i < 260; i++) { const a = Math.sin(i * 12.9898) * 43758.5, b = Math.sin(i * 78.233) * 12543.1; ctx.fillStyle = `rgba(${i % 3 ? '226,214,188' : '60,46,34'},.13)`; ctx.fillRect((a - Math.floor(a)) * W, (b - Math.floor(b)) * H, 4 + (i % 7) * 5, 2 + (i % 4)); }
}

function signs(pieces: readonly ParkPiece[], lots: CityMapFile['lots']): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'), ROW = 64, WIDE = 1024;
  canvas.width = WIDE;
  const TALL = canvas.height = ROW * SIGNS.length + MURAL_H * 2;
  const ctx = textureContext(canvas)!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // As wide as its board is for its height, so its letters keep their shape there.
  const wide = SIGNS.map(() => WIDE);
  for (const [row, , , , w, h] of Object.values(PANELS).flat()) wide[row] = (ROW * w) / h;
  SIGNS.forEach((s, i) => {
    const across = wide[i];
    ctx.save();
    ctx.translate(0, i * ROW);
    ctx.beginPath();
    ctx.rect(0, 0, WIDE, ROW);
    ctx.clip();
    ctx.fillStyle = s.ground;
    ctx.fillRect(0, 0, WIDE, ROW);
    for (let k = 0; k < 90; k++) { ctx.fillStyle = `rgba(${k % 2 ? '255,240,210' : '20,12,6'},.05)`; ctx.fillRect(0, (k * 37) % ROW, WIDE, 1 + (k % 3)); }
    ctx.scale(WIDE / across, 1);
    const letters = (px: number) => { ctx.font = `700 ${px}px ${s.neon ? 'Futura, "Trebuchet MS", sans-serif' : 'Georgia, "Times New Roman", serif'}`; };
    letters(46);
    letters(Math.min(46, (46 * (across - 24)) / ctx.measureText(s.text).width));
    if (s.neon) { ctx.strokeStyle = s.ink; ctx.lineWidth = 2.6; ctx.strokeText(s.text, across / 2, ROW / 2 + 2); }
    else { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillText(s.text, across / 2 + 1, ROW / 2 + 4); ctx.fillStyle = s.ink; ctx.fillText(s.text, across / 2, ROW / 2 + 2); }
    ctx.strokeStyle = s.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 5, across - 8, ROW - 10);
    ctx.restore();
  });
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate((k % 2) * MURAL_W, ROW * SIGNS.length + (k >> 1) * MURAL_H);
    ctx.beginPath();
    ctx.rect(0, 0, MURAL_W, MURAL_H);
    ctx.clip();
    paintMural(ctx, k);
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], glow: number[] = [], foot: number[] = [], idx: number[] = [];
  /** A board of the atlas (its middle and half size, in the atlas's pixels) at (x, z) of something turned `rot`. */
  const board = (at: { x: number; z: number; rot: number }, x: number, y: number, z: number, w: number, h: number, turn: number, [ax, ay, hw, hh]: readonly number[], neon: number) => {
    const c = Math.cos(at.rot), s = Math.sin(at.rot), a = at.rot + turn, i = pos.length / 3, cx = at.x + x * c + z * s, cz = at.z - x * s + z * c;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(cx + (Math.cos(a) * u * w) / 2, y + (v * h) / 2, cz - (Math.sin(a) * u * w) / 2);
      nor.push(Math.sin(a), 0, Math.cos(a));
      uvs.push((ax + u * hw) / WIDE, 1 - (ay - v * hh) / TALL);
      glow.push(neon);
      foot.push(at.x, at.z);
    }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (const p of pieces) for (const [row, x, y, z, w, h, turn] of PANELS[p.model] ?? []) board(p, x, y, z, w, h, turn, [WIDE / 2, (row + 0.5) * ROW, WIDE / 2, ROW * 0.49], SIGNS[row].neon ? 1 : 0);
  for (const l of lots) {
    const k = MURALS[l.sign ?? ''];
    if (k === undefined) continue;
    const w = l.d * 0.78, h = Math.min(l.h - 1.6, (w * MURAL_H) / MURAL_W);
    for (const side of [-1, 1]) board(l, side * (l.w / 2 + 0.05), h / 2 + 0.95, 0, w, h, (side * Math.PI) / 2, [((k % 2) + 0.5) * MURAL_W, ROW * SIGNS.length + ((k >> 1) + 0.5) * MURAL_H, MURAL_W * 0.495, MURAL_H * 0.495], 0);
  }
  if (!idx.length) { map.dispose(); return null; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aNeon', new THREE.Float32BufferAttribute(glow, 1));
  g.setAttribute('aFoot', new THREE.Float32BufferAttribute(foot, 2));
  g.setIndex(idx);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.name = 'northpass-signs';
  m.userData.standsAt = attribute('aFoot', 'vec2');
  const paint: N = (texture(map, uv()) as N).toVar(), neon: N = attribute('aNeon', 'float');
  m.colorNode = vec4(paint.rgb, 1);
  // The tubes: the paint's own bright strokes. One of them has buzzed since June.
  const tube = smoothstep(0.42, 0.75, max(paint.r, paint.g)), buzz = step(0.1, fract(sin(worldLight.time.mul(9).floor()).mul(43.7))).mul(0.35).add(0.65);
  m.emissiveNode = paint.rgb.mul(tube).mul(neon).mul(worldLight.night.mul(2.4).add(0.15)).mul(mix(float(1), buzz, step(uv().x, 0.34).mul(step(0.5, uv().y))));
  addWorldLight(m);
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'northpass-signs';
  mesh.userData.map = map;
  return mesh;
}

// --- All of it -------------------------------------------------------------------------------------------------------

/** Builds the park. Its bridges, tunnel and hill come from the map's own spans, so they move with them in the Studio. */
export function buildPark(ctx: ParkContext): PlaceKit | null {
  return allAtOnce(buildParkSteps(ctx));
}

/** Sliced version of {@link buildPark} for seamless road crossings. */
export function* buildParkSteps({ parent, map, tier, collision, lift, canopy, rest }: ParkContext): Steps<PlaceKit | null> {
  if (!lift) return null;
  const group = new THREE.Group();
  group.name = 'northpass-park';
  parent.add(group);
  const graph = graphFromMap(map), scenes = parkScenes(map, graph), pieces = scenes.flatMap((s) => s.pieces), phone = tier === 'phone' || tier === 'low';
  const solids: ParkSolid[] = parkSolids(scenes), keys: string[] = [];
  if (collision) for (const s of solids) for (const b of straight(s)) { const key = `park-${keys.length}`; collision.addBoxCenter(key, b.x, b.z, b.w, b.d, 'solid', b.h); keys.push(key); }
  const hill = hillOver(map, lift.grid);
  yield 'northpass: hill & solids';
  const meshes: THREE.Mesh[] = [], shown: { mesh: THREE.Mesh; x: number; z: number; reach: number }[] = [];
  const add = (mesh: THREE.Mesh | null, solid = false) => {
    if (!mesh) return;
    mesh.castShadow = mesh.receiveShadow = solid;
    meshes.push(mesh);
    group.add(mesh);
  };
  const stone = hillMaterial(lift);
  const archSpan = map.terrain?.spans?.find((s) => s.id === 'arch-bridge');
  const cliffGeo = cliff(lift);
  yield 'northpass: cliff';
  // Solid stone thrust abutments merged into the cliff mesh (0 extra draws), anchoring both steel arch rib ends into the gorge walls.
  const rockGeo = archSpan ? (mergeGeometries([cliffGeo, archAbutments(archSpan.from, archSpan.to, lift)], false) ?? cliffGeo) : cliffGeo;
  if (rockGeo !== cliffGeo) cliffGeo.dispose();
  add(new THREE.Mesh(rockGeo, stone), true);
  yield 'northpass: cliff';
  // From above, the hill over a tunnel opens for whoever is in it.
  const uOpen = uniform(0), away = new THREE.Vector3();
  if (hill) {
    const over = stone.clone();
    over.positionNode = vec3(positionGeometry.x, mix(positionGeometry.y, float(-9), uOpen), positionGeometry.z);
    for (const geo of hillMesh(hill, lift)) {
      const mesh = new THREE.Mesh(geo, over);
      mesh.name = 'northpass-hill';
      mesh.onBeforeRender = (_r, _s, camera) => { uOpen.value = camera.getWorldDirection(away).y < -0.72 ? 1 : 0; };
      add(mesh, true);
    }
    yield 'northpass: tunnel hill';
  }
  add(falls(lift));
  add(vapour(lift, phone));
  const air = AIR[tier];
  if (canopy) add(leaves(air.leaves, lift, canopy));
  if (air.shafts) add(shafts(air.shafts, map, lift));
  yield 'northpass: air & water';
  const boards = signs(pieces, map.lots);
  add(boards);
  yield 'northpass: signs';
  const wood = parkMaterial(vec3(positionWorld.x, varying(positionGeometry.y, 'vStanding'), positionWorld.z));
  wood.userData.standsAt = attribute('aFoot', 'vec2');
  let gone = false;
  /** Once it is here: a piece at a time (`rest`), and no further when the place was let go of meanwhile. */
  function* takeIn(scene: THREE.Object3D): Steps<void> {
    const models = new Map<string, THREE.Mesh>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o instanceof THREE.Mesh) { models.set(o.name, o); for (const m of [o.material].flat() as THREE.Material[]) m.dispose(); } });
    try {
      for (const m of models.values()) { m.geometry.computeVertexNormals(); yield 'northpass: its models'; if (gone) return; }
      for (const s of scenes) {
        const joined = yield* joinSteps(s.pieces, models);
        if (gone) return joined.dispose();
        const mesh = new THREE.Mesh(joined, wood);
        mesh.name = `northpass-${s.id}`;
        add(mesh, true);
        const { center, radius } = mesh.geometry.boundingSphere!;
        shown.push({ mesh, x: center.x, z: center.z, reach: s.reach * (phone ? 0.72 : 1) + radius });
      }
    } finally {
      for (const m of models.values()) m.geometry.dispose();
    }
  }
  const ready = new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/park.glb') + '?v=' + CURBSIDE_GAME_VERSION).then(({ scene }) => inSteps(takeIn(scene), rest)).catch((error) => console.warn('Northpass park kit unavailable', error));
  return {
    group,
    ready,
    stands: solids,
    over: hill ? (x, z) => hill.over(x, z) : undefined,
    update(time, _night, x, z) {
      uTime.value = time % 3600;
      uDawn.value = worldLight.mist.value;
      for (const s of shown) s.mesh.visible = Math.hypot(s.x - x, s.z - z) < s.reach;
    },
    dispose() {
      gone = true;
      group.removeFromParent();
      for (const key of keys) collision?.remove(key);
      for (const m of meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      (boards?.userData.map as THREE.Texture | undefined)?.dispose();
      wood.dispose();
      stone.dispose();
    },
  };
}
