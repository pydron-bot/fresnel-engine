/**
 * The cars' finish: a clear coat over the paint and real-looking glass, in the car's own shader, on every tier.
 *
 * The coat mirrors a street that isn't there: the sky of the hour, a road below, and a skyline between them made from
 * where the reflected ray lands some metres away. It is fixed to the world and not to the car, so the blocks (lit
 * windows and signs after dark, the lamps overhead) stream over the bodywork as the car moves. No texture, no extra
 * draw. The body's flat panels shade with a little of a rounded body's curve (`CarPartMaterial.roundness`), which is
 * what makes a reflection travel along a door instead of jumping between facets.
 *
 * Rough shells (rusted, charred) lose the coat with their gloss.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { CarPartMaterial, isPart, PART, partKind } from './carShading';
import { fx } from '../webgpu/core/shaderfx';
import { idOf } from '../webgpu/core/twinShape';

/** TSL graphs mix node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, floor, Fn, fract, If, inversesqrt, length, log2, max, mix, normalize, normalWorldGeometry, positionLocal, positionView, positionWorld, pow, reflect, select, sin, smoothstep, step, texture, vec2, vec3, vec4 } = TSL as any;

/** The hour the coat mirrors, as shader nodes: the urban kit's `worldLight` fits, or a game's own uniforms. */
export interface CarSky {
  /** 0 by day, 1 at night. */
  night: N;
  /** The sky's colour (linear). */
  skyTint: N;
  /** Optional 3D cloud panorama sampler (`dir -> vec4(inScatterRgb, transmittance)`) for reflecting live sky clouds. */
  cloudSample?: ((dir: N) => N) | null;
  /** Optional calm tiling clearcoat micro-normal map (applied only on paint inside 8 m; defaults off). */
  coatNormal?: THREE.Texture | null;
}

export const CAR_FINISH = 'car-coat';
/** How much of a rounded body's curve the flat panels take. */
export const BODY_ROUNDNESS = 0.42;
/** How far off the reflected street stands, m, and the width of its blocks. */
const STREET = 13;
const BLOCK = 6.5;
/** Spacing of the reflected street lamps, m, and their height over the bodywork. */
const LAMP_EVERY = 16;
const LAMP_UP = 5;

const hash = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

/** What a ray leaving the bodywork along `r` (from `at`) sees: linear radiance. */
function streetAround(r: N, at: N, { night, skyTint: tint, cloudSample }: CarSky): N {
  const up = r.y.toVar();
  const zenith = mix(tint.mul(tint).mul(1.15), vec3(0.012, 0.014, 0.05), night);
  const horizon = mix(mix(tint, vec3(1, 0.98, 0.95), 0.45).mul(1.7), vec3(0.2, 0.09, 0.38), night);
  const skyBase = mix(horizon, zenith, smoothstep(0, 0.75, up));
  const sky = cloudSample
    ? (() => {
        const cl = cloudSample(vec3(r.x, max(up, float(0.005)), r.z)).toVar();
        return mix(skyBase, skyBase.mul(cl.a).add(cl.rgb), smoothstep(0.0, 0.12, up));
      })()
    : skyBase;
  // The block the ray lands on.
  const land = at.xz.add(normalize(r.xz.add(1e-4)).mul(STREET)).div(BLOCK).toVar();
  const id = floor(land).toVar();
  const h = hash(id).toVar();
  const top = h.mul(0.34).add(0.1);
  const city = smoothstep(top.add(0.015), top.sub(0.015), up);
  const wall = mix(mix(vec3(0.1, 0.14, 0.24), vec3(0.4, 0.31, 0.27), h).mul(0.8), vec3(0.03, 0.025, 0.07), night);
  // After dark: rows of lit windows, and a sign's glow low on some blocks.
  const cell = vec2(land.x.add(land.y).mul(3), up.mul(26));
  const pane = step(0.55, hash(floor(cell).add(id))).mul(step(0.25, fract(cell.x))).mul(step(0.3, fract(cell.y)));
  const neon = mix(vec3(0.05, 0.9, 1), vec3(1, 0.1, 0.6), step(0.5, fract(h.mul(7.3))));
  const sign = smoothstep(0.07, 0, abs(up.sub(0.07))).mul(step(0.45, fract(h.mul(3.7))));
  const lit = vec3(1, 0.68, 0.34).mul(pane).mul(1.6).add(neon.mul(sign).mul(3.4)).mul(night);
  const road = mix(vec3(0.05, 0.05, 0.065), vec3(0.008, 0.008, 0.016), night);
  const above = mix(sky, wall.add(lit), city);
  // The lamps passing overhead.
  const ceiling = at.xz.add(r.xz.mul(float(LAMP_UP).div(max(up, 0.2)))).div(LAMP_EVERY);
  const lamp = fract(ceiling).sub(0.5).mul(LAMP_EVERY);
  const bulb = smoothstep(1.1, 0.25, lamp.length()).mul(step(0.3, up)).mul(night);
  return mix(road, above, smoothstep(-0.06, 0.02, up)).add(vec3(1, 0.8, 0.55).mul(bulb).mul(5));
}

/** Give every car under `root` the finish (single cars, traffic and civic batches). Call before they first compile. */
export function finishCars(root: THREE.Object3D, sky: CarSky): number {
  let n = 0;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (m instanceof CarPartMaterial && FINISHED.test(m.name) && finishCar(m, sky)) n++;
    }
  });
  return n;
}
/** The engine's own car materials (`VehicleGlbLibrary`, `TrafficSystem`); not loose debris. */
const FINISHED = /^fe-(single-car|glb-traffic|civic-batch)-/;

