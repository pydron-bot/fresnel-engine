/**
 * Every Curbside screen without the game behind it: the page's own markup and the game's own interface classes, fed
 * made-up numbers. `scripts/curbside-screens.mjs` walks through them at each screen size. Open it by hand from the
 * dev server and call `screens.show('hud-busy')`.
 */
import page from '../../examples/curbside-city/index.html?raw';
import * as THREE from 'three';
import { AreaCardWidget, MenuNav, ScoreHudWidget, SettingsSheet, StampBanner, WantedHudWidget, blockBrowserGestures, createTouchTuning, emptyControlSource, invalidateSafeInsets, onTap, type NavCommand } from '../../src/index';
import { ParityModalController, type CurbsideSettings } from '../../examples/curbside-city/parityUi';
import { ALL_PERKS, SHOP_ITEMS, generateExportList, type PerkId } from '../../examples/curbside-city/economy';
import { mountCurbsidePad } from '../../examples/curbside-city/controls/curbsidePad';
import { CURBSIDE_BINDINGS } from '../../examples/curbside-city/controls/curbsideInput';
import { ICONS } from '../../examples/curbside-city/controls/icons';
import { CURBSIDE_MAPS, type CurbsideMapId } from '../../examples/curbside-city/livingCity';
import { CATALOGUE } from '../../examples/curbside-city/events/catalogue';
import { createCurbsideLoader } from '../../examples/curbside-city/loader';
import { nightBrief } from '../../examples/curbside-city/nightBrief';
import { NightCircuit } from '../../examples/curbside-city/nightCircuit';
import { PictureQuality } from '../../examples/curbside-city/pictureQuality';
import { ObserveSandbox } from '../../examples/curbside-city/observeSandbox';
import '../../examples/curbside-city/ui/hud.css';
import * as ui from '../../examples/curbside-city/ui/index';

const parsed = new DOMParser().parseFromString(page.replaceAll('%VITE_APP_VERSION%', '9.0.0'), 'text/html');
document.head.append(...parsed.head.querySelectorAll('style'));
document.body.append(...[...parsed.body.children].filter((el) => el.tagName !== 'SCRIPT'));

const params = new URLSearchParams(location.search);
const device = (params.get('device') ?? 'touch') as ui.InputDevice;
const map = params.get('map') ?? 'city';
document.body.dataset.device = device;
document.body.dataset.scene = 'title';
if (params.get('hand') === 'left') document.body.dataset.hand = 'left';
for (const key of ['text', 'markers', 'subtitles', 'motion']) {
  const v = params.get(key);
  if (v) document.documentElement.dataset[key] = v;
}

const data = await (await fetch(`/examples/public/assets/curbside/maps/${map}.json`)).json();
const index = new Map<string, number>(data.roads.nodes.map((n: { id: string }, i: number) => [n.id, i]));
const streets: ui.TownMapStreets = {
  nodes: data.roads.nodes,
  edges: data.roads.edges.map((e: { a: string; b: string; width: number }) => ({ from: index.get(e.a)!, to: index.get(e.b)!, width: e.width })),
};
const at = data.places.spawn as { x: number; z: number };

const byId = (id: string): HTMLElement => document.getElementById(id)!;
const settings: CurbsideSettings = { sound: true, musicVol: 0.5, sfxVol: 0.9, dayCycle: true, crtFilter: false, cameraStyle: 'chase', touchSteering: 'point', leftHanded: false };
const nav: NavCommand[] = [];
let paused = false;
let reason: ui.PauseReason = 'paused';

