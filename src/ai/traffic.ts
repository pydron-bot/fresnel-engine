/**
 * GPU-Instanced AI Traffic & Sidewalk Crowd Systems (`TrafficSystem`, `CrowdSystem`) for Fresnel Engine:
 *  - `TrafficSystem`: Physically smooth C¹ Quadratic-Bezier intersection cornering, corner deceleration,
 *    rate-limited Ackermann bicycle yaw + suspension roll/pitch, signal & headway obeying, AND pluggable
 *    multi-archetype Blender GLB car instancing (`attachVehicleArchetypes`)!
 *  - `CrowdSystem`: Velocity-driven zero-jerk pedestrian steering around sidewalk corners, car-evasion flee,
 *    6-part articulated swinging limbs/torso/head instancing, plus seamless LOD handoff to skeletal GLB rigs!
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadGraph, type RoadEdge } from './roadGraph';
import { steerFlee } from './steering';
import type { CollisionWorld } from '../physics/collision';

export type TrafficArchetype =
  | 'sedan'
  | 'compact'
  | 'sports'
  | 'muscle'
  | 'pickup'
  | 'van'
  | 'taxi'
  | 'police';

export interface TrafficAgent {
  id: number;
  archetype: TrafficArchetype;
  paintHex: number;
  edge: RoadEdge;
  nextEdge: RoadEdge | null;
  t: number; // 0..1 along edge
  speed: number;
  maxSpeed: number;
  x: number;
  z: number;
  yaw: number;
  yawRate: number;
  steerAngle: number;
  roll: number;
  pitch: number;
  isPolice: boolean;
  braking: boolean;
  // Smooth Quadratic Bezier intersection turn state (eliminates corner snapping!)
  inTurn: boolean;
  turnU: number;
  turnLen: number;
  turnExitT: number;
  p0x: number; p0z: number;
  p1x: number; p1z: number;
  p2x: number; p2z: number;
}

const CAR_PALETTE = [
  0xd9383a, 0x2563eb, 0xeab308, 0x10b981, 0xe2e8f0, 0x6366f1, 0xec4899, 0x14b8a6, 0x475569, 0xf97316, 0x8b5cf6,
];

const TRAFFIC_ARCHETYPES: TrafficArchetype[] = [
  'sedan', 'compact', 'sports', 'muscle', 'pickup', 'van', 'taxi', 'sedan', 'compact',
];

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function prepGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  src.dispose();
  return g;
}

function buildFallbackCarBodyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Lower chassis with front & rear bumper overhangs
  const lower = new THREE.BoxGeometry(1.88, 0.50, 4.24);
  lower.translate(0, 0.46, 0);
  parts.push(prepGeo(lower));
  // Sloped hood + rear deck
  const hood = new THREE.BoxGeometry(1.74, 0.20, 1.45);
  hood.rotateX(0.06);
  hood.translate(0, 0.74, 1.24);
  parts.push(prepGeo(hood));
  const trunk = new THREE.BoxGeometry(1.76, 0.22, 1.05);
  trunk.translate(0, 0.76, -1.48);
  parts.push(prepGeo(trunk));
  // Roof cap
  const roof = new THREE.BoxGeometry(1.48, 0.08, 1.62);
  roof.translate(0, 1.28, -0.18);
  parts.push(prepGeo(roof));
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

function buildFallbackTrimAndWheelsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Tinted glass greenhouse
  const cab = new THREE.BoxGeometry(1.54, 0.46, 1.92);
  cab.translate(0, 1.02, -0.18);
  parts.push(prepGeo(cab));
  // Front grille & rear diffuser
  const grille = new THREE.BoxGeometry(1.24, 0.22, 0.08);
  grille.translate(0, 0.46, 2.13);
  parts.push(prepGeo(grille));
  const diff = new THREE.BoxGeometry(1.52, 0.16, 0.10);
  diff.translate(0, 0.28, -2.12);
  parts.push(prepGeo(diff));
  // 4 cylindrical tires
  for (const [wx, wz] of [[-0.90, 1.32], [0.90, 1.32], [-0.90, -1.30], [0.90, -1.30]] as const) {
    const t = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
    t.rotateZ(Math.PI * 0.5);
    t.translate(wx, 0.34, wz);
    parts.push(prepGeo(t));
  }
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

interface ArchetypeBatch {
  mesh: THREE.InstancedMesh;
  agentIndices: number[];
  brakingAttr: THREE.InstancedBufferAttribute;
  sirenAttr: THREE.InstancedBufferAttribute;
  steerAttr: THREE.InstancedBufferAttribute;
}

export class TrafficSystem {
  readonly agents: TrafficAgent[] = [];
  private readonly scene: THREE.Scene;
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly cabinMesh: THREE.InstancedMesh;
  private readonly headLightMesh: THREE.InstancedMesh;
  private readonly tailLightMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();

  // Optional upgraded GLB archetype batches (replaces fallback meshes when loaded!)
  private archetypeBatches: ArchetypeBatch[] = [];
  private readonly uNight = { value: 0 };
  private readonly uSirenPhase = { value: 0 };
  private castShadowsEnabled = true;
  private seededAroundPlayer = false;
  private recycleCursor = 0;
  /** Optional callback returning true when pedestrians are crossing at the far end of `edgeId` (so cars yield!). */
  crossingBusyPredicate: ((edgeId: number) => boolean) | null = null;

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 24,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
  ) {
    this.scene = scene;
    const n = Math.min(count, Math.max(1, graph.edges.length));

    const bodyGeo = buildFallbackCarBodyGeo();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.62 });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const cabinGeo = buildFallbackTrimAndWheelsGeo();
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.24, metalness: 0.65 });
    this.cabinMesh = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
    this.cabinMesh.castShadow = true;
    this.cabinMesh.frustumCulled = false;
    this.cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const hlGeo = new THREE.BoxGeometry(1.58, 0.14, 0.08);
    hlGeo.translate(0, 0.56, 2.13);
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xf8fbff, emissive: 0xffe4b5, emissiveIntensity: 2.2 });
    this.headLightMesh = new THREE.InstancedMesh(hlGeo, hlMat, n);
    this.headLightMesh.frustumCulled = false;
    this.headLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const tlGeo = new THREE.BoxGeometry(1.62, 0.13, 0.08);
    tlGeo.translate(0, 0.58, -2.13);
    const tlMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff1e1e, emissiveIntensity: 2.0 });
    this.tailLightMesh = new THREE.InstancedMesh(tlGeo, tlMat, n);
    this.tailLightMesh.frustumCulled = false;
    this.tailLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const edge = graph.edges[Math.floor((i / n) * graph.edges.length) % graph.edges.length];
      const t = 0.2 + ((i * 0.37) % 0.55);
      const pos = graph.lanePosition(edge, t);
      const isPolice = i % 16 === 0;
      const archetype: TrafficArchetype = isPolice
        ? 'police'
        : TRAFFIC_ARCHETYPES[i % TRAFFIC_ARCHETYPES.length];
      const paintHex = isPolice
        ? 0xf2f2f2
        : archetype === 'taxi'
          ? 0xf5c518
          : CAR_PALETTE[i % CAR_PALETTE.length];

      this.agents.push({
        id: i,
        archetype,
        paintHex,
        edge,
        nextEdge: null,
        t,
        speed: edge.speedLimit * 0.65,
        maxSpeed: edge.speedLimit * (0.76 + (i % 4) * 0.07),
        x: pos.x,
        z: pos.z,
        yaw: Math.atan2(edge.dx, edge.dz),
        yawRate: 0,
        steerAngle: 0,
        roll: 0,
        pitch: 0,
        isPolice,
        braking: false,
        inTurn: false,
        turnU: 0,
        turnLen: 1,
        turnExitT: 0.15,
        p0x: pos.x, p0z: pos.z,
        p1x: pos.x, p1z: pos.z,
        p2x: pos.x, p2z: pos.z,
      });
      this.col.setHex(paintHex);
      this.bodyMesh.setColorAt(i, this.col);
    }
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;

    scene.add(this.bodyMesh, this.cabinMesh, this.headLightMesh, this.tailLightMesh);
    this.syncMeshes(0);
  }

  /**
   * Upgrade all AI traffic vehicles to detailed multi-archetype GLB geometries (each tagged with
   * `aColor`, `aKind`, `aWheel`, `aDecalUv` attributes — 1 draw call per archetype!).
   */
  attachVehicleArchetypes(
    geometries: Map<string, THREE.BufferGeometry>,
    decalsTex: THREE.Texture | null = null,
  ): void {
    // Dispose any prior GLB batches
    for (const b of this.archetypeBatches) {
      b.mesh.removeFromParent();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.archetypeBatches = [];

    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const key = geometries.has(a.archetype)
        ? a.archetype
        : geometries.has('sedan')
          ? 'sedan'
          : [...geometries.keys()][0];
      if (!key) continue;
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(i);
    }
    if (buckets.size === 0) return;

    // Hide fallback primitive meshes
    this.bodyMesh.visible = false;
    this.cabinMesh.visible = false;
    this.headLightMesh.visible = false;
    this.tailLightMesh.visible = false;

    for (const [arch, agentIndices] of buckets) {
      const baseGeo = geometries.get(arch)!;
      const geo = baseGeo.clone();
      const count = agentIndices.length;

      const brakingArr = new Float32Array(count);
      const sirenArr = new Float32Array(count);
      const steerArr = new Float32Array(count);
      const brakingAttr = new THREE.InstancedBufferAttribute(brakingArr, 1);
      const sirenAttr = new THREE.InstancedBufferAttribute(sirenArr, 1);
      const steerAttr = new THREE.InstancedBufferAttribute(steerArr, 1);
      brakingAttr.setUsage(THREE.DynamicDrawUsage);
      sirenAttr.setUsage(THREE.DynamicDrawUsage);
      steerAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aBrake', brakingAttr);
      geo.setAttribute('aSiren', sirenAttr);
      geo.setAttribute('aSteer', steerAttr);

      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.34,
        metalness: 0.55,
      });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = this.uNight;
        sh.uniforms.uSirenPhase = this.uSirenPhase;
        sh.uniforms.uDecals = { value: decalsTex };
        sh.uniforms.uHasDecals = { value: decalsTex ? 1.0 : 0.0 };
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
attribute vec3 aPartColor;
attribute float aPartKind;
attribute vec3 aWheelPivot;
attribute vec2 aDecalUv;
attribute float aBrake;
attribute float aSiren;
attribute float aSteer;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;
varying float vBrake;
varying float vSiren;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
vPartColor = aPartColor;
vPartKind = aPartKind;
vDecalUv = aDecalUv;
vBrake = aBrake;
vSiren = aSiren;
if (aWheelPivot.z > 0.5) {
  float cs = cos(aSteer);
  float sn = sin(aSteer);
  vec2 d = transformed.xz - aWheelPivot.xy;
  transformed.x = aWheelPivot.x + d.x * cs + d.y * sn;
  transformed.z = aWheelPivot.y - d.x * sn + d.y * cs;
}`,
          );
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uNight;
uniform float uSirenPhase;
uniform sampler2D uDecals;
uniform float uHasDecals;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;
varying float vBrake;
varying float vSiren;`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
int pk = int(vPartKind + 0.5);
if (pk == 0) {
  // Paint: tint by instanceColor, overlay crisp vehicle_decals.png markings if present
  diffuseColor.rgb = vColor.rgb;
  if (uHasDecals > 0.5 && vDecalUv.x >= 0.0) {
    vec4 dc = texture2D(uDecals, vDecalUv);
    diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, dc.a * 0.92);
  }
} else {
  diffuseColor.rgb = vPartColor;
}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
int pkR = int(vPartKind + 0.5);
if (pkR == 0) roughnessFactor = 0.24;
else if (pkR == 1) roughnessFactor = 0.08;
else if (pkR == 4) roughnessFactor = 0.88;
else if (pkR == 5) roughnessFactor = 0.55;`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
int pkM = int(vPartKind + 0.5);
if (pkM == 0) metalnessFactor = 0.24;
else if (pkM == 1) metalnessFactor = 0.85;
else if (pkM == 4) metalnessFactor = 0.04;`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
int pkE = int(vPartKind + 0.5);
if (pkE == 2) {
  totalEmissiveRadiance += vec3(1.0, 0.94, 0.78) * (1.2 + uNight * 3.4);
} else if (pkE == 3) {
  totalEmissiveRadiance += vec3(1.0, 0.08, 0.06) * (0.9 + uNight * 1.6 + vBrake * 3.8);
} else if (pkE == 6) {
  float pulse = step(0.0, uSirenPhase) * vSiren;
  totalEmissiveRadiance += vec3(0.15, 0.52, 1.0) * (0.35 + pulse * 6.5);
} else if (pkE == 7) {
  float pulse = step(uSirenPhase, 0.0) * vSiren;
  totalEmissiveRadiance += vec3(1.0, 0.12, 0.14) * (0.35 + pulse * 6.5);
}`,
          );
      };
      mat.customProgramCacheKey = () => `fe-glb-traffic-${decalsTex ? 'dec' : 'plain'}`;

      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.castShadow = this.castShadowsEnabled;
      mesh.receiveShadow = true;
      // Camera-bubble traffic streams across the entire city map — disable stale initial-sphere frustum culling!
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < count; k++) {
        const ag = this.agents[agentIndices[k]];
        this.col.setHex(ag.paintHex);
        mesh.setColorAt(k, this.col);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.scene.add(mesh);
      this.archetypeBatches.push({ mesh, agentIndices, brakingAttr, sirenAttr, steerAttr });
    }
    this.syncMeshes(0);
  }

  /** Toggle directional shadow-map casting on AI traffic (disable on `phone` tier; contact shadows remain!). */
  setCastShadows(enabled: boolean): void {
    this.castShadowsEnabled = enabled;
    this.bodyMesh.castShadow = enabled;
    this.cabinMesh.castShadow = enabled;
    for (let i = 0; i < this.archetypeBatches.length; i++) {
      this.archetypeBatches[i].mesh.castShadow = enabled;
    }
  }

  private pickNextEdge(a: TrafficAgent, simTime: number): RoadEdge | null {
    const outs = this.graph.outgoing.get(a.edge.to) ?? [];
    if (outs.length === 0) return null;
    const nonUturn = outs.filter((e) => e.to !== a.edge.from);
    const choices = nonUturn.length > 0 ? nonUturn : outs;
    return choices[(a.id * 7 + Math.floor(simTime * 0.65)) % choices.length];
  }

  private beginIntersectionTurn(a: TrafficAgent, next: RoadEdge): void {
    const turnLead = Math.min(9.0, a.edge.length * 0.34, next.length * 0.34);
    const exitT = Math.min(0.45, turnLead / Math.max(1, next.length));
    const p0x = a.x;
    const p0z = a.z;
    const p2 = this.graph.lanePosition(next, exitT);

    // Intersect entry lane tangent ray with exit lane tangent ray for C¹ Quadratic Bezier control point P1
    const d1x = a.edge.dx, d1z = a.edge.dz;
    const d2x = next.dx, d2z = next.dz;
    const denom = d1x * d2z - d1z * d2x;
    let p1x = (p0x + p2.x) * 0.5;
    let p1z = (p0z + p2.z) * 0.5;
    if (Math.abs(denom) > 0.15) {
      const rx = p2.x - p0x;
      const rz = p2.z - p0z;
      const s = THREE.MathUtils.clamp((rx * d2z - rz * d2x) / denom, 1.5, turnLead * 1.55);
      p1x = p0x + d1x * s;
      p1z = p0z + d1z * s;
    }

    // Integrate 6-segment polyline length for constant-speed Bezier traversal
    let arcLen = 0;
    let lx = p0x, lz = p0z;
    for (let k = 1; k <= 6; k++) {
      const u = k / 6;
      const om = 1 - u;
      const qx = om * om * p0x + 2 * om * u * p1x + u * u * p2.x;
      const qz = om * om * p0z + 2 * om * u * p1z + u * u * p2.z;
      arcLen += Math.hypot(qx - lx, qz - lz);
      lx = qx; lz = qz;
    }

    a.inTurn = true;
    a.turnU = 0;
    a.turnLen = Math.max(2.0, arcLen);
    a.turnExitT = exitT;
    a.p0x = p0x; a.p0z = p0z;
    a.p1x = p1x; a.p1z = p1z;
    a.p2x = p2.x; a.p2z = p2.z;
  }

  update(dt: number, simTime: number, playerPos?: THREE.Vector3, night = 0): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.uNight.value = night;
    this.uSirenPhase.value = Math.sin(simTime * 16);
    if (this.headLightMesh.visible) {
      (this.headLightMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + night * 3.2;
      (this.tailLightMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + night * 2.4;
    }

    if (playerPos) {
      if (!this.seededAroundPlayer) {
        this.seededAroundPlayer = true;
        for (let i = 0; i < this.agents.length; i++) {
          this.recycleAgentNear(this.agents[i], playerPos.x, playerPos.z, 16, 115);
        }
      }
    }

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (playerPos) {
        const pdx = a.x - playerPos.x;
        const pdz = a.z - playerPos.z;
        if (pdx * pdx + pdz * pdz > 132 * 132) {
          this.recycleAgentNear(a, playerPos.x, playerPos.z, 48, 118);
        }
      }
      let targetSpeed = a.maxSpeed;
      const distToEnd = (1 - a.t) * a.edge.length;

      // Pre-select next edge well before intersection so car slows down naturally for sharp corners!
      if (!a.inTurn && !a.nextEdge && distToEnd < 20) {
        a.nextEdge = this.pickNextEdge(a, simTime);
      }

      // Cornering deceleration before and during turns
      if (a.nextEdge) {
        const dot = a.edge.dx * a.nextEdge.dx + a.edge.dz * a.nextEdge.dz;
        if (dot < 0.86) {
          const cornerSpd = THREE.MathUtils.lerp(5.8, a.maxSpeed, THREE.MathUtils.clamp((dot + 0.15) / 1.0, 0, 1));
          if (a.inTurn || distToEnd < 18) {
            targetSpeed = Math.min(targetSpeed, cornerSpd);
          }
        }
      }

      // 1. Obey traffic lights & yield to occupied pedestrian crosswalks before entering intersection stop line
      if (!a.inTurn && distToEnd < 15.5 && distToEnd > 6.2) {
        if (this.crossingBusyPredicate && this.crossingBusyPredicate(a.edge.id)) {
          targetSpeed = 0;
        } else if (distToEnd < 13.5) {
          const sig = this.graph.getSignalState(a.edge.to, a.edge.dx, a.edge.dz, simTime);
          if (sig === 'red' || (sig === 'yellow' && distToEnd > 8.5)) {
            targetSpeed = 0;
          }
        }
      }

      const hdx = Math.sin(a.yaw);
      const hdz = Math.cos(a.yaw);

      // 2. Yield to player vehicle/character directly ahead of current heading
      if (playerPos) {
        const px = playerPos.x - a.x;
        const pz = playerPos.z - a.z;
        const fwd = px * hdx + pz * hdz;
        const lat = Math.abs(-px * hdz + pz * hdx);
        if (fwd > 0 && fwd < 11.0 && lat < 2.6) {
          targetSpeed = 0;
        }
      }

      // 3. Keep headway behind other AI vehicles along current heading (spatial fast-reject before dot product!)
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const b = this.agents[j];
        const dx = b.x - a.x;
        if (dx > 10.5 || dx < -10.5) continue;
        const dz = b.z - a.z;
        if (dz > 10.5 || dz < -10.5) continue;
        const fwd = dx * hdx + dz * hdz;
        if (fwd > 0 && fwd < 10.0) {
          const lat = Math.abs(-dx * hdz + dz * hdx);
          if (lat < 2.2) {
            targetSpeed = Math.min(targetSpeed, fwd < 6.4 ? 0 : b.speed * 0.85);
          }
        }
      }

      a.braking = targetSpeed < a.speed - 0.6;
      const accel = targetSpeed > a.speed ? 5.2 : 12.5;
      const prevSpeed = a.speed;
      a.speed += THREE.MathUtils.clamp(targetSpeed - a.speed, -accel * safeDt, accel * safeDt);
      const longAccel = (a.speed - prevSpeed) / safeDt;

      let desiredYaw = a.yaw;
      if (a.inTurn) {
        a.turnU += (a.speed * safeDt) / a.turnLen;
        if (a.turnU >= 1) {
          const excessDist = (a.turnU - 1) * a.turnLen;
          if (a.nextEdge) {
            a.edge = a.nextEdge;
            a.t = Math.min(0.85, a.turnExitT + excessDist / Math.max(1, a.edge.length));
          } else {
            a.t = 0.05;
          }
          a.nextEdge = null;
          a.inTurn = false;
          const pos = this.graph.lanePosition(a.edge, a.t);
          a.x = pos.x;
          a.z = pos.z;
          desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
        } else {
          const u = a.turnU;
          const om = 1 - u;
          a.x = om * om * a.p0x + 2 * om * u * a.p1x + u * u * a.p2x;
          a.z = om * om * a.p0z + 2 * om * u * a.p1z + u * u * a.p2z;
          const tx = 2 * om * (a.p1x - a.p0x) + 2 * u * (a.p2x - a.p1x);
          const tz = 2 * om * (a.p1z - a.p0z) + 2 * u * (a.p2z - a.p1z);
          if (tx * tx + tz * tz > 1e-4) {
            desiredYaw = Math.atan2(tx, tz);
          }
        }
      } else {
        a.t += (a.speed * safeDt) / Math.max(1, a.edge.length);
        const turnLead = a.nextEdge
          ? Math.min(9.0, a.edge.length * 0.34, a.nextEdge.length * 0.34)
          : 0;
        const remDist = (1 - a.t) * a.edge.length;

        if (a.nextEdge && remDist <= turnLead) {
          // Enter smooth Bezier corner curve cleanly from current position!
          this.beginIntersectionTurn(a, a.nextEdge);
        } else if (a.t >= 1) {
          const next = a.nextEdge ?? this.pickNextEdge(a, simTime);
          if (next) {
            a.nextEdge = next;
            this.beginIntersectionTurn(a, next);
          } else {
            a.t = 0;
          }
        } else {
          const pos = this.graph.lanePosition(a.edge, a.t);
          // Smooth lateral pull prevents any micro-pop after curve exit
          a.x += (pos.x - a.x) * Math.min(1, safeDt * 10);
          a.z += (pos.z - a.z) * Math.min(1, safeDt * 10);
          desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
        }
      }

      // Physically bounded Ackermann bicycle yaw rate + front-wheel steer angle + suspension roll/pitch
      const diff = wrapAngle(desiredYaw - a.yaw);
      const maxYawRate = Math.min(2.4, Math.max(0.45, Math.abs(a.speed)) * 0.34);
      const stepYaw = THREE.MathUtils.clamp(diff * Math.min(1, safeDt * 7.5), -maxYawRate * safeDt, maxYawRate * safeDt);
      a.yaw = wrapAngle(a.yaw + stepYaw);
      const instYawRate = stepYaw / safeDt;
      a.yawRate += (instYawRate - a.yawRate) * Math.min(1, safeDt * 10);

      const targetSteer = THREE.MathUtils.clamp(a.yawRate * 0.48, -0.45, 0.45);
      a.steerAngle += (targetSteer - a.steerAngle) * Math.min(1, safeDt * 12);

      const targetRoll = THREE.MathUtils.clamp(-a.yawRate * a.speed * 0.0085, -0.075, 0.075);
      a.roll += (targetRoll - a.roll) * Math.min(1, safeDt * 8);
      const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.004, -0.045, 0.045);
      a.pitch += (targetPitch - a.pitch) * Math.min(1, safeDt * 8);
    }

    this.syncMeshes(simTime);
  }

  /** Place or recycle a traffic vehicle onto a clear road lane within `[minR, maxR]` of `(cx, cz)`. */
  private recycleAgentNear(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): void {
    const edges = this.graph.edges;
    if (edges.length === 0) return;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(edges.length, 44);
    for (let k = 0; k < tries; k++) {
      this.recycleCursor = (this.recycleCursor + 17) % edges.length;
      const edge = edges[this.recycleCursor];
      const t = 0.18 + (((a.id * 31 + k * 13) % 58) / 100);
      const pos = this.graph.lanePosition(edge, t);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;

      let clear = true;
      for (let j = 0; j < this.agents.length; j++) {
        const b = this.agents[j];
        if (b === a) continue;
        const bdx = b.x - pos.x;
        const bdz = b.z - pos.z;
        if (bdx * bdx + bdz * bdz < 8.5 * 8.5) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;

      a.edge = edge;
      a.nextEdge = null;
      a.inTurn = false;
      a.t = t;
      a.x = pos.x;
      a.z = pos.z;
      a.yaw = Math.atan2(edge.dx, edge.dz);
      a.yawRate = 0;
      a.steerAngle = 0;
      a.roll = 0;
      a.pitch = 0;
      a.speed = edge.speedLimit * 0.65;
      return;
    }
  }

  private syncMeshes(simTime: number): void {
    if (this.archetypeBatches.length > 0) {
      for (const batch of this.archetypeBatches) {
        for (let k = 0; k < batch.agentIndices.length; k++) {
          const a = this.agents[batch.agentIndices[k]];
          const y = this.heightAt(a.x, a.z);
          this.dummy.position.set(a.x, y, a.z);
          this.dummy.rotation.order = 'YXZ';
          this.dummy.rotation.set(a.pitch, a.yaw, a.roll);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          batch.mesh.setMatrixAt(k, this.dummy.matrix);
          batch.brakingAttr.setX(k, a.braking ? 1 : 0);
          batch.steerAttr.setX(k, a.steerAngle);
        }
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.brakingAttr.needsUpdate = true;
        batch.steerAttr.needsUpdate = true;
      }
      return;
    }

    const flash = Math.sin(simTime * 16) > 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const y = this.heightAt(a.x, a.z);

      this.dummy.position.set(a.x, y, a.z);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.set(a.pitch, a.yaw, a.roll);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();

      this.bodyMesh.setMatrixAt(i, this.dummy.matrix);
      this.cabinMesh.setMatrixAt(i, this.dummy.matrix);
      this.headLightMesh.setMatrixAt(i, this.dummy.matrix);
      this.tailLightMesh.setMatrixAt(i, this.dummy.matrix);

      if (a.isPolice) {
        this.col.setHex(flash ? 0x3b82f6 : 0xef4444);
        this.headLightMesh.setColorAt(i, this.col);
        this.col.setHex(flash ? 0xef4444 : 0x3b82f6);
        this.tailLightMesh.setColorAt(i, this.col);
      } else {
        this.col.setHex(0xfff1cc);
        this.headLightMesh.setColorAt(i, this.col);
        this.col.setHex(a.braking ? 0xff2b20 : 0x991111);
        this.tailLightMesh.setColorAt(i, this.col);
      }
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
    this.headLightMesh.instanceMatrix.needsUpdate = true;
    this.tailLightMesh.instanceMatrix.needsUpdate = true;
    if (this.headLightMesh.instanceColor) this.headLightMesh.instanceColor.needsUpdate = true;
    if (this.tailLightMesh.instanceColor) this.tailLightMesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bodyMesh, this.cabinMesh, this.headLightMesh, this.tailLightMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    for (const b of this.archetypeBatches) {
      b.mesh.removeFromParent();
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.archetypeBatches = [];
  }
}

export interface PedestrianAgent {
  id: number;
  edge: RoadEdge;
  t: number;
  side: 1 | -1;
  speed: number;
  baseSpeed: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  phase: number;
  /** Shirt / jacket hex color (used by both fallback & skeletal LOD). */
  shirtHex: number;
  pantsHex: number;
  skinHex: number;
  hairHex: number;
  /** When true, an external high-detail skeletal GLB actor is drawing this pedestrian! */
  hiddenByLod: boolean;
  pauseTimer?: number;
  panicTimer?: number;
}

const PED_SHIRTS = [0xe11d48, 0x0284c7, 0xf59e0b, 0x10b981, 0x8b5cf6, 0xf97316, 0x334155, 0xec4899, 0x14b8a6, 0x64748b];
const PED_PANTS = [0x1e293b, 0x273549, 0x3f3f46, 0x1f2937, 0x3b2f2f];
const PED_SKINS = [0xf2c9a6, 0xdca57c, 0xba825c, 0x8d583a, 0xe8bc98];
const PED_HAIRS = [0x1a1410, 0x3d281a, 0x6b4423, 0xa87c44, 0x22262e];

export class CrowdSystem {
  readonly pedestrians: PedestrianAgent[] = [];
  private readonly torsoMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly legLMesh: THREE.InstancedMesh;
  private readonly legRMesh: THREE.InstancedMesh;
  private readonly armLMesh: THREE.InstancedMesh;
  private readonly armRMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();
  private seededAroundPlayer = false;
  private recycleCursor = 0;
  private stickMeshesVisible = true;

  /** Toggle procedural 6-part cylinder stick meshes (disabled when GPU-skinned `CharacterBodies` draws 100% of pedestrians!). */
  setStickMeshesVisible(visible: boolean): void {
    this.stickMeshesVisible = visible;
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.visible = visible;
    }
  }

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 48,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
  ) {
    const n = Math.max(1, count);

    const torsoGeo = new THREE.CylinderGeometry(0.18, 0.145, 0.54, 10);
    torsoGeo.scale(1.15, 1.0, 0.72);
    this.torsoMesh = new THREE.InstancedMesh(torsoGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }), n);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.frustumCulled = false;
    this.torsoMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Head + hair cap merged
    const headBase = new THREE.SphereGeometry(0.135, 10, 8);
    headBase.scale(0.92, 1.08, 0.96);
    this.headMesh = new THREE.InstancedMesh(headBase, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 }), n);
    this.headMesh.frustumCulled = false;
    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const legGeo = new THREE.CapsuleGeometry(0.068, 0.56, 4, 7);
    legGeo.translate(0, -0.34, 0);
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    this.legLMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legRMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legLMesh.frustumCulled = false;
    this.legRMesh.frustumCulled = false;
    this.legLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.legRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const armGeo = new THREE.CapsuleGeometry(0.052, 0.44, 4, 6);
    armGeo.translate(0, -0.26, 0);
    const armMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74 });
    this.armLMesh = new THREE.InstancedMesh(armGeo, armMat, n);
    this.armRMesh = new THREE.InstancedMesh(armGeo, armMat, n);
    this.armLMesh.frustumCulled = false;
    this.armRMesh.frustumCulled = false;
    this.armLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.armRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const edge = graph.edges[i % graph.edges.length];
      const t = (i * 0.29) % 0.9;
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const pos = graph.lanePosition(edge, t, side * (edge.roadWidth * 0.5 + 1.55));
      const isJogger = i % 6 === 0;
      const baseSpeed = isJogger ? 2.75 + (i % 3) * 0.2 : 1.22 + (i % 5) * 0.22;
      const shirtHex = PED_SHIRTS[i % PED_SHIRTS.length];
      const pantsHex = PED_PANTS[i % PED_PANTS.length];
      const skinHex = PED_SKINS[i % PED_SKINS.length];
      const hairHex = PED_HAIRS[i % PED_HAIRS.length];

      this.pedestrians.push({
        id: i,
        edge,
        t,
        side,
        speed: baseSpeed,
        baseSpeed,
        x: pos.x,
        z: pos.z,
        vx: edge.dx * baseSpeed,
        vz: edge.dz * baseSpeed,
        yaw: Math.atan2(edge.dx, edge.dz),
        phase: i * 1.1,
        shirtHex,
        pantsHex,
        skinHex,
        hairHex,
        hiddenByLod: false,
      });

      this.col.setHex(shirtHex);
      this.torsoMesh.setColorAt(i, this.col);
      this.armLMesh.setColorAt(i, this.col);
      this.armRMesh.setColorAt(i, this.col);
      this.col.setHex(pantsHex);
      this.legLMesh.setColorAt(i, this.col);
      this.legRMesh.setColorAt(i, this.col);
      this.col.setHex(skinHex);
      this.headMesh.setColorAt(i, this.col);
    }
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      scene.add(m);
    }
    this.syncMeshes();
  }

  update(
    dt: number,
    simTime: number,
    threatPos?: THREE.Vector3,
    threatSpeed = 0,
    collisionWorld?: CollisionWorld,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    if (threatPos && !this.seededAroundPlayer) {
      this.seededAroundPlayer = true;
      for (let i = 0; i < this.pedestrians.length; i++) {
        this.recyclePedNear(this.pedestrians[i], threatPos.x, threatPos.z, 10, 86);
      }
    }
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (threatPos) {
        const pdx = p.x - threatPos.x;
        const pdz = p.z - threatPos.z;
        if (pdx * pdx + pdz * pdz > 98 * 98) {
          this.recyclePedNear(p, threatPos.x, threatPos.z, 36, 90);
        }
      }

      const panicking = (p.panicTimer ?? 0) > 0;
      if (panicking) p.panicTimer = Math.max(0, (p.panicTimer ?? 0) - safeDt);

      // Periodic window-shopping / chatting pauses on calm sidewalks (adds lived-in Curbside street life!)
      if (!panicking) {
        if ((p.pauseTimer ?? 0) > 0) {
          p.pauseTimer = (p.pauseTimer ?? 0) - safeDt;
          p.vx *= Math.exp(-safeDt * 8);
          p.vz *= Math.exp(-safeDt * 8);
          p.speed = Math.hypot(p.vx, p.vz);
          continue;
        } else if (p.baseSpeed < 2.3 && ((i * 97 + Math.floor(simTime * 0.7)) % 420 === 0) && Math.sin(simTime * 3.1 + i) > 0.92) {
          p.pauseTimer = 2.4 + (i % 4) * 0.9;
        }
      }

      const activeBaseSpeed = panicking ? 4.6 : p.baseSpeed;
      p.t += (activeBaseSpeed * safeDt) / Math.max(1, p.edge.length);
      if (p.t >= 0.96) {
        const outs = this.graph.outgoing.get(p.edge.to) ?? [];
        const nonUturn = outs.filter((e) => e.to !== p.edge.from);
        const choices = nonUturn.length > 0 ? nonUturn : outs;
        const pick = choices[(i * 5 + Math.floor(simTime * 0.5)) % Math.max(1, choices.length)];
        if (pick) p.edge = pick;
        p.t = 0.06;
      }

      // Look slightly ahead along the sidewalk so corners bend smoothly instead of snapping!
      const lookT = Math.min(0.98, p.t + 3.2 / Math.max(4, p.edge.length));
      const targetPos = this.graph.lanePosition(p.edge, lookT, p.side * (p.edge.roadWidth * 0.5 + 1.55));
      let dx = targetPos.x - p.x;
      let dz = targetPos.z - p.z;
      const dist = Math.hypot(dx, dz);
      let desiredVx = dist > 0.05 ? (dx / dist) * activeBaseSpeed : p.edge.dx * activeBaseSpeed;
      let desiredVz = dist > 0.05 ? (dz / dist) * activeBaseSpeed : p.edge.dz * activeBaseSpeed;

      // Smoothly dodge away from fast approaching cars
      if (threatPos && Math.abs(threatSpeed) > 3.5) {
        const flee = steerFlee(p.x, p.z, threatPos.x, threatPos.z, 3.8, 8.0);
        if (flee.x !== 0 || flee.z !== 0) {
          desiredVx = flee.x;
          desiredVz = flee.z;
        }
      }

      // Bounded velocity acceleration (ZERO teleporting or jerky direction flips!)
      const maxAccel = 5.5;
      const dvx = desiredVx - p.vx;
      const dvz = desiredVz - p.vz;
      const dvl = Math.hypot(dvx, dvz);
      const stepV = Math.min(dvl, maxAccel * safeDt);
      if (dvl > 1e-4) {
        p.vx += (dvx / dvl) * stepV;
        p.vz += (dvz / dvl) * stepV;
      }

      const nextX = p.x + p.vx * safeDt;
      const nextZ = p.z + p.vz * safeDt;
      if (collisionWorld) {
        const res = collisionWorld.resolveCircle(nextX, nextZ, 0.36);
        p.x = res.x;
        p.z = res.z;
        if (res.hit) {
          // Slide pedestrian velocity tangentially along building/prop surface so they never clip through!
          const vn = p.vx * res.normalX + p.vz * res.normalZ;
          if (vn < 0) {
            p.vx -= res.normalX * vn;
            p.vz -= res.normalZ * vn;
          }
        }
      } else {
        p.x = nextX;
        p.z = nextZ;
      }
      p.speed = Math.hypot(p.vx, p.vz);

      // Smooth angular-rate-limited turning aligned to actual velocity vector!
      if (p.speed > 0.15) {
        const desiredYaw = Math.atan2(p.vx, p.vz);
        const diff = wrapAngle(desiredYaw - p.yaw);
        const maxTurn = 3.6 * safeDt;
        p.yaw = wrapAngle(p.yaw + THREE.MathUtils.clamp(diff * Math.min(1, safeDt * 7), -maxTurn, maxTurn));
      }
      p.phase += p.speed * safeDt * 4.8;
    }
    this.syncMeshes();
  }

  /** Trigger panicked sprinting among civilians within `radius` of gunfire, explosions, or crashes! */
  triggerPanic(x: number, z: number, radius = 28): void {
    const r2 = radius * radius;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz <= r2) {
        p.panicTimer = 4.5 + (i % 4) * 0.8;
        p.pauseTimer = 0;
      }
    }
  }

  private recyclePedNear(p: PedestrianAgent, cx: number, cz: number, minR: number, maxR: number): void {
    const edges = this.graph.edges;
    if (edges.length === 0) return;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(edges.length, 40);
    for (let k = 0; k < tries; k++) {
      this.recycleCursor = (this.recycleCursor + 13) % edges.length;
      const edge = edges[this.recycleCursor];
      const t = 0.1 + (((p.id * 29 + k * 19) % 80) / 100);
      const pos = this.graph.lanePosition(edge, t, p.side * (edge.roadWidth * 0.5 + 1.55));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;
      p.edge = edge;
      p.t = t;
      p.x = pos.x;
      p.z = pos.z;
      p.vx = edge.dx * p.baseSpeed;
      p.vz = edge.dz * p.baseSpeed;
      p.yaw = Math.atan2(edge.dx, edge.dz);
      p.pauseTimer = 0;
      return;
    }
  }

  private syncMeshes(): void {
    if (!this.stickMeshesVisible) return;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.hiddenByLod) {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.torsoMesh.setMatrixAt(i, this.dummy.matrix);
        this.headMesh.setMatrixAt(i, this.dummy.matrix);
        this.legLMesh.setMatrixAt(i, this.dummy.matrix);
        this.legRMesh.setMatrixAt(i, this.dummy.matrix);
        this.armLMesh.setMatrixAt(i, this.dummy.matrix);
        this.armRMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const y = this.heightAt(p.x, p.z);
      const stride = Math.min(1, p.speed / 2.2);
      const swing = Math.sin(p.phase) * 0.58 * stride;
      const bob = Math.abs(Math.sin(p.phase)) * 0.045 * stride;
      const cy = Math.cos(p.yaw);
      const sy = Math.sin(p.yaw);

      this.dummy.scale.set(1, 1, 1);
      this.dummy.rotation.order = 'YXZ';

      // Torso
      this.dummy.position.set(p.x, y + 1.04 + bob, p.z);
      this.dummy.rotation.set(0.06 * stride, p.yaw, Math.sin(p.phase) * 0.04 * stride);
      this.dummy.updateMatrix();
      this.torsoMesh.setMatrixAt(i, this.dummy.matrix);

      // Head
      this.dummy.position.set(p.x, y + 1.48 + bob, p.z);
      this.dummy.rotation.set(0, p.yaw, 0);
      this.dummy.updateMatrix();
      this.headMesh.setMatrixAt(i, this.dummy.matrix);

      // Swinging Legs (pivot at hip)
      const hx = cy * 0.11;
      const hz = -sy * 0.11;
      this.dummy.position.set(p.x + hx, y + 0.76 + bob, p.z + hz);
      this.dummy.rotation.set(swing, p.yaw, 0);
      this.dummy.updateMatrix();
      this.legLMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x - hx, y + 0.76 + bob, p.z - hz);
      this.dummy.rotation.set(-swing, p.yaw, 0);
      this.dummy.updateMatrix();
      this.legRMesh.setMatrixAt(i, this.dummy.matrix);

      // Counter-Swinging Arms (pivot at shoulder)
      const sx = cy * 0.24;
      const sz = -sy * 0.24;
      this.dummy.position.set(p.x + sx, y + 1.26 + bob, p.z + sz);
      this.dummy.rotation.set(-swing * 0.85, p.yaw, 0.08);
      this.dummy.updateMatrix();
      this.armLMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x - sx, y + 1.26 + bob, p.z - sz);
      this.dummy.rotation.set(swing * 0.85, p.yaw, -0.08);
      this.dummy.updateMatrix();
      this.armRMesh.setMatrixAt(i, this.dummy.matrix);
    }

    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    (this.torsoMesh.material as THREE.Material).dispose();
    (this.headMesh.material as THREE.Material).dispose();
    (this.legLMesh.material as THREE.Material).dispose();
    (this.armLMesh.material as THREE.Material).dispose();
  }
}
