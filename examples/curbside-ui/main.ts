import * as THREE from 'three/webgpu';
import {
  MenuStack,
  SettingsSheet,
  TitleScreenShell,
  PauseOverlayShell,
  ToastBanner,
  SpeechBubbleOverlay,
  CountdownOverlay,
  WantedHudWidget,
  ScoreHudWidget,
  RadioToastWidget,
  AreaCardWidget,
  CharacterPickerScreen,
  HowToPlaySheet,
  EndRunOverlay,
  JobCompleteCard,
  PerkPickerOverlay,
  StampBanner,
  FullMapOverlay,
  MomentCardWidget,
  TouchControls,
  type SettingsSectionSpec,
} from '../../src/index';
import {
  CURBSIDE_MAP_SPAWNS,
  PERKS,
  computeLifeLostBill,
  credForLife,
  defaultCred,
  levelFor,
  offerFor,
  pickPerk,
  rankOf,
  type PerkId,
} from '../curbside-city/story/index';
import {
  createCurbsideSettingsStore,
  createHandlingSettingsStore,
  curbsideTitleOffer,
  type CurbsideSaveProgress,
  type QualityPreset,
  type SteeringMode,
  type PerfOverlay,
  type ViewMode,
} from './curbsideSettings';

const statusEl = document.getElementById('status')!;
const settingsStore = createCurbsideSettingsStore();
const handlingStore = createHandlingSettingsStore();

let saveState: CurbsideSaveProgress = {
  opening: true,
  missions: ['s1-wrongstop'],
  unlocks: [],
};

