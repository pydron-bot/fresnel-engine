import { roleByKey, ROLES } from './sim/roles.ts';
import './style.css';
import './lobby.css';
import { detectDevice } from '../../../src/core/quality.ts';
import { retryFetch } from '../../../src/core/retryFetch.ts';
import { FirstPicture } from '../../../src/core/firstPicture.ts';
import { RendererRecovery, recoveryStores, releaseGpu, showRendererLost } from '../../../src/core/rendererRecovery.ts';
import { stopQuickTapZoom } from '../../../src/input/gestures.ts';
import { delegateTaps } from '../../../src/ui/tap.ts';
import { pilotPanel } from './client/quick.ts';
import { connectTetherRoom } from './client/room.ts';
import { connectAuthSession } from './client/authSession.ts';
import { GhostTrack } from '../../../src/experimental/ghostTrack.ts';
import { FirstSortieGuide } from './client/firstSortie.ts';
import {
  applyCrosshairCss,
  applyCertCss,
  applyPaletteCss,
  defaultKeybinds,
  DEFAULT_CROSSHAIR,
  KEYBIND_DEFS,
  prettyKey,
  sanitizeCrosshair,
  sanitizeKeybinds,
  type BindAction,
  type CrosshairPrefs,
  type KeybindMap,
  type PaletteId,
  paletteById,
  rebind,
} from './client/prefs.ts';
import { Career, rank } from './client/career.ts';
import { Audio } from './client/audio.ts';
import { Callouts, tension } from './client/callouts.ts';
import { BTN, Pad, type PadLike } from './client/gamepad.ts';
import { Hud } from './client/hud.ts';
import { parseTetherFeel, TetherFeel } from './client/gameFeel.ts';
import { InputState } from './client/input.ts';
import { Minimap, setTeamHex } from './client/minimap.ts';
import { TacticalMap } from './client/tacticalMap.ts';
import { PadNav } from './client/padnav.ts';
import type { PracticeHud } from './client/practicehud.ts';
import type { PracticeMenu, PracticePrefs } from './client/practicemenu.ts';
import { Renderer, type ViewSpec } from './client/render.ts';
import { QUALITIES, type Quality } from './client/qualities.ts';
import { ScreenAwake } from './client/wakelock.ts';
import { FreeCam } from './dev/freecam.ts';
import type { DebugOverlays } from './dev/overlay.ts';
import type { DevHost, devPanel as DevPanelType } from './dev/panel.ts';
import { newClock, stepsFor } from './dev/timestep.ts';
import { RoadmapCapture, isRoadmapCaptureEnabled, parseRoadmapCaptureCapacity } from './dev/roadmapCapture.ts';
import { bindInstall } from './client/installcard.ts';
import { bayLaunchWeather } from '../../../src/experimental/bayWeather.ts';
import { createStormFrontFromSearch } from '../../../src/experimental/stormFront.ts';
import type { Difficulty } from './sim/bot.ts';
import { createCampaign, loadCampaign, recordSectorResult, saveCampaign, sectorCounts, type CampaignState } from './sim/campaign.ts';
import { DEFAULT_MAP, MAP_META, MAPS, PRACTICE_MAPS, registerMap } from './sim/map.ts';
declare const __STUDIO_ARENA__: string;
import { getBuiltMaps, Match, prepareMatchMap, resolveBootTarget, setDefaultMap, type MatchOptions } from './sim/match.ts';
import { arsenalScope } from '../../studio/arenas/rules.ts';
import { applyPacePreset, type PacePreset } from './sim/physics.ts';
import { Rng } from './sim/rng.ts';
import type { Practice } from './sim/practice.ts';
import { diffTuning, getValue, setValue } from './sim/tuning.ts';
import { VEHICLES } from './sim/vehicles.ts';
import { idleInput, TICK, type Input } from './sim/world.ts';

declare const __BUILD__: string;
declare const __VERSION__: string;

// A download that fails or breaks off is tried again.
retryFetch();

const SEEN_KEY = 'tethered.seenVersion';
function hasUnseenChanges(version: string): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== version;
  } catch {
    return false;
  }
}
function markChangesSeen(version: string): void {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    // private mode: ignore
  }
}

interface Settings {
  team: number;
  leftHanded?: boolean;
  difficulty: Difficulty;
  sens: number;
  fov: number;
  volume: number;
  musicVolume?: number;
  invertY: boolean;
  /** Controller right-stick look speed. */
  stickSens: number;
  /** Keep the screen on while playing or watching (Screen Wake Lock). */
  keepAwake: boolean;
  /** Post-processing level (high: AO + bloom; medium: bloom; low: none). */
  graphics: Quality;
  /** Motion blur strength, 0 (off) … 1 (Medium and High graphics only). */
  motionBlur: number;
  combatMotion: number;
  /** Movement pace preset (offline only; online rooms use 'standard'). */
  pace?: PacePreset;
  /** Phase 6: custom keybinds, crosshair prefs, colorblind palette. */
  keybinds?: KeybindMap;
  crosshair?: CrosshairPrefs;
  palette?: PaletteId;
  /** Map id picked on the menu (?map= overrides it for that visit). */
  map?: string;
  /** Role key (roles.ts) for your frame. */
  role?: string;
  /** Take the role's alternative loadout (Infiltrator: Marksman) when it has one. */
  marksman?: boolean;
  duplex?: boolean;
}

const KEY = 'tethered.settings';
const settings: Settings = {
  team: 0,
  difficulty: 'normal',
  sens: 1,
  fov: 90,
  volume: 0.7,
  musicVolume: 0.4,
  combatMotion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1,
  invertY: false,
  stickSens: 1,
  keepAwake: true,
  graphics: matchMedia('(pointer: fine)').matches ? 'high' : 'low',
  motionBlur: 0,
};
let chosenGraphics = false;
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  chosenGraphics = 'graphics' in saved;
  Object.assign(settings, saved);
} catch {
  // ignore bad saved settings
}
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* session only */
  }
};
settings.combatMotion = Number.isFinite(settings.combatMotion)
  ? Math.max(0, Math.min(1, settings.combatMotion))
  : 1;
if (settings.team !== 1) settings.team = 0;
const career = new Career();
let flightPath: GhostTrack | undefined;
function saveFlightPath() {
  if (flightPath && flightPath.length >= 10) {
    try {
      localStorage.setItem('tether.nightfall.route.1', JSON.stringify(flightPath));
    } catch {
      /* Optional playback. */
    }
  }
  flightPath = undefined;
}
const online = pilotPanel();
let onlineStart: number | undefined;
function showCredit(amount: number) {
  $('round-xp').textContent = '+' + amount + ' online XP';
}
let room: ReturnType<typeof connectTetherRoom> | undefined;
let auth: ReturnType<typeof connectAuthSession> | undefined;
let authEvents: Match['world']['events'] = [];
function leaveRoom() {
  room?.close();
  room = undefined;
  renderer?.clearFilmPresentation();
  document.body.classList.remove('paired');
  onlineStart = undefined;
  online.busy(false);
  ($('join-room') as HTMLButtonElement).disabled = false;
  ($('quick-find') as HTMLButtonElement).disabled = false;
  $('quick-status').textContent = '';
  $('join-room').textContent = 'Join room';
  $('room-status').textContent = '';
}
/** Your role (roles.ts) from the settings; Assault if unset. */
const myRole = (): number => roleByKey(settings.role) ?? 0;
/** Loadout within the role: 1 = its `alt` (Marksman) when it has one and you picked it. */
const myLoadout = (): number =>
  (ROLES[myRole()].key === 'support' ? settings.duplex : settings.marksman) && ROLES[myRole()].alt ? 1 : 0;

const params = new URLSearchParams(location.search);
const bayWeather = bayLaunchWeather(location.search);
const stormFront = createStormFrontFromSearch(location.search, bayWeather);
const roadmapCapture = isRoadmapCaptureEnabled(location.search)
  ? new RoadmapCapture(parseRoadmapCaptureCapacity(location.search))
  : null;
// ?autoplay: watch a bot's first-person view (no menu). Used for screenshots and as a demo.
const autoplay = params.has('autoplay');
const urlSeedRaw = params.get('seed');
const urlSeed = urlSeedRaw !== null && Number.isFinite(Number(urlSeedRaw)) ? Number(urlSeedRaw) : null;
const seed = urlSeed ?? Math.floor(Math.random() * 1e9);
// Dedicated PRNG for watch-mode director picks when ?seed= is provided so WebGPU and WebGL follow the same player.
const watchRng = urlSeed !== null ? new Rng((urlSeed >>> 0) ^ 0x9e3779b9) : null;
// Lazy-load custom map storage and saved dev tuning only when actually present in localStorage.
try {
  if (localStorage.getItem('tethered.maps')) {
    const { registerStoredMaps } = await import('./editor/storage.ts');
    registerStoredMaps((problem) => {
      const notice = document.createElement('dialog');
      notice.setAttribute('role', 'alertdialog');
      const message = document.createElement('p');
      message.textContent = 'Could not open an arena. ' + problem;
      const close = document.createElement('button');
      close.textContent = 'Continue';
      close.onclick = () => notice.close();
      notice.append(message, close);
      document.body.append(notice);
      notice.showModal();
    });
  }
} catch {
  // ignore storage errors
}
// Register the shipped arena after browser drafts, without writing over any of them.
if (typeof __STUDIO_ARENA__ === 'string') {
  const { parseMap } = await import('./sim/mapio.ts');
  const bundled = parseMap(__STUDIO_ARENA__);
  registerMap(bundled.id, () => structuredClone(bundled));
  if (!params.has('map')) params.set('map', bundled.id);
}
const bootTarget = resolveBootTarget(params, settings.map);
setDefaultMap(bootTarget.mode === 'course' ? params.get('map') ?? settings.map : bootTarget.map);
try {
  if (localStorage.getItem('tethered.tuning')) {
    const { applyStoredTuning } = await import('./dev/presets.ts');
    applyStoredTuning();
  }
} catch {
  // ignore storage errors
}

/** What the mouse and thumbs play on. The renderer's canvas is inside it, and is replaced if the GPU is lost. */
const stage = document.getElementById('view')!;
function freshCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  stage.replaceChildren(canvas);
  return canvas;
}
const ui = document.getElementById('ui')!;
if (params.get('metrics') === '1') roadmapCapture?.attachHud();
const $ = (id: string) => document.getElementById(id)!;

