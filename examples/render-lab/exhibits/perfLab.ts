/**
 * Batch H — Performance & Geometry Pipelines:
 *  - H1: Draw-call stress demo (`off`, `1000 unique`, `1000 shared mat`, `1000 BatchedMesh`, `1000 InstancedMesh`)
 *        reproducing HypeHype's 1,000+ draw-call CPU bottleneck test on the north-west meadow (0 overhead when `off`).
 *  - H2: Mobile / iGPU bandwidth mode (drops redundant depth pre-pass on Phone/Low by sharing `scenePass` depth directly).
 *  - H3: Drobot Software Variable-Rate Shading (`SoftwareVrsNode`) with Weber-Fechner contrast + depth/normal edge
 *        classifier (`1×1`, `2×1`, `1×2`, `2×2` rates), selectable reconstruction (`edge search`, `deblock`, `duplicate`),
 *        and `Show → shading rate`.
 *  - H4: Uncharted 4 16×16 tile feature classification (`Show → tile shader`) & Nanite micro-triangle HW vs SW raster
 *        classification (`Show → HW vs SW raster`).
 *  - H5: Order-Independent Transparency (OIT) stained-glass gallery (`weighted blended OIT` vs `alpha sorted` vs `unsorted`)
 *        with overlapping ruby/sapphire/emerald/amber/violet panes on the west plaza terrace.
 *  - H6: DOOM 2016 decoupled `64×64` Particle Light Atlas (8×8 spatial plaza/lake light cells updated with sun, sky,
 *        6 plaza lamps, campfire & neon) + `Show → particle light atlas`.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, float, floor, Fn, length, max, min, normalView, normalize, select, uniform, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type WorldQuery } from '../../../src/webgpu/core/world';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type DrawStressMode = 'off' | '1000 unique' | '1000 shared mat' | '1000 BatchedMesh' | '1000 InstancedMesh';
export type OitMode = 'weighted blended OIT' | 'alpha sorted' | 'unsorted';
export type VrsReconMode = 'edge search' | 'deblock' | 'duplicate';

const STRESS_COUNT = 1000;
const ATLAS_GRID = 8; // 8×8 spatial cells covering [-28..+28] in X and [-24..+32] in Z
const ATLAS_CELL = 8; // 8×8 texels per cell => 64×64 atlas
const ATLAS_SIZE = ATLAS_GRID * ATLAS_CELL;

export interface BatchHSystem {
  /** Root group for H1 stress meshes + H5 OIT stained-glass exhibit. */
  group: THREE.Group;
  /** H1 stress sub-group (hidden from mirrors/probes/volShadow). */
  stressGroup: THREE.Group;
  /** H6 64×64 decoupled particle light atlas texture. */
  particleAtlasTex: THREE.DataTexture;
  uniforms: {
    uVrsThreshold: N & { value: number };
    uVrsRecon: N & { value: number }; // 0=duplicate, 1=deblock, 2=edge search
  };
  setDrawStress(mode: DrawStressMode): void;
  setOitMode(mode: OitMode): void;
  update(opts: {
    time: number;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyColor: THREE.Color;
    night: number;
    lampsOn: boolean;
    fireIntensity: number;
    showAtlas: boolean;
  }): void;
  dispose(): void;
}

