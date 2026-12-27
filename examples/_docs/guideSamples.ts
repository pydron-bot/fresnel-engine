/**
 * Compiled code samples of docs/GUIDE.md.
 *
 * Every non-trivial snippet in the guide is a function here, so `npm run typecheck` (tsconfig.examples.json, run in
 * CI) fails when an API the guide shows changes. The functions are never called: this file is not a Vite build input
 * and no page imports it. `fresnel-engine` and `fresnel-engine/webgpu` resolve to `src/` through the `paths` of
 * tsconfig.examples.json, so the imports are exactly what a game writes.
 *
 * Keep each function in sync with the guide section named in its comment.
 */
import * as THREE from 'three/webgpu';
import { float, mix, screenUV, smoothstep, uniform, vec2, vec4 } from 'three/tsl';
import {
  AnimationStateMachine,
  AssetLibrary,
  AudioBus,
  BenchmarkRunner,
  CollisionWorld,
  DebrisSystem,
  DebugDiagnostics,
  DecalSystem,
  defineComponent,
  ENGINE_VERSION,
  EngineLoop,
  EngineProfiler,
  EventBus,
  FirstPersonViewModelRig,
  FlowFieldGrid,
  FoliageSystem,
  GameCameraRig,
  GameWorld,
  InputManager,
  MusicDirector,
  ParticleSystem,
  PointSpriteCloud,
  QualityManager,
  SaveStore,
  SceneManager,
  SeededRandom,
  SpatialHash2D,
  TerrainSystem,
  TouchControls,
  WaterSurface,
  WeatherSystem,
  WindField,
  steerSeparation,
  ActionInput,
  PAD,
  describeHitch,
  formatGameBenchReport,
  VirtualController,
  blockBrowserGestures,
  createTouchTuning,
  installControllerSkin,
  type ActionBindings,
  type GameScene,
  type GameSystem,
  type MusicDef,
  type QualityTier,
} from 'fresnel-engine';
import {
  MinimapRadar,
  RoadGraph,
  SidewalkCrowdSim,
  TrafficSystem,
} from 'fresnel-engine/urban';
import {
  AutopilotDriver,
  BoatActor,
  VehicleActor,
} from 'fresnel-engine/vehicles';
import {
  CharacterActor,
} from 'fresnel-engine/characters';
import {
  ShieldDomes,
  resolveHitscan,
  stepProjectile,
  type BallisticProjectile,
  type HitTarget,
  type WeaponSpec,
} from 'fresnel-engine/combat';
import {
  FormantVoice,
} from 'fresnel-engine/stylized';
import {
  cloneFeatures,
  createWorldQuery,
  CrestOcean,
  fx,
  fxNoise,
  GamePipeline,
  GameBenchmark,
  GameSky,
  toNodeMaterial,
  type PostEffect,
} from 'fresnel-engine/webgpu';
import {
  addPlanarReflection,
  addStylizedOutline,
  applyBandedRimShader,
  BroadcastPost,
  createReflectionPlane,
  createStylizedRimController,
  DynamicFlashLights,
  PrintedConstruction,
  setStylizedOutlineSize,
} from 'fresnel-engine/stylized';
import { compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from '../../tests/fixtures/nodeShaders';

// ---------------------------------------------------------------------------------------------------------------
// §1.3 A minimal game
// ---------------------------------------------------------------------------------------------------------------

export async function minimalGame(): Promise<void> {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.15, 900);

  // WebGPU where available, WebGL 2 backend otherwise (or with ?backend=webgl). Appends the canvas to <body>.
  const pipeline = await GamePipeline.create(scene, camera, {
    exposure: 1.0,
    onFatal: (msg) => console.error(msg), // device lost, context lost, frame errors
  });
  const sky = new GameSky(scene, pipeline, { hour: 16.5 });

  const heightAt = (x: number, z: number) => Math.sin(x * 0.04) * Math.cos(z * 0.04) * 2.2;
  const terrain = new TerrainSystem(scene, { size: 320, segments: 128, waterLevel: -4, heightAt });
  sky.clouds?.injectCloudShadows(terrain.material);

  const input = new InputManager();
  input.attach(pipeline.renderer.domElement);
  const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0));
  const rig = new GameCameraRig(camera, heightAt);
  let snap = input.poll();

  const loop = new EngineLoop({
    onFixedUpdate(dt) {
      car.update(dt, { throttle: snap.moveY, steer: snap.moveX, handbrake: snap.handbrake, boost: snap.boost }, sky.sunDir, sky.sunColor, sky.night);
    },
    onRender(dt, alpha) {
      snap = input.poll(dt);
      car.interpolate(alpha); // draw between the last two fixed steps
      rig.update(dt, { position: car.renderPosition, yaw: car.renderYaw, speed: car.speed }, snap.lookX, snap.lookY, snap.zoomDelta);
      sky.update(camera.position, dt);
      pipeline.render(dt);
    },
  });
  loop.start();
}

// ---------------------------------------------------------------------------------------------------------------
// §2.2 GamePipeline
// ---------------------------------------------------------------------------------------------------------------

export async function pipelineSetup(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<GamePipeline> {
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: 'medium', // default: ?tier= / ?preset= from the URL, else phone → 'phone', iPad → 'medium', else 'high'
    backend: 'auto', // 'webgl' forces three's WebGL 2 backend; default reads ?backend=webgl
    exposure: 1.05,
    bloomStrength: 0.36, // energy-conserving bloom mix = 0.3 × this; 0 turns bloom off
    settings: { grade: 'cinematic', aa: 'SMAA' }, // any key of src/webgpu/core/features.ts
    world: createWorldQuery({ heightAt: (x, z) => Math.sin(x * 0.03) * 3, waterY: 0 }),
    container: document.getElementById('game'), // default document.body; null = do not attach
  });
  console.info(pipeline.backendName, pipeline.info.backendWhy, pipeline.info.fellBack);
  return pipeline;
}

export function pipelinePerFrame(pipeline: GamePipeline, wetness: number, particles: ParticleSystem, dt: number): void {
  // Uniform-only settings apply immediately; CHAIN_KEYS ('ssr', 'aa', 'bloom', 'dof', …) rebuild the graph next frame.
  pipeline.set('exposure', 1.1);
  pipeline.setSsr(wetness > 0.3 ? 1 : 0);
  pipeline.setDof(1, /* focus distance, m */ 14);

  // Transparent/additive things must not write the depth/normal pre-pass (AO, SSR, fog read it).
  pipeline.hideFromPrePass(...particles.meshes);

  // `extra` overrides post inputs for this frame (fog multiplier, underwater amount, focus …).
  pipeline.render(dt, undefined, { fogMul: 0.6 });

  const { draws, triangles } = pipeline.stats;
  if (draws > 400) console.warn(`${draws} draws, ${triangles} triangles`);
}

