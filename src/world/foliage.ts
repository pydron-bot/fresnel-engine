/**
 * Reusable GPU-Instanced Alpine Forest & Wind-Swaying Grass (`FoliageSystem`).
 * Renders hundreds of multi-tiered conifers + thousands of grass blades in just 3 draw calls total,
 * all bending cohesively under the shared `WindField` (including interactive radial `G` gusts!).
 *
 * WebGPU/TSL: node materials with stackable `shaderfx` features — `'conifer-wind'` / `'grass-wind'` (position slot,
 * wind evaluated in world space from a per-instance root attribute, then rotated into the instance frame) and
 * `'conifer-lit'` / `'grass-lit'` (crown / root-to-tip ambient occlusion and sun-backlit leaf transmission, after
 * Render Lab's `foliage/grass.ts`).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  attribute, cameraPosition, clamp, cos, dot, exp, float, Fn, length, max, mix, normalize, positionGeometry,
  positionWorld, pow, sin, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';
import type { WindField } from './wind';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Rotate a world-space XZ offset into an instance's local frame (instance yaw `rot` about +Y). */
function worldToInstanceXZ(d: N, rot: N): N {
  const c = cos(rot), s = sin(rot);
  return vec2(d.x.mul(c).sub(d.y.mul(s)), d.x.mul(s).add(d.y.mul(c)));
}

export interface FoliageOptions {
  heightAt: (x: number, z: number) => number;
  waterLevel?: number;
  treeCount?: number;
  grassCount?: number;
  spreadRadius?: number;
  /** Optional exclusion predicate returning true where trees/grass should not spawn (e.g. roads/pads). */
  exclude?: (x: number, z: number) => boolean;
}

function buildConiferCrownGeo(): THREE.BufferGeometry {
  const tiers: THREE.BufferGeometry[] = [];
  const specs: [number, number, number][] = [
    [2.1, 2.6, 2.4],
    [1.65, 2.4, 3.8],
    [1.2, 2.1, 5.1],
    [0.72, 1.8, 6.2],
  ];
  for (const [r, h, y] of specs) {
    const c = new THREE.ConeGeometry(r, h, 8, 1);
    c.translate(0, y, 0);
    tiers.push(c.index ? c.toNonIndexed() : c);
  }
  const merged = mergeGeometries(tiers)!;
  for (const g of tiers) g.dispose();
  return merged;
}

function buildGrassBladeGeo(): THREE.BufferGeometry {
  // Curved 3-segment grass tuft (2 crossed curved blades merged = 12 tris/tuft)
  const makeBlade = (rotY: number) => {
    const g = new THREE.PlaneGeometry(0.11, 0.55, 1, 3);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + 0.275; // 0..0.55
      const t = y / 0.55;
      pos.setX(i, pos.getX(i) * (1 - t * 0.85));
      pos.setY(i, y);
      pos.setZ(i, t * t * 0.14);
    }
    g.rotateY(rotY);
    g.computeVertexNormals();
    return g.index ? g.toNonIndexed() : g;
  };
  const a = makeBlade(0);
  const b = makeBlade(Math.PI * 0.45);
  const merged = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return merged;
}

export class FoliageSystem {
  readonly group = new THREE.Group();
  readonly trunksMesh: THREE.InstancedMesh;
  readonly crownsMesh: THREE.InstancedMesh;
  readonly grassMesh: THREE.InstancedMesh;
  /** World-space tree trunk colliders `[x, z, radius]` for physics/vehicles. */
  readonly treeColliders: [number, number, number][] = [];
  private readonly uSunDir = uniform(new THREE.Vector3(0.4, 0.5, 0.75).normalize());
  private readonly uSunCol = uniform(new THREE.Color(1, 0.92, 0.8));
  private readonly uNight = uniform(0);

