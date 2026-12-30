/**
 * Unified wind field & local wind motors (Nature plan Batch B3, after God of War SIGGRAPH 2019):
 *
 *  - **Global scrolling 2D vector-noise texture** (`128×128` RGBA8, tileable): `.rg` = horizontal wind direction
 *    perturbation, `.b` = broad rolling gust envelope, `.a` = fine high-frequency turbulence.
 *  - **4 local wind motors** (`uMotors[4]` + `uMotorVels[4]`):
 *      0. Boat wake motor (pushes shoreline grass & saplings as the boat glides past),
 *      1. Camera wake motor (2-frame averaged camera velocity — flying low parts the grass),
 *      2. Interactive gust burst / swirling vortex (triggered by pressing `G` or Settings → Trigger gust),
 *      3. Ambient meadow vortex gently drifting beside the plaza.
 *  - Exports a single TSL helper `windAt(worldXZ)` shared by `src/grass.ts`, `src/trees.ts`, and `src/world.ts`
 *    particles so gusts roll coherently across the grass field, into the forest canopy, and through drifting pollen.
 */
import * as THREE from 'three/webgpu';
import {
  clamp, float, Fn, length, max, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { tileFbmGrid } from '../core/tex';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface WindField {
  /** Sample the combined ambient + gust + local-motor wind at world XZ: returns `vec3(wx, wz, gust01)`. */
  windAt(worldXZ: N): N;
  /** Uniform nodes for shaders that also need raw time or scalar strength. */
  uTime: N;
  /** The time of the frame before: what sways by {@link uTime} was there then (its motion on screen). */
  uTimeBefore?: N;
  uStrength: N;
  /** Point the breeze along `(x, z)` (any length but zero). It swings round over a second or so. */
  setDirection?(x: number, z: number): void;
  /** The way it blows now, a unit vector (x, z). Read it; `setDirection` changes it. */
  readonly direction?: Readonly<THREE.Vector2>;
  /** Trigger an immediate radial gust wave at world `(x, z)` (G key or UI button). */
  triggerGust(x: number, z: number): void;
  /** Advance wind time, camera wake motor, gust pulse decay and ambient meadow vortex. */
  update(dt: number, time: number, strength: number, camera: THREE.Camera, boatMotor: THREE.Vector4): void;
  dispose(): void;
}

/** Bake a 128² tileable 2D vector-noise wind texture once on CPU (RG = curl-ish wind XZ, B = gust, A = turbulence). */
function bakeWindTexture(): THREE.DataTexture {
  const S = 128;
  const tex = new THREE.DataTexture((windTexels ??= bakeWind(S)), S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'wind: 2D vector noise';
  return tex;
}

/** The same for every world on the page: worked out once. */
let windTexels: Uint8Array<ArrayBuffer> | null = null;
function bakeWind(S: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(S * S * 4);
  // One grid for the potential (its four neighbours are just ±1 wrapped reads, 4× fewer evaluations).
  const pot = tileFbmGrid(S, 4, 3, 71);
  const gusts = tileFbmGrid(S, 3, 3, 19);
  const turbs = tileFbmGrid(S, 10, 2, 53);
  for (let y = 0; y < S; y++) {
    const row = y * S;
    const rowD = (y === 0 ? S - 1 : y - 1) * S;
    const rowU = (y + 1 === S ? 0 : y + 1) * S;
    for (let x = 0; x < S; x++) {
      const pL = pot[row + (x === 0 ? S - 1 : x - 1)];
      const pR = pot[row + (x + 1 === S ? 0 : x + 1)];
      const pD = pot[rowD + x];
      const pU = pot[rowU + x];
      const wx = Math.max(-1, Math.min(1, (pU - pD) * 6.5));
      const wz = Math.max(-1, Math.min(1, -(pR - pL) * 6.5));
      const i = row + x, idx = i * 4;
      data[idx] = Math.round((wx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((wz * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(gusts[i] * 255);
      data[idx + 3] = Math.round(turbs[i] * 255);
    }
  }
  return data;
}

export function buildWind(): WindField {
  const windTex = bakeWindTexture();
  const windNode = texture(windTex);

  const uTime = uniform(0);
  const uTimeBefore = uniform(0);
  let started = false;
  const uStrength = uniform(1);
  // Prevailing wind direction across the valley (matches lake fetch angle).
  const uDir = uniform(new THREE.Vector2(Math.cos(0.55), Math.sin(0.55)));
  const uScroll = uniform(new THREE.Vector2());
  // Local motors: (x, z, radius, strength)
  const uBoatMotor = uniform(new THREE.Vector4(0, 0, 0, 0));
  const uCamMotor = uniform(new THREE.Vector4(0, 0, 0, 0));
  const uCamVel = uniform(new THREE.Vector2(0, 0));
  const uGustMotor = uniform(new THREE.Vector4(0, 0, 0, 0)); // radial expanding gust pulse
  const uVortexMotor = uniform(new THREE.Vector4(-14, -14, 7.5, 0.35)); // gentle swirling meadow eddy

  /** Evaluate combined ambient + gust + local motor wind at world XZ -> vec3(wx, wz, gustMask). */
  const windAt = (worldXZ: N): N => Fn(() => {
    const p = worldXZ.toVar();
    // Scroll global 2D vector-noise field along prevailing breeze (60 m tile).
    const scroll = uScroll;
    const uv1 = p.div(58.0).sub(scroll);
    const uv2 = p.div(22.0).sub(scroll.mul(1.85)).add(vec2(0.31, 0.73));
    const s1 = windNode.sample(uv1).level(float(0)).toVar();
    const s2 = windNode.sample(uv2).level(float(0)).toVar();

    const eddy = s1.rg.mul(2).sub(1).mul(0.55).add(s2.rg.mul(2).sub(1).mul(0.28));
    const gust = smoothstep(0.28, 0.85, s1.b.mul(0.7).add(s2.b.mul(0.3))).toVar();
    // Base directional breeze + gusts + eddies.
    const w = uDir.mul(float(0.42).add(gust.mul(0.88))).add(eddy).mul(uStrength).toVar();

    // Motor 0: Boat radial push (shoreline reeds/grass bend away from hull).
    const bDelta = p.sub(uBoatMotor.xy).toVar();
    const bDist = length(bDelta).toVar();
    const bFall = float(1).sub(smoothstep(float(0.5), max(uBoatMotor.z, 0.001), bDist)).mul(uBoatMotor.w);
    w.addAssign(bDelta.div(max(bDist, 1e-4)).mul(bFall));

    // Motor 1: Camera wake (directional velocity + gentle radial parting when low to the ground).
    const cDelta = p.sub(uCamMotor.xy).toVar();
    const cDist = length(cDelta).toVar();
    const cFall = float(1).sub(smoothstep(float(0.3), max(uCamMotor.z, 0.001), cDist)).mul(uCamMotor.w);
    w.addAssign(cDelta.div(max(cDist, 1e-4)).mul(cFall.mul(0.65)).add(uCamVel.mul(cFall)));

    // Motor 2: Interactive expanding radial gust pulse (G key / UI button).
    const gDelta = p.sub(uGustMotor.xy).toVar();
    const gDist = length(gDelta).toVar();
    const gRing = float(1).sub(smoothstep(float(0), float(7.0), gDist.sub(uGustMotor.z).abs())).mul(uGustMotor.w);
    w.addAssign(gDelta.div(max(gDist, 1e-4)).mul(gRing));
    gust.assign(clamp(gust.add(gRing.mul(0.45)), 0, 1));

    // Motor 3: Gentle swirling vortex eddy in the meadow.
    const vDelta = p.sub(uVortexMotor.xy).toVar();
    const vDist = length(vDelta).toVar();
    const vFall = smoothstep(float(0.4), float(2.2), vDist)
      .mul(float(1).sub(smoothstep(float(2.2), max(uVortexMotor.z, 0.01), vDist)))
      .mul(uVortexMotor.w)
      .mul(uStrength);
    const tangent = vec2(vDelta.y.negate(), vDelta.x).div(max(vDist, 1e-4));
    w.addAssign(tangent.mul(vFall));

    return vec3(w.x, w.y, gust);
  })();

  const prevCam = new THREE.Vector3();
  const avgCamVel = new THREE.Vector2();
  let camInit = false;
  let gustAge = 99;
  const gustOrigin = new THREE.Vector2(0, 0);
  const towards = uDir.value.clone();
  /** How far the noise has drifted: kept, so a turn of the wind or a gale doesn't make the field jump. */
  const uDrift = uScroll.value;

  return {
    windAt,
    uTime,
    uTimeBefore,
    uStrength,
    direction: uDir.value,
    setDirection(x, z) {
      const l = Math.hypot(x, z);
      if (l > 1e-6) towards.set(x / l, z / l);
    },
    triggerGust(x, z) {
      gustOrigin.set(x, z);
      gustAge = 0;
    },
    update(dt, time, strength, camera, boatMotor) {
      uTimeBefore.value = started ? uTime.value : time;
      started = true;
      uTime.value = time;
      uStrength.value = Math.max(0, strength);
      const d = uDir.value, off = Math.atan2(d.x * towards.y - d.y * towards.x, d.dot(towards));
      if (Math.abs(off) > 1e-4) {
        const turn = off * Math.min(1, dt * 1.5), c = Math.cos(turn), n = Math.sin(turn);
        d.set(d.x * c - d.y * n, d.x * n + d.y * c).normalize();
      }
      uDrift.addScaledVector(d, dt * 0.055 * (uStrength.value * 0.6 + 0.4));
      // Whole tiles: both layers repeat, so the drift stays small enough for a phone's precision.
      if (uDrift.x > 100) uDrift.x -= 100; else if (uDrift.x < -100) uDrift.x += 100;
      if (uDrift.y > 100) uDrift.y -= 100; else if (uDrift.y < -100) uDrift.y += 100;

      // Boat motor: (x, z, radius, strength)
      uBoatMotor.value.set(boatMotor.x, boatMotor.z, boatMotor.w, boatMotor.w > 0 ? 1.8 : 0);

      // Camera wake motor (two-frame smoothed velocity, active when camera flies low < 6 m).
      const cp = camera.position;
      if (!camInit) { prevCam.copy(cp); camInit = true; }
      const invDt = dt > 1e-4 ? 1 / dt : 0;
      const vx = Math.max(-12, Math.min(12, (cp.x - prevCam.x) * invDt));
      const vz = Math.max(-12, Math.min(12, (cp.z - prevCam.z) * invDt));
      prevCam.copy(cp);
      avgCamVel.set(avgCamVel.x + (vx - avgCamVel.x) * 0.5, avgCamVel.y + (vz - avgCamVel.y) * 0.5); // lerp, no temp Vector2
      const low = Math.max(0, 1 - Math.max(0, cp.y - 1.5) / 5.0);
      uCamMotor.value.set(cp.x, cp.z, 3.8, low * 1.15);
      uCamVel.value.copy(avgCamVel).multiplyScalar(0.25);

      // Expanding radial gust pulse.
      if (gustAge < 4.5) {
        gustAge += dt;
        const radius = gustAge * 14.0;
        const power = Math.max(0, 1 - gustAge / 4.5) * 3.6;
        uGustMotor.value.set(gustOrigin.x, gustOrigin.y, radius, power);
      } else {
        uGustMotor.value.set(0, 0, 0, 0);
      }

      // Gently drifting meadow vortex (figures out around (-14, -14)).
      uVortexMotor.value.set(
        -16 + Math.sin(time * 0.17) * 9,
        -16 + Math.cos(time * 0.13) * 8,
        8.5,
        0.55,
      );
    },
    dispose() {
      windTex.dispose();
    },
  };
}
