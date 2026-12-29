/**
 * Mơ game entry (Jobs 205 b follow-ups + 207 a + 208):
 * Stands on Fresnel Engine public entry points:
 *  - `GamePipeline` (inside `./render.ts`: tiers, prewarm, glow, loss handling)
 *  - `OverheadCameraRig` (level-horizon soft-lead room-clamped follow camera)
 *  - `FlowFieldGrid` (`./rules/sim.ts` & `./rules/pieces.ts`)
 *  - `SeededRandom` (`./rules/rng.ts`)
 *  - `TouchControls` (floating left-thumb stick + `HIT` / `DASH` / `HAT` / `GIFT`)
 *  - `InputManager` (physical keys, mouse buttons, focus-loss releaseAll)
 *  - `SaveStore` (versioned storage, no migration from old `mo_save_v1`)
 *  - `Mixer` + `ProceduralMusicEngine` + `suspendWhenHidden` + `getNoiseBuffer` (`./audio.ts`)
 *  - `installOffline`, `fillHomeScreen`, `drawLaunchImages` (`src/offline/`)
 */
import { InputManager } from '../../src/core/input';
import { SaveStore } from '../../src/core/storage';
import { drawLaunchImages, fillHomeScreen, installOffline } from '../../src/offline';
import { TouchControls } from '../../src/ui/touchControls';
import { MoAudio } from './audio';
import { MoRenderer } from './render';
import { GIFT_BY_ID } from './rules/gifts';
import { ROOM_DEFS } from './rules/rooms';
import { MoSim, MO_DT } from './rules/sim';
import { DEFAULT_MO_TUNING, MO_TUNE_FIELDS, type MoTuning } from './rules/tuning';
import type { InputState, MoSaveData } from './rules/types';

const params = new URLSearchParams(location.search);
const forceWebGL = params.has('webgl');
const tuneMode = params.has('tune');
const lacquerMode = params.get('look') !== 'gray';
const touchForced = params.get('touch') === '1' || matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
if (touchForced) document.body.classList.add('touch-on');

// Versioned Fresnel `SaveStore` (fresh key — nobody has played yet, no migration needed!)
const DEFAULT_SAVE: MoSaveData & Record<string, unknown> = {
  version: 1,
  losses: 0,
  wins: 0,
  seed: 0,
  roomStep: 0,
  roomOrder: [],
  hp: DEFAULT_MO_TUNING.playerMaxHp,
  weapon: 'staff',
  gifts: [],
};
const saveStore = new SaveStore('mo_night', 1, DEFAULT_SAVE);

// Home-screen / offline PWA bootstrap (matches Storm Rescue & Studio publish)
fillHomeScreen();
if (import.meta.env.PROD && document.querySelector('link[rel="manifest"]')) {
  void drawLaunchImages();
  void installOffline({ worker: './sw.js' });
}

const stageEl = document.getElementById('stage')!;
const lostNotice = document.getElementById('lostNotice')!;
const renderer = await MoRenderer.create(stageEl, forceWebGL, lacquerMode, (msg) => {
  lostNotice.textContent = `Graphics paused (${msg}). Tap to reload.`;
  lostNotice.style.display = 'flex';
  lostNotice.onclick = () => location.reload();
});
const audio = new MoAudio(touchForced);
renderer.onTelegraphStart = (heavy) => audio.telegraph(heavy);

const initialSave = saveStore.peek();
const startSeed = params.has('seed') ? Number(params.get('seed')) | 0 : (Math.floor(Date.now() / 1000) & 0x7fffffff);
let sim = new MoSim(startSeed, {}, {
  losses: initialSave.losses,
  wins: initialSave.wins,
  sleepWell: true,
});
let lastSavedStep = -1;
let lastPhase = sim.state.phase;

function persistSave(cur: MoSim) {
  saveStore.save(cur.toSaveData() as Partial<typeof DEFAULT_SAVE>);
}

// ---- Fresnel `InputManager` + `TouchControls` (floating stick!) ----
const inputMgr = new InputManager();
inputMgr.attach(renderer.pipeline.renderer.domElement);

const pending = {
  attack: false,
  dash: false,
  throwHat: false,
  gift: false,
  swap: false,
  interact: false,
  choose: -1,
};

const touchControls = new TouchControls(
  [
    { id: 'gift', label: 'GIFT', accent: true, onPress: () => { audio.unlock(); pending.gift = true; } },
    { id: 'throw', label: 'HAT', onPress: () => { audio.unlock(); pending.throwHat = true; } },
    { id: 'dash', label: 'DASH', onPress: () => { audio.unlock(); pending.dash = true; } },
    { id: 'attack', label: 'HIT', hold: true, danger: true, onPress: () => { audio.unlock(); pending.attack = true; } },
  ],
  { autoShowOnTouch: true, floatingStick: true },
);
if (touchForced) touchControls.setVisible(true);

