/**
 * Curbside City's page: boots the map `?map=` names (`game.ts`, one session per map) and, since 6.18.0, every next
 * map in the same page: a crossing over a bridge, a map switch from the menu or the title. Until then each went
 * through a page reload, so the far map started from nothing: a new GPU device, every shader compiled again, and the
 * title screen again at the end of it.
 *
 * Here the renderer and its post chain outlive the sessions. To go on to another map:
 *  - the old session's loop stops and what it attached to the page comes off (`PageScope`: its listeners, timers and
 *    audio contexts), its DOM goes and the page's own markup comes back from a pristine copy;
 *  - its world is freed in the renderer (`freeWorld`: render objects, geometries, every texture and render target it
 *    used (`logGpuUse`), shadow maps; not left to the garbage collector, too late on iOS) while every
 *    compiled pipeline is held (`holdShaderCaches`), so the far map's prewarm finds the shaders whose code comes out
 *    the same on both maps already compiled. Not most of them, in three r186: an instanced mesh's matrices are a
 *    uniform buffer named after a node id and sized by its count, and uniforms are numbered in build order, so the
 *    same material often makes different code on another map (City from Low Key: ~25 of ~190 pipelines and ~65
 *    programs taken up). The far map's own still compile, under the mist;
 *  - the URL says the new map (`history.replaceState`: a reload, or the GPU-loss recovery, lands there) and the next
 *    session boots, straight into play, under the crossing's mist (kept up, over everything, until it is warm) or the
 *    loading screen; then the pipelines nothing took up are let go.
 */
import * as THREE from 'three/webgpu';
import { GamePipeline, freeWorld, holdShaderCaches, logGpuUse, type GpuUseLog } from '../../src/webgpu';
import { bindTapListeners } from '../../src/index';
import { bootCurbside, type CurbsideHost, type CurbsidePipelineOptions, type CurbsideSession } from './game';
import { weatherPixelRatioCaps } from './roadmapWeather';
import { PageScope } from './pageScope';
import { BootTimer } from './bootTimings';
import { endMapAssets, keepVersionedDownloads } from './pageAssets';
import { CURBSIDE_STANDALONE } from './curbsideRelease';
import { fillHomeScreen } from '../../src/offline';

const MIST_ID = 'crossing-mist';
/** URL settings for one map only (a debug look-at, a fixed hour or weather): not carried to the next. */
const PER_MAP_PARAMS = ['look', 'hour', 'rain', 'afterhours'];

const scope = new PageScope();
// The menus' shared touch listeners, once for the page: bound inside a session, they'd go with it.
bindTapListeners();
// iOS opens any page from its Home Screen. The game's own edition has done this already (`standalone/register.ts`).
if (!CURBSIDE_STANDALONE) fillHomeScreen();
/** The page's markup as index.html wrote it, before any session touched it: each next map starts from a copy. */
const pristine = [...document.body.childNodes].filter((n) => !(n instanceof HTMLScriptElement) && (n as Element).id !== MIST_ID).map((n) => n.cloneNode(true));
const attrsOf = (el: Element): [string, string][] => [...el.attributes].map((a) => [a.name, a.value]);
const pristineAttrs = { html: attrsOf(document.documentElement), body: attrsOf(document.body) };

let pipeline: GamePipeline | null = null;
/** The textures and render targets the running map has used (freed with it). */
let gpuUse: GpuUseLog | null = null;
/** The running session's renderer options (the pipeline's callbacks go to whichever session is running). */
let current: CurbsidePipelineOptions = {};
let session: CurbsideSession | null = null;
let switching = false;

/**
 * The pipeline, for good: its callbacks go to whichever session is running (`current`). Made here, at the top, so
 * they close over nothing of the first session (a closure shares its scope's context with its siblings: one made
 * next to the session's options kept the whole first map alive).
 */
function createPipeline(scene: THREE.Scene, camera: THREE.PerspectiveCamera, bloomStrength: number | undefined, bloomThreshold: boolean | undefined, toneMap: boolean, renderer: CurbsidePipelineOptions['renderer']): Promise<GamePipeline> {
  return GamePipeline.create(scene, camera, {
    // The renderer's own options (`?gputime`'s `trackTimestamp`): plain data, nothing of the session's.
    ...(renderer ? { renderer: { ...renderer } } : {}),
    maxPixelRatioByTier: weatherPixelRatioCaps(location.search),
    bloomStrength,
    bloomThreshold,
    toneMapNode: toneMap ? (hdr) => (current.toneMapNode ? current.toneMapNode(hdr) : hdr) : undefined,
    onFatal: (m) => (current.onFatal ? current.onFatal(m) : console.error(m)),
    onLost: (m) => current.onLost?.(m),
  });
}

