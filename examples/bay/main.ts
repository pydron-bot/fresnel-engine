import { createBayCrowd } from './crowd';
import { createInteraction } from './interaction';
import { cove } from './cove';
import { views, waterfrontView } from './waterfront';
import { quayProbe } from './quayProbe';
import { loadDraft } from '../../tools/editor/autosave';
import { groundAt } from '../../src/experimental/landscape';
import { comparisonRecord, showComparison, warmup, sampleCount } from './comparison';
import { roomMarkers } from './room';
import { createTraffic } from './traffic';
import { createPeople, movementStart } from './people';
import { pier } from './gate';
import { highlands } from './highlands';
import { highlandHeight } from '../../src/experimental/highlands';
import { bayDetailBudget } from './detailBudget';
import { forest } from './forest';
import { createCoast } from './coast';
import * as T from 'three/webgpu';
import { GamePipeline, tierFromUrlOrDevice } from '../../src/webgpu/game/gamePipeline';
import { collisionScene } from '../../src/experimental/hierarchy';
import { FrameWindow } from '../../src/experimental/frameWindow';
import { FrameMeter } from '../../src/experimental/frameMeter';
import { ScopeCapture } from '../../src/experimental/capture';
import { ENGINE_VERSION } from '../../src/version';
import { district, onLand } from './district';
import { buildHarbour } from './harbour';
import { controls } from './input';