type State = 'menu' | 'playing' | 'paused' | 'watch';
let state: State = 'menu';
/** How the current match was made (the dev panel restarts with these). */
let matchOpts: MatchOptions;

// Firing Range (practice mode): lazy-loaded on first use so its code isn't parsed on regular boot.
interface PracticeBundle {
  Practice: typeof Practice;
  hud: PracticeHud;
  menu: PracticeMenu;
  prefs: PracticePrefs;
  savePrefs: (p: PracticePrefs) => void;
}
let practiceMod: PracticeBundle | null = null;
let practiceLoading: Promise<PracticeBundle> | null = null;
let bootPracticeMods: [typeof import('./sim/practice.ts'), typeof import('./client/practicehud.ts'), typeof import('./client/practicemenu.ts')] | null = null;
if (bootTarget.mode === 'course') {
  bootPracticeMods = await Promise.all([
    import('./sim/practice.ts'),
    import('./client/practicehud.ts'),
    import('./client/practicemenu.ts'),
  ]);
}
function attachPracticeBundle([prMod, hudMod, menuMod]: NonNullable<typeof bootPracticeMods>): PracticeBundle {
  const prefs = menuMod.loadPrefs();
  if (params.get('drill') === 'course') prefs.settings.drill = 'course';
  const pHud = new hudMod.PracticeHud(hud.root, renderer.scene, renderer.camera);
  pHud.damageNumbers = prefs.damageNumbers;
  const pMenu = new menuMod.PracticeMenu(
    ui,
    {
      get practice() {
        return practice();
      },
      changed(moved) {
        const pr = practice();
        if (moved && pr) input.reset(pr.me.yaw);
      },
      damageNumbers(on) {
        pHud.damageNumbers = on;
      },
      close: () => setPracticeMenu(false),
      leave() {
        setPracticeMenu(false);
        toMenu();
      },
    },
    prefs,
  );
  practiceMod = { Practice: prMod.Practice, hud: pHud, menu: pMenu, prefs, savePrefs: menuMod.savePrefs };
  return practiceMod;
}
function loadPractice(): Promise<PracticeBundle> {
  if (practiceMod) return Promise.resolve(practiceMod);
  if (practiceLoading) return practiceLoading;
  practiceLoading = (bootPracticeMods
    ? Promise.resolve(bootPracticeMods)
    : Promise.all([
        import('./sim/practice.ts'),
        import('./client/practicehud.ts'),
        import('./client/practicemenu.ts'),
      ])
  ).then(attachPracticeBundle);
  return practiceLoading;
}

/** An arena of somebody's own can bring weapon values of its own: they hold while its match takes a step. */
let withArena = arsenalScope({});
function createMatch(o: MatchOptions): Match {
  matchOpts = o;
  withArena = arsenalScope({});
  if (o.map && PRACTICE_MAPS[o.map] && practiceMod) {
    const pr = new practiceMod.Practice({ seed: o.seed, settings: practiceMod.prefs.settings });
    if (practiceMod.prefs.courseBest !== null) pr.course.best = practiceMod.prefs.courseBest;
    return pr;
  }
  const made = new Match(o);
  withArena = arsenalScope(made.world.map);
  return made;
}
/** The practice controller when on the Firing Range. */
const practice = (): Practice | null => (practiceMod && match instanceof practiceMod.Practice ? match : null);
const practiceMenuOpen = (): boolean => !!practiceMod?.menu.open;

