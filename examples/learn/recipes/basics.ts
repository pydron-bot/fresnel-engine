import * as f from 'fresnel-engine';
import { PerspectiveCamera, Vector3, Quaternion } from 'three/webgpu';

/** Find the next call and see what a replay would offer after both jobs. */
export function nightShift() {
  const jobs: f.StoryJobDef[] = ['Open', 'Close'].map((id) => ({
    id,
    title: id,
    arc: 'night',
    reward: 100,
    stepCount: 1,
  }));
  const arc = f.storyArcOf(jobs[0]);
  return {
    available: f.storyArcRings(arc, 23),
    next: f.nextStoryJobInArc(jobs, arc, ['Open'], 0),
    again: f.storyReplayJob(jobs, ['Open', 'Close'], 1),
  };
}

/** Supply a different return point for each way the run can end. */
export function respawn() {
  const safeHouse = { x: 0, z: 0, heading: 0 };
  const life = new f.LifeCycleStateMachine({
    safeHouse,
    hospitalSteps: { ...safeHouse, x: 5 },
    policeSteps: { ...safeHouse, z: 5 },
  });
  life.triggerWasted();
  return { event: life.step(10), phase: life.phase };
}

/** Look halfway between two physics ticks, across the angle wrap at π. */
export function inBetween() {
  const pose = new f.InterpolatedPose();
  pose.commit(new Vector3(), new Quaternion(), 3);
  pose.capturePrevious();
  pose.commit(new Vector3(0, 0, 1), new Quaternion(), -3);
  return { position: pose.positionAt(0.5, new Vector3()), angle: f.lerpAngle(3, -3, 0.5) };
}

/** Stamp a track and check the vertical limits of a nearby obstacle. */
export function softGround() {
  const mud = new f.DeformableMudField({ resolution: 32, worldSize: 8 });
  mud.stamp(0, 0, 1, 0.2);
  const depth = mud.sampleDepth(0, 0);
  mud.dispose();
  const rock: f.CircleCollider = {
    id: 'rock',
    kind: 'circle',
    radius: 1,
    baseY: -0.3,
    height: 1,
    x: 1,
    z: 1,
    tag: 'stone',
  };
  return { depth, bottom: f.colliderMinY(rock), top: f.colliderMaxY(rock) };
}

/** Replay a short trace. The warm-up frame does not count towards the benchmark. */
export function frameTrace() {
  const trace = [16, 16, 17, 80];
  const hitches = f.emptyHitchCounts();
  const runner = new f.BenchmarkRunner();
  let label = '';
  runner.start([
    {
      id: 'turn',
      label: 'Corner',
      setup: () => {
        label = 'Corner';
      },
      warmupFrames: 1,
      measureFrames: trace.length,
    },
  ]);
  runner.recordFrame(42, 50);
  let table = '';
  for (const ms of trace) {
    f.addHitch(hitches, ms);
    const report = runner.recordFrame(ms, 54);
    if (report) table = f.formatBenchmarkTable(report);
  }
  return { label, hitches, p95: f.percentileSorted(trace, 0.95), table };
}

/** Convert a pointer at the centre of a 320 × 240 canvas into a point on the ground. */
export function aimAtGround() {
  const camera = new PerspectiveCamera(60, 320 / 240, 0.1, 80);
  camera.position.set(0, 3, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const target = { x: 0, z: 0 };
  const hit = f.groundUnderCursor(camera, 160, 120, 320, 240, target);
  return { hit, target };
}

/** Detach listeners when closing a game. Only disable browser gestures over the play surface. */
export function surface() {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const stop = f.blockBrowserGestures([canvas]);
  const off = f.bindViewportResize(canvas, (width, height) => {
    canvas.width = width;
    canvas.height = height;
  });
  f.invalidateSafeInsets();
  const tier = f.defaultTierFor(f.detectDevice());
  stop();
  off();
  canvas.remove();
  return { tier };
}

/** Clear a held input and steering history when a driver loses focus. */
export function letGo() {
  const source = f.emptyControlSource(['gas'], ['jump']);
  source.held.gas = true;
  const state = f.createDirectionalState();
  state.reversing = true;
  f.clearControlSource(source);
  f.resetDirectionalState(state);
  return { source, state };
}

/** Preview a control layout and the overlap zone for two pedals. */
export function pedals() {
  f.installControllerSkin();
  const pad = new f.TouchControls([{ id: 'jump', label: 'Jump' }]);
  const buttons = pad.root.querySelectorAll('button').length;
  const chord = f.computeClassicChord({ x: 80, y: 40, r: 20 }, { x: 80, y: 100, r: 30 });
  pad.dispose();
  return { buttons, chord };
}

/** Tune one setting in memory. Pass a storage backend to keep changes. */
export function tune() {
  const registry = new f.TuningRegistry(
    [{ key: 'speed', label: 'Speed', def: 4, min: 1, max: 8, step: 0.5, unit: 'm/s' }],
    { storageKey: 'walk', store: null },
  );
  const panel = f.createTuningPanel(registry, 'Walk');
  panel.show();
  registry.step('speed', 1);
  return { value: registry.format('speed'), visible: !panel.el.hidden };
}

/** Prepare an offline audio frame. Missing sample layers stay silent. */
export function rhythm() {
  const context = new OfflineAudioContext(1, 44100, 44100);
  const kit = new f.SoundKit();
  kit.frame(context, context.destination, 0, 0, 0, 1);
  f.playEngine(
    kit,
    'road',
    [
      { name: 'idle', hz: 30 },
      { name: 'drive', hz: 90 },
    ],
    60,
    0.7,
  );
  const noise = f.getNoiseBuffer(context);
  const pulse = f.pulseClarity({ onsets: Float32Array.from({ length: 64 }, (_, i) => i % 2), hop: 0.25 }, 0.5);
  return { noiseSeconds: noise.duration, pulse };
}

/** Offer a local recovery screen if graphics cannot restart. */
export function lostDevice() {
  const stores = f.recoveryStores();
  f.showRendererLost(document, {
    title: 'Graphics paused',
    text: 'Reopen the trail.',
    why: 'Device lost',
    actions: [{ label: 'Restart', run: () => location.reload() }],
  });
  return { message: document.body.innerText, storage: Object.keys(stores) };
}

/** Bind each choice to a separate user gesture in a game. The browser can refuse sharing. */
export async function scoreCard() {
  const report = 'Trail · 20 s';
  const copied = await f.copyText(report);
  const shared = await f.shareText('Finish', report);
  return { copied, shared };
}

/** Save the report as a file in response to a tap. */
export function saveScore() {
  const filename = 'score.txt';
  f.downloadText(filename, 'Trail · 20 s');
  return { filename };
}
