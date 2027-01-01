import { measuring, meter } from '../compare/measure';
/**
 * Job 149 demo: Rooms you can hear (`examples/features/room-sound/`).
 *
 * Walk continuously through **4 connected acoustic spaces** with a bouncing ball while 20 rays
 * sample wall distances, materials, open sky, parallel-wall flutter, and doorway occlusion —
 * sending straight into `src/audio/mixer.ts` (`Mixer`) + `src/audio/rack.ts` (`Rack`) from `feat/sound-studio`!
 */
import * as THREE from 'three/webgpu';
import {
  RoomSoundEngine,
  buildDemoAcousticWorld,
  estimateRoomAcoustics,
  measureZoneImpulseTail,
  type AcousticZoneId,
  type RoomAcousticEstimate,
} from '../../../src/experimental/roomSound';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
const phone = params.get('tier') === 'phone' || matchMedia('(pointer: coarse)').matches;
const initZone: AcousticZoneId =
  params.get('zone') === 'tunnel'
    ? 'tunnel'
    : params.get('zone') === 'forest'
      ? 'forest'
      : params.get('zone') === 'small_room'
        ? 'small_room'
        : 'garage';

const ZONE_X: Record<AcousticZoneId, number> = {
  garage: -12.5,
  tunnel: 2.5,
  forest: 18.5,
  small_room: 28.4,
};

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.25 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x162235);
scene.fog = new THREE.Fog(0x1e2e45, 22, 70);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 120);
scene.add(new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.15));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.8);
sun.position.set(16, 26, 14);
scene.add(sun);

// ── Build visual 3D geometry matching exact `buildDemoAcousticWorld()` AABBs! ──
const worldBoxes = buildDemoAcousticWorld();
const MAT_COLOR: Record<string, number> = {
  concrete: 0x6b7280,
  tile: 0x9aa4b2,
  wood: 0x7c5334,
  plaster: 0xd8d0c4,
  rug: 0x7c2d3b,
  foliage: 0x2f5e3b,
  snow: 0xe6eff8,
};
for (const b of worldBoxes) {
  const sx = b.max[0] - b.min[0],
    sy = b.max[1] - b.min[1],
    sz = b.max[2] - b.min[2];
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshStandardMaterial({
      color: MAT_COLOR[b.material] ?? 0x888888,
      roughness: b.material === 'tile' ? 0.28 : 0.88,
    }),
  );
  m.position.set((b.min[0] + b.max[0]) * 0.5, (b.min[1] + b.max[1]) * 0.5, (b.min[2] + b.max[2]) * 0.5);
  scene.add(m);
}

// Tunnel sodium lights & forest pine cones for clear visual identity!
for (let x = -3; x <= 9; x += 4) {
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.1, 0.45),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.9, 0.9) }),
  );
  strip.position.set(x, 4.3, 0);
  scene.add(strip);
}
const pineTopMat = new THREE.MeshStandardMaterial({ color: 0x1f4f33, roughness: 0.9 });
for (const [tx, tz] of [
  [15.9, -3.6],
  [21.0, 4.1],
  [17.8, 5.0],
  [22.9, -4.3],
]) {
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.2, 7), pineTopMat);
  cone.position.set(tx, 3.8, tz);
  scene.add(cone);
}

// Bouncing red rubber ball!
const ball = new THREE.Mesh(
  new THREE.SphereGeometry(0.28, 20, 14),
  new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35, metalness: 0.08 }),
);
scene.add(ball);

// Live 20-ray probe visualization lines
const rayPosBuf = new Float32Array(20 * 2 * 3);
const rayColBuf = new Float32Array(20 * 2 * 3);
const rayGeo = new THREE.BufferGeometry();
rayGeo.setAttribute('position', new THREE.BufferAttribute(rayPosBuf, 3));
rayGeo.setAttribute('color', new THREE.BufferAttribute(rayColBuf, 3));
const rayLines = new THREE.LineSegments(
  rayGeo,
  new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }),
);
rayLines.frustumCulled = false;
scene.add(rayLines);

