/**
 * Device-aware 5-tier quality manager & iOS/iPadOS full-viewport DPR guard.
 * Distilled from Render Lab real-device tuning across Blackwell, Intel Xe, M1 iPad Pro & iPhone 15 Pro.
 */
export type QualityTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export interface QualityProfile {
  tier: QualityTier;
  renderScale: number;
  shadowMapSize: number;
  bloomMips: number;
  enableBloom: boolean;
  enableAo: boolean;
  enablePuddles: boolean;
  enableSpecAa: boolean;
  dynamicRes: boolean;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  phone:  { tier: 'phone',  renderScale: 0.72, shadowMapSize: 1024, bloomMips: 4, enableBloom: true,  enableAo: false, enablePuddles: false, enableSpecAa: true,  dynamicRes: true  },
  low:    { tier: 'low',    renderScale: 0.85, shadowMapSize: 0,    bloomMips: 0, enableBloom: false, enableAo: false, enablePuddles: false, enableSpecAa: false, dynamicRes: true  },
  medium: { tier: 'medium', renderScale: 0.92, shadowMapSize: 1024, bloomMips: 4, enableBloom: true,  enableAo: false, enablePuddles: true,  enableSpecAa: true,  dynamicRes: false },
  high:   { tier: 'high',   renderScale: 1.0,  shadowMapSize: 2048, bloomMips: 6, enableBloom: true,  enableAo: true,  enablePuddles: true,  enableSpecAa: true,  dynamicRes: false },
  ultra:  { tier: 'ultra',  renderScale: 0.9,  shadowMapSize: 2048, bloomMips: 7, enableBloom: true,  enableAo: true,  enablePuddles: true,  enableSpecAa: true,  dynamicRes: false },
};

export interface DeviceInfo {
  isIPad: boolean;
  isIOS: boolean;
  isPhone: boolean;
  dpr: number;
}

export function detectDevice(): DeviceInfo {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return { isIPad: false, isIOS: false, isPhone: false, dpr: 1 };
  }
  const ua = navigator.userAgent || '';
  const isIPad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIOS = /iPhone|iPod/.test(ua) || isIPad;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const isPhone = !isIPad && coarse && Math.min(screen.width, screen.height) < 900;
  return { isIPad, isIOS, isPhone, dpr: window.devicePixelRatio || 1 };
}

/**
 * Compute safe pixel ratio without accidental 5-8 MP HiDPI supersampling or iPadOS WebKit VRAM exhaustion.
 * High-DPR 3× iPhones (e.g., iPhone 15 Pro) cap at 1.85; iPads cap at 1.5; desktop caps at 2.0.
 */
export function computeSafePixelRatio(device: DeviceInfo, renderScale = 1): number {
  const iosCap = !device.isIPad && device.dpr >= 2.5 ? 1.85 : 1.5;
  const baseDpr = Math.min(device.dpr, device.isIOS ? iosCap : 2);
  const raw = baseDpr * renderScale;
  const maxRatio = device.isIOS ? iosCap : Math.max(baseDpr, 1.5);
  return Math.min(raw, maxRatio);
}

/**
 * Attach full-viewport mobile-safe resize listeners (`window.resize`, `visualViewport.resize`,
 * and `orientationchange`) so iOS Safari/Chrome never leaves the canvas clipped to half-screen.
 */
export function bindViewportResize(
  canvas: HTMLCanvasElement,
  onResize: (width: number, height: number) => void,
): () => void {
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
  });
  let orientTimer = 0;
  const fire = () => onResize(Math.max(1, Math.round(window.innerWidth)), Math.max(1, Math.round(window.innerHeight)));
  const onOrient = () => {
    clearTimeout(orientTimer);
    orientTimer = window.setTimeout(fire, 120);
  };
  window.addEventListener('resize', fire);
  window.addEventListener('orientationchange', onOrient);
  window.visualViewport?.addEventListener('resize', fire);
  fire();
  return () => {
    clearTimeout(orientTimer);
    window.removeEventListener('resize', fire);
    window.removeEventListener('orientationchange', onOrient);
    window.visualViewport?.removeEventListener('resize', fire);
  };
}
