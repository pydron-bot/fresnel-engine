/**
 * Curbside City's page: boots the map `?map=` names (`game.ts`, one session per map) and every next map in the same
 * page. One renderer for all of them: its device, its compiled pipelines and shader programs, and whatever textures
 * and models two maps share go on from one to the next. (Shader code comes out the same on every map since
 * `stableShaders.ts`, so most of a map's pipelines are there already.)
 *
 * **By road** (`travel/`): while the player is still on the way, the next map is got ready behind the one being
 * played (`NextPlace`: a session of its own, on a page and in a world of its own, in slices between frames). Out on
 * the stretch of road both maps have, it takes over between two frames ({@link takeOver}): the same car at the same
 * speed, the cars round it, the camera, the wanted level, the weather, the hour, the radio, whatever the player
 * holds down. Then the old map goes, a little each frame.
 *
 * **From the menu**: the same, only faster, behind a short passage (`travel/passage.ts`) over the map being left.
 *
 * **The old way** ({@link switchMap}'s other half), where the device can't hold two maps or something failed: the old
 * session's things come off the page, its world is freed while its compiled pipelines are held (`holdShaderCaches`),
 * and the next one boots under the crossing's solid mist or the passage.
 */
import * as THREE from 'three/webgpu';
import { FramePacer, MenuNav, bindTapListeners, retryFetch, yieldToPaint } from '../../src/index';
import { GamePipeline, holdShaderCaches, tierFromUrlOrDevice, type FreedWorld } from '../../src/webgpu';
import { bootCurbside, type CurbsideHost, type CurbsidePipelineOptions, type CurbsideSession } from './game';
import { weatherPixelRatioCaps } from './roadmapWeather';
import { PictureQuality, SMOOTH_MS } from './pictureQuality';
import { PageScope } from './pageScope';
import { showNotLoaded } from './notLoaded';
import { placeFor } from './places/index';
import { StandbyPage } from './standbyPage';
import { BootTimer } from './bootTimings';
import { endMapAssets, finishLoads, keepVersionedDownloads, separateLoads } from './pageAssets';
import { keepMoments } from './lastMoments';
import { releaseDeadSceneCpuArrays } from '../../src/webgpu/core/dropCpuData';
import { gpuLagOf } from '../../src/webgpu/core/gpuLag';
import { CurbsideAudioController } from './radioAudio';
import type { Gate } from './crossingRuntime';
import { ShaderBeside } from '../../src/webgpu/core/shaderBeside';
import type { ShaderBook } from '../../src/webgpu/core/shaderBook';
import { HeldInput } from './travel/heldInput';
import { NextPlace, type PageServices } from './travel/nextPlace';
import { QUIET_MS, QUIET_STREET_MS, QUIET_TITLE_MS, RoadShaders } from './roadShaders';
import { PlaceAhead } from './travel/placeAhead';
import { Passage } from './travel/passage';
import { roomForTwo } from './travel/room';
import type { Arrival } from './travel/carry';
import { deckAsMade, deckMoved } from './travel/deck';
import { comeInAt } from './travel/stretch';
import { CURBSIDE_STANDALONE, curbsideAssetUrl } from './curbsideRelease';
import { fillHomeScreen } from '../../src/offline';
import { shiftSky3dOrigin } from './sky3d';
import { RECOVERY_KEY } from './gpuRecovery';

const MIST_ID = 'crossing-mist';
/** URL settings for one map only (a debug look-at, a fixed hour or weather): not carried to the next. */
const PER_MAP_PARAMS = ['mission', 'look', 'hour', 'rain', 'afterhours'];
/** The service worker's state on `<html>` outlives every session. */
const KEEP_ATTRS = ['data-offline', 'data-update'];

