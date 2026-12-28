/**
 * Job 127 — Stand-in I-44 traffic light river (90 vehicles across the 10-mile corridor, replaced/driven by
 * `feat/night-traffic` when merged):
 *   - Near vehicles (< 140 m): crisp dark silhouette bodies + glowing LED headlamps / red taillamps.
 *   - All 90 vehicles out to 2,200 m: headlamp & taillamp glare point-sprites (`AdditiveBlending`).
 *   - Feeds the 4 nearest ahead vehicle boxes into `nightState.shadowBoxes`, the 12 nearest lamps into
 *     `nightState.lampAt`/`lampCol`, the 4 nearest passing lamps into `cabinLightState` (sweeping over
 *     dashboard & hands!), and computes oncoming headlamp `veil` glare for analytical eye adaptation!
 */
import * as THREE from 'three/webgpu';
import { texture, uniform, uv } from 'three/tsl';
import type { RouteService, Vec3d } from '../contract';
import { AIR, uExposure } from './units';
import { cabinLightState, CABIN_LAMPS } from './cabinLighting';
import { LED_TINT, nightState, RED_TINT, SHADOW_BOXES, SODIUM_TINT, TRAFFIC_LIGHTS } from './nightShader';

interface TrafficCar {
  way: 'wb' | 'eb';
  s: number;
  offset: number;
  speed: number;
  len: number;
  width: number;
  height: number;
}

