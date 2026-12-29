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

  // ---- Pacing & fairness (Job 206 b) ----
  maxSimultaneousAttackers: number;
  roomEntryGraceSec: number;
  waveBreathSec: number;
  enemyRecoverLightSec: number;
  enemyRecoverHeavySec: number;
  firstRollCallWarnSec: number;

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
  dodgeSlowSec: number;
  bossVulnerableSec: number;
  beautifulHpThreshold: number;
  beautifulScatterSec: number;
  spaghettiHeal: number;
  spaghettiSlowCount: number;
  spaghettiSlowSec: number;
  foreLaunchDist: number;
  foreArcDurSec: number;
  foreArcHeight: number;
  foreImpactDamage: number;
  crayonLifeSec: number;
  crayonHalfWidth: number;
  bossEndingBeatSec: number;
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
  dashSpeed: 21.0,
  dashDuration: 0.22,
  dashCooldown: 0.34,
  dashInvuln: 0.45,
  inputBufferSec: 0.14,

  hitstopLightSec: 0.052,
  hitstopHeavySec: 0.078,
  hitstopKillSec: 0.082,
  shakeLight: 0.14,
  shakeHeavy: 0.28,
  hurtInvulnSec: 1.15,

  maxSimultaneousAttackers: 2,
  roomEntryGraceSec: 2.2,
  waveBreathSec: 3.9,
  enemyRecoverLightSec: 1.1,
  enemyRecoverHeavySec: 1.45,
  firstRollCallWarnSec: 1.35,

  staffSwingDuration: 0.23,
  staffComboWindow: 0.56,
  staffRange: 2.55,
  staffArcRad: 2.15,
  staffDamage1: 16,
  staffDamage2: 18,
  staffDamage3: 26,
  staffSweepRange: 3.35,
  staffSweepDamage: 30,
  staffKnockback: 4.2,

  hatSpeed: 15.5,
  hatMaxDist: 7.4,
  hatRadius: 0.68,
  hatDamage: 18,
  hatCatchWindowSec: 0.34,
  hatCatchMult: 1.5,
  hatCooldown: 0.4,

  chargeTimeSec: 0.46,
  chargeRange: 3.6,
  chargeDamage: 42,
  chargeKnockback: 8.5,

  giftMeterMax: 100,
  giftGainPerHit: 8,
  giftBurstRadius: 4.5,
  giftBurstDamage: 34,

  rollCallHp: 155,
  rollCallSpeed: 2.85,
  rollCallRange: 3.65,
  rollCallTelegraphSec: 0.92,
  rollCallDamage: 12,
  rollCallCooldown: 2.1,

  whisperHp: 38,
  whisperSpeed: 3.3,
  whisperChaseBoost: 1.28,
  whisperScatterSpeed: 3.5,
  whisperTelegraphSec: 0.58,
  whisperDamage: 7,
  whisperCooldown: 1.85,

  perfectHp: 155,
  perfectReviveHp: 2,
  perfectSpeed: 2.2,
  perfectTelegraphSec: 0.96,
  perfectDamage: 15,
  perfectGridRadius: 1.9,
  perfectCooldown: 2.25,

  mirrorHp: 3750,
  mirrorSpeed: 3.9,
  mirrorLightTelegraphSec: 0.58,
  mirrorHeavyTelegraphSec: 0.92,
  mirrorDamage: 10,
  mirrorPhase2PointsTarget: 36,

  banyanHeal: 12,
  waveDamage: 14,
  waveSpeed: 8.5,
  wavePush: 10.5,
  slowFactor: 0.55,
  undertowPull: 3.8,
  warDrumBonus: 1.22,
  warDrumWindowSec: 6.5,
  warDrumHits: 6,
  dodgeSlowSec: 1.15,
  bossVulnerableSec: 1.5,
  beautifulHpThreshold: 30,
  beautifulScatterSec: 4.0,
  spaghettiHeal: 12,
  spaghettiSlowCount: 3,
  spaghettiSlowSec: 3.0,
  foreLaunchDist: 3.6,
  foreArcDurSec: 0.52,
  foreArcHeight: 2.5,
  foreImpactDamage: 22,
  crayonLifeSec: 2.5,
  crayonHalfWidth: 0.36,
  bossEndingBeatSec: 2.0,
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
  { key: 'hurtInvulnSec', label: 'Hurt safety (s)', min: 0.4, max: 1.8, step: 0.05 },
  { key: 'roomEntryGraceSec', label: 'Room grace (s)', min: 1.0, max: 4.0, step: 0.1 },
  { key: 'waveBreathSec', label: 'Wave breath (s)', min: 0.5, max: 4.0, step: 0.1 },
  { key: 'maxSimultaneousAttackers', label: 'Max attackers', min: 1, max: 4, step: 1 },
];
