/**
 * The ground of this page: one mesh, one material, four kinds. The engine keeps a map of what pressed into it (depth,
 * raised edge, bare soil, water); this file is how that map looks in snow, sand, mud and grass.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraViewMatrix, clamp, dot, float, floor, Fn, max, mix, normalize,
  positionGeometry, positionWorld, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { snowSparkle } from '../../../src/world/snowSparkle';
import type { GroundKind, ReactingGround } from '../../../src/webgpu/terrain/reactingGround';

/** 1 below `low`, 0 above `high`: a smoothstep whose edges stand the other way round has no defined result. */
const fall = (high: number, low: number, x: any) => float(1).sub(smoothstep(low, high, x)); // eslint-disable-line @typescript-eslint/no-explicit-any

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const KINDS = ['snow', 'sand', 'mud', 'grass'] as const;
export type Kind = (typeof KINDS)[number];
/** Each kind lies in its own far part of the world, so the engine's strips of ground never meet. */
export const LANE = 400;
export const centreOf: Record<Kind, number> = { sand: -2 * LANE, mud: -LANE, snow: 0, grass: LANE };
export const kindAt = (x: number): GroundKind =>
  (['sand', 'mud', 'snow', 'grass', 'gravel'] as const)[Math.max(0, Math.min(4, Math.floor(x / LANE + 2.5)))];

/** How high the land rolls. The sea of the sand scene starts where z grows past the beach. */
const roll: Record<Kind, number> = { snow: 1, sand: 0.75, mud: 0.4, grass: 0.8 };
export function landHeight(kind: Kind, x: number, z: number): number {
  const u = x - centreOf[kind];
  let h = Math.sin(u * 0.071 + z * 0.032) * 0.62 + Math.sin(z * 0.083 - u * 0.027 + 1.7) * 0.46 + Math.sin(u * 0.17 + z * 0.11) * 0.12;
  h *= roll[kind];
  if (kind === 'sand') {
    const t = Math.max(0, Math.min(1, (z - 2) / 13));
    h = h * (1 - t * t * (3 - 2 * t)) - 0.5 * t;
  }
  // The rim of the land rises into the hills behind.
  const far = Math.max(0, Math.hypot(u, z) - 52);
  return h + (kind === 'sand' && z > 0 ? 0 : Math.min(9, far * far * 0.0032));
}