  constructor(scene: THREE.Scene, wind: WindField, opts: FoliageOptions) {
    this.group.name = 'foliage';
    const waterY = opts.waterLevel ?? 0;
    const spread = opts.spreadRadius ?? 145;
    const targetTrees = opts.treeCount ?? 260;
    const targetGrass = opts.grassCount ?? 3600;

    let seed = 4201;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // ---- 1. Instanced Conifer Trunks + Multi-Tier Crowns (2 draw calls)
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 2.2, 7);
    trunkGeo.translate(0, 1.1, 0);
    const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x4a3525, roughness: 0.92, metalness: 0.0 });
    trunkMat.name = 'conifer trunks';

    const crownGeo = buildConiferCrownGeo();
    const crownMat = new THREE.MeshStandardNodeMaterial({ color: 0x2f5434, roughness: 0.82, metalness: 0.0 });
    crownMat.name = 'conifer crowns';
    const w: Record<keyof WindField['uniforms'], N> = wind.uniforms;
    const uSunDir: N = this.uSunDir, uSunCol: N = this.uSunCol, uNight: N = this.uNight;
    // Per-instance (rootX, rootZ, yaw, scale), static.
    const treeRoot = attribute<'vec4'>('aTreeRoot', 'vec4');
    fx(crownMat).add({
      id: 'conifer-wind',
      slots: {
        position: (p) => Fn(() => {
          const hFac = clamp(positionGeometry.y.sub(1.2).div(5.8), 0.0, 1.0).toVar();
          const root = treeRoot.xy;
          const sway = sin(w.uWindTime.mul(1.9).add(root.x.mul(0.19)).add(root.y.mul(0.13))).mul(0.26).mul(w.uWindStrength).mul(hFac).mul(hFac);
          const gDelta = root.sub(w.uGust.xy);
          const gDist = length(gDelta).add(0.01);
          const gArg = gDist.sub(w.uGust.z).mul(0.14);
          const gBand = exp(gArg.mul(gArg).negate()).mul(w.uGust.w);
          const worldXZ = w.uWindDir.mul(sway).add(gDelta.div(gDist).mul(gBand).mul(0.45).mul(hFac));
          const local = worldToInstanceXZ(worldXZ, treeRoot.z);
          return p.add(vec3(local.x, 0, local.y));
        })(),
      },
    });
    fx(crownMat).add({
      id: 'conifer-lit',
      slots: {
        // Darker inner / lower tiers, brighter tips: cheap crown ambient occlusion.
        color: (prev) => vec4(prev.rgb.mul(mix(float(0.62), float(1.12), clamp(positionGeometry.y.sub(1.4).div(5.4), 0, 1))), prev.a),
        // Backlit needle transmission when looking towards a low sun.
        emissive: (prev) => Fn(() => {
          const V = normalize(cameraPosition.sub(positionWorld));
          const sunUp = smoothstep(-0.04, 0.16, uSunDir.y).mul(float(1).sub(uNight));
          const trans = pow(max(dot(V, uSunDir.negate()), 0.0001), 5.0).mul(0.16);
          return prev.add(uSunCol.mul(vec3(0.16, 0.24, 0.07)).mul(trans).mul(sunUp));
        })(),
      },
    });

    const treePositions: { x: number; y: number; z: number; s: number; rot: number; tint: THREE.Color }[] = [];
    for (let tries = 0; tries < targetTrees * 8 && treePositions.length < targetTrees; tries++) {
      const a = rand() * Math.PI * 2;
      const r = 12 + Math.sqrt(rand()) * (spread - 12);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (opts.exclude?.(x, z)) continue;
      const y = opts.heightAt(x, z);
      if (y < waterY + 1.2 || y > waterY + 20) continue;
      const s = 0.72 + rand() * 0.78;
      const tint = new THREE.Color().setHSL(0.32 + (rand() - 0.5) * 0.06, 0.34, 0.22 + rand() * 0.12);
      treePositions.push({ x, y, z, s, rot: rand() * Math.PI * 2, tint });
      this.treeColliders.push([x, z, 0.34 * s]);
    }

    this.trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, treePositions.length));
    this.crownsMesh = new THREE.InstancedMesh(crownGeo, crownMat, Math.max(1, treePositions.length));
    this.trunksMesh.castShadow = true;
    this.trunksMesh.receiveShadow = true;
    this.crownsMesh.castShadow = true;
    this.crownsMesh.receiveShadow = true;

    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    const treeRootArr = new Float32Array(Math.max(1, treePositions.length) * 4);
    for (let i = 0; i < treePositions.length; i++) {
      const t = treePositions[i];
      treeRootArr.set([t.x, t.z, t.rot, t.s], i * 4);
      pos.set(t.x, t.y - 0.15, t.z);
      q.setFromAxisAngle(upAxis, t.rot);
      sc.set(t.s, t.s, t.s);
      mtx.compose(pos, q, sc);
      this.trunksMesh.setMatrixAt(i, mtx);
      this.crownsMesh.setMatrixAt(i, mtx);
      this.crownsMesh.setColorAt(i, t.tint);
    }
    crownGeo.setAttribute('aTreeRoot', new THREE.InstancedBufferAttribute(treeRootArr, 4));
    this.trunksMesh.instanceMatrix.needsUpdate = true;
    this.crownsMesh.instanceMatrix.needsUpdate = true;
    if (this.crownsMesh.instanceColor) this.crownsMesh.instanceColor.needsUpdate = true;

    // ---- 2. Instanced Wind-Swaying Grass Tufts (1 draw call)
    const grassGeo = buildGrassBladeGeo();
    const grassMat = new THREE.MeshStandardNodeMaterial({
      color: 0x5d823b,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    grassMat.name = 'grass tufts';
    const grassRoot = attribute<'vec4'>('aGrassRoot', 'vec4');
    const tipOf = () => clamp(positionGeometry.y.div(0.55), 0.0, 1.0);
    fx(grassMat).add({
      id: 'grass-wind',
      slots: {
        position: (p) => Fn(() => {
          const tip = tipOf().toVar();
          const root = grassRoot.xy;
          const bend = sin(w.uWindTime.mul(2.8).add(root.x.mul(0.45)).add(root.y.mul(0.37))).mul(0.5).add(0.5).mul(0.24).mul(w.uWindStrength);
          const gg = root.sub(w.uGust.xy);
          const gd = length(gg).add(0.01);
          const gArg = gd.sub(w.uGust.z).mul(0.16);
          const gb = exp(gArg.mul(gArg).negate()).mul(w.uGust.w);
          const worldXZ = w.uWindDir.mul(bend).add(gg.div(gd).mul(gb).mul(0.35)).mul(tip).mul(tip);
          const local = worldToInstanceXZ(worldXZ, grassRoot.z);
          return p.add(vec3(local.x, 0, local.y));
        })(),
      },
    });
    fx(grassMat).add({
      id: 'grass-lit',
      slots: {
        // Root-to-tip occlusion gradient.
        color: (prev) => vec4(prev.rgb.mul(mix(float(0.5), float(1.08), tipOf())), prev.a),
        // Marschner-like backlit blade transmission + a narrow cuticle sheen (Render Lab grass B6).
        emissive: (prev) => Fn(() => {
          const tt = tipOf().toVar();
          const sunUp = smoothstep(-0.04, 0.16, uSunDir.y).mul(float(1).sub(uNight));
          const V = normalize(cameraPosition.sub(positionWorld));
          const trans = pow(max(dot(V, uSunDir.negate()), 0.0001), 3.6).mul(tt).mul(0.45);
          const H = normalize(uSunDir.add(V));
          const spec = pow(max(dot(normalize(vec3(0, 0.85, 0.52)), H), 0.0001), 28.0).mul(tt.mul(tt)).mul(0.12);
          return prev.add(uSunCol.mul(vec3(0.42, 0.52, 0.14).mul(trans).add(vec3(spec))).mul(sunUp));
        })(),
      },
    });

    const grassSpots: { x: number; y: number; z: number; s: number; rot: number; tint: THREE.Color }[] = [];
    for (let tries = 0; tries < targetGrass * 4 && grassSpots.length < targetGrass; tries++) {
      const a = rand() * Math.PI * 2;
      const r = 3 + Math.sqrt(rand()) * Math.min(95, spread);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (opts.exclude?.(x, z)) continue;
      const y = opts.heightAt(x, z);
      if (y < waterY + 0.6 || y > waterY + 14) continue;
      const s = 0.65 + rand() * 0.85;
      const tint = new THREE.Color().setHSL(0.25 + (rand() - 0.5) * 0.06, 0.42, 0.30 + rand() * 0.14);
      grassSpots.push({ x, y, z, s, rot: rand() * Math.PI * 2, tint });
    }

    const grassRootArr = new Float32Array(Math.max(1, grassSpots.length) * 4).fill(1);
    grassSpots.forEach((g, i) => grassRootArr.set([g.x, g.z, g.rot, g.s], i * 4));
    grassGeo.setAttribute('aGrassRoot', new THREE.InstancedBufferAttribute(grassRootArr, 4));
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, Math.max(1, grassSpots.length));
    this.grassMesh.receiveShadow = true;
    for (let i = 0; i < grassSpots.length; i++) {
      const g = grassSpots[i];
      pos.set(g.x, g.y - 0.03, g.z);
      q.setFromAxisAngle(upAxis, g.rot);
      sc.set(g.s, g.s, g.s);
      mtx.compose(pos, q, sc);
      this.grassMesh.setMatrixAt(i, mtx);
      this.grassMesh.setColorAt(i, g.tint);
    }
    this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;

    this.group.add(this.trunksMesh, this.crownsMesh, this.grassMesh);
    scene.add(this.group);
  }

  /** Feed the sun (for backlit leaf / blade transmission); call once per frame, e.g. from a `GameSky`. */
  setLighting(sunDir: THREE.Vector3, sunColor: THREE.Color, night: number): void {
    this.uSunDir.value.copy(sunDir).normalize();
    this.uSunCol.value.copy(sunColor);
    this.uNight.value = night;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.trunksMesh.geometry.dispose();
    (this.trunksMesh.material as THREE.Material).dispose();
    this.crownsMesh.geometry.dispose();
    (this.crownsMesh.material as THREE.Material).dispose();
    this.grassMesh.geometry.dispose();
    (this.grassMesh.material as THREE.Material).dispose();
  }
}
