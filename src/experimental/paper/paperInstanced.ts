/**
 * Instanced two-sided folding paper renderer (`three/webgpu` + `three/tsl`).
 *
 * Renders up to N sheets (`phone`: 32, `high`: 128) in **one single `InstancedMesh` draw call**
 * per pattern, with two distinct paper sides (`frontFacing`), persistent crease shading (`aCrease`),
 * continuous GPU morphing (`position` -> `aMidPos` -> `aFoldPos`), wind flutter, and zero shader
 * compiles during play.
 */

import * as THREE from 'three/webgpu';
import {
  attribute,
  clamp,
  cos,
  float,
  frontFacing,
  mix,
  positionGeometry,
  select,
  sin,
  smoothstep,
  texture,
  uniform,
  vec3,
} from 'three/tsl';
import {
  createPaperPattern,
  type FoldPattern,
  type PaperPatternId,
} from './foldSheet';

export type PaperTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export const PAPER_MAX_INSTANCES: Record<PaperTier, number> = {
  phone: 32,
  low: 48,
  medium: 64,
  high: 128,
  ultra: 256,
};

export interface InstancedPaperFieldOptions {
  pattern: PaperPatternId | FoldPattern;
  tier?: PaperTier;
  /** Override max instance count (capped by tier budget unless explicit). */
  capacity?: number;
  /** Wind sway strength (`0..2`, default `1`). */
  windStrength?: number;
  /** Cast shadows (default `false` on phone/low, `true` on medium+). */
  castShadow?: boolean;
}

export interface PaperInstanceState {
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  scale?: number;
  /** Fold progress `0` (flat) -> `1` (fully folded). */
  fold: number;
  /** Persistent crease memory `0..1` (kept even when unfolded!). */
  creaseMemory?: number;
  /** Unique wind phase offset. */
  phase?: number;
  /** Crumple amount `0..1` (trouble scrap -> smooth paper). */
  crumple?: number;
}