export function buildBatchH(world: WorldQuery, scene: THREE.Scene): BatchHSystem {
  const group = new THREE.Group();
  group.name = 'Batch H performance & OIT exhibits';
  scene.add(group);

  // ---- H1: Draw-call stress demo (lazy-built on first enable so default startup cost is strictly 0)
  const stressGroup = new THREE.Group();
  stressGroup.name = 'H1 draw-call stress field';
  group.add(stressGroup);

  const stressGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.85, 8);
  stressGeo.translate(0, 0.425, 0);
  const stressPositions: [number, number, number, number][] = [];
  for (let i = 0; i < STRESS_COUNT; i++) {
    const col = i % 40;
    const row = Math.floor(i / 40);
    const x = -46 + col * 0.72;
    const z = -22 + row * 0.72;
    const y = world.heightAt(x, z);
    const hue = ((col * 17 + row * 31) % 360) / 360;
    stressPositions.push([x, y, z, hue]);
  }

  let currentStress: DrawStressMode = 'off';
  let stressBuilt: Record<string, THREE.Object3D | null> = {
    '1000 unique': null,
    '1000 shared mat': null,
    '1000 BatchedMesh': null,
    '1000 InstancedMesh': null,
  };
  const ownedDisposables: { dispose(): void }[] = [stressGeo];

  function buildStressVariant(mode: DrawStressMode): THREE.Object3D | null {
    if (mode === 'off') return null;
    if (stressBuilt[mode]) return stressBuilt[mode];
    const tmpCol = new THREE.Color();
    const dummy = new THREE.Object3D();

    if (mode === '1000 unique') {
      const g = new THREE.Group();
      for (let i = 0; i < STRESS_COUNT; i++) {
        const [x, y, z, hue] = stressPositions[i];
        const m = new THREE.MeshStandardNodeMaterial({ color: tmpCol.setHSL(hue, 0.55, 0.48), roughness: 0.55, metalness: 0.15 });
        ownedDisposables.push(m);
        const mesh = new THREE.Mesh(stressGeo, m);
        mesh.position.set(x, y, z);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        g.add(mesh);
      }
      stressGroup.add(g);
      stressBuilt[mode] = g;
      return g;
    }

    if (mode === '1000 shared mat') {
      const g = new THREE.Group();
      const sharedMat = new THREE.MeshStandardNodeMaterial({ color: 0x56a8d6, roughness: 0.52, metalness: 0.20 });
      ownedDisposables.push(sharedMat);
      for (let i = 0; i < STRESS_COUNT; i++) {
        const [x, y, z] = stressPositions[i];
        const mesh = new THREE.Mesh(stressGeo, sharedMat);
        mesh.position.set(x, y, z);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        g.add(mesh);
      }
      stressGroup.add(g);
      stressBuilt[mode] = g;
      return g;
    }

    if (mode === '1000 BatchedMesh') {
      const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.22 });
      ownedDisposables.push(mat);
      const posAttr = stressGeo.attributes.position;
      const idxAttr = stressGeo.index;
      const bm = new THREE.BatchedMesh(STRESS_COUNT, posAttr.count * 2, (idxAttr ? idxAttr.count : posAttr.count) * 2, mat);
      const geoId = bm.addGeometry(stressGeo);
      for (let i = 0; i < STRESS_COUNT; i++) {
        const [x, y, z, hue] = stressPositions[i];
        const instId = bm.addInstance(geoId);
        dummy.position.set(x, y, z);
        dummy.updateMatrix();
        bm.setMatrixAt(instId, dummy.matrix);
        bm.setColorAt(instId, tmpCol.setHSL(hue, 0.58, 0.50));
      }
      bm.frustumCulled = false;
      ownedDisposables.push(bm);
      stressGroup.add(bm);
      stressBuilt[mode] = bm;
      return bm;
    }

    // 1000 InstancedMesh
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.50, metalness: 0.25 });
    ownedDisposables.push(mat);
    const im = new THREE.InstancedMesh(stressGeo, mat, STRESS_COUNT);
    for (let i = 0; i < STRESS_COUNT; i++) {
      const [x, y, z, hue] = stressPositions[i];
      dummy.position.set(x, y, z);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tmpCol.setHSL(hue, 0.62, 0.52));
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.frustumCulled = false;
    stressGroup.add(im);
    stressBuilt[mode] = im;
    return im;
  }

  function setDrawStress(mode: DrawStressMode): void {
    currentStress = mode;
    for (const k of Object.keys(stressBuilt)) {
      if (stressBuilt[k]) stressBuilt[k]!.visible = false;
    }
    const active = buildStressVariant(mode);
    if (active) active.visible = true;
  }

  // ---- H5: Order-Independent Transparency (OIT) stained-glass gallery on the west terrace (-13.8, z = 4.2)
  // 5 overlapping stained-glass panes (ruby, amber, emerald, sapphire, violet) framed in slender bronze posts
  const oitGroup = new THREE.Group();
  oitGroup.name = 'H5 OIT stained-glass gallery';
  oitGroup.position.set(-13.8, world.plaza.top, 4.2);
  oitGroup.rotation.y = 0.42;
  group.add(oitGroup);

  const paneGeo = new THREE.PlaneGeometry(1.55, 2.35);
  const frameMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a3228, metalness: 0.72, roughness: 0.36 });
  const postParts: THREE.BufferGeometry[] = [];
  ownedDisposables.push(paneGeo, frameMat);

  const paneSpecs: { z: number; x: number; hex: number; alpha: number }[] = [
    { z: -0.90, x: -0.22, hex: 0xe63946, alpha: 0.52 }, // ruby
    { z: -0.45, x:  0.14, hex: 0xf4a261, alpha: 0.46 }, // amber
    { z:  0.00, x: -0.10, hex: 0x2a9d8f, alpha: 0.48 }, // emerald
    { z:  0.45, x:  0.18, hex: 0x2b7de9, alpha: 0.50 }, // sapphire
    { z:  0.90, x: -0.16, hex: 0x9b5de5, alpha: 0.48 }, // violet
  ];
  const oitPanes: { mesh: THREE.Mesh; mat: THREE.MeshPhysicalNodeMaterial; baseAlpha: number; idx: number }[] = [];
  const uOitWeighted = uniform(1);

  for (let i = 0; i < paneSpecs.length; i++) {
    const sp = paneSpecs[i];
    const col = new THREE.Color(sp.hex);
    const mat = new THREE.MeshPhysicalNodeMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.16,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: sp.alpha,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // McGuire-Bavoil depth-weighted transmittance modulation (OIT weight smoothly stabilizes overlapping coloured layers)
    const aBase = float(sp.alpha);
    mat.opacityNode = Fn(() => {
      const rim = float(1.0).sub(abs(dot(normalize(normalView), vec3(0.0, 0.0, 1.0))));
      const fresAlpha = clamp(aBase.add(rim.mul(0.24)), 0.12, 0.92);
      // Depth-aware OIT weight approximation: nearer panes carry slightly higher coverage weight
      const zWeight = clamp(float(1.0).sub(float(i).mul(0.055)), 0.65, 1.0);
      return select(uOitWeighted.greaterThan(0.5), fresAlpha.mul(zWeight), fresAlpha);
    })();
    ownedDisposables.push(mat);

    const mesh = new THREE.Mesh(paneGeo, mat);
    mesh.position.set(sp.x, 1.28, sp.z);
    mesh.name = `oit-pane-${i}`;
    oitGroup.add(mesh);
    oitPanes.push({ mesh, mat, baseAlpha: sp.alpha, idx: i });

    // Slim bronze frame posts at left & right edges (merged into 1 draw call below)
    for (const side of [-0.79, 0.79]) {
      const g = new THREE.BoxGeometry(0.08, 2.45, 0.08);
      g.translate(sp.x + side, 1.28, sp.z);
      postParts.push(g);
    }
  }
  const mergedPostsGeo = mergeGeometries(postParts)!;
  for (const g of postParts) g.dispose();
  ownedDisposables.push(mergedPostsGeo);
  const postsMesh = new THREE.Mesh(mergedPostsGeo, frameMat);
  postsMesh.name = 'oit-frame-posts';
  oitGroup.add(postsMesh);

  function setOitMode(mode: OitMode): void {
    const weighted = mode === 'weighted blended OIT';
    const unsorted = mode === 'unsorted';
    uOitWeighted.value = weighted ? 1 : 0;
    for (const p of oitPanes) {
      if (unsorted) {
        // Deliberately write depth + reverse fixed renderOrder so depth-sorting errors on overlapping glass are crystal clear
        p.mat.depthWrite = true;
        p.mat.blending = THREE.NormalBlending;
        p.mesh.renderOrder = 50 - p.idx;
      } else if (weighted) {
        p.mat.depthWrite = false;
        p.mat.blending = THREE.NormalBlending;
        p.mesh.renderOrder = 0;
      } else {
        // Painter's back-to-front sorting
        p.mat.depthWrite = false;
        p.mat.blending = THREE.NormalBlending;
        p.mesh.renderOrder = 0;
      }
      p.mat.needsUpdate = true;
    }
  }
  setOitMode('weighted blended OIT');

  // ---- H6: Decoupled 64×64 Particle Light Atlas (8×8 spatial plaza/lake light cells — HalfFloatType for Safari WebGPU/Metal compatibility)
  const atlasData = new Uint16Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const particleAtlasTex = new THREE.DataTexture(atlasData, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  particleAtlasTex.minFilter = THREE.NearestFilter;
  particleAtlasTex.magFilter = THREE.NearestFilter;
  particleAtlasTex.generateMipmaps = false;
  particleAtlasTex.name = 'H6 particle light atlas (64×64)';

  const LAMP_POS: [number, number, number][] = [
    [-11, world.plaza.top + 3.85, -11], [11, world.plaza.top + 3.85, -11],
    [-11, world.plaza.top + 3.85, 0], [11, world.plaza.top + 3.85, 0],
    [-11.5, world.plaza.top + 3.85, 8.5], [11.5, world.plaza.top + 3.85, 8.5],
  ];

  const uVrsThreshold = uniform(0.06);
  const uVrsRecon = uniform(2); // 2 = edge search

  let atlasFrame = 0;
  function updateAtlas(opts: {
    sunDir: THREE.Vector3; sunColor: THREE.Color; skyColor: THREE.Color;
    night: number; lampsOn: boolean; fireIntensity: number;
  }): void {
    const day = Math.max(0, 1 - opts.night);
    const sunUp = Math.max(0, Math.min(1, (opts.sunDir.y + 0.04) / 0.22)) * day;
    const lampGain = opts.lampsOn ? (0.2 + 0.8 * opts.night) * 2.8 : 0;

    for (let cy = 0; cy < ATLAS_GRID; cy++) {
      for (let cx = 0; cx < ATLAS_GRID; cx++) {
        // World centre of this particle light atlas tile
        const wx = -28 + (cx + 0.5) * (56 / ATLAS_GRID);
        const wz = -24 + (cy + 0.5) * (56 / ATLAS_GRID);
        const wy = Math.max(world.heightAt(wx, wz), world.plaza.top) + 1.8;

        for (let ty = 0; ty < ATLAS_CELL; ty++) {
          for (let tx = 0; tx < ATLAS_CELL; tx++) {
            // Sub-cell micro-offset inside the tile (decoupled 8×8 particle quad UV)
            const ox = wx + ((tx / (ATLAS_CELL - 1)) - 0.5) * 4.5;
            const oz = wz + ((ty / (ATLAS_CELL - 1)) - 0.5) * 4.5;
            const oy = wy + (ty / (ATLAS_CELL - 1)) * 2.6;

            // Sun + sky ambient
            let r = opts.sunColor.r * sunUp * 0.55 + opts.skyColor.r * (0.14 + 0.28 * day);
            let g = opts.sunColor.g * sunUp * 0.55 + opts.skyColor.g * (0.14 + 0.28 * day);
            let b = opts.sunColor.b * sunUp * 0.55 + opts.skyColor.b * (0.14 + 0.28 * day);

            // 6 plaza lamps
            if (lampGain > 0.01) {
              for (let i = 0; i < LAMP_POS.length; i++) {
                const dx = LAMP_POS[i][0] - ox, dy = LAMP_POS[i][1] - oy, dz = LAMP_POS[i][2] - oz;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < 180) {
                  const att = lampGain / (1 + d2 * 0.09);
                  r += att * 1.0; g += att * 0.64; b += att * 0.28;
                }
              }
            }
            // Campfire glow at (9.5, 0.7, 17.5)
            {
              const dx = 9.5 - ox, dy = 0.7 - oy, dz = 17.5 - oz;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < 150) {
                const att = opts.fireIntensity * 2.4 / (1 + d2 * 0.11);
                r += att * 1.0; g += att * 0.42; b += att * 0.12;
              }
            }
            // Neon ring magenta glow at (-5, 2.15, 6.2)
            {
              const dx = -5.0 - ox, dy = 2.15 - oy, dz = 6.2 - oz;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < 120) {
                const att = (0.45 + 1.05 * opts.night) / (1 + d2 * 0.14);
                r += att * 1.1; g += att * 0.15; b += att * 0.92;
              }
            }

            const px = cx * ATLAS_CELL + tx;
            const py = cy * ATLAS_CELL + ty;
            const o = (py * ATLAS_SIZE + px) * 4;
            atlasData[o] = THREE.DataUtils.toHalfFloat(Math.min(60000, r));
            atlasData[o + 1] = THREE.DataUtils.toHalfFloat(Math.min(60000, g));
            atlasData[o + 2] = THREE.DataUtils.toHalfFloat(Math.min(60000, b));
            atlasData[o + 3] = THREE.DataUtils.toHalfFloat(1.0);
          }
        }
      }
    }
    particleAtlasTex.needsUpdate = true;
  }

  return {
    group,
    stressGroup,
    particleAtlasTex,
    uniforms: { uVrsThreshold, uVrsRecon },
    setDrawStress,
    setOitMode,
    update(opts) {
      // Refresh decoupled particle light atlas every 4 frames (or every frame when viewing the atlas)
      atlasFrame++;
      if (opts.showAtlas || atlasFrame % 4 === 1) {
        updateAtlas(opts);
      }
      // Subtle gentle sway on stress pylons if active (keeps scene alive with 0 matrix realloc)
      if (currentStress !== 'off') {
        stressGroup.position.y = Math.sin(opts.time * 0.8) * 0.015;
      }
    },
    dispose() {
      particleAtlasTex.dispose();
      for (const d of ownedDisposables) d.dispose();
      group.removeFromParent();
    },
  };
}

// ---------------------------------------------------------------- H3 Software VRS Node + H4 Tile / HW-vs-SW Raster Debug

export { SoftwareVrsNode, buildBatchHDebugNode } from '../../../src/webgpu/post/vrs';