// A download that fails, breaks off or falls silent is tried again, below everything else that wraps `fetch`. Before the
// scope below, which has the timers taken for the session's whose code sets them: a download may outlive that session.
retryFetch();
const scope = new PageScope();
// The menus' shared touch listeners, once for the page: bound inside a session, they'd go with it.
bindTapListeners();
const held = new HeldInput();
// The GLBs and map JSON every map asks for, kept by the page (`pageAssets.ts`): before any session wraps `fetch`.
keepVersionedDownloads();
separateLoads(THREE.DefaultLoadingManager, () => scope.session);
finishLoads(THREE.FileLoader as never, () => scope.nextPage);
// iOS opens any page from its Home Screen. The game's own edition has done this already (`standalone/register.ts`).
if (!CURBSIDE_STANDALONE) fillHomeScreen();
// For the style sheet, which keeps the display clear of the glass's top edge there (`--edge-t` in `ui/tokens.css`).
// Before the page's own state is noted below, so that every next map's page has it too.
if ((navigator as Navigator & { standalone?: boolean }).standalone === true) document.documentElement.dataset.homeScreen = '';
/** The page's markup as index.html wrote it, before any session touched it: each next map starts from a copy. */
const pristine = [...document.body.childNodes].filter((n) => !(n instanceof HTMLScriptElement) && (n as Element).id !== MIST_ID).map((n) => n.cloneNode(true));
const attrsOf = (el: Element): [string, string][] => [...el.attributes].map((a) => [a.name, a.value]);
const pristineAttrs = { html: attrsOf(document.documentElement), body: attrsOf(document.body) };
const cleanGlobals = StandbyPage.globalsOf(window);

/** The session on screen. */
interface Running {
  map: string;
  session: CurbsideSession;
  pipeline: GamePipeline;
}
let now: Running | null = null;
/** The first pipeline's callbacks (it closes over nothing of the session: one that did would keep its whole map). */
let first: CurbsidePipelineOptions = {};
let switching = false;
/** The last places' leaving: what a crossing took (for probes). */
const crossings: { from: string; to: string; how: string; taskMs: number; readyInMs: number; longestStepMs: number }[] = [];

/** Which picture this machine gets (Settings, `?tier=`, or how it ran here). */
const picture = PictureQuality.ofPage(tierFromUrlOrDevice(''));

/** The shaders of the towns their roads lead to, compiled before anybody drives there. `?shaderBook=0`: without. */
const roadShaders = new URLSearchParams(location.search).get('shaderBook') === '0' ? null : new RoadShaders({
  fetch: async (name) => {
    const r = await fetch(curbsideAssetUrl(`curbside/${name}`));
    return r.ok ? ((await r.json()) as ShaderBook) : null;
  },
  now: () => performance.now(),
  later: (fn, ms) => void scope.outside(() => setTimeout(fn, ms)),
});
// (Turning the phone counts: somebody has it in their hands.)
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'resize']) addEventListener(type, () => roadShaders?.touch(), { capture: true, passive: true });

let audioContext: AudioContext | null = null;
/** (The context is made before anybody has touched the page, and a browser may let it run from the start.) */
let soundOpened = false;
const services: PageServices = {
  picture,
  audio: () => {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return (audioContext ??= AC ? scope.outside(() => new AC()) : null);
  },
  heard: () => soundOpened && audioContext?.state === 'running',
  soundOpened: () => void (soundOpened = true),
  radio: scope.keep(new CurbsideAudioController()),
  road: {
    begun: () => ahead.place?.map ?? null,
    building: () => !!ahead.place && ahead.place.state === 'preparing' && !ahead.place.pacer.holding,
    prepare: (to, need) => !switching && ahead.prepare(to, need),
    rest: () => !switching && ahead.rest(),
    forget: (far) => !switching && (far ? ahead.away() : ahead.letGo()),
    state: (to) => (switching ? 'preparing' : ahead.state(to)),
    go,
  },
  switchMap: (to, how) => void switchMap(to, how),
  record: { session: null },
};