const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const options = document.querySelector('dialog')!;
const params = new URLSearchParams(location.search);
let timer = 0;
function message(text: string, ms = 3800) {
  el('notice').textContent = text;
  clearTimeout(timer);
  if (ms) timer = window.setTimeout(() => (el('notice').textContent = ''), ms);
}
async function launch() {
  const trial = params.get('benchmark');
  const route = trial === 'wet' || trial === 'dry' ? trial : 'quay';
  const drivingTest = route !== 'quay';
  let comparing = trial === '1' || drivingTest;
  const work = new FrameWindow(sampleCount);
  // Keep the measurement flag out of Studio, restored views and subsequent settings changes.
  params.delete('benchmark');
  const stop = comparing ? null : params.get('stop');
  params.delete('stop');
  const edited = !comparing && params.has('edited');
  const project = edited ? await loadDraft('bay-preview') : undefined;
  const doc = project?.scene ?? district();
  el('original').hidden = !edited;
  if (edited && !project) message('This browser has no saved Bay. Loading the original district.', 5000);
  el('studio').onclick = () => {
    const copy = new URLSearchParams(params);
    copy.set('sample', 'bay');
    copy.delete('room');
    (el('studio') as HTMLAnchorElement).search = copy.toString();
  };
  const world = collisionScene(doc).world;
  const scene = new T.Scene();
  scene.background = new T.Color(0xffcda3);
  const camera = new T.PerspectiveCamera(60, 1, 0.08, 500);
  const tier = tierFromUrlOrDevice();
  const adaptive =
    !comparing &&
    (params.has('governor')
      ? ['1', 'true'].includes(params.get('governor')!)
      : tier === 'phone' || tier === 'low');
  const pipeline = await GamePipeline.create(scene, camera, {
    tier,
    renderer: { trackTimestamp: true },
    governor: { enabled: adaptive, targetMs: 18, lowWatermark: 0.96, minScale: 0.52 },
    container: el('view'),
    settings: { lens: false, grade: 'vivid', dofFstop: 5.6 },
    maxPixelRatioByTier: { phone: 1.2, low: 1.4 },
    onFatal: (s) => message(s, 0),
  });
  const phone = ['phone', 'low'].includes(pipeline.tier);
  const detailBudget = bayDetailBudget(params, phone, comparing);
  const canvas = pipeline.renderer.domElement;
  const meter = new FrameMeter();
  const overlay = el('frameMeter'),
    preview = el('meterPreview'),
    counter = input('fps');
  const key = 'bay:fps:1';
  let showMeter = false;
  try {
    showMeter = localStorage.getItem(key) === '1';
  } catch {
    /* Storage can be unavailable. */
  }
  if (params.has('fps')) showMeter = params.get('fps') === '1';
  function refreshMeter() {
    meter.reset();
    counter.checked = showMeter;
    overlay.hidden = preview.hidden = !showMeter;
    overlay.textContent = preview.textContent = showMeter ? 'Measuring…' : '';
    if (pipeline.gpuTimer) {
      pipeline.gpuTimer.setEnabled(showMeter || comparing || pipeline.governor.enabled);
      pipeline.gpuTimer.onSample =
        showMeter || comparing
          ? (ms) => {
              if (showMeter) meter.recordGpu(ms);
              if (comparing && frames > warmup) work.resolved(ms);
            }
          : null;
    }
  }
  refreshMeter();
  counter.onchange = () => {
    showMeter = counter.checked;
    params.delete('fps');
    try {
      localStorage.setItem(key, showMeter ? '1' : '0');
    } catch {
      /* The switch still works for this visit. */
    }
    refreshMeter();
  };
  input('adaptive').checked = adaptive;
  input('adaptive').onchange = () => {
    const active = input('adaptive').checked;
    pipeline.governor.enabled = active;
    refreshMeter();
    pipeline.governor.reset();
    detailBudget?.reset();
    pipeline.resize();
    params.set('governor', active ? '1' : '0');
    labels();
  };
  const control = controls(canvas);
  function cancelRun() {
    if (!comparing) return;
    comparing = false;
    refreshMeter();
    message('Comparison interrupted · Restart from Options');
  }
  document.addEventListener('pointerdown', cancelRun);
  document.addEventListener('keydown', cancelRun);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelRun();
  });
  showComparison(el('results'));
  for (const [id, benchmark] of [
    ['benchmark', '1'],
    ['wetRun', 'wet'],
    ['dryRun', 'dry'],
  ])
    el(id).onclick = () => {
      const query = new URLSearchParams({ benchmark, tier: pipeline.tier });
      if (params.get('backend') === 'webgl') query.set('backend', 'webgl');
      location.search = query.toString();
    };
  const samples: number[] = [];
  let completed: ReturnType<typeof comparisonRecord> | undefined;
  let measureWidth = 0,
    measureHeight = 0;
  const roadStart = drivingTest || stop === 'cockpit' || stop === 'handling';
  const photo = views.some((id) => id === stop) || roadStart || stop === 'gloss';
  const harbour = await buildHarbour(scene, doc, project, phone, photo);
  function detail(enabled: boolean) {
    harbour.setDetail(enabled);
    input('detail').checked = enabled;
    el('compare').textContent = enabled ? 'Wet film' : 'Original';
    el('compare').setAttribute('aria-pressed', String(enabled));
  }
  el('compare').onclick = () => detail(!harbour.detailed);
  input('detail').onchange = () => detail(input('detail').checked);
  const room = roomMarkers(scene);
  const car = createTraffic(scene, phone, roadStart);
  const people = createPeople(scene, phone);
  let view: ReturnType<typeof waterfrontView> | undefined;
  let probe: ReturnType<typeof quayProbe> | undefined;
  let cockpit = false;
  let grove = false;
  const capturePoint = new T.Vector3();
  function illuminate() {
    if (!probe) {
      probe = quayProbe(doc, phone);
      input('live').checked = true;
    }
  }
  input('live').onchange = () => {
    if (input('live').checked) illuminate();
  };
  function setCockpit(active: boolean) {
    cockpit = active;
    document.body.toggleAttribute('data-cockpit', active);
    car.setCockpit(active);
    el('camera').textContent = active ? 'Chase' : 'Cockpit';
  }
  el('camera').onclick = () => setCockpit(!cockpit);
  let crowd: ReturnType<typeof createBayCrowd> | undefined;
  const shortcut = el('shortcut');
  function showGate() {
    const closed = crowd!.report().closed;
    shortcut.textContent = closed ? 'Open shortcut' : 'Close shortcut';
    shortcut.setAttribute('aria-pressed', String(closed));
  }
  el('crowd').onclick = () => {
    options.close();
    travel('fly');
    crowd = createBayCrowd(scene, phone);
    document.body.setAttribute('data-crossing', '');
    shortcut.hidden = false;
    showGate();
  };
  shortcut.onclick = () => {
    if (!crowd) return;
    crowd.setClosed(!crowd.report().closed);
    showGate();
  };
  let interaction: ReturnType<typeof createInteraction> | undefined;
  const buttons = ['lowCall', 'midCall', 'highCall'].map(el);
  buttons.forEach((button, i) => {
    button.onclick = () => interaction?.setTarget(i as 0 | 1 | 2);
  });
  el('reach').onclick = () => {
    options.close();
    travel('fly');
    interaction = createInteraction(scene, phone);
    followActor('reach', interaction.report(), 0.45);
    pitch = -0.13;
  };
  let watchTrial = false;
  let focus: { x: number; z: number; id: string } | undefined;
  function followActor(id: string, origin: { x: number; z: number }, sideAngle: number) {
    focus = { ...origin, id };
    document.body.dataset.actor = id;
    yaw = sideAngle;
    pitch = -0.19;
  }
  let slow = false;
  el('slow').onclick = () => {
    slow = !slow;
    el('slow').setAttribute('aria-pressed', String(slow));
    el('slow').textContent = slow ? '½×' : '1×';
  };
  el('replay').onclick = () => {
    if (focus) el(focus.id).click();
  };
  el('trail').onclick = () => {
    options.close();
    travel('fly');
    people.playTrail();
    followActor('trail', people.trail()!, 0.36);
  };
  el('fall').onclick = () => {
    options.close();
    travel('fly');
    people.playFall(input('lift').checked);
    followActor('fall', movementStart, -0.29);
    pitch = -0.27;
  };
  el('movement').onclick = () => {
    options.close();
    travel('fly');
    people.playMovement();
    followActor('movement', movementStart, -0.64);
  };
  for (const id of ['stock', 'damped', 'planted', 'idle', 'step', 'recover', 'portrait']) {
    el(id).onclick = () => {
      options.close();
      travel('fly');
      const profile =
        id === 'recover'
          ? 'recover'
          : id === 'step'
            ? 'step'
            : id === 'stock'
              ? 'baseline'
              : id === 'damped'
                ? 'learned'
                : 'planted';
      const impulse = Number((el('impulse') as HTMLSelectElement).value);
      const angle = (Number((el('pushDirection') as HTMLSelectElement).value) * Math.PI) / 180;
      const p = people.trial(profile, id === 'idle' || id === 'portrait', impulse, angle);
      followActor(id, p, id === 'step' ? -1.21 : id === 'portrait' ? 0.41 : 0);
      if (id === 'portrait') {
        pitch = -0.04;
        pipeline.setDof(1, 0.74);
      }
      watchTrial = id !== 'portrait';
    };
  }
  el('reaction').onclick = () => {
    options.close();
    const p = people.nearest();
    travel('fly');
    eye.set(p.x, 3.05, p.z + 3);
    yaw = 0;
    pitch = -0.65;
    people.update(0, eye.x, eye.z);
    message('');
    people.shove();
    el('balance').textContent = '';
  };
  const gate = pier(scene, world);
  el('kick').onclick = () => {
    if (gate.kick()) message('Loose boards · ' + gate.awake + ' moving', 1500);
  };
  let gateRequestedAt = 0;
  el('break').onclick = () => {
    if (room.remote) {
      const sent = room.requestGate(eye.x, eye.z);
      gateRequestedAt = sent ? performance.now() : 0;
      message(sent ? 'Requesting pier access…' : 'Move closer or reconnect');
      return;
    }
    gate.break();
    message(gate.route().waypoints ? 'Pier open · Walk through' : 'Another object blocks the pier', 1900);
  };
  const trees = forest(scene, phone);
  const hills = highlands(scene, phone);
  const garden = project ? null : cove(scene, phone);
  const coast = createCoast(scene, camera, phone);
  let rainDensity = 1;
  pipeline.attachSky(coast.lighting);
  const sun = new T.DirectionalLight(0xffdfb4, 2.9);
  sun.position.set(-27, 32, -52);
  sun.castShadow = !phone;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 155 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.normalBias = 0.026;
  sun.shadow.bias = -0.00018;
  const sky = new T.HemisphereLight(0xfff3df, 0xc2a4a5, 1.65);
  scene.add(sun, sun.target, sky);
  let time = 0,
    frames = 0,
    last = 0,
    hour = 17,
    rain = 0,
    day = 1;
  const direction = coast.lighting.sunDir;
  const initParam = (id: string, n: number, max: number) => {
    const v = Number(params.get(id) ?? n);
    return Number.isFinite(v) && v >= 0 && v <= max ? v : n;
  };
  hour = initParam('hour', 17, 23.9);
  rain = initParam('rain', 0, 1);
  if (comparing) {
    hour = 17;
    rain = route === 'wet' ? 0.85 : route === 'dry' ? 0 : 0.35;
    params.delete('resume');
  }
  function labels() {
    el('clock').textContent =
      Math.floor(hour).toString().padStart(2, '0') +
      '∶' +
      (Math.floor(hour * 60 + 0.001) % 60).toString().padStart(2, '0');
    el('percent').textContent = Math.round(rain * 100) + '%';
    input('hour').value = String(hour);
    input('rain').value = String(rain);
    params.set('hour', Math.min(hour, 23.9).toFixed(1));
    params.set('rain', rain.toFixed(2));
    for (const [id, start] of [
      ['city', 'demo=auto&view=chase'],
      ['match', 'autoplay=1'],
    ]) {
      const link = el(id) as HTMLAnchorElement;
      const game = new URLSearchParams(start);
      game.set('bay', '1');
      if (input('front').checked) game.set('front', '1');
      game.set('tier', pipeline.tier);
      game.set('governor', pipeline.governor.enabled ? '1' : '0');
      if (pipeline.governor.enabled) game.set('budgetMs', '18');
      for (const key of ['hour', 'rain', 'backend']) if (params.has(key)) game.set(key, params.get(key)!);
      link.search = game.toString();
    }
  }
  input('front').checked = params.get('front') === '1';
  input('front').onchange = () => {
    if (input('front').checked) params.set('front', '1');
    else params.delete('front');
    labels();
  };
  labels();
  input('hour').oninput = () => {
    hour = input('hour').valueAsNumber;
    labels();
  };
  input('rain').oninput = () => {
    rain = input('rain').valueAsNumber;
    labels();
  };
  const timings = new ScopeCapture('frame', 600);
  const eye = new T.Vector3();
  let yaw = 0,
    pitch = 0,
    mode = 'tour';
  function travel(next: string) {
    crowd?.dispose();
    crowd = undefined;
    document.body.removeAttribute('data-crossing');
    shortcut.hidden = true;
    interaction?.dispose();
    interaction = undefined;
    grove = false;
    if (next !== 'drive') {
      car.setDynamics(false);
      el('repair').hidden = true;
    }
    if (cockpit) setCockpit(false);
    el('camera').hidden = next !== 'drive';
    if (view?.id === 'coupe') car.isolatePlayer(false);
    el('views').hidden = true;
    delete document.body.dataset.waterfront;
    view = undefined;
    el('compare').hidden = true;
    watchTrial = false;
    if (focus?.id === 'portrait') pipeline.setDof(0);
    focus = undefined;
    delete document.body.dataset.actor;
    people.stopTrial();
    el('balance').textContent = '';
    control.release();
    if (frames) message('');
    if (next === 'walk') {
      let [x, z] = doc.spawn ?? [1, -5];
      if (mode === 'drive') {
        for (const sign of [-1, 1]) {
          const tx = car.x + sign * Math.cos(car.yaw) * 1.65,
            tz = car.z + sign * Math.sin(car.yaw) * 1.65;
          const safe = world.resolveCircle(tx, tz, 0.32);
          if (onLand(safe.x, safe.z) && Math.hypot(safe.x - car.x, safe.z - car.z) > 1.38) {
            x = safe.x;
            z = safe.z;
            break;
          }
        }
      }
      const p = world.resolveCircle(x, z, 0.32);
      eye.set(p.x, 1.62, p.z);
      yaw = -0.52;
      pitch = -0.045;
    }
    if (next === 'fly') {
      eye.copy(camera.position);
      const e = new T.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      yaw = -e.y;
      pitch = e.x;
    }
    mode = next;
    document.body.dataset.mode = mode;
    document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', String(b.id === mode)));
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) b.onclick = () => travel(b.id);
  travel('tour');
  for (const id of views)
    el(id).onclick = () => {
      options.close();
      travel('fly');
      view = waterfrontView(id, car);
      if (id === 'coupe') car.isolatePlayer(true);
      document.body.dataset.waterfront = id;
      el('views').hidden = false;
      el('subject').textContent = view.title;
      hour = view.hour;
      rain = view.rain;
      input('cycle').checked = false;
      detail(id === 'market' || id === 'facades');
      illuminate();
      labels();
    };
  const nextView = (delta: number) => {
    if (view) el(views[(view.index + delta + views.length) % views.length]).click();
  };
  el('prevView').onclick = () => nextView(-1);
  el('nextView').onclick = () => nextView(1);
  el('promenade').onclick = () => {
    options.close();
    travel('walk');
    eye.set(16, 1.62, -6.35);
    yaw = -Math.PI / 2 + 0.08;
    pitch = -0.12;
    hour = 18.7;
    rain = 0.24;
    input('cycle').checked = false;
    labels();
  };
  el('reflections').onclick = () => {
    options.close();
    travel('walk');
    eye.set(18, 1.62, -4.75);
    yaw = -1.26;
    pitch = -0.2;
    hour = 18.9;
    rain = 0.68;
    input('cycle').checked = false;
    detail(true);
    el('compare').hidden = false;
    labels();
  };
  el('repair').onclick = () => {
    car.repair();
    options.close();
  };
  el('handling').onclick = () => {
    options.close();
    car.setDynamics(true);
    el('repair').hidden = false;
    travel('drive');
    detail(true);
    rain = 0.35;
    labels();
    illuminate();
  };
  el('cockpit').onclick = () => {
    options.close();
    travel('drive');
    illuminate();
    setCockpit(true);
  };
  el('gloss').onclick = () => {
    el('coupe').click();
    view?.orbit(-0.28, 0.11);
    hour = 17.9;
    input('live').checked = true;
    input('cycle').checked = !reduced;
    labels();
  };
  el('grove').onclick = () => {
    options.close();
    travel('fly');
    grove = true;
    eye.set(-486, 84, 649);
    yaw = -0.44;
    pitch = 0.075;
    hour = 8.6;
    rain = 0;
    input('cycle').checked = false;
    labels();
  };
  el('summit').onclick = () => {
    options.close();
    travel('fly');
    eye.set(-488, 135, 640);
    yaw = -0.29;
    pitch = -0.19;
    message('North Ridge · Fly to explore', 3000);
  };
  el('join').onclick = () => {
    try {
      if (room.active) room.leave();
      else {
        const endpoint = input('endpoint').value.trim();
        if (endpoint && gate.open) throw Error('Reload Bay with an intact gate before joining a relay.');
        room.join(input('room').value.trim(), endpoint || undefined);
      }
      gateRequestedAt = 0;
      el('join').textContent = room.active ? 'Leave room' : 'Join room';
      input('room').disabled = input('endpoint').disabled = room.active;
      el('roomStatus').textContent = room.active ? 'Waiting for peers' : 'Solo';
    } catch (e) {
      el('roomStatus').textContent = String(e);
    }
  };
  const slot = edited ? 'bay:edited:1' : 'bay:original:1';
  if (params.get('resume') === '1')
    try {
      const c = JSON.parse(localStorage.getItem(slot) ?? 'null');
      if (
        c &&
        [c.x, c.y, c.z, c.pitch, c.yaw, c.rain, c.hour].every(Number.isFinite) &&
        Math.abs(c.x) <= 960 &&
        c.z >= -90 &&
        c.z <= 800 &&
        c.y >= 0 &&
        c.y <= 156 &&
        c.rain >= 0 &&
        c.rain <= 1 &&
        c.hour >= 0 &&
        c.hour < 24
      ) {
        travel('fly');
        eye.set(c.x, c.y, c.z);
        pitch = c.pitch;
        yaw = c.yaw;
        hour = c.hour;
        rain = c.rain;
        labels();
        if (c.open === true) gate.break();
      }
    } catch {
      el('saved').textContent = 'Could not read the saved view';
    }
  el('remember').onclick = () => {
    try {
      const e = new T.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      localStorage.setItem(
        slot,
        JSON.stringify({ ...camera.position, yaw: -e.y, pitch: e.x, rain, hour, open: gate.open }),
      );
      el('saved').textContent = 'Saved this view, weather and gate locally';
    } catch {
      el('saved').textContent = 'Storage unavailable';
    }
  };
  el('resume').onclick = () => {
    try {
      if (!localStorage.getItem(slot)) {
        el('saved').textContent = 'Save a view first';
        return;
      }
    } catch {
      el('saved').textContent = 'Storage unavailable';
      return;
    }
    params.set('resume', '1');
    location.search = params.toString();
  };
  el('menu').onclick = () => {
    control.release();
    options.showModal();
  };
  input('tier').value = pipeline.tier;
  input('tier').onchange = () => {
    params.delete('resume');
    if (car.dynamics) params.set('stop', 'handling');
    else if (cockpit) params.set('stop', 'cockpit');
    else if (crowd) params.set('stop', 'crowd');
    else if (interaction) params.set('stop', 'reach');
    else if (grove) params.set('stop', 'grove');
    else if (view) params.set('stop', view.id);
    params.set('tier', input('tier').value);
    location.search = params.toString();
  };
  function stats() {
    return {
      comparison: completed,
      frameMeter: meter.reading,
      wetGround: harbour.detailed,
      version: ENGINE_VERSION,
      peers: room.count,
      connection: room.status,
      nodes: doc.nodes.length,
      edited: !!project,
      carX: car.x,
      carZ: car.z,
      speed: car.speed,
      reacting: people.reacting,
      trial: people.report(),
      trialSeconds: people.trialSeconds,
      movement: people.movement(),
      trail: people.trail(),
      fall: people.fall(),
      focus: focus?.id,
      reach: interaction?.report(),
      crowd: crowd?.report(),
      waterfront: view?.id,
      cockpit,
      dynamics: car.dynamics,
      grove,
      probe: probe?.size ?? 0,
      captures: probe?.captures ?? 0,
      probeX: probe?.position.x,
      live: input('live').checked,
      fog: coast.lighting.fogMul,
      night: coast.lighting.night,
      moon: coast.lighting.moonPower,
      dof: pipeline.settings.dof,
      playbackRate: focus && slow ? 0.5 : 1,
      open: gate.open,
      fragments: gate.fragments,
      awake: gate.awake,
      cells: trees.count,
      governor: pipeline.governor.stats,
      mobileBudget: detailBudget && pipeline.governor.enabled
        ? { ...detailBudget.stats, profile: { ...detailBudget.current } }
        : null,
      landscape: hills.count,
      altitude: eye.y,
      frames,
      mode,
      hour,
      rain,
      backend: pipeline.backendName,
      tier: pipeline.tier,
      x: eye.x,
      z: eye.z,
      draws: pipeline.stats.draws,
      triangles: pipeline.stats.triangles,
      resolution: [canvas.width, canvas.height],
      ...timings.report(),
    };
  }
  Object.assign(window, { __fresnel: { stats } });
  el('capture').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { ...stats(), samplesMs: timings.trace(), comparisonMs: completed ? samples : undefined },
            null,
            2,
          ),
        ],
        {
          type: 'application/json',
        },
      ),
    );
    a.download = 'fresnel-bay-' + ENGINE_VERSION + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  el('info').textContent = 'Engine ' + ENGINE_VERSION + ' · ' + pipeline.backendName;
  const target = new T.Vector3();
  const clamp = T.MathUtils.clamp;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loop = new T.CatmullRomCurve3(
    [
      [12, 7, -3],
      [-1, 5, -5],
      [-31, 10, -14],
      [-17, 12, -32],
      [8, 7, -25],
      [27, 11, -10],
      [32, 29, 27],
      [2, 27, 41],
      [-35, 23, 18],
      [-24, 16, -5],
      [0, 12, -3],
    ].map((v) => new T.Vector3(...v)),
    true,
  );
  function update(dt: number) {
    const v = control.sample();
    // Replay identical traffic and tyre conditions to isolate the cost of rendering rain.
    if (comparing && drivingTest) {
      const throttle = frames < warmup ? 0 : clamp((4.1 - car.speed) * 0.35, 0, 0.55);
      car.update(dt, true, throttle, 0, 0, world);
    } else car.update(dt, mode === 'drive', v.y, v.x || v.turn, Math.min(1, rain * 1.25), world);
    if (crowd) {
      crowd.update(dt);
      const d = Math.max(7.4, 10.5 / camera.aspect);
      eye.set(47, 0.4 + 0.73 * d, -5.2 + 0.68 * d);
      camera.position.copy(eye);
      camera.lookAt(47, 0.4, -5.2);
      return;
    }
    if (view) {
      view.orbit(v.dx * 0.005 + (v.turn + v.x) * dt * 1.9, -v.dy * 0.004 + v.y * dt);
      view.position(eye, camera.aspect);
      camera.position.copy(eye);
      camera.lookAt(view.target);
      return;
    }
    if (focus) {
      yaw += v.dx * 0.005 + (v.turn + v.x) * dt * 1.9;
      pitch = clamp(pitch - v.dy * 0.004 + v.y * dt, -0.94, 0.12);
      return;
    }
    if (mode === 'drive') {
      if (cockpit) {
        car.cockpitCamera(camera);
        eye.copy(camera.position);
        return;
      }
      const sin = Math.sin(car.yaw),
        cos = Math.cos(car.yaw);
      const ray = world.raycast3D(car.x, 1.4, car.z, -sin * 0.96, 0.28, cos * 0.96, 7.4);
      const distance = ray ? Math.max(1.7, ray.dist - 0.25) : 7.4;
      eye.set(car.x - sin * 0.96 * distance, 1.4 + 0.28 * distance, car.z + cos * 0.96 * distance);
      camera.position.copy(eye);
      camera.lookAt(car.x + 2 * sin, 0.84, car.z - 2 * cos);
      return;
    }
    if (mode === 'tour' && (v.dx || v.dy || v.x || v.y)) travel('fly');
    if (mode === 'tour') {
      const u = comparing ? (Math.max(0, frames - warmup) / sampleCount) * 0.24 : reduced ? 0 : (time / 82) % 1;
      loop.getPointAt(u, eye);
      target.set(-10, 3, -12).lerp(new T.Vector3(0, 3, 6), clamp(Math.sin(u * Math.PI) * 1.7 - 0.43, 0, 1));
      camera.position.copy(eye);
      camera.lookAt(target);
    } else {
      yaw += v.dx * 0.005 + v.turn * dt * 1.9;
      pitch = clamp(pitch - v.dy * 0.004, -1.42, 1.42);
      const d = (dt * (mode === 'walk' ? 4.5 : 12) * (v.fast ? 2 : 1)) / Math.max(1, Math.hypot(v.x, v.y));
      const x = eye.x + (Math.cos(yaw) * v.x + Math.sin(yaw) * v.y) * d;
      const z = eye.z + (Math.sin(yaw) * v.x - Math.cos(yaw) * v.y) * d;
      if (mode === 'walk') {
        const p = world.resolveCircle(x, z, 0.32);
        if (onLand(p.x, p.z)) {
          eye.x = p.x;
          eye.z = p.z;
          eye.y = 2.12 + groundAt(doc.terrain, p.x, p.z);
        }
      } else
        eye.set(
          clamp(x, -960, 960),
          clamp(eye.y + d * (v.up + v.y * Math.sin(pitch)), 0.45, 156),
          clamp(z, -90, 800),
        );
      if (mode === 'fly' && eye.z > 70 && !grove)
        eye.y = Math.max(eye.y, highlandHeight(eye.x, eye.z) + 8 * T.MathUtils.smoothstep(eye.z, 70, 85));
      camera.position.copy(eye);
      camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    }
  }
  function environment(dt: number) {
    if (input('cycle').checked) {
      hour = (hour + dt * 0.3) % 24;
      if (frames % 10 === 0) labels();
    }
    people.update(focus && slow ? dt * 0.5 : dt, eye.x, eye.z);
    if (focus) {
      if (interaction) {
        interaction.update(slow ? dt * 0.5 : dt);
        const r = interaction.report();
        focus.x = r.x;
        focus.z = r.z;
        if (frames % 6 === 0) buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(r.target === i)));
      }
      const trail = people.trail();
      const fall = people.fall();
      const portrait = focus.id === 'portrait';
      const gait = trail ?? people.movement();
      // Leave clearance for a forward foot swing above the bottom navigation on short displays.
      const compact = window.innerHeight <= 420;
      const distance = portrait ? 0.82 : (fall ? 3.6 : gait ? 3.12 : 3.02) + (compact ? 0.38 : 0);
      if (fall) {
        const smooth = 1 - Math.exp(-6 * dt);
        focus.x += (movementStart.x + fall.z - focus.x) * smooth;
        focus.z += (movementStart.z - fall.x - focus.z) * smooth;
        const label = fall.phase + ' · 52 N·s · ' + Math.round(fall.assistJ) + ' J assist';
        if (el('balance').textContent !== label) {
          el('balance').textContent = label;
          message(label, fall.recovered ? 4500 : 0);
        }
      }
      // Follow the route, never the vertical motion of the actor's head or pelvis.
      const horizontal = distance * Math.cos(pitch);
      eye.set(
        (trail?.x ?? focus.x + (gait?.distance ?? 0)) - horizontal * Math.sin(yaw),
        (portrait ? 1.56 : fall ? 0.8 : compact ? 0.84 : 0.925) + (trail?.y ?? 0) - distance * Math.sin(pitch),
        (trail?.z ?? focus.z) + horizontal * Math.cos(yaw),
      );
      camera.position.copy(eye);
      camera.rotation.set(pitch, -yaw, 0, 'YXZ');
      if (gait && frames % 6 === 0) {
        const label = gait.phase + ' · ' + gait.speed.toFixed(1) + ' m/s · ' + gait.distance.toFixed(1) + ' m';
        if (el('balance').textContent !== label) {
          el('balance').textContent = label;
          message(label, gait.done ? 3500 : 0);
        }
      }
    }
    if (frames % 6 === 0) {
      const report = people.report();
      if (report) {
        el('balance').textContent = report.label;
        if (watchTrial) {
          message(report.label, report.status === 'running' ? 0 : 5500);
          if (report.status !== 'running') watchTrial = false;
        }
      }
    }
    gate.update(dt);
    const nearGate = mode === 'walk' && Math.hypot(eye.x, eye.z + 9) <= 5;
    el('break').hidden = gate.open || !nearGate;
    el('kick').hidden = !gate.open || !nearGate;
    trees.update(eye, detailBudget?.current.nearTrees);
    hills.update(eye);
    if (mode === 'fly' && eye.z > 70) {
      eye.y = Math.max(eye.y, hills.heightAt(eye.x, eye.z) + 1.6);
      camera.position.y = eye.y;
    }
    garden?.update(time, rain);
    coast.update(dt, hour, rain);
    pipeline.godRaysStrength = coast.lighting.rays;
    day = T.MathUtils.smoothstep(direction.y, -0.09, 0.25);
    // Use a tighter light frustum for close-ups and keep it fixed during
    // camera orbits. The two moving routes fit inside their own shadow bounds.
    const extent = focus ? (focus.id === 'portrait' ? 6 : 17) : 45;
    if (sun.shadow.camera.right !== extent) {
      Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.normalBias = (0.026 * extent) / 45;
      sun.shadow.bias = (-0.00018 * extent) / 45;
    }
    if (crowd) sun.target.position.set(47, 0, -5.2);
    else if (view?.id === 'cove' || view?.id === 'moon') sun.target.position.copy(view.target);
    else if (grove) sun.target.position.copy(eye);
    else if (focus) {
      const span = focus.id === 'trail' || focus.id === 'movement' ? 7 : 0;
      sun.target.position.set(focus.x + span, 0, focus.z);
    } else sun.target.position.set(0, 0, 0);
    // The same shadow pass follows the stronger light through twilight.
    const moon = coast.lighting.moonPower * 0.62;
    const sunlight = day * 3.15 * (1 - 0.78 * rain);
    sun.position
      .copy(sunlight >= moon ? direction : coast.lighting.moonDir)
      .multiplyScalar(72)
      .add(sun.target.position);
    sun.color.copy(coast.lighting.sunColor);
    sun.intensity = Math.max(moon, sunlight);
    sky.intensity = 0.42 + 1.43 * day * (1 - 0.26 * rain);
    sky.color.setRGB(0.21 + 0.75 * day, 0.34 + 0.62 * day, 0.68 + 0.32 * day);
    sky.groundColor.setRGB(0.16 + 0.49 * day, 0.19 + 0.35 * day, 0.31 + 0.16 * day);
    sky.color.lerp(coast.lighting.skyZenith, 0.28);
    sky.groundColor.lerp(coast.lighting.skyHorizon, 0.35);
    car.setDaylight(day);
    if (probe) {
      capturePoint.set(car.x, 1.3, car.z);
      scene.environment = probe.update(
        pipeline.renderer,
        capturePoint,
        coast.lighting,
        input('live').checked,
        pipeline.governor.enabled ? Math.max(pipeline.governor.level, detailBudget?.current.probePressure ?? 0) : 0,
      );
      scene.environmentIntensity = (0.11 + 0.59 * day) * (1 - 0.36 * rain);
      sky.intensity *= 0.69;
    }
    harbour.update(time, rain, day);
  }
  if (drivingTest) {
    travel('drive');
    detail(true);
    illuminate();
  }
  if (stop === 'recover') {
    input('pushDirection').value = '90';
    input('impulse').value = '32';
  }
  if (stop === 'step') input('pushDirection').value = '0';
  // Resolve the showcase links through the same controls as an interactive visit.
  if (
    stop &&
    [
      ...views,
      'cockpit',
      'handling',
      'gloss',
      'grove',
      'step',
      'recover',
      'reach',
      'crowd',
      'fall',
      'trail',
      'portrait',
      'reflections',
      'promenade',
      'summit',
      'stock',
      'damped',
      'idle',
      'planted',
      'movement',
      'walk',
    ].includes(stop)
  )
    el(stop).click();
  if (stop === 'rooms' || stop === 'quality') {
    update(0);
    el('menu').click();
    if (stop === 'rooms') {
      document.querySelector('details')!.open = true;
      el('room').scrollIntoView({ block: 'center' });
    }
  }
  document.addEventListener('visibilitychange', () => {
    last = 0;
    detailBudget?.pause();
    meter.reset();
    control.release();
  });
  pipeline.renderer.setAnimationLoop(() => {
    const now = performance.now(),
      ms = last ? now - last : 0;
    last = now;
    const dt = comparing ? 1 / 60 : Math.min(0.05, ms / 1000);
    if (comparing && frames === warmup) {
      measureWidth = canvas.width;
      measureHeight = canvas.height;
    }
    if (comparing && frames > warmup) {
      if (document.hidden || ms <= 0 || measureWidth !== canvas.width || measureHeight !== canvas.height)
        cancelRun();
      else samples.push(ms);
    }
    if (detailBudget) {
      if (document.hidden || options.open || !ms || !pipeline.governor.enabled) detailBudget.pause();
      else detailBudget.sample(ms);
      if (rainDensity !== detailBudget.current.rainDensity) {
        rainDensity = detailBudget.current.rainDensity;
        coast.setRainDensity(rainDensity);
      }
    }
    if (!options.open) {
      time += dt;
      update(dt);
      if (frames >= 60 && ms > 0) timings.record(ms);
    }
    if (
      room.step(dt, mode === 'drive' ? car.x : eye.x, mode === 'drive' ? car.z : eye.z, gate.open) &&
      !gate.open
    ) {
      gate.break();
      message(gateRequestedAt ? 'Pier open · Walk through' : 'A visitor opened the pier');
      gateRequestedAt = 0;
    }
    if (room.active && frames % 15 === 0) {
      if (gateRequestedAt && now - gateRequestedAt > 3500) {
        gateRequestedAt = 0;
        message('No confirmation · Try again');
      }
      el('roomStatus').textContent =
        room.remote && room.status === 'online' && gate.open && !room.open
          ? 'Room reset · Reload Bay'
          : room.status + ' · ' + room.count + ' peers · ' + (gate.open ? 'pier open' : 'gate closed');
    }
    environment(options.open ? 0 : dt);
    pipeline.render(dt, direction);
    if (comparing && frames >= warmup && samples.length < sampleCount) work.submission(performance.now() - now);
    if (showMeter && !document.hidden && meter.record(now, performance.now())) {
      const { fps, cpuMs, gpuMs } = meter.reading!;
      const gpu = gpuMs === null ? 'N/A' : gpuMs.toFixed(1) + ' ms';
      overlay.textContent = preview.textContent =
        Math.round(fps) + ' FPS · CPU ' + cpuMs.toFixed(1) + ' ms · GPU ' + gpu;
    }
    frames++;
    if (comparing) {
      if (frames === 1) message('Preparing comparison…', 0);
      if (frames > warmup && frames % 12 === 0)
        message(
          (route === 'wet' ? 'Wet road' : route === 'dry' ? 'Dry road' : 'North Quay') +
            ' · ' +
            Math.floor((samples.length * 100) / sampleCount) +
            '%',
          0,
        );
      if (samples.length === sampleCount) {
        completed = comparisonRecord(
          pipeline.backendName,
          pipeline.tier,
          measureWidth,
          measureHeight,
          samples,
          route,
          work.report(samples),
        );
        comparing = false;
        refreshMeter();
        time = 0.24 * 82;
        message('');
        showComparison(el('results'), completed);
        options.showModal();
        el('benchmark').scrollIntoView({ block: 'center' });
      }
    } else if (frames === 1 && (!edited || project) && stop !== 'summit') message('');
    if (mode === 'drive' || frames % 15 === 0) {
      const damage = car.dynamics?.damage;
      const place =
        mode === 'drive'
          ? Math.round(Math.abs(car.speed) * 3.6) +
            ' KM/H' +
            (damage ? ' · ' + Math.ceil(damage * 100) + '% DMG' : '')
          : eye.z > 20
            ? 'HIGHLANDS'
            : eye.z > 3
              ? 'MARKET ROW'
              : eye.z < -9
                ? 'THE SOUND'
                : 'NORTH QUAY';
      if (el('location').textContent !== place) el('location').textContent = place;
    }
    if (frames % 15 === 0) {
      if (options.open) {
        const r = stats();
        el('budget').textContent = r.governor.enabled
          ? 'Adaptive · ' +
            r.governor.source +
            ' · level ' +
            r.governor.level +
            '/' +
            r.governor.maxLevel +
            ' · ' +
            r.resolution.join(' × ')
          : 'Fixed · ' + r.resolution.join(' × ');
        el('perf').textContent =
          r.resolution.join(' × ') +
          ' · ' +
          r.draws +
          ' draws · ' +
          (r.count ? r.p95.toFixed(1) + ' ms p95 · ' + r.count + ' frames' : 'Warming up');
      }
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    pipeline.renderer.setAnimationLoop(null);
    room.leave();
    interaction?.dispose();
    crowd?.dispose();
    car.dispose();
    people.dispose();
    gate.dispose();
    trees.dispose();
    hills.dispose();
    garden?.dispose();
    coast.dispose();
    if (probe) {
      scene.environment = null;
      probe.dispose();
    }
    harbour.dispose();
    const resources = new Set<{ dispose(): void }>();
    scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        resources.add(obj.geometry);
        for (const m of [obj.material].flat()) resources.add(m);
        if (obj instanceof T.InstancedMesh) resources.add(obj);
      }
    });
    for (const r of resources) r.dispose();
    sun.dispose();
    pipeline.dispose();
  });
}
launch().catch((e) => {
  message('Could not load Fresnel Bay · ' + e, 0);
  console.error(e);
});
