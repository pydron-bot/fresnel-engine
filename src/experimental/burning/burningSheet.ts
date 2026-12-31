/**
 * Public `BurningSheet` controller (`src/experimental/burning/burningSheet.ts`):
 * orchestrates combustion field + deforming sheet (Web Worker off the main thread by default,
 * with seamless synchronous fallback), procedural folded flame skin shells, rising wispy smoke
 * ribbons, detached falling burning scraps, and measured flickering firelight on both the sheet
 * and an optional backdrop wall.
 *
 * Works identically on WebGPU and WebGL 2, at any physical size (`letter`, `poster`, `flag`),
 * and downloads zero bytes in games that don't import `src/experimental/burning`.
 */
import * as THREE from 'three/webgpu';
import { BurnField, PLUME_BLOCK, type BurnLightBlock, type BurnSmokeSpot } from './burnField';
import { createBurnSheetMaterial, createFlameSkinMaterial, createSmokeRibbonMaterial, type BurnMaterialUniforms } from './burnMaterial';
import { BurnSheet, type DetachedBurnPiece } from './burnSheet';
import { BURN_PRESETS, BURN_SIZES, type BurnPreset, type BurnPresetId, type BurnSize, type BurnSizeId } from './presets';

export interface BurningSheetOptions {
  preset?: BurnPresetId;
  size?: BurnSizeId;
  /** Override width/height in metres directly (scale-free). */
  widthM?: number;
  heightM?: number;
  /** Custom texture placed on the sheet (must be your own / permissively licensed). */
  texture: THREE.Texture;
  /** Quality tier (`'phone'` uses smaller simulation grid and fewer flame shells to stay <= 3 ms). */
  tier?: 'phone' | 'high';
  /** Run combustion + sheet deformation on a Web Worker (default `true`). */
  useWorker?: boolean;
  /** Dark viewing mode boosts glowing flame folds (default `0.85`). */
  darkMode?: number;
  seed?: number;
}

export interface BurningSheetStats {
  gridNx: number;
  gridNy: number;
  meshGx: number;
  meshGy: number;
  workerActive: boolean;
  lastSimMs: number;
  lit: boolean;
  burntFraction: number;
  activePieces: number;
  estimatedBytes: number;
}

export class BurningSheet {
  readonly group = new THREE.Group();
  readonly sheetMesh: THREE.Mesh;
  readonly flameGroup = new THREE.Group();
  readonly smokeGroup = new THREE.Group();
  readonly scrapGroup = new THREE.Group();
  readonly fireLight: THREE.PointLight;

  preset: BurnPreset;
  size: BurnSize;
  widthM: number;
  heightM: number;
  tier: 'phone' | 'high';

  private field!: BurnField;
  private sheet!: BurnSheet;
  private matInfo!: BurnMaterialUniforms;
  private flameUniforms!: ReturnType<typeof createFlameSkinMaterial>;
  private smokeUniforms!: ReturnType<typeof createSmokeRibbonMaterial>;
  private burnTex!: THREE.DataTexture;
  private brownTex!: THREE.DataTexture;
  private sootTex!: THREE.DataTexture;

  private scrapMeshes: THREE.Mesh[] = [];
  private scrapMat: THREE.MeshStandardNodeMaterial;
  private scrapGeo: THREE.PlaneGeometry;

  private flameShells: THREE.Mesh[] = [];
  private smokeRibbons: THREE.Mesh[] = [];

  private worker: Worker | null = null;
  private workerReady = false;
  private workerBusy = false;
  private workerGen = 0;
  private lastSimMs = 0;
  private pendingHeat: { u: number; v: number; radius: number; amount: number } | null = null;
  private spareBuffers?: {
    pixels: Uint8Array;
    browned: Uint8Array;
    stain: Uint8Array;
    pos: Float32Array;
    normal: Float32Array;
  };

  private simTime = 0;
  private seed: number;
  private useWorker: boolean;
  private darkMode: number;
  private wind = 0.22;
  private lit = false;
  private hot = false;
  private burntFraction = 0;
  private flaming = 0;
  private flameCenterX = 0;
  private flameCenterY = 0;
  private flameMinX = 0;
  private flameMaxX = 0;
  private flameMinY = 0;
  private flameMaxY = 0;
  private blocks: BurnLightBlock[] = [];
  private spots: BurnSmokeSpot[] = [];
  private pieces: DetachedBurnPiece[] = [];
  private nx = 0;
  private ny = 0;
  private pw = 0;
  private ph = 0;
  private gx = 0;
  private gy = 0;
  private tex: THREE.Texture;

