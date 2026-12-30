/**
 * Pure TypeScript paged local shadow tile allocator & dirty-region cache (`src/experimental/manyShadows/`).
 * Zero Three.js / DOM imports — safe in Node unit tests and workers.
 *
 * Strategy:
 *   - `high`/`ultra`: up to `64` tiles (`8 × 8` × `128 px` = `1024 × 1024` HalfFloat atlas) for 50+ lamps & headlights.
 *   - `phone`: `4` tiles (`2 × 2` × `256 px` = `512 × 512`) holding the **4 highest-priority** lights.
 *   - Static street lamps stay CACHED (`0` re-bakes/frame!) until a moving car's bounding sphere enters their cone.
 */
import type { ManyShadowsTier, MovingBounds, ShadowedLightDesc, ShadowTileSlot } from './types';

export interface AtlasConfig {
  tier: ManyShadowsTier;
  gridCols: number;
  maxSlots: number;
  tilePx: number;
  atlasPx: number;
  maxBakesPerFrame: number;
}

export function getAtlasConfig(tier: ManyShadowsTier): AtlasConfig {
  if (tier === 'phone') {
    return { tier, gridCols: 2, maxSlots: 4, tilePx: 256, atlasPx: 512, maxBakesPerFrame: 1 };
  }
  return { tier, gridCols: 8, maxSlots: 64, tilePx: 128, atlasPx: 1024, maxBakesPerFrame: 2 };
}

function makePoseSig(l: ShadowedLightDesc): string {
  // Quantized to 2 cm & ~0.5° so float jitter never triggers needless re-bakes!
  const q = (v: number, s: number) => Math.round(v * s);
  return `${q(l.position[0], 50)},${q(l.position[1], 50)},${q(l.position[2], 50)}|${q(l.direction[0], 100)},${q(l.direction[1], 100)},${q(l.direction[2], 100)}|${q(l.range, 10)}|${q(l.angleRad, 100)}`;
}

/** Fast sphere-sphere test: does a moving vehicle/caster overlap this light's illumination volume? */
function overlapsMoved(l: ShadowedLightDesc, moved: readonly MovingBounds[]): boolean {
  for (let i = 0; i < moved.length; i++) {
    const m = moved[i];
    const dx = m.cx - l.position[0];
    const dy = m.cy - l.position[1];
    const dz = m.cz - l.position[2];
    const reach = l.range + m.radius;
    if (dx * dx + dy * dy + dz * dz <= reach * reach) return true;
  }
  return false;
}

export class VirtualLocalShadowAtlas {
  readonly config: AtlasConfig;
  readonly slots: ShadowTileSlot[];
  private readonly lightToSlot = new Map<number, number>();
  private frameCounter = 0;

  get frame(): number {
    return this.frameCounter;
  }

  constructor(tier: ManyShadowsTier = 'high') {
    this.config = getAtlasConfig(tier);
    this.slots = [];
    for (let i = 0; i < this.config.maxSlots; i++) {
      this.slots.push({
        tileIdx: i,
        tileX: i % this.config.gridCols,
        tileY: Math.floor(i / this.config.gridCols),
        lightId: null,
        dirty: true,
        lastBakedFrame: -1,
        poseSig: '',
      });
    }
  }

  invalidateAll(): void {
    for (const s of this.slots) s.dirty = true;
  }

  /**
   * Assign top-priority visible lights into cached tile slots, mark dirty ONLY lights that moved
   * or overlap a moving object, and return the bounded list of tile indices to bake this frame!
   */
  planFrame(
    lights: readonly ShadowedLightDesc[],
    camPos: readonly [number, number, number],
    movedBounds: readonly MovingBounds[],
  ): {
    selected: { light: ShadowedLightDesc; slot: ShadowTileSlot }[];
    toBake: { light: ShadowedLightDesc; slot: ShadowTileSlot }[];
    tilesCached: number;
  } {
    this.frameCounter++;
    // Rank lights by screen/distance importance (headlights & close bright lamps win on Phone 4-slot cap!)
    const ranked = lights
      .map((light) => {
        const dx = light.position[0] - camPos[0];
        const dy = light.position[1] - camPos[1];
        const dz = light.position[2] - camPos[2];
        const dist = Math.max(1.5, Math.hypot(dx, dy, dz));
        const score = (light.intensity * light.range * (light.isMoving ? 1.85 : 1.0)) / (dist * dist + 16);
        return { light, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, this.config.maxSlots);

    const activeIds = new Set(ranked.map((r) => r.light.id));
    // Reclaim slots vacated by out-of-range lights
    for (const [lid, sIdx] of this.lightToSlot.entries()) {
      if (!activeIds.has(lid)) {
        this.lightToSlot.delete(lid);
        const s = this.slots[sIdx];
        s.lightId = null;
        s.poseSig = '';
        s.dirty = true;
      }
    }

    const freeSlots: number[] = [];
    for (const s of this.slots) if (s.lightId === null) freeSlots.push(s.tileIdx);

    const selected: { light: ShadowedLightDesc; slot: ShadowTileSlot }[] = [];
    const dirtyCandidates: { light: ShadowedLightDesc; slot: ShadowTileSlot; priority: number }[] = [];
    let tilesCached = 0;

    for (const { light, score } of ranked) {
      let sIdx = this.lightToSlot.get(light.id);
      if (sIdx === undefined) {
        sIdx = freeSlots.pop();
        if (sIdx === undefined) continue;
        this.lightToSlot.set(light.id, sIdx);
        const sl = this.slots[sIdx];
        sl.lightId = light.id;
        sl.poseSig = '';
        sl.dirty = true;
      }
      const slot = this.slots[sIdx];
      const sig = makePoseSig(light);
      const hitMoved = movedBounds.length > 0 && overlapsMoved(light, movedBounds);
      if (sig !== slot.poseSig || light.isMoving || hitMoved) {
        slot.poseSig = sig;
        slot.dirty = true;
      }
      if (slot.dirty) {
        dirtyCandidates.push({ light, slot, priority: score + (slot.lastBakedFrame < 0 ? 1000 : 0) });
      } else {
        tilesCached++;
      }
      selected.push({ light, slot });
    }

    // Never-baked tiles first, then highest-priority dynamic lights (bounded by maxBakesPerFrame!)
    dirtyCandidates.sort((a, b) => b.priority - a.priority);
    const toBake = dirtyCandidates.slice(0, this.config.maxBakesPerFrame).map(({ light, slot }) => {
      slot.dirty = false;
      slot.lastBakedFrame = this.frameCounter;
      return { light, slot };
    });

    return { selected, toBake, tilesCached };
  }
}