const hash = (i: number, k = 1): number => {
  const x = Math.sin(i * 91.7 + k * 41.3) * 43758.5453;
  return x - Math.floor(x);
};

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
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly headSpriteMesh: THREE.InstancedMesh;
  private readonly tailSpriteMesh: THREE.InstancedMesh;
  private readonly tmpObj = new THREE.Object3D();
  private readonly qCar = new THREE.Quaternion();
  private readonly mBasis = new THREE.Matrix4();
  private readonly vFwd = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vWorld = new THREE.Vector3();
  private readonly invCarQ = new THREE.Quaternion();
  private readonly invCarPos = new THREE.Vector3();
  /** Glare veil (cd/m2) hitting the driver's eye from oncoming headlamps — feeds `adaptation()`. */
  veil = 0;

  constructor(service: RouteService, phone: boolean) {
    this.group.name = 'night-drive-traffic-lights';
    const [sMin, sMax] = service.range;
    const count = phone ? 64 : 110;
    for (let i = 0; i < count; i++) {
      const way: 'wb' | 'eb' = i % 2 === 0 ? 'eb' : 'wb';
      const s = sMin + ((i + hash(i, 2) * 0.7) / count) * (sMax - sMin);
      const lane = hash(i, 3) > 0.45 ? 1 : 0;
      const offset = way === 'wb' ? (lane === 0 ? -1.83 : 1.83) : (lane === 0 ? 1.83 : -1.83);
      const speed = 26 + hash(i, 4) * 9; // ~58–78 mph
      const isSemi = hash(i, 5) > 0.76;
      this.cars.push({
        way, s, offset, speed,
        len: isSemi ? 16.5 : 4.7,
        width: isSemi ? 2.55 : 1.9,
        height: isSemi ? 3.8 : 1.48,
      });
    }

    const bodyMat = new THREE.MeshBasicNodeMaterial();
    bodyMat.colorNode = uniform(new THREE.Color(0.015, 0.018, 0.025)) as never;
    this.bodyMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bodyMat, phone ? 20 : 40);
    this.bodyMesh.frustumCulled = false;

    const glowTex = makeGlowSpriteTex();
    const headMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    const gTex = texture(glowTex, uv());
    headMat.colorNode = uniform(new THREE.Color(LED_TINT.x * 320, LED_TINT.y * 320, LED_TINT.z * 320)).mul(gTex.r).mul(uExposure) as never;
    headMat.opacityNode = gTex.a as never;
    this.headSpriteMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), headMat, count * 2);
    this.headSpriteMesh.frustumCulled = false;

    const tailMat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    tailMat.colorNode = uniform(new THREE.Color(RED_TINT.x * 68, RED_TINT.y * 68, RED_TINT.z * 68)).mul(gTex.r).mul(uExposure) as never;
    tailMat.opacityNode = gTex.a as never;
    this.tailSpriteMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), tailMat, count * 2);
    this.tailSpriteMesh.frustumCulled = false;

    this.group.add(this.bodyMesh, this.headSpriteMesh, this.tailSpriteMesh);
  }

  update(
    dt: number,
    service: RouteService,
    origin: Vec3d,
    playerS: number,
    carQuat: THREE.Quaternion,
    carPos: THREE.Vector3,
    camPos: THREE.Vector3,
  ): void {
    const [sMin, sMax] = service.range;
    const ox = origin[0], oy = origin[1], oz = origin[2];
    this.invCarQ.copy(carQuat).invert();
    this.invCarPos.copy(carPos);

    const aheadBoxes: { d: number; cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }[] = [];
    const nearLamps: { d: number; x: number; y: number; z: number; cd: number; r: number; g: number; b: number }[] = [];
    const cabinCands: { d: number; lx: number; ly: number; lz: number; cd: number; r: number; g: number; b: number }[] = [];
    let bodyN = 0, headN = 0, tailN = 0;
    let veilSum = 0;

    for (const c of this.cars) {
      c.s += (c.way === 'wb' ? 1 : -1) * c.speed * dt;
      if (c.s > sMax) c.s = sMin + (c.s - sMax);
      if (c.s < sMin) c.s = sMax - (sMin - c.s);
      if (Math.abs(c.s - playerS) > 2200) continue;

      const f = service.sample({ way: c.way, s: c.s, offset: c.offset });
      const rx = f.position[0] - ox, ry = f.position[1] - oy, rz = f.position[2] - oz;
      const dist = Math.hypot(rx, ry, rz);
      if (dist > 2200 || dist < 4.5) continue;

      const fx = f.forward[0], fy = f.forward[1], fz = f.forward[2];
      const ux = f.up[0], uy = f.up[1], uz = f.up[2];
      const rvx = f.right[0], rvy = f.right[1], rvz = f.right[2];

      // Near silhouette box
      if (dist < 180 && bodyN < this.bodyMesh.instanceMatrix.count) {
        this.vFwd.set(fx, fy, fz).normalize();
        this.vRight.set(rvx, rvy, rvz).normalize();
        this.vUp.crossVectors(this.vRight, this.vFwd).normalize();
        this.mBasis.makeBasis(this.vRight.clone().negate(), this.vUp, this.vFwd);
        this.qCar.setFromRotationMatrix(this.mBasis);
        this.tmpObj.position.set(rx, ry + c.height * 0.5, rz);
        this.tmpObj.quaternion.copy(this.qCar);
        this.tmpObj.scale.set(c.width, c.height, c.len);
        this.tmpObj.updateMatrix();
        this.bodyMesh.setMatrixAt(bodyN++, this.tmpObj.matrix);
      }

      // Shadow box for cars ahead on our carriageway (`wb`)
      if (c.way === 'wb' && c.s > playerS && dist < 90) {
        aheadBoxes.push({ d: dist, cx: rx, cy: ry + c.height * 0.5, cz: rz, hx: c.width * 0.52, hy: c.height * 0.5, hz: c.len * 0.52 });
      }

      // Headlamp billboards facing us (oncoming `eb` or wide angle) & red taillamp billboards (`wb`)
      const spriteScale = Math.min(2.6, 0.36 + dist * 0.0022);
      if (c.way === 'eb') {
        const hx = rx + fx * (c.len * 0.48), hy = ry + 0.72, hz = rz + fz * (c.len * 0.48);
        for (const side of [-c.width * 0.36, c.width * 0.36]) {
          if (headN >= this.headSpriteMesh.instanceMatrix.count) break;
          this.tmpObj.position.set(hx + rvx * side, hy, hz + rvz * side);
          this.tmpObj.quaternion.setFromRotationMatrix(
            this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)),
          );
          this.tmpObj.scale.set(spriteScale, spriteScale * 0.72, 1);
          this.tmpObj.updateMatrix();
          this.headSpriteMesh.setMatrixAt(headN++, this.tmpObj.matrix);
        }
        if (dist < 180) {
          nearLamps.push({ d: dist, x: hx, y: hy + 0.15, z: hz, cd: 1600, r: LED_TINT.x, g: LED_TINT.y, b: LED_TINT.z });
          this.vWorld.set(hx, hy, hz).sub(this.invCarPos).applyQuaternion(this.invCarQ);
          cabinCands.push({ d: dist, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: 260, r: LED_TINT.x, g: LED_TINT.y, b: LED_TINT.z });
          // Veiling glare entering driver's eye
          const att = Math.exp(-dist * AIR) / Math.max(dist * dist, 16);
          veilSum += 950 * att;
        }
      } else {
        const tx = rx - fx * (c.len * 0.48), ty = ry + 0.80, tz = rz - fz * (c.len * 0.48);
        for (const side of [-c.width * 0.38, c.width * 0.38]) {
          if (tailN >= this.tailSpriteMesh.instanceMatrix.count) break;
          this.tmpObj.position.set(tx + rvx * side, ty, tz + rvz * side);
          this.tmpObj.quaternion.setFromRotationMatrix(
            this.mBasis.lookAt(this.tmpObj.position, camPos, this.vUp.set(0, 1, 0)),
          );
          this.tmpObj.scale.set(spriteScale * 0.9, spriteScale * 0.55, 1);
          this.tmpObj.updateMatrix();
          this.tailSpriteMesh.setMatrixAt(tailN++, this.tmpObj.matrix);
        }
        if (dist < 110) {
          nearLamps.push({ d: dist, x: tx, y: ty, z: tz, cd: 110, r: RED_TINT.x, g: RED_TINT.y, b: RED_TINT.z });
        }
      }
      void ux; void uy; void uz;
    }

    // Add nearest exit sodium pole glow as a warm passing cabin lamp too!
    for (const ex of service.exitsInRange(playerS - 180, playerS + 260)) {
      if (ex.way !== 'wb') continue;
      const fe = service.sample({ way: 'wb', s: ex.s + 60, offset: 22 });
      const wx = fe.position[0] - ox, wy = fe.position[1] - oy + 9.5, wz = fe.position[2] - oz;
      const d = Math.hypot(wx, wy, wz);
      if (d < 220) {
        nearLamps.push({ d, x: wx, y: wy, z: wz, cd: 4200, r: SODIUM_TINT.x, g: SODIUM_TINT.y, b: SODIUM_TINT.z });
        this.vWorld.set(wx, wy, wz).sub(this.invCarPos).applyQuaternion(this.invCarQ);
        cabinCands.push({ d, lx: this.vWorld.x, ly: this.vWorld.y, lz: this.vWorld.z, cd: 680, r: SODIUM_TINT.x, g: SODIUM_TINT.y, b: SODIUM_TINT.z });
      }
    }

    this.bodyMesh.count = bodyN; this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.headSpriteMesh.count = headN; this.headSpriteMesh.instanceMatrix.needsUpdate = true;
    this.tailSpriteMesh.count = tailN; this.tailSpriteMesh.instanceMatrix.needsUpdate = true;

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