export function cutsceneView(pipeline: GamePipeline, roomScene: THREE.Scene, roomCam: THREE.PerspectiveCamera, gameScene: THREE.Scene, gameCam: THREE.PerspectiveCamera, inRoom: boolean): void {
  // Renders another scene/camera through the same chain from the next frame (the chain is rebuilt).
  pipeline.setView(inRoom ? roomScene : gameScene, inRoom ? roomCam : gameCam);
}

// ---------------------------------------------------------------------------------------------------------------
// §2.3 Quality tiers
// ---------------------------------------------------------------------------------------------------------------

export function qualityTiers(pipeline: GamePipeline, params: URLSearchParams): QualityManager {
  // The game's look is an explicit override: setQuality() re-applies it after the tier preset.
  const LOOK = { grade: 'cinematic' };
  const quality = new QualityManager({
    initial: pipeline.tier,
    adaptive: params.get('adaptive') !== '0',
    notifyInitial: false,
    onChange: (tier: QualityTier, reason) => {
      pipeline.setQuality(tier, LOOK);
      console.info(`quality → ${tier} (${reason})`);
    },
  });
  // call quality.sample(frameMs) once per rendered frame; quality.setTier('low') from a menu
  return quality;
}

// ---------------------------------------------------------------------------------------------------------------
// §2.4 GameSky
// ---------------------------------------------------------------------------------------------------------------

export function skySetup(scene: THREE.Scene, pipeline: GamePipeline, weather: WeatherSystem, wind: WindField): GameSky {
  const sky = new GameSky(scene, pipeline, {
    hour: 17.4,
    cloudCoverage: 0.3,
    shadowMapSize: 2048, // 0 = no sun shadows; default 1024 on phone/low tiers, else 2048
    shadowHalfSpan: 58, // camera-centred shadow frustum half-size, m
    autoExposure: false, // true: exposure follows sky luminance
  });
  // Per frame, before pipeline.render():
  sky.rain = weather.rainIntensity;
  sky.wind = wind.strength;
  sky.cloudCoverage = 0.3 + 0.5 * weather.rainIntensity;
  return sky;
}

// ---------------------------------------------------------------------------------------------------------------
// §2.5 Node materials vs classic materials
// ---------------------------------------------------------------------------------------------------------------

export function materialChoices(scene: THREE.Scene, sky: GameSky, flashes: DynamicFlashLights, gltfRoot: THREE.Object3D): void {
  // Node material: takes shaderfx features (cloud shadows, flash lights, your own).
  const ground = new THREE.MeshStandardNodeMaterial({ color: 0x6d7a5e, roughness: 0.92 });
  sky.clouds?.injectCloudShadows(ground);
  flashes.injectMaterial(ground);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), ground));

  // Classic material: WebGPURenderer converts it when it first draws it. It renders, keeps `emissiveNode`
  // (flash lights work), but cannot take features (fx() requires a node material).
  const crate = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
  flashes.injectMaterial(crate);

  // GLTFLoader returns classic materials: convert the ones you want to extend.
  gltfRoot.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const node = toNodeMaterial<THREE.MeshStandardNodeMaterial>(mesh.material);
    sky.clouds?.injectCloudShadows(node);
    mesh.material = node;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// §2.6 shaderfx features
// ---------------------------------------------------------------------------------------------------------------

export function wetFeature(material: THREE.MeshStandardNodeMaterial): { wetness: { value: number } } {
  const wetness = uniform(0); // a TSL uniform: change `.value` at runtime, no recompile
  fx(material).add({
    id: 'my-wet',
    slots: {
      // Each slot receives the node so far (three's default or the previous feature's) and returns the new one.
      color: (prev) => vec4(prev.rgb.mul(mix(float(1), float(0.55), wetness)), prev.a),
      roughness: (prev) => mix(prev, float(0.08), wetness),
    },
  });
  return { wetness };
}

export function featureLifecycle(material: THREE.MeshStandardNodeMaterial): THREE.MeshStandardNodeMaterial {
  const set = fx(material);
  set.add({ id: 'grime', slots: { color: (prev) => vec4(prev.rgb.mul(fxNoise(vec2(screenUV.x, screenUV.y).mul(40)).mul(0.3).add(0.7)), prev.a) } });
  console.info(set.ids(), set.slots()); // ['grime'], [['grime', ['color']]]
  set.remove('grime'); // slots are rebuilt from the material's own nodes: nothing is left behind

  // Material.clone() copies the composed nodes but not the feature list: carry it explicitly.
  const copy = material.clone();
  cloneFeatures(material, copy);
  return copy;
}

// ---------------------------------------------------------------------------------------------------------------
// §2.7 Custom post effects
// ---------------------------------------------------------------------------------------------------------------

export function postEffects(pipeline: GamePipeline): { damage: { value: number } } {
  const damage = uniform(0);

  // A red vignette that grows with `damage`, applied in linear light.
  const hurt: PostEffect = (input, ctx) => {
    const lin = ctx.toLinear(input.rgb);
    const edge = smoothstep(0.25, 0.75, screenUV.sub(0.5).length()).mul(damage);
    return vec4(ctx.toDisplay(mix(lin, lin.mul(vec4(1.0, 0.25, 0.2, 1).rgb), edge)), 1);
  };
  pipeline.addPostEffect('hurt', hurt, /* order */ 10);

  // An effect that reads the image at other UVs needs a texture: ctx.toTexture() reuses the AA output when it is one,
  // else makes a render-to-texture copy owned by the chain (one extra full-screen pass).
  pipeline.addPostEffect('wobble', (input, ctx) => {
    const tex = ctx.toTexture(input);
    const uv = screenUV.add(vec2(screenUV.y.mul(40).sin().mul(0.002), 0));
    return tex.sample(uv);
  }, 20);

  console.info(pipeline.postEffectIds); // ['hurt', 'wobble']
  pipeline.removePostEffect('wobble');
  return { damage };
}

// ---------------------------------------------------------------------------------------------------------------
// §2.8 GPU limits
// ---------------------------------------------------------------------------------------------------------------

export function instancedStateAttributes(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  // Four per-instance floats in ONE vertex buffer instead of four (WebGPU: at most 8 vertex buffers per pipeline;
  // position/normal/uv, instanceMatrix and instanceColor already use 5).
  const state = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 4), 4, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aBrake', new THREE.InterleavedBufferAttribute(state, 1, 0));
  geometry.setAttribute('aSiren', new THREE.InterleavedBufferAttribute(state, 1, 1));
  geometry.setAttribute('aSteer', new THREE.InterleavedBufferAttribute(state, 1, 2));
  geometry.setAttribute('aLight', new THREE.InterleavedBufferAttribute(state, 1, 3));
  return new THREE.InstancedMesh(geometry, material, count);
}

