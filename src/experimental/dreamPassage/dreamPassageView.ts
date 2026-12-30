/**
 * WebGPU + WebGL 2 painted-edge two-world transition renderer (`dreamPassage`).
 *
 * - Prepares both worlds and the wet-ink composite quad during loading so falling asleep / waking
 *   causes ZERO black frames and ZERO shader compiles during play.
 * - When `progress <= 0`: renders World A directly (0 extra copies, 0 draws for World B).
 * - When `progress >= 1`: renders World B directly (0 extra copies, 0 draws for World A).
 * - Mid-passage (`0 < progress < 1`): renders World A into `targetA`, renders World B into `targetB`
 *   **scissored strictly to the expanding ink disk bbox** (so phones only shade pixels where the
 *   second world actually shows!), and composites both with dripping watercolor/wet-ink tendrils
 *   and a subtle luminous rim radiating from any 3D world spot (e.g. Ella's bed).
 */

import * as THREE from 'three/webgpu';
import {
  atan,
  clamp,
  float,
  length,
  mix,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  DreamPassageController,
  computeInkScissorRect,
  type DreamPassageOptions,
  type PassageAudioMix,
  type PassageDirection,
  type PassageLightMix,
  type ScissorRect,
} from './state';

export type PassageTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export const PASSAGE_SCALE: Record<PassageTier, number> = {
  phone: 0.72,
  low: 0.85,
  medium: 1.0,
  high: 1.0,
  ultra: 1.0,
};

export interface DreamPassageConfig extends DreamPassageOptions {
  worldA: THREE.Scene;
  worldB: THREE.Scene;
  /** Clear/sky background color of World A (bedroom). */
  clearColorA?: string | number;
  /** Clear/sky background color of World B (Moon Pond — never pure black!). */
  clearColorB?: string | number;
  /** Warm wet-ink rim tint along the spreading edge (default `#d9a45f`). */
  rimColor?: string | number;
  /** Deep wet-ink fringe color running down like watercolor (default `#25375e`). */
  inkColor?: string | number;
  tier?: PassageTier;
  width?: number;
  height?: number;
}

export interface DreamPassageStats {
  progress: number;
  tier: PassageTier;
  rtScale: number;
  worldADrawn: boolean;
  worldBDrawn: boolean;
  worldBAreaFraction: number;
  audioMix: PassageAudioMix;
  lightMix: PassageLightMix;
  scissor: ScissorRect;
}

export class DreamPassage {
  public readonly controller: DreamPassageController;
  public readonly worldA: THREE.Scene;
  public readonly worldB: THREE.Scene;
  public readonly tier: PassageTier;
  public readonly rtScale: number;

  private readonly targetA: THREE.RenderTarget;
  private readonly targetB: THREE.RenderTarget;
  private readonly compositeScene: THREE.Scene;
  private readonly compositeCamera: THREE.OrthographicCamera;
  private readonly compositeMat: THREE.MeshBasicNodeMaterial;
  private readonly quadMesh: THREE.Mesh;

  private readonly clearA: THREE.Color;
  private readonly clearB: THREE.Color;

  private readonly uOriginUV = uniform(new THREE.Vector2(0.5, 0.5));
  private readonly uRadius = uniform(0.0);
  private readonly uAspect = uniform(16 / 9);
  private readonly uEdge = uniform(0.14);
  private readonly uTime = uniform(0.0);
  private readonly uInkGlow = uniform(0.0);

  private readonly tmpVec = new THREE.Vector3();
  private width: number;
  private height: number;
  private elapsed = 0;
  private lastScissor: ScissorRect = { x: 0, y: 0, width: 0, height: 0, visible: false, areaFraction: 0 };
  private prepared = false;
  private disposed = false;

  constructor(cfg: DreamPassageConfig) {
    this.worldA = cfg.worldA;
    this.worldB = cfg.worldB;
    this.tier = cfg.tier ?? 'phone';
    this.rtScale = PASSAGE_SCALE[this.tier];
    this.width = Math.max(1, Math.floor(cfg.width ?? 1280));
    this.height = Math.max(1, Math.floor(cfg.height ?? 720));
    this.clearA = new THREE.Color(cfg.clearColorA ?? '#3a2c2c');
    this.clearB = new THREE.Color(cfg.clearColorB ?? '#12223d');

    this.controller = new DreamPassageController(cfg);
    this.uEdge.value = this.controller.edgeSoftness;
    this.uAspect.value = this.width / Math.max(this.height, 1);

    const rtw = Math.max(64, Math.round(this.width * this.rtScale));
    const rth = Math.max(64, Math.round(this.height * this.rtScale));
    const rtOpts = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    };
    this.targetA = new THREE.RenderTarget(rtw, rth, rtOpts);
    this.targetB = new THREE.RenderTarget(rtw, rth, rtOpts);

