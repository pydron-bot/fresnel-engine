import * as THREE from 'three/webgpu';
import { EngineLoop, GameCameraRig, Haptics, createTouchTuning, delegateTaps, suspendWhenHidden } from '../../src/index';
import { GamePipeline, tierFromUrlOrDevice } from '../../src/webgpu';
import { PictureQuality } from './pictureQuality';
import {
  VehicleActor,
  forwardSpeed,
  lateralSpeed,
  vehicleSpeed,
  createCarSound,
  describeCarSound,
  CarEngineAudio,
} from '../../src/kits/vehicles/index';
import { CurbsideInput, CURBSIDE_TUNE_KEY } from './controls/curbsideInput';
import { mountCurbsidePad } from './controls/curbsidePad';
import { createPhysicsCar } from './curbsidePhysics';
import { SportDrive } from './sportDrive';
import { HANDLING_DEFAULTS, drivingShaping } from './handlingSettings';
import { createEngine } from './engineProfiles';
import { DRIVE_MODES, RoadFeedback, chaseRate, cornerLead, driveMode, stickStyle } from './driving';
import { CourseRun, courseDistance, courseSurface, gates } from './drivingCourse';
import { buildCourse } from './courseScenery';
import { createCarBodyPose } from '../../src/vfx/carBody';
import './practice.css';

const surfaces = {
  dry: { grip: 1, top: 1 },
  wet: { grip: 0.7, top: 1 },
  grass: { grip: 0.48, top: 0.55 },
};