function hostFor(skipTitle: boolean, timer?: BootTimer): CurbsideHost {
  return {
    skipTitle,
    timer: timer && (() => timer),
    async pipeline(scene, camera, opts) {
      current = opts;
      if (pipeline) {
        pipeline.setView(scene, camera);
        if (opts.bloomStrength !== undefined) pipeline.setBloomStrength(opts.bloomStrength);
        return pipeline;
      }
      // Made once, outside the session's scope: its resize listeners stay with it.
      const { bloomStrength, bloomThreshold } = opts;
      const toneMap = !!opts.toneMapNode;
      const renderer = opts.renderer;
      pipeline = await scope.pause(() => createPipeline(scene, camera, bloomStrength, bloomThreshold, toneMap, renderer));
      gpuUse = logGpuUse(pipeline.renderer);
      return pipeline;
    },
    switchMap: (to, how) => void switchMap(to, how),
  };
}

function restoreAttrs(el: Element, attrs: [string, string][]): void {
  for (const a of [...el.attributes]) el.removeAttribute(a.name);
  for (const [k, v] of attrs) el.setAttribute(k, v);
}

/** Take the running map down and boot `to` in this page. */
async function switchMap(to: string, how: 'crossing' | 'switch'): Promise<void> {
  const old = session;
  const p = pipeline;
  if (switching || !old || !p) return;
  switching = true;
  session = null;
  const timer = new BootTimer(to, how);
  old.loop.stop();
  const took = scope.close();
  endMapAssets();
  // Out of the frame that asked (a crossing's `leave` runs mid-frame): nothing of it runs after this.
  await new Promise<void>((r) => setTimeout(r, 0));
  old.disposeStorm?.();
  old.disposeDetail?.();
  timer.lap('teardown: loop, listeners');

  // The page: everything the session put in it goes (but the canvas and, over a crossing, the mist with its card,
  // raised over everything until the far map is warm); the markup comes back as index.html wrote it.
  const canvas = p.renderer.domElement;
  const mist = how === 'crossing' ? document.getElementById(MIST_ID) : null;
  mist?.classList.add('cover');
  for (const n of [...document.body.childNodes]) if (n !== canvas && n !== mist && !(n instanceof HTMLScriptElement)) n.remove();
  for (const n of pristine) document.body.insertBefore(n.cloneNode(true), canvas);
  // The service worker outlives the scene. Preserve its most recent state across crossings.
  const workerState = attrsOf(document.documentElement).filter(([key]) => key === 'data-offline' || key === 'data-update');
  restoreAttrs(document.documentElement, [...pristineAttrs.html, ...workerState]);
  restoreAttrs(document.body, pristineAttrs.body);
  const u = new URL(location.href);
  u.searchParams.set('map', to);
  for (const k of PER_MAP_PARAMS) u.searchParams.delete(k);
  history.replaceState(history.state, '', u);
  timer.lap('teardown: page markup');

  // The renderer: the old world freed, its compiled pipelines held for the new one.
  const hold = holdShaderCaches(p.renderer);
  const registered = p.resetWorld(new THREE.Scene(), new THREE.PerspectiveCamera());
  const freed = freeWorld(p.renderer, [old.scene, ...registered], gpuUse?.take());
  timer.lap('teardown: free old world');
  console.info(
    `[Curbside] to ${to} in this page: ${took.listeners} listeners, ${took.timers} timers, ${took.audio} audio off; ` +
      `${freed.renderObjects} render objects, ${freed.geometries} geometries, ${freed.textures} textures, ` +
      `${freed.renderTargets} render targets freed; ${hold.held} compiled kept`,
  );

  scope.open();
  try {
    session = await bootCurbside(hostFor(true, timer));
    await session.ready;
  } catch (e) {
    // Couldn't come up in this page: the old way (the URL says the new map; a crossing's hand-off is waiting).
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
  timer.finish();
  switching = false;
}

// For probes (`scripts/crossing-probe.mjs`): a map switch as the menu makes one.
(window as unknown as { curbsidePage: unknown }).curbsidePage = {
  switchMap: (to: string, how: 'crossing' | 'switch' = 'switch') => switchMap(to, how),
  get switching() {
    return switching;
  },
};

// The GLBs and map JSON every map asks for, kept by the page (`pageAssets.ts`): before any session wraps `fetch`.
keepVersionedDownloads();

scope.open();
// Not a top-level await: the module's async frame would keep the first session (its result) for good.
if (new URLSearchParams(location.search).get('course') === 'driving') {
  void import('./practice').then(m => m.practice()).catch(error => {
    console.error(error);
    document.body.textContent = 'The course could not load. Go back to return to Curbside.';
  });
} else {
  void bootCurbside(hostFor(false)).then((s) => {
    session = s;
  });
}
