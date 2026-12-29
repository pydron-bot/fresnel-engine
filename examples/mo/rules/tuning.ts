/**
 * Single source of truth for EVERY gameplay, timing, telegraph, feel, and balance number in Mơ (Job 206).
 * Editable live in the browser when `?tune` is present in the URL.
 */
export interface MoTuning {
  // ---- Player movement & kit ----
  playerRadius: number;
  playerMaxHp: number;
  playerSpeed: number;
  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  dashInvuln: number;
  inputBufferSec: number;

  // ---- Hit feel ----
  hitstopLightSec: number;
  hitstopHeavySec: number;
  hitstopKillSec: number;
  shakeLight: number;
  shakeHeavy: number;
  hurtInvulnSec: number;

  // ---- Staff (Tre) ----
  staffSwingDuration: number;
  staffComboWindow: number;
  staffRange: number;
  staffArcRad: number;
  staffDamage1: number;
  staffDamage2: number;
  staffDamage3: number;
  staffSweepRange: number;
  staffSweepDamage: number;
  staffKnockback: number;

  // ---- Hat (Nón lá) ----
  hatSpeed: number;
  hatMaxDist: number;
  hatRadius: number;
  hatDamage: number;
  hatCatchWindowSec: number;
  hatCatchMult: number;
  hatCooldown: number;

  // ---- Charged attack ----
  chargeTimeSec: number;
  chargeRange: number;
  chargeDamage: number;
  chargeKnockback: number;

  // ---- Gift active burst ----
  giftMeterMax: number;
  giftGainPerHit: number;
  giftBurstRadius: number;
  giftBurstDamage: number;

  // ---- Enemies (telegraphs MUST stay >= 0.45 s light, >= 0.80 s heavy!) ----
  rollCallHp: number;
  rollCallSpeed: number;
  rollCallRange: number;
  rollCallTelegraphSec: number; // heavy >= 0.80 s
  rollCallDamage: number;
  rollCallCooldown: number;

  whisperHp: number;
  whisperSpeed: number;
  whisperChaseBoost: number;
  whisperScatterSpeed: number;
  whisperTelegraphSec: number; // light >= 0.45 s
  whisperDamage: number;
  whisperCooldown: number;

  perfectHp: number;
  perfectReviveHp: number;
  perfectSpeed: number;
  perfectTelegraphSec: number; // heavy >= 0.80 s
  perfectDamage: number;
  perfectGridRadius: number;
  perfectCooldown: number;

  // ---- Mirror Girl boss ----
  mirrorHp: number;
  mirrorSpeed: number;
  mirrorLightTelegraphSec: number; // >= 0.45 s
  mirrorHeavyTelegraphSec: number; // >= 0.80 s
  mirrorDamage: number;
  mirrorPhase2PointsTarget: number;

  // ---- Gifts ----
  banyanHeal: number;
  waveDamage: number;
  waveSpeed: number;
  wavePush: number;
  slowFactor: number;
  undertowPull: number;
  warDrumBonus: number;
  warDrumWindowSec: number;
  warDrumHits: number;
  sleepWellPerLoss: number;
  sleepWellMaxCut: number;

  // ---- Room ----
  roomHalfW: number;
  roomHalfH: number;
}

