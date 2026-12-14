/**
 * `examples/curbside-ui/curbsideSettings.ts` — 1:1 port of Curbside's `core/settings.ts`
 * persistence & sanitization, `game/opening.ts` `titleOffer()` gating, and a stubbed
 * `HandlingSettings` model matching `examples/curbside-city/handlingSettings.ts` (which
 * lands in 6.7.1; swap the import once 6.7.1 merges).
 */
import { SettingsStore, type SettingsStorageLike } from '../../src/index';

export type QualityPreset = 'auto' | 'high' | 'medium' | 'low';
export type SteeringMode = 'directional' | 'classic';
export type PerfOverlay = 'off' | 'fps' | 'full';
export type DestructionMode = 'off' | 'auto' | 'phone' | 'desktop';
export type PlayerCharacter = 'male' | 'female';
export type ViewMode = 'overhead' | 'angled';

export const QUALITY_PRESETS: readonly QualityPreset[] = ['auto', 'high', 'medium', 'low'];
export const STEERING_MODES: readonly SteeringMode[] = ['directional', 'classic'];
export const PERF_OVERLAYS: readonly PerfOverlay[] = ['off', 'fps', 'full'];
export const DESTRUCTION_MODES: readonly DestructionMode[] = ['off', 'auto', 'phone', 'desktop'];
export const PLAYER_CHARACTERS: readonly PlayerCharacter[] = ['male', 'female'];
export const VIEW_MODES: readonly ViewMode[] = ['overhead', 'angled'];

export interface CurbsideSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  ignoreSilentSwitch: boolean;
  quality: QualityPreset;
  steering: SteeringMode;
  leftHanded: boolean;
  haptics: boolean;
  perfOverlay: PerfOverlay;
  destruction: DestructionMode;
  character: PlayerCharacter;
  /** Session-only: never persisted to localStorage (1:1 with original). */
  godMode: boolean;
  testTools: boolean;
  debugLabels: boolean;
  scanner: boolean;
  screenFilter: boolean;
  view: ViewMode;
  [extra: string]: unknown;
}

export const DEFAULT_CURBSIDE_SETTINGS: CurbsideSettings = {
  masterVolume: 0.8,
  sfxVolume: 0.9,
  musicVolume: 0.5,
  ignoreSilentSwitch: true,
  quality: 'auto',
  steering: 'directional',
  leftHanded: false,
  haptics: true,
  perfOverlay: 'off',
  destruction: 'off',
  character: 'male',
  godMode: false,
  testTools: false,
  debugLabels: false,
  scanner: true,
  screenFilter: false,
  view: 'overhead',
};

export const CURBSIDE_SETTINGS_KEY = 'curbside.settings';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 1:1 port of Curbside's `sanitizeSettings()` (`core/settings.ts:93-116`).
 * Unknown keys are carried through; `godMode` is never restored from storage; legacy `showFps: true` maps to `perfOverlay: 'fps'`.
 */