// ── State & Audio Engine (created lazily on first gesture or auto when toggled) ──
let playerX = ZONE_X[initZone];
let playerZ = 0;
let roomEnabled = true;
let phoneEq = phone;
let ballBehindWall = false;
let autoWalk = false;
let showRays = true;
let ballY = 0.28;
let ballVy = 4.6;
let audioEngine: RoomSoundEngine | null = null;
const keys = new Set<string>();

function ensureAudio(): RoomSoundEngine | null {
  if (audioEngine) return audioEngine;
  try {
    audioEngine = new RoomSoundEngine();
    audioEngine.setRoomEnabled(roomEnabled);
    audioEngine.setPhoneSpeaker(phoneEq);
    return audioEngine;
  } catch {
    return null;
  }
}

const echoCanvas = document.getElementById('echoPlot') as HTMLCanvasElement;
const echoCtx = echoCanvas.getContext('2d')!;
const statsEl = document.getElementById('stats') as HTMLDivElement;

function drawEchoPlot(est: RoomAcousticEstimate): void {
  const w = echoCanvas.width,
    h = echoCanvas.height;
  echoCtx.fillStyle = 'rgba(5, 9, 18, 0.96)';
  echoCtx.fillRect(0, 0, w, h);

  // Decay envelope curve (`RT60`)
  echoCtx.strokeStyle = roomEnabled ? 'rgba(56, 189, 248, 0.72)' : 'rgba(148, 163, 184, 0.35)';
  echoCtx.lineWidth = 2;
  echoCtx.beginPath();
  for (let x = 0; x < w; x++) {
    const tSec = (x / w) * 2.5;
    const amp = roomEnabled ? Math.exp((-6.9 / Math.max(0.18, est.rt60Sec)) * tSec) : Math.exp(-32 * tSec);
    const y = h - 10 - amp * (h - 20);
    if (x === 0) echoCtx.moveTo(x, y);
    else echoCtx.lineTo(x, y);
  }
  echoCtx.stroke();

  // Early echo spikes (colored orange for tunnel flutter / cyan for reflections)
  if (roomEnabled) {
    for (const e of est.earlyEchoes) {
      const px = Math.min(w - 4, (e.delayMs / 100) * w * 0.42);
      const ph = e.gain * (h - 24);
      echoCtx.strokeStyle = est.flutterMs > 0 ? '#f59e0b' : '#38bdf8';
      echoCtx.lineWidth = 2;
      echoCtx.beginPath();
      echoCtx.moveTo(px, h - 8);
      echoCtx.lineTo(px, h - 8 - ph);
      echoCtx.stroke();
    }
    if (est.flutterMs > 0) {
      for (let k = 1; k <= 10; k++) {
        const px = ((est.flutterMs * k) / 1000 / 2.5) * w;
        if (px > w) break;
        const ph = Math.pow(est.flutterFeedback, k * 0.55) * (h - 26);
        echoCtx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        echoCtx.beginPath();
        echoCtx.moveTo(px, h - 8);
        echoCtx.lineTo(px, h - 8 - ph);
        echoCtx.stroke();
      }
    }
  }
  echoCtx.fillStyle = '#e2e8f0';
  echoCtx.font = 'bold 10px ui-monospace, monospace';
  echoCtx.fillText(
    roomEnabled
      ? `RT60 ${est.rt60Sec.toFixed(2)}s · ${est.flutterMs > 0 ? `FLUTTER ${est.flutterMs}ms` : 'SMOOTH TAIL'}`
      : 'DRY (BEFORE)',
    8,
    13,
  );
}

// ── UI Bindings ──
const btnMode = document.getElementById('btnMode') as HTMLButtonElement;
const btnEq = document.getElementById('btnEq') as HTMLButtonElement;
const btnBounce = document.getElementById('btnBounce') as HTMLButtonElement;
const btnOcc = document.getElementById('btnOcc') as HTMLButtonElement;
const btnWalk = document.getElementById('btnWalk') as HTMLButtonElement;
const btnRays = document.getElementById('btnRays') as HTMLButtonElement;