/** Vertex buffers a mesh binds: one per distinct (interleaved) buffer, + instanceMatrix (+ instanceColor). */
export function vertexBufferCount(mesh: THREE.Mesh): number {
  const sources = new Set<unknown>();
  for (const a of Object.values(mesh.geometry.attributes)) {
    const ia = a as THREE.InterleavedBufferAttribute;
    sources.add(ia.isInterleavedBufferAttribute ? ia.data : a);
  }
  const inst = mesh as THREE.InstancedMesh;
  return sources.size + (inst.isInstancedMesh ? 1 + (inst.instanceColor ? 1 : 0) : 0);
}

/** In a Vitest test (Node, no GPU): build the material to WGSL and GLSL and count what it binds. */
export function shaderLimitCheck(mesh: THREE.Mesh, scene: THREE.Scene, camera: THREE.Camera) {
  compileNodeMaterial(mesh, scene, camera, 'glsl'); // throws on TSL errors for the WebGL 2 backend
  const wgsl = compileNodeMaterial(mesh, scene, camera, 'wgsl');
  return {
    buffers: vertexBufferCount(mesh), // expect ≤ 8
    vertexInputs: wgslVertexInputs(wgsl.vertex), // @location inputs (WebGPU default limit 16)
    fragmentTextures: wgslTextureBindings(wgsl.fragment), // expect ≤ 16 (the default per-stage limit)
  };
}

// ---------------------------------------------------------------------------------------------------------------
// §2.9 The TSL library: stylized toolkits
// ---------------------------------------------------------------------------------------------------------------

export function flashLightsSample(camera: THREE.Camera, terrainMat: THREE.MeshStandardNodeMaterial, dt: number, time: number): DynamicFlashLights {
  const flashes = new DynamicFlashLights();
  flashes.injectMaterial(terrainMat); // once per material (idempotent)
  // A decaying burst: position, colour, power, reach (m), duration (s), flicker.
  flashes.flash(0, 2, 0, '#62f4ff', 2.0, 10, 0.25, 'electric');
  // A light for this frame only (projectile, torch); cleared by update().
  flashes.addFrameLight(4, 1, 0, '#ff8833', 1.4, 5.5, 'fire', 7);
  flashes.update(camera, dt, time); // after moving the camera, before rendering
  return flashes;
}

export function signOffLook(fighter: THREE.Object3D, fighterMat: THREE.MeshLambertNodeMaterial, flashes: DynamicFlashLights): void {
  const rim = createStylizedRimController(0xbfd8ff, 0.58, 0.72);
  const wear = { value: 0 }; // 0 = clean, 1 = heavy signal damage
  applyBandedRimShader(fighterMat, rim, { wear, flashes });
  setStylizedOutlineSize(innerHeight);
  addStylizedOutline(fighter, 0x07060c);
  const floor = createReflectionPlane([0, 1, 0], 0, 1.8);
  floor.strength.value = 0.55;
  addPlanarReflection(fighter, floor);
}

export async function broadcastSample(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): Promise<void> {
  const pipeline = await GamePipeline.create(scene, camera, {
    // BroadcastPost does its own bloom and grading in linear light: run the pipeline without a tone curve.
    settings: { toneMap: 'none', bloom: 'off', grade: 'off', lens: false, hdrClamp: 64 },
  });
  const post = new BroadcastPost();
  pipeline.addPostEffect('broadcast', post.effect());
  post.shock = 0.7;
  post.impact = 0.8;
  post.update(performance.now()); // push the fields into the uniforms
  pipeline.render(dt);
}

export function printedAndShields(scene: THREE.Scene, model: THREE.Object3D, heightAt: (x: number, z: number) => number, progress01: number, time: number, dt: number): void {
  const printed = new PrintedConstruction(model.clone(), '#5ff4ff', { glow: 3 });
  scene.add(printed.root);
  printed.setProgress(progress01, time);

  const shields = new ShieldDomes({ color: '#72f0ff', heightAt });
  scene.add(shields.group);
  shields.sync([{ id: 'base-1', x: 0, z: 0, radius: 14, charge: 0.85, up: true }], time, dt);
}

export function openSea(boatX: number, boatZ: number, time: number): number {
  // CPU wave sampling that matches the TSL surface (boats, buoyancy, predators).
  const ocean = new CrestOcean({ waterLevel: -0.35, chopScale: 0.45 });
  return ocean.sample(boatX, boatZ, time).height;
}

// ---------------------------------------------------------------------------------------------------------------
// §3.1 EngineLoop and render interpolation
// ---------------------------------------------------------------------------------------------------------------

export function loopWithInterpolation(world: GameWorld, car: VehicleActor, boat: BoatActor, pipeline: GamePipeline, sky: GameSky, camera: THREE.Camera): EngineLoop {
  const loop = new EngineLoop({
    fixedStep: 1 / 60, // simulation step, s
    maxFrameDt: 0.1, // longer frames are clamped (tab switch)
    maxSubSteps: 5, // spiral-of-death guard
    onFixedUpdate(dt) {
      world.fixedUpdate(dt); // physics, AI, timers
    },
    onRender(dt, alpha, emaMs) {
      car.interpolate(alpha);
      boat.interpolate(alpha);
      world.renderUpdate(dt, alpha);
      sky.update(camera.position, dt);
      pipeline.render(dt);
      if (emaMs > 20) console.debug(`slow frame average: ${emaMs.toFixed(1)} ms`);
    },
  });
  loop.start();
  return loop;
}

export function teleport(car: VehicleActor): void {
  car.position.set(10, 0, 10);
  car.yaw = Math.PI / 2;
  car.resetInterpolation(); // otherwise the jump is smeared across one rendered frame
}

// ---------------------------------------------------------------------------------------------------------------
// §3.2 GameWorld ECS
// ---------------------------------------------------------------------------------------------------------------

interface Health { current: number; max: number }
const Health = defineComponent<Health>('health');
const Position = defineComponent<{ x: number; z: number }>('position');

export function ecsSample(): GameWorld {
  const world = new GameWorld();
  const player = world.createEntity();
  world.addComponent(player, Position, { x: 0, z: 0 });
  world.addComponent(player, Health, { current: 60, max: 100 });

  const scratch: number[] = []; // reused by queryInto: no per-frame allocation
  const regen: GameSystem = {
    name: 'regen',
    fixedUpdate(dt, w) {
      // Typed payload, no casts; `also` filters to entities that have Position too.
      w.each(Health, (_id, hp) => { hp.current = Math.min(hp.max, hp.current + 2 * dt); }, [Position]);
      for (const id of w.queryInto([Health, Position], scratch)) {
        if (w.getComponent(id, Health)!.current <= 0) w.destroyEntity(id);
      }
    },
  };
  world.addSystem(regen);
  return world; // loop: world.fixedUpdate(dt) / world.renderUpdate(dt, alpha); world.dispose() at the end
}

