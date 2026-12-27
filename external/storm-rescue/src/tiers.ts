/** What each quality level draws. */
import { detectDevice, type QualityTier } from 'fresnel-engine';
import type { Settings } from './save';

export interface Tier {
  name: 'phone' | 'medium' | 'high' | 'ultra';
  engine: QualityTier;
  pixelRatio: number;
  terrainSegments: number;
  sea: { around: number; rings: number; detail: boolean; lamps: number };
  foam: number;
  trees: number;
  boulders: number;
  bark: number;
  leaf: number;
  rain: number;
  spray: number;
  shadowMap: number;
  shadowSpan: number;
  clouds: boolean;
}

export const TIERS: Record<Tier['name'], Tier> = {
  phone: {
    name: 'phone', engine: 'phone', pixelRatio: 1.6, terrainSegments: 232, sea: { around: 144, rings: 72, detail: false, lamps: 4 }, foam: 112, trees: 165, boulders: 0,
    bark: 128, leaf: 192, rain: 960, spray: 290, shadowMap: 1024, shadowSpan: 34, clouds: false,
  },
  medium: {
    name: 'medium', engine: 'medium', pixelRatio: 1.5, terrainSegments: 300, sea: { around: 208, rings: 104, detail: true, lamps: 6 }, foam: 144, trees: 640, boulders: 40,
    bark: 256, leaf: 256, rain: 2200, spray: 500, shadowMap: 2048, shadowSpan: 48, clouds: true,
  },
  high: {
    name: 'high', engine: 'high', pixelRatio: 2, terrainSegments: 380, sea: { around: 272, rings: 136, detail: true, lamps: 8 }, foam: 176, trees: 1080, boulders: 90,
    bark: 256, leaf: 256, rain: 3600, spray: 780, shadowMap: 2048, shadowSpan: 60, clouds: true,
  },
  ultra: {
    name: 'ultra', engine: 'ultra', pixelRatio: 2, terrainSegments: 380, sea: { around: 272, rings: 136, detail: true, lamps: 8 }, foam: 176, trees: 1080, boulders: 90,
    bark: 256, leaf: 256, rain: 3600, spray: 780, shadowMap: 2048, shadowSpan: 60, clouds: true,
  },
};

/** `?tier=` wins, then the player's setting, then the device. */
export function pickTier(quality: Settings['quality'], search = location.search): Tier {
  const asked = new URLSearchParams(search).get('tier') ?? quality;
  if (asked in TIERS) return TIERS[asked as Tier['name']];
  const d = detectDevice();
  return d.isPhone ? TIERS.phone : d.isIPad ? TIERS.medium : TIERS.high;
}
