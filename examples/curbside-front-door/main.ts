/**
 * `examples/curbside-front-door/main.ts` — Standalone preview for Curbside's 1:1 front-door UI
 * (`examples/curbside-city/ui/*`) over a live neon-city WebGPU/WebGL backdrop.
 *
 * Query params:
 *   ?screen=title|pause|pause-context|character|howto|versions|rotate|countdown|settings
 *   &device=keyboard|touch|gamepad
 *   &fresh=0|1
 *   &iosTip=0|1
 *   &ui=clean (hides the preview switcher bar for 1:1 screenshot comparison)
 */
import * as THREE from 'three/webgpu';
import { SettingsSheet, type NavCommand, type SettingsSectionSpec } from '../../src/index';
import {
  createCurbsideSettingsStore,
  curbsideTitleOffer,
  type CurbsideSaveProgress,
  type SteeringMode,
} from '../curbside-ui/curbsideSettings';
import {
  FrontDoor,
  type FrontDoorInputSource,
  type InputDevice,
  type PauseReason,
} from '../curbside-city/ui/index';

type PreviewScreen =
  | 'title'
  | 'pause'
  | 'pause-context'
  | 'character'
  | 'howto'
  | 'versions'
  | 'rotate'
  | 'countdown'
  | 'settings';

const params = new URLSearchParams(location.search);
const initialScreen = (params.get('screen') as PreviewScreen | null) ?? 'title';
const cleanUi = params.get('ui') === 'clean';
let device: InputDevice =
  params.get('device') === 'touch' || params.get('device') === 'gamepad'
    ? (params.get('device') as InputDevice)
    : 'keyboard';
let freshSave = params.get('fresh') === '1';
const forceIosTip = params.get('iosTip') === '1';
const bestScore = params.has('best') ? Number(params.get('best')) : freshSave ? 0 : 14850;
const appVersion = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '6.10.0';

const settingsStore = createCurbsideSettingsStore();
let paused = false;
let pauseReason: PauseReason = 'paused';
const navQueue: NavCommand[] = [];
let pausePresses = 0;

const inputSource: FrontDoorInputSource = {
  get lastDevice() {
    return device;
  },
  consumePause() {
    const n = pausePresses;
    pausePresses = 0;
    return n;
  },
  consumeNav() {
    return navQueue.shift() ?? null;
  },
};

function currentSave(): CurbsideSaveProgress {
  return freshSave
    ? { opening: false, missions: [], unlocks: [] }
    : { opening: true, missions: ['s1-wrongstop', 's2-noise'], unlocks: [] };
}

