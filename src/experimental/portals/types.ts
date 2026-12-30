/**
 * Pure TypeScript types for screen-size-budgeted mirrors, live CCTV screens & walkable portals (`src/experimental/portals/`).
 */

export type PortalKind = 'mirror' | 'camera' | 'door';
export type PortalTier = 'phone' | 'high';

export interface PortalViewDesc {
  readonly id: string;
  readonly kind: PortalKind;
  /** Estimated fraction of main viewport area covered (`0..1`). */
  readonly screenFraction: number;
  /** Distance from viewer camera (m). */
  readonly distance: number;
  readonly visible: boolean;
  /** Optional base importance weight (`door` > `mirror` > `camera`). */
  readonly weight?: number;
}

export interface PortalDrawPlan {
  readonly id: string;
  readonly kind: PortalKind;
  /** Quantized square RT resolution sized to how large the view appears on screen! */
  readonly targetPx: number;
  readonly score: number;
}

export interface PortalBudgetStats {
  readonly totalViews: number;
  readonly visibleViews: number;
  readonly drawnThisFrame: number;
  readonly maxDrawsPerFrame: number;
  readonly totalPixelsDrawn: number;
  readonly maxPixelsPerFrame: number;
  readonly resolutions: Readonly<Record<string, number>>;
}
