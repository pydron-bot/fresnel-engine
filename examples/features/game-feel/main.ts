import { measuring, meter } from '../compare/measure';
import * as T from 'three/webgpu';
import {
  backendFromUrl,
  bindViewportResize,
  GameCameraRig,
  gpu,
  shapeStick,
  tierFromUrlOrDevice,
} from '../../../src/index';
import { gameFeel, materialSound } from 'fresnel-engine/experimental';
import { createLab, type ControlSpec } from '../shell';
import { STAGE, startLoading } from '../loading';
import { watchGraphics } from '../graphicsStopped';
import { buildCourse, createScoutBot } from './course';

const load = startLoading('game-feel', [STAGE.renderer, STAGE.assets, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  antialias: true,
  onFatal: load.fail,
});
const renderer = info.renderer;
watchGraphics(renderer);
const canvas = renderer.domElement;
const tier = tierFromUrlOrDevice();
const small = ['phone', 'low'].includes(tier);
document.body.prepend(canvas);
renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(52, 1, 0.15, 140);
const camRig = new GameCameraRig(camera);
camRig.mode = 'chase';
camRig.pitch = 0.28;
camRig.distance = 6.2;
camRig.yaw = 0;

await load.step('assets');
const course = buildCourse(scene, small);
const bot = createScoutBot();
scene.add(bot.root);

// Procedural engine sounds (zero audio files, zero voices)
const sfx = new materialSound.MaterialSoundEngine();
let soundMuted = false;
const playSound = (recipeId: string, size: 'small' | 'medium' | 'large', shape: 'plate' | 'bar' | 'drum' | 'block', kind: 'hit' | 'drop', velocity = 0.7) => {
  if (soundMuted) return;
  void sfx.ensureRunning();
  sfx.trigger({ recipeId, size, shape, kind, velocity });
};

// Respect system reduced-motion setting at start
const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);

const opts = {
  lessons: params.get('lessons') !== '0',
  jumpHelp: params.get('jumpHelp') !== '0',
  hitPause: params.get('hitPause') === '1' ? true : params.get('hitPause') === '0' ? false : !prefersReduced,
  shake: params.get('shake') === '1' ? true : params.get('shake') === '0' ? false : !prefersReduced,
  telegraph: params.get('telegraph') !== '0',
  worldGauge: params.get('worldGauge') !== '0',
  fairChance: params.get('fairChance') !== '0',
  leading: params.get('leading') !== '0',
  lostHelp: params.get('lostHelp') !== '0',
  plainNumbers: params.get('plainNumbers') === '1',
};

const get = (id: string) => document.getElementById(id)!;
const elEvent = get('gf-event');
const elWindow = get('gf-window');
const elLesson = get('gf-lesson');
const elNumbers = get('gf-numbers');
const elHp = get('gf-hp');
const elSt = get('gf-st');
const elTok = get('gf-tok');
const elStripFair = get('gf-strip-fair');
const elStripPlain = get('gf-strip-plain');
const elStatFair = get('gf-stat-fair');
const elStatPlain = get('gf-stat-plain');
const btnSlow = get('gf-slow');
const btnLost20 = get('gf-lost20');
const btnMute = get('gf-mute');
const btnReset = get('gf-reset');
const btnRoll10 = get('gf-roll10');
elNumbers.hidden = !opts.plainNumbers;

// All 9 tricks directly powered by `src/experimental/gameFeel`
const jumpHelp = new gameFeel.JumpHelp({ coyote: 0.1, buffer: 0.12 });
const hitPause = new gameFeel.HitPause({ shortest: 0.03, longest: 0.08, apart: 0.12 });
hitPause.enabled = opts.hitPause;
const fairRng = new gameFeel.FairChance(0.25, { atMost: 6 });
const lostHelp = new gameFeel.LostHelp({ after: 20, grow: 15, closer: 2 });
let hp = 5;
let stamina = 5;
let tokens = 0;

