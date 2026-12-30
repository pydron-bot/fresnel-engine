/**
 * Job 127 + 128 — Real-scale I-44 night traffic river featuring ALL 18 unbadged vehicle classes
 * (`VEHICLE_FLEET_SPECS` from `vehicles/trafficFleet.ts`):
 *   - Near vehicles, the nearest first: sculpted vertex-colored multi-part archetypes (`InstancedMesh` per model,
 *     only non-empty pools draw!) softly lit by moonlight, town glow & our oncoming headlamp beam.
 *   - State Trooper (`police`): alternating red/blue strobe bar sprites visible down the interstate!
 *   - All vehicles out to 2,200 m: headlamp & taillamp glare billboards (`AdditiveBlending`, 1 lamp on motorcycle).
 *   - Feeds the 4 nearest ahead vehicle boxes into `nightState.shadowBoxes`, 12 nearest lamps into
 *     `nightState.lampAt`/`lampCol`, 4 nearest passing lamps into `cabinLightState`, and oncoming `veil` glare!
 */
import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, exp, max, normalize, normalWorld, positionWorld, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import { BODY_REACH, cameraInside, chooseBodies, type BodyWish } from './bodyChoice';
import type { RouteService, Vec3d } from '../contract';
import { AIR, uExposure } from './units';
import { cabinLightState, CABIN_LAMPS } from './cabinLighting';
import { LED_TINT, nightState, RED_TINT, SHADOW_BOXES, SODIUM_TINT, TRAFFIC_LIGHTS } from './nightShader';
import { buildTrafficArchetype, getTrafficLampSpec, VEHICLE_FLEET_SPECS, type TrafficBlueprint } from '../vehicles/trafficFleet';

interface TrafficCar {
  way: 'wb' | 'eb';
  s: number;
  offset: number;
  speed: number;
  specIdx: number;
  spec: TrafficBlueprint;
  /** The camera is inside it: neither body nor lamps are drawn. */
  hidden?: boolean;
}

const hash = (i: number, k = 1): number => {
  const x = Math.sin(i * 91.7 + k * 41.3) * 43758.5453;
  return x - Math.floor(x);
};

// Realistic I-44 night traffic mix weights across all 18 classes (index matches `VEHICLE_FLEET_SPECS`).
const WEIGHTED_POOL: number[] = [
  0, 0, 0, 0,       // sedan
  1, 1, 1,          // pickup
  2, 2, 2, 2,       // semi (heavy I-44 freight corridor!)
  3,                // motorcycle
  4, 4,             // compact
  5,                // coupe
  6, 6, 6,          // crossover
  7, 7,             // suv
  8,                // minivan
  9,                // pickup_trailer
  10,               // delivery_van
  11,               // box_truck
  12,               // coach
  13,               // rv
  14,               // day_cab
  15, 15,           // tanker
  16,               // flatbed
  17,               // police
];

function makeGlowSpriteTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.40, 'rgba(255,255,255,0.22)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.needsUpdate = true;
  return t;
}

export class TrafficLights {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly bodyMeshes: THREE.InstancedMesh[] = [];
  private readonly farBodyMeshes: THREE.InstancedMesh[] = [];
  private readonly reach: (typeof BODY_REACH)['phone' | 'high'];
  private readonly wishes: BodyWish[] = [];
  private readonly wishPool: BodyWish[] = [];
  private readonly headSpriteMesh: THREE.InstancedMesh;
  private readonly tailSpriteMesh: THREE.InstancedMesh;
  private readonly strobeRedMesh: THREE.InstancedMesh;
  private readonly strobeBlueMesh: THREE.InstancedMesh;
  private readonly markerAmberMesh: THREE.InstancedMesh;
  private readonly markerRedMesh: THREE.InstancedMesh;
  private readonly tmpObj = new THREE.Object3D();
  private readonly qCar = new THREE.Quaternion();
  private readonly qInv = new THREE.Quaternion();
  private readonly mBasis = new THREE.Matrix4();
  private readonly vFwd = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vWorld = new THREE.Vector3();
  private readonly invCarQ = new THREE.Quaternion();
  private readonly invCarPos = new THREE.Vector3();
  private elapsed = 0;
  /** Glare veil (cd/m2) hitting the driver's eye from oncoming headlamps — feeds `adaptation()`. */
  veil = 0;