let match: Match;
await prepareMatchMap(bootPracticeMods ? 'range' : undefined);
if (bootPracticeMods) {
  const [prMod, , menuMod] = bootPracticeMods;
  const bootPrefs = menuMod.loadPrefs();
  bootPrefs.settings.drill = 'course';
  matchOpts = { difficulty: settings.difficulty, humanTeam: 0, map: 'range', seed };
  const pr = new prMod.Practice({ seed, settings: bootPrefs.settings });
  if (bootPrefs.courseBest !== null) pr.course.best = bootPrefs.courseBest;
  match = pr;
} else {
  match = createMatch({ difficulty: settings.difficulty, humanTeam: -1, seed });
}
/** The GPU is gone, or a frame threw. Until the page is wired up, only remembered. */
let onViewLost: (why: string) => void = () => {};
let renderer = await Renderer.create(
  freshCanvas(),
  match.world,
  (why) => onViewLost(why),
  { motionBlur: Number(settings.motionBlur) || 0 },
).catch((error) => {
  $('sector-name').textContent = 'Renderer unavailable';
  $('deploy').textContent = 'Retry';
  ($('deploy') as HTMLButtonElement).disabled = false;
  $('deploy').onclick = () => location.reload();
  throw error;
});
const tetherFeel = new TetherFeel(parseTetherFeel(params));
Object.assign(window, { tetherFeelState: () => tetherFeel.state });
function dressView(): void {
  if (bayWeather) renderer.setBayWeather(bayWeather);
  if (stormFront) renderer.enableStormPrecipitation();
  renderer.feel = tetherFeel;
}
dressView();
// Mount Fresnel's DebugDiagnostics (F3 → "Save session") when `?fresneldev=1` is set so real-device
// 15-minute measurements follow docs/roadmap/support.md using the engine's own SessionRecorder.
let debugDiag: import('../../../src/ui/debugDiagnostics.ts').DebugDiagnostics | null = null;
if (params.has('fresneldev')) {
  const { DebugDiagnostics } = await import('../../../src/ui/debugDiagnostics.ts');
  debugDiag = new DebugDiagnostics({
    appName: 'TETHER',
    version: __VERSION__,
    pipeline: renderer.pipeline,
    open: params.get('debug') === '1',
    getState: () => ({
      state,
      map: match.world.map.id,
      tier: renderer.pipeline.tier,
      backend: renderer.pipeline.backendName,
      time: Number(match.world.time.toFixed(1)),
      players: match.world.players.length,
      vehicles: match.world.vehicles.length,
    }),
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      debugDiag?.setOpen(!debugDiag.open);
    }
  });
}
// GamePipeline has already resolved this visit's tier. Keep it out of stored preferences.
const launchTier = renderer.pipeline.tier;
let useLaunchTier = (params.get('tier') ?? params.get('preset'))?.toLowerCase() === launchTier;
// Software WebGL (no GPU) can't keep up with ambient occlusion: start it on Medium unless the player picked.
if (!chosenGraphics && renderer.software && settings.graphics === 'high') settings.graphics = 'medium';
// Menu text follows the map (?map= or the menu's map picker).
function modeNote(): void {
  const w = match.world;
  const teamFormat = `${w.settings.teamSize}v${w.settings.teamSize}`;
  const mode = w.relay
    ? 'Relay Control · Hold to score'
    : w.assault
      ? 'Attack/Defend · two rounds, sides swap'
      : 'Team Deathmatch';
  $('mode-note').textContent = `${teamFormat} · ${mode}`;
  $('sector-name').textContent = w.map.name;
  $('sector-status').textContent = 'Sector  /  ' + career.sector(w.map.id);
  $('rank-name').textContent = rank(career.book.xp).name;
  const [wc0, wc1] = sectorCounts(campaign);
  $('war-status').textContent = `War ${wc0}-${wc1}`;
  $('btn-watch').title = `Spectate a live ${teamFormat} bot match`;
}
let campaign: CampaignState = loadCampaign();
modeNote();
const hud = new Hud(ui);
const callouts = new Callouts(hud.root);
hud.project = (p) => renderer.project(p);
const input = new InputState(stage);
const firstSortie = new FirstSortieGuide(ui, (first) => {
  // Paid once: later runs are for practice.
  if (first) career.awardXp(150);
  modeNote();
});
/** The certificates in use: the visor, the trim and the badge are style, the tag is on the small map. */
function showCerts(): void {
  applyCertCss(career.book.equipped);
  minimap.tagBastions = career.book.equipped.utility === 'util-radar';
}
let listeningBind: BindAction | null = null;
function applyPhase6Prefs(): void {
  const kb = sanitizeKeybinds(settings.keybinds);
  settings.keybinds = kb;
  input.keybinds = kb;
  const ch = sanitizeCrosshair(settings.crosshair);
  settings.crosshair = ch;
  applyCrosshairCss(ch);
  const pal: PaletteId = settings.palette ?? 'default';
  applyPaletteCss(pal);
  const sides = paletteById(pal);
  setTeamHex(sides.union, sides.company);
  hud.keys = {
    use: prettyKey(kb.use),
    ability: prettyKey(kb.ability),
    beacon: prettyKey(kb.beacon),
    jump: prettyKey(kb.jump),
    crouch: prettyKey(kb.crouch),
  };
  const live = document.getElementById('live-controls');
  if (live) {
    live.textContent =
      `Active: ${prettyKey(kb.forward)}${prettyKey(kb.left)}${prettyKey(kb.back)}${prettyKey(kb.right)} Move · ` +
      `${prettyKey(kb.jump)} Jump/Vault · ${prettyKey(kb.crouch)} Slide/Crouch · ${prettyKey(kb.use)} Vehicle · ` +
      `${prettyKey(kb.reload)} Reload/Repair · ${prettyKey(kb.ping)} Ping · ${prettyKey(kb.beacon)} Beacon · ` +
      `${prettyKey(kb.quickChat)} Quick-Chat · ${prettyKey(kb.tacticalMap)} Tactical Map`;
  }
}
function renderKeybinds(): void {
  const host = document.getElementById('keybind-list');
  if (!host) return;
  host.replaceChildren();
  const kb = sanitizeKeybinds(settings.keybinds);
  for (const def of KEYBIND_DEFS) {
    const row = document.createElement('div');
    row.className = 'kb-row';
    const label = document.createElement('span');
    label.textContent = def.label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = listeningBind === def.action ? 'Press key…' : prettyKey(kb[def.action]);
    btn.classList.toggle('listening', listeningBind === def.action);
    btn.onclick = () => {
      listeningBind = def.action;
      renderKeybinds();
    };
    row.append(label, btn);
    host.append(row);
  }
}
window.addEventListener('keydown', (e) => {
  if (!listeningBind) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code !== 'Escape') {
    settings.keybinds = rebind(sanitizeKeybinds(settings.keybinds), listeningBind, e.code);
    save();
  }
  listeningBind = null;
  applyPhase6Prefs();
  renderKeybinds();
}, true);
$('keybind-reset').addEventListener('click', () => {
  settings.keybinds = defaultKeybinds();
  save();
  applyPhase6Prefs();
  renderKeybinds();
});
const palSel = $('set-palette') as HTMLSelectElement;
palSel.value = settings.palette ?? 'default';
palSel.addEventListener('change', () => {
  settings.palette = palSel.value as PaletteId;
  save();
  applyPhase6Prefs();
});
const chStyle = $('ch-style') as HTMLSelectElement;
const chSize = $('ch-size') as HTMLInputElement;
const chGap = $('ch-gap') as HTMLInputElement;
const chThick = $('ch-thick') as HTMLInputElement;
const chColor = $('ch-color') as HTMLInputElement;
const syncCrosshairInputs = () => {
  const ch = sanitizeCrosshair(settings.crosshair ?? DEFAULT_CROSSHAIR);
  chStyle.value = ch.style;
  chSize.value = String(ch.size);
  chGap.value = String(ch.gap);
  chThick.value = String(ch.thickness);
  chColor.value = ch.color;
};
syncCrosshairInputs();
for (const el of [chStyle, chSize, chGap, chThick, chColor]) {
  el.addEventListener('input', () => {
    settings.crosshair = sanitizeCrosshair({
      style: chStyle.value,
      size: Number(chSize.value),
      gap: Number(chGap.value),
      thickness: Number(chThick.value),
      color: chColor.value,
    });
    save();
    applyPhase6Prefs();
  });
}
$('btn-sortie').addEventListener('click', () => {
  startMatch(settings.team, { difficulty: 'easy', humanTeam: settings.team, map: 'basin', teamSize: 4, seed: 42 });
  firstSortie.start();
  lesson = true;
});
applyPhase6Prefs();
renderKeybinds();
const minimap = new Minimap(ui, () => setTacticalOpen(true, 'sector'));
career.onEquip = showCerts;
showCerts();
/** An online match replays plain controls on both machines: spawn picks, calls and callouts are not among them. */
const linked = () => !!room?.active || !!auth?.active;
/** Back to the match for an order that the running match has to carry out. */
function backToMatch(): void {
  setTacticalOpen(false);
  if (state === 'paused') resume();
}
const tactical = new TacticalMap(ui, {
  onClose: () => setTacticalOpen(false),
  onSelectSpawn: (target, dropPos) => {
    if (linked()) return;
    input.setSpawnTarget(target, dropPos);
    const p = me >= 0 ? match.world.players[me] : null;
    if (p) {
      p.spawnTarget = target;
      if (dropPos) p.dropPos = { ...dropPos };
    }
  },
  onCallVehicle: (kind) => {
    if (linked()) return;
    input.queueCallVehicle(kind);
    backToMatch();
  },
  onPing: () => {
    if (linked()) return;
    input.queuePing();
    backToMatch();
  },
  onBeacon: () => {
    if (linked()) return;
    input.queueBeacon();
    backToMatch();
  },
  onQuickChat: (i) => {
    if (linked()) return;
    input.queueQuickChat(i);
    backToMatch();
  },
  onSelectSector: (mapId) => {
    if (!MAPS[mapId]) return;
    if (linked() && !confirm('Leave the online match for this sector?')) return;
    settings.map = mapId;
    save();
    setDefaultMap(mapId);
    setTacticalOpen(false);
    if (state === 'playing' || state === 'paused') startMatch(settings.team, { difficulty: settings.difficulty, humanTeam: settings.team, humanRole: myRole(), humanLoadout: myLoadout(), map: mapId, seed: Math.floor(Math.random() * 1e9) });
    else toMenu();
  },
  onResetCampaign: () => {
    campaign = createCampaign();
    saveCampaign(campaign);
    modeNote();
    drawTactical();
  },
});
input.onQuickChatToggle = (open) => hud.setQuickChatOpen(open);
hud.onQuickChatSelect = (i) => input.queueQuickChat(i);
$('frontier-open').addEventListener('click', () => setTacticalOpen(true, 'frontier'));
function setTacticalOpen(on: boolean, tab?: 'sector' | 'frontier'): void {
  const inMatch = state === 'playing' || state === 'paused' || state === 'watch';
  if (on && inMatch && match.world.over) return;
  if (on === tactical.open && (!tab || tab === tactical.tab)) return;
  tactical.show(on, tab ?? (inMatch ? 'sector' : 'frontier'));
  if (on) {
    drawTactical();
    input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (state === 'playing' && !match.world.over && !devProxy.isOpen && !practiceMenuOpen()) {
    input.enabled = true;
    input.lock();
  }
}
/** This match is the first sortie. */
let lesson = false;
function drawTactical(): void {
  const inMatch = state === 'playing' || state === 'paused' || state === 'watch';
  tactical.update(match.world, me >= 0 ? match.world.players[me] : null, campaign, match.world.map.id, inMatch, linked());
}
// Game controllers (src/client/gamepad.ts): play with a pad, menus included; on phones a pad unlocks playing.
const pad = new Pad(() => (navigator.getGamepads?.() ?? []) as unknown as readonly (PadLike | null)[]);
const padNav = new PadNav();
// Only poll gamepads between frames while at least one controller is connected (avoids idle 125 Hz timer wakeups).
let padTimer: number | null = null;
function syncPadPolling(): void {
  const anyPad = (navigator.getGamepads?.() ?? []).some(Boolean);
  if (anyPad && padTimer === null) padTimer = window.setInterval(() => pad.sample(), 8);
  else if (!anyPad && padTimer !== null) {
    clearInterval(padTimer);
    padTimer = null;
  }
}
window.addEventListener('gamepadconnected', syncPadPolling);
window.addEventListener('gamepaddisconnected', syncPadPolling);
syncPadPolling();
let padWas = false;
const audio = new Audio();
const awake = new ScreenAwake();

// Lightweight dev & overlay shims: real dev panel (src/dev/panel.ts + panel.css) and debug overlays
// (src/dev/overlay.ts) are dynamically imported only when a dev hotkey or URL flag is used.
const clock = newClock();
const freecam = new FreeCam(stage);
let devReal: typeof DevPanelType | null = null;
let overlays: DebugOverlays | null = null;
let devLoading: Promise<void> | null = null;
const devHost: DevHost = {
  get match() {
    return match;
  },
  get state() {
    return state;
  },
  get me() {
    return me;
  },
  get options() {
    return matchOpts;
  },
  get camera() {
    return renderer.camera;
  },
  canvas: stage,
  newMatch(o) {
    if (o.humanTeam >= 0) startMatch(o.humanTeam, o);
    else startWatch(watchView, o);
  },
  panelOpened(open) {
    if (state !== 'playing' || match.world.over || practiceMenuOpen()) return;
    if (open) {
      // Free the mouse for the panel; the match keeps running.
      input.enabled = false;
      if (document.pointerLockElement) document.exitPointerLock();
      return;
    }
    const pitch = input.pitch;
    input.reset(input.yaw); // drop keys held while the panel had them
    input.pitch = pitch;
    input.enabled = true;
    if (input.touchEnabled || input.padActive) return;
    const r = stage.requestPointerLock?.() as unknown as Promise<void> | undefined;
    r?.catch?.(() => {
      if (state === 'playing' && !input.touchEnabled && !input.locked && !input.padActive) setState('paused');
    });
  },
};
const devProxy = {
  get clock() {
    return devReal ? devReal.clock : clock;
  },
  get isOpen() {
    return devReal ? devReal.isOpen : false;
  },
  get freecam() {
    return devReal ? devReal.freecam : freecam;
  },
  setOpen(open: boolean) {
    if (devReal) devReal.setOpen(open);
    else if (open) void ensureDev().then(() => devReal?.setOpen(true));
  },
  setFreecam(on: boolean) {
    if (devReal) devReal.setFreecam(on);
    else if (on) freecam.enable(renderer.camera);
    else freecam.disable();
  },
  frame(dt: number) {
    if (devReal) devReal.frame(dt);
    else if (freecam.on) freecam.update(dt);
  },
};
function ensureDev(): Promise<void> {
  if (devReal && overlays) return Promise.resolve();
  if (devLoading) return devLoading;
  devLoading = Promise.all([import('./dev/panel.ts'), import('./dev/overlay.ts')]).then(([panelMod, ovMod]) => {
    const dp = panelMod.devPanel;
    // Carry over any clock / freecam state set before the panel loaded.
    dp.clock.paused = clock.paused;
    dp.clock.scale = clock.scale;
    dp.clock.acc = clock.acc;
    dp.attach(devHost);
    if (freecam.on && dp.freecam) {
      dp.freecam.enable(renderer.camera);
      dp.freecam.pos = { ...freecam.pos };
      dp.freecam.yaw = freecam.yaw;
      dp.freecam.pitch = freecam.pitch;
      freecam.disable();
    }
    devReal = dp;
    overlays = new ovMod.DebugOverlays(renderer);
  });
  return devLoading;
}
// Only restore saved overlays after explicitly opening the development tools.
if (params.has('dev') || params.has('overlay')) void ensureDev();
window.addEventListener('keydown', (e) => {
  if (devReal) return;
  if (
    e.code === 'F1' ||
    e.code === 'Backquote' ||
    e.code === 'F2' ||
    e.code === 'F3' ||
    e.code === 'F4' ||
    e.code === 'F6' ||
    e.code === 'F7' ||
    e.code === 'F8'
  ) {
    e.preventDefault();
    const code = e.code;
    void ensureDev().then(() => {
      if (code === 'F1' || code === 'Backquote') devReal?.setOpen(true);
      else window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    });
  }
});

let me = -1;
// Watch mode (spectating an all-bot match).
let watchId = 0;
let watchView: 'chase' | 'first' = 'chase';
let director = true;
let directorT = 0;
let deadT = 0;
let overT = 0;
let showBoard = false;
const TOUCH = params.has('touch') || matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
// A touchscreen laptop has both: follow the pointer in use. Until one is, a fine primary pointer means the mouse.
input.touchEnabled = TOUCH && (params.has('touch') || !matchMedia('(pointer: fine)').matches);
if (TOUCH && !params.has('touch')) {
  const follow = (e: PointerEvent) => {
    if (e.type === 'pointermove' && (e.pointerType !== 'mouse' || (!e.movementX && !e.movementY))) return;
    const touch = e.pointerType !== 'mouse';
    if (touch === input.touchEnabled) return;
    input.touchEnabled = touch;
    document.body.classList.toggle('touch', touch);
    if (touch && document.pointerLockElement) document.exitPointerLock();
  };
  window.addEventListener('pointerdown', follow, true);
  window.addEventListener('pointermove', follow, { capture: true, passive: true });
}
// Every menu and HUD button answers a second thumb while the other is still on the stick or the trigger.
stopQuickTapZoom();
delegateTaps(ui);
input.onTouchPause = pause;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing' && !match.world.over && !practiceMenuOpen()) pause();
});
let last = performance.now();
const ownedBuf: boolean[] = [];