/** The next place, being got ready or ready, and the player on their way to it by road. */
const ahead = new PlaceAhead<NextPlace>({
  room: () => !!now && now.pipeline.canFork && roomForTwo(now.pipeline),
  make: (to, byRoad) => getReady(to, byRoad ? () => now!.session.leaving() : null),
  left: () => scope.drop(),
  pacer: () => scope.keep(new FramePacer({ share: 0.2, minMs: 2, maxMs: 8 })),
  note: (text) => now?.session.note('next place', text),
  freed: (f: FreedWorld) => console.info(`[Curbside] the next place let go: ${f.renderObjects} render objects, ${f.textures} textures freed`),
});

function searchFor(to: string): string {
  const q = new URLSearchParams(location.search);
  q.set('map', to);
  for (const k of PER_MAP_PARAMS) q.delete(k);
  return `?${q}`;
}

/** Get `to` ready behind the map on screen; `arrival`: they will come in by road, at that hour. */
function getReady(to: string, arrival: (() => Arrival) | null): NextPlace {
  return new NextPlace(to, arrival, scope.prepare(pristine, pristineAttrs, cleanGlobals), searchFor(to), now!.pipeline, services, bootCurbside);
}

/** By road, from `at` on this map's road (`RoadAhead.go`). */
function go(to: string, at: Gate, d: number): boolean {
  if (switching) return true;
  const { place } = ahead;
  if (!now || !place?.ready || place.map !== to) return false;
  const gate = place.session!.gate(now.map, comeInAt(d));
  // The roads have to run the same way: the car, the cars round it and the camera go over as they are.
  if (!gate || gate.dx * at.dx + gate.dz * at.dz < 0.999) return false;
  switching = true;
  // Should the first frames over there come late, the song goes on over them.
  services.radio.brace(3);
  // Out of the frame that asked: nothing of it runs after this.
  scope.outside(() => setTimeout(() => takeOver(place, 'crossing', { dx: gate.x - at.x, dz: gate.z - at.z }), 0));
  return true;
}

/** `place`, ready, on screen in place of the running map, in this one task. */
function takeOver(place: NextPlace, how: 'crossing' | 'switch', move: { dx: number; dz: number } | null): void {
  const t0 = performance.now();
  const old = now!;
  old.session.halt();
  const carry = move ? old.session.carry(place.map, move.dx, move.dz) : null;
  if (!carry) old.session.store();
  const cuts = [old.session.gate(place.map, 0), place.session!.gate(old.map, 0)];
  if (move && cuts[0] && cuts[1]) deckMoved(cuts[0], cuts[1], move.dx, move.dz);
  else deckAsMade();
  old.session.hush();
  const canvas = old.pipeline.renderer.domElement;
  // (A canvas moved to another body lets go of the mouse; a view that doesn't look with it lets go itself.)
  const mouse = !!carry && document.pointerLockElement === canvas;
  const keep = passage.element ? [passage.element] : [];
  scope.goLive(canvas, keep, KEEP_ATTRS);
  setUrl(place.map);
  old.pipeline.deactivate();
  place.pipeline!.activate();
  if (move) shiftSky3dOrigin(place.pipeline!.renderer, move.dx, move.dz);
  now = { map: place.map, session: place.session!, pipeline: place.pipeline! };
  ahead.taken();
  place.standDown(!!carry);
  now.session.takeUpSave(carry?.settings);
  if (carry) now.session.carryOn(carry);
  // By road the song goes on; put down somewhere else, a dial nobody has turned is on the local station.
  else services.radio.localStation(place.map);
  place.goLive();
  if (mouse && document.pointerLockElement !== canvas) void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  // (Putting its instruments together takes as long as a frame: after the first one over there, not in this task.)
  if (carry) scope.outside(() => setTimeout(() => services.radio.playSting('crossing'), STING_AFTER_MS));
  window.dispatchEvent(new Event('resize'));
  held.press();
  switching = false;
  const taskMs = performance.now() - t0;
  now.pipeline.perf.noteBehind(taskMs, 'arrival: taking over');
  crossings.push({ from: old.map, to: place.map, how, taskMs, readyInMs: place.readyInMs, longestStepMs: place.pacer.stats.longestMs });
  if (crossings.length > 32) crossings.shift();
  first = {};
  void retire(old);
}