// ---------------------------------------------------------------------------------------------------------------
// §3.3 SceneManager
// ---------------------------------------------------------------------------------------------------------------

interface Ctx { scene: THREE.Scene; assets: AssetLibrary }

export async function scenesSample(ctx: Ctx): Promise<SceneManager<Ctx>> {
  const scenes = new SceneManager<Ctx>(ctx);
  const menu: GameScene<Ctx> = {
    id: 'menu',
    onEnter(c) { c.scene.background = new THREE.Color(0x101820); },
    onExit(c) { c.scene.background = null; },
  };
  const match: GameScene<Ctx> = {
    id: 'match',
    // Runs while 'menu' is still active; an abort means a newer transition superseded this one.
    async load(c, signal) {
      await c.assets.loadManifest('./assets/models/', ['arena', 'bot']);
      if (signal.aborted) return;
    },
    onEnter(c) { const arena = c.assets.clone('arena'); if (arena) c.scene.add(arena); },
    onFixedUpdate(dt) { void dt; },
    onExit() { /* remove what onEnter added */ },
  };
  scenes.register(menu).register(match);
  scenes.switchTo('menu');
  await scenes.transitionTo('match'); // resolves null if superseded; rejects (menu stays) if load() throws
  scenes.back(); // history: back to 'menu'
  return scenes; // loop: scenes.fixedUpdate(dt) / scenes.renderUpdate(dt, alpha)
}

// ---------------------------------------------------------------------------------------------------------------
// §3.4 EventBus, SaveStore, SeededRandom
// ---------------------------------------------------------------------------------------------------------------

export function eventsSample(): void {
  type GameEvents = { hit: { targetId: number; damage: number }; checkpoint: { gate: number; time: number } };
  const bus = new EventBus<GameEvents>();
  const off = bus.on('hit', ({ targetId, damage }) => console.info(targetId, damage));
  bus.once('checkpoint', ({ gate }) => console.info('first gate', gate));
  bus.emit('hit', { targetId: 4, damage: 35 });
  off();
}

export function saveSample(): void {
  // v2 renamed `best` to `bestLap`: migrate v1 saves instead of resetting them.
  const store = new SaveStore('my-game', 2, { bestLap: 999, unlocked: [] as number[] }, {
    migrate: (old, fromVersion) => (fromVersion === 1 ? { bestLap: Number(old.best ?? 999) } : null),
  });
  const data = store.data; // deep copy; mutating it does not touch the store
  data.unlocked.push(3);
  store.save({ unlocked: data.unlocked, bestLap: 41.7 });
  if (!store.persisted) console.warn('save failed', store.lastError); // quota / private mode
}

export function randomSample(): number {
  const rng = new SeededRandom(1234);
  const spread = rng.range(-0.02, 0.02);
  const debrisRng = rng.fork(7); // independent child stream, same for the same parent state + seed
  const saved = rng.getState();
  const a = rng.next();
  rng.setState(saved);
  console.assert(rng.next() === a); // replayable
  return spread + debrisRng.int(10);
}

// ---------------------------------------------------------------------------------------------------------------
// §3.5 Input and touch
// ---------------------------------------------------------------------------------------------------------------

export function inputSample(canvas: HTMLCanvasElement, toggleCamera: () => void, dt: number): { moveX: number; moveY: number; firing: boolean } {
  const input = new InputManager();
  input.attach(canvas);
  const snap = input.poll(dt); // dt scales gamepad look
  if (input.consumeEdge('KeyR')) console.info('reload'); // physical key code…
  if (input.isDown('shift')) console.info('sprint'); // …or a legacy name ('shift' = ShiftLeft | ShiftRight)

  const touch = new TouchControls(
    [
      { id: 'fire', label: 'Fire', hold: true, accent: true },
      { id: 'jump', label: 'Jump', hold: true },
      { id: 'cam', label: 'Cam', onPress: toggleCamera },
    ],
    { autoShowOnTouch: true, bottomOffsetPx: 20 },
  );
  const moveX = THREE.MathUtils.clamp(snap.moveX + touch.state.moveX, -1, 1);
  const firing = !!touch.state.holds.fire;
  return { moveX, moveY: THREE.MathUtils.clamp(snap.moveY + touch.state.moveY, -1, 1), firing };
}

// §3.5 The virtual-controller system (src/input)
type Hold = 'fire' | 'handbrake' | 'sprint' | 'boost';
type Press = 'shoot' | 'use' | 'pause';

export function virtualControllerSample(canvas: HTMLCanvasElement, car: VehicleState, dt: number): void {
  const bindings: ActionBindings<Hold, Press> = {
    holds: ['fire', 'handbrake', 'sprint', 'boost'],
    presses: ['shoot', 'use', 'pause'],
    keyboard: {
      up: ['KeyW', 'ArrowUp'],
      down: ['KeyS', 'ArrowDown'],
      left: ['KeyA', 'ArrowLeft'],
      right: ['KeyD', 'ArrowRight'],
      bindings: [
        { codes: ['Space'], hold: 'handbrake' },
        { codes: ['Space'], hold: 'fire', press: 'shoot', context: 'foot' }, // Space fires only on foot
        { codes: ['ShiftLeft', 'ShiftRight'], hold: ['sprint', 'boost'] },
        { codes: ['KeyE'], press: 'use' },
        { codes: ['Escape'], press: 'pause' },
      ],
      preventDefault: ['Space', 'ArrowUp', 'ArrowDown'],
      contextResetKeys: ['Space'],
    },
    mouse: { primary: { press: 'shoot', hold: 'fire' } },
    gamepad: {
      buttons: [
        { button: PAD.A, hold: ['handbrake', 'sprint'], nav: 'confirm' },
        { button: PAD.B, nav: 'back' },
        { button: PAD.X, hold: 'fire', press: 'shoot' },
        { button: PAD.Y, press: 'use' },
        { button: PAD.START, press: 'pause' },
      ],
      contextResetButtons: [PAD.A, PAD.X],
    },
    vehicle: { handbrake: 'handbrake', boost: 'boost' },
    move: { sprint: 'sprint' },
    contextResetHolds: ['fire'],
    contextResetPresses: ['shoot', 'use'],
  };
  const tune = createTouchTuning('mygame.tune', window.localStorage);
  tune.load();
  tune.setEnabled(new URLSearchParams(location.search).has('debug'));
  const input = new ActionInput(bindings, window, { tuning: tune.values, context: 'foot' });
  input.attachMouse(canvas);

  installControllerSkin(); // the neutral skin; a game passes its own CSS
  const pad = new VirtualController<Hold, Press>({
    root: document.body,
    out: input.touch,
    tuning: tune,
    modes: ['foot', 'car'],
    stick: { roles: { foot: 'walk', car: 'drive' }, walk: { walkSpeed: 2.4, runSpeed: 6, sprint: 'sprint' } },
    aim: { modes: ['foot'], tapPress: 'shoot' },
    pedals: { modes: ['car'], hand: 'handbrake', gas: { label: 'GAS', icon: '' }, brake: { label: 'BRAKE', icon: '' }, handPedal: { label: 'HAND', icon: '' } },
    buttons: [
      { id: 'fire', className: 'vc-slot-1', html: '<b>FIRE</b>', modes: ['foot'], press: 'shoot', hold: 'fire' },
      { id: 'use', className: 'vc-slot-3', html: '<b>USE</b>', press: 'use' },
      { id: 'nos', className: 'vc-slot-6', html: '<b>NOS</b>', modes: ['car'], hold: 'boost' },
    ],
  });
  pad.layer.dataset.visible = String(input.lastDevice === 'touch');
  input.addResetHook(() => pad.reset());
  blockBrowserGestures([canvas, pad.layer]);

  // Per frame / sim step:
  input.pollGamepad();
  if (input.consume('pause') % 2 === 1) input.resetAll();
  const driving = input.context === 'car';
  if (input.consumeOnce('use')) {
    input.setContext(driving ? 'foot' : 'car');
    input.resetContextActions();
    pad.setMode(input.context);
  }
  const controls = input.readVehicle(car, dt); // touch stick = point-to-steer (input.steering = 'point')
  const move = input.readMove(); // { x, y (screen-up), sprint }
  const aim = input.readAim(); // { x, y, active, fire (twin-stick), release (throw) }
  const firing = input.isHeld('fire') || aim.fire || input.consumeOnce('shoot');
  console.info(controls.throttle, move.x, firing, tune.summary());
}