function applySettings(): void {
  input.leftHanded = !!settings.leftHanded;
  input.sensitivity = settings.sens;
  input.stickSens = settings.stickSens;
  input.invertY = settings.invertY;
  renderer.fov = vFov(settings.fov);
  renderer.combatMotion = settings.combatMotion;
  audio.setVolume(settings.volume);
  audio.setMusicVolume(settings.musicVolume ?? 0.4);
  awake.enabled = settings.keepAwake;
  if (!useLaunchTier) renderer.setQuality(QUALITIES.includes(settings.graphics) ? settings.graphics : 'high');
  renderer.setMotionBlur(Number(settings.motionBlur) || 0);
  applyPace();
  awake.sync();
}

/** The pace setting is for matches against bots: whoever else plays runs at the standard one. */
function applyPace(online = linked()): void {
  applyPacePreset(!online && settings.pace === 'classicUt' ? 'classicUt' : 'standard');
}

/** Horizontal FOV setting → vertical FOV for the camera (at the current aspect). */
function vFov(h: number): number {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight) || 16 / 9;
  return (2 * Math.atan(Math.tan((h * Math.PI) / 180 / 2) / aspect) * 180) / Math.PI;
}

// Every device is checked for a first picture. iOS also gets its drawing buffer allocated again before the check.
const startup = new FirstPicture({
  canvas: () => renderer.pipeline.renderer.domElement,
  refresh: detectDevice().isIOS ? 'always' : 'if-blank',
  onBlank() {
    // Nothing shows. Build the renderer again, once, unless someone else's match would wait for it.
    if (rebuiltBlank || room?.active) $('picture').hidden = false;
    else {
      rebuiltBlank = true;
      onViewLost('No picture on the screen');
    }
  },
});
let rebuiltBlank = false;
function lookForPicture() {
  $('picture').hidden = true;
  startup.start();
}
function reloadDisplay(safe: boolean) {
  const url = new URL(location.href);
  if (safe) {
    url.searchParams.set('tier', 'phone');
    url.searchParams.set('backend', 'webgl');
  } else {
    url.searchParams.delete('backend');
    url.searchParams.delete('tier');
  }
  if (state === 'watch') url.searchParams.set('watch', '1');
  if (match.world.map.id !== 'range') url.searchParams.set('map', match.world.map.id);
  location.replace(url.href);
}
$('active-display').textContent = 'Renderer · ' + renderer.pipeline.backendName;
$('safe-display').onclick = () => reloadDisplay(true);
$('auto-display').onclick = () => reloadDisplay(false);
$('refresh-picture').onclick = lookForPicture;
$('hide-picture').onclick = () => ($('picture').hidden = true);
$('retry-picture').onclick = () => {
  if (!room?.active || confirm('Leave the online match and reload in compatibility mode?')) reloadDisplay(true);
};
let sized = { w: 0, h: 0 };
function sizeView(w: number, h: number) {
  sized = { w, h };
  renderer.resize(Math.max(1, w), Math.max(1, h));
}
function resize(): void {
  sizeView(window.innerWidth, window.innerHeight);
  renderer.fov = vFov(settings.fov);
}
window.addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);
/** An installed app can start with the wrong height, or turn, and never be told: look now and then. */
let sizeCheck = 0;
function checkSize(now: number): void {
  if (now < sizeCheck || startup.active) return;
  sizeCheck = now + 500;
  if (sized.w !== window.innerWidth || sized.h !== window.innerHeight) resize();
}
// Let go of GPU, Web Audio, sockets, and gamepad polling immediately on unload so repeated navigations don't pile up resources.
window.addEventListener('pagehide', (e) => {
  if (e.persisted) return;
  if (padTimer !== null) {
    clearInterval(padTimer);
    padTimer = null;
  }
  leaveRoom();
  audio.dispose();
  void renderer.release();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state !== 'menu') lookForPicture();
});

/** When the arena behind the menu last changed. */
let menuChanged = 0;
const statusLine = $('view-status');
/** Says why the screen is empty, while it is. The menu covers it. */
function viewStatus(): void {
  const text = state === 'menu' || recovery.gaveUp ? '' : recovery.active ? 'Restoring the picture…' : renderer.busy ? 'Preparing the arena…' : '';
  if (statusLine.hidden === !text) return;
  statusLine.hidden = !text;
  statusLine.lastElementChild!.textContent = text;
}

/**
 * The GPU was lost: the match is untouched (it lives in the page, not in the renderer), so it waits, a new renderer
 * is built on a new canvas, and play goes on from the pause screen. A shared match can't wait and carries on unseen.
 */
export const RECOVERY_KEY = 'tether.gpuRecovered';
const recovery = new RendererRecovery({
  key: RECOVERY_KEY,
  stores: recoveryStores(),
  stop() {
    startup.stop();
    $('picture').hidden = true;
    if (state === 'playing' && !match.world.over && !room?.active) pause();
  },
  keep() {
    save();
    saveFlightPath();
  },
  cover: viewStatus,
  async restore() {
    await releaseGpu(renderer);
    // A loss of the new renderer before it is in place is this recovery failing, not another one.
    let early = '';
    let placed = false;
    const world = match.world;
    renderer = await Renderer.create(
      freshCanvas(),
      world,
      (why) => (placed ? onViewLost(why) : (early = why)),
      { motionBlur: Number(settings.motionBlur) || 0 },
    );
    // The pilot left the match, or the room began another, meanwhile.
    if (match.world !== world) renderer.setWorld(match.world);
    dressView();
    overlays?.attach(renderer);
    practiceMod?.hud.attach(renderer.scene, renderer.camera);
    $('active-display').textContent = 'Renderer · ' + renderer.pipeline.backendName;
    resize();
    applySettings();
    await renderer.prepare();
    if (early || renderer.pipeline.failed) throw new Error(early || renderer.pipeline.failed!);
    placed = true;
    pausedDraw.at = -PAUSED_MS;
    if (state !== 'menu') lookForPicture();
  },
  giveUp(why) {
    viewStatus();
    showRendererLost(document, {
      title: 'The picture stopped',
      text: room?.active
        ? 'The browser shut the game’s graphics down. The online match is still running.'
        : 'The browser shut the game’s graphics down. Your match is paused and your record is saved.',
      why,
      accent: '#ffab4e',
      actions: [
        { label: 'Try again', run: () => void recovery.retry() },
        { label: 'Restart in simple graphics', run: () => reloadDisplay(true) },
      ],
    });
  },
});

/** Leave the shared server, if on one. */
function leaveServer(): void {
  const was = auth;
  auth = undefined;
  was?.close();
  renderer?.clearFilmPresentation();
  $('join-auth').textContent = 'Join shared server';
}

/** `served`: the shared server owns this match, and `player` is this pilot in it. */
function startMatch(team: number, opts?: MatchOptions, served?: { player: number }): void {
  if (!opts?.paired) leaveRoom();
  if (!served && auth) leaveServer();
  firstSortie.stop();
  lesson = false;
  applyPace(!!opts?.paired || !!served);
  if (!opts?.paired && !served && (!opts?.map || !PRACTICE_MAPS[opts.map])) {
    settings.team = team;
    save();
  }
  audio.start();
  match = createMatch(
    opts ?? {
      difficulty: settings.difficulty,
      humanTeam: team,
      humanRole: myRole(),
      humanLoadout: myLoadout(),
      seed: Math.floor(Math.random() * 1e9),
    },
  );
  me = served ? served.player : match.human;
  flightPath = match.world.map.id === 'nightfall' && !opts?.paired ? new GhostTrack() : undefined;
  renderer.setWorld(match.world);
  hud.reset();
  callouts.reset();
  hud.show(true);
  minimap.show(true);
  tactical.show(false);
  input.reset(match.world.players[me].yaw);
  // With the dev panel open the mouse stays free until it closes.
  input.enabled = !devProxy.isOpen;
  devProxy.clock.acc = 0;
  $('round-xp').textContent = '';
  setState('playing');
  syncPractice();
  // Direct links have no mouse gesture for pointer lock. Resume on click.
  const directCourse = opts?.map === 'range' && params.get('drill') === 'course';
  if ((opts?.paired || directCourse) && !input.touchEnabled && !input.padActive) pause();
  else if (!devProxy.isOpen) input.lock();
}

/** The Firing Range: you against training dummies and duel bots (src/sim/practice.ts). */
function startPractice(): void {
  void loadPractice().then(() => {
    startMatch(0, {
      difficulty: settings.difficulty,
      humanTeam: 0,
      map: 'range',
      seed: Math.floor(Math.random() * 1e9),
    });
  });
}

/** Practice HUD and menu follow the current match. */
function syncPractice(): void {
  const pr = practice();
  document.body.classList.toggle('practice', !!pr);
  if (practiceMod) {
    practiceMod.hud.show(!!pr && me >= 0, pr);
    if (!pr && practiceMod.menu.open) practiceMod.menu.setOpen(false);
  }
}

/** Open / close the practice menu (P). Open frees the mouse; the range keeps running. */
function setPracticeMenu(on: boolean): void {
  if (!practiceMod) return;
  if (!practice() || (state !== 'playing' && state !== 'paused')) on = false;
  if (on === practiceMod.menu.open) return;
  practiceMod.menu.setOpen(on);
  if (on) {
    input.enabled = false;
    if (state === 'paused') setState('playing');
    if (document.pointerLockElement) document.exitPointerLock();
    return;
  }
  if (state !== 'playing' || devProxy.isOpen) return;
  const pitch = input.pitch;
  input.reset(input.yaw);
  input.pitch = pitch;
  input.enabled = true;
  if (input.touchEnabled || input.padActive) return;
  const r = stage.requestPointerLock?.() as unknown as Promise<void> | undefined;
  r?.catch?.(() => {
    if (state === 'playing' && !input.touchEnabled && !input.locked && !input.padActive) setState('paused');
  });
}