const controls: ControlSpec[] = [
  { kind: 'toggle', id: 'lessons', label: 'Teaching without pop-ups — wait 12 s before jumping to see a quiet tip', value: opts.lessons, onChange: (v) => { opts.lessons = v; if (!v) elLesson.hidden = true; } },
  { kind: 'toggle', id: 'jumpHelp', label: 'Late & early jumps (0.10 / 0.12 s) — tap Jump right after the lip or before landing', value: opts.jumpHelp, onChange: (v) => { opts.jumpHelp = v; } },
  { kind: 'toggle', id: 'hitPause', label: 'Hit pause (0.03–0.08 s) — swing your stick at the dummy; try Slow-Mo (T)', value: opts.hitPause, onChange: (v) => { opts.hitPause = v; hitPause.enabled = v; } },
  { kind: 'toggle', id: 'shake', label: 'Camera shake — hit the dummy or guard (off under reduced motion)', value: opts.shake, onChange: (v) => { opts.shake = v; } },
  { kind: 'toggle', id: 'telegraph', label: 'Announced attacks (0.50 s) — step near the wooden guard and dodge the chime', value: opts.telegraph, onChange: (v) => { opts.telegraph = v; } },
  { kind: 'toggle', id: 'worldGauge', label: 'Lights on backpack — health & stamina LEDs on Scout Bot', value: opts.worldGauge, onChange: (v) => { opts.worldGauge = v; bot.setGauges(hp / 5, stamina / 5, v); } },
  { kind: 'toggle', id: 'plainNumbers', label: 'Plain numbers — show numeric HP / ST / Tokens readout', value: opts.plainNumbers, onChange: (v) => { opts.plainNumbers = v; elNumbers.hidden = !v; } },
  { kind: 'toggle', id: 'fairChance', label: 'Fair chance chest (25%) — Roll ×10 and compare the 40-try strips', value: opts.fairChance, onChange: (v) => { opts.fairChance = v; } },
  { kind: 'toggle', id: 'leading', label: 'Leading the eye — dim to hide the inlaid strips and lanterns to the gate', value: opts.leading, onChange: (v) => { opts.leading = v; course.setLeading(v); } },
  { kind: 'toggle', id: 'lostHelp', label: 'Glow for the lost (20 s) — stand still or press +20 s idle', value: opts.lostHelp, onChange: (v) => { opts.lostHelp = v; if (!v) { course.lostLedgeMat.emissiveIntensity = 0; course.lostHandleMat.emissiveIntensity = 0; } } },
];

const lab = createLab('game-feel', controls, { tier });
lab.setBackend(info.backendName);
if (!params.has('tab')) lab.panel.classList.add('collapsed');
lab.apply();
course.setLeading(opts.leading);

// Course state
const pos = new T.Vector3(0, 0, 2.2);
const vel = new T.Vector3();
let facing = 0;
let grounded = true;
let sinceGrounded = 0;
let swingT = 0;
let swingHitDone = false;
let dummyWobble = 0;
let dummyWobbleVel = 0;
let chestOpenT = 0;
let slowMo = params.get('slow') === '1';
let badgeTimer = 0;
let lastWindowText = '';
let lastEventText = 'Walk toward the gap';
let guardCooldown = 0;
let instantStrikeLeft = 0;
let hitPauseFlash = 0;
let wonGate = false;

const lessons = new gameFeel.FirstLessons([
  { id: 'move', after: 12 },
  { id: 'jump', after: 12 },
  { id: 'swing', after: 12 },
  { id: 'open', after: 12 },
]);
const LESSON_WORDS: Record<string, string> = {
  move: 'Move with WASD, the left stick, or a gamepad.',
  jump: 'Tap Space / Jump to clear the gap ahead.',
  swing: 'Tap F / Stick to strike the training dummy.',
  open: 'Tap E / Chest beside the oak chest to test 25% odds.',
};

const guardTel = new gameFeel.Telegraph({
  warning: 0.5,
  strike: 0.12,
  recover: 0.5,
  onPhase: (phase) => {
    if (phase === 'warning' && opts.telegraph) {
      playSound('copper_patina', 'small', 'drum', 'hit', 0.45);
      setBadge('Guard winding up', 'warning 0.50 s');
    } else if (phase === 'strike') {
      playSound('wood_old_planks', 'medium', 'bar', 'hit', 0.55);
      if (Math.hypot(pos.x - course.guardPos.x, pos.z - course.guardPos.z) < 2.25) {
        takeHitFromGuard();
      }
    }
  },
});