    // Single TSL fullscreen composite shader: painted wet-ink spread running downward off the origin!
    const vUv = uv();
    // three/webgpu r186 stores RenderTarget contents with V=0 at the top on both WebGPU & WebGL 2.
    const sampleUv = vec2(vUv.x, float(1.0).sub(vUv.y));
    const rel = vec2(
      vUv.x.sub(this.uOriginUV.x).mul(this.uAspect),
      vUv.y.sub(this.uOriginUV.y),
    );
    const dist = length(rel);

    // Deterministic layered watercolor wobble + downward wet-ink drip tendrils (`rel.y < 0`).
    const ang = atan(rel.y, rel.x);
    const wave1 = sin(ang.mul(5.0).add(this.uTime.mul(0.8))).mul(0.055);
    const wave2 = sin(ang.mul(11.0).sub(this.uTime.mul(0.5)).add(1.4)).mul(0.028);
    const wave3 = sin(ang.mul(21.0).add(2.3)).mul(0.014);
    const dripPhase = sin(vUv.x.mul(26.0).add(0.7)).mul(0.5).add(0.5);
    const dripPhase2 = sin(vUv.x.mul(54.0).sub(1.1)).mul(0.5).add(0.5);
    const belowMask = clamp(rel.y.negate().mul(2.2), 0.0, 1.0);
    const downwardDrip = belowMask.mul(dripPhase.mul(0.11).add(dripPhase2.mul(0.05)));
    const paintedDist = dist.sub(wave1).sub(wave2).sub(wave3).sub(downwardDrip);

    const softEdge = this.uEdge;
    const mask = smoothstep(this.uRadius.add(softEdge.mul(0.28)), this.uRadius.sub(softEdge.mul(0.52)), paintedDist);

    // Rich wet-ink watercolor pooling margin + delicate warm gold highlight kiss at the edge.
    const inkBand = smoothstep(this.uRadius.add(softEdge.mul(0.62)), this.uRadius.sub(softEdge.mul(0.02)), paintedDist)
      .mul(smoothstep(this.uRadius.sub(softEdge.mul(0.85)), this.uRadius.sub(softEdge.mul(0.08)), paintedDist));
    const goldKiss = smoothstep(this.uRadius.add(softEdge.mul(0.08)), this.uRadius.sub(softEdge.mul(0.02)), paintedDist)
      .mul(smoothstep(this.uRadius.sub(softEdge.mul(0.18)), this.uRadius.sub(softEdge.mul(0.02)), paintedDist));

    const colA = texture(this.targetA.texture, sampleUv).rgb;
    const colB = texture(this.targetB.texture, sampleUv).rgb;
    const inkC = new THREE.Color(cfg.inkColor ?? '#1b2c4e');
    const rimC = new THREE.Color(cfg.rimColor ?? '#e3b36e');
    const inkCol = vec3(inkC.r, inkC.g, inkC.b);
    const rimCol = vec3(rimC.r, rimC.g, rimC.b);

    const blended = mix(colA, colB, mask);
    const withInk = mix(blended, inkCol, inkBand.mul(0.76).mul(this.uInkGlow));
    const finalRgb = withInk.add(rimCol.mul(goldKiss.mul(0.28).mul(this.uInkGlow)));

    this.compositeMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
    this.compositeMat.name = 'dream-passage-composite';
    this.compositeMat.fragmentNode = vec4(finalRgb, float(1.0));

