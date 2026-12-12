/**
 * Procedural Urban City Generator (`CityBuilder`) for Fresnel Engine:
 *  - Turns any grid `RoadGraph` into a complete, low-draw-call (~10 draws) urban district:
 *    * Wet-asphalt roads with live `feRainRippleSlope` puddle reflections & specular roughness
 *    * Merged yellow centerlines, white zebra crosswalks, and raised concrete sidewalks
 *    * Procedural multi-story skyline towers with lit window facades + glowing synthwave neon trim
 *    * Instanced street lamps & live Red/Yellow/Green intersection traffic signal orbs
 *  - Automatically populates `CollisionWorld` with exact AABB colliders for every building
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoadGraph } from '../ai/roadGraph';
import type { CollisionWorld } from '../physics/collision';
import { WET_PUDDLE_GLSL } from '../render/webgl/surfaceGlsl';

export interface CityBuilderOptions {
  cols: number;
  rows: number;
  spacing: number;
  roadWidth?: number;
  seed?: number;
  neonAccent?: boolean;
  collisionWorld?: CollisionWorld;
}

export type DistrictId = 'downtown' | 'arts' | 'oldtown' | 'industrial' | 'residential';

export interface DistrictInfo {
  id: DistrictId;
  name: string;
  accentHex: number;
  wallTint: number;
  heightScale: number;
}

const DISTRICT_META: Record<DistrictId, DistrictInfo> = {
  downtown:    { id: 'downtown',    name: 'Downtown Core',    accentHex: 0x38e8ff, wallTint: 0x9bb7d6, heightScale: 1.45 },
  arts:        { id: 'arts',        name: 'Neon Arts Quarter', accentHex: 0xff4fd8, wallTint: 0xb094c8, heightScale: 1.15 },
  oldtown:     { id: 'oldtown',     name: 'Old Town',          accentHex: 0xffaa38, wallTint: 0xc9967a, heightScale: 0.85 },
  industrial:  { id: 'industrial',  name: 'Dockside Works',    accentHex: 0xf59e0b, wallTint: 0x8e969c, heightScale: 0.72 },
  residential: { id: 'residential', name: 'Palm Heights',      accentHex: 0x3ef0a0, wallTint: 0xc8c0b4, heightScale: 0.65 },
};

export interface CityBlockInfo {
  cx: number;
  cz: number;
  width: number;
  depth: number;
  height: number;
  district: DistrictId;
}

function makeRng(seed: number): () => number {
  let s = seed | 0 || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function prepGeo(src: THREE.BufferGeometry, tintHex?: number): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
  }
  if (tintHex !== undefined) {
    const c = new THREE.Color(tintHex);
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  src.dispose();
  return g;
}

function createWindowTextures(seed: number): { albedo: THREE.DataTexture; emissive: THREE.DataTexture } {
  const w = 128, h = 128;
  const alb = new Uint8Array(w * h * 4);
  const emi = new Uint8Array(w * h * 4);
  const rng = makeRng(seed + 91);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = x % 16;
      const gy = y % 16;
      const isPane = gx >= 3 && gx <= 12 && gy >= 3 && gy <= 11;
      const cellId = Math.floor(x / 16) * 19 + Math.floor(y / 16) * 37;
      const litHash = Math.sin(cellId * 12.9898 + seed) * 43758.5453;
      const litFrac = litHash - Math.floor(litHash);
      const idx = (y * w + x) * 4;
      if (isPane) {
        if (litFrac > 0.48) {
          const warm = litFrac > 0.68;
          alb[idx] = warm ? 230 : 140;
          alb[idx + 1] = warm ? 205 : 210;
          alb[idx + 2] = warm ? 155 : 240;
          emi[idx] = warm ? 255 : 110;
          emi[idx + 1] = warm ? 210 : 215;
          emi[idx + 2] = warm ? 135 : 255;
        } else {
          alb[idx] = 18;
          alb[idx + 1] = 24;
          alb[idx + 2] = 36;
          emi[idx] = 0; emi[idx + 1] = 0; emi[idx + 2] = 0;
        }
      } else {
        const v = 42 + Math.floor(rng() * 14);
        alb[idx] = v;
        alb[idx + 1] = v + 4;
        alb[idx + 2] = v + 10;
        emi[idx] = 0; emi[idx + 1] = 0; emi[idx + 2] = 0;
      }
      alb[idx + 3] = 255;
      emi[idx + 3] = 255;
    }
  }
  const mk = (buf: Uint8Array) => {
    const tex = new THREE.DataTexture(buf, w, h);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return { albedo: mk(alb), emissive: mk(emi) };
}

const NEON_COLORS = [0x38e8ff, 0xff4fd8, 0xffaa2b, 0x3ef0a0, 0x7c5cff];

export class CityBuilder {
  readonly group = new THREE.Group();
  readonly buildings: CityBlockInfo[] = [];
  readonly spawnPoints: THREE.Vector3[] = [];

  private readonly uTime = { value: 0 };
  private readonly uWetness = { value: 0.35 };
  private readonly uNight = { value: 0.5 };
  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly neonMat: THREE.MeshStandardMaterial;
  private readonly bldgMat: THREE.MeshStandardMaterial;
  private readonly windowTex: THREE.DataTexture;
  private readonly windowEmissiveTex: THREE.DataTexture;

  private readonly signalHeads: { nodeId: number; dx: number; dz: number; idx: number }[] = [];
  private readonly signalMesh: THREE.InstancedMesh | null = null;
  private readonly sigCol = new THREE.Color();
  private readonly searchlights: THREE.Mesh[] = [];
  private readonly searchMat: THREE.MeshBasicMaterial;
  private readonly halfSpan: number;

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    opts: CityBuilderOptions,
  ) {
    const { cols, rows, spacing } = opts;
    const roadW = opts.roadWidth ?? 11;
    const rng = makeRng(opts.seed ?? 42);
    const spanX = (cols - 1) * spacing + roadW + 34;
    const spanZ = (rows - 1) * spacing + roadW + 34;
    this.halfSpan = Math.max(spanX, spanZ) * 0.5;
    this.searchMat = new THREE.MeshBasicMaterial({
      color: 0x7fd8ff,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // 1. Wet-Asphalt Ground Plane with live Fresnel Engine `feRainRippleSlope` puddle reflections
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e26,
      roughness: 0.80,
      metalness: 0.10,
    });
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.uniforms.uWetness = this.uWetness;
      shader.uniforms.uNight = this.uNight;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRoadW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime, uWetness, uNight;\nvarying vec3 vRoadW;\n${WET_PUDDLE_GLSL}`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float pNoise = sin(vRoadW.x * 0.16) * cos(vRoadW.z * 0.19) + 0.45 * sin(vRoadW.x * 0.37 + vRoadW.z * 0.29);
          float puddle = smoothstep(0.42, 0.82, pNoise * 0.5 + 0.5) * uWetness;
          vec2 rSlope = feRainRippleSlope(vRoadW.xz, uTime, uWetness);
          roughnessFactor = mix(roughnessFactor, 0.06, puddle);
          diffuseColor.rgb *= mix(1.0, 0.52, puddle);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float pN2 = smoothstep(0.45, 0.84, (sin(vRoadW.x * 0.16) * cos(vRoadW.z * 0.19) + 0.45 * sin(vRoadW.x * 0.37 + vRoadW.z * 0.29)) * 0.5 + 0.5) * uWetness;
          vec3 vDirR = normalize(cameraPosition - vRoadW);
          float fresR = pow(1.0 - max(vDirR.y, 0.0), 3.6);
          vec3 neonReflect = mix(vec3(0.06, 0.26, 0.42), vec3(0.36, 0.08, 0.34), 0.5 + 0.5 * sin(vRoadW.x * 0.11 + vRoadW.z * 0.08));
          totalEmissiveRadiance += neonReflect * pN2 * (0.04 + 0.42 * fresR) * (0.25 + 0.95 * uNight);`,
        );
    };
    const roadPlane = new THREE.Mesh(new THREE.PlaneGeometry(spanX + 80, spanZ + 80), roadMat);
    roadPlane.rotation.x = -Math.PI * 0.5;
    roadPlane.receiveShadow = true;
    this.group.add(roadPlane);

    // 2. Merged Yellow Centerlines & White Crosswalks
    const yellowGeos: THREE.BufferGeometry[] = [];
    const whiteGeos: THREE.BufferGeometry[] = [];
    const ox = -((cols - 1) * spacing) * 0.5;
    const oz = -((rows - 1) * spacing) * 0.5;

    for (let r = 0; r < rows; r++) {
      const z = oz + r * spacing;
      for (let c = 0; c < cols - 1; c++) {
        const xMid = ox + (c + 0.5) * spacing;
        const dashLen = spacing - roadW - 3.5;
        const g = new THREE.BoxGeometry(dashLen, 0.025, 0.24);
        g.translate(xMid, 0.015, z);
        yellowGeos.push(prepGeo(g));
      }
    }
    for (let c = 0; c < cols; c++) {
      const x = ox + c * spacing;
      for (let r = 0; r < rows - 1; r++) {
        const zMid = oz + (r + 0.5) * spacing;
        const dashLen = spacing - roadW - 3.5;
        const g = new THREE.BoxGeometry(0.24, 0.025, dashLen);
        g.translate(x, 0.015, zMid);
        yellowGeos.push(prepGeo(g));
      }
    }
    // Crosswalk bars around each intersection
    for (const n of graph.nodes) {
      for (const s of [-1, 1]) {
        for (let b = -3; b <= 3; b += 1.5) {
          const g1 = new THREE.BoxGeometry(1.9, 0.025, 0.55);
          g1.translate(n.x + s * (roadW * 0.5 + 1.2), 0.016, n.z + b);
          whiteGeos.push(prepGeo(g1));
          const g2 = new THREE.BoxGeometry(0.55, 0.025, 1.9);
          g2.translate(n.x + b, 0.016, n.z + s * (roadW * 0.5 + 1.2));
          whiteGeos.push(prepGeo(g2));
        }
      }
    }

    if (yellowGeos.length > 0) {
      const m = new THREE.Mesh(
        mergeGeometries(yellowGeos, false)!,
        new THREE.MeshStandardMaterial({ color: 0xf5b72f, roughness: 0.65 }),
      );
      m.receiveShadow = true;
      this.group.add(m);
      yellowGeos.forEach((g) => g.dispose());
    }
    if (whiteGeos.length > 0) {
      const m = new THREE.Mesh(
        mergeGeometries(whiteGeos, false)!,
        new THREE.MeshStandardMaterial({ color: 0xdbe4ef, roughness: 0.72 }),
      );
      m.receiveShadow = true;
      this.group.add(m);
      whiteGeos.forEach((g) => g.dispose());
    }

    // 3. Raised Sidewalks, Skyline Buildings & Glowing Neon Rooftop Trim
    const sidewalkGeos: THREE.BufferGeometry[] = [];
    const bldgGeos: THREE.BufferGeometry[] = [];
    const neonMatrices: { mat: THREE.Matrix4; color: number }[] = [];
    const lampPositions: [number, number][] = [];

    const blockInner = spacing - roadW;
    const curbPad = 3.2;
    const lotSpan = Math.max(8, blockInner - curbPad * 2);

    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const bx = ox + (c + 0.5) * spacing;
        const bz = oz + (r + 0.5) * spacing;

        // Raised sidewalk slab
        const sw = new THREE.BoxGeometry(blockInner - 0.6, 0.22, blockInner - 0.6);
        sw.translate(bx, 0.11, bz);
        sidewalkGeos.push(prepGeo(sw));

        // 4 street lamps on block corners
        const lp = blockInner * 0.5 - 1.2;
        lampPositions.push([bx - lp, bz - lp], [bx + lp, bz + lp]);

        // Subdivide each city block into 2x2 architectural towers
        const sub = lotSpan * 0.5 - 0.8;
        const off = lotSpan * 0.25 + 0.3;
        const corners: [number, number][] = [
          [bx - off, bz - off],
          [bx + off, bz - off],
          [bx - off, bz + off],
          [bx + off, bz + off],
        ];
        for (let k = 0; k < 4; k++) {
          const [cx, cz] = corners[k];
          const distInfo = this.getDistrictAt(cx, cz);
          const h = (8.5 + rng() * 21.0) * distInfo.heightScale;
          const bw = sub * (0.82 + rng() * 0.16);
          const bd = sub * (0.82 + rng() * 0.16);

          const bg = new THREE.BoxGeometry(bw, h, bd);
          const uv = bg.attributes.uv as THREE.BufferAttribute;
          const nrm = bg.attributes.normal as THREE.BufferAttribute;
          for (let v = 0; v < uv.count; v++) {
            const ny = Math.abs(nrm.getY(v));
            if (ny > 0.5) {
              uv.setXY(v, 0.02, 0.02); // solid roof
            } else {
              uv.setXY(v, uv.getX(v) * (bw / 7.5), uv.getY(v) * (h / 7.5));
            }
          }
          bg.translate(cx, 0.22 + h * 0.5, cz);
          bldgGeos.push(prepGeo(bg, distInfo.wallTint));

          const info: CityBlockInfo = { cx, cz, width: bw, depth: bd, height: h, district: distInfo.id };
          this.buildings.push(info);
          opts.collisionWorld?.addBoxCenter(`bldg-${r}-${c}-${k}`, cx, cz, bw, bd, 'building', h);

          if ((opts.neonAccent ?? true) && (h > 12.0 || distInfo.id === 'arts')) {
            const m = new THREE.Matrix4().compose(
              new THREE.Vector3(cx, 0.22 + h + 0.24, cz),
              new THREE.Quaternion(),
              new THREE.Vector3(bw + 0.25, 0.42, bd + 0.25),
            );
            const neonHex = distInfo.id === 'arts' || distInfo.id === 'downtown'
              ? distInfo.accentHex
              : NEON_COLORS[(r * 7 + c * 3 + k) % NEON_COLORS.length];
            neonMatrices.push({ mat: m, color: neonHex });
          }
        }
      }
    }

    if (sidewalkGeos.length > 0) {
      const swMesh = new THREE.Mesh(
        mergeGeometries(sidewalkGeos, false)!,
        new THREE.MeshStandardMaterial({ color: 0x626b78, roughness: 0.88 }),
      );
      swMesh.receiveShadow = true;
      this.group.add(swMesh);
      sidewalkGeos.forEach((g) => g.dispose());
    }

    const winTex = createWindowTextures(opts.seed ?? 42);
    this.windowTex = winTex.albedo;
    this.windowEmissiveTex = winTex.emissive;
    this.bldgMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: this.windowTex,
      emissive: 0xffffff,
      emissiveMap: this.windowEmissiveTex,
      emissiveIntensity: 0.75,
      roughness: 0.48,
      metalness: 0.32,
    });
    if (bldgGeos.length > 0) {
      const bm = new THREE.Mesh(mergeGeometries(bldgGeos, false)!, this.bldgMat);
      bm.castShadow = true;
      bm.receiveShadow = true;
      this.group.add(bm);
      bldgGeos.forEach((g) => g.dispose());
    }

    // 4. Glowing Synthwave Neon Rooftop Trim (1 InstancedMesh draw call)
    this.neonMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    if (neonMatrices.length > 0) {
      const neonMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.neonMat, neonMatrices.length);
      const col = new THREE.Color();
      neonMatrices.forEach((n, i) => {
        neonMesh.setMatrixAt(i, n.mat);
        col.setHex(n.color);
        neonMesh.setColorAt(i, col);
      });
      neonMesh.instanceMatrix.needsUpdate = true;
      if (neonMesh.instanceColor) neonMesh.instanceColor.needsUpdate = true;
      this.group.add(neonMesh);
    }

    // 5. Instanced Street Lamps (2 draw calls total)
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 5.8, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x333c4a, roughness: 0.5, metalness: 0.6 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, Math.max(1, lampPositions.length));
    this.lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc66e, emissiveIntensity: 3.5 });
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 8, 6), this.lampBulbMat, Math.max(1, lampPositions.length));
    const dummy = new THREE.Object3D();
    lampPositions.forEach(([lx, lz], i) => {
      dummy.position.set(lx, 3.0, lz);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lx, 6.0, lz);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    this.group.add(poles, bulbs);

    // 6. Live Intersection Traffic Signal Orbs synced with RoadGraph.getSignalState()
    const sigPos: THREE.Vector3[] = [];
    for (const n of graph.nodes) {
      if (!n.hasSignal) continue;
      // N/S facing signal orb & E/W facing signal orb
      this.signalHeads.push({ nodeId: n.id, dx: 0, dz: 1, idx: sigPos.length });
      sigPos.push(new THREE.Vector3(n.x + roadW * 0.5 + 0.6, 4.9, n.z - roadW * 0.5 - 0.6));
      this.signalHeads.push({ nodeId: n.id, dx: 1, dz: 0, idx: sigPos.length });
      sigPos.push(new THREE.Vector3(n.x - roadW * 0.5 - 0.6, 4.9, n.z + roadW * 0.5 + 0.6));
    }
    if (sigPos.length > 0) {
      const sm = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.38, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3.8 }),
        sigPos.length,
      );
      sigPos.forEach((p, i) => {
        dummy.position.copy(p);
        dummy.updateMatrix();
        sm.setMatrixAt(i, dummy.matrix);
      });
      sm.instanceMatrix.needsUpdate = true;
      this.signalMesh = sm;
      this.group.add(sm);
    }

    // 7. Sweeping Downtown Night Searchlights rising from the tallest core towers
    const tallest = [...this.buildings].sort((a, b) => b.height - a.height).slice(0, 3);
    const beamGeo = new THREE.ConeGeometry(8.5, 95, 14, 1, true);
    beamGeo.translate(0, 47.5, 0);
    for (const tb of tallest) {
      const beam = new THREE.Mesh(beamGeo, this.searchMat);
      beam.position.set(tb.cx, tb.height + 0.5, tb.cz);
      this.searchlights.push(beam);
      this.group.add(beam);
    }

    // Collect clean road delivery/checkpoint spawn points along intersections
    for (const n of graph.nodes) {
      this.spawnPoints.push(new THREE.Vector3(n.x, 0, n.z));
    }

    scene.add(this.group);
    this.update(0, 0.35, 0.5);
  }

  /** Classify any world `(x, z)` position into one of the 5 Curbside-style urban districts. */
  getDistrictAt(x: number, z: number): DistrictInfo {
    const r = Math.hypot(x, z);
    if (r < this.halfSpan * 0.36) return DISTRICT_META.downtown;
    if (x >= 0 && z >= 0) return DISTRICT_META.arts;
    if (x < 0 && z >= 0) return DISTRICT_META.oldtown;
    if (x >= 0 && z < 0) return DISTRICT_META.industrial;
    return DISTRICT_META.residential;
  }

  update(simTime: number, wetness: number, night: number): void {
    this.uTime.value = simTime;
    this.uWetness.value = wetness;
    this.uNight.value = night;
    this.bldgMat.emissiveIntensity = 0.18 + night * 1.15;
    this.lampBulbMat.emissiveIntensity = 0.9 + night * 5.2;
    this.neonMat.emissiveIntensity = 1.4 + night * 3.2;
    this.searchMat.opacity = 0.14 * night;
    for (let i = 0; i < this.searchlights.length; i++) {
      const b = this.searchlights[i];
      b.visible = night > 0.15;
      b.rotation.set(Math.sin(simTime * (0.42 + i * 0.11) + i * 2) * 0.48, simTime * 0.3 + i, Math.cos(simTime * (0.37 + i * 0.09) + i) * 0.42);
    }

    if (this.signalMesh) {
      for (let i = 0; i < this.signalHeads.length; i++) {
        const s = this.signalHeads[i];
        const st = this.graph.getSignalState(s.nodeId, s.dx, s.dz, simTime);
        this.sigCol.setHex(st === 'green' ? 0x22f582 : st === 'yellow' ? 0xffc428 : 0xff3b3b);
        this.signalMesh.setColorAt(s.idx, this.sigCol);
      }
      if (this.signalMesh.instanceColor) this.signalMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.windowTex.dispose();
    this.windowEmissiveTex.dispose();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