const fairHist: boolean[] = [];
const plainHist: boolean[] = [];
const renderStrip = (el: HTMLElement, stat: HTMLElement, hist: boolean[]) => {
  const slice = hist.slice(-40);
  el.innerHTML = '';
  for (let i = 0; i < 40; i++) {
    const cell = document.createElement('i');
    if (i < slice.length) cell.className = slice[i] ? 'hit' : 'miss';
    el.appendChild(cell);
  }
  const hits = hist.filter(Boolean).length;
  stat.textContent = `${hits}/${hist.length}`;
};

const setBadge = (msg: string, win = '', hold = 2.1) => {
  lastEventText = msg;
  lastWindowText = win;
  elEvent.textContent = msg;
  elWindow.textContent = win;
  badgeTimer = hold;
};

const syncNumbers = () => {
  elHp.textContent = `${hp}/5`;
  elSt.textContent = `${stamina.toFixed(1)}/5`;
  elTok.textContent = String(tokens);
  bot.setGauges(hp / 5, stamina / 5, opts.worldGauge);
};
syncNumbers();
renderStrip(elStripFair, elStatFair, fairHist);
renderStrip(elStripPlain, elStatPlain, plainHist);

// Fast-forward idle clock for LostHelp testing (`?lost=22`)
if (params.has('lost')) {
  lostHelp.update(Number(params.get('lost')) || 22, pos.distanceTo(course.gatePos));
}

function resetPlayer(): void {
  pos.set(0, 0, 2.2);
  vel.set(0, 0, 0);
  facing = 0;
  grounded = true;
  sinceGrounded = 0;
  hp = 5;
  stamina = 5;
  swingT = 0;
  wonGate = false;
  jumpHelp.reset();
  lostHelp.reset();
  syncNumbers();
  setBadge('Back at the start terrace', `contrast ${course.contrastValue.toFixed(1)}:1`);
}

function triggerJump(): void {
  lessons.did('jump');
  pendingJumpPress = true;
  if (grounded) {
    lastWindowText = '';
  } else if (opts.jumpHelp) {
    if (sinceGrounded <= 0.1) setBadge('Coyote jump saved!', `coyote ${sinceGrounded.toFixed(2)} / 0.10 s`);
    else setBadge('Jump press buffered', 'buffer 0.12 s');
  }
}

function triggerSwing(): void {
  if (swingT > 0.15 || stamina < 0.7) return;
  lessons.did('swing');
  stamina = Math.max(0, stamina - 1);
  swingT = 0.34;
  swingHitDone = false;
  syncNumbers();
}

function rollChest(count = 1): void {
  lessons.did('open');
  lostHelp.progress();
  let gotAny = false;
  for (let i = 0; i < count; i++) {
    const fHit = fairRng.roll();
    const pHit = Math.random() < 0.25;
    fairHist.push(fHit);
    plainHist.push(pHit);
    const activeHit = opts.fairChance ? fHit : pHit;
    if (activeHit) {
      tokens++;
      gotAny = true;
    }
  }
  chestOpenT = 1.1;
  renderStrip(elStripFair, elStatFair, fairHist);
  renderStrip(elStripPlain, elStatPlain, plainHist);
  syncNumbers();
  playSound('wood_old_planks', 'medium', 'plate', 'hit', 0.65);
  if (gotAny) {
    playSound('brushed_aluminum', 'small', 'drum', 'hit', 0.75);
    course.spawnPuff(course.chestPos.x, 1.35, course.chestPos.z, 0xffd564, 10);
    setBadge(opts.fairChance ? 'Fair chance hit!' : 'Plain chance hit!', `misses ${fairRng.misses}`);
  } else {
    setBadge(opts.fairChance ? 'No token yet (odds rising)' : 'No token (plain 25%)', `next ${(fairRng.next * 100).toFixed(0)}%`);
  }
}

