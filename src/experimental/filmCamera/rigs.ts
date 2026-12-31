/**
 * Pure TypeScript film stock profiles, physical camera rigs, eye adaptation, lens breathing &
 * moment-driven director cuts (`src/experimental/filmCamera/rigs.ts`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, and headless pipelines.
 */
import type { CameraRigId, CameraRigPose, DirectorShotCut, FilmStockId, FilmStockSpec } from './types';

export const FILM_STOCKS: Readonly<Record<FilmStockId, FilmStockSpec>> = {
  plain: {
    id: 'plain',
    label: 'Plain Digital',
    kelvin: 6500,
    toneSpaceIndex: 0,
    contrast: 1.0,
    saturation: 1.0,
    shadowTint: [0, 0, 0],
    highlightTint: [0, 0, 0],
    grain: 0.0,
    vignette: 0.0,
    letterbox: 0.0,
    lensSoftness: 0.0,
  },
  tungsten_500: {
    id: 'tungsten_500',
    label: '35 mm film, tungsten 500',
    kelvin: 5600,
    toneSpaceIndex: 2,
    contrast: 1.08,
    saturation: 1.06,
    shadowTint: [0.004, 0.002, -0.002], // neutral warm-charcoal shadows (no blue cast!)
    highlightTint: [0.026, 0.012, -0.010], // subtle golden tungsten warmth
    grain: 0.009,
    vignette: 0.24,
    letterbox: 0.085,
    lensSoftness: 0.28,
  },
  bleach_bypass: {
    id: 'bleach_bypass',
    label: 'Bleach Bypass',
    kelvin: 6100,
    toneSpaceIndex: 1,
    contrast: 1.24,
    saturation: 0.68,
    shadowTint: [0.002, 0.002, 0.001],
    highlightTint: [0.014, 0.012, 0.006],
    grain: 0.016,
    vignette: 0.34,
    letterbox: 0.085,
    lensSoftness: 0.42,
  },
  news_eng: {
    id: 'news_eng',
    label: 'News ENG',
    kelvin: 6800,
    toneSpaceIndex: 0,
    contrast: 1.06,
    saturation: 0.96,
    shadowTint: [0, 0, 0],
    highlightTint: [0, 0, 0.006],
    grain: 0.005,
    vignette: 0.16,
    letterbox: 0.0,
    lensSoftness: 0.12,
  },
};

/** Asymmetric pupil / auto-exposure adaptation (fast clamp into glare, slower open in darkness!). */
export function adaptExposure(currentGain: number, sceneLuminance: number, dt: number): number {
  const safeL = Math.max(0.12, Math.min(4.0, sceneLuminance));
  const targetGain = Math.max(0.55, Math.min(1.85, 0.72 / Math.pow(safeL, 0.52)));
  const speed = targetGain < currentGain ? 3.8 : 1.35; // bright glare clamps faster than dark opens!
  const k = 1 - Math.exp(-speed * Math.max(0, dt));
  return currentGain + (targetGain - currentGain) * k;
}

/** Smooth rack-focus spring + lens breathing FOV offset (~1.8% breathing as focus pulls!). */
export function updateRackFocus(
  currentDist: number,
  targetDist: number,
  dt: number,
): { dist: number; breathFovDeltaDeg: number } {
  const k = 1 - Math.exp(-4.5 * Math.max(0, dt));
  const dist = currentDist + (targetDist - currentDist) * k;
  const pullNorm = Math.max(0, Math.min(1, 1 - dist / 26));
  // Classic cinema lens breathing widens FOV slightly when pulling focus close!
  return { dist, breathFovDeltaDeg: pullNorm * 1.95 };
}

/** Moment-driven shot director choosing camera rig & focus subject from chase timeline. */
export function pickChaseDirectorShot(simTime: number, nearOvertake: boolean, inTunnel: boolean): DirectorShotCut {
  if (inTunnel) {
    return { shotId: 'tunnel_shoulder', rig: 'shoulder', label: 'SHOULDER · TUNNEL', focusTarget: 'police', reason: 'Tight claustrophobic pursuit inside shadow tunnel' };
  }
  if (nearOvertake) {
    return { shotId: 'overtake_drone', rig: 'drone', label: 'DRONE · CLOSE PASS', focusTarget: 'coupe', reason: 'High-speed lane weave near traffic' };
  }
  const beat = Math.floor(simTime / 4.2) % 3;
  if (beat === 0) return { shotId: 'hero_crane', rig: 'crane', label: 'CRANE · SWEEP', focusTarget: 'coupe', reason: 'Establishing rising boom angle ahead of pursuit' };
  if (beat === 1) return { shotId: 'pursuit_shoulder', rig: 'shoulder', label: 'SHOULDER · CHASE', focusTarget: 'police', reason: 'Handheld tension riding alongside police cruiser' };
  return { shotId: 'chase_drone', rig: 'drone', label: 'DRONE · BANK', focusTarget: 'coupe', reason: 'Low banking FPV orbit across getaway car' };
}