  constructor(service: RouteService, phone: boolean) {
    this.group.name = 'night-drive-traffic-lights';
    const count = phone ? 90 : 110;
    const winLo = -1800, winHi = 2600;
    const baseS = 72_400;
    for (let i = 0; i < count; i++) {
      const way: 'wb' | 'eb' = i % 2 === 0 ? 'eb' : 'wb';
      const s = baseS + winLo + ((i + hash(i, 2) * 0.7) / count) * (winHi - winLo);
      const lane = hash(i, 3) > 0.45 ? 1 : 0;
      const offset = way === 'wb' ? (lane === 0 ? -1.83 : 1.83) : (lane === 0 ? 1.83 : -1.83);
      const specIdx = i === 1 ? 17 : i === 3 ? 15 : i === 5 ? 2 : WEIGHTED_POOL[Math.floor(hash(i, 7) * WEIGHTED_POOL.length) % WEIGHTED_POOL.length];
      const spec = VEHICLE_FLEET_SPECS[specIdx];
      const speed = (spec.isTrailerRig ? 26 : 29) + hash(i, 4) * 7;
      this.cars.push({ way, s, offset, speed, specIdx, spec });
    }
    // Guarantee a rich mix right ahead of default Union Exit 247 spawn (`s = 72,400` m) so every view
    // shows approaching & ahead traffic (25–120 m away in BOTH `wb` and `eb` lanes!).
    const showcase: [number, 'wb' | 'eb', number, number][] = [
      [72_435, 'wb', 1.83, 17],  // State Trooper 35 m ahead right lane (flashing bar!)
      [72_458, 'eb', -1.83, 0],  // Oncoming sedan 58 m ahead
      [72_470, 'wb', -1.83, 1],  // Pickup passing left 70 m ahead
      [72_492, 'eb', 1.83, 2],   // Oncoming semi 92 m ahead
      [72_510, 'wb', 1.83, 15],  // Chrome fuel tanker 110 m ahead
      [72_528, 'eb', -1.83, 13], // Oncoming RV 128 m ahead
      [72_555, 'wb', -1.83, 11], // Box truck ahead
    ];
    for (let j = 0; j < showcase.length && j < this.cars.length; j++) {
      const [s, way, offset, specIdx] = showcase[j];
      this.cars[j] = {
        way, s, offset, speed: way === 'wb' ? 28.5 : 30.0, specIdx, spec: VEHICLE_FLEET_SPECS[specIdx],
      };
    }

    // Shared lit vertex-color night material (safe across WebGPU & WebGL 2, readable dark paint & calm white trailers!)
    const vCol = attribute('color', 'vec3');
    const bodyMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
    const nW = normalize(normalWorld);
    const moonDiff = max(dot(nW, nightState.moonDir), 0.14);
    const skyHem = max(nW.y, 0.0).mul(0.48).add(0.22);
    // Our own headlamps: what lies ahead of us and faces us, fading with the distance.
    const fromUs = normalize(positionWorld);
    const headHit = smoothstep(0.80, 0.985, dot(fromUs, nightState.lampFwd)).mul(max(dot(nW, fromUs.negate()), 0.0))
      .mul(exp(positionWorld.length().mul(-1 / 55))).mul(nightState.headlampsOn);
    const skyAmb = vec3(0.14, 0.17, 0.24).add(nightState.townGlow.mul(1.8));
    // Softly lift very dark linear paints (navy/charcoal) while preserving hue, and tame bright trailer whites.
    const adaptedCol = vCol.mul(0.76).add(vec3(0.032, 0.038, 0.050));
    const lit = skyAmb.add(vec3(0.32, 0.36, 0.44).mul(skyHem))
      .add(vec3(0.36, 0.40, 0.48).mul(moonDiff))
      .add(vec3(1.15, 1.08, 0.96).mul(headHit.mul(1.1)));
    bodyMat.colorNode = adaptedCol.mul(lit).mul(clamp(uExposure.mul(2.8), 0.55, 1.38)) as never;

    this.reach = phone ? BODY_REACH.phone : BODY_REACH.high;
    for (const spec of VEHICLE_FLEET_SPECS) {
      // Phone uses the curve-derived ~5k `traffic` LOD (zero old boxy bodies!), High uses close-derived `near`!
      // Farther off both use `far` (2-3k).
      for (const [lod, room, list] of [
        [phone ? 'traffic' : 'near', this.reach.nearPerKind, this.bodyMeshes],
        ['far', this.reach.farPerKind, this.farBodyMeshes],
      ] as const) {
        const im = new THREE.InstancedMesh(buildTrafficArchetype(spec, lod), bodyMat, room);
        im.count = 0; im.frustumCulled = false;
        list.push(im);
        this.group.add(im);
      }
    }

    const glowTex = makeGlowSpriteTex();
    const gTex = texture(glowTex, uv());

    const headMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    headMat.colorNode = uniform(new THREE.Color(LED_TINT.x * 320, LED_TINT.y * 320, LED_TINT.z * 320)).mul(gTex.r).mul(uExposure) as never;
    headMat.opacityNode = gTex.a as never;
    this.headSpriteMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), headMat, count * 2);
    this.headSpriteMesh.frustumCulled = false;

    const tailMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    tailMat.colorNode = uniform(new THREE.Color(RED_TINT.x * 36, RED_TINT.y * 36, RED_TINT.z * 36)).mul(gTex.r).mul(uExposure) as never;
    tailMat.opacityNode = gTex.a as never;
    this.tailSpriteMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), tailMat, count * 2);
    this.tailSpriteMesh.frustumCulled = false;

    const strobeRedMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    strobeRedMat.colorNode = uniform(new THREE.Color(260, 12, 12)).mul(gTex.r).mul(uExposure) as never;
    strobeRedMat.opacityNode = gTex.a as never;
    this.strobeRedMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), strobeRedMat, 8);
    this.strobeRedMesh.frustumCulled = false;

    const strobeBlueMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    strobeBlueMat.colorNode = uniform(new THREE.Color(18, 95, 310)).mul(gTex.r).mul(uExposure) as never;
    strobeBlueMat.opacityNode = gTex.a as never;
    this.strobeBlueMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), strobeBlueMat, 8);
    this.strobeBlueMesh.frustumCulled = false;

    const mkAmberMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    mkAmberMat.colorNode = uniform(new THREE.Color(190, 96, 12)).mul(gTex.r).mul(uExposure) as never;
    mkAmberMat.opacityNode = gTex.a as never;
    this.markerAmberMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mkAmberMat, 160);
    this.markerAmberMesh.frustumCulled = false;

    const mkRedMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    mkRedMat.colorNode = uniform(new THREE.Color(150, 14, 14)).mul(gTex.r).mul(uExposure) as never;
    mkRedMat.opacityNode = gTex.a as never;
    this.markerRedMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mkRedMat, 160);
    this.markerRedMesh.frustumCulled = false;

    this.group.add(this.headSpriteMesh, this.tailSpriteMesh, this.strobeRedMesh, this.strobeBlueMesh, this.markerAmberMesh, this.markerRedMesh);
    void exp;
  }

  get vehicleCount(): number {
    return this.cars.length;
  }

  update(
    dt: number,
    service: RouteService,
    origin: Vec3d,
    playerS: number,
    carQuat: THREE.Quaternion,
    carPos: THREE.Vector3,
    camPos: THREE.Vector3,
    extraLamps?: readonly { x: number; y: number; z: number; cd: number; r: number; g: number; b: number }[],
  ): void {
    this.elapsed += dt;
    const [sMin, sMax] = service.range;
    const ox = origin[0], oy = origin[1], oz = origin[2];
    this.invCarQ.copy(carQuat).invert();
    this.invCarPos.copy(carPos);

    const aheadBoxes: { d: number; cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }[] = [];
    const nearLamps: { d: number; x: number; y: number; z: number; cd: number; r: number; g: number; b: number }[] = [];
    const cabinCands: { d: number; lx: number; ly: number; lz: number; cd: number; r: number; g: number; b: number }[] = [];
    this.wishes.length = 0;
    let headN = 0, tailN = 0, sRedN = 0, sBlueN = 0, mkAmberN = 0, mkRedN = 0;
    let veilSum = 0;
    const flashRed = Math.sin(this.elapsed * 14.0) > 0;

    const winMin = Math.max(sMin, playerS - 1800);
    const winMax = Math.min(sMax, playerS + 2600);
    const span = Math.max(400, winMax - winMin);
    for (const c of this.cars) {
      c.s += (c.way === 'wb' ? 1 : -1) * c.speed * dt;
      if (c.s > winMax) c.s = winMin + ((c.s - winMax) % span);
      if (c.s < winMin) c.s = winMax - ((winMin - c.s) % span);
      if (Math.abs(c.s - playerS) > 2200) continue;

      const f = service.sample({ way: c.way, s: c.s, offset: c.offset });
      const rx = f.position[0] - ox, ry = f.position[1] - oy, rz = f.position[2] - oz;
      const dist = Math.hypot(rx, ry, rz);
      c.hidden = false;
      if (dist > 2200) continue;

      const fx = f.forward[0], fy = f.forward[1], fz = f.forward[2];
      const rvx = f.right[0], rvy = f.right[1], rvz = f.right[2];
      const sp = c.spec;
      const lamps = getTrafficLampSpec(sp);

      this.vFwd.set(fx, fy, fz).normalize();
      this.vRight.set(rvx, rvy, rvz).normalize();
      this.vUp.crossVectors(this.vRight, this.vFwd).normalize();
      this.mBasis.makeBasis(this.vRight.clone().negate(), this.vUp, this.vFwd);
      this.qCar.setFromRotationMatrix(this.mBasis);

      // The camera behind our car may end up inside a truck that follows closely. Only then is it left out, with its
      // lamps. A car beside or right in front of us is always drawn.
      if (dist < 40) {
        this.vWorld.set(camPos.x - rx, camPos.y - ry, camPos.z - rz).applyQuaternion(this.qInv.copy(this.qCar).invert());
        if (cameraInside(this.vWorld, lamps.collisionBox)) { c.hidden = true; continue; }
      }

      if (dist < this.reach.far) {
        const n = this.wishes.length;
        const w = this.wishPool[n] ?? (this.wishPool[n] = { dist: 0, kind: 0, far: false, matrix: new THREE.Matrix4() });
        w.dist = dist;
        w.kind = c.specIdx;
        this.tmpObj.position.set(rx, ry, rz);
        this.tmpObj.quaternion.copy(this.qCar);
        this.tmpObj.scale.set(1, 1, 1);
        this.tmpObj.updateMatrix();
        w.matrix.copy(this.tmpObj.matrix);
        this.wishes.push(w);
      }

      // Upper/lower clearance & marker lamps for recognizable 50–600 m silhouettes!
      if (dist < 520) {
        const mkScale = Math.min(1.4, 0.24 + dist * 0.0014);
        for (const [mx, my, mz, isRed] of lamps.markers) {
          const target = isRed ? this.markerRedMesh : this.markerAmberMesh;
          const idx = isRed ? mkRedN : mkAmberN;
          if (idx >= target.instanceMatrix.count) continue;
          this.vWorld.set(mx, my, mz).applyQuaternion(this.qCar);
          this.tmpObj.position.set(rx + this.vWorld.x, ry + this.vWorld.y, rz + this.vWorld.z);
          this.tmpObj.quaternion.setFromRotationMatrix(this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)));
          this.tmpObj.scale.set(mkScale, mkScale * 0.85, 1);
          this.tmpObj.updateMatrix();
          target.setMatrixAt(idx, this.tmpObj.matrix);
          if (isRed) mkRedN++; else mkAmberN++;
        }
      }

      // Shadow box for cars ahead on our carriageway (`wb`) sized strictly to `metadata.collisionBox`!
      if (c.way === 'wb' && c.s > playerS && dist < 90) {
        const [hx, hy, hz] = lamps.collisionBox.halfExtents;
        const [cx, cy, cz] = lamps.collisionBox.center;
        this.vWorld.set(cx, cy, cz).applyQuaternion(this.qCar);
        aheadBoxes.push({ d: dist, cx: rx + this.vWorld.x, cy: ry + this.vWorld.y, cz: rz + this.vWorld.z, hx, hy, hz });
      }

      // Police flashing strobe bar positioned from `lamps.emergency`!
      if (sp.hasEmergencyBar && dist < 1200) {
        const sScale = Math.min(2.2, 0.36 + dist * 0.0018);
        const target = flashRed ? this.strobeRedMesh : this.strobeBlueMesh;
        const idx = flashRed ? sRedN : sBlueN;
        const emPos = lamps.emergency.find((e) => e[3] === !flashRed) ?? lamps.emergency[0] ?? [flashRed ? -0.28 : 0.28, sp.height + 0.14, 0, !flashRed];
        if (idx < target.instanceMatrix.count) {
          this.vWorld.set(emPos[0], emPos[1], emPos[2]).applyQuaternion(this.qCar);
          this.tmpObj.position.set(rx + this.vWorld.x, ry + this.vWorld.y, rz + this.vWorld.z);
          this.tmpObj.quaternion.setFromRotationMatrix(this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)));
          this.tmpObj.scale.set(sScale, sScale * 0.75, 1);
          this.tmpObj.updateMatrix();
          target.setMatrixAt(idx, this.tmpObj.matrix);
          if (flashRed) sRedN++; else sBlueN++;
        }
        if (dist < 140) {
          nearLamps.push({
            d: dist, x: rx, y: ry + sp.height + 0.2, z: rz, cd: 620,
            r: flashRed ? 1.0 : 0.12, g: flashRed ? 0.08 : 0.35, b: flashRed ? 0.08 : 1.0,
          });
        }
      }

      // Exact per-model headlamp billboards (`eb`) & red taillamp billboards (`wb`) from `lamps.headLamps / tailLamps`!
      const spriteScale = Math.min(2.6, 0.36 + dist * 0.0022);
      if (c.way === 'eb') {
        let hxAvg = rx, hyAvg = ry + sp.headY, hzAvg = rz;
        if (lamps.headLamps.length > 0) {
          hxAvg = 0; hyAvg = 0; hzAvg = 0;
          for (const [lx, ly, lz] of lamps.headLamps) {
            if (headN >= this.headSpriteMesh.instanceMatrix.count) break;
            this.vWorld.set(lx, ly, lz + 0.08).applyQuaternion(this.qCar);
            const wx = rx + this.vWorld.x, wy = ry + this.vWorld.y, wz = rz + this.vWorld.z;
            hxAvg += wx; hyAvg += wy; hzAvg += wz;
            this.tmpObj.position.set(wx, wy, wz);
            this.tmpObj.quaternion.setFromRotationMatrix(this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)));
            this.tmpObj.scale.set(spriteScale, spriteScale * 0.72, 1);
            this.tmpObj.updateMatrix();
            this.headSpriteMesh.setMatrixAt(headN++, this.tmpObj.matrix);
          }
          hxAvg /= lamps.headLamps.length; hyAvg /= lamps.headLamps.length; hzAvg /= lamps.headLamps.length;
        }
        if (dist < 180) {
          nearLamps.push({ d: dist, x: hxAvg, y: hyAvg + 0.15, z: hzAvg, cd: 1600, r: LED_TINT.x, g: LED_TINT.y, b: LED_TINT.z });
          this.vWorld.set(hxAvg, hyAvg, hzAvg).sub(this.invCarPos).applyQuaternion(this.invCarQ);
          cabinCands.push({ d: dist, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: 260, r: LED_TINT.x, g: LED_TINT.y, b: LED_TINT.z });
          const att = Math.exp(-dist * AIR) / Math.max(dist * dist, 16);
          veilSum += 950 * att;
        }
      } else {
        let txAvg = rx, tyAvg = ry + sp.tailY, tzAvg = rz;
        if (lamps.tailLamps.length > 0) {
          txAvg = 0; tyAvg = 0; tzAvg = 0;
          for (const [lx, ly, lz] of lamps.tailLamps) {
            if (tailN >= this.tailSpriteMesh.instanceMatrix.count) break;
            this.vWorld.set(lx, ly, lz - 0.08).applyQuaternion(this.qCar);
            const wx = rx + this.vWorld.x, wy = ry + this.vWorld.y, wz = rz + this.vWorld.z;
            txAvg += wx; tyAvg += wy; tzAvg += wz;
            this.tmpObj.position.set(wx, wy, wz);
            this.tmpObj.quaternion.setFromRotationMatrix(this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)));
            this.tmpObj.scale.set(spriteScale * 0.50, spriteScale * 0.34, 1);
            this.tmpObj.updateMatrix();
            this.tailSpriteMesh.setMatrixAt(tailN++, this.tmpObj.matrix);
          }
          txAvg /= lamps.tailLamps.length; tyAvg /= lamps.tailLamps.length; tzAvg /= lamps.tailLamps.length;
        }
        if (dist < 110) {
          nearLamps.push({ d: dist, x: txAvg, y: tyAvg, z: tzAvg, cd: 110, r: RED_TINT.x, g: RED_TINT.y, b: RED_TINT.z });
        }
      }
      void rvy;
    }

    // Distinct streetlamp color per town corridor so every exit reads differently!
    //   St. Louis: 5000 K cool LED white-blue · Rolla (Exit 185): mercury-vapor cyan-white ·
    //   Lebanon (Exit 130): deep sodium amber · Glimmerjack's / Springfield (Exit 84): vintage tungsten gold!
    const lampTintForS = (s: number): [number, number, number] => {
      if (s < 28_000) return [0.84, 0.94, 1.0];       // St. Louis cool LED
      if (s > 168_000 && s < 176_000) return [0.58, 0.98, 0.90]; // Rolla mercury cyan
      if (s > 322_000) return [1.0, 0.74, 0.34];      // Exit 84 warm vintage tungsten
      return [SODIUM_TINT.x, SODIUM_TINT.y, SODIUM_TINT.z]; // Lebanon & mid-corridor sodium amber
    };
    const inTownLamp = (playerS < 28_000) || (playerS > 48_000 && playerS < 56_000) || (playerS > 70_000 && playerS < 75_000)
      || (playerS > 81_000 && playerS < 86_000) || (playerS > 168_000 && playerS < 176_000)
      || (playerS > 256_000 && playerS < 264_000) || (playerS > 322_000);
    if (inTownLamp) {
      const poleStep = playerS < 28_000 ? 64 : 80;
      const baseS = Math.floor((playerS - 96) / poleStep) * poleStep;
      const [lr, lg, lb] = lampTintForS(playerS);
      for (let ps = baseS; ps <= playerS + 190; ps += poleStep) {
        if (ps < sMin || ps > sMax) continue;
        const fp = service.sample({ way: 'wb', s: ps, offset: 9.8 });
        if (fp.bridge) continue;
        const wx = fp.position[0] - ox, wy = fp.position[1] - oy + 10.6, wz = fp.position[2] - oz;
        const d = Math.hypot(wx, wy, wz);
        if (d < 165) {
          nearLamps.push({ d, x: wx, y: wy, z: wz, cd: 3800, r: lr, g: lg, b: lb });
          this.vWorld.set(wx, wy, wz).sub(this.invCarPos).applyQuaternion(this.invCarQ);
          cabinCands.push({ d, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: 620, r: lr, g: lg, b: lb });
        }
      }
    }

    for (const ex of service.exitsInRange(playerS - 180, playerS + 260)) {
      if (ex.way !== 'wb') continue;
      const [er, eg, eb] = lampTintForS(ex.s);
      const fe = service.sample({ way: 'wb', s: ex.s + 60, offset: 22 });
      const wx = fe.position[0] - ox, wy = fe.position[1] - oy + 9.5, wz = fe.position[2] - oz;
      const d = Math.hypot(wx, wy, wz);
      if (d < 220) {
        nearLamps.push({ d, x: wx, y: wy, z: wz, cd: 3200, r: er, g: eg, b: eb });
        this.vWorld.set(wx, wy, wz).sub(this.invCarPos).applyQuaternion(this.invCarQ);
        cabinCands.push({ d, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: 540, r: er, g: eg, b: eb });
      }
    }

    if (extraLamps) {
      for (const el of extraLamps) {
        const d = Math.hypot(el.x, el.y, el.z);
        if (d < 220) {
          nearLamps.push({ d, x: el.x, y: el.y, z: el.z, cd: el.cd, r: el.r, g: el.g, b: el.b });
          this.vWorld.set(el.x, el.y, el.z).sub(this.invCarPos).applyQuaternion(this.invCarQ);
          cabinCands.push({ d, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: el.cd * 0.16, r: el.r, g: el.g, b: el.b });
        }
      }
    }

    for (const m of this.bodyMeshes) m.count = 0;
    for (const m of this.farBodyMeshes) m.count = 0;
    chooseBodies(this.wishes, this.reach, this.bodyMeshes.length);
    for (const w of this.wishes) {
      const pool = (w.far ? this.farBodyMeshes : this.bodyMeshes)[w.kind];
      pool.setMatrixAt(pool.count++, w.matrix);
      pool.instanceMatrix.needsUpdate = true;
    }
    this.headSpriteMesh.count = headN; this.headSpriteMesh.instanceMatrix.needsUpdate = true;
    this.tailSpriteMesh.count = tailN; this.tailSpriteMesh.instanceMatrix.needsUpdate = true;
    this.strobeRedMesh.count = sRedN; this.strobeRedMesh.instanceMatrix.needsUpdate = true;
    this.strobeBlueMesh.count = sBlueN; this.strobeBlueMesh.instanceMatrix.needsUpdate = true;
    this.markerAmberMesh.count = mkAmberN; this.markerAmberMesh.instanceMatrix.needsUpdate = true;
    this.markerRedMesh.count = mkRedN; this.markerRedMesh.instanceMatrix.needsUpdate = true;

    aheadBoxes.sort((a, b) => a.d - b.d);
    for (let i = 0; i < SHADOW_BOXES; i++) {
      const b = aheadBoxes[i];
      if (b) {
        nightState.shadowBoxes.array[i * 2].set(b.cx, b.cy, b.cz, 0);
        nightState.shadowBoxes.array[i * 2 + 1].set(b.hx, b.hy, b.hz, 0);
      } else {
        nightState.shadowBoxes.array[i * 2].set(0, -999, 0, 0);
        nightState.shadowBoxes.array[i * 2 + 1].set(0, 0, 0, 0);
      }
    }

    nearLamps.sort((a, b) => a.d - b.d);
    for (let i = 0; i < TRAFFIC_LIGHTS; i++) {
      const l = nearLamps[i];
      if (l) {
        nightState.lampAt.array[i].set(l.x, l.y, l.z, l.cd);
        nightState.lampCol.array[i].set(l.r, l.g, l.b, 1);
      } else {
        nightState.lampAt.array[i].set(0, -999, 0, 0);
        nightState.lampCol.array[i].set(0, 0, 0, 0);
      }
    }

    cabinCands.sort((a, b) => a.d - b.d);
    for (let i = 0; i < CABIN_LAMPS; i++) {
      const l = cabinCands[i];
      if (l) {
        cabinLightState.at.array[i].set(l.lx, l.ly, l.lz, l.cd);
        cabinLightState.tint.array[i].set(l.r, l.g, l.b, 1);
      } else {
        cabinLightState.at.array[i].set(0, 6, 30, 0);
        cabinLightState.tint.array[i].set(1, 1, 1, 0);
      }
    }

    this.veil = Math.min(2.5, veilSum);
  }
}