/** Generate a tactile subtle paper-fiber + notebook linework CanvasTexture shared by all instances. */
function makePaperGrainTexture(outerHex: string, patternId: PaperPatternId): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = outerHex;
  g.fillRect(0, 0, 256, 256);

  // Subtle fiber flecks so paper feels warm and handmade instead of plastic!
  for (let i = 0; i < 600; i++) {
    const x = (i * 173 + 29) % 256;
    const y = (i * 311 + 17) % 256;
    g.fillStyle = i % 3 === 0 ? 'rgba(92, 68, 48, 0.08)' : 'rgba(255, 255, 245, 0.14)';
    g.fillRect(x, y, 3, 1);
  }

  if (patternId === 'boat') {
    // Faint notebook rule lines evoke a child's folded school-page boat (zero words!).
    g.strokeStyle = 'rgba(104, 146, 184, 0.22)';
    g.lineWidth = 1.2;
    for (let y = 24; y < 256; y += 22) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
    }
    g.strokeStyle = 'rgba(214, 118, 108, 0.28)';
    g.beginPath(); g.moveTo(28, 0); g.lineTo(28, 256); g.stroke();
  } else if (patternId === 'fan') {
    // Gentle painted border band along fan ribs.
    g.fillStyle = 'rgba(214, 104, 72, 0.24)';
    g.fillRect(0, 0, 256, 30);
    g.fillStyle = 'rgba(255, 244, 198, 0.35)';
    g.fillRect(0, 30, 256, 8);
  } else if (patternId === 'popup_door') {
    // Subtle arched framing line on the pop-up doorway folio (no words!).
    g.strokeStyle = 'rgba(98, 80, 62, 0.28)';
    g.lineWidth = 4;
    g.strokeRect(18, 18, 220, 220);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Single-draw instanced paper field for one `FoldPattern`.
 * All instances share 1 `BufferGeometry`, 1 `CanvasTexture`, and 1 compiled TSL node material.
 */
export class InstancedPaperField {
  public readonly pattern: FoldPattern;
  public readonly tier: PaperTier;
  public readonly capacity: number;
  public readonly mesh: THREE.InstancedMesh;
  public readonly material: THREE.MeshLambertNodeMaterial | THREE.MeshStandardNodeMaterial;
  public readonly paperTexture: THREE.CanvasTexture;

  private readonly instArray: Float32Array;
  private readonly instInterleaved: THREE.InstancedInterleavedBuffer;
  private readonly uTime = uniform(0);
  private readonly uWind = uniform(1.0);
  private readonly tmpObj = new THREE.Object3D();
  private elapsed = 0;
  private activeCount = 0;
  private disposed = false;

  constructor(opts: InstancedPaperFieldOptions) {
    this.pattern = typeof opts.pattern === 'string' ? createPaperPattern(opts.pattern) : opts.pattern;
    this.tier = opts.tier ?? 'phone';
    this.capacity = Math.max(1, Math.min(opts.capacity ?? PAPER_MAX_INSTANCES[this.tier], PAPER_MAX_INSTANCES[this.tier]));
    this.uWind.value = opts.windStrength ?? 1.0;

    const p = this.pattern;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p.flatPositions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2));
    // Pack midPos(3) + crease(1) + foldPos(3) + windMask(1) into ONE interleaved vertex buffer
    // so total GPU vertex buffer slots stay at 5 (well under WebGPU's 8-buffer hardware limit!).
    const staticPacked = new Float32Array(p.vertexCount * 8);
    for (let i = 0; i < p.vertexCount; i++) {
      const s = i * 8;
      const v3 = i * 3;
      staticPacked[s] = p.midPositions[v3];
      staticPacked[s + 1] = p.midPositions[v3 + 1];
      staticPacked[s + 2] = p.midPositions[v3 + 2];
      staticPacked[s + 3] = p.creases[i];
      staticPacked[s + 4] = p.foldedPositions[v3];
      staticPacked[s + 5] = p.foldedPositions[v3 + 1];
      staticPacked[s + 6] = p.foldedPositions[v3 + 2];
      staticPacked[s + 7] = p.windMask[i];
    }
    const staticBuf = new THREE.InterleavedBuffer(staticPacked, 8);
    geo.setAttribute('aMidCrease', new THREE.InterleavedBufferAttribute(staticBuf, 4, 0));
    geo.setAttribute('aFoldWind', new THREE.InterleavedBufferAttribute(staticBuf, 4, 4));
    geo.setIndex(new THREE.BufferAttribute(p.indices, 1));
    geo.computeVertexNormals();

    // Pack per-instance state(4) + posScale(4) + rot(4) into ONE instanced interleaved buffer (1 GPU slot!).
    this.instArray = new Float32Array(this.capacity * 12);
    this.instInterleaved = new THREE.InstancedInterleavedBuffer(this.instArray, 12).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPaperState', new THREE.InterleavedBufferAttribute(this.instInterleaved, 4, 0));
    geo.setAttribute('aInstPos', new THREE.InterleavedBufferAttribute(this.instInterleaved, 4, 4));
    geo.setAttribute('aInstRot', new THREE.InterleavedBufferAttribute(this.instInterleaved, 4, 8));

    this.paperTexture = makePaperGrainTexture(p.outerColor, p.id);

    const uTime = this.uTime;
    const uWind = this.uWind;
    const aMidCrease = attribute('aMidCrease', 'vec4');
    const aFoldWind = attribute('aFoldWind', 'vec4');
    const aMid = aMidCrease.xyz;
    const aCrease = aMidCrease.w;
    const aFold = aFoldWind.xyz;
    const aWindMask = aFoldWind.w;
    const aState = attribute('aPaperState', 'vec4');
    const aInstPos = attribute('aInstPos', 'vec4'); // (x, y, z, scale)
    const aInstRot = attribute('aInstRot', 'vec4'); // (rx, ry, rz, 0)

    const fold = clamp(aState.x, 0.0, 1.0);
    const creaseMem = clamp(aState.y, 0.0, 1.0);
    const phase = aState.z;
    const crumple = clamp(aState.w, 0.0, 1.0);

    // Piecewise smooth fold morph matching `evaluateFoldPositions`: flat -> mid -> folded!
    const tLow = smoothstep(float(0.0), float(0.5), fold);
    const tHigh = smoothstep(float(0.5), float(1.0), fold);
    const pLow = mix(positionGeometry, aMid, tLow);
    const morphed = mix(pLow, aFold, tHigh);

    // Continuous organic crumple ripple when paper starts as an upset trouble scrap.
    const crWave = vec3(
      sin(positionGeometry.x.mul(14.0).add(positionGeometry.z.mul(9.0))).mul(0.07),
      float(0.12).add(sin(positionGeometry.x.mul(11.0).sub(positionGeometry.z.mul(13.0))).mul(0.08)),
      sin(positionGeometry.z.mul(16.0).add(positionGeometry.x.mul(7.0))).mul(0.07),
    );
    const crumpled = mix(morphed, morphed.mul(0.58).add(crWave), crumple);

    // Wind flutter weighted by `aWindMask` (keel stays quiet, wings/sails/fan ribs ripple!).
    const gust = sin(uTime.mul(3.1).add(phase).add(morphed.x.mul(4.5)).add(morphed.z.mul(3.2)))
      .mul(0.032)
      .mul(aWindMask)
      .mul(uWind);
    const lift = sin(uTime.mul(4.6).add(phase.mul(1.7)).add(morphed.x.mul(6.0)))
      .mul(0.022)
      .mul(aWindMask)
      .mul(uWind);
    const localScaled = crumpled.add(vec3(gust.mul(0.35), lift, gust)).mul(aInstPos.w);

    // Apply per-instance Euler XYZ rotation + translation explicitly (portable WebGPU + WebGL 2).
    const cx = cos(aInstRot.x), sx = sin(aInstRot.x);
    const cy = cos(aInstRot.y), sy = sin(aInstRot.y);
    const cz = cos(aInstRot.z), sz = sin(aInstRot.z);
    // Rotate Z
    const zx = localScaled.x.mul(cz).sub(localScaled.y.mul(sz));
    const zy = localScaled.x.mul(sz).add(localScaled.y.mul(cz));
    const zz = localScaled.z;
    // Rotate X
    const xx = zx;
    const xy = zy.mul(cx).sub(zz.mul(sx));
    const xz = zy.mul(sx).add(zz.mul(cx));
    // Rotate Y
    const yx = xx.mul(cy).add(xz.mul(sy));
    const yy = xy;
    const yz = xz.mul(cy).sub(xx.mul(sy));
    const finalPos = vec3(yx.add(aInstPos.x), yy.add(aInstPos.y), yz.add(aInstPos.z));

    // Two distinct paper sides (outer fiber/notebook sheet vs inner colored face) + persistent crease ridge/valley!
    const innerC = new THREE.Color(p.innerColor);
    const creaseC = new THREE.Color(p.creaseColor);
    const outerCol = texture(this.paperTexture).rgb;
    const innerCol = vec3(innerC.r, innerC.g, innerC.b);
    const creaseCol = vec3(creaseC.r, creaseC.g, creaseC.b);
    const baseSide = select(frontFacing, outerCol, innerCol);
    const creaseAmt = clamp(aCrease.mul(creaseMem.max(fold)).mul(0.52), 0.0, 0.56);
    const shadedPaper = mix(baseSide, creaseCol, creaseAmt);

    const cheap = this.tier === 'phone' || this.tier === 'low';
    if (cheap) {
      const mat = new THREE.MeshLambertNodeMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      mat.positionNode = finalPos;
      mat.colorNode = shadedPaper;
      this.material = mat;
    } else {
      const mat = new THREE.MeshStandardNodeMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      mat.positionNode = finalPos;
      mat.colorNode = shadedPaper;
      // Gentle matte paper grain tint through light emissive paper-glow bounce on desktop.
      mat.emissiveNode = mix(vec3(0.02, 0.018, 0.015), vec3(0.08, 0.072, 0.058), fold.mul(aCrease));
      this.material = mat;
    }
    this.material.name = `paper-instanced-${p.id}`;

    this.mesh = new THREE.InstancedMesh(geo, this.material, this.capacity);
    this.mesh.name = `paper-field-${p.id}`;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = opts.castShadow ?? !cheap;
    this.mesh.receiveShadow = true;
  }

  /** Set active instance count and update transforms + fold states in-place (zero allocations). */
  setInstance(index: number, state: PaperInstanceState): void {
    if (index < 0 || index >= this.capacity) return;
    const rx = state.rx ?? 0;
    const ry = state.ry ?? 0;
    const rz = state.rz ?? 0;
    const sc = state.scale ?? 1;

    this.tmpObj.position.set(state.x, state.y, state.z);
    this.tmpObj.rotation.set(rx, ry, rz);
    this.tmpObj.scale.setScalar(sc);
    this.tmpObj.updateMatrix();
    this.mesh.setMatrixAt(index, this.tmpObj.matrix);

    const o = index * 12;
    this.instArray[o] = state.fold;
    this.instArray[o + 1] = state.creaseMemory ?? Math.max(this.instArray[o + 1], state.fold);
    this.instArray[o + 2] = state.phase ?? index * 1.37;
    this.instArray[o + 3] = state.crumple ?? 0;

    this.instArray[o + 4] = state.x;
    this.instArray[o + 5] = state.y;
    this.instArray[o + 6] = state.z;
    this.instArray[o + 7] = sc;

    this.instArray[o + 8] = rx;
    this.instArray[o + 9] = ry;
    this.instArray[o + 10] = rz;
    this.instArray[o + 11] = 0;
  }

  /** Commit all modified instance matrices/states up to `count` and draw in ONE draw call. */
  commit(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.capacity, Math.floor(count)));
    this.mesh.count = this.activeCount;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.instInterleaved.needsUpdate = true;
  }

  setWind(strength: number): void {
    this.uWind.value = Math.max(0, Math.min(2.5, strength));
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.elapsed += Math.min(Math.max(dt, 0), 0.1);
    this.uTime.value = this.elapsed;
  }

  /** Compile material once during loading so nothing compiles during play. */
  async warmUp(renderer: THREE.WebGPURenderer, camera: THREE.Camera): Promise<void> {
    if (this.disposed) return;
    const prev = this.mesh.count;
    if (prev === 0) {
      this.setInstance(0, { x: 0, y: -100, z: 0, scale: 1e-4, fold: 0 });
      this.commit(1);
    }
    try {
      await renderer.compileAsync(this.mesh.parent ?? this.mesh, camera);
    } finally {
      if (prev === 0) this.commit(0);
    }
  }

  stats(): { pattern: PaperPatternId; active: number; capacity: number; draws: number; totalTris: number } {
    return {
      pattern: this.pattern.id,
      active: this.activeCount,
      capacity: this.capacity,
      draws: this.activeCount > 0 ? 1 : 0,
      totalTris: this.activeCount * this.pattern.triCount,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.paperTexture.dispose();
  }
}
