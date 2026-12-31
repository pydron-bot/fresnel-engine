/**
 * Living Drawings runtime (`three/webgpu` + `three/tsl`).
 *
 * Pre-allocates fixed vertex/index buffers, a single shared crayon atlas `CanvasTexture`, and
 * exactly two compiled node materials (`fillMat` + `inkMat`) for the entire pool. Zero heap
 * allocations per frame, zero runtime shader recompiles, WebGPU + WebGL 2 safe, with a cheap
 * phone budget (at most 4 bodies and 6,000 triangles total, counting ink shells).
 */

import * as THREE from 'three/webgpu';
import {
  attribute,
  clamp,
  dot,
  float,
  floor,
  normalize,
  positionLocal,
  positionView,
  normalView,
  sin,
  uniform,
  vec3,
} from 'three/tsl';
import {
  DRAWING_BUDGETS,
  allocateInflatedBuffers,
  buildInflatedGeometry,
  type DrawingTier,
  type DrawingTierBudget,
  type InflatedMeshBuffers,
} from './inflatedMesh';
import {
  recognizeDrawing,
  type CleanStrokeOptions,
  type DrawingPreset,
  type DrawingShapeKind,
  type RecognizedDrawing,
  type StrokeInput,
} from './strokeShapes';

export interface SpawnDrawingOptions extends CleanStrokeOptions {
  /** Base crayon/paper fill color (`#rrggbb` or CSS color). */
  fillColor?: string;
  /** Hand-drawn outer/inner ink color. */
  inkColor?: string;
  /** Subtle secondary crayon wash/stripe accent. */
  accentColor?: string;
  /** Half depth / tube radius multiplier in local units. */
  thickness?: number;
  /** World-space position where the drawing stands (bottom sits at `y`). */
  position?: readonly [number, number, number];
  /** World-space uniform scale (default `1.0`). */
  scale?: number;
  /** Facing angle around Y in radians. */
  yaw?: number;
  /** Hop speed multiplier (`0` disables hopping, default `1`). */
  hopSpeed?: number;
  /** Hop peak height in world units (default `0.18`). */
  hopHeight?: number;
  /** Optional explicit slot index (`0..maxBodies-1`); otherwise picks free or oldest slot. */
  slot?: number;
}

export interface LivingDrawingStats {
  tier: DrawingTier;
  activeBodies: number;
  maxBodies: number;
  totalTris: number;
  maxTotalTris: number;
  fillTris: number;
  inkTris: number;
  materialsCompiled: number;
}

interface DrawingSlot {
  index: number;
  active: boolean;
  age: number;
  seed: number;
  kind: DrawingShapeKind;
  recognized: RecognizedDrawing | null;
  buffers: InflatedMeshBuffers;
  group: THREE.Group;
  fillMesh: THREE.Mesh;
  inkMesh: THREE.Mesh;
  fillGeo: THREE.BufferGeometry;
  inkGeo: THREE.BufferGeometry;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseScale: number;
  yaw: number;
  hopSpeed: number;
  hopHeight: number;
  birthTime: number;
  uvRect: [number, number, number, number];
}

export interface LivingDrawingPoolOptions {
  tier?: DrawingTier;
  /** Ink shell thickness in local normalized units (default `0.022`). */
  inkWidth?: number;
  /** Subtle 6 fps stop-motion paper boil amount (`0..1`, default `0.35`). */
  boilStrength?: number;
  /** Soft crayon surface wobble amplitude keeping silhouette intact (`0..1`, default `0.5`). */
  wobbleStrength?: number;
  /** Cast shadows on medium/high/ultra tiers (default `true` on medium+, `false` on phone/low). */
  castShadow?: boolean;
  /** Global warm charcoal ink color used by the BackSide shell. */
  inkColor?: string;
}