let mouseHeld = false;
let mouseX = innerWidth * 0.5;
let mouseY = innerHeight * 0.35;
let hasMouseAim = false;
let autoAimOnly = touchForced;

const canvas = renderer.pipeline.renderer.domElement;
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    mouseX = e.clientX;
    mouseY = e.clientY;
    hasMouseAim = true;
  }
});
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse') return;
  audio.unlock();
  if (e.button === 0) {
    pending.attack = true;
    mouseHeld = true;
  } else if (e.button === 2) {
    pending.throwHat = true;
  }
});
window.addEventListener('pointerup', (e) => {
  if (e.button === 0) mouseHeld = false;
});
window.addEventListener('keydown', () => audio.unlock(), { passive: true });
window.addEventListener('resize', () => renderer.resize(innerWidth, innerHeight));

let prevPadButtons: boolean[] = [];
function sampleGamepad(): Partial<InputState> {
  const pad = navigator.getGamepads?.()?.[0];
  if (!pad) return {};
  const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
  const edge = (idx: number) => Boolean(pad.buttons[idx]?.pressed) && !prevPadButtons[idx];
  const out: Partial<InputState> = {
    moveX: dz(pad.axes[0] ?? 0),
    moveZ: dz(pad.axes[1] ?? 0),
    aimX: dz(pad.axes[2] ?? 0),
    aimZ: dz(pad.axes[3] ?? 0),
    attackHeld: Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed),
    attackPressed: edge(0) || edge(2),
    dashPressed: edge(1) || edge(5),
    throwPressed: edge(3) || edge(4),
    giftPressed: edge(6) || edge(7),
    switchWeaponPressed: edge(8),
  };
  prevPadButtons = pad.buttons.map((b) => Boolean(b.pressed));
  return out;
}

function gatherInput(): InputState {
  const snap = inputMgr.poll(MO_DT);
  const gp = sampleGamepad();
  // Read edge-triggered keys through InputManager (handles physical codes & focus-loss release!)
  const dashEdge = inputMgr.consumeEdge('Space') || inputMgr.consumeEdge('ShiftLeft') || inputMgr.consumeEdge('ShiftRight');
  const attackEdge = inputMgr.consumeEdge('KeyJ');
  const throwEdge = inputMgr.consumeEdge('KeyK') || snap.interactPressed;
  const giftEdge = inputMgr.consumeEdge('KeyL') || snap.ragdollPressed;
  const swapEdge = inputMgr.consumeEdge('KeyQ');
  const choose0 = inputMgr.consumeEdge('Digit1');
  const choose1 = inputMgr.consumeEdge('Digit2');
  const choose2 = inputMgr.consumeEdge('Digit3');

  let moveX = touchControls.state.moveX || snap.moveX || gp.moveX || 0;
  let moveZ = -touchControls.state.moveY || -snap.moveY || gp.moveZ || 0;
  // Normalize combined touch + keyboard direction cleanly
  if (touchControls.state.moveX || touchControls.state.moveY) {
    moveX = touchControls.state.moveX;
    moveZ = -touchControls.state.moveY;
  } else if (snap.moveX || snap.moveY) {
    moveX = snap.moveX;
    moveZ = -snap.moveY;
  }

  let aimX = gp.aimX || 0;
  let aimZ = gp.aimZ || 0;
  if (!autoAimOnly && hasMouseAim && !aimX && !aimZ) {
    [aimX, aimZ] = renderer.aimFromPointer(mouseX, mouseY, sim.state.px, sim.state.pz);
  }

  const chooseIndex = choose0 ? 0 : choose1 ? 1 : choose2 ? 2 : pending.choose;
  const inp: InputState = {
    moveX: Math.max(-1, Math.min(1, moveX)),
    moveZ: Math.max(-1, Math.min(1, moveZ)),
    aimX,
    aimZ,
    attackPressed: pending.attack || attackEdge || Boolean(gp.attackPressed),
    attackHeld: mouseHeld || Boolean(touchControls.state.holds.attack) || inputMgr.isDown('KeyJ') || Boolean(gp.attackHeld),
    dashPressed: pending.dash || dashEdge || Boolean(gp.dashPressed),
    throwPressed: pending.throwHat || throwEdge || Boolean(gp.throwPressed),
    giftPressed: pending.gift || giftEdge || Boolean(gp.giftPressed),
    switchWeaponPressed: pending.swap || swapEdge || Boolean(gp.switchWeaponPressed),
    interactPressed: pending.interact || snap.interactPressed,
    chooseIndex,
  };
  pending.attack = false;
  pending.dash = false;
  pending.throwHat = false;
  pending.gift = false;
  pending.swap = false;
  pending.interact = false;
  pending.choose = -1;
  return inp;
}

