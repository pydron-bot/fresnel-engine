/** Starts the game: files, renderer, world, first frame, title. */
import * as THREE from 'three/webgpu';
import { agxGradeNode, bindViewportResize, EngineLoop, LoadProgress, trackFetchProgress, yieldToPaint } from 'fresnel-engine';
import { installOffline } from 'fresnel-engine/offline';
import { backendFromUrl, GamePipeline } from 'fresnel-engine/webgpu';
import { Controls } from './input';
import { Game, STEP } from './game';
import { Kit } from './kit';
import { Saves } from './save';
import { GameSound } from './sound';
import { grade } from './look';
import { pickTier } from './tiers';
import { Ui } from './ui';

declare const __VERSION__: string;

async function boot(): Promise<void> {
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
  if (import.meta.env.PROD) void installOffline({ onChange: (s) => ui.updateReady(s.updateReady) });
  load.onChange((s) => ui.loading(s.fraction, s.text));
  ui.show('loading');

  const container = document.getElementById('game')!;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, innerWidth / Math.max(1, innerHeight), 0.55, 4200);
  const stopped = (why: string): void => {
    ui.stopped(`${why} Your progress is kept.`);
    sound.pause(true);
    loop?.stop();
  };
  let loop: EngineLoop | null = null;

  const untrack = trackFetchProgress(load, 'files', (url) => url.includes('.glb'));
  const kit = new Kit();
  const files = kit.load(`${import.meta.env.BASE_URL}models`, ['boat', 'coast', 'sea'], __VERSION__);
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: tier.engine, backend: backendFromUrl(), container, maxPixelRatioByTier: { [tier.engine]: tier.pixelRatio }, bloomStrength: 0.32,
    // A machine that can't keep up draws fewer pixels, without a hitch, and gets them back when it can.
    governor: { enabled: query.get('governor') !== '0', targetMs: tier.name === 'phone' ? 1000 / 30 : 1000 / 60 },
    toneMapNode: (hdr) => agxGradeNode(hdr, grade), settings: { lens: false }, onFatal: stopped, onLost: stopped,
  });
  await files;
  untrack();
  load.complete('files');
  load.begin('world');
  await yieldToPaint();

  const canvas = pipeline.renderer.domElement;
  const controls = new Controls(document.body, canvas, (dx, dy) => game?.rig.turn(dx, dy));
  game = new Game(scene, pipeline, tier, kit, saves, controls, ui, sound, import.meta.env.BASE_URL, __VERSION__);
  const play = game;
  pipeline.setView(scene, play.rig.camera);
  let width = innerWidth, height = innerHeight;
  bindViewportResize(canvas, (w, h) => {
    width = w;
    height = h;
  });
  // The people arrive after the kits; a few steps of the sea settle the boats before anyone sees them.
  for (let i = 0; i < 300 && !play.peopleReady; i++) await new Promise((r) => setTimeout(r, 20));
  play.advance(1);
  play.render(STEP, 1, width, height);
  load.complete('world');
  load.begin('warm');
  await pipeline.prewarm({ includeHidden: true, sliceMs: 60, onProgress: (done, total) => load.set('warm', done / Math.max(1, total)) });
  load.finish();

  loop = new EngineLoop({
    fixedStep: STEP,
    onFixedUpdate: (dt) => play.fixed(dt),
    onRender: (dt, alpha) => play.render(dt, alpha, width, height),
  });
  addEventListener('visibilitychange', () => {
    if (document.hidden) play.pause(true);
  });
  // The title has its own tune: it starts with the first tap or key, wherever that lands.
  // A phone call can stop all sound: the next tap or key brings it back.
  for (const type of ['click', 'keydown'] as const) addEventListener(type, () => sound.start());
  play.toTitle();
  loop.start();
  if (query.has('pilot')) play.pilotOn = true;

  // For automated sessions: read the story, and play on without drawing.
  Object.assign(window, {
    stormRescue: {
      version: __VERSION__, tier: tier.name, backend: pipeline.backendName, game: play, loop,
      get state() {
        const { story, boat, mode } = play;
        return {
          mode, stage: story.stage, route: story.route, saved: story.saved.length, aboard: [...story.aboard], picked: story.otherShip.length, elapsed: story.elapsed, lamp: story.lampOn,
          hull: boat.hull.health, x: boat.hull.position.x, z: boat.hull.position.z, speed: boat.hull.speed, music: sound.playing, panel: ui.panel, draws: pipeline.stats.draws, triangles: pipeline.stats.triangles,
          failed: pipeline.failed, checkpoint: saves.checkpoint?.stage ?? null, endings: saves.data.endings,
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