export function sanitizeCurbsideSettings(raw: unknown): CurbsideSettings {
  const out: CurbsideSettings = { ...DEFAULT_CURBSIDE_SETTINGS };
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (!(k in out)) out[k] = v;
  for (const k of ['masterVolume', 'sfxVolume', 'musicVolume'] as const) {
    const v = raw[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(1, Math.max(0, v));
  }
  for (const k of ['ignoreSilentSwitch', 'leftHanded', 'haptics', 'testTools', 'debugLabels', 'scanner', 'screenFilter'] as const) {
    const v = raw[k];
    if (typeof v === 'boolean') out[k] = v;
  }
  if (QUALITY_PRESETS.includes(raw.quality as QualityPreset)) out.quality = raw.quality as QualityPreset;
  if (STEERING_MODES.includes(raw.steering as SteeringMode)) out.steering = raw.steering as SteeringMode;
  if (PERF_OVERLAYS.includes(raw.perfOverlay as PerfOverlay)) out.perfOverlay = raw.perfOverlay as PerfOverlay;
  else if (raw.showFps === true) out.perfOverlay = 'fps';
  if (DESTRUCTION_MODES.includes(raw.destruction as DestructionMode)) out.destruction = raw.destruction as DestructionMode;
  if (PLAYER_CHARACTERS.includes(raw.character as PlayerCharacter)) out.character = raw.character as PlayerCharacter;
  if (VIEW_MODES.includes(raw.view as ViewMode)) out.view = raw.view as ViewMode;
  return out;
}

export function createCurbsideSettingsStore(storage?: SettingsStorageLike | null): SettingsStore<CurbsideSettings> {
  return new SettingsStore<CurbsideSettings>({
    storageKey: CURBSIDE_SETTINGS_KEY,
    defaults: DEFAULT_CURBSIDE_SETTINGS,
    sanitize: (raw) => sanitizeCurbsideSettings(raw),
    ephemeralKeys: ['godMode'],
    storage,
  });
}

/** 1:1 title screen offer gating (`game/opening.ts:160-177`). */
export interface CurbsideSaveProgress {
  opening: boolean;
  missions: readonly string[];
  unlocks: readonly string[];
}

export interface CurbsideTitleOffer {
  extras: boolean;
  observe: boolean;
  sideModes: boolean;
}

export const SIDE_MODES_AFTER_JOB = 's2-noise';
export const SIDE_MODES_UNLOCK_TAG = 'sideModes';

export function curbsideSideModesOpen(save: Pick<CurbsideSaveProgress, 'missions' | 'unlocks'>): boolean {
  return save.missions.includes(SIDE_MODES_AFTER_JOB) || save.unlocks.includes(SIDE_MODES_UNLOCK_TAG);
}

export function curbsidePastOpening(save: CurbsideSaveProgress): boolean {
  return save.opening || save.missions.length > 0 || curbsideSideModesOpen(save);
}

export function curbsideTitleOffer(save: CurbsideSaveProgress, testTools: boolean): CurbsideTitleOffer {
  const past = curbsidePastOpening(save);
  return {
    extras: past,
    observe: past || testTools,
    sideModes: curbsideSideModesOpen(save),
  };
}

// ---- Handling settings stub (matches planned `examples/curbside-city/handlingSettings.ts` in 6.7.1)
export interface HandlingSettings {
  steerGain: number;
  driftGrip: number;
  brakeBias: number;
  accelScale: number;
  suspensionStiffness: number;
}

export const DEFAULT_HANDLING_SETTINGS: Readonly<HandlingSettings> = {
  steerGain: 1.0,
  driftGrip: 1.0,
  brakeBias: 0.55,
  accelScale: 1.0,
  suspensionStiffness: 1.0,
};

export const HANDLING_SETTINGS_KEY = 'curbside.handling';

export function sanitizeHandlingSettings(raw: unknown): HandlingSettings {
  const out: HandlingSettings = { ...DEFAULT_HANDLING_SETTINGS };
  if (!isObj(raw)) return out;
  const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  out.steerGain = clamp(raw.steerGain, 0.5, 1.5, out.steerGain);
  out.driftGrip = clamp(raw.driftGrip, 0.5, 1.5, out.driftGrip);
  out.brakeBias = clamp(raw.brakeBias, 0.25, 0.85, out.brakeBias);
  out.accelScale = clamp(raw.accelScale, 0.6, 1.4, out.accelScale);
  out.suspensionStiffness = clamp(raw.suspensionStiffness, 0.5, 1.6, out.suspensionStiffness);
  return out;
}

export function createHandlingSettingsStore(storage?: SettingsStorageLike | null): SettingsStore<HandlingSettings> {
  return new SettingsStore<HandlingSettings>({
    storageKey: HANDLING_SETTINGS_KEY,
    defaults: DEFAULT_HANDLING_SETTINGS,
    sanitize: (raw) => sanitizeHandlingSettings(raw),
    storage,
  });
}