function enterBootCourse(): void {
  if (bootPracticeMods && !practiceMod) attachPracticeBundle(bootPracticeMods);
  me = match.human;
  hud.reset();
  callouts.reset();
  hud.show(true);
  minimap.show(true);
  tactical.show(false);
  input.reset(match.world.players[me].yaw);
  input.enabled = !devProxy.isOpen;
  devProxy.clock.acc = 0;
  setState('playing');
  syncPractice();
  // Direct links have no mouse gesture for pointer lock or audio. Resume on click.
  if (!input.touchEnabled && !input.padActive) pause();
  else {
    audio.start();
    if (!devProxy.isOpen) input.lock();
  }
}

/** Back into play from the pause menu (closing the dev panel re-locks the mouse). */
function resume(): void {
  audio.start();
  input.enabled = !devProxy.isOpen;
  setState('playing');
  if (devProxy.isOpen) devProxy.setOpen(false);
  else input.lock();
}

/** Pause from the controller (Start): the mouse lock goes too. */
function pause(): void {
  tactical.show(false);
  input.enabled = false;
  if (document.pointerLockElement) document.exitPointerLock();
  setState('paused');
}

function toMenu(): void {
  saveFlightPath();
  leaveRoom();
  leaveServer();
  firstSortie.stop();
  applyPace(false);
  $('relay').hidden = true;
  input.enabled = false;
  if (document.pointerLockElement) document.exitPointerLock();
  match = createMatch({ difficulty: settings.difficulty, humanTeam: -1, seed: Math.floor(Math.random() * 1e9) });
  me = -1;
  renderer.setWorld(match.world);
  renderer.clearFilmPresentation();
  hud.show(false);
  minimap.show(false);
  tactical.show(false);
  setState('menu');
  syncPractice();
  menuChanged = performance.now();
  modeNote();
}

function setState(s: State): void {
  if (state === 'menu' && (s === 'watch' || s === 'playing')) lookForPicture();
  if (s === 'menu') {
    startup.stop();
    $('picture').hidden = true;
  }
  state = s;
  document.body.dataset.screen = s;
  document.body.classList.remove('round-end');
  $('round-actions').classList.add('hidden');
  $('menu').classList.toggle('hidden', s !== 'menu');
  $('pause').classList.toggle('hidden', s !== 'paused');
  $('btn-practice-menu').classList.toggle('hidden', !practice());
  $('spectate').classList.toggle('hidden', s !== 'watch');
  document.body.classList.toggle('in-game', s === 'playing');
  document.body.classList.toggle('watching', s === 'watch');
  // Keep the screen on while a match is running, not on the menu or the pause screen.
  awake.want(s === 'playing' || s === 'watch');
}

/** Spectate the bots. Picks up the match already running behind the menu. */
function startWatch(view: 'chase' | 'first' = watchView, opts?: MatchOptions): void {
  audio.start();
  tactical.show(false);
  firstSortie.stop();
  if (opts || match.world.over || match.human >= 0) {
    match = createMatch(
      opts ?? { difficulty: settings.difficulty, humanTeam: -1, seed: watchRng ? watchRng.int(1e9) : Math.floor(Math.random() * 1e9) },
    );
    renderer.setWorld(match.world);
  }
  me = -1;
  watchView = view;
  director = true;
  directorT = 0;
  overT = 0;
  showBoard = false;
  watchId = pickAction();
  hud.reset();
  callouts.reset();
  hud.show(true);
  setState('watch');
  syncPractice();
  updateSpecBar();
}

/** Auto-director: the frame most likely to be in a fight right now. */
function pickAction(): number {
  const w = match.world;
  const rand = () => (watchRng ? watchRng.next() : Math.random());
  let best = watchId;
  let bestScore = -Infinity;
  for (const p of w.players) {
    if (!p.alive) continue;
    let sc = rand() * 2;
    if (w.time - p.lastFireT < 1.5) sc += 10;
    if (w.time - p.hurtT < 1.5) sc += 5;
    if (p.has[2]) sc += 2;
    sc += p.kills * 0.2;
    sc += w.stats.of(p.id).streak * 0.6; // someone on a spree is worth watching
    if (p.id === watchId) sc -= 4; // prefer a change of scene
    if (sc > bestScore) {
      bestScore = sc;
      best = p.id;
    }
  }
  directorT = 7 + rand() * 5;
  deadT = 0;
  return best;
}

function cycleWatch(dir: number): void {
  const n = match.world.players.length;
  watchId = (watchId + dir + n) % n;
  director = false;
  deadT = 0;
  updateSpecBar();
}

function updateSpecBar(): void {
  const p = match.world.players[watchId];
  if (!p) return;
  const team = p.team === 0 ? 'LOCAL 9' : 'CASSIUS ORE';
  $('spec-name').innerHTML = `<span class="t${p.team}">${p.name}</span> · ${team} · K ${p.kills} D ${p.deaths}`;
  $('spec-auto').classList.toggle('on', director);
  $('spec-view').textContent = watchView === 'chase' ? 'Chase cam' : 'Eyes';
  $('spec-board').classList.toggle('on', showBoard);
}

function stepWatch(dt: number): void {
  const w = match.world;
  if (w.over) {
    overT += dt;
    if (overT > 16) startWatch(); // time to read the debrief
    return;
  }
  const p = w.players[watchId];
  if (!p.alive) {
    // Watch the death for a moment, then move on.
    deadT += dt;
    if (deadT > 2.2) watchId = director ? pickAction() : watchId;
  } else if (director) {
    directorT -= dt;
    if (directorT <= 0 && w.time - p.lastFireT > 3) watchId = pickAction();
  }
}

// Menu wiring.
const teams = [...document.querySelectorAll<HTMLButtonElement>('.team-btn')];
function selectTeam(team: number) {
  settings.team = team;
  for (const b of teams) b.setAttribute('aria-pressed', String(Number(b.dataset.team) === team));
}
selectTeam(settings.team);
teams.forEach(
  (b) =>
    (b.onclick = () => {
      selectTeam(Number(b.dataset.team));
      save();
    }),
);
$('deploy').onclick = () => startMatch(settings.team);
$('deploy').querySelector('span')!.textContent = 'Deploy';
($('deploy') as HTMLButtonElement).disabled = false;
$('replay').onclick = () => startMatch(settings.team);
$('return').onclick = toMenu;
let source: HTMLElement | null = null;
function openPanel(name: 'career' | 'options', button: HTMLElement) {
  source = button;
  $('menu').classList.add('hidden');
  $(name).classList.remove('hidden');
  $(name).scrollTop = 0;
  if (name === 'career') career.draw($('service-record'), MAP_META);
  $(name === 'career' ? 'career-close' : 'settings-close').focus();
}
function closePanel() {
  if (room && !room.active) leaveRoom();
  $('options').classList.add('hidden');
  $('career').classList.add('hidden');
  $('menu').classList.remove('hidden');
  source?.focus();
}
function openQuick() {
  openPanel('options', $('quick-open'));
  ($('quick') as HTMLDetailsElement).open = true;
}
$('quick-open').onclick = openQuick;
$('quick-find').onclick = () => join(true);
  $('join-room').onclick = () => join(false);
