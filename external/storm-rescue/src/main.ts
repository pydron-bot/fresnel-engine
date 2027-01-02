/** Starts the game: files, renderer, world, first frame, title. */
import * as THREE from 'three/webgpu';
import { agxGradeNode, bindViewportResize, delegateTaps, EngineLoop, LoadProgress, recoveryStores, releaseThenGo, RendererRecovery, retryFetch, trackFetchProgress, yieldToPaint } from 'fresnel-engine';
import { drawLaunchImages, fillHomeScreen, installOffline } from 'fresnel-engine/offline';
import { backendFromUrl, GamePipeline } from 'fresnel-engine/webgpu';
import { Controls } from './input';
import { parseStormFeel, StormFeel } from './feel';
import { Game, STEP } from './game';
import { Kit } from './kit';
import { Saves } from './save';
import { GameSound } from './sound';
import { grade } from './look';
import { pickTier } from './tiers';
import { Ui } from './ui';
import { World } from './world';

declare const __VERSION__: string;

async function boot(): Promise<void> {
  // A download that fails or breaks off is tried again.
  retryFetch();
  const query = new URLSearchParams(location.search);

  const saves = new Saves();
  const tier = pickTier(saves.settings.quality);
  const sound = new GameSound();
  const load = new LoadProgress([{ id: 'files', label: 'Loading Skarv', weight: 5 }, { id: 'world', label: 'Raising the island', weight: 2 }, { id: 'warm', label: 'Warming up the engines', weight: 5 }]);
  let game: Game | null = null;
  const ui = new Ui({
    start: () => game?.begin(), resume: () => game?.resume(saves.checkpoint), choose: (route) => game?.choose(route), pause: (on) => game?.pause(on), retry: () => game?.retry(),
    quit: () => game?.toTitle(), skip: () => game?.skipLine(), again: () => game?.resume(saves.choice), set: (s) => game?.settings(saves.set(s)), reload: () => location.reload(), tick: (kind) => sound.chime(kind),
  });
  if (import.meta.env.PROD) {
    fillHomeScreen();
    void drawLaunchImages();
    void installOffline({ onChange: (s) => ui.offline(s) });
  }
  load.onChange((s) => ui.loading(s.fraction, s.text));
  ui.show('loading');

  const container = document.getElementById('game')!;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, innerWidth / Math.max(1, innerHeight), 0.55, 4200);
  let loop: EngineLoop | null = null;
  let pipeline: GamePipeline | null = null;
  // A phone can take the graphics away, mostly in the background. The game opens again by itself, once: the title then
  // offers the last checkpoint. If it happens again soon, the player decides.
  const recovery = new RendererRecovery({
    key: 'storm-rescue.recovered', stores: recoveryStores(),
    stop: () => {
      loop?.stop();
      sound.pause(true);
    },
    keep: () => {}, // Every checkpoint is saved when it is reached.
    cover: () => ui.show('loading'),
    restore: () => (loop && pipeline ? releaseThenGo(loop, pipeline, () => location.reload()) : location.reload()),
    giveUp: (why) => ui.stopped(`${why} Your progress is kept.`),
  });
  const lost = (why: string): void => void recovery.lost(why);

  const untrack = trackFetchProgress(load, 'files', (url) => url.includes('.glb'));
  const kit = new Kit();
  const files = kit.load(`${import.meta.env.BASE_URL}models`, ['boat', 'coast', 'sea'], __VERSION__);
  const hdrParam = query.get('hdr');
  const hdrForce = hdrParam === 'force' || hdrParam === '1' || hdrParam === 'soft' || hdrParam === 'full';
  const hdrView = query.get('hdrview') === '1';
  const hdrSplit = query.get('hdrsplit') === '1';
  pipeline = await GamePipeline.create(scene, camera, {
    ...(query.get('benchGpu') === '1' ? { renderer: { trackTimestamp: true } } : {}),
    tier: tier.engine, backend: backendFromUrl(), container, maxPixelRatioByTier: { [tier.engine]: tier.pixelRatio }, bloomStrength: 0.32,
    // A machine that can't keep up draws fewer pixels, without a hitch, and gets them back when it can.
    governor: { enabled: query.get('governor') !== '0', targetMs: tier.name === 'phone' ? 1000 / 30 : 1000 / 60 },
    toneMapNode: (hdr) => agxGradeNode(hdr, grade),
    hdr: { peak: { day: 4.0, night: 2.5 }, force: hdrForce, view: hdrView, split: hdrSplit },
    settings: { lens: false, contactShadows: false, horizonHaze: true }, onFatal: lost, onLost: lost,
  });
  const pipe = pipeline;
  ui.hdrPossible(pipe.hdr.possible);
  await files;
  untrack();
  load.complete('files');
  load.begin('world');
  await yieldToPaint();

  const canvas = pipe.renderer.domElement;
  const controls = new Controls(document.body, canvas, (dx, dy) => game?.rig.turn(dx, dy));
  const world = await World.create(scene, pipe, kit, tier, async (f) => {
    load.set('world', f);
    await yieldToPaint();
  });
  game = new Game(scene, pipe, tier, kit, world, saves, controls, ui, sound, import.meta.env.BASE_URL, __VERSION__);
  if (world.nextEnabled) await game.attachRigging(scene);
  game.hdrOverride = hdrParam;
  game.feel = new StormFeel(parseStormFeel(query));
  const play = game;
  pipe.setView(scene, play.rig.camera);
  let width = innerWidth, height = innerHeight;
  bindViewportResize(canvas, (w, h) => {
    width = w;
    height = h;
  });
  // The people arrive after the kits; a few steps of the sea settle the boats before anyone sees them.
  for (let i = 0; i < 300 && !play.peopleReady; i++) await new Promise((r) => setTimeout(r, 20));
  play.advance(1);
  play.prepareFrame(STEP, 1, width, height);
  load.complete('world');
  load.begin('warm');
  // Pace the sky's PMREM light bake before compiling shaders so neither piles behind the other on phones.
  await world.sky.prepareEnvironment(yieldToPaint);
  await pipe.prewarm({ includeHidden: true, sliceMs: 60, onProgress: (done, total) => load.set('warm', done / Math.max(1, total)) });
  play.render(STEP, 1, width, height);
  load.finish();

  loop = new EngineLoop({
    fixedStep: STEP,
    onFixedUpdate: (dt) => play.fixed(dt),
    onRender: (dt, alpha) => play.render(dt, alpha, width, height),
  });
  addEventListener('visibilitychange', () => {
    if (document.hidden) play.pause(true);
  });
  // The title has its own tune: it starts with the first tap, drag or key, wherever that lands.
  for (const type of ['pointerdown', 'click', 'keydown'] as const) addEventListener(type, () => sound.start(), { once: true });
  // Every button answers while the other thumb steers.
  delegateTaps(document.body);
  play.toTitle();
  loop.start();
  if (query.has('pilot')) play.pilotOn = true;

  // For automated sessions: read the story, and play on without drawing.
  Object.assign(window, {
    stormRescue: {
      version: __VERSION__, tier: tier.name, backend: pipe.backendName, game: play, loop, world,
      get gpuMs() { return pipe.gpuTimer?.total ?? 0; },
      get renderScale() { return pipe.governor.budget.renderScale; },
      get waterPro() { return world.waterProActive; },
      get next() { return world.nextEnabled; },
      get squall() { return world.squallEnabled; },
      gustAt: (x: number, z: number) => world.gustAt(x, z),
      get rigging() { return play.rigging?.state ?? null; },
      get hdr() { return pipe.hdr; },
      get feel() { return play.feel?.state ?? null; },
      get state() {
        const { story, boat, mode } = play;
        return {
          mode, stage: story.stage, route: story.route, saved: story.saved.length, aboard: [...story.aboard], picked: story.otherShip.length, elapsed: story.elapsed, lamp: story.lampOn,
          hull: boat.hull.health, x: boat.hull.position.x, z: boat.hull.position.z, speed: boat.hull.speed, music: sound.playing, panel: ui.panel, draws: pipe.stats.draws, triangles: pipe.stats.triangles,
          failed: pipe.failed, checkpoint: saves.checkpoint?.stage ?? null, endings: saves.data.endings,
        };
      },
      advance: (seconds: number) => play.advance(seconds),
      pilot: (on: boolean) => (play.pilotOn = on),
    },
  });
  document.documentElement.dataset.ready = 'true';
}

boot().catch((error: unknown) => {
  console.error(error);
  const text = document.getElementById('load-text');
  if (text) text.textContent = error instanceof Error ? error.message : 'Storm Rescue couldn’t start. Reload to try again.';
});