/** The fanfare follows the arrival by this much, ms: it waits for the next beat anyway. */
const STING_AFTER_MS = 120;

/** The old map is let go this long after the arrival: the first frames over there have enough to do, ms. */
const RETIRE_AFTER_MS = 1000;

/** Maps left that are still going (for probes). */
let going = 0;

/** The old map goes, a little each frame. */
async function retire(old: Running): Promise<void> {
  going++;
  // (Kept out of the new session's records: should they go on to a third place meanwhile, this still ends.)
  const pacer = scope.keep(new FramePacer({ share: 0.2, minMs: 2, maxMs: 8, onStep: (ms) => now?.pipeline.perf.noteBehind(ms, `${old.map}: let go`) }));
  const done = letGo(old, pacer);
  ahead.behind(done, pacer);
  try {
    await done;
  } finally {
    going--;
  }
}
async function letGo(old: Running, pacer: FramePacer): Promise<void> {
  await new Promise<void>((r) => scope.outside(() => setTimeout(r, RETIRE_AFTER_MS)));
  await pacer.next();
  await old.session.disposeDetail?.(() => pacer.next());
  endMapAssets(old.pipeline);
  const freed = await old.pipeline.retireSlowly([old.session.scene], () => pacer.next());
  pacer.settle();
  console.info(`[Curbside] ${old.map} left: ${freed.renderObjects} render objects, ${freed.geometries} geometries, ${freed.textures} textures, ${freed.renderTargets} render targets freed`);
}

function setUrl(to: string): void {
  history.replaceState(history.state, '', `${location.pathname}${searchFor(to)}${location.hash}`);
}

const passage = new Passage();
/** The passage covers the page by then, ms (`passage.css`). */
const COVERED_MS = 450;

/** Go to `to`: behind the passage from the menu, or (`crossing`) under the mist when the road couldn't take them. */
async function switchMap(to: string, how: 'crossing' | 'switch'): Promise<void> {
  if (switching || !now || to === now.map) return;
  switching = true;
  await roadShaders?.hold();
  try {
    if (ahead.place && ahead.place.map !== to) ahead.letGo(true);
    const cover = how === 'switch' ? coverTown(to) : null;
    if (how === 'switch') {
      await levelSet();
      await ahead.cleared();
    }
    if (how === 'switch' && (ahead.place || ahead.can(to))) {
      const place = ahead.place ?? ahead.begin(to, false);
      if (cover?.done) place.alone();
      else place.hurry('now');
      scope.outside(() => passage.follow(() => place.progress));
      await place.done;
      if (place.ready) {
        await passage.arrived();
        takeOver(place, how, null);
        passage.close();
        return;
      }
    }
    ahead.letGo(true);
    await replace(to, how);
  } finally {
    roadShaders?.release();
  }
}

/** The passage goes over the town. Once it covers it, the town stops: all the time goes to the next one. */
function coverTown(to: string): { done: boolean } {
  const cover = { done: false };
  const { session } = now!;
  session.hush();
  services.radio.brace();
  scope.outside(() => {
    passage.open(to);
    setTimeout(() => {
      if (!switching) return;
      session.halt();
      cover.done = true;
      ahead.place?.alone();
    }, COVERED_MS);
  });
  return cover;
}

/** A picture quality chosen just before is still on its way to the pipeline, which the next town's is made from. */
async function levelSet(): Promise<void> {
  await now!.session.levelSet();
}

/** What a town leaves to the next one in its place. */
interface Left {
  /** Whoever makes the next town's pipeline from it takes it out of here. */
  last: { pipeline: GamePipeline | null };
  timer: BootTimer;
  hold: ReturnType<typeof holdShaderCaches>;
  phone: boolean;
}

/**
 * The running map goes, all of it, before the next one boots in its place ({@link replace}).
 *
 * A function of its own, for memory: an async function that waits keeps every local it ever had, also those it is done
 * with. Whoever waits for the next map must never have named anything of this one, or the phone holds both.
 */
