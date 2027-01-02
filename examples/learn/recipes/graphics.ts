import * as g from 'fresnel-engine/webgpu';
import * as f from 'fresnel-engine';
import * as t from 'three/webgpu';
import { Fn, cameraPosition, float, uniform, vec2, vec3, vec4, texture, uv, normalWorld, positionWorld } from 'three/tsl';

/** Ask for limits before creating the renderer. On WebGL the texture unit count decides the budget. */
export async function bindings() {
  g.installGpuLeakWorkarounds();
  const limits = await g.negotiateGpuLimits(24);
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const probe = g.PerfProbe.attach(renderer, { ringSize: 60 });
    probe.mark('Ready');
    const totals = g.copyPerfCounters(probe.snapshot());
    probe.detach();
    return {
      limits,
      gpu: g.isWebGpuBackend(renderer),
      bindings: g.stageBindingLimitOf(renderer),
      marks: totals.marks,
    };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** What textures take on the graphics card, before any of them is uploaded: a cube is six faces, mipmaps add a third. */
export function textureMemory() {
  const face = { width: 256, height: 256 };
  const picture = new t.Texture(face);
  const sky = new t.CubeTexture([face, face, face, face, face, face]);
  const glow = new t.DataTexture(new Uint16Array(64 * 64 * 4), 64, 64, t.RGBAFormat, t.HalfFloatType);
  const all = { picture, sky, glow };
  const bytes = Object.entries(all).map(([name, one]) => [name, g.estimateTextureBytes(one)] as const);
  for (const one of Object.values(all)) one.dispose();
  return Object.fromEntries(bytes);
}

/** Inspect a second world's empty resource books before putting anything into it. */
export async function worlds() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const home = g.WorldSlot.current(renderer);
    const other = g.WorldSlot.open(renderer);
    const size = other.run(() => other.size);
    other.free();
    return { home: home.active, size };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** Render one phone frame and record its counters. A single frame cannot measure steady performance. */
export async function firstFrame() {
  const scene = new t.Scene(),
    camera = new t.PerspectiveCamera(60, 2, 0.1, 500);
  const search = '?tier=phone&backend=webgl';
  const pipeline = await g.GamePipeline.create(scene, camera, {
    tier: g.tierFromUrlOrDevice(search),
    backend: g.backendFromUrl(search),
    autoResize: false,
  });
  try {
    pipeline.resize(320, 160);
    const sky = new g.GameSky(scene, pipeline);
    const profiler = new f.EngineProfiler({ pipeline, sky, open: false });
    const bench = new g.GameBenchmark(pipeline, { ctx: scene, ui: false });
    const recorder = f.SessionRecorder.start(
      'Trail',
      f.ENGINE_VERSION,
      pipeline,
      { renderer: pipeline.backendName },
      null,
    );
    sky.update(camera.position);
    pipeline.render(1 / 60);
    recorder?.event('start', 'First picture');
    const report = recorder?.report() ?? {};
    recorder?.dispose();
    profiler.dispose();
    sky.dispose();
    return { draws: pipeline.stats.draws, report: Object.keys(report), scenarios: bench.scenarios.length };
  } finally {
    await pipeline.release();
  }
}

/** Build a small atlas of a single box. Each view costs a render, so bake during loading. */
export async function atlas() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const model = new t.Mesh(new t.BoxGeometry(), new t.MeshBasicNodeMaterial());
    const atlas = g.bakeBlockImpostor(renderer, model, { angles: 4, cellSize: 32 });
    const batch = new g.BlockImpostorBatch(atlas, 12);
    const keys = Object.keys(atlas);
    batch.dispose();
    atlas.dispose();
    return keys;
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** A developer panel and frame capture share the same renderer. */
export async function counters() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const scene = new t.Scene(),
      camera = new t.PerspectiveCamera();
    const panel = g.buildFxPanel(renderer, scene, camera);
    const settings = { ...g.DEFAULTS };
    const edits: string[] = [];
    const diag = new g.Diagnostics(renderer, new g.GpuTimer(renderer), settings, (key) => edits.push(key));
    return { panel: Object.keys(panel), backend: diag.environment().backend };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** Store a baseline locally, read it and restore the previous one. No benchmark is run here. */
export function baselineReport() {
  const previous = g.loadBaseline();
  const report: g.BenchReport = {
    target: 'Phone',
    timestamp: new Date().toISOString(),
    version: f.ENGINE_VERSION,
    env: {
      backend: 'webgl',
      screen: screen.width + '×' + screen.height,
      window: innerWidth + '×' + innerHeight,
      dpr: devicePixelRatio,
      drawingBuffer: 'offscreen',
    },
    rows: [],
  };
  try {
    const saved = g.saveBaseline(report);
    return {
      saved,
      table: g.formatBenchReport(report, g.loadBaseline()),
      paused: g.formatPaused({ count: 1, ms: 520 }),
    };
  } finally {
    if (previous) g.saveBaseline(previous);
    else g.clearBaseline();
  }
}

/** Create a post chain and a separate, inactive late layer at half resolution. */
export async function layers() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const scene = new t.Scene(),
      camera = new t.PerspectiveCamera();
    const post = g.buildPost(g.createWorldQuery(), renderer, scene, camera, { ...g.DEFAULTS });
    const late = new g.LateLayerPassNode(
      {
        scene: new t.Scene(),
        sceneDepth: f.placeholderDepthNode(),
        sceneColor: null,
        resolutionScale: 0.5,
        active: false,
        forPrewarm: () => g.NO_SHADOW_HOLD,
      },
      camera,
      () => false,
    );
    g.setPostPrewarming(false);
    g.NO_SHADOW_HOLD();
    g.dropRenderObjects(renderer, [late]);
    late.dispose();
    post.dispose();
    return { halfScale: late.getResolutionScale(), post: Object.keys(post) };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** Build a post chain a piece at a time, with a frame of the game between two pieces. Ended early, it gives back what it made. */
export async function postInSteps() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const steps = g.buildPostSteps(g.createWorldQuery(), renderer, new t.Scene(), new t.PerspectiveCamera(), { ...g.DEFAULTS });
    const done: string[] = [];
    let step = steps.next();
    while (!step.done) {
      done.push(step.value);
      await new Promise(requestAnimationFrame);
      step = steps.next();
    }
    step.value.dispose();
    return { done };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** Prepare a motion-aware post graph. A real frame needs colour, depth and velocity from the same camera. */
export function optics() {
  const image = texture(new t.Texture()),
    depth = texture(new t.DepthTexture(64, 64)),
    velocity = texture(new t.Texture());
  const inv = uniform(new t.Matrix4());
  const dof = new g.CinematicDofNode(image, depth, inv, float(6), float(2.8), float(6), float(1), false);
  const tone = new g.LocalTonemapNode(image, image, float(1), float(0.5), false);
  const taa = new g.TaauNode(image, velocity, float(0.2));
  const history = g.buildTaaRejectionView(velocity, depth, inv);
  const upsample = g.upsampleByDepth(image, depth, vec2(64), float(3));
  const rate = new g.VariableRateShadingNode(image, depth);
  return [dof, tone, taa, history, upsample, rate].map((n) => n.isNode);
}

/** Compare warm and neutral white balance and build an output conversion. */
export function film() {
  const warm = g.kelvinWhiteBalanceGain(3400);
  const neutral = g.kelvinWhiteBalanceGain(6500);
  const out = g.applyColourSpaceAndWb(vec3(0.5), float(0), uniform(warm));
  return { warm, neutral, node: out.isNode };
}

/** Assemble two material responses and reduce specular shimmer on distant surfaces. */
export function material() {
  const direction = vec3(0, 1, 0);
  const paint = g.metamaterialPaintColor({ sunDir: direction, paintMode: float(1) });
  const reflector = g.retroreflectEmissive({ sunDir: direction, baseColor: paint, night: float(1) });
  const rim = g.silhouetteRimFeature(0xffffff);
  const mat = new t.MeshStandardNodeMaterial();
  mat.name = 'Helmet';
  g.keepSceneVelocity(mat);
  const rough = g.specularAaRoughness(float(0.4), normalWorld);
  const aa = g.applySpecularAa(rough, normalWorld, float(1));
  const brdf = g.dfgApprox(rough, float(0.5));
  return {
    material: g.label(mat),
    rim: Object.keys(rim),
    nodes: [reflector, aa, brdf, g.distantDetailFactor(10, 70)].map((n) => n.isNode),
  };
}

/** Advance the blue noise frame once. Inputs to hash and noise are two-dimensional nodes. */
export function dithering() {
  const map = g.blueNoiseTexture();
  g.advanceBlueNoise();
  const samples = [g.blueNoiseNode(), g.bayer4(uv()), g.fxHash(uv()), g.fxNoise(uv()), g.coniferFrondAlpha(uv())];
  return { width: map.image.width, terms: samples.map((s) => s.isNode) };
}

/** Build a compact set of procedural textures and inspect the hexagonal sampling weights. */
export async function surfaces() {
  const stone = g.makeCobble(64, 4);
  const maps = [
    stone.albedo,
    g.makeDetail(64).normal,
    g.makeGlow(64),
    g.makeRing(64),
    g.makeWaterNormals(64),
    g.seaFoamTexture(),
  ];
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const scene = new t.Scene(),
      camera = new t.PerspectiveCamera();
    const mat = new t.MeshBasicNodeMaterial();
    const stoneNode = texture(stone.albedo);
    let tapCount = 0;
    mat.colorNode = Fn(() => {
      const taps = g.hexTileTaps(uv(), vec2(0.01, 0), vec2(0, 0.01));
      tapCount = taps.length;
      return g.sampleHexTiled(stoneNode, uv(), vec3(0.4));
    })();
    const slab = new t.Mesh(new t.BoxGeometry(), mat);
    scene.add(slab);
    camera.position.z = 2;
    renderer.render(scene, camera);
    if (tapCount !== 3) throw Error('Expected a triangle of three tile samples.');
    return { widths: maps.map((m) => m.image.width), taps: tapCount };
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}

/** Give a low-detail proxy a wind field. The atlas must still be baked before drawing the tree. */
export function canopy() {
  const sourceGeo = new t.ConeGeometry(1, 2, 8);
  const tree = g.buildOctImpostor({
    sourceGeo,
    name: 'Pine',
    radius: 1.5,
    centerY: 0,
    bleedColor: 0x225522,
    wind: g.buildWind(),
    maxInstances: 8,
    deciduous: false,
  });
  const pyramid = new g.MaxDepthPyramid();
  const mesh = new t.Mesh(sourceGeo);
  const role = g.occlusionRole(mesh);
  const instances = tree.poseAttr.count;
  tree.dispose();
  return { instances, role: role ?? 'unassigned', pyramid: Object.keys(pyramid) };
}

/** Decode only bright stars. A real sky view texture comes from the atmosphere pass. */
export function night() {
  const stars = g.decodeStarCatalog(2);
  const night = g.buildNightSky(new t.Texture(), 1);
  const trails = g.buildContrailRenderer(1);
  const sun = g.blackbodyRgb(5800);
  const transmission = g.airTransmittance(float(0.6));
  const lookup = g.skyViewUv(vec3(0, 1, 0));
  return {
    count: stars.mag.length,
    sun,
    night: Object.keys(night),
    trails: Object.keys(trails),
    terms: [transmission.isNode, lookup.isNode],
  };
}

/** Put a Record button on a page you test on a phone. Its second tap saves a file for Studio's Profiler. */
export function record() {
  const recorder = new g.PerfRecorder({ backend: 'WebGPU', tier: 'phone' });
  const takeAway = g.attachRecordButton(recorder, { corner: 'bl' });
  document.querySelector<HTMLButtonElement>('[data-fresnel-record]')?.click();
  const recording = recorder.recording;
  // Or without the button, at a moment of your own:
  const trace = recorder.stop();
  g.downloadPerfRecording(trace, 'my-game');
  takeAway();
  return { recording, format: trace.format };
}

/** Heat over a dry road and rain that lights up in a car's headlights. Both start at zero and are fed once a frame. */
export function roadWeather() {
  const shimmer = g.createRoadShimmerUniforms();
  const road = new t.MeshStandardNodeMaterial();
  const feature = g.hotRoadShimmerFeature(shimmer, { camPos: cameraPosition, worldPos: positionWorld });
  g.fx(road).add(feature);

  const lamps = g.createHeadlightScatterUniforms(2);
  const lit = g.headlightScatterNode(positionWorld, lamps);
  const rain = new t.MeshBasicNodeMaterial({ transparent: true });
  rain.colorNode = vec3(0.6, 0.7, 0.8).add(lit.rgb);

  // Once a frame: how hot the road is, and where the nearest headlights point.
  const heat = g.computeRoadHeat({ sunY: 0.9, rain: 0, snow: 0, wetness: 0 });
  shimmer.update(1.5, heat);
  lamps.setCones([
    { x: 0, y: 0.7, z: 0, dx: 0, dy: -0.05, dz: 1, range: 28, cosOuter: Math.cos(0.45), r: 1, g: 0.95, b: 0.85, strength: 1 },
  ]);
  return { heat, feature: feature.id, headlights: lamps.maxCones, lit: lamps.uGain.value };
}