// --- The driving display
const scoreHud = new ScoreHudWidget(ui.hudSlot('score'));
const wanted = new WantedHudWidget(ui.hudSlot('mid'));
const area = new AreaCardWidget(ui.hudSlot('nav'));
const stamp = new StampBanner(ui.hudSlot('obj'));
const progress = new ui.CurbsideProgressHud(document.body, scoreHud.root, {}, { objective: ui.hudSlot('obj'), prompt: ui.hudSlot('msg') });
const hud = new ui.CurbsideHud(scoreHud.root);
const pause = document.createElement('button');
pause.className = 'hud-pause';
pause.setAttribute('aria-label', 'Pause');
pause.innerHTML = ICONS.pause;
byId('topbar').append(pause);
byId('map-btn').insertAdjacentHTML('afterbegin', ICONS.map ?? '');
/** Which of the game's own buttons were tapped. */
const taps: string[] = [];
for (const b of byId('topbar').querySelectorAll('button')) onTap(b, () => taps.push(b.id || b.className), { hud: true });
/** The menus' controls that were used, by finger, key or pad. */
const activated: string[] = [];
MenuNav.feedback = (event) => { if (event === 'activate') activated.push(event); };
const radio = document.createElement('div');
radio.id = 'radio';
radio.hidden = true;
radio.innerHTML = '<div class="radio-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="radio-text"><small>Now playing · tap to tune</small><b>Nightdrive FM</b><span class="radio-song">Chrome Halo · Sodium Lights</span></div>';
ui.hudSlot('obj').append(radio);
const out = emptyControlSource(CURBSIDE_BINDINGS.holds, CURBSIDE_BINDINGS.presses);
const pad = mountCurbsidePad({ root: document.body, out, tuning: createTouchTuning('screens'), walkSpeed: 4.2, runSpeed: 7.4, leftHanded: params.get('hand') === 'left', steering: 'point' });
blockBrowserGestures([pad.layer]);
const radar = document.createElement('canvas');
radar.width = radar.height = 400;
byId('radar-wrap').append(radar);

// --- Menus
const picture = new PictureQuality({ search: '', home: 'high', pixels: () => innerWidth * innerHeight, storage: null });
const sections = ui.settingsSections({
  settings,
  apply: (patch) => Object.assign(settings, patch),
  vibration: () => true,
  setVibration: () => {},
  handling: () => 'balanced',
  quality: () => picture.choice,
  setQuality: (choice) => picture.choose(choice),
  qualityLine: () => picture.line('high'),
  batterySaver: () => false,
  setBatterySaver: () => {},
  testSound: () => {},
  practice: () => {},
  replayOpening: () => {},
  copyReport: async () => 'Copied',
  shareSession: async () => 'Saved',
  version: '9.0.0',
  openVersions: () => {},
});
const sheet = new SettingsSheet(document.body, { title: 'Settings', sections, onClose: () => front.closePanel(sheet) });
const status = (id: string): ui.PlaceStatus => {
  const open = Object.hasOwn(CURBSIDE_MAPS, id);
  const seen = ['city', 'lowkey', 'sterling'].includes(id);
  return { open, hour: open ? CURBSIDE_MAPS[id as CurbsideMapId].defaultHour : 12, weather: id === 'northridge' ? 'snow' : id === 'lowkey' ? 'rain' : 'clear', visited: seen, progress: { jobs: seen ? 2 : 0, packages: seen ? 4 : 0, races: seen ? 1 : 0 } };
};
const front = new ui.FrontDoor(
  document.body,
  byId('paused'),
  { lastDevice: device, consumePause: () => 0, consumeNav: () => nav.shift() ?? null },
  {
    startGame: () => { document.body.dataset.scene = 'play'; },
    enterTitle: () => { document.body.dataset.scene = 'title'; },
    restart: () => {},
    setPaused: (next, why = 'paused') => {
      paused = next;
      reason = why;
      if (next) front.showPause(why);
      else front.hidePause();
    },
    isPaused: () => paused,
    pauseReason: () => reason,
    applyUpdate: () => {},
  },
  {
    version: '9.0.0',
    buildId: 'v9.0.0 · build 1a2b3c4',
    getCharacter: () => 'male',
    setCharacter: () => {},
    getTouchSettings: () => ({ leftHanded: false, steering: 'directional' }),
    settingsSheet: sheet,
    world: { here: map, status, onGo: () => {} },
    loadReleases: () => [
      { version: '9.0.0', date: '2026-07-20', title: 'Seven places, one road between them', notes: ['Drive from the city to the mountains without a loading screen.', 'A new interface.'] },
      { version: '8.23.0', date: '2026-06-28', title: 'After Hours', notes: ['Three night drives in every place.'] },
    ],
  },
);
front.pause.where = () => 'Neon Row · 9:48 pm · $12,480';
front.pause.addButton('World map', 'globe', () => front.openWorldMap());
for (const [label, icon] of [['Progress', 'medal'], ['Shop', 'bag'], ['Story & Modes', 'book'], ['Observe', 'eye']] as const) front.pause.addButton(label, icon, () => {});
front.title.addStandardEntries({ onMyMaps: () => {}, onObserve: { sub: 'Watch the city go by', activate: () => {}, shown: () => true } });
front.title.addMode({ id: 'afterhours', label: 'After Hours', icon: 'moon', sub: 'Three night drives', onSelect: () => {} });
front.title.addMode({ id: 'chaos', label: 'Chaos Run', icon: 'flame', sub: 'Two minutes, all points', onSelect: () => {} });