// ---- UI wiring ----
const heroNameEl = document.getElementById('heroName')!;
const roomTagEl = document.getElementById('roomTag')!;
const hpFillEl = document.getElementById('hpFill')!;
const giftFillEl = document.getElementById('giftFill')!;
const chipRowEl = document.getElementById('chipRow')!;
const bannerEl = document.getElementById('banner')!;
const btnWeapon = document.getElementById('btnWeapon')!;
const bossBar = document.getElementById('bossBar')!;
const bossLabel = document.getElementById('bossLabel')!;
const bossFill = document.getElementById('bossFill')!;
const overlay = document.getElementById('overlay')!;
const modalTitle = document.getElementById('modalTitle')!;
const modalBody = document.getElementById('modalBody')!;
const modalCards = document.getElementById('modalCards')!;
const perfReadout = document.getElementById('perfReadout')!;

btnWeapon.onclick = () => { pending.swap = true; audio.unlock(); };
const optsDrawer = document.getElementById('optsDrawer')!;
document.getElementById('btnOpts')!.onclick = () => optsDrawer.classList.toggle('show');
document.getElementById('closeOpts')!.onclick = () => optsDrawer.classList.remove('show');
(document.getElementById('optSleepWell') as HTMLInputElement).onchange = (e) => {
  sim.state.sleepWell = (e.target as HTMLInputElement).checked;
};
(document.getElementById('optLargeText') as HTMLInputElement).onchange = (e) => {
  document.body.classList.toggle('large-text', (e.target as HTMLInputElement).checked);
};
(document.getElementById('optReducedShake') as HTMLInputElement).onchange = (e) => {
  renderer.setReducedShake((e.target as HTMLInputElement).checked);
};
const optAutoAim = document.getElementById('optAutoAim') as HTMLInputElement;
optAutoAim.checked = autoAimOnly;
optAutoAim.onchange = () => { autoAimOnly = optAutoAim.checked; };
(document.getElementById('optMute') as HTMLInputElement).onchange = (e) => {
  audio.muted = (e.target as HTMLInputElement).checked;
};

function restartNight() {
  sim = new MoSim(Math.floor(Math.random() * 1e6), { ...sim.tuning }, {
    losses: sim.state.losses,
    wins: sim.state.wins,
    sleepWell: (document.getElementById('optSleepWell') as HTMLInputElement).checked,
  });
  lastSavedStep = -1;
  lastPhase = 'playing';
  overlay.classList.remove('show');
  optsDrawer.classList.remove('show');
  persistSave(sim);
}
document.getElementById('btnNewNight')!.onclick = restartNight;

const btnTune = document.getElementById('btnTune')!;
const tuneDrawer = document.getElementById('tuneDrawer')!;
const tuneRows = document.getElementById('tuneRows')!;
if (tuneMode) {
  btnTune.style.display = 'inline-block';
  tuneDrawer.classList.add('show');
}
btnTune.onclick = () => tuneDrawer.classList.toggle('show');
const buildTuneUI = () => {
  tuneRows.innerHTML = '';
  for (const field of MO_TUNE_FIELDS) {
    const row = document.createElement('label');
    row.className = 'row';
    const val = sim.tuning[field.key] as number;
    row.innerHTML = `<span>${field.label}</span><input type="range" min="${field.min}" max="${field.max}" step="${field.step}" value="${val}" /><strong style="width:36px;text-align:right">${val}</strong>`;
    const input = row.querySelector('input')!;
    const out = row.querySelector('strong')!;
    input.oninput = () => {
      const n = Number(input.value);
      (sim.tuning as Record<keyof MoTuning, number>)[field.key] = n;
      out.textContent = String(n);
    };
    tuneRows.appendChild(row);
  }
};
buildTuneUI();
document.getElementById('resetTune')!.onclick = () => {
  sim.tuning = { ...DEFAULT_MO_TUNING };
  buildTuneUI();
};