export const DEFAULT_MO_TUNING: MoTuning = {
  playerRadius: 0.45,
  playerMaxHp: 100,
  playerSpeed: 7.4,
  dashSpeed: 19.5,
  dashDuration: 0.19,
  dashCooldown: 0.38,
  dashInvuln: 0.24,
  inputBufferSec: 0.12,

  hitstopLightSec: 0.052,
  hitstopHeavySec: 0.078,
  hitstopKillSec: 0.082,
  shakeLight: 0.14,
  shakeHeavy: 0.28,
  hurtInvulnSec: 0.55,

  staffSwingDuration: 0.22,
  staffComboWindow: 0.52,
  staffRange: 2.35,
  staffArcRad: 1.95,
  staffDamage1: 13,
  staffDamage2: 15,
  staffDamage3: 22,
  staffSweepRange: 3.15,
  staffSweepDamage: 26,
  staffKnockback: 6.2,

  hatSpeed: 15.5,
  hatMaxDist: 7.2,
  hatRadius: 0.65,
  hatDamage: 16,
  hatCatchWindowSec: 0.28,
  hatCatchMult: 1.55,
  hatCooldown: 0.34,

  chargeTimeSec: 0.48,
  chargeRange: 3.4,
  chargeDamage: 38,
  chargeKnockback: 11.0,

  giftMeterMax: 100,
  giftGainPerHit: 10,
  giftBurstRadius: 4.4,
  giftBurstDamage: 28,

  rollCallHp: 120,
  rollCallSpeed: 3.3,
  rollCallRange: 4.1,
  rollCallTelegraphSec: 0.84,
  rollCallDamage: 24,
  rollCallCooldown: 1.05,

  whisperHp: 42,
  whisperSpeed: 4.0,
  whisperChaseBoost: 1.55,
  whisperScatterSpeed: 3.9,
  whisperTelegraphSec: 0.48,
  whisperDamage: 14,
  whisperCooldown: 0.72,

  perfectHp: 100,
  perfectReviveHp: 2,
  perfectSpeed: 2.6,
  perfectTelegraphSec: 0.85,
  perfectDamage: 28,
  perfectGridRadius: 2.05,
  perfectCooldown: 1.35,

  mirrorHp: 380,
  mirrorSpeed: 5.5,
  mirrorLightTelegraphSec: 0.48,
  mirrorHeavyTelegraphSec: 0.82,
  mirrorDamage: 22,
  mirrorPhase2PointsTarget: 5,

  banyanHeal: 22,
  waveDamage: 14,
  waveSpeed: 8.5,
  wavePush: 11.0,
  slowFactor: 0.55,
  undertowPull: 3.8,
  warDrumBonus: 1.35,
  warDrumWindowSec: 6.5,
  warDrumHits: 6,
  sleepWellPerLoss: 0.15,
  sleepWellMaxCut: 0.6,

  roomHalfW: 11.0,
  roomHalfH: 7.5,
};

export interface TuneMeta {
  key: keyof MoTuning;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const MO_TUNE_FIELDS: readonly TuneMeta[] = [
  { key: 'playerSpeed', label: 'Move speed', min: 4, max: 12, step: 0.2 },
  { key: 'dashSpeed', label: 'Dash speed', min: 10, max: 30, step: 0.5 },
  { key: 'dashDuration', label: 'Dash sec', min: 0.1, max: 0.35, step: 0.01 },
  { key: 'dashCooldown', label: 'Dash cooldown', min: 0.15, max: 1.0, step: 0.02 },
  { key: 'hitstopLightSec', label: 'Hitstop light (s)', min: 0, max: 0.12, step: 0.005 },
  { key: 'hitstopHeavySec', label: 'Hitstop heavy (s)', min: 0, max: 0.14, step: 0.005 },
  { key: 'shakeLight', label: 'Shake light', min: 0, max: 0.5, step: 0.02 },
  { key: 'shakeHeavy', label: 'Shake heavy', min: 0, max: 0.6, step: 0.02 },
  { key: 'staffSwingDuration', label: 'Staff swing (s)', min: 0.08, max: 0.32, step: 0.01 },
  { key: 'staffRange', label: 'Staff range', min: 1.4, max: 4.0, step: 0.1 },
  { key: 'staffDamage1', label: 'Staff dmg 1', min: 8, max: 40, step: 1 },
  { key: 'hatSpeed', label: 'Hat speed', min: 8, max: 24, step: 0.5 },
  { key: 'hatDamage', label: 'Hat dmg', min: 8, max: 45, step: 1 },
  { key: 'chargeTimeSec', label: 'Charge time (s)', min: 0.2, max: 1.0, step: 0.02 },
  { key: 'chargeDamage', label: 'Charge dmg', min: 20, max: 90, step: 2 },
  { key: 'rollCallTelegraphSec', label: 'Roll Call warn (s)', min: 0.8, max: 1.5, step: 0.02 },
  { key: 'whisperTelegraphSec', label: 'Whisper warn (s)', min: 0.45, max: 1.2, step: 0.02 },
  { key: 'perfectTelegraphSec', label: 'Perfect warn (s)', min: 0.8, max: 1.5, step: 0.02 },
  { key: 'mirrorLightTelegraphSec', label: 'Mirror light warn', min: 0.45, max: 1.2, step: 0.02 },
  { key: 'mirrorHeavyTelegraphSec', label: 'Mirror heavy warn', min: 0.8, max: 1.5, step: 0.02 },
];