/** Separate page and session so practice can never bank cash, advance a mission or overwrite a save. */
export async function practice() {
  const params = new URLSearchParams(location.search);
  const reduced = params.get('reduced') === '1';
  document.title = 'Curbside · Proving Ground';
  document.body.classList.add('practice');
  document.body.dataset.scene = 'play';
  document.body.innerHTML = `
    <header class="practice-bar">
      <div><b>PROVING GROUND</b><strong id="task">Preparing track…</strong></div>
      <select aria-label="Handling">${DRIVE_MODES.map((m) => `<option value="${m.value}">${m.label}</option>`).join('')}</select>
      <button id="restart">Reset</button><button id="leave">Exit</button>
    </header>
    <div id="telemetry"></div><div id="tip"></div>`;
  const el = (id: string) => document.getElementById(id)!;
  const select = document.querySelector('select')!;
  // Reset and Exit answer a second thumb while the other holds a pedal.
  delegateTaps(document.body);
  const driver = new SportDrive(driveMode(params.get('handling')), false);
  select.value = driver.mode;
  el('leave').onclick = () => {
    if (params.get('from') === 'driving-settings') window.close();
    const url = new URL(location.href);
    for (const k of ['course', 'handling', 'horizontal', 'left', 'rumble', 'reduced', 'volume', 'from'])
      url.searchParams.delete(k);
    location.replace(url);
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 500);
  const picture = PictureQuality.ofPage(tierFromUrlOrDevice(''));
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: picture.asked ?? picture.level,
    bloomStrength: 0,
    settings: { fog: false, froxelFog: false, clouds: 'off' },
    maxPixelRatioByTier: { phone: 1.2 },
  });
  const { sunDir, sunColor, hoop } = buildCourse(scene);
  const car = new VehicleActor(scene, () => 0);
  car.setPaintColor(0xff461c, 0.28);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.08, 4.32),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, color: 0x141924 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.035;
  scene.add(shadow);

  const controls = new CurbsideInput();
  controls.setDriving(true);
  controls.steering = 'classic';
  const haptics = new Haptics({
    device: () => controls.lastDevice,
    pad: () => controls.pad,
    allowed: () => params.get('rumble') !== '0',
  });
  const feedback = new RoadFeedback();
  const pad = mountCurbsidePad({
    root: document.body,
    out: controls.touch,
    tuning: createTouchTuning(CURBSIDE_TUNE_KEY),
    haptics,
    walkSpeed: 4,
    runSpeed: 7,
    steering: 'classic',
    leftHanded: params.get('left') === '1',
  });
  pad.setMode('car', false);
  controls.addResetHook(() => pad.reset());
  const sound = new CarEngineAudio(() => createEngine('sports'));
  const engine = createCarSound();
  const volume = Math.min(1, Math.max(0, Number(params.get('volume') ?? 0.55)));
  let audio: AudioContext | null = null;
  let mix: GainNode | null = null;
  function startAudio() {
    if (!window.AudioContext || !volume) return;
    if (!audio) {
      audio = new AudioContext();
      suspendWhenHidden(audio);
      mix = audio.createGain();
      mix.gain.value = volume;
      mix.connect(audio.destination);
    }
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  }
  window.addEventListener('pointerdown', startAudio);
  window.addEventListener('keydown', startAudio);

  let sim = createPhysicsCar('sports');
  let run = new CourseRun();
  let rig: GameCameraRig;
  let wheel = 0;
  const base = createCarBodyPose();
  const best = new Map<string, number>();
  function reset() {
    controls.resetAll();
    feedback.reset();
    driver.mode = driveMode(select.value);
    driver.reset();
    controls.steerShaping = drivingShaping(HANDLING_DEFAULTS, driver.mode);
    pad.controller.setDriveStick(stickStyle(driver.mode, params.get('horizontal') === '1'));
    sim = createPhysicsCar('sports');
    run = new CourseRun();
    car.yaw = sim.heading;
    car.speed = wheel = 0;
    car.position.set(0, 0, 0);
    car.resetInterpolation();
    rig = new GameCameraRig(camera, () => 0);
    rig.yaw = 0;
    rig.pitch = 0.24;
    rig.distance = 10.2;
    rig.chaseFollowRate = chaseRate(driver.mode);
    if (!reduced) rig.feel = { surge: 1, speed: 1, lean: 1, shake: 1 };
  }
  el('restart').onclick = reset;
  select.onchange = reset;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') reset();
  });
  reset();
  const loop = new EngineLoop({
    onFixedUpdate(dt) {
      if (run.complete) return;
      const input = controls.readVehicle(sim, dt);
      input.boost = false;
      const surface = courseSurface(sim.x, sim.z);
      driver.step(sim, input, dt, sim.damage, surfaces[surface]);
      wheel = driver.active ? driver.steer : input.steer;
      const lateral = lateralSpeed(sim);
      const pulse = driver.mode === 'classic' ? 0 : feedback.step(dt, forwardSpeed(sim), lateral, surface !== 'grass');
      if (pulse) haptics.pulse(pulse, 24);
      describeCarSound(engine, sim, input, 'sports', surface === 'grass' ? 0.8 : 0);
      run.step(dt, sim.x, sim.z, vehicleSpeed(sim), lateral);
      if (run.complete) best.set(driver.mode, Math.min(best.get(driver.mode) ?? Infinity, run.seconds));
      car.capturePrevious();
      car.yaw = sim.heading;
      car.position.set(sim.x, 0, sim.z);
      car.speed = forwardSpeed(sim);
      car.group.position.copy(car.position);
      const pose = driver.pose(base)!;
      car.group.rotation.set(pose.pitch, car.yaw, pose.roll, 'YXZ');
      car.commitVisualPose();
      if (courseDistance(sim.x, sim.z) > 14 || sim.z > 22) reset();
    },
    onRender(dt, alpha) {
      controls.pollGamepad();
      if (document.body.dataset.device !== controls.lastDevice) document.body.dataset.device = controls.lastDevice;
      car.interpolate(alpha);
      shadow.position.set(car.renderPosition.x, 0.024, car.renderPosition.z);
      shadow.rotation.set(-Math.PI / 2, car.renderYaw, 0, 'YXZ');
      car.syncLooks(dt, sunDir, sunColor, 0, -0.5 * wheel, engine.throttle < 0 ? 1 : 0);
      rig.update(
        dt,
        {
          position: car.renderPosition,
          yaw: car.renderYaw,
          speed: car.speed,
          chaseYawLead: reduced ? 0 : cornerLead(driver.mode, car.speed, sim.yawRate, lateralSpeed(sim), sim.slide),
        },
        0,
        0,
        0,
      );
      sound.update(audio, mix, run.complete ? null : engine, dt);
      const target = run.target;
      hoop.visible = !run.complete;
      const touch = controls.lastDevice === 'touch';
      if (target) {
        hoop.position.set(target.x, 0.06, target.z);
        hoop.rotation.y = Math.atan2(target.x - sim.x, target.z - sim.z);
        const angle = hoop.rotation.y - sim.heading;
        const hint = Math.cos(angle) < 0.2 ? (Math.sin(angle) < 0 ? ' ↷' : ' ↶') : '';
        el('task').textContent = `${run.next + 1}/${gates.length} · ${target.cue}${hint}`;
      } else el('task').textContent = 'Complete · ' + run.seconds.toFixed(2) + ' s';
      const pb = best.get(driver.mode);
      el('telemetry').textContent =
        `${Math.round(vehicleSpeed(sim) * 3.6)} km/h   ·   ${run.seconds.toFixed(2)} s   ·   ${courseSurface(sim.x, sim.z).toUpperCase()}`;
      el('tip').textContent = run.complete
        ? `Best ${pb?.toFixed(2)} s · Peak slip ${Math.round(run.peakSlip)}°`
        : run.seconds === 0
          ? touch
            ? 'Hold GAS · Steer with your thumb'
            : 'WASD to drive · Space to drift · R to reset'
          : sim.slide > 0
            ? 'Slide · ' +
              Math.round((Math.atan2(Math.abs(lateralSpeed(sim)), Math.abs(car.speed)) * 180) / Math.PI) +
              '°'
            : '';
      pipeline.render(dt, sunDir);
      if (!document.body.dataset.backend) document.body.dataset.backend = pipeline.backendName;
    },
  });
  loop.start();
}