const markers: ui.Marker[] = [
  { kind: 'police', x: data.places.police.x, z: data.places.police.z },
  ...(data.places.hospital ? [{ kind: 'hospital' as const, x: data.places.hospital.x, z: data.places.hospital.z }] : []),
  ...(data.places.sprays ?? []).map((p: { x: number; z: number }) => ({ kind: 'spray' as const, x: p.x, z: p.z })),
  ...(data.content?.payphones ?? []).slice(0, 6).map((p: { x: number; z: number }) => ({ kind: 'phone' as const, x: p.x, z: p.z })),
  { kind: 'race', x: at.x + 240, z: at.z - 130, name: 'Harbour Sprint' },
  { kind: 'package', x: at.x - 160, z: at.z + 90 },
];
const xs = streets.nodes.map((n) => n.x), zs = streets.nodes.map((n) => n.z);
/** As the game does, so a screen that measures itself follows a new size. */
const everyFrame = (draw: () => void): void => {
  draw();
  requestAnimationFrame(() => everyFrame(draw));
};

/** Where the player is, and what was last picked on the map. */
let here = at;
let picked: { x: number; z: number } | null = null;
const town = new ui.TownMap(document.body, {
  name: ui.atlasPlace(map)!.name, streets, areas: data.areas, surfaces: data.surfaces, lots: data.lots,
  bounds: { minX: Math.min(...xs) - 60, maxX: Math.max(...xs) + 60, minZ: Math.min(...zs) - 60, maxZ: Math.max(...zs) + 60 },
  at: () => here, markers: () => markers, onPick: (x, z) => { picked = { x, z }; }, onWorldMap: () => {}, onOpen: () => {}, onClose: () => {},
});

const jobs = (data.content?.jobs ?? []) as never[];
const hub = new ParityModalController({
  currentMapId: map as CurbsideMapId, currentMap: data, customDrive: false,
  onRestoreSave: () => {}, getCash: () => 2480, getTotalCred: () => 5200, getPerks: () => ({ tough: 2, nitro: 1 }) as Record<PerkId, number>,
  getOwnedUpgrades: () => new Set(['spraycard']), getPassedJobs: () => new Set((jobs as { id: string }[]).slice(0, 3).map((j) => j.id)), getPassedFrenzies: () => new Set(),
  getFoundPackages: () => 9, getTotalPackages: () => 40, getRacesWon: () => 2, getTotalRaces: () => 6, getExportsDone: () => new Set(),
  getExportList: () => generateExportList(7), getTaxiCompleted: () => 4, getChaosMedal: () => false, getStampsEarned: () => new Set(['bonfire']),
  getAllJobs: () => jobs, getAllFrenzies: () => data.content?.frenzies ?? [], getSettings: () => settings, getObserveMode: () => false,
  onPauseChange: () => {}, onStartJob: () => {}, onStartFrenzy: () => {}, onStartChaosRun: () => {}, getLightsOut: () => ({ done: false, reward: 6000 }), onStartLightsOut: () => {}, onStartTaxi: () => {}, onStartService: () => {}, onToggleObserve: () => {},
  onImportCustomMap: () => {}, onBuyItem: () => '', onSelectVehicle: () => {}, onUpdateSettings: () => {}, getGangRespectSummary: () => 'Row Snakes, Neon Row: hostile (-12)', onExportSaveJson: () => '{}',
});

