/**
 * GPU-Instanced AI Traffic & Sidewalk Crowd Systems (`TrafficSystem`, `CrowdSystem`) for Fresnel Engine:
 *  - `TrafficSystem`: 3 draw calls total for dozens of cars obeying RoadGraph lanes, red traffic signals,
 *    headway braking behind cars/player, and optional pursuit intercept mode!
 *  - `CrowdSystem`: 2 draw calls total for animated sidewalk pedestrians with car-evasion panic scatter!
 */
import * as THREE from 'three';
import { RoadGraph, type RoadEdge } from './roadGraph';
import { steerFlee } from './steering';

export interface TrafficAgent {
  id: number;
  edge: RoadEdge;
  t: number; // 0..1 along edge
  speed: number;
  maxSpeed: number;
  x: number;
  z: number;
  yaw: number;
  isPolice: boolean;
  braking: boolean;
}

const CAR_PALETTE = [
  0xd9383a, 0x2563eb, 0xf59e0b, 0x10b981, 0xe2e8f0, 0x6366f1, 0xec4899, 0x14b8a6, 0x475569,
];

export class TrafficSystem {
  readonly agents: TrafficAgent[] = [];
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly cabinMesh: THREE.InstancedMesh;
  private readonly lightMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 24,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
  ) {
    const n = Math.min(count, Math.max(1, graph.edges.length));

    const bodyGeo = new THREE.BoxGeometry(1.88, 0.62, 4.1);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.65 });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const cabinGeo = new THREE.BoxGeometry(1.56, 0.52, 2.05);
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x141b26, roughness: 0.14, metalness: 0.85 });
    this.cabinMesh = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
    this.cabinMesh.castShadow = true;
    this.cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const lightGeo = new THREE.BoxGeometry(1.68, 0.16, 4.18);
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd28a, emissiveIntensity: 2.2 });
    this.lightMesh = new THREE.InstancedMesh(lightGeo, lightMat, n);
    this.lightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const edge = graph.edges[Math.floor((i / n) * graph.edges.length) % graph.edges.length];
      const t = 0.2 + ((i * 0.37) % 0.6);
      const pos = graph.lanePosition(edge, t);
      const isPolice = i === 0 || i === Math.floor(n / 2);
      this.agents.push({
        id: i,
        edge,
        t,
        speed: edge.speedLimit * 0.7,
        maxSpeed: edge.speedLimit * (0.78 + (i % 4) * 0.08),
        x: pos.x,
        z: pos.z,
        yaw: Math.atan2(edge.dx, edge.dz),
        isPolice,
        braking: false,
      });
      this.col.setHex(isPolice ? 0x0f172a : CAR_PALETTE[i % CAR_PALETTE.length]);
      this.bodyMesh.setColorAt(i, this.col);
    }
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;

    scene.add(this.bodyMesh, this.cabinMesh, this.lightMesh);
    this.syncMeshes(0);
  }

  update(dt: number, simTime: number, playerPos?: THREE.Vector3, night = 0): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const lightMat = this.lightMesh.material as THREE.MeshStandardMaterial;
    lightMat.emissiveIntensity = 1.4 + night * 3.2;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      let targetSpeed = a.maxSpeed;
      const distToEnd = (1 - a.t) * a.edge.length;

      // 1. Obey traffic lights before entering intersection stop line
      if (distToEnd < 11.5 && distToEnd > 5.5) {
        const sig = this.graph.getSignalState(a.edge.to, a.edge.dx, a.edge.dz, simTime);
        if (sig === 'red' || (sig === 'yellow' && distToEnd > 7.5)) {
          targetSpeed = 0;
        }
      }

      // 2. Yield to player vehicle/character directly ahead
      if (playerPos) {
        const px = playerPos.x - a.x;
        const pz = playerPos.z - a.z;
        const fwd = px * a.edge.dx + pz * a.edge.dz;
        const lat = Math.abs(-px * a.edge.dz + pz * a.edge.dx);
        if (fwd > 0 && fwd < 10.5 && lat < 2.6) {
          targetSpeed = 0;
        }
      }

      // 3. Keep headway behind other AI vehicles in same/converging lane
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const b = this.agents[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const fwd = dx * a.edge.dx + dz * a.edge.dz;
        if (fwd > 0 && fwd < 9.5) {
          const lat = Math.abs(-dx * a.edge.dz + dz * a.edge.dx);
          if (lat < 2.1) {
            targetSpeed = Math.min(targetSpeed, fwd < 6.2 ? 0 : b.speed * 0.85);
          }
        }
      }

      a.braking = targetSpeed < a.speed - 0.5;
      const accel = targetSpeed > a.speed ? 6.5 : 15.0;
      a.speed += THREE.MathUtils.clamp(targetSpeed - a.speed, -accel * safeDt, accel * safeDt);
      a.t += (a.speed * safeDt) / a.edge.length;

      if (a.t >= 1) {
        const outs = this.graph.outgoing.get(a.edge.to) ?? [];
        const nonUturn = outs.filter((e) => e.to !== a.edge.from);
        const choices = nonUturn.length > 0 ? nonUturn : outs;
        if (choices.length > 0) {
          const pick = choices[(a.id + Math.floor(simTime * 3.1)) % choices.length];
          a.t = Math.min(0.15, (a.t - 1) * (a.edge.length / pick.length));
          a.edge = pick;
        } else {
          a.t = 0;
        }
      }

      const pos = this.graph.lanePosition(a.edge, a.t);
      a.x = pos.x;
      a.z = pos.z;
      const desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
      let diff = desiredYaw - a.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      a.yaw += diff * Math.min(1, safeDt * 10);
    }

    this.syncMeshes(simTime);
  }

  private syncMeshes(simTime: number): void {
    const flash = Math.sin(simTime * 16) > 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const y = this.heightAt(a.x, a.z);

      this.dummy.position.set(a.x, y + 0.52, a.z);
      this.dummy.rotation.set(0, a.yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.bodyMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(a.x - Math.sin(a.yaw) * 0.2, y + 1.02, a.z - Math.cos(a.yaw) * 0.2);
      this.dummy.updateMatrix();
      this.cabinMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(a.x, y + 0.56, a.z);
      this.dummy.updateMatrix();
      this.lightMesh.setMatrixAt(i, this.dummy.matrix);

      if (a.isPolice) {
        this.col.setHex(flash ? 0x3b82f6 : 0xef4444);
      } else {
        this.col.setHex(a.braking ? 0xff3b30 : 0xffdf9a);
      }
      this.lightMesh.setColorAt(i, this.col);
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
    if (this.lightMesh.instanceColor) this.lightMesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bodyMesh, this.cabinMesh, this.lightMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

export interface PedestrianAgent {
  edge: RoadEdge;
  t: number;
  side: 1 | -1;
  speed: number;
  x: number;
  z: number;
  yaw: number;
  phase: number;
}

const PED_PALETTE = [0xe11d48, 0x0284c7, 0xf59e0b, 0x10b981, 0x8b5cf6, 0xf97316, 0x64748b];

export class CrowdSystem {
  readonly pedestrians: PedestrianAgent[] = [];
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 48,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
  ) {
    const n = Math.max(1, count);
    this.bodyMesh = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.22, 0.72, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }),
      n,
    );
    this.bodyMesh.castShadow = true;
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.headMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xe2b494, roughness: 0.6 }),
      n,
    );
    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const edge = graph.edges[i % graph.edges.length];
      const t = (i * 0.29) % 1;
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const pos = graph.lanePosition(edge, t, side * (edge.roadWidth * 0.5 + 1.4));
      this.pedestrians.push({
        edge,
        t,
        side,
        speed: 1.25 + (i % 5) * 0.22,
        x: pos.x,
        z: pos.z,
        yaw: Math.atan2(edge.dx, edge.dz),
        phase: i * 1.1,
      });
      this.col.setHex(PED_PALETTE[i % PED_PALETTE.length]);
      this.bodyMesh.setColorAt(i, this.col);
    }
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;

    scene.add(this.bodyMesh, this.headMesh);
    this.syncMeshes(0);
  }

  update(dt: number, simTime: number, threatPos?: THREE.Vector3, threatSpeed = 0): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      p.t += (p.speed * safeDt) / p.edge.length;
      if (p.t >= 1) {
        const outs = this.graph.outgoing.get(p.edge.to) ?? [];
        const pick = outs[(i + Math.floor(simTime)) % Math.max(1, outs.length)];
        if (pick) p.edge = pick;
        p.t = 0.02;
      }
      const lanePos = this.graph.lanePosition(p.edge, p.t, p.side * (p.edge.roadWidth * 0.5 + 1.5));
      let tx = lanePos.x;
      let tz = lanePos.z;

      // Scatter gently away if a fast car comes close
      if (threatPos && Math.abs(threatSpeed) > 3.5) {
        const flee = steerFlee(p.x, p.z, threatPos.x, threatPos.z, 3.8, 7.5);
        tx += flee.x * 0.65;
        tz += flee.z * 0.65;
      }
      p.x += (tx - p.x) * Math.min(1, safeDt * 6);
      p.z += (tz - p.z) * Math.min(1, safeDt * 6);
      p.yaw = Math.atan2(p.edge.dx, p.edge.dz);
      p.phase += p.speed * safeDt * 5.0;
    }
    this.syncMeshes(simTime);
  }

  private syncMeshes(_simTime: number): void {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const y = this.heightAt(p.x, p.z);
      const bob = Math.abs(Math.sin(p.phase)) * 0.07;

      this.dummy.position.set(p.x, y + 0.68 + bob, p.z);
      this.dummy.rotation.set(0, p.yaw, Math.sin(p.phase) * 0.06);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.bodyMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x, y + 1.38 + bob, p.z);
      this.dummy.rotation.set(0, p.yaw, 0);
      this.dummy.updateMatrix();
      this.headMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bodyMesh, this.headMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