/** Give a car material the finish, once. Keeps its wear, decal and charred masks. */
export function finishCar(m: CarPartMaterial, sky: CarSky): boolean {
  if (m.userData.carCoat) return false;
  m.userData.carCoat = true;
  const kind = partKind();
  const glass = isPart(kind, PART.glass);
  const paint = isPart(kind, PART.paint);
  const intact = float(1).sub(smoothstep(0.48, 0.8, (m.roughnessNode as N | null) ?? float(m.roughness)));
  m.roundness = BODY_ROUNDNESS;
  const coat = Fn(() => {
    const n = normalize(normalWorldGeometry).toVar();
    const v = normalize(cameraPosition.sub(positionWorld)).toVar();
    const edge = pow(float(1).sub(clamp(dot(n, v), 0, 1)), 3).toVar();
    const amount = select(glass, edge.mul(0.5).add(0.3), select(paint, edge.mul(0.6).add(0.14), float(0))).mul(intact);
    return streetAround(reflect(v.negate(), n), positionWorld, sky).mul(amount);
  })();
  const coatNormalTex = sky.coatNormal ?? null;
  const applyCoatNormal = (prev: N): N => {
    if (!coatNormalTex) return prev;
    const texDim = float((coatNormalTex.image as { width?: number } | undefined)?.width ?? 256);
    const texScale2 = texDim.mul(texDim);
    return Fn(() => {
      const out = vec3(prev).toVar();
      // Object-local coords so clearcoat orange-peel stays locked to a moving car body.
      const coords = positionLocal.xz.add(positionLocal.y.mul(0.73)).mul(4.5).toVar();
      // Compute derivatives outside `If` for strict WGSL uniform control flow (Safari WebGPU).
      const dp1 = dFdx(positionView).toVar();
      const dp2 = dFdy(positionView).toVar();
      const duv1 = dFdx(coords).toVar();
      const duv2 = dFdy(coords).toVar();
      const dist = length(cameraPosition.sub(positionWorld));
      const fade = smoothstep(8.0, 2.0, dist).mul(select(paint, intact, float(0))).toVar();
      If(fade.greaterThan(0.001), () => {
        const n = normalize(prev).toVar();
        const grad2 = max(dot(duv1, duv1), dot(duv2, duv2));
        const lod = log2(max(grad2.mul(texScale2), 1.0)).mul(0.5);
        const mapN = texture(coatNormalTex, coords).level(lod).xyz.mul(2).sub(1).toVar();
        const s = fade.mul(0.45);
        const m = vec3(mapN.x.mul(s), mapN.y.mul(s), mapN.z).toVar();
        const dp2p = cross(dp2, n);
        const dp1p = cross(n, dp1);
        const T = dp2p.mul(duv1.x).add(dp1p.mul(duv2.x));
        const B = dp2p.mul(duv1.y).add(dp1p.mul(duv2.y));
        const inv = inversesqrt(max(dot(T, T), dot(B, B)).max(1e-8));
        out.assign(normalize(T.mul(inv).mul(m.x).add(B.mul(inv).mul(m.y)).add(n.mul(m.z))));
      });
      return out;
    })();
  };
  fx(m).add({
    id: CAR_FINISH,
    // (`intact` has the roughness written in where no node says it.)
    shape: `${idOf(sky.night)} ${idOf(sky.skyTint)}${sky.cloudSample ? ' sky3d' : ''}${coatNormalTex ? ' cnorm' : ''} ${m.roughnessNode ? '' : m.roughness}`,
    slots: {
      // Glass is dark behind its reflections; the coat deepens the paint under it.
      color: (p: N) => vec4(p.rgb.mul(select(glass, float(0.55), select(paint, float(1).sub(intact.mul(0.12)), float(1)))), p.a),
      roughness: (p: N) => p.mul(select(paint, float(1).sub(intact.mul(0.35)), float(1))),
      metalness: (p: N) => select(glass, p.mul(0.17), p),
      ...(coatNormalTex ? { normal: applyCoatNormal } : {}),
      emissive: (p: N) => p.add(coat),
    },
  });
  return true;
}

/** Room for the shade under this many cars. */
const SHADES = 96;

/**
 * The shade under the cars: a soft dark pool under each, tight at the sills, on every tier (one instanced draw). The
 * sun's shadow falls beside a car; this is the sky the car itself keeps off the road, which is what sits it down.
 */
export class CarShade {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  private readonly turn = new THREE.Matrix4();

  constructor() {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.name = 'fe-car-shade';
    mat.userData.noWorldLight = true;
    mat.userData.keepSceneVelocity = true;
    mat.colorNode = vec3(0.008, 0.009, 0.022);
    const p = (TSL.uv() as N).sub(0.5).mul(2);
    // A rounded box: solid under the floor, gone at the quad's edge.
    const d = pow(pow(abs(p.x), 4).add(pow(abs(p.y), 4)), 0.25);
    mat.opacityNode = smoothstep(1, 0.52, d).mul(0.72);
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, SHADES);
    this.mesh.name = 'fe-car-shade';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 0.6;
    this.mesh.count = 0;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  /** `lift`: how high its wheels are off the ground, m (the shade widens and is gone by 1.5 m). */
  add(x: number, y: number, z: number, heading: number, width: number, length: number, lift: number): void {
    const i = this.mesh.count;
    const k = 1 - Math.max(0, lift) / 1.5;
    if (i >= SHADES || k <= 0) return;
    this.m.makeScale(width * k + 0.7, 1, length * k + 0.7).multiply(this.flat);
    this.m.premultiply(this.turn.makeRotationY(heading)).setPosition(x, y + 0.045, z);
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.count = i + 1;
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