// --- Cards
const keys = device !== 'touch';
const results = new ui.CurbsideResultsCard(document.body);
const shop = new ui.CurbsideShopSheet(document.body, {}, SHOP_ITEMS.map((i) => ({ id: i.id, name: i.name, blurb: i.blurb, price: i.price })));
const stats = new ui.CurbsideStatsSheet(document.body, {});
const perks = new ui.CurbsidePerkCard(document.body);
const call = new ui.CurbsideDialogueCard(document.body);
const talk = new ui.CurbsideTalkPanel(document.body);
const wasted = new ui.CurbsideWastedScreen(document.body);
const rotate = new ui.RotateOverlay(document.body, () => {}, () => {});

const state: ui.HudState = { onFoot: false, speedKmh: 87, nitro: 0.62, nitroReady: true, health: 0.8, armour: 40, carHealth: 0.7, stars: 0, busy: false };
function play(patch: Partial<ui.HudState>): void {
  document.body.dataset.scene = 'play';
  Object.assign(state, patch);
  pad.setMode(state.onFoot ? 'foot' : 'car', true, state.onFoot ? 'TALK' : undefined);
  hud.setWeapon('smg', 'SMG', 84, 2);
  hud.showScore(String(Math.random()));
  scoreHud.update(18420, 40100, 4, 'Near miss +150');
  progress.setCash(12480, 150);
  progress.update(9); // past the count-up
  hud.update(0.016, state);
}

const loader = createCurbsideLoader('Port Sterling');
const observe = new ObserveSandbox({
  getHour: () => 17.5, setHour: () => {}, getDayCycle: () => true, setDayCycle: () => {}, setWeather: () => {}, setWanted: () => {},
  getWanted: () => 0,
  teleportTargets: () => data.areas.slice(0, 5).map((a: { name: string }) => ({ label: ui.properName(a.name), x: 0, y: 18, z: 0 })), onScenario: () => {}, onExit: () => {},
  events: () => CATALOGUE.map(({ id, title }) => ({ id, title })), onEvent: () => {},
});
const night = nightBrief(new NightCircuit({ getItem: () => null, setItem: () => {}, removeItem: () => {} }, map as CurbsideMapId), () => {}, () => {});

/** A test drive from Studio, with its way back to the editor. */
async function testDrive(then: () => void): Promise<void> {
  const here = location.href;
  history.replaceState(null, '', '?map=custom&studio=town-quay');
  await import('../../examples/studio/driveReturn');
  history.replaceState(null, '', here);
  front.pause.addCorner('Edit town', 'wrench', () => {});
  then();
  // It looks for its place five times a second.
  await new Promise((done) => setTimeout(done, 300));
}