  constructor(opts: BurningSheetOptions) {
    this.preset = BURN_PRESETS[opts.preset ?? 'paper'];
    this.size = BURN_SIZES[opts.size ?? 'letter'];
    this.widthM = opts.widthM ?? this.size.widthM;
    this.heightM = opts.heightM ?? this.size.heightM;
    this.tier = opts.tier ?? 'high';
    this.useWorker = opts.useWorker ?? true;
    this.darkMode = opts.darkMode ?? 0.85;
    this.seed = opts.seed ?? 7;
    this.tex = opts.texture;

    this.sheetMesh = new THREE.Mesh();
    this.sheetMesh.castShadow = true;
    this.sheetMesh.receiveShadow = true;
    this.group.add(this.sheetMesh);
    this.group.add(this.flameGroup);
    this.group.add(this.smokeGroup);
    this.group.add(this.scrapGroup);

    // Measured point light positioned dynamically from the active burning cells (tight falloff so far paper stays dark).
    this.fireLight = new THREE.PointLight(0xff8c2a, 0, Math.max(this.widthM, this.heightM) * 2.2, 2);
    this.group.add(this.fireLight);

    this.scrapGeo = new THREE.PlaneGeometry(1, 1, 2, 2);
    this.scrapMat = new THREE.MeshStandardNodeMaterial({
      color: 0x110e0c,
      emissive: 0xd93808,
      emissiveIntensity: 0.75,
      roughness: 0.96,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(this.scrapGeo, this.scrapMat);
      m.visible = false;
      this.scrapGroup.add(m);
      this.scrapMeshes.push(m);
    }

    this.flameUniforms = createFlameSkinMaterial();
    this.flameUniforms.darkMode.value = this.darkMode;
    this.smokeUniforms = createSmokeRibbonMaterial();

    this.rebuildResources();
  }

  private gridMaxSide(): number {
    return this.tier === 'phone' ? 76 : 128;
  }

  private meshMaxSide(): number {
    return this.tier === 'phone' ? 28 : 42;
  }

  private buildFlameShells(): void {
    for (const m of this.flameShells) {
      m.geometry.dispose();
      this.flameGroup.remove(m);
    }
    this.flameShells.length = 0;
    const count = this.tier === 'phone' ? 3 : 6;
    const geo = new THREE.PlaneGeometry(1, 1, 10, 14);
    // Curve each shell gently so edge-on folded flame silhouettes glow around any view angle.
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i) + 0.5; // shift pivot to bottom edge (0..1)
      pos.setY(i, y);
      pos.setZ(i, Math.sin(x * Math.PI * 1.4) * 0.14);
    }
    geo.computeVertexNormals();
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, this.flameUniforms.material);
      const angle = (i / count) * Math.PI;
      m.rotation.y = angle;
      m.visible = false;
      m.renderOrder = 10 + i;
      this.flameGroup.add(m);
      this.flameShells.push(m);
    }
  }

  private buildSmokeRibbons(): void {
    for (const m of this.smokeRibbons) {
      m.geometry.dispose();
      this.smokeGroup.remove(m);
    }
    this.smokeRibbons.length = 0;
    const count = this.tier === 'phone' ? 2 : 5;
    for (let i = 0; i < count; i++) {
      const geo = new THREE.PlaneGeometry(1, 1, 4, 16);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const y = pos.getY(k) + 0.5;
        const x = pos.getX(k);
        pos.setY(k, y);
        pos.setX(k, x + Math.sin(y * 7.5 + i * 1.7) * 0.18 * y);
        pos.setZ(k, Math.cos(y * 6.0 + i * 2.1) * 0.16 * y);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.smokeUniforms.material);
      m.rotation.y = i * 0.72;
      m.visible = false;
      m.renderOrder = 18 + i;
      this.smokeGroup.add(m);
      this.smokeRibbons.push(m);
    }
  }

  private rebuildResources(): void {
    this.stopWorker();
    this.burnTex?.dispose();
    this.brownTex?.dispose();
    this.sootTex?.dispose();
    this.matInfo?.material.dispose();
    this.sheetMesh.geometry.dispose();

    const gMax = this.gridMaxSide();
    const mMax = this.meshMaxSide();
    this.field = new BurnField(this.widthM, this.heightM, this.preset, gMax, this.seed);
    this.sheet = new BurnSheet(this.widthM, this.heightM, this.preset, mMax, this.seed + 5);
    this.nx = this.field.nx;
    this.ny = this.field.ny;
    this.pw = this.field.pw;
    this.ph = this.field.ph;
    this.gx = this.sheet.gx;
    this.gy = this.sheet.gy;

    this.burnTex = new THREE.DataTexture(this.field.pixels.slice(), this.nx, this.ny, THREE.RGBAFormat);
    this.burnTex.minFilter = this.burnTex.magFilter = THREE.LinearFilter;
    this.burnTex.needsUpdate = true;

    this.brownTex = new THREE.DataTexture(this.field.browned.slice(), this.nx, this.ny, THREE.RedFormat);
    this.brownTex.minFilter = this.brownTex.magFilter = THREE.LinearFilter;
    this.brownTex.needsUpdate = true;

    this.sootTex = new THREE.DataTexture(this.field.stain.slice(), this.pw, this.ph, THREE.RedFormat);
    this.sootTex.minFilter = this.sootTex.magFilter = THREE.LinearFilter;
    this.sootTex.needsUpdate = true;

    const geo = new THREE.BufferGeometry();
    const uvs = new Float32Array(this.gx * this.gy * 2);
    for (let j = 0; j < this.gy; j++) {
      for (let i = 0; i < this.gx; i++) {
        const k = (j * this.gx + i) * 2;
        uvs[k] = i / (this.gx - 1);
        uvs[k + 1] = j / (this.gy - 1);
      }
    }
    const indices: number[] = [];
    for (let j = 0; j < this.gy - 1; j++) {
      for (let i = 0; i < this.gx - 1; i++) {
        const a = j * this.gx + i;
        indices.push(a, a + 1, a + this.gx, a + 1, a + this.gx + 1, a + this.gx);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.sheet.pos.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.sheet.normal.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    this.sheetMesh.geometry = geo;

    this.matInfo = createBurnSheetMaterial(this.tex, this.burnTex, this.brownTex, this.sootTex, this.preset);
    this.sheetMesh.material = this.matInfo.material;

    this.fireLight.distance = Math.max(this.widthM, this.heightM) * 4.5;
    this.fireLight.intensity = 0;

    this.buildFlameShells();
    this.buildSmokeRibbons();

    this.lit = this.hot = false;
    this.burntFraction = this.flaming = 0;
    this.blocks = [];
    this.spots = [];
    this.pieces = [];
    this.spareBuffers = undefined;

    if (this.useWorker && typeof Worker !== 'undefined') {
      this.startWorker();
    }
  }

  private startWorker(): void {
    try {
      const gen = ++this.workerGen;
      const w = new Worker(new URL('./burnWorker.ts', import.meta.url), { type: 'module' });
      this.worker = w;
      this.workerReady = false;
      this.workerBusy = false;
      w.onmessage = (ev: MessageEvent) => {
        const d = ev.data;
        if (d.gen !== this.workerGen) return;
        if (d.type === 'ready') {
          this.workerReady = true;
          return;
        }
        if (d.type === 'state') {
          this.workerBusy = false;
          this.lastSimMs = d.tookMs;
          this.applyState(d);
          this.spareBuffers = { pixels: d.pixels, browned: d.browned, stain: d.stain, pos: d.pos, normal: d.normal };
        }
      };
      w.onerror = () => {
        this.stopWorker();
      };
      w.postMessage({
        type: 'init',
        gen,
        widthM: this.widthM,
        heightM: this.heightM,
        presetId: this.preset.id,
        gridMaxSide: this.gridMaxSide(),
        meshMaxSide: this.meshMaxSide(),
        seed: this.seed,
      });
    } catch {
      this.stopWorker();
    }
  }

  private stopWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.workerReady = false;
    this.workerBusy = false;
  }

  private applyState(s: {
    lit: boolean;
    hot: boolean;
    flaming: number;
    burntFraction: number;
    flameCenterX: number;
    flameCenterY: number;
    flameMinX: number;
    flameMaxX: number;
    flameMinY: number;
    flameMaxY: number;
    blocks: BurnLightBlock[];
    spots: BurnSmokeSpot[];
    pieces: DetachedBurnPiece[];
    pixels: Uint8Array;
    browned: Uint8Array;
    stain: Uint8Array;
    pos: Float32Array;
    normal: Float32Array;
  }): void {
    this.lit = s.lit;
    this.hot = s.hot;
    this.flaming = s.flaming;
    this.burntFraction = s.burntFraction;
    this.flameCenterX = s.flameCenterX;
    this.flameCenterY = s.flameCenterY;
    this.flameMinX = s.flameMinX;
    this.flameMaxX = s.flameMaxX;
    this.flameMinY = s.flameMinY;
    this.flameMaxY = s.flameMaxY;
    this.blocks = s.blocks;
    this.spots = s.spots;
    this.pieces = s.pieces;

    (this.burnTex.image.data as Uint8Array).set(s.pixels);
    this.burnTex.needsUpdate = true;
    (this.brownTex.image.data as Uint8Array).set(s.browned);
    this.brownTex.needsUpdate = true;
    (this.sootTex.image.data as Uint8Array).set(s.stain);
    this.sootTex.needsUpdate = true;

    const pAttr = this.sheetMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    (pAttr.array as Float32Array).set(s.pos);
    pAttr.needsUpdate = true;
    const nAttr = this.sheetMesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    (nAttr.array as Float32Array).set(s.normal);
    nAttr.needsUpdate = true;
  }

  /** Apply heat at normalized sheet UV (`0..1`). */
  ignite(u = 0.5, v = 0.08, radiusShare = 0.075, amount = 1.25): void {
    this.pendingHeat = { u, v, radius: radiusShare, amount };
  }

  setDarkMode(dark: number): void {
    this.darkMode = dark;
    this.flameUniforms.darkMode.value = dark;
  }

  setWind(w: number): void {
    this.wind = w;
    this.flameUniforms.wind.value = w;
  }

  setPreset(presetId: BurnPresetId, texture?: THREE.Texture): void {
    this.preset = BURN_PRESETS[presetId];
    if (texture) this.tex = texture;
    this.rebuildResources();
  }

  setSize(sizeId: BurnSizeId): void {
    this.size = BURN_SIZES[sizeId];
    this.widthM = this.size.widthM;
    this.heightM = this.size.heightM;
    this.rebuildResources();
  }

  setTier(tier: 'phone' | 'high'): void {
    if (this.tier === tier) return;
    this.tier = tier;
    this.rebuildResources();
  }

  reset(): void {
    this.rebuildResources();
  }

  update(dt: number): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    this.simTime += stepDt;
    this.matInfo.time.value = this.simTime;
    this.flameUniforms.time.value = this.simTime;
    this.smokeUniforms.time.value = this.simTime;

    if (this.worker) {
      // Never drop `pendingHeat` on the fallback path while the worker finishes initializing!
      if (this.workerReady && !this.workerBusy) {
        this.workerBusy = true;
        const heat = this.pendingHeat;
        this.pendingHeat = null;
        const buffers = this.spareBuffers;
        this.spareBuffers = undefined;
        const transfer = buffers
          ? [buffers.pixels.buffer, buffers.browned.buffer, buffers.stain.buffer, buffers.pos.buffer, buffers.normal.buffer]
          : [];
        this.worker.postMessage(
          { type: 'step', gen: this.workerGen, dt: stepDt, upX: this.wind * 0.45, upY: 1, wind: this.wind, heat, buffers },
          transfer,
        );
      }
    } else {
      const t0 = performance.now();
      if (this.pendingHeat) {
        this.field.heatUv(this.pendingHeat.u, this.pendingHeat.v, this.pendingHeat.radius, this.pendingHeat.amount);
        this.pendingHeat = null;
      }
      this.field.step(stepDt, this.wind * 0.45, 1);
      if (this.field.hot || this.sheet.motion > 1e-4 || this.sheet.pieces.length > 0) {
        this.sheet.step(stepDt, this.field, this.wind);
      }
      this.lastSimMs = performance.now() - t0;
      this.applyState({
        lit: this.field.lit,
        hot: this.field.hot,
        flaming: this.field.flaming,
        burntFraction: this.field.burntFraction,
        flameCenterX: this.field.flameCenterX,
        flameCenterY: this.field.flameCenterY,
        flameMinX: this.field.flameMinX,
        flameMaxX: this.field.flameMaxX,
        flameMinY: this.field.flameMinY,
        flameMaxY: this.field.flameMaxY,
        blocks: this.field.blocks,
        spots: this.field.spots,
        pieces: this.sheet.pieces,
        pixels: this.field.pixels,
        browned: this.field.browned,
        stain: this.field.stain,
        pos: this.sheet.pos,
        normal: this.sheet.normal,
      });
    }

    // Update measured flickering firelight (sheet shader + backdrop wall point light).
    let totalPow = 0;
    let wx = 0;
    let wy = 0;
    for (const b of this.blocks) {
      if (b.power <= 0) continue;
      totalPow += b.power;
      wx += b.u * this.widthM * b.power;
      wy += b.v * this.heightM * b.power;
    }
    const refArea = Math.max(0.01, this.widthM * this.heightM);
    const normPow = Math.min(1.4, (totalPow / refArea) * 16.0);
    if (totalPow > 0) {
      const lx = wx / totalPow;
      const ly = wy / totalPow;
      const lz = Math.min(this.widthM, this.heightM) * 0.24;
      this.matInfo.lightPos.value.set(lx, ly, lz);
      this.matInfo.lightPower.value = normPow * refArea * 0.85;
      this.fireLight.position.set(lx, ly, lz);
      this.fireLight.intensity = normPow * Math.max(0.08, Math.min(this.widthM, this.heightM) * 0.62);
    } else {
      this.matInfo.lightPower.value *= 0.85;
      this.fireLight.intensity *= 0.85;
    }

    // Update folded flame skin shells to stand clearly taller than the active burning edge.
    const flameVisible = this.hot && normPow > 0.02;
    const activeW = Math.max(this.widthM * 0.15, (this.flameMaxX - this.flameMinX) * 0.86 + this.widthM * 0.08);
    const activeH = Math.max(activeW * 1.25, (this.flameMaxY - this.flameMinY) * 1.0 + this.heightM * 0.25) * this.preset.flameScale;
    this.flameUniforms.intensity.value = Math.min(1.05, normPow * 0.9 + (this.lit ? 0.12 : 0));
    for (let i = 0; i < this.flameShells.length; i++) {
      const m = this.flameShells[i];
      m.visible = flameVisible;
      if (!flameVisible) continue;
      m.position.set(this.flameCenterX, this.flameMinY - this.heightM * 0.015, 0.018 * Math.min(this.widthM, this.heightM));
      m.scale.set(activeW * (0.86 + (i % 2) * 0.20), activeH * (0.90 + (i % 3) * 0.12), activeW);
    }

    // Update wispy folded smoke ribbons anchored to glowing char spots.
    const smokeH = this.heightM * 0.65;
    const smokeW = this.widthM * 0.14;
    this.smokeUniforms.opacity.value = this.preset.smokeDensity * 0.42;
    this.smokeUniforms.fireGlow.value = Math.min(1, normPow * 1.2);
    for (let i = 0; i < this.smokeRibbons.length; i++) {
      const m = this.smokeRibbons[i];
      const sp = this.spots[i];
      m.visible = !!sp && this.hot;
      if (!m.visible || !sp) continue;
      m.position.set(sp.x, sp.y, 0.02 * Math.min(this.widthM, this.heightM));
      m.scale.set(smokeW, smokeH * (0.75 + (i % 3) * 0.18), smokeW);
    }

    // Update falling detached burning scraps.
    for (let i = 0; i < this.scrapMeshes.length; i++) {
      const m = this.scrapMeshes[i];
      const pc = this.pieces[i];
      m.visible = !!pc;
      if (!pc) continue;
      m.position.set(pc.x, pc.y, pc.z);
      m.rotation.set(pc.rx, pc.ry, pc.rz);
      m.scale.set(pc.scale, pc.scale * 1.2, pc.scale);
    }
  }

  getStats(): BurningSheetStats {
    const cellBytes = this.nx * this.ny * (4 + 1) + this.pw * this.ph;
    const geoBytes = this.gx * this.gy * (3 + 3 + 2) * 4;
    return {
      gridNx: this.nx,
      gridNy: this.ny,
      meshGx: this.gx,
      meshGy: this.gy,
      workerActive: !!this.worker && this.workerReady,
      lastSimMs: this.lastSimMs,
      lit: this.lit,
      burntFraction: this.burntFraction,
      activePieces: this.pieces.length,
      estimatedBytes: cellBytes * 2 + geoBytes,
    };
  }

  dispose(): void {
    this.stopWorker();
    this.burnTex?.dispose();
    this.brownTex?.dispose();
    this.sootTex?.dispose();
    this.matInfo?.material.dispose();
    this.sheetMesh.geometry.dispose();
    this.scrapGeo.dispose();
    this.scrapMat.dispose();
    this.flameUniforms.material.dispose();
    this.smokeUniforms.material.dispose();
    for (const m of this.flameShells) m.geometry.dispose();
    for (const m of this.smokeRibbons) m.geometry.dispose();
    // Avoid unused warning on exported constant
    void PLUME_BLOCK;
  }
}
