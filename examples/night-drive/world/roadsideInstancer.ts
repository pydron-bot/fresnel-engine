/**
 * Instanced roadside furniture & Ozark forest along the I-44 corridor (zero draw-call explosion, 0 in-drive compiles!).
 * One `InstancedMesh` per category updated against the floating origin every ~12 m (or camera move):
 *   - Galvanized W-beam steel guardrails & posts (fills & bridge approaches)
 *   - High-tension median cable barrier posts + 3 cables
 *   - White/amber reflective edge delineators + cat's-eye RRPM lane studs
 *   - Concrete creek bridge piers under real bridge spans
 *   - Multi-depth Ozark forest silhouettes (dark deciduous + pine crowns & trunks, ±20..±76 m)
 *   - Distant glowing service canopy/pole stand-ins at Exits 242 & 240 (until `feat/night-places` merges)
 */
import * as THREE from 'three/webgpu';
import type { RouteService, Vec3d } from '../contract';
import type { DecodedRoute } from '../route/routeData';
import { makeNightLitMaterial, SODIUM_TINT } from '../light/nightShader';
import { uExposure } from '../light/units';
import { uniform } from 'three/tsl';

interface PropRecord {
  wx: number; wy: number; wz: number;
  yaw: number;
  sx: number; sy: number; sz: number;
  s: number;
}

const hash = (a: number, b = 17.3): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface TreeClearZone {
  readonly s: number;
  readonly offset: number;
  readonly radius: number;
}

export class RoadsideInstancer {
  readonly group = new THREE.Group();
  private readonly pools: { mesh: THREE.InstancedMesh; records: PropRecord[]; range: number }[] = [];
  private readonly tmpObj = new THREE.Object3D();
  private readonly mats: THREE.Material[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];