const SCREENS: Record<string, () => void | Promise<void>> = {
  'drive-title': () => testDrive(() => SCREENS.title()),
  'drive-car': () => testDrive(() => SCREENS['hud-busy']()),
  'drive-foot': () => testDrive(() => SCREENS['hud-foot']()),
  'drive-loading': () => testDrive(() => { document.body.dataset.scene = 'play'; SCREENS.loading(); }),
  'drive-call': () => testDrive(() => { SCREENS.call(); document.body.dataset.scene = 'play'; }),
  'drive-pause': () => testDrive(() => SCREENS.pause()),
  loading: () => { loader.show('compile'); loader.progress.set('compile', 0.4, '61 / 152'); },
  observe: () => { document.body.dataset.scene = 'play'; pad.setMode('car', false); observe.enter(new THREE.PerspectiveCamera()); },
  night: () => { document.body.dataset.scene = 'pause'; night.show(); },
  title: () => { front.showTitle(18420); front.title.showCaption('Neon Row · The City'); },
  world: () => { front.showTitle(18420); front.openWorldMap(); },
  town: () => { document.body.dataset.scene = 'pause'; town.show(keys); everyFrame(() => town.render({ playerX: at.x, playerZ: at.z, playerYaw: 0.6, route: [at, { x: at.x + 128, z: at.z }, { x: at.x + 128, z: at.z - 256 }], objective: { x: at.x + 128, z: at.z - 256 } })); },
  'hud-car': () => play({ onFoot: false }),
  'hud-quiet': () => { play({ health: 1, armour: 0, carHealth: 1, nitro: 1 }); for (let i = 0; i < 40; i++) hud.update(0.5, state); },
  'hud-foot': () => { play({ onFoot: true, armour: 0 }); progress.prompt(keys ? 'E: answer the phone' : 'Answer the phone'); area.show('Neon Row', '', 1e6); },
  'hud-busy': () => {
    play({ stars: 3, busy: true, health: 0.22, carHealth: 0.2 });
    document.body.dataset.activity = '1';
    progress.activity('Shore Leave');
    progress.goal('Find Rico’s 3 coolers · 1 of 3');
    progress.timer(83);
    hud.toast('Combo banked: $374');
    hud.scanner('Dispatch: teal Sports GT in Cobble Row, disturbance. All units');
    hud.chain(2400, 4, 2);
    wanted.model.onEvent({ type: 'wanted', level: 3, prev: 2 });
    wanted.update(0.016, { level: 3, searching: false, arrest: 0.4, spray: 0 });
    area.show('Cobble Row', '', 1e6);
  },
  'hud-radio': () => { play({}); radio.hidden = false; radio.classList.add('in'); stamp.show('Bonfire night', 500, 1e6); },
  'hud-dialogue': () => { play({ onFoot: true }); hud.dialogue('Vex', 'The truck’s in the yard behind the cannery. Bring it back with the doors on, and nobody asks where you were tonight.'); },
  'hud-passed': () => { play({}); progress.banner('Mission passed', 'pass', '+$1,200 · Shore Leave', 1e6); },
  pause: () => { document.body.dataset.scene = 'pause'; paused = true; front.showPause('paused'); },
  settings: () => { document.body.dataset.scene = 'pause'; paused = true; front.showPause('paused'); front.openSettings(); },
  character: () => { front.showTitle(0); front.openCharacter(); },
  howto: () => { front.showTitle(0); front.openHowTo(); },
  versions: () => { front.showTitle(0); front.openVersions(); },
  countdown: () => { document.body.dataset.scene = 'play'; front.countdown.preview('3'); },
  ...Object.fromEntries((['modes', 'shop', 'exports', 'garage', 'progress', 'maps', 'settings'] as const).map((t) => [`hub-${t}`, () => { document.body.dataset.scene = 'pause'; hub.open(t); }])),
  shop: () => { document.body.dataset.scene = 'pause'; shop.open({ state: (id) => (id === 'armour' ? 'owned' : id === 'vest' ? 'broke' : 'ok'), buy: () => true, cash: () => 2480 }, () => {}, keys); },
  progress: () => { document.body.dataset.scene = 'pause'; stats.open({ completion: 0.37, cash: 12480, sections: [
    { title: 'To do', rows: [{ label: 'Jobs', value: '9 / 25', bar: 0.36 }, { label: 'Packages', value: '9 / 40', bar: 0.22 }, { label: 'Races', value: '2 / 6', bar: 0.33 }, { label: 'Chaos Run', value: 'Medal won', medal: 'gold' }], chips: { label: 'Cars for the docks', items: [{ text: 'Red van', done: true }, { text: 'Blue coupe', done: false }] } },
    { title: 'Reputation', rows: [{ label: 'Cred level', value: '6', bar: 0.4 }, { label: 'Best run', value: '40,100' }] }] }, () => {}, keys); },
  results: () => { document.body.dataset.scene = 'pause'; results.show({ title: 'Chaos Run', score: 41250, best: 41250, newBest: true, medal: 'silver', why: '', note: 'Gold at 80,000', rows: [['Near misses', 14, 2100], ['Cars wrecked', 9, 12400], ['Knock-outs', 6, 3000], ['Smashed', 31, 6200], ['Drifts', 0, 0]].map(([label, count, points]) => ({ label: String(label), count: Number(count), points: Number(points) })) }, { retry() {}, freeRoam() {}, title() {} }, keys); },
  perks: () => { document.body.dataset.scene = 'pause'; wasted.show(over); perks.show(7, ALL_PERKS.slice(1, 4).map((def, rank) => ({ def, rank })) as never, 1, keys, () => {}); },
  call: () => { document.body.dataset.scene = 'pause'; call.show('Payphone, Neon Row', 'Wrong stop', [{ who: 'VEX', text: 'You drive like you’re late for something. Good. I am always late for something.' }, { who: 'BIG TUNA', text: 'There’s a van behind the fish market. It isn’t ours yet.' }], 'Pays $800', 'Take the job', keys, () => {}); },
  talk: () => { play({ onFoot: true }); talk.show({ name: 'Marisol Vega', role: 'Night baker' }, { text: 'You again. If it’s about the fender, talk to my brother.', said: 'Nice night for it.' }, true, false); },
  wasted: () => { document.body.dataset.scene = 'pause'; wasted.show(over); wasted.bill('Hospital bill', 250); wasted.cred(1840, 6, 400, 1000, true); },
  busted: () => { document.body.dataset.scene = 'pause'; wasted.show({ ...over, variant: 'busted', fine: 1200, newBest: false }); wasted.cred(620, 5, 200, 1000, false); },
  rotate: () => rotate.check({ coarse: true, portrait: true }),
};
const over: ui.WastedSummary = { score: 18420, best: 40100, newBest: true, stats: { timeAlive: 431, knockouts: 12, carsWrecked: 7 }, respawnIn: 600 };