/** Compute live camera position, look target, FOV & roll for any rig tracking the chase pair. */
export function sampleCameraRig(
  rig: CameraRigId,
  simTime: number,
  coupePos: readonly [number, number, number],
  policePos: readonly [number, number, number],
  focusTarget: 'coupe' | 'police',
  breathFovDeg = 0,
): CameraRigPose {
  const fx = focusTarget === 'coupe' ? coupePos : policePos;
  const fLabel = focusTarget === 'coupe' ? 'Getaway Coupe' : 'Police Interceptor';

  if (rig === 'locked') {
    return {
      position: [coupePos[0] * 0.5, 2.35, coupePos[2] - 8.2],
      target: [coupePos[0], 0.95, coupePos[2] + 3.5],
      fovDeg: 46,
      rollRad: 0,
      focusDist: 9.0,
      focusLabel: fLabel,
    };
  }
  if (rig === 'crane') {
    const s = Math.sin(simTime * 0.55);
    const pos: [number, number, number] = [coupePos[0] + 5.8 + s * 2.2, 2.2 + (s * 0.5 + 0.5) * 3.1, coupePos[2] + 8.8];
    const tgt: [number, number, number] = [fx[0], 0.95, fx[2] - 1.2];
    const d = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
    return { position: pos, target: tgt, fovDeg: 38 + breathFovDeg, rollRad: s * -0.025, focusDist: d, focusLabel: fLabel };
  }
  if (rig === 'drone') {
    const ang = Math.sin(simTime * 0.7) * 1.15;
    const pos: [number, number, number] = [
      coupePos[0] + Math.sin(ang) * 6.2,
      1.75 + Math.cos(simTime * 1.1) * 0.65,
      coupePos[2] - Math.cos(ang) * 5.8 + 1.5,
    ];
    const tgt: [number, number, number] = [fx[0], 0.9, fx[2] + 1.0];
    const d = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
    return { position: pos, target: tgt, fovDeg: 54 + breathFovDeg, rollRad: -Math.sin(ang) * 0.09, focusDist: d, focusLabel: fLabel };
  }
  if (rig === 'shoulder') {
    // Organic human operator breathing + footstep micro-bob!
    const bobX = Math.sin(simTime * 2.1) * 0.09 + Math.sin(simTime * 5.3) * 0.025;
    const bobY = Math.sin(simTime * 1.45) * 0.07 + Math.cos(simTime * 6.7) * 0.02;
    const pos: [number, number, number] = [policePos[0] + 2.85 + bobX, 1.52 + bobY, policePos[2] - 2.6];
    const tgt: [number, number, number] = [fx[0] + bobX * 0.4, 0.98 + bobY * 0.4, fx[2] + 2.0];
    const d = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
    return { position: pos, target: tgt, fovDeg: 40 + breathFovDeg, rollRad: Math.sin(simTime * 1.9) * 0.032, focusDist: d, focusLabel: fLabel };
  }
  // helicopter: high-altitude telephoto orbiting ENG camera with subtle rotor vibration!
  const orb = simTime * 0.24 + 0.65;
  const vibX = Math.sin(simTime * 24.0) * 0.05;
  const vibY = Math.cos(simTime * 29.0) * 0.04;
  const pos: [number, number, number] = [
    coupePos[0] + Math.sin(orb) * 24.0 + vibX,
    20.5 + Math.sin(simTime * 0.4) * 1.5 + vibY,
    coupePos[2] + Math.cos(orb) * 22.0,
  ];
  const tgt: [number, number, number] = [(coupePos[0] + policePos[0]) * 0.5, 0.7, (coupePos[2] + policePos[2]) * 0.5 + 1.5];
  const d = Math.hypot(pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]);
  return { position: pos, target: tgt, fovDeg: 22, rollRad: Math.sin(simTime * 1.3) * 0.014, focusDist: d, focusLabel: 'Aerial Track' };
}