async function leaveTown(to: string, how: 'crossing' | 'switch'): Promise<Left> {
  const old = now!;
  const { pipeline } = old;
  const timer = new BootTimer(to, how);
  old.session.halt();
  old.session.store();
  old.session.hush();
  // The page is about to be too busy to write the music as it goes.
  services.radio.brace();
  const canvas = old.pipeline.renderer.domElement;
  const mist = how === 'crossing' ? document.getElementById(MIST_ID) : null;
  mist?.classList.add('cover');
  const took = scope.close();
  endMapAssets(old.pipeline);
  // Out of the frame that asked (a crossing's `leave` runs mid-frame): nothing of it runs after this.
  await new Promise<void>((r) => setTimeout(r, 0));
  await old.session.disposeDetail?.();
  timer.lap('teardown: loop, listeners');

  // The page: everything the session put in it goes (but the canvas and what covers the change); the markup comes
  // back as index.html wrote it.
  for (const n of [...document.body.childNodes]) if (n !== canvas && n !== mist && n !== passage.element && !(n instanceof HTMLScriptElement)) n.remove();
  for (const n of pristine) document.body.insertBefore(n.cloneNode(true), canvas);
  restoreAttrs(document.documentElement, [...pristineAttrs.html, ...attrsOf(document.documentElement).filter(([k]) => KEEP_ATTRS.includes(k))]);
  restoreAttrs(document.body, pristineAttrs.body);
  setUrl(to);
  deckAsMade();
  timer.lap('teardown: page markup');

  // The renderer: the old world freed, its compiled pipelines held for the new one.
  const hold = holdShaderCaches(pipeline.renderer);
  const oldScene = old.session.scene;
  const freed = pipeline.retire([oldScene]);
  const droppedBytes = pipeline.tier === 'phone' ? releaseDeadSceneCpuArrays(oldScene) : 0;
  first = {};
  MenuNav.feedback = null;
  now = null;
  for (const probe of ['curbsideDemo', '__fresnel']) delete (window as unknown as Record<string, unknown>)[probe];
  timer.lap('teardown: free old world');
  console.info(
    `[Curbside] to ${to} in this page: ${took.listeners} listeners, ${took.timers} timers, ${took.audio} audio off; ` +
      `${freed.renderObjects} render objects, ${freed.geometries} geometries, ${freed.textures} textures, ` +
      `${freed.renderTargets} render targets freed (${(droppedBytes / 1048576).toFixed(1)} MB cpu arrays dropped); ${hold.held} compiled kept`,
  );
  return { last: { pipeline }, timer, hold, phone: pipeline.tier === 'phone' };
}

/** The old way: the running map goes first, then the next one boots in its place. */
async function replace(to: string, how: 'crossing' | 'switch'): Promise<void> {
  const { last, timer, hold, phone } = await leaveTown(to, how);
  if (phone) {
    // Its shapes and pictures go before the next map's come.
    await yieldToPaint();
    await new Promise<void>((r) => setTimeout(r, 80));
  }
  scope.open();
  try {
    await bootHere(to, last, timer);
  } catch (e) {
    // Couldn't come up in this page: a reload (the URL says the new map; a crossing's hand-off is waiting).
    console.error(e);
    location.reload();
    return;
  } finally {
    const r = hold.reused();
    console.info(`[Curbside] ${to}: ${r.pipelines} pipelines and ${r.programs} programs of the last map's taken up`);
    timer.note('held', hold.held);
    timer.note('reused pipelines', r.pipelines);
    timer.note('reused programs', r.programs);
    hold.release();
  }
  document.getElementById(MIST_ID)?.classList.remove('cover');
  passage.close();
  timer.finish();
  if (how === 'crossing') services.radio.playSting('crossing');
  switching = false;
}

function restoreAttrs(el: Element, attrs: [string, string][]): void {
  for (const a of [...el.attributes]) el.removeAttribute(a.name);
  for (const [k, v] of attrs) el.setAttribute(k, v);
}

