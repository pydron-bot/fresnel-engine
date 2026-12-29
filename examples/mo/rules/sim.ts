/**
 * Pure TypeScript deterministic fixed-step combat & night simulator for Mơ (Job 206).
 * ZERO Three.js, DOM, or `Math.random()` imports — runs identically in Vitest, Node, WebGPU & WebGL 2.
 */
import { FlowFieldGrid } from '../../../src/ai/flowField';
import { MO_GIFTS, hasWaveHatSynergy } from './gifts';
import { buildRoomFlowField } from './pieces';
import { SeededRng } from './rng';
import { ALL_NIGHT_ROOMS, ROOM_DEFS, buildRoomLayout, generateRoomOrder } from './rooms';
import { DEFAULT_MO_TUNING, type MoTuning } from './tuning';
import {
  EMPTY_INPUT,
  type EnemyKind,
  type EnemyState,
  type GiftId,
  type HitEvent,
  type InputState,
  type MoSaveData,
  type MoState,
  type ProjectileState,
  type RoomKind,
  type WeaponId,
} from './types';

export const MO_DT = 1 / 60;
const NAME_STAGES = ['Mơ', 'Mo', 'M', '…'];

const norm = (x: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? [x / l, z / l, l] : [0, 0, 0];
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class MoSim {
  readonly state: MoState;
  readonly rng: SeededRng;
  tuning: MoTuning;
  flowField: FlowFieldGrid;
  private lastPlayerCellX = -9999;
  private lastPlayerCellZ = -9999;
  private externalViewBounds = false;
  flowFieldRebuilds = 0;

  constructor(seed: number, tuning: Partial<MoTuning> = {}, prior?: { losses?: number; wins?: number; sleepWell?: boolean }) {
    this.rng = new SeededRng(seed);
    this.tuning = { ...DEFAULT_MO_TUNING, ...tuning };
    const order = generateRoomOrder(this.rng);
    this.flowField = new FlowFieldGrid({ minX: -22, minZ: -14, maxX: 22, maxZ: 14, cellSize: 0.5 });
    this.state = {
      seed,
      tick: 0,
      time: 0,
      phase: 'playing',
      roomStep: 0,
      roomOrder: order,
      currentRoom: order[0],
      doorChoices: [],
      giftChoices: [],
      gifts: [],
      giftLevels: {},
      losses: prior?.losses ?? 0,
      wins: prior?.wins ?? 0,
      sleepWell: prior?.sleepWell ?? true,

      px: 0,
      pz: 4.4,
      pvx: 0,
      pvz: 0,
      facingX: 0,
      facingZ: -1,
      hp: this.tuning.playerMaxHp,
      maxHp: this.tuning.playerMaxHp,
      weapon: 'staff',
      nameStages: NAME_STAGES,
      nameStage: 0,
      shellReady: false,
      beautifulUsedRoom: false,
      whisperScatterTimer: 0,
      someoneBesideMeUsed: false,
      spaghettiSlowNext: 0,
      crayonColorIdx: 0,
      crayonLines: [],
      bossEndingTimer: 0,

      hitstopTimer: 0,
      shakeMag: 0,
      shakeX: 0,
      shakeZ: 0,
      hurtInvuln: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: -1,
      attackTimer: 0,
      attackCooldown: 0,
      comboStep: 0,
      comboResetTimer: 0,
      chargeTime: 0,
      hatOut: false,
      hatEmpowered: false,
      hatCooldown: 0,
      hitCount: 0,
      warDrumTimer: 0,
      warDrumLeft: 0,
      giftMeter: 35,
      bufferedAttack: 0,
      bufferedDash: 0,
      bufferedThrow: 0,
      playerFlash: 0,

      bossScorePlayer: 0,
      bossScoreMirror: 0,
      lastPlayerMove: '',
      lastMirrorMove: '',

      roomHalfW: this.tuning.roomHalfW,
      roomHalfH: this.tuning.roomHalfH,
      pieceIds: [],
      props: [],
      pickups: [],
      viewBounds: { minX: -11, maxX: 11, minZ: -7.5, maxZ: 7.5 },
      obstacles: [],
      lanes: [],
      enemies: [],
      pendingWaves: [],
      waveBreathTimer: 0,
      roomEntryTimer: 0,
      rollCallWarnedOnce: false,
      projectiles: [],
      decoys: [],
      roomClearTime: 0,
      roomCleared: false,
      roomMessage: '',
      nextEntityId: 1,
      events: [],
      totalKills: 0,
      totalDamageTaken: 0,
      totalDamageDealt: 0,
    };
    this.enterRoom(order[0]);
  }

  private emit(kind: HitEvent['kind'], x: number, z: number, heavy: boolean, amount: number) {
    this.state.events.push({ tick: this.state.tick, kind, x, z, heavy, amount });
    if (this.state.events.length > 48) this.state.events.shift();
  }

  private hasGift(id: GiftId): boolean {
    return this.state.gifts.includes(id);
  }

  private giftMult(id: GiftId): number {
    return this.state.giftLevels[id] ?? 1;
  }

  private dmgMult(): number {
    let m = 1.0;
    if (this.state.warDrumLeft > 0) m *= this.tuning.warDrumBonus * this.giftMult('warDrum');
    // Roll Call strips accent then letters; each lost piece weakens powers until Roll Call is beaten!
    if (this.state.nameStage > 0) m *= Math.max(0.58, 1 - this.state.nameStage * 0.14);
    return m;
  }

  private enterRoom(kind: RoomKind) {
    const s = this.state;
    s.currentRoom = kind;
    const layout = buildRoomLayout(kind, this.rng);
    s.roomHalfW = layout.halfW;
    s.roomHalfH = layout.halfH;
    s.pieceIds = layout.pieceIds;
    s.props = layout.props;
    s.pickups = layout.pickups;
    s.obstacles = layout.obstacles;
    s.lanes = layout.lanes;
    s.roomMessage = layout.message;
    this.flowField = buildRoomFlowField(layout.halfW, layout.halfH, layout.obstacles);
    this.lastPlayerCellX = -9999;
    this.lastPlayerCellZ = -9999;
    s.enemies = [];
    s.pendingWaves = [];
    s.waveBreathTimer = 0;
    s.roomEntryTimer = this.tuning.roomEntryGraceSec;
    s.projectiles = [];
    s.decoys = [];
    s.hatOut = false;
    s.px = 0;
    s.pz = kind === 'mirror_stage' ? 4.4 : 2.8;
    s.pvx = 0;
    s.pvz = 0;
    s.facingX = 0;
    s.facingZ = -1;
    if (!this.externalViewBounds) {
      s.viewBounds = { minX: s.px - 10.5, maxX: s.px + 10.5, minZ: s.pz - 6.8, maxZ: s.pz + 6.8 };
    }
    this.updateFlowFieldIfPlayerMoved();
    s.roomCleared = false;
    s.roomClearTime = 0;
    s.shellReady = this.hasGift('shell');
    s.beautifulUsedRoom = false;
    s.whisperScatterTimer = 0;
    s.crayonLines = [];
    s.bossEndingTimer = 0;
    s.bossScorePlayer = 0;
    s.bossScoreMirror = 0;

    if (!ROOM_DEFS[kind].fight) {
      s.roomCleared = true;
      if (kind === 'chapel') {
        // Quiet · candles and a bell: always free full rest, no gift choice, nothing sold!
        s.hp = s.maxHp;
        this.openDoorChoice();
        return;
      }
      if (kind === 'laughing_pavilion') {
        s.hp = Math.min(s.maxHp, s.hp + 30);
      }
      this.openGiftChoice();
      return;
    }

    if (kind === 'mirror_stage') {
      const boss = this.spawnEnemy('mirror_girl', 0, -3.2);
      if (s.spaghettiSlowNext > 0) {
        boss.slowTimer = Math.max(boss.slowTimer, this.tuning.spaghettiSlowSec);
        s.spaghettiSlowNext = 0;
      }
      s.enemies.push(boss);
      return;
    }

    // Job 206 c: crisp enemies (2–3 hits Whispers, 8–10 RC/PS) in 4–6 lively swarm waves (up to 10 active, <= 2 attacking)!
    const step = s.roomStep;
    const waves: EnemyKind[][] =
      step === 0
        ? [
            ['whisper'],
            ['whisper', 'whisper'],
            ['whisper', 'whisper', 'whisper'],
            ['whisper', 'whisper', 'whisper', 'whisper', 'whisper'],
            ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
          ]
        : step === 1
          ? [
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper'],
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper'],
              ['perfect_score', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper'],
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score'],
              ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
            ]
          : step === 2
            ? [
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score', 'roll_call'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
              ]
            : [
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'roll_call'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
                ['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call', 'perfect_score'],
              ];
    this.spawnWave(waves[0]);
    if (s.spaghettiSlowNext > 0) {
      const count = Math.min(s.spaghettiSlowNext, s.enemies.length);
      for (let i = 0; i < count; i++) {
        s.enemies[i].slowTimer = Math.max(s.enemies[i].slowTimer, this.tuning.spaghettiSlowSec);
      }
      s.spaghettiSlowNext = 0;
    }
    s.pendingWaves = waves.slice(1);
  }

  /** Recompute the coarse `0.5 m` flow field ONLY when Mơ enters a different grid cell. */
  private updateFlowFieldIfPlayerMoved() {
    const c = this.flowField.worldToCell(this.state.px, this.state.pz);
    if (c.cx === this.lastPlayerCellX && c.cz === this.lastPlayerCellZ) return;
    this.lastPlayerCellX = c.cx;
    this.lastPlayerCellZ = c.cz;
    this.flowField.computeField(this.state.px, this.state.pz);
    this.flowFieldRebuilds++;
  }

  /** Set the visible ground rectangle from the active camera (ensures nobody strikes from off-screen). */
  setViewBounds(minX: number, maxX: number, minZ: number, maxZ: number) {
    this.externalViewBounds = true;
    const vb = this.state.viewBounds;
    vb.minX = minX;
    vb.maxX = maxX;
    vb.minZ = minZ;
    vb.maxZ = maxZ;
  }

  private spawnWave(kinds: EnemyKind[]) {
    const s = this.state;
    const hw = s.roomHalfW;
    const hh = s.roomHalfH;
    this.updateFlowFieldIfPlayerMoved();
    for (let i = 0; i < kinds.length && s.enemies.length < 10; i++) {
      let rx = s.px;
      let rz = s.pz - 8.5;
      let placed = false;
      // Spawn waves 7–11 m from Mơ on valid reachable non-blocked cells inside the room!
      const baseAngle = (i / Math.max(1, kinds.length)) * Math.PI * 2 + this.rng.range(-0.25, 0.25);
      for (let attempt = 0; attempt < 24; attempt++) {
        const a = baseAngle + attempt * 0.43;
        const d = this.rng.range(7.0, 11.0);
        const cx = clamp(s.px + Math.cos(a) * d, -hw + 1.8, hw - 1.8);
        const cz = clamp(s.pz + Math.sin(a) * d, -hh + 1.8, hh - 1.8);
        const actualDist = Math.hypot(cx - s.px, cz - s.pz);
        if (actualDist < 6.8 && attempt < 18) continue;
        if (this.flowField.isBlocked(cx, cz) || !this.flowField.isReachable(cx, cz)) continue;
        const tooCloseObs = s.obstacles.some(
          (o) => (o.kind === 'block' || o.kind === 'desk' || o.kind === 'fire') && Math.abs(cx - o.x) < o.hw + 0.9 && Math.abs(cz - o.z) < o.hh + 0.9,
        );
        if (tooCloseObs) continue;
        rx = cx;
        rz = cz;
        placed = true;
        break;
      }
      if (!placed) {
        rx = clamp(s.px + Math.cos(baseAngle) * 7.2, -hw + 2.0, hw - 2.0);
        rz = clamp(s.pz + Math.sin(baseAngle) * 7.2, -hh + 2.0, hh - 2.0);
      }
      const e = this.spawnEnemy(kinds[i], rx, rz);
      this.resolveObstacles(e, 'enemy');
      s.enemies.push(e);
    }
  }

  private spawnEnemy(kind: EnemyKind, x: number, z: number): EnemyState {
    const t = this.tuning;
    const hp =
      kind === 'roll_call' ? t.rollCallHp
        : kind === 'whisper' ? t.whisperHp
          : kind === 'perfect_score' ? t.perfectHp
            : t.mirrorHp;
    const radius =
      kind === 'perfect_score' ? 0.72
        : kind === 'roll_call' ? 0.56
          : kind === 'mirror_girl' ? 0.5
            : 0.38;
    return {
      id: this.state.nextEntityId++,
      kind,
      x,
      z,
      vx: 0,
      vz: 0,
      facingX: 0,
      facingZ: 1,
      radius,
      hp,
      maxHp: hp,
      revived: false,
      slowTimer: 0,
      hitFlash: 0,
      state: 'chase',
      stateTimer: 0,
      cooldown: this.rng.range(0.25, 0.9),
      phase: 1,
      moveIndex: 0,
      vulnerableTimer: 0,
    };
  }

  private openGiftChoice() {
    const s = this.state;
    const pool = MO_GIFTS.map((g) => g.id).filter((id) => !s.gifts.includes(id));
    if (!pool.length) {
      this.openDoorChoice();
      return;
    }
    s.giftChoices = this.rng.shuffle(pool).slice(0, Math.min(3, pool.length));
    s.phase = 'gift_choice';
  }

  private openDoorChoice() {
    const s = this.state;
    if (s.roomStep >= 4) {
      s.doorChoices = ['mirror_stage'];
      s.phase = 'door_choice';
      return;
    }
    const nextPlanned = s.roomOrder[s.roomStep + 1];
    const altPool = ALL_NIGHT_ROOMS.filter((r) => r !== nextPlanned && r !== s.currentRoom);
    const alt = this.rng.pick(altPool);
    s.doorChoices = [nextPlanned, alt];
    s.phase = 'door_choice';
  }

  choose(index: number) {
    const s = this.state;
    if (s.phase === 'gift_choice') {
      const pick = s.giftChoices[clamp(index, 0, s.giftChoices.length - 1)];
      if (pick) {
        s.gifts.push(pick);
        s.giftLevels[pick] = 1.0;
        if (pick === 'shell') s.shellReady = true;
        if (pick === 'knowThatName') s.nameStage = 0;
        this.emit('gift', s.px, s.pz, true, index);
      }
      s.giftChoices = [];
      this.openDoorChoice();
      return;
    }
    if (s.phase === 'door_choice') {
      const room = s.doorChoices[clamp(index, 0, s.doorChoices.length - 1)];
      if (!room) return;
      s.roomStep++;
      s.doorChoices = [];
      s.phase = 'playing';
      this.enterRoom(room);
    }
  }

  /** Export save snapshot (persisted after every room). */
  toSaveData(): MoSaveData {
    const s = this.state;
    return {
      version: 1,
      losses: s.losses,
      wins: s.wins,
      seed: s.seed,
      roomStep: s.roomStep,
      roomOrder: [...s.roomOrder],
      hp: Math.round(s.hp),
      weapon: s.weapon,
      gifts: [...s.gifts],
    };
  }

  step(rawInput: Partial<InputState>, dt = MO_DT) {
    const input: InputState = { ...EMPTY_INPUT, ...rawInput };
    const s = this.state;
    const t = this.tuning;
    s.tick++;
    s.time += dt;
    s.events = [];

    if (s.phase === 'gift_choice' || s.phase === 'door_choice') {
      if (input.chooseIndex >= 0) this.choose(input.chooseIndex);
      return;
    }
    if (s.phase !== 'playing') return;

    // Decay camera shake even during hitstop so impacts feel crisp and alive.
    if (s.shakeMag > 0.002) {
      s.shakeX = (this.rng.next() * 2 - 1) * s.shakeMag;
      s.shakeZ = (this.rng.next() * 2 - 1) * s.shakeMag;
      s.shakeMag *= Math.exp(-18 * dt);
    } else {
      s.shakeMag = s.shakeX = s.shakeZ = 0;
    }

    // Buffer buttons during hitstop so no press is ever dropped!
    if (input.attackPressed) s.bufferedAttack = t.inputBufferSec;
    if (input.dashPressed) s.bufferedDash = t.inputBufferSec;
    if (input.throwPressed) s.bufferedThrow = t.inputBufferSec;
    s.bufferedAttack = Math.max(0, s.bufferedAttack - dt);
    s.bufferedDash = Math.max(0, s.bufferedDash - dt);
    s.bufferedThrow = Math.max(0, s.bufferedThrow - dt);

    // Hitstop pauses actor/enemy motion briefly on hit impact (50–80 ms), while dash-cancel remains instant next tick!
    if (s.hitstopTimer > 0) {
      s.hitstopTimer = Math.max(0, s.hitstopTimer - dt);
      if (input.dashPressed && s.dashCooldown <= 0) {
        s.hitstopTimer = 0;
      } else {
        return;
      }
    }

    // Weapon swap
    if (input.switchWeaponPressed) {
      s.weapon = s.weapon === 'staff' ? 'hat' : 'staff';
    }

    // Aim direction (uses stick/mouse aim or gentle auto-aim toward closest living enemy).
    const [mx, mz, ml] = norm(input.moveX, input.moveZ);
    const [axIn, azIn, alIn] = norm(input.aimX, input.aimZ);
    if (alIn > 0.1) {
      s.facingX = axIn;
      s.facingZ = azIn;
    } else if (ml > 0.1) {
      const target = this.nearestEnemy(s.px, s.pz, 9.5);
      if (target) {
        const [tx, tz] = norm(target.x - s.px, target.z - s.pz);
        s.facingX = tx;
        s.facingZ = tz;
      } else {
        s.facingX = mx;
        s.facingZ = mz;
      }
    }

    // Quiet 2 s ending beat after taking Mirror Girl's hand ("You're beautiful.").
    if (s.bossEndingTimer > 0) {
      s.bossEndingTimer = Math.max(0, s.bossEndingTimer - dt);
      if (s.bossEndingTimer === 0) {
        s.wins++;
        s.phase = 'woke_won';
        s.roomMessage = 'She takes your hand. Morning light comes through the curtains.';
        this.emit('wake', s.px, s.pz, true, 1);
      }
      return;
    }

    // Timers
    s.hurtInvuln = Math.max(0, s.hurtInvuln - dt);
    s.roomEntryTimer = Math.max(0, s.roomEntryTimer - dt);
    s.whisperScatterTimer = Math.max(0, s.whisperScatterTimer - dt);
    s.dashCooldown = Math.max(0, s.dashCooldown - dt);
    s.attackTimer = Math.max(0, s.attackTimer - dt);
    s.attackCooldown = Math.max(0, s.attackCooldown - dt);
    s.comboResetTimer = Math.max(0, s.comboResetTimer - dt);
    s.hatCooldown = Math.max(0, s.hatCooldown - dt);
    s.playerFlash = Math.max(0, s.playerFlash - dt);
    if (s.comboResetTimer <= 0) s.comboStep = 0;
    if (s.warDrumTimer > 0) {
      s.warDrumTimer = Math.max(0, s.warDrumTimer - dt);
      if (s.warDrumTimer === 0) s.warDrumLeft = 0;
    }

    // ---- DASH (cancels ANY attack or charge immediately on the very next tick!) ----
    if (s.bufferedDash > 0 && s.dashCooldown <= 0) {
      s.bufferedDash = 0;
      s.attackTimer = 0;
      s.attackCooldown = 0;
      s.chargeTime = 0;
      s.dashTimer = t.dashDuration;
      s.dashCooldown = t.dashCooldown;
      s.hurtInvuln = Math.max(s.hurtInvuln, t.dashInvuln);
      s.dashDirX = ml > 0.1 ? mx : s.facingX;
      s.dashDirZ = ml > 0.1 ? mz : s.facingZ;
      this.emit('dash', s.px, s.pz, false, 0);
      this.recordBossMove('player', 'dash');

      // Well-timed dash slows any threatening attacker for 1 s (+ opens 2x damage window on boss!).
      for (const e of s.enemies) {
        if (!e.telegraph) continue;
        const frac = e.telegraph.elapsed / Math.max(0.05, e.telegraph.duration);
        const near = Math.hypot(s.px - e.telegraph.x, s.pz - e.telegraph.z) <= Math.max(e.telegraph.radius, e.telegraph.length) + 1.9;
        if (near && frac >= 0.28) {
          e.slowTimer = Math.max(e.slowTimer, t.dodgeSlowSec);
          if (e.kind === 'mirror_girl') e.vulnerableTimer = Math.max(e.vulnerableTimer, t.bossVulnerableSec);
        }
      }

      // Gifts triggered on dash:
      if (this.hasGift('colorWithMe')) {
        const len = 3.8;
        s.crayonLines.push({
          x1: clamp(s.px - s.dashDirX * 0.3, -s.roomHalfW + 0.5, s.roomHalfW - 0.5),
          z1: clamp(s.pz - s.dashDirZ * 0.3, -s.roomHalfH + 0.5, s.roomHalfH - 0.5),
          x2: clamp(s.px + s.dashDirX * len, -s.roomHalfW + 0.5, s.roomHalfW - 0.5),
          z2: clamp(s.pz + s.dashDirZ * len, -s.roomHalfH + 0.5, s.roomHalfH - 0.5),
          colorIndex: s.crayonColorIdx,
          life: t.crayonLifeSec,
        });
        if (s.crayonLines.length > 6) s.crayonLines.shift();
        s.crayonColorIdx = ((s.crayonColorIdx + 1) % 4) as 0 | 1 | 2 | 3;
      }
      if (this.hasGift('tallTale')) {
        s.decoys.push({ x: s.px, z: s.pz, life: 2.6 });
      }
      if (this.hasGift('risingWater')) {
        this.spawnProjectile('player', 'wave', s.px, s.pz, s.dashDirX, s.dashDirZ, t.waveSpeed, t.waveDamage * this.giftMult('risingWater'), 0.85, 0.72, false, 0);
        if (hasWaveHatSynergy(s.gifts)) {
          // Pair synergy: Rising Water + Turtle's Claw spawns flying hats from the wave!
          this.spawnProjectile('player', 'hat', s.px, s.pz, s.dashDirX, s.dashDirZ, t.hatSpeed, t.hatDamage * 0.8, 0.75, t.hatRadius * 0.8, false, 0.2);
        }
      }
    }

    // ---- Player movement ----
    if (s.dashTimer > 0) {
      s.dashTimer = Math.max(0, s.dashTimer - dt);
      s.pvx = s.dashDirX * t.dashSpeed;
      s.pvz = s.dashDirZ * t.dashSpeed;
    } else {
      const slow = s.chargeTime > 0.08 ? 0.52 : s.attackTimer > 0 ? 0.65 : 1.0;
      s.pvx = mx * t.playerSpeed * slow;
      s.pvz = mz * t.playerSpeed * slow;
    }
    s.px = clamp(s.px + s.pvx * dt, -s.roomHalfW + t.playerRadius, s.roomHalfW - t.playerRadius);
    s.pz = clamp(s.pz + s.pvz * dt, -s.roomHalfH + t.playerRadius, s.roomHalfH - t.playerRadius);
    this.resolveObstacles(s, 'player');
    this.updateFlowFieldIfPlayerMoved();

    // Small off-path pickups (health / memory note)
    for (const pk of s.pickups) {
      if (pk.collected) continue;
      if (Math.hypot(pk.x - s.px, pk.z - s.pz) <= 1.25) {
        pk.collected = true;
        if (pk.kind === 'health') s.hp = Math.min(s.maxHp, s.hp + 10);
        s.roomMessage = pk.note;
        this.emit('catch', pk.x, pk.z, false, 1);
      }
    }

    // ---- Mirror Girl Phase 3: offer a hand (no hit — hold a quiet 2 s beat, then wake!) ----
    const mirror = s.enemies.find((e) => e.kind === 'mirror_girl' && e.state === 'offer_hand');
    if (mirror) {
      const md = Math.hypot(mirror.x - s.px, mirror.z - s.pz);
      if (md < 1.4 || (md < 2.2 && (input.interactPressed || input.attackPressed))) {
        s.bossEndingTimer = t.bossEndingBeatSec;
        s.roomMessage = "You're beautiful.";
        this.emit('catch', mirror.x, mirror.z, true, 1);
        return;
      }
    }

    // ---- Charged attack (hold Attack) & primary attack (next-frame response!) ----
    if (input.attackHeld && s.dashTimer <= 0 && !mirror) {
      s.chargeTime += dt;
    } else if (!input.attackHeld && s.chargeTime >= t.chargeTimeSec && s.dashTimer <= 0 && !mirror) {
      this.performChargedAttack();
      s.chargeTime = 0;
    } else if (!input.attackHeld) {
      s.chargeTime = 0;
    }

    if (s.bufferedAttack > 0 && s.attackCooldown <= 0 && s.dashTimer <= 0 && !mirror) {
      s.bufferedAttack = 0;
      if (s.weapon === 'hat') {
        this.performThrow();
      } else {
        this.performStaffSwing();
      }
    }

    if (s.bufferedThrow > 0 && s.hatCooldown <= 0 && s.dashTimer <= 0 && !mirror) {
      s.bufferedThrow = 0;
      this.performThrow();
    }

    // ---- Gift active burst ----
    if (input.giftPressed && s.giftMeter >= t.giftMeterMax && !mirror) {
      s.giftMeter = 0;
      this.emit('gift', s.px, s.pz, true, t.giftBurstDamage);
      s.shakeMag = Math.max(s.shakeMag, t.shakeHeavy);
      s.hitstopTimer = Math.max(s.hitstopTimer, t.hitstopHeavySec);
      for (const e of s.enemies) {
        const dx = e.x - s.px;
        const dz = e.z - s.pz;
        const d = Math.hypot(dx, dz);
        if (d <= t.giftBurstRadius + e.radius) {
          this.damageEnemy(e, t.giftBurstDamage * this.dmgMult(), dx / (d || 1), dz / (d || 1), t.staffKnockback * 1.4, true);
          e.slowTimer = Math.max(e.slowTimer, 2.2);
        }
      }
    }

    // ---- Update projectiles, decoys, crayon lines, hazard lanes, enemies ----
    s.crayonLines = s.crayonLines.filter((c) => {
      c.life -= dt;
      return c.life > 0;
    });
    this.updateProjectiles(dt);
    this.updateDecoys(dt);
    this.updateHazardLanes(dt);
    this.updateEnemies(dt);
    this.pruneDeadEnemies();

    if (s.lastPlayerMove && s.phase === 'playing') {
      // Keep Mirror Girl Phase 2 exciting: summon occasional whisper echoes when field clears!
      const boss = s.enemies.find((e) => e.kind === 'mirror_girl' && e.phase === 2);
      if (boss && s.enemies.length === 1 && s.tick % 900 === 0) {
        this.spawnWave(['whisper', 'whisper', 'whisper', 'whisper', 'whisper']);
      }
    }
    // Check room clear (spawn next wave after a calm breath!)
    if (!s.roomCleared && s.enemies.length === 0) {
      if (s.pendingWaves.length > 0) {
        if (s.waveBreathTimer <= 0) {
          s.waveBreathTimer = t.waveBreathSec;
          return;
        }
        s.waveBreathTimer = Math.max(0, s.waveBreathTimer - dt);
        if (s.waveBreathTimer <= 0) {
          const nextWave = s.pendingWaves.shift()!;
          this.spawnWave(nextWave);
          s.roomEntryTimer = Math.max(s.roomEntryTimer, 1.0);
          this.emit('phase', s.px, s.pz, false, 2);
        }
        return;
      }
      s.roomCleared = true;
      s.roomClearTime = s.time;
      s.hp = Math.min(s.maxHp, s.hp + 16); // gentle breather between rooms
      if (this.hasGift('banyanLeaf')) {
        s.hp = Math.min(s.maxHp, s.hp + t.banyanHeal * this.giftMult('banyanLeaf'));
      }
      if (this.hasGift('spaghettiNight')) {
        s.hp = Math.min(s.maxHp, s.hp + t.spaghettiHeal);
        s.spaghettiSlowNext = t.spaghettiSlowCount;
      }
      if (this.hasGift('warDrum')) {
        s.warDrumLeft = t.warDrumHits;
        s.warDrumTimer = t.warDrumWindowSec;
      }
      if (s.currentRoom !== 'mirror_stage') {
        this.openGiftChoice();
      }
    }
  }

  private lastBossPointTime = -10;
  private recordBossMove(who: 'player' | 'mirror', move: string) {
    const s = this.state;
    const boss = s.enemies.find((e) => e.kind === 'mirror_girl');
    if (!boss || boss.phase !== 2) return;
    if (who === 'mirror') {
      s.lastMirrorMove = move;
    } else {
      if (s.time - this.lastBossPointTime < 2.2) return;
      this.lastBossPointTime = s.time;
      if (move === s.lastMirrorMove || move === s.lastPlayerMove) {
        s.bossScoreMirror++;
      } else {
        s.bossScorePlayer++;
      }
      s.lastPlayerMove = move;
      if (s.bossScorePlayer >= this.tuning.mirrorPhase2PointsTarget && boss.phase === 2) {
        boss.phase = 3;
        boss.state = 'offer_hand';
        boss.telegraph = undefined;
        boss.hp = Math.min(boss.hp, 1);
        this.emit('phase', boss.x, boss.z, true, 3);
      }
    }
  }

  private performStaffSwing() {
    const s = this.state;
    const t = this.tuning;
    const step = s.comboStep;
    const isSweep = step === 2;
    s.comboStep = (step + 1) % 3;
    s.comboResetTimer = t.staffComboWindow;
    s.attackTimer = t.staffSwingDuration * (isSweep ? 1.25 : 1.0);
    s.attackCooldown = t.staffSwingDuration * (isSweep ? 1.35 : 0.92);
    const range = isSweep ? t.staffSweepRange : t.staffRange;
    const dmg = (step === 0 ? t.staffDamage1 : step === 1 ? t.staffDamage2 : t.staffSweepDamage) * this.dmgMult();
    const arc = isSweep ? Math.PI * 1.45 : t.staffArcRad;
    this.recordBossMove('player', isSweep ? 'sweep' : 'swing');

    s.hitCount++;
    const repeat = this.hasGift('twoAsOne') && s.hitCount % 3 === 0;
    if (repeat) {
      this.spawnProjectile('player', 'shadow_slash', s.px + s.facingX * 0.7, s.pz + s.facingZ * 0.7, s.facingX, s.facingZ, 9.5, dmg * 0.65 * this.giftMult('twoAsOne'), 0.28, 0.85, true, 0);
    }

    let hitAny = false;
    for (const e of s.enemies) {
      const dx = e.x - s.px;
      const dz = e.z - s.pz;
      const d = Math.hypot(dx, dz);
      if (d > range + e.radius) continue;
      const dot = (dx * s.facingX + dz * s.facingZ) / (d || 1);
      if (d < 0.95 || Math.acos(clamp(dot, -1, 1)) <= arc * 0.5) {
        this.damageEnemy(e, dmg * (repeat ? 1.25 : 1), dx / (d || 1), dz / (d || 1), t.staffKnockback, isSweep || repeat);
        hitAny = true;
      }
    }
    // Check awnings (4 AM market!).
    for (const o of s.obstacles) {
      if (o.kind !== 'awning' || o.fallen) continue;
      if (Math.hypot(o.x - s.px, o.z - s.pz) <= range + o.hw) {
        this.dropAwning(o);
      }
    }
    if (hitAny) {
      s.hitstopTimer = Math.max(s.hitstopTimer, isSweep ? t.hitstopHeavySec : t.hitstopLightSec);
      s.shakeMag = Math.max(s.shakeMag, isSweep ? t.shakeHeavy : t.shakeLight);
    }
    if (s.warDrumLeft > 0) s.warDrumLeft--;
  }

  private performChargedAttack() {
    const s = this.state;
    const t = this.tuning;
    s.attackTimer = 0.22;
    s.attackCooldown = 0.28;
    const dmg = t.chargeDamage * this.dmgMult();
    this.recordBossMove('player', 'charge');
    let hitAny = false;
    for (const e of s.enemies) {
      const dx = e.x - s.px;
      const dz = e.z - s.pz;
      const d = Math.hypot(dx, dz);
      if (d <= t.chargeRange + e.radius) {
        const nx = dx / (d || 1);
        const nz = dz / (d || 1);
        this.damageEnemy(e, dmg, nx, nz, t.chargeKnockback, true);
        // Paps · Fore!: launch light enemies (Whispers) 3–4 m in a high arc with a clean "tock"!
        if (this.hasGift('fore') && e.kind === 'whisper' && e.hp > 0) {
          const launchSpd = t.foreLaunchDist / Math.max(0.2, t.foreArcDurSec);
          e.arcDur = t.foreArcDurSec;
          e.arcTimer = t.foreArcDurSec;
          e.arcHeight = t.foreArcHeight;
          e.arcHitIds = [];
          e.vx = nx * launchSpd;
          e.vz = nz * launchSpd;
          e.telegraph = undefined;
          e.state = 'chase';
          this.emit('fore_tock', e.x, e.z, true, 0);
        }
        hitAny = true;
      }
    }
    for (const o of s.obstacles) {
      if (o.kind === 'awning' && !o.fallen && Math.hypot(o.x - s.px, o.z - s.pz) <= t.chargeRange + o.hw) {
        this.dropAwning(o);
      }
    }
    if (hitAny) {
      s.hitstopTimer = Math.max(s.hitstopTimer, t.hitstopHeavySec);
      s.shakeMag = Math.max(s.shakeMag, t.shakeHeavy);
    }
  }

  private performThrow() {
    const s = this.state;
    const t = this.tuning;
    if (s.hatOut && s.weapon === 'hat') return;
    s.hatCooldown = t.hatCooldown;
    s.hatOut = true;
    const empowered = s.hatEmpowered;
    s.hatEmpowered = false;
    const mult = (empowered ? t.hatCatchMult : 1.0) * this.dmgMult();
    this.recordBossMove('player', 'throw');
    this.emit('throw', s.px, s.pz, empowered, 0);

    const hasSplit = this.hasGift('turtleClaw');
    const angles = hasSplit ? [-0.24, 0, 0.24] : [0];
    // Split hats fan wide across swarms at 0.34x damage each (~1.02x total damage, great crowd spread!).
    const splitScale = hasSplit ? 0.34 : 1.0;
    for (const a of angles) {
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const dx = s.facingX * cs - s.facingZ * sn;
      const dz = s.facingX * sn + s.facingZ * cs;
      this.spawnProjectile('player', 'hat', s.px + dx * 0.5, s.pz + dz * 0.5, dx, dz, t.hatSpeed, t.hatDamage * mult * splitScale, 1.05, t.hatRadius, empowered, a === 0 ? 0.3 : Math.sign(a) * 0.55);
    }
  }

  private dropAwning(o: MoState['obstacles'][number]) {
    o.fallen = true;
    this.emit('awning_drop', o.x, o.z, true, 48);
    this.state.shakeMag = Math.max(this.state.shakeMag, this.tuning.shakeHeavy);
    for (const e of this.state.enemies) {
      if (Math.abs(e.x - o.x) < o.hw + 1.4 && Math.abs(e.z - o.z) < o.hh + 1.4) {
        this.damageEnemy(e, 48, 0, 0, 0, true);
      }
    }
  }

  private spawnProjectile(
    owner: ProjectileState['owner'],
    kind: ProjectileState['kind'],
    x: number,
    z: number,
    dx: number,
    dz: number,
    speed: number,
    damage: number,
    maxLife: number,
    radius: number,
    empowered: boolean,
    curveSign: number,
  ) {
    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner,
      kind,
      x,
      z,
      vx: dx * speed,
      vz: dz * speed,
      radius,
      damage,
      life: maxLife,
      maxLife,
      returning: false,
      catchable: false,
      catchTimer: 0,
      empowered,
      hitIds: [],
      curveSign,
    });
  }

  private updateProjectiles(dt: number) {
    const s = this.state;
    const t = this.tuning;
    const keep: ProjectileState[] = [];
    for (const p of s.projectiles) {
      p.life -= dt;
      if (p.kind === 'hat' || p.kind === 'mirror_hat') {
        if (!p.returning && (p.life < p.maxLife * 0.52 || Math.hypot(p.x - s.px, p.z - s.pz) > t.hatMaxDist)) {
          p.returning = true;
          p.hitIds = [];
          p.catchable = p.owner === 'player';
          p.catchTimer = t.hatCatchWindowSec + 0.35;
        }
        if (p.returning && p.owner === 'player') {
          const [rx, rz, dist] = norm(s.px - p.x, s.pz - p.z);
          if (dist < 4.5 && p.catchTimer > 0) {
            p.catchTimer = Math.max(0, p.catchTimer - dt);
            if (p.catchTimer === 0) p.catchable = false;
          }
          p.vx = rx * t.hatSpeed * 1.15;
          p.vz = rz * t.hatSpeed * 1.15;
          if (dist < t.playerRadius + p.radius * 0.85) {
            if (p.catchable) {
              s.hatEmpowered = true;
              this.emit('catch', s.px, s.pz, true, 1);
            }
            continue;
          }
        } else if (!p.returning) {
          // Gentle curve on the leaf hat flight.
          const c = p.curveSign * 1.6 * dt;
          const nvx = p.vx * Math.cos(c) - p.vz * Math.sin(c);
          const nvz = p.vx * Math.sin(c) + p.vz * Math.cos(c);
          p.vx = nvx;
          p.vz = nvz;
        }
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.owner === 'player') {
        for (const e of s.enemies) {
          if (p.hitIds.includes(e.id)) continue;
          if (Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius) {
            p.hitIds.push(e.id);
            const [kx, kz] = norm(p.vx, p.vz);
            this.damageEnemy(e, p.damage, kx, kz, p.kind === 'wave' ? t.wavePush : t.staffKnockback * 0.7, p.empowered);
            if (p.kind === 'wave') e.slowTimer = Math.max(e.slowTimer, 2.0);
          }
        }
        for (const o of s.obstacles) {
          if (o.kind === 'awning' && !o.fallen && Math.abs(p.x - o.x) < o.hw + p.radius && Math.abs(p.z - o.z) < o.hh + p.radius) {
            this.dropAwning(o);
          }
        }
      } else {
        if (Math.hypot(s.px - p.x, s.pz - p.z) <= t.playerRadius + p.radius) {
          this.damagePlayer(p.damage, 'mirror_hat', p.x, p.z);
          continue;
        }
      }

      if (p.life > 0) keep.push(p);
    }
    s.projectiles = keep;
    s.hatOut = keep.some((p) => p.owner === 'player' && p.kind === 'hat');
  }

  private updateDecoys(dt: number) {
    this.state.decoys = this.state.decoys.filter((d) => {
      d.life -= dt;
      return d.life > 0;
    });
  }

  private updateHazardLanes(dt: number) {
    const s = this.state;
    const t = this.tuning;
    for (const lane of s.lanes) {
      lane.x += lane.speed * dt;
      if (lane.speed > 0 && lane.x > s.roomHalfW + 3) lane.x = -s.roomHalfW - 3;
      if (lane.speed < 0 && lane.x < -s.roomHalfW - 3) lane.x = s.roomHalfW + 3;
      if (Math.abs(s.px - lane.x) < lane.halfLen + t.playerRadius && Math.abs(s.pz - lane.z) < lane.halfWidth + t.playerRadius) {
        this.damagePlayer(6, 'motorbike', lane.x, lane.z);
      }
    }
  }

  private damageEnemy(e: EnemyState, dmg: number, kx: number, kz: number, knock: number, heavy: boolean) {
    if (e.state === 'offer_hand') return;
    const s = this.state;
    const vulnMult = e.vulnerableTimer > 0 ? 2.0 : 1.0; // Double damage on dodge openings!
    const finalDmg = dmg * vulnMult;
    e.hp -= finalDmg;
    e.hitFlash = 0.12;
    const poise = e.state === 'windup' && (e.kind === 'perfect_score' || e.kind === 'mirror_girl' || e.kind === 'roll_call') ? 0.25 : 1.0;
    e.vx += kx * knock * poise;
    e.vz += kz * knock * poise;
    s.totalDamageDealt += finalDmg;
    s.giftMeter = Math.min(this.tuning.giftMeterMax, s.giftMeter + this.tuning.giftGainPerHit);
    this.emit('enemy_hit', e.x, e.z, heavy || vulnMult > 1, finalDmg);

    // Perfect Score stands back up once with 2 HP!
    if (e.kind === 'perfect_score' && e.hp <= 0 && !e.revived) {
      e.revived = true;
      e.hp = this.tuning.perfectReviveHp;
      this.emit('revive', e.x, e.z, true, e.hp);
    }

    // Mirror Girl phase transitions (keep her in Phase 2 until variety points OR low HP so all 3 phases are seen!).
    if (e.kind === 'mirror_girl') {
      if (e.phase === 1 && e.hp <= e.maxHp * 0.80 && e.moveIndex < 50) {
        e.moveIndex += 50; // brief Phase 1 opening wave so Mirror stage lasts ~90-115 s without sponge HP!
        this.spawnWave(['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper']);
      } else if (e.phase === 1 && e.hp <= e.maxHp * 0.60) {
        e.phase = 2;
        e.telegraph = undefined;
        e.state = 'recover';
        e.stateTimer = 0.85;
        // Phase 2 summons a paper-mouth echo swarm + Roll Call (up to 10 active, <= 2 attacking!)
        this.spawnWave(['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'roll_call']);
        this.emit('phase', e.x, e.z, true, 2);
      // Mirror Girl stays in Phase 2 until player earns variety score OR drops her below 14% HP (all 3 phases seen!).
      } else if (e.phase === 2 && e.hp <= e.maxHp * 0.35 && !e.shadowDelay) {
        e.shadowDelay = 1; // mid-Phase-2 echo wave triggered once
        this.spawnWave(['whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'whisper', 'perfect_score']);
        this.emit('phase', e.x, e.z, false, 2);
      } else if (e.phase === 2 && e.hp <= e.maxHp * 0.14) {
        e.phase = 3;
        e.hp = 1;
        e.state = 'offer_hand';
        e.telegraph = undefined;
        this.emit('phase', e.x, e.z, true, 3);
      } else if (e.hp <= 0) {
        e.hp = 1;
        e.phase = 3;
        e.state = 'offer_hand';
        e.telegraph = undefined;
        this.emit('phase', e.x, e.z, true, 3);
      }
    }
  }

  private damagePlayer(rawDmg: number, source: string, srcX?: number, srcZ?: number) {
    const s = this.state;
    const t = this.tuning;
    if (s.hurtInvuln > 0) return;
    if (s.shellReady) {
      s.shellReady = false;
      s.hurtInvuln = 0.45;
      this.emit('gift', s.px, s.pz, true, 0);
      return;
    }
    // Ông ngoại · Someone Beside Me: once a night, one blow from behind never arrives.
    if (this.hasGift('someoneBesideMe') && !s.someoneBesideMeUsed && srcX !== undefined && srcZ !== undefined) {
      const [bx, bz] = norm(srcX - s.px, srcZ - s.pz);
      if (bx * s.facingX + bz * s.facingZ < -0.15) {
        s.someoneBesideMeUsed = true;
        s.hurtInvuln = 0.5;
        this.emit('gift', s.px, s.pz, true, 0);
        return;
      }
    }
    const cut = s.sleepWell ? Math.min(t.sleepWellMaxCut, s.losses * t.sleepWellPerLoss) : 0;
    const dmg = Math.max(1, rawDmg * (1 - cut));
    s.hp = Math.max(0, s.hp - dmg);
    s.totalDamageTaken += dmg;
    s.hurtInvuln = t.hurtInvulnSec;
    s.playerFlash = 0.18;
    s.shakeMag = Math.max(s.shakeMag, t.shakeHeavy);
    s.hitstopTimer = Math.max(s.hitstopTimer, t.hitstopLightSec);
    this.emit('player_hit', s.px, s.pz, true, dmg);

    if (source === 'roll_call' && !this.hasGift('knowThatName') && s.nameStage < s.nameStages.length - 1) {
      s.nameStage++;
    }

    // Bà ngoại · Beautiful: once a room, below 30 HP, Whispers scatter 4 s & Roll Call / Mirror weakening lifts!
    if (this.hasGift('beautiful') && !s.beautifulUsedRoom && s.hp > 0 && s.hp < t.beautifulHpThreshold) {
      s.beautifulUsedRoom = true;
      s.whisperScatterTimer = t.beautifulScatterSec;
      s.nameStage = 0;
      for (const en of s.enemies) {
        if (en.kind === 'mirror_girl') en.slowTimer = Math.max(en.slowTimer, 2.0);
        if (en.kind === 'whisper') en.telegraph = undefined;
      }
      this.emit('gift', s.px, s.pz, true, 0);
    }

    if (s.hp <= 0) {
      s.losses++;
      s.phase = 'woke_lost';
      s.roomMessage = 'You wake up in bed. Rain on the window, rice cooker clicking in the kitchen.';
      this.emit('wake', s.px, s.pz, true, 0);
    }
  }

  private updateEnemies(dt: number) {
    const s = this.state;
    const t = this.tuning;
    const decoy = s.decoys[0];
    let activeAttackers = s.enemies.reduce((acc, e) => acc + (e.state === 'windup' ? 1 : 0), 0);

    for (let idx = 0; idx < s.enemies.length; idx++) {
      const e = s.enemies[idx];
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.slowTimer = Math.max(0, e.slowTimer - dt);
      e.vulnerableTimer = Math.max(0, e.vulnerableTimer - dt);
      e.cooldown = Math.max(0, e.cooldown - dt);
      if (e.state === 'offer_hand') {
        e.vx *= Math.exp(-10 * dt);
        e.vz *= Math.exp(-10 * dt);
        continue;
      }

      // Paps · Fore! airborne golf-ball arc — sails over obstacles & bowls into other enemies!
      if (e.arcTimer && e.arcTimer > 0) {
        e.arcTimer = Math.max(0, e.arcTimer - dt);
        e.x = clamp(e.x + e.vx * dt, -s.roomHalfW + e.radius + 0.15, s.roomHalfW - e.radius - 0.15);
        e.z = clamp(e.z + e.vz * dt, -s.roomHalfH + e.radius + 0.15, s.roomHalfH - e.radius - 0.15);
        for (const other of s.enemies) {
          if (other.id === e.id || (e.arcHitIds && e.arcHitIds.includes(other.id))) continue;
          if (Math.hypot(other.x - e.x, other.z - e.z) <= e.radius + other.radius + 0.35) {
            e.arcHitIds = e.arcHitIds ?? [];
            e.arcHitIds.push(other.id);
            const [kx, kz] = norm(e.vx, e.vz);
            this.damageEnemy(other, t.foreImpactDamage, kx, kz, 6.2, true);
          }
        }
        if (e.arcTimer === 0) {
          e.vx *= 0.25;
          e.vz *= 0.25;
        }
        continue;
      }

      const tx = decoy ? decoy.x : s.px;
      const tz = decoy ? decoy.z : s.pz;
      const dx = tx - e.x;
      const dz = tz - e.z;
      const dist = Math.hypot(dx, dz) || 1;
      const ux = dx / dist;
      const uz = dz / dist;

      // Undertow gift pulls slowed enemies together!
      if (e.slowTimer > 0 && this.hasGift('undertow')) {
        for (const other of s.enemies) {
          if (other.id === e.id || other.slowTimer <= 0) continue;
          const ox = other.x - e.x;
          const oz = other.z - e.z;
          const od = Math.hypot(ox, oz) || 1;
          if (od < 5.5 && od > 0.8) {
            e.vx += (ox / od) * t.undertowPull * dt;
            e.vz += (oz / od) * t.undertowPull * dt;
          }
        }
      }

      const slowMul = e.slowTimer > 0 ? t.slowFactor : 1.0;

      if (e.state === 'windup' && e.telegraph) {
        e.telegraph.elapsed += dt;
        e.vx *= Math.exp(-12 * dt);
        e.vz *= Math.exp(-12 * dt);
        if (e.telegraph.elapsed >= e.telegraph.duration) {
          const isHeavy = e.telegraph.heavy;
          this.resolveEnemyAttack(e, e.telegraph);
          e.telegraph = undefined;
          e.state = 'recover';
          e.stateTimer = isHeavy ? t.enemyRecoverHeavySec : t.enemyRecoverLightSec;
        }
      } else if (e.state === 'recover') {
        e.stateTimer -= dt;
        e.vx *= Math.exp(-10 * dt);
        e.vz *= Math.exp(-10 * dt);
        if (e.stateTimer <= 0) e.state = 'chase';
      } else {
        e.facingX = ux;
        e.facingZ = uz;
        let speed =
          e.kind === 'roll_call' ? t.rollCallSpeed
            : e.kind === 'whisper' ? t.whisperSpeed
              : e.kind === 'perfect_score' ? t.perfectSpeed
                : t.mirrorSpeed;

        // Attack slot discipline: at most 2 attack at once; others circle patiently inside view!
        const hasSlot = activeAttackers < t.maxSimultaneousAttackers;
        // Follow engine FlowFieldGrid (0.5 m coarse grid, rebuilt only when Mơ changes cell!) when not targeting a decoy!
        let moveX = ux;
        let moveZ = uz;
        if (!decoy && dist > 2.1) {
          const ff = this.flowField.sample(e.x, e.z);
          if (Math.hypot(ff.x, ff.z) > 0.1) {
            moveX = ff.x;
            moveZ = ff.z;
          }
        }
        if (!hasSlot && dist < 4.9) {
          const orbitSign = (e.id & 1) === 0 ? 1 : -1;
          moveX = -uz * orbitSign * 0.85 + (dist < 3.6 ? -ux * 0.45 : ux * 0.25);
          moveZ = ux * orbitSign * 0.85 + (dist < 3.6 ? -uz * 0.45 : uz * 0.25);
          speed *= 0.72;
        } else if (e.kind === 'whisper') {
          // Bà ngoại · Beautiful scatters Whispers for 4 s; otherwise they chase fleeing players & scatter when charged!
          const pDot = s.pvx * ux + s.pvz * uz;
          const playerMovingAway = pDot > 1.5;
          const nearWall = Math.abs(e.x) > s.roomHalfW - 2.0 || Math.abs(e.z) > s.roomHalfH - 2.0;
          const playerChargingIn = pDot < -1.5 && dist < 3.6 && !nearWall;
          if (s.whisperScatterTimer > 0 || playerChargingIn) {
            moveX = -ux;
            moveZ = -uz;
            speed = t.whisperScatterSpeed;
          } else if (playerMovingAway) {
            speed *= t.whisperChaseBoost;
          }
        }
        // Paps · Color With Me: enemies walk around crayon lines!
        for (const cl of s.crayonLines) {
          const sx = cl.x2 - cl.x1;
          const sz = cl.z2 - cl.z1;
          const sl2 = sx * sx + sz * sz || 1;
          const u = clamp(((e.x - cl.x1) * sx + (e.z - cl.z1) * sz) / sl2, 0, 1);
          const cx = cl.x1 + sx * u;
          const cz = cl.z1 + sz * u;
          const cdx = e.x - cx;
          const cdz = e.z - cz;
          const cd = Math.hypot(cdx, cdz);
          if (cd < e.radius + t.crayonHalfWidth + 0.5) {
            const [lx, lz] = norm(sx, sz);
            const [nx, nz] = cd > 1e-4 ? [cdx / cd, cdz / cd] : [-lz, lx];
            const endSign = u < 0.5 ? -1 : 1;
            moveX = nx * 1.1 + lx * endSign * 1.35;
            moveZ = nz * 1.1 + lz * endSign * 1.35;
          }
        }

        e.vx += (moveX * speed * slowMul - e.vx) * Math.min(1, 8 * dt);
        e.vz += (moveZ * speed * slowMul - e.vz) * Math.min(1, 8 * dt);

        // No enemy strikes in first 2.2s of a room (or 1.0s of a wave) OR from outside the picture!
        const vb = this.externalViewBounds
          ? s.viewBounds
          : { minX: s.px - 11, maxX: s.px + 11, minZ: s.pz - 7.5, maxZ: s.pz + 7.5 };
        const inPicture =
          e.x >= vb.minX && e.x <= vb.maxX &&
          e.z >= vb.minZ && e.z <= vb.maxZ &&
          Math.abs(e.x) <= s.roomHalfW - 0.9 &&
          Math.abs(e.z) <= s.roomHalfH - 0.9;
        const attackRange =
          e.kind === 'roll_call' ? t.rollCallRange
            : e.kind === 'whisper' ? 2.45
              : e.kind === 'perfect_score' ? 4.8
                : 3.6;
        if (s.roomEntryTimer <= 0 && inPicture && hasSlot && e.cooldown <= 0 && dist <= attackRange && !(e.kind === 'whisper' && s.whisperScatterTimer > 0)) {
          this.startEnemyTelegraph(e, tx, tz, ux, uz);
          activeAttackers++;
        }
      }

      e.x = clamp(e.x + e.vx * dt, -s.roomHalfW + e.radius + 0.15, s.roomHalfW - e.radius - 0.15);
      e.z = clamp(e.z + e.vz * dt, -s.roomHalfH + e.radius + 0.15, s.roomHalfH - e.radius - 0.15);
      this.resolveObstacles(e, 'enemy');
    }

    // Soft enemy separation, THEN re-clamp & resolveObstacles so nobody is ever shoved out of reach!
    for (let i = 0; i < s.enemies.length; i++) {
      for (let j = i + 1; j < s.enemies.length; j++) {
        const a = s.enemies[i];
        const b = s.enemies[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 1e-4;
        const minD = a.radius + b.radius + 0.22;
        if (d < minD) {
          const push = (minD - d) * 0.5;
          a.x -= (dx / d) * push;
          a.z -= (dz / d) * push;
          b.x += (dx / d) * push;
          b.z += (dz / d) * push;
        }
      }
    }
    for (const e of s.enemies) {
      e.x = clamp(e.x, -s.roomHalfW + e.radius + 0.15, s.roomHalfW - e.radius - 0.15);
      e.z = clamp(e.z, -s.roomHalfH + e.radius + 0.15, s.roomHalfH - e.radius - 0.15);
      this.resolveObstacles(e, 'enemy');
    }
  }

  private startEnemyTelegraph(e: EnemyState, tx: number, tz: number, ux: number, uz: number) {
    const t = this.tuning;
    e.state = 'windup';
    if (e.kind === 'roll_call') {
      e.cooldown = t.rollCallCooldown;
      const firstLong = !this.state.rollCallWarnedOnce;
      this.state.rollCallWarnedOnce = true;
      e.telegraph = {
        kind: 'arc',
        x: e.x,
        z: e.z,
        dirX: ux,
        dirZ: uz,
        radius: t.rollCallRange,
        length: t.rollCallRange,
        arcRad: 2.05,
        heavy: true,
        elapsed: 0,
        duration: Math.max(0.8, firstLong ? t.firstRollCallWarnSec : t.rollCallTelegraphSec),
        sourceId: e.id,
      };
    } else if (e.kind === 'whisper') {
      e.cooldown = t.whisperCooldown;
      e.telegraph = {
        kind: 'line',
        x: e.x,
        z: e.z,
        dirX: ux,
        dirZ: uz,
        radius: 0.72,
        length: 2.95,
        arcRad: 0,
        heavy: false,
        elapsed: 0,
        duration: Math.max(0.45, t.whisperTelegraphSec),
        sourceId: e.id,
      };
    } else if (e.kind === 'perfect_score') {
      e.cooldown = t.perfectCooldown;
      // Snap smash target to a crisp grid cell near the player (cross-grid seal stamp!).
      const gx = Math.round(tx / 2) * 2;
      const gz = Math.round(tz / 2) * 2;
      e.telegraph = {
        kind: 'grid',
        x: gx,
        z: gz,
        dirX: 0,
        dirZ: 1,
        radius: t.perfectGridRadius,
        length: t.perfectGridRadius * 2.5,
        arcRad: 0,
        heavy: true,
        elapsed: 0,
        duration: Math.max(0.8, t.perfectTelegraphSec),
        sourceId: e.id,
      };
    } else {
      // Mirror Girl rotates between fast light sweep, hat throw & heavy slam.
      const useHeavy = e.moveIndex % 3 === 2;
      e.moveIndex++;
      e.cooldown = e.phase === 2 ? 0.78 : 0.92;
      this.recordBossMove('mirror', useHeavy ? 'charge' : e.moveIndex % 2 === 0 ? 'throw' : 'swing');
      e.telegraph = useHeavy
        ? {
            kind: 'circle',
            x: tx,
            z: tz,
            dirX: ux,
            dirZ: uz,
            radius: 2.1,
            length: 2.1,
            arcRad: 0,
            heavy: true,
            elapsed: 0,
            duration: Math.max(0.8, t.mirrorHeavyTelegraphSec),
            sourceId: e.id,
          }
        : {
            kind: 'arc',
            x: e.x,
            z: e.z,
            dirX: ux,
            dirZ: uz,
            radius: 2.9,
            length: 2.9,
            arcRad: 1.5,
            heavy: false,
            elapsed: 0,
            duration: Math.max(0.45, t.mirrorLightTelegraphSec),
            sourceId: e.id,
          };
    }
  }

  private resolveEnemyAttack(e: EnemyState, tg: NonNullable<EnemyState['telegraph']>) {
    const s = this.state;
    const t = this.tuning;
    const dx = s.px - tg.x;
    const dz = s.pz - tg.z;
    const dist = Math.hypot(dx, dz);
    let hit = false;

    if (tg.kind === 'circle') {
      hit = dist <= tg.radius + t.playerRadius;
    } else if (tg.kind === 'grid') {
      // Seal stamp hits a crisp `+` cross on the floor grid!
      const armW = 1.05 + t.playerRadius;
      const armL = tg.length;
      hit = (Math.abs(dx) <= armL && Math.abs(dz) <= armW) || (Math.abs(dz) <= armL && Math.abs(dx) <= armW);
    } else if (tg.kind === 'arc') {
      const dot = (dx * tg.dirX + dz * tg.dirZ) / (dist || 1);
      hit = dist <= tg.radius + t.playerRadius && (dist < 0.8 || Math.acos(clamp(dot, -1, 1)) <= tg.arcRad * 0.5);
    } else if (tg.kind === 'line') {
      const proj = dx * tg.dirX + dz * tg.dirZ;
      const perp = Math.abs(dx * -tg.dirZ + dz * tg.dirX);
      hit = proj >= -0.2 && proj <= tg.length && perp <= tg.radius + t.playerRadius;
      e.vx += tg.dirX * 9.5;
      e.vz += tg.dirZ * 9.5;
    }

    if (hit) {
      const dmg =
        e.kind === 'roll_call' ? t.rollCallDamage
          : e.kind === 'whisper' ? t.whisperDamage
            : e.kind === 'perfect_score' ? t.perfectDamage
              : t.mirrorDamage;
      this.damagePlayer(dmg, e.kind, e.x, e.z);
    } else if (e.kind === 'mirror_girl' && !tg.heavy && e.phase >= 2) {
      this.spawnProjectile('enemy', 'mirror_hat', e.x, e.z, tg.dirX, tg.dirZ, 12.0, t.mirrorDamage * 0.85, 1.4, 0.52, false, 0);
    } else if (e.kind === 'mirror_girl' && tg.heavy) {
      // Heavy slam shockwave gives Mirror Girl real presence.
      if (dist <= tg.radius * 1.35 + t.playerRadius) this.damagePlayer(t.mirrorDamage * 0.75, 'mirror_girl', e.x, e.z);
    }
  }

  private resolveObstacles(ent: { px?: number; pz?: number; x?: number; z?: number; vx?: number; vz?: number; radius?: number; id?: number }, kind: 'player' | 'enemy') {
    const r = kind === 'player' ? this.tuning.playerRadius : (ent.radius ?? 0.45);
    const x = kind === 'player' ? ent.px! : ent.x!;
    const z = kind === 'player' ? ent.pz! : ent.z!;
    let nx = x;
    let nz = z;
    for (const o of this.state.obstacles) {
      if (o.kind === 'steam' || o.kind === 'awning') continue;
      if (o.kind === 'fire') {
        if (kind === 'player' && Math.abs(nx - o.x) < o.hw + r && Math.abs(nz - o.z) < o.hh + r) {
          this.damagePlayer(5, 'fire', o.x, o.z);
        }
        continue;
      }
      const dx = nx - o.x;
      const dz = nz - o.z;
      const ox = o.hw + r - Math.abs(dx);
      const oz = o.hh + r - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (ox < oz) {
          nx += Math.sign(dx || 1) * ox;
          // Enemies slide smoothly around desks/blocks along the shorter edge instead of pinning!
          if (kind === 'enemy' && ent.vz !== undefined) {
            const steerDir = dz >= 0 ? 1 : -1;
            ent.vz += steerDir * 8.5 * MO_DT;
          }
        } else {
          nz += Math.sign(dz || 1) * oz;
          if (kind === 'enemy' && ent.vx !== undefined) {
            const steerDir = dx >= 0 ? 1 : -1;
            ent.vx += steerDir * 8.5 * MO_DT;
          }
        }
      }
    }
    if (kind === 'player') {
      ent.px = nx;
      ent.pz = nz;
    } else {
      ent.x = nx;
      ent.z = nz;
    }
  }

  private pruneDeadEnemies() {
    const s = this.state;
    const hadRollCall = s.enemies.some((e) => e.kind === 'roll_call');
    const alive: EnemyState[] = [];
    for (const e of s.enemies) {
      if (e.hp <= 0) {
        s.totalKills++;
        s.hitstopTimer = Math.max(s.hitstopTimer, this.tuning.hitstopKillSec);
        this.emit('enemy_kill', e.x, e.z, true, 0);
      } else {
        alive.push(e);
      }
    }
    s.enemies = alive;
    // Beating the last Roll Call in the room restores every lost accent and letter!
    if (hadRollCall && !alive.some((e) => e.kind === 'roll_call') && s.nameStage > 0) {
      s.nameStage = 0;
      this.emit('catch', s.px, s.pz, true, 0);
    }
  }

  private nearestEnemy(x: number, z: number, maxDist: number): EnemyState | null {
    let best: EnemyState | null = null;
    let bestD = maxDist;
    for (const e of this.state.enemies) {
      if (e.state === 'offer_hand') continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /** Compact deterministic digest hash of the night state for exact replay verification. */
  stateHash(): string {
    const s = this.state;
    const parts = [
      s.seed,
      s.tick,
      s.phase,
      s.roomStep,
      s.currentRoom,
      Math.round(s.px * 1000),
      Math.round(s.pz * 1000),
      Math.round(s.hp * 100),
      s.nameStage,
      s.gifts.join(','),
      s.totalKills,
      Math.round(s.totalDamageDealt),
      s.enemies.map((e) => `${e.id}:${e.kind}:${Math.round(e.x * 100)}:${Math.round(e.z * 100)}:${Math.round(e.hp)}`).join(';'),
    ];
    let h = 2166136261;
    const str = parts.join('|');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
}