function jumpZone(z: AcousticZoneId): void {
  autoWalk = false;
  btnWalk.className = '';
  playerX = ZONE_X[z];
  playerZ = 0;
  ballBehindWall = false;
  btnOcc.textContent = 'Ball: Open Door';
  document
    .querySelectorAll('[data-zone]')
    .forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.zone === z));
  ballVy = 5.0;
  ballY = 0.35;
  ensureAudio()?.playBallBounce(0.9);
}

document.querySelectorAll('[data-zone]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => jumpZone((el as HTMLElement).dataset.zone as AcousticZoneId);
});
btnMode.onclick = () => {
  roomEnabled = !roomEnabled;
  ensureAudio()?.setRoomEnabled(roomEnabled);
  btnMode.textContent = roomEnabled ? 'After: Room Rays' : 'Before: Dry';
  btnMode.className = roomEnabled ? 'on' : '';
};
if (phoneEq) {
  btnEq.textContent = 'Phone Speaker';
  btnEq.className = 'on';
}
btnEq.onclick = () => {
  phoneEq = !phoneEq;
  ensureAudio()?.setPhoneSpeaker(phoneEq);
  btnEq.textContent = phoneEq ? 'Phone Speaker' : 'Headphones';
  btnEq.className = phoneEq ? 'on' : '';
};
btnBounce.onclick = () => {
  ballVy = 5.4;
  ensureAudio()?.playBallBounce(0.95);
};
btnOcc.onclick = () => {
  ballBehindWall = !ballBehindWall;
  if (ballBehindWall) {
    playerX = -8.2;
    playerZ = 3.2;
  }
  btnOcc.textContent = ballBehindWall ? 'Ball: Behind Wall' : 'Ball: Open Door';
  btnOcc.className = ballBehindWall ? 'act' : '';
  ensureAudio()?.playBallBounce(0.9);
};
btnWalk.onclick = () => {
  ensureAudio()?.playBallBounce();
  autoWalk = !autoWalk;
  btnWalk.className = autoWalk ? 'on' : '';
};
btnRays.onclick = () => {
  showRays = !showRays;
  rayLines.visible = showRays;
  btnRays.className = showRays ? 'on' : '';
};

window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

let frames = 0;
let lastEst: RoomAcousticEstimate = estimateRoomAcoustics(
  [playerX, 1.6, 0],
  [playerX + 2.5, 0.5, 0],
  worldBoxes,
);
let lastNow = measuring ? 0 : performance.now();