/**
 * A session on the page itself, waited for: the first (`last` null), or one after another went ({@link replace}).
 * `last` is a box, emptied here: a function that waits keeps its arguments to its end, and a bare pipeline would keep
 * the whole last town while this one's made.
 */
async function bootHere(map: string, last: { pipeline: GamePipeline | null } | null, timer?: BootTimer): Promise<void> {
  let pipeline = null as GamePipeline | null;
  let pacedShaders = false;
  const booted = bootCurbside({
    ...services,
    skipTitle: last !== null,
    search: last ? searchFor(map) : location.search,
    timer: timer && (() => timer),
    breathe: yieldToPaint,
    wait: (p) => Promise.resolve(p),
    holdShaders: () => (pacedShaders && roadShaders ? roadShaders.hold() : Promise.resolve()),
    releaseShaders: () => { if (pacedShaders) roadShaders?.release(); },
    warmShaders: last ? undefined : (on) => roadShaders?.warm(on),
    finishShaders: last ? undefined : () => roadShaders?.finish() ?? Promise.resolve(),
    whenLive: (fn) => fn(),
    async pipeline(scene, camera, opts) {
      const from = last?.pipeline;
      if (from) {
        last!.pipeline = null;
        pipeline = from.fork(scene, camera, { bloomStrength: opts.bloomStrength, bloomThreshold: opts.bloomThreshold, toneMapNode: opts.toneMapNode, hdr: opts.hdr, deferredLightNode: opts.deferredLightNode, movers: opts.movers, onFatal: opts.onFatal, onLost: opts.onLost });
        pipeline.activate();
      } else {
        // Made outside the session's records: its device, its canvas and what listens on them stay.
        first = opts;
        pipeline = await scope.pause(() => createPipeline(scene, camera, opts.bloomStrength, opts.bloomThreshold, !!opts.toneMapNode, !!opts.deferredLightNode, !!opts.movers, opts.renderer, opts.hdr));
        const holdParam = Number(new URLSearchParams(location.search).get('holdBehind')) || 0;
        const pipe = pipeline;
        pacedShaders = pipe.isWebGPU && (pipe.tier === 'phone' || holdParam > 0);
        void roadShaders?.begin(pipe.renderer, map, pacedShaders ? {
          together: 4,
          beside: besideThePage(),
          // A page whose graphics are > 250 ms behind waits for them (Safari ends them at three seconds).
          waitGpu: async () => {
            if ((gpuLagOf(pipe.renderer)?.behind ?? 0) > 250) await pipe.graphicsCaughtUp();
          },
        } : undefined);
      }
      return pipeline;
    },
  });
  const session = await booted;
  now = { map, session, pipeline: pipeline! };
  await session.ready;
  if (!last) lookInTheBook();
  picture.playing();
}

/** Shaders made in a worker first (`shaderBeside.ts`). `?shaderWorkers=0`: without; `=sure`: as on a phone that gains by it, for checks elsewhere. */
function besideThePage(): ShaderBeside | undefined {
  const asked = new URLSearchParams(location.search).get('shaderWorkers') ?? '1', sure = asked === 'sure', n = sure ? 1 : Number(asked);
  if (!(n > 0) || typeof Worker === 'undefined') return undefined;
  return new ShaderBeside(() => new Worker(new URL('../../src/webgpu/core/shaderBeside.worker.ts', import.meta.url), { type: 'module' }), Math.min(4, n), undefined, sure);
}

/** From now on, for as long as the page is open: so out here, or it held the first town's pipeline (see {@link create}). */
function lookInTheBook(): void {
  scope.outside(() => roadShaders?.idle(() => (switching ? null : now?.map ?? null), () => !!now?.session.resting && !ahead.place, () => (now?.session.onTitle ? QUIET_TITLE_MS : now?.session.inMenu ? QUIET_MS : QUIET_STREET_MS)));
}

/**
 * The first pipeline, and with it the renderer: its callbacks go through `first`. Made here, at the top, so that they
 * close over nothing of the session (a closure shares its scope's context with its siblings).
 */