function takeHitFromGuard(): void {
  hp = Math.max(1, hp - 1);
  const push = pos.clone().sub(course.guardPos);
  push.y = 0;
  if (push.lengthSq() < 0.01) push.set(0, 0, 1);
  push.normalize();
  vel.x += push.x * 5.2;
  vel.z += push.z * 5.2;
  vel.y = Math.max(vel.y, 2.2);
  grounded = false;
  if (opts.hitPause) {
    hitPause.hit(0.75);
    hitPauseFlash = 0.08;
  }
  if (opts.shake) camRig.addShake(0.45);
  course.spawnPuff(pos.x, 1.0, pos.z, 0xffc470, 9);
  syncNumbers();
  setBadge('Guard hit! Watch the wind-up', opts.hitPause ? 'hit pause 0.07 s' : 'hit pause off');
}

function groundAt(x: number, z: number): number {
  let top = -Infinity;
  for (const p of course.platforms) {
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && p.topY <= pos.y + 0.55) {
      if (p.topY > top) top = p.topY;
    }
  }
  return top;
}

// Inputs: Keyboard + Pointer Orbit + Touch Stick (`src/input/stick.ts`) + Gamepad
const keys = new Set<string>();
let pendingJumpPress = false;
const setSlow = (v: boolean) => {
  slowMo = v;
  btnSlow.setAttribute('aria-pressed', String(v));
  setBadge(v ? 'Slow motion (0.25×)' : 'Normal speed', v ? '0.10 s / 0.12 s visible' : '');
};
setSlow(slowMo);

btnSlow.onclick = () => setSlow(!slowMo);
btnLost20.onclick = () => {
  lostHelp.update(22, pos.distanceTo(course.gatePos));
  setBadge('Idle clock +20 s', opts.lostHelp ? `glow ${(lostHelp.strength * 100).toFixed(0)}%` : 'hint off');
};
btnMute.onclick = () => {
  soundMuted = !soundMuted;
  btnMute.setAttribute('aria-pressed', String(soundMuted));
  btnMute.textContent = soundMuted ? 'Muted' : 'Sound';
};
btnReset.onclick = resetPlayer;
btnRoll10.onclick = () => rollChest(10);

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!keys.has(k)) {
    if (k === ' ') triggerJump();
    else if (k === 'f' || k === 'j') triggerSwing();
    else if (k === 'e') rollChest(1);
    else if (k === 't') setSlow(!slowMo);
    else if (k === 'm') btnMute.click();
    else if (k === 'r') resetPlayer();
  }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

// Orbit camera by dragging canvas
let orbiting = false;
let lastPX = 0;
let lastPY = 0;
canvas.addEventListener('pointerdown', (e) => {
  orbiting = true;
  lastPX = e.clientX;
  lastPY = e.clientY;
  void sfx.ensureRunning();
});
window.addEventListener('pointermove', (e) => {
  if (!orbiting) return;
  camRig.yaw -= (e.clientX - lastPX) * 0.006;
  camRig.pitch = T.MathUtils.clamp(camRig.pitch + (e.clientY - lastPY) * 0.005, 0.12, 0.85);
  lastPX = e.clientX;
  lastPY = e.clientY;
});
window.addEventListener('pointerup', () => { orbiting = false; });

// Touch stick using engine `shapeStick`
const stickZone = get('gf-stick-zone');
const stickKnob = get('gf-stick-knob');
const stickOut = { x: 0, y: 0 };
let stickId: number | null = null;
let stickOriginX = 0;
let stickOriginY = 0;
stickZone.addEventListener('pointerdown', (e) => {
  stickId = e.pointerId;
  const r = stickZone.getBoundingClientRect();
  stickOriginX = r.left + r.width / 2;
  stickOriginY = r.top + r.height / 2;
  stickZone.setPointerCapture(e.pointerId);
});
stickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickId) return;
  shapeStick(e.clientX - stickOriginX, e.clientY - stickOriginY, 44, 0.14, 1.2, stickOut);
  stickKnob.style.transform = `translate(${stickOut.x * 32}px, ${stickOut.y * 32}px)`;
});
const releaseStick = (e: PointerEvent) => {
  if (e.pointerId !== stickId) return;
  stickId = null;
  stickOut.x = stickOut.y = 0;
  stickKnob.style.transform = '';
};
stickZone.addEventListener('pointerup', releaseStick);
stickZone.addEventListener('pointercancel', releaseStick);