$('join-auth').onclick = () => {
  if (auth) {
    leaveServer();
    $('auth-status').textContent = '';
    return;
  }
  const info = $('auth-status');
  audio.start();
  const conn = connectAuthSession({
    url: ($('auth-server') as HTMLInputElement).value.trim(),
    room: ($('auth-room') as HTMLInputElement).value.trim() || 'frontier-1',
    map: match.world.map.id,
    name: 'Pilot',
    role: myRole(),
    loadout: myLoadout(),
    partyCode: ($('auth-party') as HTMLInputElement).value.trim() || undefined,
    status(text) {
      info.textContent = text;
    },
    start(opts, playerId) {
      closePanel();
      startMatch(0, opts, { player: playerId });
      conn.bindWorld(match.world);
    },
    roundStart(opts, playerId) {
      document.getElementById('lobby-vote')?.remove();
      startMatch(0, opts, { player: playerId });
      conn.bindWorld(match.world);
    },
    lobby(msg) {
      const box = $('round-actions');
      let bar = document.getElementById('lobby-vote');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'lobby-vote';
        bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:8px';
        box.appendChild(bar);
      }
      bar.innerHTML = `<span style="width:100%;font-size:11px;letter-spacing:.1em;color:#8ad8ff;text-align:center">NEXT ROUND IN ${msg.secondsLeft}s · VOTE MAP</span>`;
      for (const id of msg.options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `${MAP_META[id]?.name ?? id} (${msg.votes[id] ?? 0})`;
        b.onclick = () => conn.voteMap(id);
        bar.appendChild(b);
      }
    },
    events(evs) {
      authEvents.push(...evs);
    },
    end(reason) {
      if (auth !== conn) return;
      leaveServer();
      if (state !== 'menu') {
        toMenu();
        openPanel('options', $('settings-open'));
      }
      info.textContent = reason;
    },
  });
  auth = conn;
  $('join-auth').textContent = 'Disconnect';
};
function join(find: boolean) {
  if (room) {
    leaveRoom();
    return;
  }
  const quick = find ? online.request() : undefined;
  if (find && !quick) return;
  const info = $(find ? 'quick-status' : 'room-status');
  audio.start();
  const connection = connectTetherRoom({
    quick: quick && {
      key: quick.key,
      receive(profile, issued) {
        quick.receive(profile, issued);
        if (onlineStart === undefined) {
          onlineStart = profile.xp;
          career.setIdentity('cloud', profile.callsign);
          $('round-xp').textContent = 'Saving…';
        } else showCredit(profile.xp - onlineStart);
      },
    },
    url: quick?.url ?? ($('room-server') as HTMLInputElement).value.trim(),
    name: quick ? 'quick' : ($('room-name') as HTMLInputElement).value.trim(),
    map: match.world.map.id,
    status(text) {
      info.textContent = text;
    },
    start(opts) {
      closePanel();
      document.body.classList.add('paired');
      startMatch(opts.humanTeam, opts);
    },
    end(reason) {
      if (room !== connection) return;
      const finished = state !== 'menu' && match.world.over;
      leaveRoom();
      if (finished) {
        if (find) $('round-xp').textContent = 'Check online record';
        return;
      }
      if (state !== 'menu') {
        toMenu();
        if (find) openQuick();
        else openPanel('options', $('settings-open'));
      }
      info.textContent = reason;
    },
  });
  room = connection;
  online.busy(find);
  ($('join-room') as HTMLButtonElement).disabled = find;
  ($('quick-find') as HTMLButtonElement).disabled = !find;
  if (!find) $('join-room').textContent = 'Cancel';
}
$('settings-open').onclick = () => openPanel('options', $('settings-open'));
for (const name of ['btn-log', 'career-open']) $(name).onclick = () => openPanel('career', $(name));
$('career-close').onclick = $('settings-close').onclick = closePanel;
document.body.dataset.screen = 'menu';
const mapSel = $('set-map') as HTMLSelectElement;
for (const id of Object.keys(MAPS)) {
  const o = document.createElement('option');
  o.value = id;
  let label = id;
  const meta = MAP_META[id];
  if (meta) {
    const mode = meta.assault ? ' · Attack/Defend' : meta.relay ? ' · Relay Control' : '';
    label = `${meta.name}${mode}`;
  } else {
    try {
      const m = MAPS[id]();
      const mode = m.assault ? ' · Attack/Defend' : m.relays?.length ? ' · Relay Control' : '';
      label = `${m.name}${mode}`;
    } catch {
      // a broken custom map still gets listed by id
    }
  }
  o.textContent = label;
  mapSel.appendChild(o);
}
for (const [id, direction] of [
  ['prev-map', -1],
  ['next-map', 1],
] as const) {
  $(id).onclick = () => {
    mapSel.selectedIndex = (mapSel.selectedIndex + direction + mapSel.options.length) % mapSel.options.length;
    mapSel.dispatchEvent(new Event('change'));
  };
}
mapSel.value = match.world.map.id in MAPS ? match.world.map.id : DEFAULT_MAP;
mapSel.addEventListener('change', () => {
  settings.map = mapSel.value;
  save();
  setDefaultMap(mapSel.value);
  // Rebuild the match behind the menu on the new map.
  if (state === 'menu') toMenu();
});
// Role for your frame (roles.ts): applies to the next match, or the next re-tether mid-match.
const roleSel = $('set-role') as HTMLSelectElement;
const roleNote = $('role-note');
for (const r of ROLES) {
  const o = document.createElement('option');
  o.value = r.key;
  o.textContent = r.name;
  roleSel.appendChild(o);
}
roleSel.value = ROLES[myRole()].key;
const loadSel = $('set-loadout') as HTMLSelectElement;
const loadLabel = $('loadout-label');
const showRole = () => {
  const r = ROLES[myRole()];
  roleNote.textContent = (myLoadout() && r.alt ? r.alt.blurb : r.blurb).replace(
    'F: ',
    input.touchEnabled ? 'Ability · ' : 'F · ',
  );
  // Loadout picker: only for roles with an alternative.
  loadLabel.style.display = r.alt ? '' : 'none';
  if (r.alt) {
    loadSel.options[0].textContent = r.stdName ?? 'Standard';
    loadSel.options[1].textContent = r.alt.name;
    loadSel.value = String(myLoadout());
  }
};
loadSel.addEventListener('change', () => {
  settings[ROLES[myRole()].key === 'support' ? 'duplex' : 'marksman'] = loadSel.value === '1';
  save();
  showRole();
  if (me >= 0 && match.world.settings.roles) {
    match.world.players[me].nextLoadout = myLoadout();
    auth?.switchRole(match.world.players[me].nextRole, myLoadout());
  }
});
/** While down: the role your next frame re-tethers as (also kept as your menu choice). */
function pickRole(i: number): void {
  if (room?.active) return;
  if (me < 0) return;
  match.world.players[me].nextRole = i;
  settings.role = ROLES[i].key;
  match.world.players[me].nextLoadout = myLoadout();
  auth?.switchRole(i, myLoadout());
  roleSel.value = settings.role;
  save();
  showRole();
}
showRole();
roleSel.addEventListener('change', () => {
  settings.role = roleSel.value;
  save();
  showRole();
  if (me >= 0 && match.world.settings.roles) {
    match.world.players[me].nextRole = myRole();
    match.world.players[me].nextLoadout = myLoadout();
    auth?.switchRole(myRole(), myLoadout());
  }
});
const diff = $('set-diff') as HTMLSelectElement;
const sens = $('set-sens') as HTMLInputElement;
const fov = $('set-fov') as HTMLInputElement;
const combatMotion = $('set-combat-motion') as HTMLInputElement;
combatMotion.value = String(settings.combatMotion);
const vol = $('set-vol') as HTMLInputElement;
const musicVol = $('set-music') as HTMLInputElement;
const left = $('set-left') as HTMLInputElement;
left.checked = !!settings.leftHanded;
$('left-label').classList.toggle('hidden', !TOUCH);
const inv = $('set-invert') as HTMLInputElement;
const stick = $('set-stick') as HTMLInputElement;
const keepAwake = $('set-awake') as HTMLInputElement;
const gfx = $('set-gfx') as HTMLSelectElement;
const pace = $('set-pace') as HTMLSelectElement;
const blur = $('set-blur') as HTMLInputElement;
diff.value = settings.difficulty;
pace.value = settings.pace === 'classicUt' ? 'classicUt' : 'standard';
sens.value = String(settings.sens);
fov.value = String(settings.fov);
vol.value = String(settings.volume);
musicVol.value = String(settings.musicVolume ?? 0.4);
inv.checked = settings.invertY;
stick.value = String(settings.stickSens);
keepAwake.checked = settings.keepAwake;
gfx.value = useLaunchTier
  ? launchTier === 'phone' || launchTier === 'low'
    ? 'low'
    : launchTier === 'medium'
      ? 'medium'
      : 'high'
  : settings.graphics;
blur.value = String(settings.motionBlur);
const showVals = () => {
  $('out-combat-motion').textContent = Math.round(Number(combatMotion.value) * 100) + '%';
  $('out-sens').textContent = Number(sens.value).toFixed(2);
  $('out-fov').textContent = fov.value;
  $('out-stick').textContent = Number(stick.value).toFixed(2);
  $('out-blur').textContent = Number(blur.value) > 0 ? `${Math.round(Number(blur.value) * 100)}%` : 'off';
  blur.disabled = gfx.value !== 'high';
  pace.disabled = !!room?.active;
};
showVals();
const onSet = (event: Event) => {
  settings.difficulty = diff.value as Difficulty;
  settings.pace = pace.value === 'classicUt' ? 'classicUt' : 'standard';
  settings.sens = Number(sens.value);
  settings.fov = Number(fov.value);
  settings.combatMotion = Number(combatMotion.value);
  settings.volume = Number(vol.value);
  settings.musicVolume = Number(musicVol.value);
  settings.leftHanded = left.checked;
  settings.invertY = inv.checked;
  settings.stickSens = Number(stick.value);
  settings.keepAwake = keepAwake.checked;
  if (event.target === gfx) {
    useLaunchTier = false;
    settings.graphics = gfx.value as Quality;
  }
  settings.motionBlur = Number(blur.value);
  showVals();
  applySettings();
  save();
};
for (const el of [diff, pace, sens, fov, vol, musicVol, inv, stick, keepAwake, gfx, blur, left, combatMotion])
  el.addEventListener('input', onSet);
$('btn-resume').addEventListener('click', () => {
  audio.uiClick();
  resume();
});
$('btn-quit').addEventListener('click', () => {
  audio.uiClick();
  toMenu();
});
$('btn-watch').addEventListener('click', () => {
  audio.uiDeploy();
  startWatch();
});
$('btn-range').addEventListener('click', () => {
  audio.uiDeploy();
  startPractice();
});
$('btn-practice-menu').addEventListener('click', () => setPracticeMenu(true));
$('spec-prev').addEventListener('click', () => cycleWatch(-1));
$('spec-next').addEventListener('click', () => cycleWatch(1));
$('spec-auto').addEventListener('click', () => {
  director = !director;
  if (director) watchId = pickAction();
  updateSpecBar();
});
$('spec-view').addEventListener('click', () => {
  watchView = watchView === 'chase' ? 'first' : 'chase';
  updateSpecBar();
});
$('spec-board').addEventListener('click', () => {
  showBoard = !showBoard;
  updateSpecBar();
});
$('spec-exit').addEventListener('click', toMenu);
$('build').textContent = `v${__VERSION__} · ${__BUILD__}`;
// What's new (CHANGELOG.md): lazy-loaded on click so the markdown isn't bundled in the main chunk.
const changesBtn = $('btn-changes');
changesBtn.classList.toggle('new', hasUnseenChanges(__VERSION__));
changesBtn.addEventListener('click', () => {
  markChangesSeen(__VERSION__);
  changesBtn.classList.remove('new');
  $('menu').classList.add('hidden');
  $('options').classList.add('hidden');
  $('changelog').classList.remove('hidden');
  void import('./client/changelog.ts').then((m) => m.renderChangelog($('changelog-body'), __VERSION__));
});
bindInstall();
$('btn-changes-close').addEventListener('click', () => {
  $('changelog').classList.add('hidden');
  if (state === 'menu') {
    $('options').classList.remove('hidden');
    changesBtn.focus();
  }
});