async function main() {
  // Lightweight attract-style neon city backdrop so Title/Pause/Speech bubbles render over live 3D
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090c1a);
  scene.fog = new THREE.FogExp2(0x090c1a, 0.018);
  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 200);
  camera.position.set(0, 14, 24);
  camera.lookAt(0, 2, 0);

  scene.add(new THREE.HemisphereLight(0x5264ff, 0x161224, 0.9));
  const key = new THREE.DirectionalLight(0xff77b7, 1.3);
  key.position.set(14, 22, 10);
  scene.add(key);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: 0x15192b, roughness: 0.45, metalness: 0.2 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const neonCols = [0xff2e88, 0x22d3ee, 0xf59e0b, 0xa855f7];
  for (let i = 0; i < 16; i++) {
    const h = 4 + (i % 4) * 3.2;
    const x = ((i % 4) - 1.5) * 11;
    const z = (Math.floor(i / 4) - 1.5) * 11 - 6;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, h, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x1e253d, roughness: 0.7 }),
    );
    box.position.set(x, h / 2, z);
    scene.add(box);
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(5.35, 0.28, 5.35),
      new THREE.MeshBasicMaterial({ color: neonCols[i % neonCols.length] }),
    );
    trim.position.set(x, h + 0.14, z);
    scene.add(trim);
  }

  await renderer.compileAsync(scene, camera);

  // ---- Engine UI Kit + 1:1 Curbside Screens
  const stack = new MenuStack();
  stack.bindKeyboard(window);
  const toast = new ToastBanner(document.body);
  const speech = new SpeechBubbleOverlay(document.body);
  const countdown = new CountdownOverlay(document.body);
  const wantedHud = new WantedHudWidget(document.body);
  const scoreHud = new ScoreHudWidget(document.body);
  const radioToast = new RadioToastWidget(document.body);
  const areaCard = new AreaCardWidget(document.body);
  const jobCard = new JobCompleteCard(document.body);
  const stampBanner = new StampBanner(document.body);
  const endRun = new EndRunOverlay(document.body);
  const momentCard = new MomentCardWidget(document.body);
  const credState = defaultCred();
  credState.total = 450;

  const charPicker = new CharacterPickerScreen(
    document.body,
    (c) => {
      settingsStore.update({ character: c });
      toast.show(`Character: ${c.toUpperCase()}`, { title: 'CHARACTER' });
    },
    () => { stack.pop(charPicker); stack.top?.nav.focus(); },
  );
  const howTo = new HowToPlaySheet(document.body, () => { stack.pop(howTo); stack.top?.nav.focus(); });
  const fullMap = new FullMapOverlay(
    document.body,
    { minX: -240, maxX: 240, minZ: -240, maxZ: 240 },
    () => { stack.pop(fullMap); stack.top?.nav.focus(); },
  );
  const perkPicker = new PerkPickerOverlay(
    document.body,
    (id) => {
      pickPerk(credState, id as PerkId);
      stack.pop(perkPicker);
      toast.show(`Picked perk: ${id.toUpperCase()} (rank ${rankOf(credState, id as PerkId)})`, { title: 'LEVEL UP' });
    },
    () => { stack.pop(perkPicker); stack.top?.nav.focus(); },
  );

  let optionsSheet!: SettingsSheet;
  let titleScreen!: TitleScreenShell;
  let pauseOverlay!: PauseOverlayShell;

  const openOptions = () => {
    optionsSheet.open();
    stack.push(optionsSheet);
  };

  const openPause = () => {
    titleScreen.hide();
    optionsSheet.hide();
    stack.closeAll();
    pauseOverlay.open();
    stack.push(pauseOverlay);
  };

  const openTitle = () => {
    pauseOverlay.hide();
    optionsSheet.hide();
    stack.closeAll();
    syncTitleGating();
    titleScreen.open();
    stack.push(titleScreen);
  };

  const sections: SettingsSectionSpec[] = [
    {
      id: 'sound',
      title: 'Sound',
      column: 0,
      controls: [
        {
          kind: 'slider', id: 'masterVolume', label: 'Master Volume', min: 0, max: 1, step: 0.05,
          get: () => settingsStore.current.masterVolume,
          set: (v) => settingsStore.update({ masterVolume: v }),
        },
        {
          kind: 'slider', id: 'sfxVolume', label: 'SFX Volume', min: 0, max: 1, step: 0.05,
          get: () => settingsStore.current.sfxVolume,
          set: (v) => settingsStore.update({ sfxVolume: v }),
        },
        {
          kind: 'slider', id: 'musicVolume', label: 'Music Volume', min: 0, max: 1, step: 0.05,
          get: () => settingsStore.current.musicVolume,
          set: (v) => settingsStore.update({ musicVolume: v }),
        },
      ],
    },
    {
      id: 'controls',
      title: 'Controls',
      column: 0,
      controls: [
        {
          kind: 'choice', id: 'steering', label: 'Touch Steering',
          options: [{ value: 'directional', label: 'Point' }, { value: 'classic', label: 'Classic' }],
          get: () => settingsStore.current.steering,
          set: (v) => settingsStore.update({ steering: v as SteeringMode }),
        },
        {
          kind: 'toggle', id: 'leftHanded', label: 'Left-Handed Layout',
          get: () => settingsStore.current.leftHanded,
          set: (v) => settingsStore.update({ leftHanded: v }),
        },
        {
          kind: 'toggle', id: 'haptics', label: 'Vibration / Haptics',
          get: () => settingsStore.current.haptics,
          set: (v) => settingsStore.update({ haptics: v }),
        },
      ],
    },
    {
      id: 'handling',
      title: 'Handling (handlingSettings.ts)',
      column: 0,
      controls: [
        {
          kind: 'slider', id: 'steerGain', label: 'Steering Gain', min: 0.5, max: 1.5, step: 0.05,
          get: () => handlingStore.current.steerGain,
          set: (v) => handlingStore.update({ steerGain: v }),
          format: (v) => `${v.toFixed(2)}×`,
        },
        {
          kind: 'slider', id: 'driftGrip', label: 'Drift Grip', min: 0.5, max: 1.5, step: 0.05,
          get: () => handlingStore.current.driftGrip,
          set: (v) => handlingStore.update({ driftGrip: v }),
          format: (v) => `${v.toFixed(2)}×`,
        },
        {
          kind: 'slider', id: 'brakeBias', label: 'Brake Bias', min: 0.25, max: 0.85, step: 0.05,
          get: () => handlingStore.current.brakeBias,
          set: (v) => handlingStore.update({ brakeBias: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
        {
          kind: 'slider', id: 'accelScale', label: 'Accel Response', min: 0.6, max: 1.4, step: 0.05,
          get: () => handlingStore.current.accelScale,
          set: (v) => handlingStore.update({ accelScale: v }),
          format: (v) => `${v.toFixed(2)}×`,
        },
        {
          kind: 'action', id: 'resetHandling', label: 'Reset Handling', buttonText: 'RESET',
          onAction: () => {
            handlingStore.reset();
            optionsSheet.refresh();
            toast.show('Handling sliders reset to defaults', { title: 'HANDLING' });
          },
        },
      ],
    },
    {
      id: 'display',
      title: 'Display',
      column: 1,
      controls: [
        {
          kind: 'choice', id: 'view', label: 'Camera View',
          options: [{ value: 'overhead', label: 'Top-Down' }, { value: 'angled', label: 'Angled' }],
          get: () => settingsStore.current.view,
          set: (v) => settingsStore.update({ view: v as ViewMode }),
        },
        {
          kind: 'choice', id: 'quality', label: 'Graphics',
          options: [
            { value: 'auto', label: 'Auto' },
            { value: 'high', label: 'High' },
            { value: 'medium', label: 'Med' },
            { value: 'low', label: 'Low' },
          ],
          get: () => settingsStore.current.quality,
          set: (v) => settingsStore.update({ quality: v as QualityPreset }),
        },
        {
          kind: 'choice', id: 'perfOverlay', label: 'Perf Overlay',
          options: [{ value: 'off', label: 'Off' }, { value: 'fps', label: 'FPS' }, { value: 'full', label: 'Full' }],
          get: () => settingsStore.current.perfOverlay,
          set: (v) => settingsStore.update({ perfOverlay: v as PerfOverlay }),
        },
        {
          kind: 'toggle', id: 'scanner', label: 'Police Scanner',
          get: () => settingsStore.current.scanner,
          set: (v) => settingsStore.update({ scanner: v }),
        },
      ],
    },
    {
      id: 'extras',
      title: 'Extras & Story',
      column: 1,
      controls: [
        {
          kind: 'toggle', id: 'screenFilter', label: 'Neon Screen Filter',
          get: () => settingsStore.current.screenFilter,
          set: (v) => settingsStore.update({ screenFilter: v }),
        },
        {
          kind: 'toggle', id: 'testTools', label: 'Test Tools',
          get: () => settingsStore.current.testTools,
          set: (v) => {
            settingsStore.update({ testTools: v });
            syncTitleGating();
          },
        },
        {
          kind: 'action', id: 'replayOpening', label: 'Cold Open', buttonText: 'REPLAY OPENING', confirmText: 'TAP AGAIN TO REPLAY',
          onAction: () => {
            saveState = { ...saveState, opening: false };
            syncTitleGating();
            toast.show('Cold open armed for next PLAY', { title: 'STORY' });
          },
        },
      ],
    },
  ];

  optionsSheet = new SettingsSheet(document.body, {
    id: 'curbside-options',
    title: 'SETTINGS',
    subtitle: 'Keyboard (WASD/Arrows + Enter/Esc) · Gamepad · Touch',
    sections,
    onClose: () => {
      stack.pop(optionsSheet);
      stack.top?.nav.focus();
    },
  });

  titleScreen = new TitleScreenShell(document.body, {
    id: 'curbside-title',
    wordmark: 'CURBSIDE',
    tagline: '1:1 UI KIT PREVIEW',
    footer: 'BEST 12,450 · USE ARROWS / PAD / TOUCH',
    buttons: [
      {
        id: 'play', label: 'PLAY', sub: 'ENTER THE CITY', primary: true,
        onActivate: () => {
          titleScreen.hide();
          stack.closeAll();
          countdown.start(3, () => {
            toast.show('Live play started — press Pause or Esc', { title: 'CURBSIDE' });
          });
        },
      },
      { id: 'chaos', label: 'CHAOS RUN', sub: 'TIMED MAYHEM', onActivate: () => toast.show('Chaos Run selected', { title: 'MODE' }) },
      { id: 'character', label: 'CHARACTER', sub: 'MALE / FEMALE', onActivate: () => {
        const next = settingsStore.current.character === 'male' ? 'female' : 'male';
        settingsStore.update({ character: next });
        toast.show(`Character set to ${next.toUpperCase()}`, { title: 'CHARACTER' });
      } },
      { id: 'observe', label: 'OBSERVE', sub: 'WATCH THE CITY', onActivate: () => toast.show('Observe camera mode', { title: 'OBSERVE' }) },
      { id: 'settings', label: 'SETTINGS', onActivate: openOptions },
      { id: 'howto', label: 'HOW TO PLAY', onActivate: () => toast.show('WASD move/drive · Space handbrake/jump · E enter car', { title: 'HOW TO PLAY' }) },
    ],
  });

  pauseOverlay = new PauseOverlayShell(document.body, {
    id: 'curbside-pause',
    title: 'PAUSED',
    subtitle: 'Tap RESTART or QUIT twice to confirm',
    buttons: [
      { id: 'resume', label: 'RESUME', primary: true, onActivate: () => pauseOverlay.back() },
      { id: 'settings', label: 'SETTINGS', onActivate: openOptions },
      { id: 'howto', label: 'HOW TO PLAY', onActivate: () => toast.show('WASD move/drive · E enter/exit · Esc pause', { title: 'CONTROLS' }) },
      { id: 'restart', label: 'RESTART', confirmLabel: 'TAP AGAIN TO RESTART', onActivate: () => {
        pauseOverlay.hide();
        stack.closeAll();
        toast.show('Run restarted', { title: 'PAUSED' });
      } },
      { id: 'quit', label: 'QUIT TO TITLE', confirmLabel: 'TAP AGAIN TO QUIT', onActivate: openTitle },
    ],
    onResume: () => {
      stack.pop(pauseOverlay);
      toast.show('Resumed', { title: 'CURBSIDE' });
    },
  });

  function syncTitleGating() {
    const offer = curbsideTitleOffer(saveState, settingsStore.current.testTools);
    titleScreen.setButtonVisible('chaos', offer.sideModes);
    titleScreen.setButtonVisible('character', offer.extras);
    titleScreen.setButtonVisible('howto', offer.extras);
    titleScreen.setButtonVisible('observe', offer.observe);
  }

  // Preview toolbar bindings
  const setSavePreset = (id: 'fresh' | 'post' | 's2') => {
    document.getElementById('btn-save-fresh')!.classList.toggle('active', id === 'fresh');
    document.getElementById('btn-save-post')!.classList.toggle('active', id === 'post');
    document.getElementById('btn-save-s2')!.classList.toggle('active', id === 's2');
    if (id === 'fresh') saveState = { opening: false, missions: [], unlocks: [] };
    else if (id === 'post') saveState = { opening: true, missions: ['s1-wrongstop'], unlocks: [] };
    else saveState = { opening: true, missions: ['s1-wrongstop', 's2-noise'], unlocks: [] };
    syncTitleGating();
    toast.show(`Save state: ${id}`, { title: 'GATING' });
  };
  document.getElementById('btn-save-fresh')!.onclick = () => setSavePreset('fresh');
  document.getElementById('btn-save-post')!.onclick = () => setSavePreset('post');
  document.getElementById('btn-save-s2')!.onclick = () => setSavePreset('s2');
  document.getElementById('btn-open-title')!.onclick = openTitle;
  document.getElementById('btn-open-options')!.onclick = openOptions;
  document.getElementById('btn-open-pause')!.onclick = openPause;
  document.getElementById('btn-open-char')!.onclick = () => {
    endRun.hide();
    charPicker.open(settingsStore.current.character);
    stack.push(charPicker);
  };
  document.getElementById('btn-open-howto')!.onclick = () => {
    endRun.hide();
    howTo.open();
    stack.push(howTo);
  };
  document.getElementById('btn-open-map')!.onclick = () => {
    endRun.hide();
    const sp = CURBSIDE_MAP_SPAWNS.city;
    fullMap.open(sp.safeHouse.x, sp.safeHouse.z, [
      { x: sp.safeHouse.x, z: sp.safeHouse.z, color: '#4ade80', glyph: 'H' },
      { x: sp.policeSteps.x, z: sp.policeSteps.z, color: '#38bdf8', glyph: 'P' },
      { x: sp.hospitalSteps.x, z: sp.hospitalSteps.z, color: '#ef4444', glyph: '+' },
    ]);
    stack.push(fullMap);
  };
  document.getElementById('btn-open-perks')!.onclick = () => {
    endRun.hide();
    const ids = offerFor(credState, 3);
    perkPicker.open(ids.map((id) => {
      const def = PERKS.find((p) => p.id === id)!;
      const nextRank = rankOf(credState, id) + 1;
      return { id, group: def.group, name: def.name, description: def.says(nextRank), nextRank };
    }));
    stack.push(perkPicker);
  };
  const showEnd = (kind: 'wasted' | 'busted') => {
    titleScreen.hide(); pauseOverlay.hide(); optionsSheet.hide(); stack.closeAll();
    const earned = credForLife({ points: 18400, seconds: 165, peakStars: 3, cash: 1200 });
    const lvl = levelFor(credState.total + earned);
    endRun.show({
      kind,
      score: 18400,
      best: 12450,
      isNewBest: true,
      timeAliveSeconds: 165,
      knockouts: 11,
      carsWrecked: 4,
      billLabel: kind === 'busted' ? 'CASH FINE' : 'HOSPITAL',
      billAmount: computeLifeLostBill(2400, kind === 'busted', 1),
      credEarned: earned,
      level: lvl.level,
      leveledUp: true,
    });
    momentCard.show('AIRTIME SLAM', '18,400 PTS · ×4');
  };
  document.getElementById('btn-wasted')!.onclick = () => showEnd('wasted');
  document.getElementById('btn-busted')!.onclick = () => showEnd('busted');
  document.getElementById('btn-toast')!.onclick = () => {
    endRun.hide(); momentCard.hide();
    wantedHud.model.onEvent({ type: 'wanted', level: 3, prev: 2 });
    wantedHud.update(0.016, { level: 3, searching: false, arrest: 0.45, spray: 0 });
    scoreHud.update(18400, 24000, 4, '+1,200 ROADBLOCK SMASH');
    radioToast.show('NIGHTDRIVE FM', 'Velvet Asphalt — K. Mercer');
    areaCard.show('NEON MILE', 'SAINTS TURF');
    jobCard.show('MAKE SOME NOISE', 1000, true);
    stampBanner.show('DOMINO EFFECT', 750);
  };

  const touchControls = new TouchControls(
    [
      { id: 'exit', label: 'EXIT', accent: true },
      { id: 'nitro', label: 'NOS', hold: true },
    ],
    {
      autoShowOnTouch: false,
      steering: settingsStore.current.steering,
      leftHanded: settingsStore.current.leftHanded,
      haptics: settingsStore.current.haptics,
    },
  );
  const syncTouchFromSettings = () => {
    touchControls.setSteering(settingsStore.current.steering);
    touchControls.setLeftHanded(settingsStore.current.leftHanded);
    touchControls.setHaptics(settingsStore.current.haptics);
    const handBtn = document.getElementById('btn-touch-hand');
    if (handBtn) handBtn.textContent = settingsStore.current.leftHanded ? 'Hand: Left' : 'Hand: Right';
  };
  settingsStore.subscribe(syncTouchFromSettings);

  const showTouchPreview = (mode: 'directional' | 'classic') => {
    titleScreen.hide();
    pauseOverlay.hide();
    optionsSheet.hide();
    endRun.hide();
    momentCard.hide();
    stack.closeAll();
    settingsStore.update({ steering: mode });
    touchControls.setVisible(true);
    document.getElementById('btn-touch-point')?.classList.toggle('active', mode === 'directional');
    document.getElementById('btn-touch-classic')?.classList.toggle('active', mode === 'classic');
  };

  document.getElementById('btn-touch-point')!.onclick = () => showTouchPreview('directional');
  document.getElementById('btn-touch-classic')!.onclick = () => showTouchPreview('classic');
  document.getElementById('btn-touch-hand')!.onclick = () => {
    settingsStore.update({ leftHanded: !settingsStore.current.leftHanded });
  };

  const urlParams = new URLSearchParams(location.search);
  if (urlParams.get('ui') === 'clean') {
    document.getElementById('preview-bar')!.style.display = 'none';
    statusEl.style.display = 'none';
  }
  if (urlParams.get('hand') === 'left') settingsStore.update({ leftHanded: true });
  else if (urlParams.get('hand') === 'right') settingsStore.update({ leftHanded: false });

  const touchParam = urlParams.get('touch');
  if (touchParam === 'classic' || touchParam === 'point' || touchParam === 'directional') {
    showTouchPreview(touchParam === 'classic' ? 'classic' : 'directional');
  } else {
    openTitle();
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const backend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL';
  const padMask = { mask: 0 };
  const speechAnchor1 = new THREE.Vector3(-8, 4.5, -2);
  const speechAnchor2 = new THREE.Vector3(8, 3.8, -4);
  let t = 0;
  let last = performance.now();

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    stack.pollGamepad(padMask);
    camera.position.x = Math.sin(t * 0.25) * 6;
    camera.lookAt(0, 2, -4);
    renderer.render(scene, camera);
    speech.update(
      [
        { id: 'vex', speaker: 'VEX', text: 'Grab the ride by the bus stop!', worldPos: speechAnchor1 },
        { id: 'tuna', speaker: 'TUNA', text: 'Keep it loud on Neon Mile.', worldPos: speechAnchor2 },
      ],
      camera,
      window.innerWidth,
      window.innerHeight,
    );
    statusEl.textContent = `${backend} · stack ${stack.depth} · touch ${touchControls.steering}${touchControls.visible ? ` (${touchControls.state.steer.toFixed(2)}/${touchControls.state.throttle.toFixed(2)})` : ''} · steer ${handlingStore.current.steerGain.toFixed(2)}× · qual ${settingsStore.current.quality}`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch((err) => {
  statusEl.textContent = `Error: ${String(err)}`;
  console.error(err);
});