  constructor(route: DecodedRoute, service: RouteService, phone: boolean, clearZones: readonly TreeClearZone[] = []) {
    this.group.name = 'night-drive-roadside';
    const [sMin, sMax] = service.range;

    const guardRails: PropRecord[] = [];
    const cablePosts: PropRecord[] = [];
    const delins: PropRecord[] = [];
    const rrpms: PropRecord[] = [];
    const piers: PropRecord[] = [];
    const trunks: PropRecord[] = [];
    const crowns: PropRecord[] = [];
    const exitLamps: PropRecord[] = [];

    const wb = route.wb;
    // Populate deterministically across Milestone 1 (17 km: exits 247..239)
    for (let s = sMin; s <= sMax; s += 8) {
      const f = service.sample({ way: 'wb', s, offset: 0 });
      const rightEdge = f.lanes * 0.5 * f.laneWidth + f.shoulderRight;
      const leftEdge = -(f.lanes * 0.5 * f.laneWidth + f.shoulderLeft);
      const yaw = f.heading;

      // Guardrail along fills (ground <= -2.2 m) or bridge approaches
      const gR = service.groundOffsetY('wb', s, rightEdge + 2);
      if (!f.bridge && gR < -2.0) {
        guardRails.push({
          wx: f.position[0] + f.right[0] * (rightEdge + 0.5),
          wy: f.position[1] + 0.55,
          wz: f.position[2] + f.right[2] * (rightEdge + 0.5),
          yaw, sx: 0.16, sy: 0.34, sz: 8.15, s,
        });
      }

      // Median high-tension cable barrier posts on non-bridge segments
      if (!f.bridge && s % 16 === 0) {
        cablePosts.push({
          wx: f.position[0] + f.right[0] * (leftEdge - 1.6),
          wy: f.position[1] + 0.45,
          wz: f.position[2] + f.right[2] * (leftEdge - 1.6),
          yaw, sx: 0.08, sy: 0.90, sz: 0.08, s,
        });
      }

      // Cat's-eye RRPM lane divider studs every 24 m (white on lane line, amber on left yellow line!)
      if (s % 24 === 0) {
        rrpms.push({
          wx: f.position[0], wy: f.position[1] + 0.03, wz: f.position[2],
          yaw, sx: 0.12, sy: 0.05, sz: 0.12, s,
        });
        delins.push({
          wx: f.position[0] + f.right[0] * (rightEdge + 1.0),
          wy: f.position[1] + 0.95,
          wz: f.position[2] + f.right[2] * (rightEdge + 1.0),
          yaw, sx: 0.09, sy: 0.28, sz: 0.04, s,
        });
      }

      // Bridge concrete piers beneath real bridges
      if (f.bridge && s % 32 === 0) {
        for (const lat of [-3.5, 3.5]) {
          piers.push({
            wx: f.position[0] + f.right[0] * lat,
            wy: f.position[1] - 5.5,
            wz: f.position[2] + f.right[2] * lat,
            yaw, sx: 1.15, sy: 10.5, sz: 1.15, s,
          });
        }
      }

      // Multi-depth Ozark forest (deciduous & pine clusters outside clear zone!)
      if (s % (phone ? 24 : 16) === 0) {
        const treesHere = phone ? 2 : 5;
        for (let t = 0; t < treesHere; t++) {
          const side = hash(s + t * 3.1, 1) > 0.45 ? 1 : -1;
          const dist = 19 + hash(s + t * 7.7, 2) * 56;
          const lat = side * dist;
          // Keep trees clear of billboards & highway signs so faces stay unobstructed from I-44 W.
          let blocked = false;
          for (let c = 0; c < clearZones.length; c++) {
            const z = clearZones[c];
            if (Math.abs(s - z.s) < z.radius && Math.abs(lat - z.offset) < z.radius * 0.75) {
              // Only clear forward sightline cone or direct spot around board.
              if (s <= z.s + 14) { blocked = true; break; }
            }
          }
          if (blocked) continue;
          const gy = service.groundOffsetY('wb', s, lat);
          if (Math.abs(gy) > 22 || f.bridge) continue;
          const h = 7.5 + hash(s + t * 11.3, 3) * 9.5;
          const r = 2.6 + hash(s + t * 19.1, 4) * 3.1;
          const wx = f.position[0] + f.right[0] * (side * dist);
          const wy = f.position[1] + gy;
          const wz = f.position[2] + f.right[2] * (side * dist);
          trunks.push({ wx, wy: wy + h * 0.28, wz, yaw: hash(s, t) * 6.28, sx: 0.34, sy: h * 0.56, sz: 0.34, s });
          crowns.push({ wx, wy: wy + h * 0.68, wz, yaw: hash(s + 9, t) * 6.28, sx: r, sy: h * 0.52, sz: r, s });
        }
      }
    }
    void wb;

    // Distant interchange pole/canopy lamps at exits 247, 242, 240, 239 (stand-ins until `feat/night-places` merges).
    const m1Exits = service.exitsInRange(sMin - 500, sMax + 500).filter((e) => e.way === 'wb');
    for (const ex of m1Exits) {
      const f = service.sample({ way: 'wb', s: ex.s + 140, offset: 30 });
      const count = ex.hasGas ? 8 : 4;
      for (let i = 0; i < count; i++) {
        const sL = ex.s + 40 + i * 38;
        const fl = service.sample({ way: 'wb', s: sL, offset: 22 + (i % 2) * 18 });
        exitLamps.push({
          wx: fl.position[0], wy: fl.position[1] + 9.5, wz: fl.position[2],
          yaw: 0, sx: 1.0, sy: 0.4, sz: 1.0, s: sL,
        });
      }
      void f;
    }

    const addPool = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      records: PropRecord[],
      cap: number,
      range: number,
    ) => {
      this.geos.push(geo);
      this.mats.push(mat);
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cap));
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.pools.push({ mesh, records, range });
    };

    addPool('guardrails', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-guardrail', [0.58, 0.60, 0.63], 0.19, 1.4), guardRails, phone ? 120 : 220, phone ? 520 : 900);
    addPool('cable-posts', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-cable-post', [0.46, 0.48, 0.50], 0.12, 0.6), cablePosts, phone ? 60 : 120, phone ? 420 : 750);
    addPool('delineators', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-delineator', [0.95, 0.96, 0.98], 0.10, 4.2), delins, phone ? 60 : 100, phone ? 650 : 1200);
    addPool('rrpms', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-rrpm', [0.96, 0.97, 0.99], 0.14, 5.5), rrpms, phone ? 60 : 100, phone ? 550 : 1000);
    addPool('bridge-piers', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-pier', [0.16, 0.15, 0.14], 0.015), piers, phone ? 30 : 60, 1200);
    addPool('ozark-trunks', new THREE.CylinderGeometry(0.65, 1.0, 1.0, 6), makeNightLitMaterial('nd-trunk', [0.055, 0.042, 0.032], 0.008), trunks, phone ? 180 : 480, phone ? 420 : 720);
    addPool('ozark-crowns', new THREE.IcosahedronGeometry(1.0, 1), makeNightLitMaterial('nd-crown', [0.022, 0.036, 0.018], 0.005), crowns, phone ? 180 : 480, phone ? 480 : 820);

    const lampMat = new THREE.MeshBasicNodeMaterial();
    lampMat.name = 'nd-exit-lamp-glow';
    lampMat.colorNode = uniform(new THREE.Color(SODIUM_TINT.x * 160, SODIUM_TINT.y * 160, SODIUM_TINT.z * 160)).mul(uExposure) as never;
    addPool('exit-lamps', new THREE.SphereGeometry(0.85, 8, 6), lampMat, exitLamps, 40, 2600);
  }

  update(origin: Vec3d, playerS: number): void {
    const ox = origin[0], oy = origin[1], oz = origin[2];
    const obj = this.tmpObj;
    for (const pool of this.pools) {
      let count = 0;
      const max = pool.mesh.instanceMatrix.count;
      const rng = pool.range;
      for (const r of pool.records) {
        if (Math.abs(r.s - playerS) > rng) continue;
        if (count >= max) break;
        obj.position.set(r.wx - ox, r.wy - oy, r.wz - oz);
        obj.rotation.set(0, r.yaw, 0);
        obj.scale.set(r.sx, r.sy, r.sz);
        obj.updateMatrix();
        pool.mesh.setMatrixAt(count++, obj.matrix);
      }
      pool.mesh.count = count;
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
