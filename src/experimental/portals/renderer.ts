/**
 * Pooled RenderTarget manager & WebGPU-safe portal/mirror/screen pass executor (`src/experimental/portals/renderer.ts`).
 *
 * Notice Three.js r186 WebGPU guardrails:
 *   - Restores `renderer.getRenderTarget()`, `renderer.autoClear`, `renderer.toneMapping`.
 *   - Uses `HalfFloatType` OFF (standard `UnsignedByteType` linear/sRGB works fast everywhere & copies cleanly!).
 *   - Reallocates an individual view's RT **only** when its quantized screen-size bucket changes.
 */
import * as THREE from 'three/webgpu';
import { PortalBudgetScheduler } from './budget';
import type { PortalBudgetStats, PortalTier, PortalViewDesc } from './types';

export interface PortalEntry {
  desc: PortalViewDesc;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Optional objects hidden while rendering this portal (e.g., hide the mirror glass itself!). */
  hide?: THREE.Object3D[];
  /** Callback fired if the underlying `THREE.Texture` instance is replaced on resize. */
  onTexture?: (tex: THREE.Texture) => void;
}

export class PortalSystem {
  readonly scheduler: PortalBudgetScheduler;
  private readonly targets = new Map<string, { rt: THREE.RenderTarget; px: number }>();
  lastStats: PortalBudgetStats = {
    totalViews: 0,
    visibleViews: 0,
    drawnThisFrame: 0,
    maxDrawsPerFrame: 3,
    totalPixelsDrawn: 0,
    maxPixelsPerFrame: 512 * 512 + 2 * 256 * 256,
    resolutions: {},
  };

  constructor(tier: PortalTier = 'high') {
    this.scheduler = new PortalBudgetScheduler(tier);
  }

  setTier(tier: PortalTier): void {
    this.scheduler.tier = tier;
  }

  getTexture(id: string): THREE.Texture | null {
    return this.targets.get(id)?.rt.texture ?? null;
  }

  private ensureTarget(id: string, px: number, onTexture?: (tex: THREE.Texture) => void): THREE.RenderTarget {
    const existing = this.targets.get(id);
    if (existing && existing.px === px) return existing.rt;
    if (existing) existing.rt.dispose();
    const rt = new THREE.RenderTarget(px, px, {
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.targets.set(id, { rt, px });
    onTexture?.(rt.texture);
    return rt;
  }

  /** Run budgeted portal renders (mirrors, live CCTV feeds, walkable doorway). */
  renderAll(
    renderer: THREE.WebGPURenderer,
    entries: readonly PortalEntry[],
    viewportMaxPx = 1280,
    liveEnabled = true,
  ): PortalBudgetStats {
    if (!liveEnabled) {
      const res: Record<string, number> = {};
      for (const e of entries) res[e.desc.id] = this.targets.get(e.desc.id)?.px ?? 0;
      this.lastStats = {
        totalViews: entries.length,
        visibleViews: entries.filter((e) => e.desc.visible).length,
        drawnThisFrame: 0,
        maxDrawsPerFrame: this.scheduler.tier === 'phone' ? 1 : 3,
        totalPixelsDrawn: 0,
        maxPixelsPerFrame: 0,
        resolutions: res,
      };
      return this.lastStats;
    }

    const { toDraw, stats } = this.scheduler.planFrame(entries.map((e) => e.desc), viewportMaxPx);
    const byId = new Map(entries.map((e) => [e.desc.id, e]));

    const prevRT = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevTM = renderer.toneMapping;

    try {
      renderer.autoClear = true;
      for (const plan of toDraw) {
        const entry = byId.get(plan.id);
        if (!entry) continue;
        const rt = this.ensureTarget(plan.id, plan.targetPx, entry.onTexture);
        const vis = entry.hide?.map((o) => o.visible) ?? [];
        entry.hide?.forEach((o) => { o.visible = false; });

        renderer.setRenderTarget(rt);
        renderer.clear(true, true, false);
        renderer.render(entry.scene, entry.camera);

        entry.hide?.forEach((o, i) => { o.visible = vis[i]; });
      }
    } finally {
      renderer.setRenderTarget(prevRT);
      renderer.autoClear = prevAuto;
      renderer.toneMapping = prevTM;
    }

    this.lastStats = stats;
    return stats;
  }

  dispose(): void {
    for (const v of this.targets.values()) v.rt.dispose();
    this.targets.clear();
  }
}