// ---------------------------------------------------------------------------------------------------------------
// §4 World systems
// ---------------------------------------------------------------------------------------------------------------

export function outdoorWorld(scene: THREE.Scene, pipeline: GamePipeline, sky: GameSky, camera: THREE.Camera): (dt: number, time: number) => void {
  const heightAt = (x: number, z: number) => Math.sin(x * 0.03) * Math.cos(z * 0.03) * 3 - 1;
  const wind = new WindField();
  const terrain = new TerrainSystem(scene, { size: 420, segments: 192, waterLevel: 0, heightAt });
  const water = new WaterSurface(scene, { size: 96, segments: 96, waterLevel: 0, center: [36, 28], heightAt });
  const foliage = new FoliageSystem(scene, wind, { heightAt, waterLevel: 0, treeCount: 280, grassCount: 4000, exclude: (x, z) => Math.hypot(x - 36, z - 28) < 34 });
  const weather = new WeatherSystem(scene, 520, 380);
  const particles = new ParticleSystem(scene, 420, 420);
  const decals = new DecalSystem(scene, 320);
  sky.clouds?.injectCloudShadows(terrain.material);
  pipeline.hideFromPrePass(decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
  water.hideInReflection(foliage.grassMesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
  weather.setMode('rain');

  // Each frame (dt, time):
  return (dt, time) => {
    wind.update(dt);
    weather.update(dt, camera.position, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
    terrain.setWetness(weather.wetness);
    terrain.setSnowCover(weather.snowCover);
    sky.rain = weather.rainIntensity;
    sky.wind = wind.strength;
    foliage.setLighting(sky.sunDir, sky.sunColor, sky.night);
    water.update(time, wind.strength, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog, weather.rainIntensity);
    particles.update(dt, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
    decals.update(dt);
  };
}

export function vfxSample(scene: THREE.Scene, particles: ParticleSystem, decals: DecalSystem, terrain: TerrainSystem, x: number, y: number, z: number): PointSpriteCloud {
  particles.burst({ x, y, z, count: 16, colorStart: 0xffd26a, colorEnd: 0xff5a1a, additive: true });
  const n = terrain.normalAt(x, z);
  decals.spawn({ kind: 'scorch', x, y: y + 0.02, z, nx: n.x, ny: n.y, nz: n.z, width: 3, life: 24 });

  // THREE.Points draw 1 px wide on WebGPU: use world-sized sprites instead.
  const embers = new PointSpriteCloud(64, { color: 0xffb347, size: 0.09, additive: true, glow: true });
  embers.positions.set([x, y + 1, z], 0);
  embers.count = 1;
  embers.commit();
  scene.add(embers.mesh);
  return embers;
}

// ---------------------------------------------------------------------------------------------------------------
// §5 Physics, actors, combat
// ---------------------------------------------------------------------------------------------------------------

export function collisionSample(px: number, pz: number, dirX: number, dirZ: number): void {
  const collision = new CollisionWorld(16); // cell size, m
  collision.addBoxCenter('wall-1', 10, 0, 6, 2, 'wall', 1.2, 0); // id, cx, cz, width, depth, tag, height, baseY
  collision.addCircle('pillar-1', -8, 4, 1.2, 'pillar', 5, 0);
  collision.addOrientedBox('car-1', 3, 3, 2, 4.4, 0.6, 'vehicle', 1.5, 0);

  const res = collision.resolveCircle(px, pz, 0.55); // wall sliding
  const swept = collision.resolveSweptCircle(px, pz, res.x + 3, res.z, 0.55); // no tunnelling
  const hit = collision.raycast(swept.x, swept.z, dirX, dirZ, 45);
  if (hit) console.info(hit.dist, hit.normalX, hit.normalZ, hit.hitTag);
  const hit3 = collision.raycast3D(px, 1.6, pz, dirX, -0.1, dirZ, 60, ['wall', 'vehicle']); // respects heights
  if (hit3) console.info(hit3.y, hit3.collider.id);
}

export function actorsSample(scene: THREE.Scene, heightAt: (x: number, z: number) => number, water: WaterSurface, sky: GameSky, wind: WindField, collision: CollisionWorld, time: number, dt: number, rig: GameCameraRig): void {
  const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0), /* waterLevel */ 0);
  const boat = new BoatActor(scene, (x, z, t, w) => water.waveHeightAt(x, z, t, w), heightAt, new THREE.Vector3(30, 0, 30), 0);
  const hiker = new CharacterActor(scene, heightAt, new THREE.Vector3(4, 0, 4));

  // Fixed step:
  const crashed = car.update(dt, { throttle: 1, steer: 0, handbrake: false, boost: false }, sky.sunDir, sky.sunColor, sky.night, [], collision);
  boat.update(dt, time, wind.strength, sky.night, { throttle: 0.6, steer: 0.1, boost: false });
  hiker.update(dt, time, { moveX: 0, moveY: 1, cameraYaw: rig.yaw, sprint: false, jump: false }, collision);
  if (crashed) hiker.triggerRagdoll(new THREE.Vector3(0, 0.7, 1), 9);
  car.setPaintMode('retro-rally white');
}

export function debrisSample(scene: THREE.Scene, heightAt: (x: number, z: number) => number, collision: CollisionWorld, dt: number): void {
  const rng = new SeededRandom(99);
  const debris = new DebrisSystem(scene, { maxChunks: 256, heightAt, rng });
  debris.spawnExplosion({ x: 0, y: 1, z: 0, count: 16, color: 0x626c76 });
  debris.update(dt, collision); // chunks bounce off CollisionWorld walls
}

export function combatSample(shooter: HitTarget, targets: HitTarget[], collision: CollisionWorld, heightAt: (x: number, z: number) => number, rocket: WeaponSpec, dt: number): void {
  const shot = resolveHitscan(shooter.x, shooter.y + 1.5, shooter.z, 0, 0, 1, 80, shooter.id, shooter.team, targets, collision);
  if (shot.hitKind === 'target') console.info('hit', shot.targetId, shot.dist);

  const p: BallisticProjectile = {
    ownerId: shooter.id, team: shooter.team, weapon: rocket,
    x: shooter.x, y: shooter.y + 1.5, z: shooter.z, vx: 0, vy: 2, vz: rocket.speed,
    life: 4, bouncesLeft: rocket.bounces, exploded: false,
  };
  // Swept against targets and walls; splash damage needs line of sight. Returns hits when it explodes.
  const splash = stepProjectile(p, dt, heightAt, targets, collision);
  for (const h of splash ?? []) console.info(h.targetId, h.damage);
}

// ---------------------------------------------------------------------------------------------------------------
// §6 AI
// ---------------------------------------------------------------------------------------------------------------

export function roadsAndTraffic(scene: THREE.Scene, heightAt: (x: number, z: number) => number, player: THREE.Vector3, collision: CollisionWorld, dt: number, simTime: number): void {
  const graph = RoadGraph.createGrid({ cols: 6, rows: 6, spacing: 48 });
  const path = graph.findPath(0, graph.nodes.length - 1); // A* node ids
  const route = graph.findRoutePoints(player.x, player.z, 120, 80); // polyline for a GPS line
  console.info(path.length, route.length);

  const rng = new SeededRandom(42);
  const traffic = new TrafficSystem(scene, graph, 24, heightAt, { parkedCount: 6, rng: () => rng.next() });
  const crowd = new SidewalkCrowdSim(graph, 60, { seed: 7 });
  traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId); // cars yield to crossings

  traffic.update(dt, simTime, player, /* night */ 0, collision);
  const events = crowd.update(dt, simTime, 17.5, 0, { x: player.x, z: player.z, inCar: false, alive: true }, [], null, collision);
  for (const e of events) console.info(e);
  for (const ev of traffic.consumeEvents()) console.info(ev);
}

export function autopilotSample(car: VehicleActor, collision: CollisionWorld, dt: number, goalX: number, goalZ: number, sunDir: THREE.Vector3, sunColor: THREE.Color): void {
  const autopilot = new AutopilotDriver({ rayRange: 17, cruiseThrottle: 0.86, allowBoost: true });
  const input = autopilot.update({ dt, x: car.position.x, z: car.position.z, yaw: car.yaw, speed: car.speed, targetX: goalX, targetZ: goalZ, collision });
  car.update(dt, input, sunDir, sunColor, 0, [], collision);
}

export function flowFieldSample(collision: CollisionWorld, bots: { x: number; z: number }[], goalX: number, goalZ: number): void {
  const flow = new FlowFieldGrid({ minX: -80, minZ: -80, maxX: 80, maxZ: 80, cellSize: 2 });
  flow.bakeFromCollision(collision, 0.65);
  flow.computeField(goalX, goalZ); // once per goal change, not per agent
  const near: { x: number; z: number }[] = [];
  const hash = new SpatialHash2D(3);
  hash.rebuild(bots);
  for (const b of bots) {
    const dir = flow.sample(b.x, b.z);
    const push = steerSeparation(b.x, b.z, hash.queryInto(b.x, b.z, 3, near, b), 3, 6);
    b.x += (dir.x * 4 + push.x) * (1 / 60);
    b.z += (dir.z * 4 + push.z) * (1 / 60);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// §7 Assets and animation
// ---------------------------------------------------------------------------------------------------------------

export async function assetsSample(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): Promise<void> {
  const assets = new AssetLibrary();
  const loaded = await assets.loadManifest('./assets/models/', ['hero', 'crate', 'rifle']); // missing files are skipped
  if (!loaded.includes('hero')) return;

  const crate = assets.clone('crate', { cloneMaterials: true, castShadow: true });
  const hero = assets.cloneSkinned('hero'); // SkeletonUtils clone: its own skeleton
  if (!crate || !hero) return;
  scene.add(crate, hero);
  AssetLibrary.applySilhouetteRim(AssetLibrary.findMaterials(hero, 'body'), 0x62c8ff, 'team-blue', 0.45);

  const anim = new AnimationStateMachine(hero, assets.getAnimations('hero'));
  anim.addEvent('walk', 0.25, 'footstep', () => console.info('step'));
  anim.fadeTo('walk', { loop: true, fadeSec: 0.12 });
  anim.update(dt);

  const rifle = assets.clone('rifle');
  const vm = new FirstPersonViewModelRig(camera, 0.38);
  if (rifle) vm.setSlots([{ group: rifle, hipOffset: [0.22, -0.22, -0.45], adsOffset: [0, -0.16, -0.35] }]);
  vm.setActiveSlot(0);
  vm.triggerRecoil(0.9, 0x66e8ff);
  vm.update({ dt, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: true });
}

// ---------------------------------------------------------------------------------------------------------------
// §8 Audio
// ---------------------------------------------------------------------------------------------------------------

/** A chord-driven mood. Required fields: name, use, swell, release, pad, padTone, brightness, bass, bells, bellTone, pulse, air, echo, space, level. */
export const BOSS_THEME: MusicDef = {
  name: 'Reactor Core',
  use: 'tension',
  chords: [
    { notes: 'D3 A3 D4 F4', bass: 'D2', bells: 'D5 F5 A5' },
    { notes: 'Bb2 F3 Bb3 D4', bass: 'Bb1', bells: 'D5 F5 Bb5' },
  ],
  order: 'cycle',
  chordMin: 3.7,
  chordMax: 3.7,
  swell: 1.6,
  release: 2,
  pad: 0.5,
  padTone: 'strings',
  brightness: 0.55,
  bass: 0.4,
  bells: 0.2,
  bellTone: 'metal',
  pulse: 0,
  drums: 0.8,
  drumTracks: [
    { sound: 'kick', steps: 'x... x... x.x. ....', level: 0.9 },
    { sound: 'snare', steps: '.... x... .... x..o', level: 0.7 },
    { sound: 'hat', steps: 'x.o. x.o. x.o. x.xx', level: 0.35 },
  ],
  air: 0.1,
  echo: 0.28,
  space: 0.32,
  level: 0.8,
};

export function audioSample(playButton: HTMLButtonElement, simTime: number, daylight01: number): void {
  const sfx = new AudioBus();
  const music = new MusicDirector({ boss: BOSS_THEME });
  playButton.addEventListener('click', () => {
    sfx.toggle(); // Web Audio starts only inside a user gesture
    music.enable(); // ditto
  });
  sfx.playImpact(0.6);
  music.updateAdaptive(simTime, daylight01); // picks title/day/night/tension moods; crossfades with hysteresis
  music.reportCombat(simTime); // repeated combat escalates to a 'tension' mood
  music.setMuffled(true); // low-pass, e.g. music heard through a wall

  const ctx = music.audioContext;
  const out = music.outputNode;
  if (ctx && out) {
    const voice = new FormantVoice(ctx, out);
    voice.say(0, { pitch: 145, tract: 1.05, breath: 0.3, grit: 0.2 }, 'effort', 0.6);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// §9 UI and tools
// ---------------------------------------------------------------------------------------------------------------

export function uiSample(pipeline: GamePipeline, sky: GameSky, graph: RoadGraph, player: { x: number; z: number; yaw: number }, emaMs: number): void {
  const radar = new MinimapRadar(graph, { size: 164, worldRadius: 110 });
  document.body.appendChild(radar.canvas);
  radar.render({ playerX: player.x, playerZ: player.z, playerYaw: player.yaw, blips: [{ x: 10, z: 4, color: '#ff4d4d' }] });

  const profiler = new EngineProfiler({ pipeline, sky }); // F3 / ` toggles it
  profiler.recordFrame(emaMs);

  const diag = new DebugDiagnostics({ appName: 'My Game', version: ENGINE_VERSION, pipeline, getState: () => ({ tier: pipeline.tier }) });
  diag.recordFrame(1 / 60, emaMs);

  const bench = new BenchmarkRunner(ENGINE_VERSION);
  bench.start(
    (['phone', 'medium', 'high'] as const).map((t) => ({ id: t, label: t, setup: () => pipeline.setQuality(t) })),
    { onComplete: (report) => console.table(report.rows) },
  );
  // Each frame while running: bench.recordFrame(frameMs, pipeline.stats.draws)
}

// ---------------------------------------------------------------------------------------------------------------
// §11 Verifying a game: the automation hook the smoke test reads
// ---------------------------------------------------------------------------------------------------------------

export function automationHook(pipeline: GamePipeline, frameCounter: () => number): void {
  // scripts/smoke.mjs waits for `stats().frames` to reach `waitFrames` and logs the object.
  (globalThis as { __fresnel?: unknown }).__fresnel = {
    stats: () => ({ backend: pipeline.backendName, frames: frameCounter(), tier: pipeline.tier, ...pipeline.stats }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// §11.3 Hitches: frame probe, prewarm, benchmark mode
// ---------------------------------------------------------------------------------------------------------------

export async function hitchTooling(
  pipeline: GamePipeline,
  pools: THREE.Object3D[],
  assetsLoaded: Promise<void>,
  game: { teleport(x: number, z: number): void; spawnExplosion(): void; setRain(on: boolean): void },
): Promise<void> {
  // Always on: `pipeline.perf` counts frames, hitches (> 50 / 250 / 1000 ms) and what each hitch frame did.
  const loop = new EngineLoop({ probe: pipeline.perf, onFixedUpdate: () => {}, onRender: (dt) => pipeline.render(dt) });
  loop.start();
  pipeline.perf.mark('boss spawned'); // name your own events: hitches in that frame list them
  pipeline.perf.onHitch((h) => console.warn(describeHitch(h)));

  // Compile before play: pooled FX and late spawns, plus the runtime effects this tier allows.
  pipeline.registerPrewarm(...pools);
  await assetsLoaded;
  const warm = await pipeline.prewarm({ includeHidden: true, runtimeEffects: ['ssr', 'motionBlur'] });
  console.info(`prewarm: ${warm.pipelines} pipelines in ${warm.ms.toFixed(0)} ms`);
  console.info(pipeline.perf.sinceWarm().pipelines); // pipelines compiled during play: keep this at 0

  // Benchmark mode: ?bench · ?bench=explosion · &benchTiers=phone,medium,high · &benchQuick · &benchNoWarm
  const bench = new GameBenchmark(pipeline, {
    ctx: game,
    appName: 'My Game',
    ready: () => assetsLoaded,
    prewarm: () => pipeline.prewarm({ includeHidden: true }),
  });
  bench.register({
    name: 'explosion',
    duration: 6,
    setup: (g) => g.teleport(0, 0),
    steps: [
      { at: 1, label: 'boom', run: (g) => g.spawnExplosion() },
      { at: 3, label: 'rain', run: (g) => g.setRain(true) },
    ],
    teardown: (g) => g.setRain(false),
  });
  const report = await bench.runFromUrl(); // null without ?bench; also on globalThis.__fresnel.bench
  if (report) console.log(formatGameBenchReport(report), report.totals.pipelinesAfterWarmup);
}

// §5.3 Arcade vehicle physics -------------------------------------------------------------------------------
import {
  type CollisionWorld as VehicleCollisionWorld,
} from 'fresnel-engine';
import {
  type TrafficAgent,
  type TrafficSystem as GuideTrafficSystem,
} from 'fresnel-engine/urban';
import {
  ARCADE_SEDAN,
  collideVehicleStatic,
  collideVehicles,
  createVehicleState,
  makeBody,
  stepVehicle,
  type CarContact,
  type VehicleState,
} from 'fresnel-engine/vehicles';

export function arcadeTruckStep(
  collision: VehicleCollisionWorld,
  other: VehicleState,
  controls: { throttle: number; steer: number; handbrake: boolean; boost?: boolean },
  dt: number,
): { wallImpact: number; carImpact: number; pit: boolean } {
  const truck = { ...ARCADE_SEDAN, maxSpeed: 25, accel: 8, latAccel: 13, mass: 3 };
  const s = createVehicleState(0, 0, 0);
  s.body = makeBody(1.28, -3.36, 3.44, 5, 1.31); // five 1.28 m circles along the chassis

  // Each fixed step: integrate, then resolve against static colliders and other cars.
  const from = { x: s.x, z: s.z };
  stepVehicle(s, controls, truck, dt);
  const wallImpact = collideVehicleStatic(s, collision, undefined, from);
  const contact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };
  const carImpact = collideVehicles(s, other, contact, truck.mass, ARCADE_SEDAN.mass);
  return { wallImpact, carImpact, pit: (contact.spinB ?? 0) > 0.5 };
}

export function shoveTrafficCar(traffic: GuideTrafficSystem, agent: TrafficAgent, impulseX: number, impulseZ: number): void {
  // Lane-following cars carry a mirrored `sim`; push it and wake the car onto physics.
  agent.sim.vx += impulseX;
  agent.sim.vz += impulseZ;
  traffic.wake(agent);
}


// ---------------------------------------------------------------- 1.4 Publish a game that plays offline
import { drawLaunchImages, fillHomeScreen, InstallOffer, installOffline, installSteps, offlineText, type InstallWay } from 'fresnel-engine/offline';
import { offlineApp, type OfflineAppPlugin } from 'fresnel-engine/vite';

export function offlinePlugin(version: string): OfflineAppPlugin {
  return offlineApp({
    id: 'my-game', // names the caches: two games on one origin need two ids
    version,
    manifest: {
      name: 'My Game', short_name: 'My Game', description: 'What you do in it.',
      id: '/my-game/', // its path at your address
      start_url: './', scope: './', // never change these three once somebody has installed the game
      display: 'fullscreen', orientation: 'landscape',
      background_color: '#0b1a26', theme_color: '#0b1a26', // the first colour the page draws
      icons: [
        { src: './icon-180.png', sizes: '180x180', type: 'image/png' },
        { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: './icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
  });
}

export function playOffline(showOffline: (text: string, updateReady: boolean) => void): void {
  void installOffline({ onChange: (status) => showOffline(offlineText(status), status.updateReady) });
}

export function onTheHomeScreen(showInstall: (way: InstallWay | null, suggest: boolean) => void): (way: InstallWay) => string {
  fillHomeScreen(); // the strips an iPhone leaves free when a game is turned, and under a see-through status bar
  void drawLaunchImages(); // the game's colour and icon while an iPhone opens it, instead of white
  const offer = new InstallOffer('my-game.install'); // as the page starts: browsers make their offer once
  offer.onChange(() => showInstall(offer.way, offer.suggest));
  return installSteps;
}

// ---------------------------------------------------------------- 4.1 An open sea and a boat · 4.4 GlowSprites · 8 setLayer
import { FLARES, GLOW, GlowSprites, LensFlares } from 'fresnel-engine';
import { buildBiomeSystem, buildBiomeTextureLibrary, buildWind, FoamField, StormSea, type BiomeLayout, type BiomeOptions, type GameSky as Sky } from 'fresnel-engine/webgpu';
import { BuoyantHull, LIFEBOAT_HULL, type HullSlam } from 'fresnel-engine/vehicles';

export function boatOnAnOpenSea(scene: THREE.Scene, boat: THREE.Object3D, sky: Sky, heightAt: (x: number, z: number) => number, splash: (at: HullSlam) => void) {
  const foam = new FoamField({ span: 170 });
  const sea = new StormSea({ windAngle: -38, depthAt: (x, z) => -heightAt(x, z) });
  scene.add(sea.createMesh({ foam }));
  const hull = new BuoyantHull(LIFEBOAT_HULL);
  hull.place(0, sea.heightAt(0, 0), 0, 0);
  return {
    step(dt: number, stormStrength: number, helm: { throttle: number; steer: number; boost: boolean }, windX: number, windZ: number): void {
      sea.state = stormStrength; // ease this over seconds
      sea.time += dt;
      hull.update(dt, helm, sea, { x: windX, z: windZ });
      foam.wake({ x: hull.position.x, z: hull.position.z, yaw: hull.yaw, speed: hull.speed, length: 9.4, beam: 3.3 }, dt);
      if (hull.slam) splash(hull.slam);
    },
    frame(dt: number, alpha: number, camera: THREE.Camera, sunColor: THREE.Color): void {
      hull.interpolate(alpha);
      boat.position.copy(hull.renderPosition);
      boat.quaternion.copy(hull.renderQuaternion);
      sea.setLighting({ sunDir: sky.lightDir, sunColor, horizon: sky.skyHorizon, zenith: sky.skyZenith });
      sea.update(0, camera.position);
      foam.update(dt, boat.position.x, boat.position.z);
    },
  };
}

export function lightPools(scene: THREE.Scene, camera: THREE.Camera, x: number, z: number): void {
  const glows = new GlowSprites(256);
  scene.add(glows.mesh);
  // Each frame: shapes are GLOW.disc, cone, ring, chevron, bar, beam and search.
  glows.setEye(camera.position.x, camera.position.y, camera.position.z);
  glows.begin();
  glows.addFlat(x, 0.05, z, 0, 4, 4, 1, 0.6, 0.25, GLOW.disc); // a pool of light on the ground
  glows.end();
}

export function sunAndHeadlights(pipeline: GamePipeline, sun: THREE.Vector3, car: object) {
  const flares = new LensFlares({ tier: pipeline.tier });
  pipeline.setLateLayer(flares); // before prewarm()
  // Each frame, before pipeline.render():
  return (dt: number, camera: THREE.Camera, clearSky: number, x: number, z: number, dirX: number, dirZ: number): void => {
    flares.begin();
    flares.offer({ key: 'sun', kind: FLARES.sun, far: true, x: sun.x, y: sun.y, z: sun.z, level: clearSky, r: 1, g: 0.9, b: 0.75 });
    flares.offer({ key: car, kind: FLARES.headlight, x, y: 0.7, z, dx: dirX, dy: 0, dz: dirZ, level: 1, r: 1, g: 0.92, b: 0.8 });
    flares.update(dt, camera);
  };
}

export function chaseDrums(music: MusicDirector, chased: boolean): void {
  music.setLayer('drums', chased); // one layer on or off from game state; safe every frame (toggleLayer flips it)
}

// ---------------------------------------------------------------- WEBGPU_MODULES.md · Biomes
export function plantWoods(scene: THREE.Scene, pipeline: GamePipeline, heightAt: (x: number, z: number) => number, x: number, z: number) {
  const layout: BiomeLayout = { trees: [], sagebrush: [], tropical: [], agave: [], boulders: [] };
  layout.trees.push({ x, y: heightAt(x, z), z, rotY: 1.2, scaleXZ: 0.9, scaleY: 1, species: 'pine' }); // or snag, palm, fanPalm
  layout.boulders.push({ x: x + 6, y: heightAt(x + 6, z), z, rotY: 0, scale: 1.5 });

  const wind = buildWind();
  const woods = buildBiomeSystem(layout, wind, buildBiomeTextureLibrary(256, 256), pipeline.renderer);
  scene.add(woods.group);
  // Each frame. The Vector4 is something that parts the grass: x, z, heading, speed.
  return (dt: number, time: number, strength: number, camera: THREE.PerspectiveCamera, options: BiomeOptions): void => {
    wind.update(dt, time, strength, camera, new THREE.Vector4(1e6, 1e6, 0, 0));
    woods.update(camera, options);
  };
}