document.addEventListener('pointerlockchange', () => {
  if (
    state === 'playing' &&
    !input.touchEnabled &&
    !input.locked &&
    !match.world.over &&
    !devProxy.isOpen &&
    !practiceMenuOpen() &&
    !tactical.open
  )
    setState('paused');
});
stage.addEventListener('click', () => {
  if (
    state === 'playing' &&
    !input.touchEnabled &&
    !input.locked &&
    !match.world.over &&
    !devProxy.isOpen &&
    !practiceMenuOpen() &&
    !tactical.open
  )
    input.lock();
});
/** Typing in a field, or picking from a list by its first letter. */
const typing = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select');
window.addEventListener('keydown', (e) => {
  if (e.code === sanitizeKeybinds(settings.keybinds).tacticalMap && !e.repeat && !devProxy.isOpen && !typing(e)) {
    setTacticalOpen(!tactical.open, state === 'menu' ? 'frontier' : undefined);
    return;
  }
  if (tactical.open && e.code === 'Escape') {
    setTacticalOpen(false);
    return;
  }
  if (state === 'menu' && e.code === 'Escape') {
    if (!$('changelog').classList.contains('hidden')) $('btn-changes-close').click();
    else if ($('menu').classList.contains('hidden')) closePanel();
    return;
  }
  if (state === 'watch') {
    if (e.code === 'ArrowLeft') cycleWatch(-1);
    else if (e.code === 'ArrowRight') cycleWatch(1);
    else if (e.code === 'KeyV') $('spec-view').click();
    else if (e.code === 'KeyA') $('spec-auto').click();
    else if (e.code === 'Tab') {
      e.preventDefault();
      $('spec-board').click();
    } else if (e.code === 'Escape') toMenu();
    return;
  }
  if (practice() && (state === 'playing' || state === 'paused') && !devProxy.isOpen) {
    if (e.code === 'KeyP' && !e.repeat) {
      setPracticeMenu(!practiceMenuOpen());
      return;
    }
    if (e.code === 'Escape' && practiceMenuOpen()) {
      setPracticeMenu(false);
      return;
    }
  }
  if (state === 'playing' && !match.world.over && input.touchEnabled && e.code === 'Escape' && !devProxy.isOpen) {
    pause();
    return;
  }
  if (state === 'playing' && match.world.over) {
    if (e.code === 'Enter') {
      if (auth?.active) return; // stay in lobby to vote next map
      if (room?.active) toMenu();
      else startMatch(settings.team);
    } else if (e.code === 'Escape') toMenu();
  } else if (state === 'paused' && e.code === 'Enter') resume();
});

// Keyboard or mouse use switches the hints back from controller buttons.
addEventListener('keydown', () => (input.padActive = false), true);
addEventListener('mousedown', () => (input.padActive = false), true);

/** The menu screen on top, if any (a controller drives it with PadNav). */
function padLayer(): HTMLElement | null {
  if (!$('changelog').classList.contains('hidden')) return $('changelog');
  if (tactical.open) return tactical.root;
  if (practiceMod?.menu.open) return practiceMod.menu.root;
  if (state === 'paused') return $('pause');
  if (state === 'menu')
    return ['options', 'career', 'menu'].map($).find((e) => !e.classList.contains('hidden')) ?? null;
  return null;
}

/**
 * Controller, once per frame: menus, pause (Start), back (B), watch mode and the
 * end of a match. Play itself is InputState.padFrame.
 */
function padFrame(dt: number): void {
  const on = pad.poll();
  if (on !== padWas) {
    padWas = on;
    document.body.classList.toggle('pad', on);
    syncPadPolling();
    if (!on) input.padActive = false;
  }
  if (on && pad.active()) input.padActive = true;
  const padActive = on && input.padActive;
  if (hud.pad !== padActive) {
    hud.pad = padActive;
    syncMapKey();
    document.body.classList.toggle('pad-active', padActive);
  }
  if (!on || devProxy.isOpen) {
    padNav.clear();
    return;
  }
  const mine = state === 'playing' && me >= 0 ? match.world.players[me] : null;
  input.downed = !!mine && !mine.alive && !!match.world.settings.roles;
  const layer = padLayer();
  const before = `${state}|${layer?.id}`;
  if (layer) {
    padNav.frame(pad, layer, dt);
    const back = pad.pressed(BTN.B);
    if (layer.id === 'options' || layer.id === 'career') {
      if (back) closePanel();
    } else if (layer === tactical.root) {
      if (back || pad.pressed(BTN.Start)) setTacticalOpen(false);
    } else if (layer.id === 'changelog') {
      if (back) $('btn-changes-close').click();
    } else if (practiceMod && layer === practiceMod.menu.root) {
      if (back || pad.pressed(BTN.Back) || pad.pressed(BTN.Start)) setPracticeMenu(false);
    } else if (state === 'paused' && (back || pad.pressed(BTN.Start))) resume();
  } else {
    padNav.clear();
    if (state === 'watch') {
      if (pad.pressed(BTN.Left) || pad.pressed(BTN.LB)) cycleWatch(-1);
      if (pad.pressed(BTN.Right) || pad.pressed(BTN.RB)) cycleWatch(1);
      if (pad.pressed(BTN.A)) $('spec-auto').click();
      if (pad.pressed(BTN.Y)) $('spec-view').click();
      if (pad.pressed(BTN.Back)) $('spec-board').click();
      if (pad.pressed(BTN.B) || pad.pressed(BTN.Start)) toMenu();
    } else if (state === 'playing') {
      if (match.world.over) {
        if (pad.pressed(BTN.A) || pad.pressed(BTN.Start)) {
          if (auth?.active) return; // stay in post-match lobby to vote
          if (room?.active) toMenu();
          else startMatch(settings.team);
        } else if (pad.pressed(BTN.B)) toMenu();
      } else if (pad.pressed(BTN.Start)) pause();
      else if (practice() && pad.pressed(BTN.Back)) setPracticeMenu(true);
      // Down in a match with roles: D-pad ← → choose the next frame's role.
      const p = me >= 0 ? match.world.players[me] : null;
      if (input.downed && p) {
        const n = ROLES.length;
        if (pad.pressed(BTN.Left)) pickRole((p.nextRole - 1 + n) % n);
        if (pad.pressed(BTN.Right)) pickRole((p.nextRole + 1) % n);
      }
    }
  }
  // A press that changed screens shouldn't also act on the next one (A to deploy isn't a jump).
  if (`${state}|${padLayer()?.id}` !== before) pad.swallow();
}

$('btn-tactical').onclick = () => setTacticalOpen(true, 'sector');
/** The small map names its key, where there is one to press. */
function syncMapKey(): void {
  minimap.setKey(hud.pad || input.touchEnabled ? '' : prettyKey(sanitizeKeybinds(settings.keybinds).tacticalMap));
}
hud.touch = input.touchEnabled;
syncMapKey();
// The shared server is still being built: its panel is for those who start one themselves.
$('auth-net').hidden = !(params.has('server') || params.has('dev'));

// Touch and controller input are both available on phones.
document.body.classList.toggle('touch', input.touchEnabled);
if (autoplay) startWatch('first');
// ?watch: straight into watch mode (the map designer's "Watch bots").
else if (params.has('watch')) startWatch();
else if (bootTarget.mode === 'course') enterBootCourse();
else if (params.get('online') === '1') openQuick();