/** What a picture can't show. Returns what went wrong. */
function behaviour(): string[] {
  const wrong: string[] = [];
  // The town map opens on the player, wherever they were the last time it was open.
  const clear = streets.nodes.filter((n) => markers.every((m) => Math.hypot(m.x - n.x, m.z - n.z) > 150) && Math.hypot(n.x - at.x, n.z - at.z) > 200);
  const middle = (n: { x: number; z: number }): number => Math.hypot(n.x - (Math.min(...xs) + Math.max(...xs)) / 2, n.z - (Math.min(...zs) + Math.max(...zs)) / 2);
  here = clear.sort((a, b) => middle(a) - middle(b))[0];
  town.show();
  town.root.querySelector<HTMLElement>('.tm-buttons button')!.click();
  if (!picked || Math.hypot(picked.x - here.x, picked.z - here.z) > 1) wrong.push(`the town map opened on ${JSON.stringify(picked)}, the player is at ${here.x},${here.z}`);
  here = at;
  // Using a button in Story & Modes draws the list again: the keys stay on it.
  hub.open('settings');
  const reset = [...document.querySelectorAll<HTMLElement>('#pm-body button')].find((b) => b.textContent === 'Reset handling')!;
  reset.focus();
  reset.click();
  if (document.activeElement?.textContent !== 'Reset handling') wrong.push('Story & Modes lost the focus when its list was drawn again');
  hub.close();
  return wrong;
}

const names = Object.keys(SCREENS);
(window as unknown as { screens: unknown }).screens = { names, behaviour, pad, out, taps, activated, freshInsets: invalidateSafeInsets, show: async (name: string) => { await SCREENS[name](); paused = true; }, nav: (cmd: NavCommand) => { nav.push(cmd); front.update(); } };
loader.hide();
document.documentElement.dataset.ready = '1';