get('gf-btn-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); triggerJump(); });
get('gf-btn-swing').addEventListener('pointerdown', (e) => { e.preventDefault(); triggerSwing(); });
get('gf-btn-open').addEventListener('pointerdown', (e) => { e.preventDefault(); rollChest(1); });

await load.step('shaders');
bindViewportResize(canvas, (w, h) => {
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
});
bot.root.position.copy(pos);
camRig.update(1 / 60, { position: pos, speed: 0, yaw: facing, lookHeight: 1.25 }, 0, 0, 0);
course.updateTrees(camera, 1 / 60);
renderer.render(scene, camera);
await load.done();

const prevGamepad = { jump: false, swing: false, open: false, slow: false };
let lastTime = measuring ? 0 : performance.now();
let rafId = 0;

function readMoveInput(): { x: number; z: number; lookX: number; lookY: number } {
  let ix = 0;
  let iz = 0;
  let lookX = 0;
  let lookY = 0;
  if (keys.has('a') || keys.has('arrowleft')) ix -= 1;
  if (keys.has('d') || keys.has('arrowright')) ix += 1;
  if (keys.has('w') || keys.has('arrowup')) iz -= 1;
  if (keys.has('s') || keys.has('arrowdown')) iz += 1;
  ix += stickOut.x;
  iz += stickOut.y;

  const gp = navigator.getGamepads?.()?.[0];
  if (gp) {
    const lx = Math.abs(gp.axes[0] ?? 0) > 0.16 ? gp.axes[0] : 0;
    const ly = Math.abs(gp.axes[1] ?? 0) > 0.16 ? gp.axes[1] : 0;
    ix += lx;
    iz += ly;
    lookX = Math.abs(gp.axes[2] ?? 0) > 0.16 ? -gp.axes[2] * 0.04 : 0;
    lookY = Math.abs(gp.axes[3] ?? 0) > 0.16 ? gp.axes[3] * 0.03 : 0;
    const bj = !!gp.buttons[0]?.pressed;
    const bs = !!gp.buttons[2]?.pressed;
    const bo = !!(gp.buttons[1]?.pressed || gp.buttons[3]?.pressed);
    const bt = !!(gp.buttons[4]?.pressed || gp.buttons[5]?.pressed);
    if (bj && !prevGamepad.jump) triggerJump();
    if (bs && !prevGamepad.swing) triggerSwing();
    if (bo && !prevGamepad.open) rollChest(1);
    if (bt && !prevGamepad.slow) setSlow(!slowMo);
    prevGamepad.jump = bj;
    prevGamepad.swing = bs;
    prevGamepad.open = bo;
    prevGamepad.slow = bt;
  }
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  return { x: ix, z: iz, lookX, lookY };
}

function step(realDt: number): void {
  const scaledDt = realDt * (slowMo ? 0.25 : 1);
  // HitPause takes real dt so freeze length matches at 30 / 60 / 120 fps
  const dt = hitPause.take(scaledDt);
  if (hitPauseFlash > 0) hitPauseFlash -= realDt;

  const input = readMoveInput();
  const moveSpeed = 5.4;

  // World move aligned with camera yaw
  const fwdX = -Math.sin(camRig.yaw);
  const fwdZ = -Math.cos(camRig.yaw);
  const rightX = Math.cos(camRig.yaw);
  const rightZ = -Math.sin(camRig.yaw);
  const wx = rightX * input.x - fwdX * input.z;
  const wz = rightZ * input.x - fwdZ * input.z;
  const mag = Math.hypot(wx, wz);

  if (mag > 0.08) {
    lessons.did('move');
    vel.x = T.MathUtils.lerp(vel.x, wx * moveSpeed, Math.min(1, dt * 12));
    vel.z = T.MathUtils.lerp(vel.z, wz * moveSpeed, Math.min(1, dt * 12));
    facing = Math.atan2(-wx, -wz);
  } else {
    vel.x = T.MathUtils.lerp(vel.x, 0, Math.min(1, dt * 10));
    vel.z = T.MathUtils.lerp(vel.z, 0, Math.min(1, dt * 10));
  }

  // JumpHelp (`0.10 s` coyote + `0.12 s` buffer) vs strict grounded-only jump
  if (opts.jumpHelp) {
    if (jumpHelp.update(dt, grounded, pendingJumpPress)) {
      vel.y = 7.4;
      grounded = false;
      setBadge('Jumped!', sinceGrounded > 0.01 ? `coyote ${sinceGrounded.toFixed(2)} s` : '0.10 / 0.12 s');
      playSound('tire_rubber', 'small', 'block', 'hit', 0.35);
    }
  } else if (pendingJumpPress && grounded) {
    vel.y = 7.4;
    grounded = false;
    setBadge('Strict jump (no coyote)', '0.00 s window');
    playSound('tire_rubber', 'small', 'block', 'hit', 0.35);
  }
  pendingJumpPress = false;

  const wasGrounded = grounded;
  vel.y -= 18.5 * dt;
  pos.x += vel.x * dt;
  pos.z += vel.z * dt;
  pos.y += vel.y * dt;

  // Keep player roughly inside the courtyard width
  pos.x = T.MathUtils.clamp(pos.x, -5.6, 5.6);
  pos.z = T.MathUtils.clamp(pos.z, -32.6, 3.6);

  const gY = groundAt(pos.x, pos.z);
  if (gY > -100 && pos.y <= gY && vel.y <= 0) {
    pos.y = gY;
    if (!wasGrounded) {
      playSound('concrete', 'small', 'block', 'drop', 0.45);
      course.spawnPuff(pos.x, gY + 0.06, pos.z, 0xd9cbb2, 5);
    }
    vel.y = 0;
    grounded = true;
    sinceGrounded = 0;
  } else {
    grounded = false;
    sinceGrounded += dt;
  }

  // Gentle trough bounce (zero death/gore!)
  if (pos.y < -1.45) {
    pos.set(0, 0.38, -3.6);
    vel.set(0, 0, 0);
    grounded = true;
    sinceGrounded = 0;
    setBadge('Caught softly in the moss trough', opts.jumpHelp ? 'try 0.10 s coyote' : 'turn Jump Help ON');
  }

  // Stamina recharge
  stamina = Math.min(5, stamina + dt * 1.45);

  // Stick swing & hit detection against dummy and wooden guard
  if (swingT > 0) {
    swingT = Math.max(0, swingT - dt);
    if (!swingHitDone && swingT < 0.22) {
      const dd = Math.hypot(pos.x - course.dummyPos.x, pos.z - course.dummyPos.z);
      const dg = Math.hypot(pos.x - course.guardPos.x, pos.z - course.guardPos.z);
      if (dd < 2.2) {
        swingHitDone = true;
        dummyWobbleVel = 9.5;
        if (opts.hitPause) { hitPause.hit(0.68); hitPauseFlash = 0.07; }
        if (opts.shake) camRig.addShake(0.38);
        course.spawnPuff(course.dummyPos.x, 1.15, course.dummyPos.z, 0xf2d194, 9);
        playSound('wood_raw', 'medium', 'bar', 'hit', 0.85);
        setBadge('Dummy struck!', opts.hitPause ? 'hit pause 0.06 s' : 'hit pause off');
      } else if (dg < 2.3) {
        swingHitDone = true;
        guardTel.cancel();
        guardCooldown = 0.9;
        if (opts.hitPause) { hitPause.hit(0.8); hitPauseFlash = 0.08; }
        if (opts.shake) camRig.addShake(0.42);
        course.spawnPuff(course.guardPos.x, 1.2, course.guardPos.z, 0xffd278, 10);
        playSound('wood_raw', 'large', 'bar', 'hit', 0.92);
        setBadge('Guard interrupted!', opts.hitPause ? 'hit pause 0.07 s' : 'hit pause off');
      }
    }
  }

  // Spring dummy wobble
  dummyWobbleVel -= dummyWobble * 68 * dt;
  dummyWobbleVel *= Math.exp(-5.5 * dt);
  dummyWobble += dummyWobbleVel * dt;
  course.dummyPivot.rotation.x = -dummyWobble * 0.28;

  // Wooden guard Telegraph logic
  const gDist = Math.hypot(pos.x - course.guardPos.x, pos.z - course.guardPos.z);
  course.guardRoot.rotation.y = Math.atan2(pos.x - course.guardPos.x, pos.z - course.guardPos.z);
  if (guardCooldown > 0) guardCooldown -= dt;
  if (opts.telegraph) {
    if (gDist < 3.1 && guardTel.phase === 'ready' && guardCooldown <= 0) {
      guardTel.start();
    }
    guardTel.update(dt);
    const lift = guardTel.lift;
    course.guardArm.rotation.x = guardTel.phase === 'warning' ? -lift * 1.95 : guardTel.phase === 'strike' ? 0.55 : guardTel.phase === 'recover' ? 0.25 : 0;
    course.guardEyeMat.emissiveIntensity = guardTel.phase === 'warning' ? 0.4 + lift * 2.8 : 0.25;
    course.guardRingMat.emissiveIntensity = guardTel.phase === 'warning' ? 0.3 + lift * 1.8 : 0.05;
  } else {
    if (gDist < 2.6 && guardCooldown <= 0) {
      guardCooldown = 1.15;
      instantStrikeLeft = 0.14;
      playSound('wood_old_planks', 'medium', 'bar', 'hit', 0.55);
      takeHitFromGuard();
    }
    if (instantStrikeLeft > 0) instantStrikeLeft -= dt;
    course.guardArm.rotation.x = instantStrikeLeft > 0 ? 0.55 : 0;
    course.guardEyeMat.emissiveIntensity = 0.2;
    course.guardRingMat.emissiveIntensity = 0.04;
  }

  // Chest lid & floating token animation
  if (chestOpenT > 0) {
    chestOpenT = Math.max(0, chestOpenT - dt);
    course.chestLid.rotation.x = -Math.sin(Math.min(1, chestOpenT) * Math.PI) * 1.15;
    course.chestToken.visible = true;
    course.chestToken.rotation.y += dt * 4;
    course.chestToken.position.y = 1.2 + Math.sin(chestOpenT * Math.PI) * 0.55;
  } else {
    course.chestLid.rotation.x = 0;
    course.chestToken.visible = false;
  }
  const cNear = Math.hypot(pos.x - course.chestPos.x, pos.z - course.chestPos.z) < 2.6;
  course.chestGlowMat.emissiveIntensity = cNear ? 0.9 : 0.15;

  // LostHelp (nothing for 20 s, then soft growing glow on side ledge + gate crest)
  const distGate = pos.distanceTo(course.gatePos);
  if (opts.lostHelp) {
    const glow = lostHelp.update(realDt, distGate);
    const pulse = 0.72 + Math.sin(performance.now() * 0.005) * 0.28;
    course.lostLedgeMat.emissiveIntensity = glow * 1.35 * pulse;
    course.lostHandleMat.emissiveIntensity = glow * 2.2 * pulse;
  }
  if (!wonGate && distGate < 2.5) {
    wonGate = true;
    lostHelp.progress();
    course.spawnPuff(course.gatePos.x, 2.2, course.gatePos.z, 0xffe28a, 14);
    playSound('brushed_aluminum', 'medium', 'drum', 'hit', 0.85);
    setBadge('Reached the courtyard gate!', `contrast ${course.contrastValue.toFixed(1)}:1`, 4);
  }

  // FirstLessons (silent unless player doesn't discover the action within 12 s)
  if (opts.lessons) {
    let here: string | undefined;
    if (pos.z < -21.5) here = 'open';
    else if (pos.z < -9.5) here = 'swing';
    else if (pos.z < -2.0) here = 'jump';
    else here = 'move';
    const lid = lessons.update(realDt, here);
    if (lid) {
      elLesson.textContent = LESSON_WORDS[lid] ?? '';
      elLesson.hidden = false;
    } else {
      elLesson.hidden = true;
    }
  } else {
    elLesson.hidden = true;
  }

  course.tickPuffs(dt);
  bot.root.position.copy(pos);
  bot.root.rotation.y = facing;
  bot.animate(dt, Math.hypot(vel.x, vel.z), grounded, swingT > 0 ? 1 - swingT / 0.34 : 0);
  syncNumbers();

  if (badgeTimer > 0) {
    badgeTimer -= realDt;
    if (badgeTimer <= 0 && !lastWindowText) {
      elEvent.textContent = slowMo ? 'Slow motion (0.25×)' : 'Explore the courtyard';
    }
  }

  camRig.update(realDt, { position: pos, speed: Math.hypot(vel.x, vel.z), yaw: facing, lookHeight: 1.25 }, input.lookX, input.lookY, 0);
  renderer.render(scene, camera);
}

function frame(now: number): void {
  const realDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  step(realDt);
  course.updateTrees(camera, realDt);
  if (!measuring) rafId = requestAnimationFrame(frame);
}
if (measuring) meter({ renderer })!(frame);
else rafId = requestAnimationFrame(frame);

// Read-only / test inspection hook for automated proof capture
(window as unknown as Record<string, unknown>).__gameFeel = {
  backend: info.backendName,
  tier,
  opts,
  contrast: course.contrastValue,
  setPose(x: number, y: number, z: number, yaw = 0, camYaw = 0, camPitch = 0.28, camDist = 6.2) {
    pos.set(x, y, z);
    vel.set(0, 0, 0);
    facing = yaw;
    grounded = y <= 0.02;
    camRig.yaw = camYaw;
    camRig.pitch = camPitch;
    camRig.distance = camDist;
    bot.root.position.copy(pos);
    bot.root.rotation.y = facing;
    for (let i = 0; i < 40; i++) camRig.update(0.05, { position: pos, speed: 0, yaw: facing, lookHeight: 1.25 }, 0, 0, 0);
    course.updateTrees(camera, 1 / 60);
    renderer.render(scene, camera);
  },
  setOpt(key: keyof typeof opts, val: boolean) {
    opts[key] = val;
    if (key === 'hitPause') hitPause.enabled = val;
    if (key === 'leading') course.setLeading(val);
    if (key === 'plainNumbers') elNumbers.hidden = !val;
    if (key === 'worldGauge') bot.setGauges(hp / 5, stamina / 5, val);
    if (key === 'lostHelp' && !val) {
      course.lostLedgeMat.emissiveIntensity = 0;
      course.lostHandleMat.emissiveIntensity = 0;
    }
    renderer.render(scene, camera);
  },
  setHpStamina(newHp: number, newSt: number) {
    hp = newHp;
    stamina = newSt;
    syncNumbers();
    renderer.render(scene, camera);
  },
  showWarning() {
    guardTel.cancel();
    guardTel.start();
    guardTel.update(0.28);
    course.guardArm.rotation.x = -guardTel.lift * 1.95;
    course.guardEyeMat.emissiveIntensity = 2.8;
    course.guardRingMat.emissiveIntensity = 1.9;
    renderer.render(scene, camera);
  },
  showLostGlow(secs = 32) {
    lostHelp.update(secs, pos.distanceTo(course.gatePos));
    course.lostLedgeMat.emissiveIntensity = lostHelp.strength * 1.4;
    course.lostHandleMat.emissiveIntensity = lostHelp.strength * 2.2;
    renderer.render(scene, camera);
  },
  hitDummy() {
    dummyWobbleVel = 9.5;
    if (opts.hitPause) hitPause.hit(0.75);
    if (opts.shake) camRig.addShake(0.45);
    course.spawnPuff(course.dummyPos.x, 1.15, course.dummyPos.z, 0xf2d194, 10);
    setBadge('Dummy struck!', opts.hitPause ? 'hit pause 0.06 s' : 'hit pause off');
    renderer.render(scene, camera);
  },
  rollChest,
  setSlow,
  stats() {
    return { hp, stamina, tokens, fairTries: fairHist.length, plainTries: plainHist.length, fairHits: fairHist.filter(Boolean).length, plainHits: plainHist.filter(Boolean).length, lostStrength: lostHelp.strength, badge: lastEventText, win: lastWindowText };
  },
};

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(rafId);
  course.dispose();
  sfx.dispose?.();
});