function noisePicture(side = 256): THREE.DataTexture {
  const data = new Uint8Array(side * side * 4);
  const hash = (x: number, y: number, s: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (u: number, v: number, n: number, s: number) => {
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y);
    const e = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), a = e(x - i), b = e(y - j);
    const at = (p: number, q: number) => hash(p % n, q % n, s);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const u = x / side, v = y / side, o = (y * side + x) * 4;
      data[o] = 255 * (value(u, v, 5, 1) * 0.52 + value(u, v, 11, 2) * 0.3 + value(u, v, 23, 3) * 0.18);
      data[o + 1] = 255 * (value(u, v, 17, 4) * 0.5 + value(u, v, 37, 5) * 0.3 + value(u, v, 79, 6) * 0.2);
      data[o + 2] = 255 * (value(u, v, 61, 7) * 0.45 + hash(x, y, 8) * 0.55);
      data[o + 3] = 255 * value(u, v, 9, 9);
    }
  const t = new THREE.DataTexture(data, side, side);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function buildGround(tracks: ReactingGround, small: boolean) {
  const noise = noisePicture();
  /** snow, sand, mud, grass */
  const uKind = uniform(new THREE.Vector4(1, 0, 0, 0));
  const uCentre = uniform(0), uTime = uniform(0), uFront = uniform(14), uWet = uniform(1), uFlakes = uniform(0);
  const uSun = uniform(new THREE.Vector3(0, 1, 0)), uSea = uniform(new THREE.Color(0x2a6d7d));
  const uSnap = uniform(new THREE.Vector2());

  const height = (at: N): N => {
    const u = at.x.sub(uCentre), z = at.y;
    const waves = sin(u.mul(0.071).add(z.mul(0.032))).mul(0.62)
      .add(sin(z.mul(0.083).sub(u.mul(0.027)).add(1.7)).mul(0.46))
      .add(sin(u.mul(0.17).add(z.mul(0.11))).mul(0.12))
      .mul(dot(uKind, vec4(roll.snow, roll.sand, roll.mud, roll.grass)));
    const t = smoothstep(2, 15, z).mul(uKind.y);
    const far = max(vec2(u, z).length().sub(52), 0);
    const rise = far.mul(far).mul(0.0032).min(9).mul(float(1).sub(uKind.y.mul(smoothstep(-0.5, 0.5, z))));
    return waves.mul(float(1).sub(t)).sub(t.mul(0.5)).add(rise);
  };
  const depths = vec4(0.17, 0.12, 0.13, 0.05), rims = vec4(0.075, 0.06, 0.055, 0.015);
  /** Ground moved by what the map holds, m. */
  const pressed = (d: N): N =>
    d.r.mul(dot(uKind, depths)).negate().add(d.g.mul(dot(uKind, rims)).mul(float(1).sub(d.r.mul(0.88))));

  // ---- One grid: even in the middle, wider and wider outside, so the horizon costs nothing extra.
  const half = small ? 46 : 84, step = small ? 0.3 : 0.17, core = half * step;
  const line: number[] = [];
  for (let i = -half; i <= half; i++) line.push(i * step);
  for (let k = 1; k <= 20; k++) {
    const far = core + (260 - core) * (k / 20) ** 2.6 + k * step;
    line.push(far);
    line.unshift(-far);
  }
  const n = line.length, points = new Float32Array(n * n * 3), index = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) points.set([line[i], 0, line[j]], (j * n + i) * 3);
  for (let j = 0, o = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++, o += 6) {
      const a = j * n + i;
      index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], o);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(points.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));

  const material = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.9 });
  material.positionNode = Fn(() => {
    const at = positionGeometry.xz.add(uSnap).toVar();
    const { deform, fade } = tracks.sampleDeform(at);
    return vec3(at.x, height(at).add(pressed(deform).mul(fade)), at.y);
  })();
  const at = positionWorld.xz;
  const toEye = cameraPosition.sub(positionWorld);
  const looks = Fn(() => {
    const { deform, fade } = tracks.sampleDeform(at);
    const press = deform.r.mul(fade).toVar(), rim = deform.g.mul(fade).toVar(), soil = deform.b.mul(fade).toVar(), wash = deform.a.mul(fade).toVar();
    const wide = texture(noise, at.mul(0.013)).toVar(), mid = texture(noise, at.mul(0.09)).toVar(), fine = texture(noise, at.mul(0.71)).toVar();
    const col = vec3(0).toVar(), rough = float(0).toVar();
    // Snow: white where it lies, blue and denser where something pressed it.
    const snow = mix(vec3(0.72, 0.78, 0.88), vec3(0.9, 0.92, 0.95), mid.r.mul(0.6).add(wide.r.mul(0.5)));
    const snowCol = mix(snow, vec3(0.36, 0.5, 0.74), press.mul(0.72)).add(rim.mul(float(1).sub(press)).mul(0.08));
    col.addAssign(snowCol.mul(uKind.x));
    rough.addAssign(mix(float(0.82), float(0.5), press).mul(uKind.x));
    // Sand: dry and pale, darker below the surface, dark and shining where the wave has been.
    const wet = clamp(wash.mul(1.1).add(smoothstep(uFront.sub(4.5), uFront.sub(1), at.y).mul(0.9)), 0, 1).toVar();
    const dry = mix(vec3(0.58, 0.41, 0.23), vec3(0.78, 0.6, 0.38), mid.r.mul(0.7).add(fine.b.mul(0.3)));
    const sandCol = mix(dry, dry.mul(vec3(0.58, 0.52, 0.47)), clamp(press.mul(0.7).add(soil.mul(0.1)), 0, 1))
      .add(rim.mul(0.05)).mul(float(1).sub(wet.mul(0.52)));
    col.addAssign(sandCol.mul(uKind.y));
    rough.addAssign(mix(float(0.92), float(0.22), wet).mul(uKind.y));
    // Mud: water stands in the ruts and in the hollows between.
    const pool = clamp(smoothstep(0.3, 0.66, press).add(fall(0.4, 0.27, wide.r.mul(0.6).add(mid.r.mul(0.4)))), 0, 1).mul(uWet).toVar();
    const earth = mix(vec3(0.06, 0.036, 0.019), vec3(0.135, 0.085, 0.046), mid.g.mul(0.7).add(fine.b.mul(0.3)))
      .mul(float(1).sub(press.mul(0.4))).add(rim.mul(vec3(0.03, 0.02, 0.012)));
    col.addAssign(mix(earth, vec3(0.02, 0.019, 0.017), pool.mul(0.9)).mul(uKind.z));
    rough.addAssign(mix(float(0.6), float(0.045), smoothstep(0.35, 0.8, pool)).mul(uKind.z));
    // Grass: green over brown; the standing blades are drawn on top of it near by.
    const turf = mix(vec3(0.1, 0.2, 0.045), vec3(0.27, 0.36, 0.09), wide.r.mul(0.55).add(mid.r.mul(0.45)));
    const bare = mix(vec3(0.17, 0.11, 0.06), vec3(0.26, 0.18, 0.1), fine.b);
    col.addAssign(mix(turf.mul(float(0.8).add(fine.g.mul(0.4))), bare, clamp(press.mul(1.2).add(soil.mul(0.3)), 0, 0.92)).mul(uKind.w));
    rough.addAssign(uKind.w.mul(0.92));
    // The sea of the sand scene is painted into the same ground: a thin sheet that comes and goes, foam at its edge.
    const shore = at.y.add(sin(at.x.mul(0.75)).mul(0.38)).add(sin(at.x.mul(1.9).add(2.1)).mul(0.18)).sub(uFront).toVar();
    const sheet = smoothstep(-0.25, 0.35, shore).mul(uKind.y).toVar();
    const swash = texture(noise, at.mul(0.16).add(vec2(uTime.mul(0.012), uTime.mul(-0.03)))).toVar();
    const froth = smoothstep(0.5, 0.62, swash.g.add(fall(3.4, 0, shore).mul(0.24)).sub(smoothstep(0, 9, shore).mul(0.2)));
    const lace = clamp(froth.mul(smoothstep(-0.2, 0.2, shore)).add(fall(0.55, 0, shore.sub(0.15).abs())), 0, 1).mul(uKind.y).toVar();
    const deep = mix(vec3(0.24, 0.3, 0.26), uSea, smoothstep(0, 16, shore));
    col.assign(mix(col, deep, sheet.mul(smoothstep(-0.2, 3, shore).mul(0.7).add(0.3))));
    col.assign(mix(col, vec3(0.9, 0.93, 0.92), lace.mul(0.86)));
    rough.assign(mix(mix(rough, float(0.07), sheet), float(0.8), lace));
    return vec4(col, rough);
  })();
  const shared = looks.toVar();
  material.colorNode = shared.rgb;
  material.roughnessNode = shared.a;
  // Loose ground swallows the glancing light that a smooth one would throw back; only what is wet shines.
  material.specularIntensityNode = fall(0.75, 0.3, shared.a).mul(0.93).add(0.07);
  material.normalNode = Fn(() => {
    const tx = tracks.windowSize / tracks.resolution * 1.15;
    const look = (dx: number, dz: number): N => {
      const { deform, fade } = tracks.sampleDeform(at.add(vec2(dx, dz)));
      return pressed(deform).mul(fade);
    };
    const wide = (dx: number, dz: number): N => height(at.add(vec2(dx, dz)));
    const slope = vec2(look(tx, 0).sub(look(-tx, 0)), look(0, tx).sub(look(0, -tx))).div(tx * 2).toVar();
    const land = vec2(wide(0.5, 0).sub(wide(-0.5, 0)), wide(0, 0.5).sub(wide(0, -0.5))).toVar();
    const here = tracks.sampleDeform(at);
    const calm = float(1).sub(clamp(here.deform.r.add(here.deform.g).mul(here.fade).mul(1.4), 0, 1)).toVar();
    const near = fall(46, 6, toEye.length()).toVar();
    // Wind ripples in the sand, wiped out by whatever drove over them; a fine grain everywhere.
    const warp = texture(noise, at.mul(0.03)).toVar();
    const ripple = sin(at.x.mul(1.4).add(at.y.mul(5.4)).add(warp.r.mul(26))).mul(0.17).mul(warp.a.mul(0.9).add(0.35));
    const dunes = vec2(ripple.mul(0.26), ripple).mul(calm).mul(near).mul(fall(-1.5, -6, at.y.sub(uFront)));
    const g = texture(noise, at.mul(0.83)).toVar(), g2 = texture(noise, at.mul(0.17)).toVar();
    const grain = vec2(g.g.sub(0.5), g.b.sub(0.5)).mul(dot(uKind, vec4(0.1, 0.16, 0.3, 0.6))).mul(near)
      .add(vec2(g2.r.sub(0.5), g2.g.sub(0.5)).mul(dot(uKind, vec4(0.34, 0.12, 0.55, 0.3))));
    // Standing water is level, whatever lies under it.
    const flat = float(1).sub(fall(0.2, 0.09, shared.a)).toVar();
    const chop = texture(noise, at.mul(0.11).add(vec2(uTime.mul(0.01), uTime.mul(-0.024)))).toVar();
    const lap = vec2(chop.r.sub(0.5), chop.g.sub(0.5)).mul(0.42).mul(uKind.y);
    const s = slope.mul(1.25).add(dunes.mul(uKind.y)).add(grain).mul(flat).add(land).add(lap.mul(float(1).sub(flat)));
    return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(s.x.negate(), 1, s.y.negate())), 0)).xyz);
  })();
  material.emissiveNode = Fn(() => {
    const mask = uKind.x.mul(float(1).sub(tracks.sampleDeform(at).deform.r.mul(0.8)));
    return snowSparkle({ worldXZ: at, toCamera: toEye, lightDir: uSun, snowMask: mask, night: float(0), compact: small, intensity: 1.5 }).mul(uKind.x);
  })();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // ---- Blades that stand near the camera and lie down where something went.
  const count = small ? 9000 : 36000, field = small ? 26 : 42;
  const blade = new THREE.InstancedBufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.34, 0.52, 0, 0.34, 0.52, 0, 0, 1, 0], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  blade.instanceCount = count;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // Tufts: a few blades share a root.
    const t = i - (i % 5), r = (k: number, m: number) => {
      const s = Math.sin(k * 127.1 + m * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    seeds.set([r(t, 1) * field + (r(i, 2) - 0.5) * 0.17, r(t, 3) * field + (r(i, 4) - 0.5) * 0.17, r(i, 5), r(i, 6)], i * 4);
  }
  blade.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  const uFocus = uniform(new THREE.Vector2());
  const grassMat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7 });
  const seed: N = attribute('seed', 'vec4');
  const tint: N = varying(vec4(0));
  grassMat.positionNode = Fn(() => {
    const p = positionGeometry;
    const root = seed.xy.add(floor(uFocus.sub(seed.xy).div(field).add(0.5)).mul(field)).toVar();
    const { deform, fade } = tracks.sampleDeform(root);
    const down = clamp(deform.r.mul(1.5).add(deform.b.mul(0.4)).mul(fade), 0, 1).toVar();
    const patch = texture(noise, root.mul(0.013)).level(float(0)).r.toVar();
    const edge = fall(field * 0.5, field * 0.36, root.sub(uFocus).length());
    const tall = seed.z.mul(0.26).add(0.17).add(patch.mul(0.2)).mul(edge).toVar();
    const turn = seed.w.mul(6.2832);
    const face = vec2(turn.cos(), turn.sin()), lean = vec2(face.y.negate(), face.x);
    const gust = sin(uTime.mul(1.7).add(root.x.mul(0.35)).add(root.y.mul(0.22))).mul(0.5).add(sin(uTime.mul(3.9).add(seed.w.mul(20))).mul(0.16)).add(0.3);
    const bend = seed.z.sub(0.3).mul(0.6).add(gust.mul(0.3)).add(down.mul(2.2));
    const y = p.y.mul(tall).mul(float(1).sub(down.mul(0.82)));
    const side = face.mul(p.x.mul(0.017)).add(lean.mul(p.y.mul(p.y).mul(tall).mul(bend)));
    const where = root.add(side).toVar();
    const seedHead = smoothstep(0.86, 0.9, seed.w).mul(smoothstep(0.4, 1, p.y));
    const green = mix(vec3(0.16, 0.27, 0.05), vec3(0.5, 0.56, 0.16), p.y.mul(0.75).add(patch.mul(0.3)));
    tint.assign(vec4(mix(mix(green, vec3(0.86, 0.68, 0.36), seedHead), vec3(0.2, 0.15, 0.07), down.mul(0.55)).mul(p.y.mul(0.7).add(0.42)), 1));
    return vec3(where.x, height(root).add(y).add(pressed(deform).mul(fade)), where.y);
  })();
  grassMat.colorNode = tint.rgb;
  grassMat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(vec3(0.2, 1, 0.25)), 0)).xyz);
  const grass = new THREE.Mesh(blade, grassMat);
  grass.frustumCulled = false;
  grass.receiveShadow = true;

  return {
    mesh, grass, uTime, uFront, uWet, uSun, uFlakes,
    triangles: ((n - 1) * (n - 1) * 2) as number,
    blades: count,
    setKind(kind: Kind) {
      const i = KINDS.indexOf(kind);
      uKind.value.set(+(i === 0), +(i === 1), +(i === 2), +(i === 3));
      uCentre.value = centreOf[kind];
      grass.visible = kind === 'grass';
    },
    /** The even part of the grid keeps to whole steps, so its points stay on the same spots of the land. */
    follow(x: number, z: number, gx: number, gz: number) {
      uSnap.value.set(Math.round(x / step) * step, Math.round(z / step) * step);
      uFocus.value.set(gx, gz);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      blade.dispose();
      grassMat.dispose();
      noise.dispose();
    },
  };
}