function renderModalIfNeeded() {
  const s = sim.state;
  if (s.phase === 'gift_choice') {
    overlay.classList.add('show');
    modalTitle.textContent = 'Take one gift';
    modalBody.textContent = 'Choose a strength for the rest of tonight (or press 1, 2, 3).';
    modalCards.innerHTML = '';
    s.giftChoices.forEach((gid, idx) => {
      const g = GIFT_BY_ID[gid];
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = `<div class="from">${g.from}</div><div class="title">${idx + 1}. ${g.name}</div><div class="desc">${g.short}</div>`;
      b.onclick = () => { sim.choose(idx); audio.gift(); persistSave(sim); };
      modalCards.appendChild(b);
    });
  } else if (s.phase === 'door_choice') {
    overlay.classList.add('show');
    modalTitle.textContent = s.currentRoom === 'chapel'
      ? 'Rested at the chapel'
      : s.roomStep >= 4 ? 'Last door' : 'Choose the next door';
    modalBody.textContent = s.currentRoom === 'chapel'
      ? 'Quiet — candles and a bell. You sit down, breathe, and leave fully rested. Nothing is sold here.'
      : s.roomStep >= 4 ? 'The mirror waits ahead.' : 'Progress is saved after every room.';
    modalCards.innerHTML = '';
    s.doorChoices.forEach((rid, idx) => {
      const d = ROOM_DEFS[rid];
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = `<div class="from">${d.fight ? 'Fight' : 'Calm'}</div><div class="title">${idx + 1}. ${d.label}</div><div class="desc">${d.subtitle}</div>`;
      b.onclick = () => { sim.choose(idx); persistSave(sim); };
      modalCards.appendChild(b);
    });
  } else if (s.phase === 'woke_lost' || s.phase === 'woke_won') {
    overlay.classList.add('show');
    modalTitle.textContent = s.phase === 'woke_won' ? 'Morning' : 'Waking up';
    modalBody.textContent = s.roomMessage + ` (Nights finished: ${s.wins}, woke early: ${s.losses}${s.sleepWell ? ' · Sleep well is on' : ''})`;
    modalCards.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = `<div class="from">Next night</div><div class="title">One more night</div><div class="desc">New seed, new room order.</div>`;
    b.onclick = restartNight;
    modalCards.appendChild(b);
  } else {
    overlay.classList.remove('show');
  }
}

function syncHUD() {
  const s = sim.state;
  heroNameEl.textContent = s.nameStages[s.nameStage] ?? 'Mơ';
  roomTagEl.textContent = s.currentRoom === 'mirror_stage' ? 'Mirror' : `Room ${Math.min(5, s.roomStep + 1)}/5`;
  hpFillEl.style.width = `${Math.max(0, (s.hp / s.maxHp) * 100)}%`;
  giftFillEl.style.width = `${Math.max(0, (s.giftMeter / sim.tuning.giftMeterMax) * 100)}%`;
  btnWeapon.textContent = s.weapon === 'staff' ? 'Staff · Tre' : 'Hat · Nón lá';
  bannerEl.textContent = s.waveBreathTimer > 0
    ? `${ROOM_DEFS[s.currentRoom].label} · next wave`
    : s.roomMessage && s.roomStep === 0 && s.tick < 260
      ? s.roomMessage
      : ROOM_DEFS[s.currentRoom].label;

  chipRowEl.innerHTML = '';
  if (s.hatEmpowered) chipRowEl.innerHTML += `<span class="chip hot">Hat ready!</span>`;
  if (s.shellReady) chipRowEl.innerHTML += `<span class="chip hot">Shell</span>`;
  if (s.giftMeter >= sim.tuning.giftMeterMax) chipRowEl.innerHTML += `<span class="chip hot">Gift ready (F)</span>`;
  for (const gid of s.gifts.slice(0, 4)) chipRowEl.innerHTML += `<span class="chip">${GIFT_BY_ID[gid].name}</span>`;

  const boss = s.enemies.find((e) => e.kind === 'mirror_girl');
  if (boss) {
    document.body.classList.add('boss-on');
    bossBar.classList.add('show');
    bossFill.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    bossLabel.textContent = s.bossEndingTimer > 0
      ? "You're beautiful."
      : boss.state === 'offer_hand'
        ? 'Walk closer or press E — take her hand'
        : boss.phase === 2
          ? `Con Nhà Người Ta · New moves ${s.bossScorePlayer}/${sim.tuning.mirrorPhase2PointsTarget} (Mirror ${s.bossScoreMirror})`
          : 'Con Nhà Người Ta';
  } else {
    document.body.classList.remove('boss-on');
    bossBar.classList.remove('show');
  }

  touchControls.updateAction('gift', { accent: s.giftMeter >= sim.tuning.giftMeterMax });

  if (s.phase !== lastPhase) {
    if (s.phase === 'woke_won') audio.wake(true);
    if (s.phase === 'woke_lost') audio.wake(false);
    lastPhase = s.phase;
    renderModalIfNeeded();
  }
  if (s.roomStep !== lastSavedStep) {
    lastSavedStep = s.roomStep;
    persistSave(sim);
  }
}

