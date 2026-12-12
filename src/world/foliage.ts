/**
 * Reusable GPU-Instanced Alpine Forest & Wind-Swaying Grass (`FoliageSystem`).
 * Renders hundreds of multi-tiered conifers + thousands of grass blades in just 3 draw calls total,
 * all bending cohesively under the shared `WindField` (including interactive radial `G` gusts!).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WindField } from './wind';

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
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.92, metalness: 0.0 });

    const crownGeo = buildConiferCrownGeo();
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f5434, roughness: 0.82, metalness: 0.0 });
    crownMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, wind.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWindTime, uWindStrength;
uniform vec2 uWindDir;
uniform vec4 uGust;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vec4 tInstW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float hFac = clamp((position.y - 1.2) / 5.8, 0.0, 1.0);
float sway = sin(uWindTime * 1.9 + tInstW.x * 0.19 + tInstW.z * 0.13) * 0.26 * uWindStrength * hFac * hFac;
vec2 gDelta = tInstW.xz - uGust.xy;
float gDist = length(gDelta) + 0.01;
float gBand = exp(-pow((gDist - uGust.z) * 0.14, 2.0)) * uGust.w;
transformed.xz += uWindDir * sway + (gDelta / gDist) * gBand * 0.45 * hFac;`,
        );
    };
    crownMat.customProgramCacheKey = () => 'rl-engine-conifer-wind';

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

    for (let i = 0; i < treePositions.length; i++) {
      const t = treePositions[i];
      pos.set(t.x, t.y - 0.15, t.z);
      q.setFromAxisAngle(upAxis, t.rot);
      sc.set(t.s, t.s, t.s);
      mtx.compose(pos, q, sc);
      this.trunksMesh.setMatrixAt(i, mtx);
      this.crownsMesh.setMatrixAt(i, mtx);
      this.crownsMesh.setColorAt(i, t.tint);
    }
    this.trunksMesh.instanceMatrix.needsUpdate = true;
    this.crownsMesh.instanceMatrix.needsUpdate = true;
    if (this.crownsMesh.instanceColor) this.crownsMesh.instanceColor.needsUpdate = true;

    // ---- 2. Instanced Wind-Swaying Grass Tufts (1 draw call)
    const grassGeo = buildGrassBladeGeo();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x5d823b,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    grassMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, wind.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWindTime, uWindStrength;
uniform vec2 uWindDir;
uniform vec4 uGust;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vec4 gInstW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float tip = clamp(position.y / 0.55, 0.0, 1.0);
float bend = (sin(uWindTime * 2.8 + gInstW.x * 0.45 + gInstW.z * 0.37) * 0.5 + 0.5) * 0.24 * uWindStrength;
vec2 gg = gInstW.xz - uGust.xy;
float gd = length(gg) + 0.01;
float gb = exp(-pow((gd - uGust.z) * 0.16, 2.0)) * uGust.w;
transformed.xz += (uWindDir * bend + (gg / gd) * gb * 0.35) * tip * tip;`,
        );
    };
    grassMat.customProgramCacheKey = () => 'rl-engine-grass-wind';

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