// Resize before applySettings so Post allocates its render targets once at the actual viewport size.
resize();
applySettings();
/** The last owed room tick hadn't arrived: hold the newest state rather than replay the step before it. */
let stalled = false;
/** A paused solo match is a still: redraw it ten times a second (settings, resize), not every frame. */
const PAUSED_MS = 100;
let pausedDraw = { at: -PAUSED_MS, w: 0, h: 0 };
function pausedStill(now: number): boolean {
  if (state !== 'paused' || room?.active || devProxy.isOpen || roadmapCapture) {
    pausedDraw.at = -PAUSED_MS;
    return false;
  }
  if (now - pausedDraw.at < PAUSED_MS && pausedDraw.w === innerWidth && pausedDraw.h === innerHeight) return true;
  pausedDraw = { at: now, w: innerWidth, h: innerHeight };
  return false;
}
function frame(now: number): void {
  const frameMs = Math.max(0, now - last);
  const dt = Math.min(0.1, frameMs / 1000);
  last = now;
  roadmapCapture?.recordFrame(frameMs);
  viewStatus();
  if (recovery.active && !room?.active) {
    // No renderer: the match stands still until there is one.
    padFrame(dt);
    audio.setTension(0);
    audio.setEngines(match.world, -1, false);
    requestAnimationFrame(frame);
    return;
  }
  // The opaque briefing uses a static backdrop. Keep controller navigation live without
  // simulating an unseen match or submitting scene draws while the pilot sets up.
  if (state === 'menu' && !devProxy.isOpen) {
    padFrame(dt);
    // Behind it, get the arena ready, once the pilot stops leafing through the maps.
    if (renderer.needsPrepare && now - menuChanged > 400) void renderer.prepare();
    if (tactical.open) drawTactical();
    requestAnimationFrame(frame);
    return;
  }
  if (renderer.needsPrepare) void renderer.prepare();
  if (renderer.busy && !room?.active) {
    padFrame(dt);
    requestAnimationFrame(frame);
    return;
  }
  checkSize(now);
  startup.beforeFrame(window.innerWidth, window.innerHeight, sizeView);
  const clk = devProxy.clock;
  overlays?.begin(now);
  devProxy.frame(dt);
  padFrame(dt);
  input.padFrame(pad, dt, state === 'playing' && !match.world.over);
  // Game time this frame (dev time scale / sim pause): drives the sim and the effects.
  const gdt = clk.paused ? 0 : dt * clk.scale;
  const free = devProxy.freecam?.on ? devProxy.freecam : null;
  const world = match.world;
  if (state === 'watch') stepWatch(gdt);
  // Who we're following: the human, a bot being watched, or nobody (orbit camera).
  const viewId = me >= 0 ? me : state === 'watch' ? watchId : -1;
  // Vehicles: E / pad X get on or off only with a free one in reach or while riding (else alt-fire / reload).
  const mine = state === 'playing' && me >= 0 ? world.players[me] : null;
  input.canUse = !!mine && mine.alive && (mine.vehicle >= 0 || world.vehicleInReach(mine) !== null);
  input.canRepair = !!mine && !linked() && world.repairTarget(mine) !== null;
  hud.touch = input.touchEnabled && !hud.pad;
  hud.linked = linked();
  const rig = mine && mine.vehicle >= 0 && mine.seat === 0 ? world.vehicleById(mine.vehicle) : null;
  input.touchFrame(
    state === 'playing' && !world.over && !free && !tactical.open,
    mine,
    !!world.settings.roles && !room?.active,
    pad.present && input.padActive,
    rig?.kind === 'apc',
    { gun: !!rig && !!VEHICLES[rig.kind].driverGun, flies: !!rig && !!VEHICLES[rig.kind].airborne },
  );
  // Through whose eyes (first person: viewmodel, own frame hidden).
  const eyesId = free ? -1 : me >= 0 ? me : state === 'watch' && watchView === 'first' ? watchId : -1;
  if (free && me >= 0) {
    // Free camera: your frame stands still, looking where it was.
    input.yaw = world.players[me].yaw;
    input.pitch = world.players[me].pitch;
  }

  if (state !== 'paused' || room?.active) {
    const n = stepsFor(clk, dt);
    for (let i = 0; i < n; i++) {
      let inp: Input | undefined;
      if (me >= 0) {
        const p = world.players[me];
        input.currentWeapon = p.weapon;
        ownedBuf.length = p.has.length;
        for (let wi = 0; wi < p.has.length; wi++) ownedBuf[wi] = world.usable(p, wi);
        input.owned = ownedBuf;
        inp = free || state === 'paused' ? idleInput(p.yaw, p.pitch) : input.sample();
        // Down: 1-4 pick the role for the next frame (roles.ts).
        if (!p.alive && world.settings.roles && inp.weapon >= 0 && inp.weapon < ROLES.length) pickRole(inp.weapon);
      }
      const simT0 = overlays || roadmapCapture ? performance.now() : 0;
      if (auth?.active && inp) {
        auth.sendTick(inp, TICK);
        auth.interpolate();
        world.events = authEvents;
        authEvents = [];
        stalled = false;
      } else if (room?.active && inp) {
        stalled = !room.step(match, inp);
        if (stalled) continue;
      } else {
        stalled = false;
        withArena(() => match.step(inp));
      }
      if (overlays || roadmapCapture) {
        const simMs = performance.now() - simT0;
        overlays?.simTick(simMs);
        roadmapCapture?.recordSim(simMs);
      }
      if (flightPath && me >= 0) {
        const p = world.players[me];
        if (p.alive) flightPath.record(world.time, p.pos.x, p.pos.z, p.yaw + Math.PI);
      }
      const ev = world.events;
      for (const e of ev) if (e.type === 'spawn' && e.p === me) input.reset(world.players[me].yaw);
      const pr = practice();
      if (pr && me >= 0 && practiceMod) {
        practiceMod.hud.consume(ev, pr.pevents, pr, me);
        for (const pe of pr.pevents) {
          if (pe.what === 'checkpoint' || pe.what === 'start') audio.chime(false, 0.12);
          else if (pe.what === 'finish') {
            audio.chime(pe.time < pe.best, 0.2);
            if (practiceMod.prefs.courseBest === null || pe.time < practiceMod.prefs.courseBest) {
              practiceMod.prefs.courseBest = pe.time;
              practiceMod.savePrefs(practiceMod.prefs);
            }
          }
        }
      }
      renderer.consume(ev, eyesId);
      overlays?.consume(ev, world);
      hud.consume(ev, world, viewId);
      callouts.consume(ev, world, viewId, eyesId >= 0 && eyesId === viewId);
      audio.consume(ev, world, viewId);
      if (firstSortie.active && me >= 0) {
        firstSortie.step(ev, world.players[me], tactical.open, sanitizeKeybinds(settings.keybinds), hud.pad ? 'pad' : input.touchEnabled ? 'touch' : 'keys');
      }
      if (world.over && me >= 0 && document.pointerLockElement) document.exitPointerLock();
    }
  }

  if (world.over && room?.active && state === 'paused') setState('playing');
  if (world.over && me >= 0 && state === 'playing' && !document.body.classList.contains('round-end')) {
    document.body.classList.add('round-end');
    $('replay').textContent = room?.active ? 'Play solo' : 'Rematch';
    saveFlightPath();
    tactical.show(false);
    // The shared server's match runs over there: what this page knows of it is not a record.
    if (!auth?.active) {
      const award = career.record(world, me);
      if (onlineStart === undefined) $('round-xp').textContent = award ? '+' + award.xp + ' XP' : '';
      // The war is fought against the bots, at the front. The first sortie is a lesson, on whatever map it is.
      if (!room?.active && !practice() && !lesson && (world.winner === 0 || world.winner === 1)) {
        const res = recordSectorResult(campaign, world.map.id, world.winner, world.settings.seed);
        campaign = res.state;
        saveCampaign(campaign);
        modeNote();
      }
    }
    $('round-actions').classList.remove('hidden');
    input.enabled = false;
  }

  let view: ViewSpec;
  if (free) view = { mode: 'free', id: -1, yaw: free.yaw, pitch: free.pitch, pos: free.pos };
  else if (me >= 0) view = { mode: 'first', id: me, yaw: input.yaw, pitch: input.pitch };
  else if (state === 'watch') {
    const p = world.players[viewId];
    view = { mode: watchView, id: viewId, yaw: p.yaw, pitch: p.pitch };
  } else view = { mode: 'orbit', id: -1, yaw: 0, pitch: 0 };
  overlays?.draw(match, clk.acc / TICK, viewId, dt);
  const relay = world.relay,
    beacon = $('relay');
  beacon.hidden = !relay;
  if (relay) {
    const p = world.players[me >= 0 ? me : viewId];
    const dist = p ? Math.round(Math.hypot(p.pos.x - relay.x, p.pos.z - relay.z)) : 0;
    const status =
      relay.owner === -2
        ? 'Contested'
        : relay.owner === -1
          ? 'Capture'
          : relay.owner === 0
            ? 'Local 9'
            : 'Cassius';
    const bearing = p ? p.yaw - Math.atan2(p.pos.x - relay.x, p.pos.z - relay.z) : 0;
    const arrow = dist > 7 ? '↑↗→↘↓↙←↖'[((Math.round((4 * bearing) / Math.PI) % 8) + 8) % 8] + ' ' : '';
    const label =
      arrow +
      'ABC'[relay.index] +
      ' · ' +
      status +
      (dist > 7 ? ' ' + dist + 'm' : '') +
      ' / ' +
      relay.remaining +
      's';
    if (beacon.textContent !== label) beacon.textContent = label;
  }
  if (stormFront) renderer.setBayWeather(stormFront.advance(state === 'paused' ? 0 : gdt));
  const renderT0 = roadmapCapture ? performance.now() : 0;
  // Once the match is over (or a room tick is late) nothing moves on from the last step.
  if (!recovery.active && !renderer.busy && !pausedStill(now)) {
    try {
      renderer.render(stalled || world.over ? 1 : clk.acc / TICK, view, gdt);
      startup.afterFrame(now);
    } catch (error) {
      // A frame that breaks the renderer has already told it (`onViewLost`). Anything else is a bug: let it be seen.
      if (!renderer.pipeline.failed) throw error;
      console.error(error);
    }
  }
  if (roadmapCapture) {
    roadmapCapture.recordRender(performance.now() - renderT0);
    roadmapCapture.captureDrawStats(renderer);
    roadmapCapture.tickHud(dt);
  }
  input.aimScale = renderer.aimScale;
  overlays?.end(renderer.camera, match, dt);
  const cam = renderer.camera;
  audio.setListener(cam.position.x, cam.position.y, cam.position.z, cam.rotation.y, cam.rotation.x);
  const active = state === 'playing' || state === 'watch';
  if (state !== 'menu') {
    const vp = viewId >= 0 ? world.players[viewId] : null;
    hud.update(
      world,
      vp,
      gdt,
      input.board || (state === 'watch' && showBoard),
    );
    if (tetherFeel.flags.any && vp) {
      tetherFeel.updateHud(hud.root, vp.health / 100, (vp.shield + vp.armour) / 100, vp.alive);
    }
    hud.root.classList.toggle('chase', state === 'watch' && watchView === 'chase');
    callouts.update(world, viewId, gdt);
    const showMm = (state === 'playing' || state === 'watch') && !world.over && !tactical.open;
    minimap.show(showMm);
    if (showMm) minimap.update(world, vp, input.touchActive);
    const pr = practice();
    if (pr && me >= 0 && practiceMod) {
      practiceMod.hud.update(pr, input.yaw, input.pitch, gdt);
      practiceMod.menu.update(dt);
    }
  } else {
    minimap.show(false);
  }
  if (tactical.open) {
    drawTactical();
  }
  const tens = active ? tension(world) : 0;
  audio.setTension(tens);
  audio.setAmbience(world, active);
  audio.stepFootsteps(world, viewId, active ? gdt : 0);
  const viewPlayer = active && viewId >= 0 ? world.players[viewId] : null;
  audio.updateRailCharge(viewPlayer && viewPlayer.alive && viewPlayer.vehicle < 0 && viewPlayer.weapon === 6 ? viewPlayer.railCharge : 0);
  audio.updateMusic(world.time, active, tens, !!world.map.look?.darkScore);
  audio.setEngines(world, viewId, active);
  if (state === 'watch' && Math.floor(now / 500) !== Math.floor((now - dt * 1000) / 500)) updateSpecBar();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
onViewLost = (why) => void recovery.lost(why);
if (renderer.pipeline.failed) onViewLost(renderer.pipeline.failed);

// For tools/shot.mjs and debugging in the console.
(window as unknown as { __tether: unknown }).__tether = {
  get room() {
    return room?.report();
  },
  get auth() {
    return auth?.stats();
  },
  get match() {
    return match;
  },
  get builtMaps() {
    return getBuiltMaps();
  },
  get renderer() {
    return renderer;
  },
  get next() {
    return renderer.nextStatus;
  },
  recovery,
  input,
  dev: devProxy,
  tuning: { getValue, setValue, diffTuning },
  ...(roadmapCapture ? { roadmapCapture } : {}),
  ...(bayWeather
    ? {
        bayWeather: {
          enabled: bayWeather.enabled,
          front: Boolean(stormFront),
          requested: {
            hour: bayWeather.hour,
            rain: bayWeather.rain,
            wetness: bayWeather.wetness,
            mode: bayWeather.mode,
          },
          get elapsed() {
            return stormFront ? stormFront.elapsed : 0;
          },
          get phase() {
            return stormFront ? stormFront.current.phase : 0;
          },
          get mode() {
            return stormFront ? stormFront.current.mode : bayWeather.mode;
          },
          get hour() {
            return renderer.sky.hour;
          },
          get rain() {
            return renderer.sky.rain;
          },
          get wetness() {
            return stormFront ? stormFront.current.wetness : bayWeather.wetness;
          },
          get precipitation() {
            return renderer.precipitationCount;
          },
          get cloudCoverage() {
            return renderer.sky.cloudCoverage;
          },
          get sunIntensity() {
            return renderer.sky.sunIntensity;
          },
          get hemiIntensity() {
            return renderer.sky.hemiIntensity;
          },
          get shadowIntensity() {
            return renderer.sky.sun.shadow.intensity;
          },
        },
      }
    : {}),
};