function createPipeline(scene: THREE.Scene, camera: THREE.PerspectiveCamera, bloomStrength: number | undefined, bloomThreshold: boolean | undefined, toneMap: boolean, deferredLight: boolean, movers: boolean, renderer: CurbsidePipelineOptions['renderer'], hdr?: CurbsidePipelineOptions['hdr']): Promise<GamePipeline> {
  const tier = picture.start();
  // The shader book (`shaders/phone.json`, ~3.8 MB) is WGSL only (`ShaderAhead.of` returns null on WebGL 2).
  const mayUseWebGpu = new URLSearchParams(location.search).get('backend') !== 'webgl'
    && typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (mayUseWebGpu) roadShaders?.open(tier);
  return GamePipeline.create(scene, camera, {
    tier,
    // Whole frames, not the GPU's share of them: that is what the player sees, and timestamps cost some themselves.
    ...(picture.adapts ? { governor: { enabled: tier !== 'phone', effectsFirst: true, targetMs: SMOOTH_MS, lowWatermark: 0.96, minScale: 0.6 } } : {}),
    // The renderer's own options (`?gputime`'s `trackTimestamp`): check Curbside's recovery key after a stop.
    renderer: { ...(picture.adapts ? { trackTimestamp: false } : {}), recoveryKey: RECOVERY_KEY, ...renderer },
    maxPixelRatioByTier: weatherPixelRatioCaps(location.search),
    bloomStrength,
    bloomThreshold,
    toneMapNode: toneMap ? (hdr) => (first.toneMapNode ? first.toneMapNode(hdr) : hdr) : undefined,
    hdr,
    deferredLightNode: deferredLight ? (d, n, pInv, cw, cp) => (first.deferredLightNode ? first.deferredLightNode(d, n, pInv, cw, cp) : null) : undefined,
    movers: movers ? () => first.movers?.() ?? [] : undefined,
    onFatal: (m) => (first.onFatal ? first.onFatal(m) : console.error(m)),
    onLost: (m) => first.onLost?.(m),
  });
}

// For probes (`scripts/travel-probe.mjs`, `scripts/crossing-probe.mjs`).
(window as unknown as { curbsidePage: unknown }).curbsidePage = {
  /** A map switch as the menu makes one; `replace`: the old way, one map after the other. */
  switchMap: (to: string, how: 'crossing' | 'switch' = 'switch') => switchMap(to, how),
  replace: (to: string) => {
    if (switching || !now) return Promise.resolve();
    switching = true;
    ahead.letGo(true);
    return replace(to, 'switch');
  },
  crossings,
  /** What was compiled ahead, and where (`roadShaders.ts`). */
  roadShaders: roadShaders?.told ?? null,
  /** Let the next place go, as when they turn round for good. */
  letGo: () => ahead.letGo(),
  get switching() {
    return switching;
  },
  /** How many maps left behind are not all gone yet. */
  get going() {
    return going;
  },
  get map() {
    return now?.map ?? null;
  },
  get next() {
    const next = ahead.place;
    return next && { map: next.map, state: next.state, progress: next.progress, stats: next.pacer.stats, share: next.pacer.share, aside: next.pacer.holding, work: Object.fromEntries(next.work) };
  },
};

keepMoments(() => (switching ? null : now?.map ?? null), () => now?.pipeline.takeGraphicsWait() ?? null);
scope.open();
// Not a top-level await: the module's async frame would keep the first session (its result) for good.
if (new URLSearchParams(location.search).get('course') === 'driving') {
  void import('./practice').then(m => m.practice()).catch(error => {
    console.error(error);
    document.body.textContent = 'The course could not load. Go back to return to Curbside.';
  });
} else {
  const map = (new URLSearchParams(location.search).get('map') ?? 'city').toLowerCase();
  void bootHere(map, null).catch((error) => {
    showNotLoaded(window, placeFor(map).meta.name, error, () => location.reload());
    throw error;
  });
}