/** Paint a single drawing slot's crayon fill, paper tooth, crooked edge, and inner strokes onto the shared atlas. */
export function drawBodyToAtlasCanvas(
  ctx: CanvasRenderingContext2D,
  tileX: number,
  tileY: number,
  tileSize: number,
  drawing: RecognizedDrawing,
  fillColor: string,
  inkColor: string,
  accentColor: string,
  seed: number,
): void {
  const b = drawing.bounds;
  const pad = tileSize * 0.04;
  const inner = tileSize - pad * 2;
  const mapX = (lx: number) => tileX + pad + ((lx - b.minX) / Math.max(b.width, 1e-5)) * inner;
  const mapY = (ly: number) => tileY + pad + (1 - (ly - b.minY) / Math.max(b.height, 1e-5)) * inner;

  ctx.save();
  ctx.beginPath();
  ctx.rect(tileX, tileY, tileSize, tileSize);
  ctx.clip();

  // Warm paper base tinted by crayon fill so seams & back faces never show cold grey.
  ctx.fillStyle = fillColor;
  ctx.fillRect(tileX, tileY, tileSize, tileSize);

  // Subtle top-to-bottom sunlit watercolor wash + soft warm cheek glow accent.
  const grad = ctx.createLinearGradient(tileX, tileY, tileX, tileY + tileSize);
  grad.addColorStop(0, 'rgba(255, 250, 236, 0.28)');
  grad.addColorStop(0.55, 'rgba(255, 248, 230, 0.0)');
  grad.addColorStop(1, 'rgba(65, 42, 34, 0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(tileX, tileY, tileSize, tileSize);

  // Diagonal wax-crayon scribble tooth (deterministic pseudo-random).
  let s = ((Math.floor(seed * 9973) + 137) >>> 0) || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  ctx.strokeStyle = accentColor;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, tileSize * 0.016);
  ctx.globalAlpha = 0.22;
  const streakCount = Math.min(48, Math.floor(tileSize * 0.22));
  for (let i = 0; i < streakCount; i++) {
    const x0 = tileX + rand() * tileSize;
    const y0 = tileY + rand() * tileSize;
    const len = tileSize * (0.08 + rand() * 0.16);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + len * 0.85, y0 - len * 0.45);
    ctx.stroke();
  }

  // Light paper grain stipple.
  ctx.fillStyle = 'rgba(255,252,240,0.14)';
  ctx.globalAlpha = 1;
  const specks = Math.min(90, Math.floor(tileSize * 0.45));
  for (let i = 0; i < specks; i++) {
    ctx.fillRect(
      tileX + rand() * tileSize,
      tileY + rand() * tileSize,
      1.5,
      1.5,
    );
  }

  // For closed drawings, draw a slightly wobbly crayon rim right along the silhouette edge
  // so close-up views carry the exact pencil/ink outline even on the flat front face.
  if (drawing.closed && drawing.pointCount >= 3) {
    ctx.beginPath();
    for (let i = 0; i < drawing.pointCount; i++) {
      const px = mapX(drawing.points[i * 2]);
      const py = mapY(drawing.points[i * 2 + 1]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.55;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, tileSize * 0.032);
    ctx.stroke();
  } else {
    // Open crayon wand/bolt gets cheerful diagonal candy/lightning stripes along its shaft.
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = Math.max(2.5, tileSize * 0.045);
    for (let i = 0; i < 6; i++) {
      const sx = tileX + (i + 0.35) * (tileSize / 6);
      ctx.beginPath();
      ctx.moveTo(sx, tileY + tileSize * 0.15);
      ctx.lineTo(sx - tileSize * 0.08, tileY + tileSize * 0.85);
      ctx.stroke();
    }
  }

  // Paint the child's exact inner strokes (eyes, whiskers, triangle nose, mouth, stripes).
  ctx.globalAlpha = 0.94;
  ctx.strokeStyle = inkColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const st of drawing.innerStrokes) {
    if (st.count === 1) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(mapX(st.points[0]), mapY(st.points[1]), Math.max(2, tileSize * 0.024), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.lineWidth = Math.max(1.8, tileSize * 0.026);
    ctx.beginPath();
    for (let i = 0; i < st.count; i++) {
      const px = mapX(st.points[i * 2]);
      const py = mapY(st.points[i * 2 + 1]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Subtle rosy crayon cheek dots for the crooked cat.
  if (drawing.innerStrokes.length >= 6 && drawing.closed) {
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = 0.34;
    const r = Math.max(3, tileSize * 0.048);
    ctx.beginPath();
    ctx.arc(mapX(-0.20), mapY(-0.04), r, 0, Math.PI * 2);
    ctx.arc(mapX(0.20), mapY(-0.04), r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Pooled living drawings manager. Pre-allocates fixed geometry buffers, one shared atlas texture,
 * and two compiled TSL node materials so spawning, replacing, and animating never trigger GC or
 * shader recompiles during play.
 */
export class LivingDrawingPool {
  public readonly tier: DrawingTier;
  public readonly budget: DrawingTierBudget;
  public readonly group: THREE.Group;
  public readonly fillMaterial: THREE.MeshLambertNodeMaterial | THREE.MeshStandardNodeMaterial;
  public readonly inkMaterial: THREE.MeshBasicNodeMaterial;
  public readonly atlasTexture: THREE.CanvasTexture;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly slots: DrawingSlot[] = [];
  private readonly uTime = uniform(0);
  private readonly uWobble = uniform(0.5);
  private readonly uInkWidth = uniform(0.024);
  private readonly uBoil = uniform(0.35);
  private elapsed = 0;
  private spawnCounter = 0;
  private disposed = false;

  constructor(opts: LivingDrawingPoolOptions = {}) {
    this.tier = opts.tier ?? 'phone';
    this.budget = DRAWING_BUDGETS[this.tier];
    this.uWobble.value = opts.wobbleStrength ?? 0.5;
    this.uInkWidth.value = opts.inkWidth ?? 0.024;
    this.uBoil.value = opts.boilStrength ?? 0.35;

    this.group = new THREE.Group();
    this.group.name = 'living-drawings-pool';

    const atlasPx = this.budget.atlasTileSize * this.budget.atlasGrid;
    this.canvas = document.createElement('canvas');
    this.canvas.width = atlasPx;
    this.canvas.height = atlasPx;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D canvas context for living drawings atlas');
    this.ctx = ctx;
    this.ctx.fillStyle = '#f5ead6';
    this.ctx.fillRect(0, 0, atlasPx, atlasPx);

    this.atlasTexture = new THREE.CanvasTexture(this.canvas);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.flipY = true;
    this.atlasTexture.generateMipmaps = true;
    this.atlasTexture.needsUpdate = true;

    const uTime = this.uTime;
    const uWobble = this.uWobble;
    const uInkWidth = this.uInkWidth;
    const uBoil = this.uBoil;

    // Shared soft crayon wobble node driven only by `aAnim` + `uTime` (zero uniform arrays!).
    const makeWobblePos = (extraPush = 0) => {
      const aAnim = attribute('aAnim', 'vec4'); // (yNorm, interior, sideSign, seed)
      const aInk = attribute('aInkNormal', 'vec3');
      const yN = aAnim.x;
      const side = aAnim.z;
      const seed = aAnim.w;

      // Gentle breathing belly puff + top ear lean wiggle, clamped so silhouette always stays true!
      const sway = sin(uTime.mul(3.4).add(seed.mul(2.1)).add(yN.mul(2.6))).mul(0.018).mul(yN).mul(uWobble);
      const breathe = sin(uTime.mul(2.8).add(seed.mul(1.7))).mul(0.016).mul(aAnim.y).mul(side).mul(uWobble);
      const bob = sin(uTime.mul(5.2).add(seed.mul(3.1)).add(positionLocal.x.mul(4.5))).mul(0.008).mul(yN).mul(uWobble);

      let p = positionLocal.add(vec3(sway, bob, breathe));
      if (extraPush > 0) {
        // Quantize stop-motion ink boil at 6 fps so the linework feels hand-redrawn!
        const tick = floor(uTime.mul(6.0));
        const boil = sin(tick.mul(12.9898).add(seed.mul(7.13)).add(positionLocal.x.mul(19.0)).add(positionLocal.y.mul(23.0)))
          .mul(0.0065)
          .mul(uBoil);
        p = p.add(aInk.mul(uInkWidth.add(boil)));
      }
      return p;
    };

    const cheap = this.tier === 'phone' || this.tier === 'low';
    if (cheap) {
      const mat = new THREE.MeshLambertNodeMaterial({ color: 0xffffff });
      mat.map = this.atlasTexture;
      mat.positionNode = makeWobblePos(0);
      this.fillMaterial = mat;
    } else {
      const mat = new THREE.MeshStandardNodeMaterial({
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.0,
      });
      mat.map = this.atlasTexture;
      mat.positionNode = makeWobblePos(0);
      // Soft matte paper rim bounce so crayon edges pop gently against warm & cool light.
      const vDir = normalize(positionView.negate());
      const rim = float(1.0).sub(clamp(dot(normalize(normalView), vDir), 0.0, 1.0));
      mat.emissiveNode = vec3(0.09, 0.075, 0.06).mul(rim.mul(rim));
      this.fillMaterial = mat;
    }
    this.fillMaterial.name = 'living-drawing-fill';

    const inkMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(opts.inkColor ?? '#261e28'),
      side: THREE.BackSide,
    });
    inkMat.positionNode = makeWobblePos(1);
    inkMat.name = 'living-drawing-ink';
    this.inkMaterial = inkMat;

    const castShadow = opts.castShadow ?? !cheap;

    // Pre-allocate all slots upfront with fixed dynamic ArrayBuffers.
    const grid = this.budget.atlasGrid;
    const padUv = 0.008;
    for (let i = 0; i < this.budget.maxBodies; i++) {
      const buffers = allocateInflatedBuffers(this.tier);
      const col = i % grid;
      const row = Math.floor(i / grid);
      // Atlas flipY = true: canvas row 0 is at UV v = [1 - 1/grid .. 1].
      const uvRect: [number, number, number, number] = [
        col / grid + padUv,
        1 - (row + 1) / grid + padUv,
        (col + 1) / grid - padUv,
        1 - row / grid - padUv,
      ];

      const posAttr = new THREE.BufferAttribute(buffers.position, 3).setUsage(THREE.DynamicDrawUsage);
      const norAttr = new THREE.BufferAttribute(buffers.normal, 3).setUsage(THREE.DynamicDrawUsage);
      const inkAttr = new THREE.BufferAttribute(buffers.inkNormal, 3).setUsage(THREE.DynamicDrawUsage);
      const uvAttr = new THREE.BufferAttribute(buffers.uv, 2).setUsage(THREE.DynamicDrawUsage);
      const animAttr = new THREE.BufferAttribute(buffers.anim, 4).setUsage(THREE.DynamicDrawUsage);

      const fillGeo = new THREE.BufferGeometry();
      fillGeo.setAttribute('position', posAttr);
      fillGeo.setAttribute('normal', norAttr);
      fillGeo.setAttribute('aInkNormal', inkAttr);
      fillGeo.setAttribute('uv', uvAttr);
      fillGeo.setAttribute('aAnim', animAttr);
      fillGeo.setIndex(new THREE.BufferAttribute(buffers.indices, 1).setUsage(THREE.DynamicDrawUsage));
      fillGeo.setDrawRange(0, 0);

      const inkGeo = new THREE.BufferGeometry();
      inkGeo.setAttribute('position', posAttr);
      inkGeo.setAttribute('normal', norAttr);
      inkGeo.setAttribute('aInkNormal', inkAttr);
      inkGeo.setAttribute('aAnim', animAttr);
      // Use the same CCW index buffer with `side: THREE.BackSide` so only the far inner wall
      // of the extruded outline shell draws behind the silhouette edge (never covering the front fill!).
      inkGeo.setIndex(fillGeo.getIndex());
      inkGeo.setDrawRange(0, 0);

      const group = new THREE.Group();
      group.name = `living-drawing-slot-${i}`;
      group.visible = false;

      const fillMesh = new THREE.Mesh(fillGeo, this.fillMaterial);
      fillMesh.castShadow = castShadow;
      fillMesh.receiveShadow = true;
      fillMesh.frustumCulled = false;

      const inkMesh = new THREE.Mesh(inkGeo, this.inkMaterial);
      inkMesh.castShadow = false;
      inkMesh.receiveShadow = false;
      inkMesh.frustumCulled = false;

      group.add(fillMesh, inkMesh);
      this.group.add(group);

      this.slots.push({
        index: i,
        active: false,
        age: 0,
        seed: i * 1.7 + 0.3,
        kind: 'closed_free',
        recognized: null,
        buffers,
        group,
        fillMesh,
        inkMesh,
        fillGeo,
        inkGeo,
        baseX: 0,
        baseY: 0,
        baseZ: 0,
        baseScale: 1,
        yaw: 0,
        hopSpeed: 1,
        hopHeight: 0.18,
        birthTime: 0,
        uvRect,
      });
    }
  }

  /**
   * Turn raw hand-drawn strokes into a soft living body inside one of the pre-allocated slots.
   * Zero GPU allocations and zero shader compiles.
   */
  spawnFromStroke(raw: StrokeInput, opts: SpawnDrawingOptions = {}): { slot: number; drawing: RecognizedDrawing } {
    if (this.disposed) throw new Error('LivingDrawingPool is disposed');
    const slot = this.pickSlot(opts.slot);
    const recognized = recognizeDrawing(raw, {
      ...opts,
      maxPoints: opts.maxPoints ?? this.budget.maxContourPoints,
    });

    const seed = slot.index * 1.91 + this.spawnCounter++ * 0.73;
    slot.seed = seed;
    slot.kind = recognized.kind;
    slot.recognized = recognized;
    slot.active = true;
    slot.age = 0;
    slot.birthTime = this.elapsed;

    // Paint crayon fill, paper tooth, and exact inner strokes into this slot's atlas cell.
    const grid = this.budget.atlasGrid;
    const tileSize = this.budget.atlasTileSize;
    const col = slot.index % grid;
    const row = Math.floor(slot.index / grid);
    const fill = opts.fillColor ?? defaultColorForKind(recognized.kind);
    const ink = opts.inkColor ?? '#281f2a';
    const accent = opts.accentColor ?? '#f09474';
    drawBodyToAtlasCanvas(this.ctx, col * tileSize, row * tileSize, tileSize, recognized, fill, ink, accent, seed);
    this.atlasTexture.needsUpdate = true;

    // Build inflated mesh directly into this slot's fixed pre-allocated typed arrays!
    buildInflatedGeometry(
      recognized,
      {
        tier: this.tier,
        halfDepth: opts.thickness,
        seed,
        uvRect: slot.uvRect,
      },
      slot.buffers,
    );

    const vCount = slot.buffers.vertexCount;
    const iCount = slot.buffers.triCount * 3;
    const posA = slot.fillGeo.getAttribute('position') as THREE.BufferAttribute;
    const norA = slot.fillGeo.getAttribute('normal') as THREE.BufferAttribute;
    const inkA = slot.fillGeo.getAttribute('aInkNormal') as THREE.BufferAttribute;
    const uvA = slot.fillGeo.getAttribute('uv') as THREE.BufferAttribute;
    const animA = slot.fillGeo.getAttribute('aAnim') as THREE.BufferAttribute;
    const fIdx = slot.fillGeo.getIndex() as THREE.BufferAttribute;
    const iIdx = slot.inkGeo.getIndex() as THREE.BufferAttribute;

    posA.clearUpdateRanges(); posA.addUpdateRange(0, vCount * 3); posA.needsUpdate = true;
    norA.clearUpdateRanges(); norA.addUpdateRange(0, vCount * 3); norA.needsUpdate = true;
    inkA.clearUpdateRanges(); inkA.addUpdateRange(0, vCount * 3); inkA.needsUpdate = true;
    uvA.clearUpdateRanges(); uvA.addUpdateRange(0, vCount * 2); uvA.needsUpdate = true;
    animA.clearUpdateRanges(); animA.addUpdateRange(0, vCount * 4); animA.needsUpdate = true;
    fIdx.clearUpdateRanges(); fIdx.addUpdateRange(0, iCount); fIdx.needsUpdate = true;
    if (iIdx !== fIdx) {
      iIdx.clearUpdateRanges(); iIdx.addUpdateRange(0, iCount); iIdx.needsUpdate = true;
    }

    slot.fillGeo.setDrawRange(0, iCount);
    slot.inkGeo.setDrawRange(0, iCount);

    const pos = opts.position ?? [0, 0, 0];
    slot.baseX = pos[0];
    slot.baseY = pos[1];
    slot.baseZ = pos[2];
    slot.baseScale = opts.scale ?? 1.0;
    slot.yaw = opts.yaw ?? 0;
    slot.hopSpeed = opts.hopSpeed ?? (recognized.kind === 'closed_free' ? 1.0 : recognized.kind === 'circle' ? 0.65 : 0.45);
    slot.hopHeight = opts.hopHeight ?? (recognized.kind === 'closed_free' ? 0.22 : recognized.kind === 'circle' ? 0.14 : 0.10);

    slot.group.visible = true;
    slot.group.position.set(slot.baseX, slot.baseY, slot.baseZ);
    slot.group.rotation.set(0, slot.yaw, 0);
    slot.group.scale.setScalar(slot.baseScale);

    return { slot: slot.index, drawing: recognized };
  }

  /** Convenience helper to spawn a built-in preset (e.g. `CROOKED_CAT_DRAWING`). */
  spawnPreset(preset: DrawingPreset, opts: SpawnDrawingOptions = {}): { slot: number; drawing: RecognizedDrawing } {
    return this.spawnFromStroke(preset.stroke, {
      innerStrokes: preset.innerStrokes,
      fillColor: opts.fillColor ?? preset.fillColor,
      inkColor: opts.inkColor ?? preset.inkColor,
      accentColor: opts.accentColor ?? preset.accentColor,
      thickness: opts.thickness ?? preset.thickness,
      ...opts,
    });
  }

  /** Hide and free a slot without deallocating its fixed buffers. */
  clearSlot(index: number): void {
    const s = this.slots[index];
    if (!s) return;
    s.active = false;
    s.recognized = null;
    s.buffers.vertexCount = 0;
    s.buffers.triCount = 0;
    s.buffers.totalTriCount = 0;
    s.fillGeo.setDrawRange(0, 0);
    s.inkGeo.setDrawRange(0, 0);
    s.group.visible = false;
  }

  clearAll(): void {
    for (let i = 0; i < this.slots.length; i++) this.clearSlot(i);
  }

  setWobble(v: number): void {
    this.uWobble.value = Math.max(0, Math.min(1.5, v));
  }

  setBoil(v: number): void {
    this.uBoil.value = Math.max(0, Math.min(1.5, v));
  }

  setInkWidth(v: number): void {
    this.uInkWidth.value = Math.max(0.005, Math.min(0.06, v));
  }

  /**
   * Advance hopping, squash-and-stretch, playful tilt, and breathing wobble for all active bodies.
   * Zero allocations.
   */
  update(dt: number): void {
    if (this.disposed) return;
    const step = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += step;
    this.uTime.value = this.elapsed;

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.age += step;

      // Pop-in elastic bounce on birth (0 -> 0.45 s).
      const birthT = Math.min(s.age / 0.42, 1);
      const pop = birthT < 1 ? 1 + Math.sin(birthT * Math.PI * 1.5) * (1 - birthT) * 0.28 : 1;

      // Playful hop cycle with squash on landing and stretch at launch.
      let hopY = 0;
      let sx = 1;
      let sy = 1;
      let tiltZ = 0;
      if (s.hopSpeed > 0) {
        const cycle = (this.elapsed * s.hopSpeed + s.seed) % 1.4;
        if (cycle < 0.72) {
          // Airborne parabola.
          const u = cycle / 0.72;
          hopY = Math.sin(u * Math.PI) * s.hopHeight;
          const stretch = Math.sin(u * Math.PI) * 0.12;
          sy = 1 + stretch;
          sx = 1 - stretch * 0.52;
          tiltZ = Math.sin(u * Math.PI * 2) * 0.08 * (s.index % 2 === 0 ? 1 : -1);
        } else if (cycle < 0.96) {
          // Soft landing squash!
          const u = (cycle - 0.72) / 0.24;
          const squash = Math.sin(u * Math.PI) * 0.16;
          sy = 1 - squash;
          sx = 1 + squash * 0.65;
          tiltZ = Math.sin(u * Math.PI) * 0.03;
        } else {
          // Calm breathing pause between hops.
          const u = (cycle - 0.96) / 0.44;
          const breath = Math.sin(u * Math.PI * 2) * 0.025;
          sy = 1 + breath;
          sx = 1 - breath * 0.5;
        }
      }

      const sc = s.baseScale * pop;
      s.group.position.set(s.baseX, s.baseY + hopY * s.baseScale, s.baseZ);
      s.group.rotation.set(0, s.yaw, tiltZ);
      s.group.scale.set(sc * sx, sc * sy, sc * (1 + (sx - 1) * 0.4));
    }
  }

  /**
   * Warm up both compiled GPU materials (`fillMaterial` + `inkMaterial`) during loading so the
   * first drawing placed by a player compiles zero shaders during play.
   */
  async warmUp(renderer: THREE.WebGPURenderer, camera: THREE.Camera): Promise<void> {
    if (this.disposed) return;
    const prevVis = this.slots[0].group.visible;
    const prevRange = this.slots[0].fillGeo.drawRange.count;
    // Draw a 1-triangle invisible micro-pass at load time if empty.
    if (prevRange === 0) {
      this.slots[0].fillGeo.setDrawRange(0, 3);
      this.slots[0].inkGeo.setDrawRange(0, 3);
      this.slots[0].group.scale.setScalar(1e-5);
      this.slots[0].group.visible = true;
    }
    try {
      const tempScene = this.group.parent ?? this.group;
      await renderer.compileAsync(tempScene, camera);
    } finally {
      if (prevRange === 0) {
        this.slots[0].fillGeo.setDrawRange(0, 0);
        this.slots[0].inkGeo.setDrawRange(0, 0);
        this.slots[0].group.visible = prevVis;
      }
    }
  }

  stats(): LivingDrawingStats {
    let activeBodies = 0;
    let fillTris = 0;
    for (const s of this.slots) {
      if (!s.active) continue;
      activeBodies++;
      fillTris += s.buffers.triCount;
    }
    return {
      tier: this.tier,
      activeBodies,
      maxBodies: this.budget.maxBodies,
      fillTris,
      inkTris: fillTris,
      totalTris: fillTris * 2,
      maxTotalTris: this.budget.maxTotalTris,
      materialsCompiled: 2,
    };
  }

  getSlot(index: number): { active: boolean; kind: DrawingShapeKind; triCount: number; totalTriCount: number } | null {
    const s = this.slots[index];
    if (!s) return null;
    return {
      active: s.active,
      kind: s.kind,
      triCount: s.buffers.triCount,
      totalTriCount: s.buffers.totalTriCount,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.slots) {
      s.fillGeo.dispose();
      s.inkGeo.dispose();
    }
    this.fillMaterial.dispose();
    this.inkMaterial.dispose();
    this.atlasTexture.dispose();
  }

  private pickSlot(explicit?: number): DrawingSlot {
    if (explicit !== undefined) {
      const clamped = Math.max(0, Math.min(this.slots.length - 1, Math.floor(explicit)));
      return this.slots[clamped];
    }
    for (const s of this.slots) {
      if (!s.active) return s;
    }
    // Reuse oldest active body when full so total body/tri count never exceeds budget.
    let oldest = this.slots[0];
    for (let i = 1; i < this.slots.length; i++) {
      if (this.slots[i].birthTime < oldest.birthTime) oldest = this.slots[i];
    }
    return oldest;
  }
}

function defaultColorForKind(kind: DrawingShapeKind): string {
  switch (kind) {
    case 'line': return '#e99eb4';
    case 'circle': return '#88c5e3';
    case 'zigzag': return '#f8da6d';
    case 'closed_free': return '#f5c78e';
  }
}