function tick(stamp: number): void {
  const now = measuring ? stamp : performance.now();
  const dt = Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;

  if (autoWalk) {
    playerX += dt * 3.8;
    if (playerX > 29.8) playerX = -15.5;
  } else {
    if (keys.has('d') || keys.has('arrowright')) playerX = Math.min(29.8, playerX + dt * 5.2);
    if (keys.has('a') || keys.has('arrowleft')) playerX = Math.max(-16.8, playerX - dt * 5.2);
    if (keys.has('w') || keys.has('arrowup')) playerZ = Math.max(-2.2, playerZ - dt * 4.0);
    if (keys.has('s') || keys.has('arrowdown')) playerZ = Math.min(2.2, playerZ + dt * 4.0);
  }

  // Ball physics
  ballVy -= 11.5 * dt;
  ballY += ballVy * dt;
  if (ballY < 0.28) {
    ballY = 0.28;
    if (Math.abs(ballVy) > 0.9) {
      ballVy = Math.abs(ballVy) * 0.86;
      if (audioEngine && audioEngine.ctx.state === 'running') {
        audioEngine.playBallBounce(Math.min(1, ballVy / 5.5));
      }
    } else {
      ballVy = 4.6; // keep bouncing steadily as demo heartbeat
    }
  }

  const ballX = ballBehindWall ? -3.0 : Math.min(30.4, playerX + 2.4);
  const ballZ = ballBehindWall ? 3.2 : playerZ;
  ball.position.set(ballX, ballY, ballZ);

  const listener: [number, number, number] = [playerX, 1.65, playerZ];
  const est = estimateRoomAcoustics(listener, [ballX, ballY, ballZ], worldBoxes);
  lastEst = est;
  audioEngine?.update(est);

  // Update live 20-ray visualization lines (anchored slightly ahead of eye so sky & wall hits stay clearly visible!)
  const rayOrigX = Math.min(30.2, listener[0] + 0.5);
  for (let i = 0; i < est.rays.length; i++) {
    const r = est.rays[i];
    const i6 = i * 6;
    rayPosBuf[i6 + 0] = rayOrigX;
    rayPosBuf[i6 + 1] = listener[1] - 0.15;
    rayPosBuf[i6 + 2] = listener[2];
    rayPosBuf[i6 + 3] = r.point[0];
    rayPosBuf[i6 + 4] = r.point[1];
    rayPosBuf[i6 + 5] = r.point[2];
    const [cr, cg, cb] = r.escapedToSky
      ? [0.22, 0.82, 1.0]
      : r.material === 'foliage' || r.material === 'snow' || r.material === 'rug'
        ? [0.25, 0.92, 0.45]
        : [0.98, 0.68, 0.22];
    rayColBuf[i6 + 0] = cr;
    rayColBuf[i6 + 1] = cg;
    rayColBuf[i6 + 2] = cb;
    rayColBuf[i6 + 3] = cr;
    rayColBuf[i6 + 4] = cg;
    rayColBuf[i6 + 5] = cb;
  }
  rayGeo.attributes.position.needsUpdate = true;
  rayGeo.attributes.color.needsUpdate = true;

  camera.position.set(playerX - 1.4, 2.05, playerZ + 0.35);
  camera.lookAt(playerX + 4.2, 1.35, ballZ * 0.4);
  if (window.innerWidth < 600)
    camera.setViewOffset(
      window.innerWidth,
      window.innerHeight,
      0,
      window.innerHeight * 0.21,
      window.innerWidth,
      window.innerHeight,
    );
  else if (camera.view?.enabled) camera.clearViewOffset();
  renderer.render(scene, camera);
  frames++;

  if (frames % 6 === 0 || frames < 4) {
    drawEchoPlot(est);
    document
      .querySelectorAll('[data-zone]')
      .forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.zone === est.zone));
    statsEl.textContent =
      `zone    : ${est.zone.toUpperCase()} · open sky ${Math.round(est.openSkyFraction * 100)}%\n` +
      `reverb  : RT60 ${est.rt60Sec.toFixed(2)}s · send ${est.reverbSend.toFixed(2)} · LP ${est.tailLowpassHz}Hz\n` +
      `path    : ${est.occluded ? `OCCLUDED (${est.occlusionHz}Hz)` : 'OPEN DOORWAY'} · flutter ${est.flutterMs}ms`;
  }
  (window as unknown as Record<string, unknown>).__rsFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth,
    h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__rsSet = (opts: Partial<{ zone: AcousticZoneId; room: boolean; occluded: boolean; rays: boolean }>) => {
  if (opts.zone) jumpZone(opts.zone);
  if (opts.room !== undefined) {
    roomEnabled = opts.room;
    audioEngine?.setRoomEnabled(roomEnabled);
    btnMode.textContent = roomEnabled ? 'After: Room Rays' : 'Before: Dry';
    btnMode.className = roomEnabled ? 'on' : '';
  }
  if (opts.occluded !== undefined) {
    ballBehindWall = opts.occluded;
    if (ballBehindWall) {
      playerX = -8.2;
      playerZ = 3.2;
    }
    btnOcc.textContent = ballBehindWall ? 'Ball: Behind Wall' : 'Ball: Open Door';
  }
  if (opts.rays !== undefined) {
    showRays = opts.rays;
    rayLines.visible = showRays;
  }
};
win.__rsStats = () => ({ ...lastEst, tail: measureZoneImpulseTail(lastEst) });
win.__rsMeasureAllZones = () => {
  const out: Record<string, unknown> = {};
  for (const [z, x] of Object.entries(ZONE_X)) {
    const e = estimateRoomAcoustics([x, 1.6, 0], [x + 2.5, 0.5, 0], worldBoxes);
    out[z] = {
      rt60Sec: e.rt60Sec,
      skyPct: Math.round(e.openSkyFraction * 100),
      flutterMs: e.flutterMs,
      tailLpHz: e.tailLowpassHz,
      ...measureZoneImpulseTail(e),
    };
  }
  return out;
};
win.__rsReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