let acc = 0;
let lastNow = performance.now();
let frames = 0;
const emaMs = { v: 16.6 };

function frame(now: number) {
  if (renderer.pipeline.failed) return;
  const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  emaMs.v += (dt * 1000 - emaMs.v) * 0.08;
  acc += dt;
  while (acc >= MO_DT) {
    const inp = gatherInput();
    sim.step(inp, MO_DT);
    for (const ev of sim.state.events) {
      if (ev.kind === 'enemy_hit') {
        audio.hit(ev.heavy);
        renderer.spawnBurst(ev.x, ev.z, ev.heavy ? 10 : 5, ev.heavy);
      } else if (ev.kind === 'enemy_kill') {
        audio.kill();
        renderer.spawnBurst(ev.x, ev.z, 16, true);
      } else if (ev.kind === 'player_hit') {
        audio.playerHit();
        renderer.spawnBurst(ev.x, ev.z, 8, true);
      } else if (ev.kind === 'dash') {
        audio.dash();
      } else if (ev.kind === 'throw') {
        audio.throwHat(ev.heavy);
      } else if (ev.kind === 'catch') {
        audio.catchHat();
      } else if (ev.kind === 'gift') {
        audio.gift();
        renderer.spawnBurst(ev.x, ev.z, 14, true);
      } else if (ev.kind === 'fore_tock') {
        audio.foreTock();
        renderer.spawnBurst(ev.x, ev.z, 12, true);
      }
    }
    acc -= MO_DT;
  }

  const vb = renderer.sync(sim.state, sim.tuning, dt);
  sim.setViewBounds(vb.minX, vb.maxX, vb.minZ, vb.maxZ);
  syncHUD();
  frames++;
  if (frames % 20 === 0) {
    const st = renderer.stats();
    perfReadout.textContent = `${st.backend} · ${emaMs.v.toFixed(1)} ms · ${st.draws}d · ${st.triangles}t · ${st.materials}m`;
  }
  requestAnimationFrame(frame);
}

renderModalIfNeeded();
requestAnimationFrame(frame);

(window as unknown as { mo?: unknown }).mo = {
  sim: () => sim,
  stats: () => ({
    ...renderer.stats(),
    frameMs: emaMs.v,
    frames,
    phase: sim.state.phase,
    room: sim.state.currentRoom,
    roomSize: `${sim.state.roomHalfW * 2}x${sim.state.roomHalfH * 2}`,
    pieces: sim.state.pieceIds,
    tick: sim.state.tick,
    camPos: renderer.camera.position.toArray(),
  }),
  step: (inp: Partial<InputState>, n = 1) => {
    for (let i = 0; i < n; i++) sim.step(inp, MO_DT);
    const vb = renderer.sync(sim.state, sim.tuning, MO_DT);
    sim.setViewBounds(vb.minX, vb.maxX, vb.minZ, vb.maxZ);
    syncHUD();
  },
  openGift: () => { sim.state.enemies = []; sim.state.pendingWaves = []; sim.step({}); renderModalIfNeeded(); syncHUD(); },
  setReveal: (t01: number) => {
    renderer.setRevealForTest(t01, `${sim.state.roomStep}:${sim.state.currentRoom}`);
    const vb = renderer.sync(sim.state, sim.tuning, MO_DT);
    sim.setViewBounds(vb.minX, vb.maxX, vb.minZ, vb.maxZ);
  },
  jumpBoss: () => {
    sim.state.roomStep = 5;
    sim.state.currentRoom = 'mirror_stage';
    sim.state.enemies = [];
    sim.state.pendingWaves = [];
    sim.state.phase = 'door_choice';
    sim.state.doorChoices = ['mirror_stage'];
    sim.choose(0);
    renderModalIfNeeded();
    syncHUD();
  },
  triggerWake: () => {
    sim.state.hp = 1;
    sim.state.hurtInvuln = 0;
    sim.state.losses++;
    sim.state.phase = 'woke_lost';
    sim.state.roomMessage = 'You wake up in bed. Rain on the window, rice cooker clicking in the kitchen.';
    renderModalIfNeeded();
    syncHUD();
  },
};