async function main() {
  // Lightweight attract-style neon city backdrop so Title & Pause render over live 3D
  const forceWebGL = params.get('backend') === 'webgl';
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090716);
  scene.fog = new THREE.FogExp2(0x090716, 0.016);
  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 220);
  camera.position.set(16, 18, 28);
  camera.lookAt(0, 2, 0);

  scene.add(new THREE.HemisphereLight(0x5264ff, 0x161224, 0.85));
  const key = new THREE.DirectionalLight(0xff77b7, 1.3);
  key.position.set(14, 22, 10);
  scene.add(key);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(110, 110),
    new THREE.MeshStandardMaterial({ color: 0x14172a, roughness: 0.42, metalness: 0.2 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const neonCols = [0xff2e88, 0x2ee6ff, 0xffd23f, 0xa855f7];
  for (let i = 0; i < 20; i++) {
    const h = 4.5 + (i % 5) * 3.1;
    const x = ((i % 5) - 2) * 11;
    const z = (Math.floor(i / 5) - 1.5) * 12 - 4;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(5.4, h, 5.4),
      new THREE.MeshStandardMaterial({ color: 0x1b2038, roughness: 0.72 }),
    );
    box.position.set(x, h / 2, z);
    scene.add(box);
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(5.55, 0.28, 5.55),
      new THREE.MeshBasicMaterial({ color: neonCols[i % neonCols.length] }),
    );
    trim.position.set(x, h + 0.14, z);
    scene.add(trim);
  }

  await renderer.compileAsync(scene, camera);

  // Engine SettingsSheet wired into FrontDoor
  let frontDoor!: FrontDoor;
  const sections: SettingsSectionSpec[] = [
    {
      id: 'sound',
      title: 'Sound',
      column: 0,
      controls: [
        {
          kind: 'slider', id: 'masterVolume', label: 'Master', min: 0, max: 1, step: 0.05,
          get: () => settingsStore.current.masterVolume,
          set: (v) => settingsStore.update({ masterVolume: v }),
        },
        {
          kind: 'slider', id: 'sfxVolume', label: 'Effects', min: 0, max: 1, step: 0.05,
          get: () => settingsStore.current.sfxVolume,
          set: (v) => settingsStore.update({ sfxVolume: v }),
        },
        {
          kind: 'slider', id: 'musicVolume', label: 'Music', min: 0, max: 1, step: 0.05,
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
          kind: 'choice', id: 'steering', label: 'Steering',
          options: [{ value: 'directional', label: 'Point' }, { value: 'classic', label: 'Classic' }],
          get: () => settingsStore.current.steering,
          set: (v) => settingsStore.update({ steering: v as SteeringMode }),
        },
        {
          kind: 'toggle', id: 'leftHanded', label: 'Left-handed',
          get: () => settingsStore.current.leftHanded,
          set: (v) => settingsStore.update({ leftHanded: v }),
        },
        {
          kind: 'toggle', id: 'haptics', label: 'Haptics',
          get: () => settingsStore.current.haptics,
          set: (v) => settingsStore.update({ haptics: v }),
        },
      ],
    },
    {
      id: 'about',
      title: 'About',
      column: 1,
      controls: [
        {
          kind: 'action', id: 'versions', label: 'Version History', buttonText: `v${appVersion}`,
          onAction: () => frontDoor.openVersions(),
        },
      ],
    },
  ];

  const settingsSheet = new SettingsSheet(document.body, {
    title: 'SETTINGS',
    sections,
    onClose: () => frontDoor.closePanel(settingsSheet),
  });

  const pauseEl = document.getElementById('paused')!;
  frontDoor = new FrontDoor(
    document.body,
    pauseEl,
    inputSource,
    {
      startGame: () => {
        paused = false;
      },
      enterTitle: () => {
        paused = false;
        frontDoor.showTitle(bestScore);
      },
      restart: () => {
        paused = false;
      },
      setPaused: (p, reason = 'paused') => {
        paused = p;
        pauseReason = reason;
        if (p) frontDoor.showPause(reason);
        else frontDoor.hidePause();
      },
      isPaused: () => paused,
      pauseReason: () => pauseReason,
      applyUpdate: () => {},
    },
    {
      version: appVersion,
      buildId: 'preview',
      forceInstallTip: forceIosTip,
      getCharacter: () => settingsStore.current.character,
      setCharacter: (c) => settingsStore.update({ character: c }),
      getTouchSettings: () => ({
        leftHanded: settingsStore.current.leftHanded,
        steering: settingsStore.current.steering,
      }),
      onSettingsChange: (fn) => settingsStore.subscribe(() => fn()),
      settingsSheet,
      world: {
        here: 'city',
        status: () => ({ open: true, hour: 20.4, weather: 'clear', visited: true, progress: { jobs: 0, packages: 0, races: 0 } }),
        onGo: () => {},
      },
    },
  );

  // Register standard Curbside title entries (My maps, Observe, Chaos Run)
  const offer = () => curbsideTitleOffer(currentSave(), settingsStore.current.testTools);
  frontDoor.title.addStandardEntries({
    onMyMaps: () => {},
    onObserve: {
      sub: 'Watch the city',
      activate: () => {},
      shown: () => offer().observe,
    },
  });
  frontDoor.title.gateExtras(() => offer().extras);
  frontDoor.pause.setMap(() => {});

  const syncChaosMode = () => {
    if (offer().sideModes) {
      frontDoor.title.addMode({
        id: 'chaos',
        label: 'CHAOS RUN',
        sub: '2:00 — score as much as you can',
        onSelect: () => {},
      });
    } else {
      frontDoor.title.removeMode('chaos');
    }
  };
  syncChaosMode();

  const bar = document.getElementById('preview-bar')!;
  bar.hidden = cleanUi;
  const screenButtons = new Map<PreviewScreen, HTMLButtonElement>();

  const showScreen = (screen: PreviewScreen) => {
    frontDoor.countdown.cancel();
    frontDoor.rotate.check({ coarse: false, portrait: false });
    frontDoor.title.close();
    frontDoor.pause.hide();
    frontDoor.character.hide();
    frontDoor.howTo.hide();
    frontDoor.versions.hide();
    settingsSheet.hide();
    frontDoor.stack.closeAll();
    paused = false;

    for (const [id, btn] of screenButtons) btn.classList.toggle('active', id === screen);

    switch (screen) {
      case 'title':
        syncChaosMode();
        frontDoor.showTitle(freshSave ? 0 : bestScore);
        break;
      case 'pause':
        paused = true;
        pauseReason = 'paused';
        frontDoor.showPause('paused');
        break;
      case 'pause-context':
        paused = true;
        pauseReason = 'contextLost';
        frontDoor.showPause('contextLost');
        break;
      case 'character':
        frontDoor.showTitle(freshSave ? 0 : bestScore);
        frontDoor.openCharacter();
        break;
      case 'howto':
        frontDoor.showTitle(freshSave ? 0 : bestScore);
        frontDoor.openHowTo();
        break;
      case 'versions':
        frontDoor.showTitle(freshSave ? 0 : bestScore);
        frontDoor.openVersions();
        break;
      case 'rotate':
        frontDoor.rotate.check({ coarse: true, portrait: true });
        break;
      case 'countdown':
        frontDoor.countdown.preview('3', false);
        break;
      case 'settings':
        frontDoor.showTitle(freshSave ? 0 : bestScore);
        frontDoor.openSettings();
        break;
    }
  };

  const screens: Array<[PreviewScreen, string]> = [
    ['title', 'Title'],
    ['pause', 'Pause'],
    ['pause-context', 'Context Lost'],
    ['character', 'Character'],
    ['howto', 'How To'],
    ['versions', 'Versions'],
    ['rotate', 'Rotate'],
    ['countdown', '3-2-1'],
    ['settings', 'Settings'],
  ];
  for (const [id, label] of screens) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => showScreen(id));
    bar.append(b);
    screenButtons.set(id, b);
  }

  const sep = document.createElement('span');
  sep.className = 'sep';
  bar.append(sep);

  const freshBtn = document.createElement('button');
  freshBtn.type = 'button';
  const syncFreshLabel = () => (freshBtn.textContent = freshSave ? 'Save: Fresh' : 'Save: Full');
  syncFreshLabel();
  freshBtn.addEventListener('click', () => {
    freshSave = !freshSave;
    syncFreshLabel();
    showScreen('title');
  });
  bar.append(freshBtn);

  const devBtn = document.createElement('button');
  devBtn.type = 'button';
  const syncDevLabel = () => (devBtn.textContent = `Device: ${device}`);
  syncDevLabel();
  devBtn.addEventListener('click', () => {
    device = device === 'keyboard' ? 'touch' : device === 'touch' ? 'gamepad' : 'keyboard';
    syncDevLabel();
    frontDoor.title.setDevice(device);
    if (frontDoor.howTo.isOpen) frontDoor.howTo.show(device);
  });
  bar.append(devBtn);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP') pausePresses++;
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') navQueue.push('up');
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') navQueue.push('down');
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') navQueue.push('left');
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') navQueue.push('right');
    else if (e.code === 'Enter' || e.code === 'Space') navQueue.push('confirm');
    else if (e.code === 'Escape' || e.code === 'Backspace') navQueue.push('back');
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  showScreen(initialScreen);

  // Expose deterministic handle for automated verification & screenshot capture
  (window as unknown as Record<string, unknown>).__frontDoorPreview = {
    frontDoor,
    showScreen,
    setDevice(d: InputDevice) {
      device = d;
      syncDevLabel();
      frontDoor.title.setDevice(d);
      if (frontDoor.howTo.isOpen) frontDoor.howTo.show(d);
    },
    setFreshSave(fresh: boolean) {
      freshSave = fresh;
      syncFreshLabel();
      syncChaosMode();
      frontDoor.title.refresh();
    },
    setInstallTip(visible: boolean) {
      frontDoor.title.setInstallTipVisible(visible);
    },
  };

  let frames = 0;
  (window as unknown as Record<string, unknown>).__fresnel = {
    stats: () => ({ backend: forceWebGL ? 'webgl' : 'webgpu', frames }),
  };

  let angle = 0;
  function animate() {
    requestAnimationFrame(animate);
    frontDoor.update();
    angle += 0.0025;
    camera.position.x = Math.sin(angle) * 30;
    camera.position.z = Math.cos(angle) * 30;
    camera.lookAt(0, 3, 0);
    renderer.render(scene, camera);
    frames++;
  }
  animate();
}

void main();