    this.compositeScene = new THREE.Scene();
    this.compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMat);
    this.quadMesh.frustumCulled = false;
    this.compositeScene.add(this.quadMesh);
  }

  /**
   * Compile and warm up BOTH worlds and the composite shader during loading so transitioning
   * never compiles a pipeline or flashes a black frame.
   */
  async prepare(renderer: THREE.WebGPURenderer, camera: THREE.Camera): Promise<void> {
    if (this.disposed || this.prepared) return;
    await Promise.all([
      renderer.compileAsync(this.worldA, camera),
      renderer.compileAsync(this.worldB, camera),
      renderer.compileAsync(this.compositeScene, this.compositeCamera),
    ]);
    // Pre-populate both targets with real rendered frames (never black!).
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    try {
      renderer.setRenderTarget(this.targetA);
      renderer.setClearColor(this.clearA, 1);
      renderer.clear();
      renderer.render(this.worldA, camera);

      renderer.setRenderTarget(this.targetB);
      renderer.setClearColor(this.clearB, 1);
      renderer.clear();
      renderer.render(this.worldB, camera);

      // Run 1 composite warmup draw into the main framebuffer immediately? Keep caller's buffer clean!
      this.prepared = true;
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
    }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.uAspect.value = this.width / Math.max(this.height, 1);
    const rtw = Math.max(64, Math.round(this.width * this.rtScale));
    const rth = Math.max(64, Math.round(this.height * this.rtScale));
    this.targetA.setSize(rtw, rth);
    this.targetB.setSize(rtw, rth);
  }

  start(direction: PassageDirection = 'forward', origin?: readonly [number, number, number]): void {
    this.controller.start(direction, origin);
  }

  setProgress(p: number): void {
    this.controller.setProgress(p);
  }

  update(dt: number): void {
    if (this.disposed) return;
    const step = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += step;
    this.uTime.value = this.elapsed;
    this.controller.update(step);
  }

  /**
   * Render the active world(s). Zero extra passes when settled at `0` or `1`; scissored World B
   * draw during transition so phones only shade the second world where it shows!
   */
  render(renderer: THREE.WebGPURenderer, camera: THREE.Camera): void {
    if (this.disposed) return;
    const drawA = this.controller.drawsWorldA();
    const drawB = this.controller.drawsWorldB();

    if (!drawB) {
      this.lastScissor = { x: 0, y: 0, width: 0, height: 0, visible: false, areaFraction: 0 };
      renderer.setScissorTest(false);
      renderer.setRenderTarget(null);
      renderer.setClearColor(this.clearA, 1);
      renderer.render(this.worldA, camera);
      return;
    }

    if (!drawA) {
      this.lastScissor = { x: 0, y: 0, width: this.width, height: this.height, visible: true, areaFraction: 1 };
      renderer.setScissorTest(false);
      renderer.setRenderTarget(null);
      renderer.setClearColor(this.clearB, 1);
      renderer.render(this.worldB, camera);
      return;
    }

    // Project world-space passage origin to normalized UV [0..1].
    camera.updateMatrixWorld();
    this.tmpVec.set(this.controller.origin[0], this.controller.origin[1], this.controller.origin[2]);
    this.tmpVec.project(camera);
    const originU = this.tmpVec.x * 0.5 + 0.5;
    const originV = this.tmpVec.y * 0.5 + 0.5;
    const radius = this.controller.currentRadius();
    const light = this.controller.lightMix();

    this.uOriginUV.value.set(originU, originV);
    this.uRadius.value = radius;
    this.uInkGlow.value = light.inkGlow;

    const rtw = this.targetB.width;
    const rth = this.targetB.height;
    const sc = computeInkScissorRect(originU, originV, radius, this.controller.edgeSoftness, rtw, rth);
    this.lastScissor = sc;

    // 1. Render World A into targetA (full view, no scissor).
    renderer.setScissorTest(false);
    renderer.setRenderTarget(this.targetA);
    renderer.setClearColor(this.clearA, 1);
    renderer.clear();
    renderer.render(this.worldA, camera);

    // 2. Render World B into targetB ONLY inside the active painted-edge scissor rect!
    if (sc.visible) {
      const glBottomY = Math.max(0, rth - (sc.y + sc.height));
      renderer.setRenderTarget(this.targetB);
      renderer.setScissor(sc.x, glBottomY, sc.width, sc.height);
      renderer.setScissorTest(true);
      renderer.setClearColor(this.clearB, 1);
      renderer.clear();
      renderer.render(this.worldB, camera);
      renderer.setScissorTest(false);
    }

    // 3. Composite both targets with dripping wet-ink spread edge!
    renderer.setRenderTarget(null);
    renderer.render(this.compositeScene, this.compositeCamera);
  }

  stats(): DreamPassageStats {
    return {
      progress: this.controller.progress,
      tier: this.tier,
      rtScale: this.rtScale,
      worldADrawn: this.controller.drawsWorldA(),
      worldBDrawn: this.controller.drawsWorldB(),
      worldBAreaFraction: this.lastScissor.areaFraction,
      audioMix: this.controller.audioMix(),
      lightMix: this.controller.lightMix(),
      scissor: this.lastScissor,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.targetA.dispose();
    this.targetB.dispose();
    this.quadMesh.geometry.dispose();
    this.compositeMat.dispose();
  }
}
