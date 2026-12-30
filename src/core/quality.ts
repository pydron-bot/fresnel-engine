/**
 * Quality tier names, device detection and the iOS/iPadOS-safe pixel-ratio and viewport helpers.
 * What each tier renders is defined by the render presets in `src/webgpu/core/features.ts` (mapped by
 * `GamePipeline`'s `TIER_PRESET`); runtime tier selection is `QualityManager` (`./qualityManager.ts`).
 */
export type QualityTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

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
  // An iPhone says what it is, whatever it is pointed with (a mouse or a controller makes its pointer a fine one).
  const isPhone = !isIPad && (isIOS || (coarse && Math.min(screen.width, screen.height) < 900));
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
