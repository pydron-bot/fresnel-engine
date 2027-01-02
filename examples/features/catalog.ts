/**
 * The feature catalog: one entry per feature page under `examples/features/<slug>/`.
 * Read by the catalog page (`features/index.html`) and by each page's lab shell (`shell.ts`), so a feature's
 * summary, cost and code sample are written once. Numbers below come from the engine's own measurements
 * (docs/VFX_EXPLOSIONS_INTEGRATION.md, docs/archive/curbside/WIRING_TASK19_PHASE6_MORE.md, the clustered-lighting benchmark in
 * CHANGELOG.md); nothing here is a guess.
 */
export type FeatureArea = 'Lighting' | 'Post & Grade' | 'VFX' | 'Weather & World' | 'Water' | 'Nature' | 'Physics & Characters' | 'Sound';

export interface FeatureInfo {
  slug: string;
  title: string;
  summary: string;
  area: FeatureArea;
  /** Where it sits in the 7.0 split (docs/SPLIT_7_0.md). */
  layer: 'core' | 'experimental' | 'kit:urban' | 'kit:vehicles' | 'kit:characters' | 'kit:combat';
  icon: string;
  /** Card background (CSS gradient). */
  tint: string;
  /** Paragraphs (HTML). */
  about: string[];
  /** Label → value rows of the About tab. */
  cost: [string, string][];
  /** TypeScript shown in the About tab. */
  snippet: string;
  docs?: { label: string; href: string }[];
  keywords: string[];
  /** Opens by its address, but isn't in the catalog yet. */
  unlisted?: true;
}

const GH = 'https://github.com/pydron-bot/fresnel-engine/blob/main/';

export const FEATURES: FeatureInfo[] = [
  {
    slug: 'street-minds', title: 'A street that thinks', area: 'Physics & Characters', layer: 'kit:urban',
    icon: '◎', tint: 'linear-gradient(125deg,#175753,#a24f2a)',
    summary: 'Walk a market street. Drop a crate, watch who notices first and see what each person decides.',
    about: ['Try the horn behind somebody. They hear it before turning. A quiet car only catches eyes facing its way.',
      'Each walker has a sight cone, a temperament and a sequence of tasks. Rain sends people looking for cover a few at a time.'],
    cost: [['People', '24 walkers and a visitor'], ['Rendering', 'Batched character models']],
    snippet: `const bus = new ShockEventBus(78, { honk: { propagationSpeed: 5 } });
bus.rebuildIndex(people);
bus.emit('honk', x, z);
for (const r of bus.tick(dt)) react(r);`,
    keywords: ['street', 'pedestrian', 'crowd', 'AI', 'attention', 'people'],
  },
  {
    slug: 'clustered-lighting',
    title: 'Clustered local lighting',
    summary: 'Up to 254 dynamic point and spot lights on any PBR material, with no shader recompiles when lights come and go.',
    area: 'Lighting',
    layer: 'core',
    icon: '💡',
    tint: 'linear-gradient(135deg,#2a1f5c,#0d3b66)',
    about: [
      'The view frustum is cut into a 3D grid (16×9 tiles × 16 logarithmic depth slices). Each frame the CPU culls the lights, ranks them by how much they matter on screen and writes the brightest ones into each cluster they touch.',
      'The lights and the cluster lists live in two fixed-size textures, so adding, moving or removing a light only changes texture bytes. The shader never changes, which is why nothing compiles mid-game.',
      'Use the <b>Heatmap</b> to see how many lights each cluster holds. Each tier has its own caps: the Phone tier keeps 32 lights and 4 per cluster.',
    ],
    cost: [
      ['Draws', 'none of its own (it shades inside the materials you attach it to)'],
      ['Samplers', '2 per material'],
      ['CPU, per frame', '0.2 ms (32 lights) to 0.6 ms (254 lights), measured on the Quadro P1000'],
      ['Tier caps', 'phone 32 lights / 4 per cluster · low 64 / 8 · medium 96 / 8 · high 128 / 12 · ultra 254 / 16'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const clustered = new ClusteredLightManager({ tier: pipeline.tier });
addClusteredLighting(material, clustered); // once, before prewarm
const lamp = clustered.addLight({
  kind: 'spot', position: [0, 6, 0], direction: [0, -1, 0],
  color: 0x00d9ff, intensity: 18, radius: 12,
});
// every frame, before pipeline.render(dt):
lamp.setPosition(x, y, z);
clustered.update(camera);`,
    docs: [{ label: 'CHANGELOG (Clustered Forward Local Lighting)', href: GH + 'CHANGELOG.md' }],
    keywords: ['lights', 'point', 'spot', 'forward+', 'clustered', 'pbr'],
  },
  {
    slug: 'explosions',
    title: 'Explosions, fire & smoke',
    summary: 'Fireballs, chain blasts, burning wrecks and rain-soaked fires, all drawn in one instanced pass after anti-aliasing.',
    area: 'VFX',
    layer: 'core',
    icon: '💥',
    tint: 'linear-gradient(135deg,#7c2d12,#1f1b2e)',
    about: [
      '<code>EffectsSystem</code> draws explosions, fires and smoke columns as one instanced draw in the pipeline\'s late layer, after TAA and motion blur, so the particles are never smeared by temporal effects.',
      'On the High and Ultra tiers a heat haze bends the scene behind a fire. It needs one scene-colour copy per frame; the <b>Heat haze</b> switch removes it.',
      '<b>Legacy effects</b> runs Curbside\'s older car explosion on the shared particle pools, so you can compare the two.',
    ],
    cost: [
      ['Draws', '+1 while anything burns, 0 when idle (phone). High and ultra add one more for the haze copy.'],
      ['Particle pool', 'phone 384 · low 512 · medium 900 · high 1600 · ultra 2400'],
      ['Measured on', 'Quadro P1000, 1280×720, WebGPU and WebGL 2'],
      ['Legacy path', '2–5 extra draws while active'],
    ],
    snippet: `const fx = new EffectsSystem({ tier: pipeline.tier, lights, decals: decalSinkFrom(decals) });
pipeline.setLateLayer(fx);
fx.explosions.spawn(x, 0.2, z, { scale: 1, ground: 0 });
fx.fires.start(x, 0.7, z, { size: 2.4, intensity: 0.8 });
fx.smoke.column(x, 2.4, z, { seconds: 600, darkness: 0.95 });
// every frame
fx.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
fx.update(dt, camera);`,
    docs: [
      { label: 'VFX integration guide', href: GH + 'docs/VFX_EXPLOSIONS_INTEGRATION.md' },
      { label: 'SFX Lab flipbooks and volumetric comparison', href: '../../vfx-sfxlab/index.html' },
    ],
    keywords: ['explosion', 'fire', 'smoke', 'particles', 'heat haze', 'wreck', 'late layer'],
  },
  {
    slug: 'fire-volume',
    title: 'Volumetric fire (experimental)',
    summary: 'Sparse-voxel WebGPU fluid fire, self-shadowing smoke and explosions, composited in the late layer with FireFx fallback.',
    area: 'VFX',
    layer: 'core',
    icon: '🔥',
    tint: 'linear-gradient(135deg,#9a3412,#1c1917)',
    about: [
      '<code>FireVolume</code> runs a sparse-voxel GPU fluid solver and ray-marched blackbody flame/smoke adapted from threejs-fire-pro (MIT), lazily imported from <code>fresnel-engine/experimental</code>.',
      'Only the nearest active fires share the global voxel budget; overflow fires, WebGL 2, and lower tiers transparently stay on <code>FireFx</code> particles.',
      'Includes an automatic <code>f32</code> pressure fallback for GPUs without <code>shader-f16</code> (such as Pascal) and screen-space bounding-rect culling on the half-resolution depth-slice pass.',
    ],
    cost: [
      ['Target tier', 'Ultra WebGPU only (stock trial exceeded ~3 ms at 1080p on Quadro P1000)'],
      ['Budget', '384,000 fine voxels across up to 3 volumetric fires; overflow uses FireFx'],
      ['Features', 'LateLayer zero-ghosting, scene depth, fog, time of day, FxLightSink, rain/wind'],
    ],
    snippet: `const { FireVolume } = await import('fresnel-engine/experimental');
const vol = await FireVolume.create({
  renderer: pipeline.renderer,
  lateLayer: effects,
  fallback: effects.fires,
  lights: fxLights,
});
const h = vol?.start(x, y, z, { size: 1.9 }) ?? effects.fires.start(x, y, z);
vol?.trigger(x, y, z, { scale: 1 });`,
    docs: [
      { label: 'Volumetric fire guide', href: GH + 'docs/roadmap/fire-volume.md' },
      { label: 'Step 1 Quadro P1000 trial', href: GH + 'docs/benchmarks/j66_trial_fire_pro.md' },
    ],
    keywords: ['fire', 'volume', 'fluid', 'smoke', 'explosion', 'webgpu', 'experimental', 'fire-pro'],
  },
  {
    slug: 'burning',
    title: 'Burning sheet (experimental)',
    summary: 'Scale-free heat, roasted brown scorch, matte black char, broken ember threads, curling scraps, fire-flipbook edge flames, and weak firelight on WebGPU & WebGL 2.',
    area: 'VFX',
    layer: 'experimental',
    icon: '🔥',
    tint: 'linear-gradient(135deg,#c2410c,#18181b)',
    about: [
      '<code>BurningSheet</code> simulates heat, fuel, solid char, scorch, yellow-to-brown staining, distance-to-hole cracking, and coarse upward plume heating off the main thread in a Web Worker.',
      'Physical dimensions are completely free (letter 0.28 m, poster 0.91 m, flag 2.0 m) across paper, cloth, and dry leaf presets.',
      'Places the engine’s 8×8 premultiplied fire flipbooks (<code>sfxlab/burning-128|256.webp</code>) along active burning blocks with weak local firelight so unburnt top paper stays paper-coloured.',
    ],
    cost: [
      ['Grid', '76×96 phone / 128×166 high (worker core, transferable buffers)'],
      ['Target tier', 'Phone & desktop WebGPU / WebGL 2 (0 downloads in unrelated games)'],
      ['Attribution', 'Algorithmic inspiration: nk412/burn (MIT, ASSETS_CREDITS.md)'],
    ],
    snippet: `// Inside the repository for now, not in the package yet.
const { BurningSheet } = await import('../../../src/experimental/burning');
const sheet = new BurningSheet({ preset: 'paper', size: 'letter', texture });
sheet.ignite(0.5, 0.08);
sheet.update(dt);`,
    docs: [
      { label: 'Burning sheet report', href: GH + 'docs/roadmap/burning.md' },
    ],
    keywords: ['burning', 'paper', 'cloth', 'leaf', 'fire', 'char', 'curl', 'smoke', 'webgpu', 'webgl'],
  },
  {
    slug: 'colour-grade',
    title: 'Colour grade & neon',
    summary: 'A custom AgX tone curve with a seven-control grade, threshold bloom and neon that reflects on wet roads. Split-screen against the stock look.',
    area: 'Post & Grade',
    layer: 'core',
    icon: '🎨',
    tint: 'linear-gradient(135deg,#5b1d6a,#0f3a58)',
    about: [
      'The left side is the stock AgX tone map. The right side is <code>agxGradeNode</code>: the same curve followed by exposure, saturation, dark-area saturation, violet shadows, rose highlights, pink mid-tones and contrast.',
      '<code>EnergyBloomNode</code> adds an energy-conserving threshold bloom, and <code>NeonReflectRenderer</code> projects neon signs and rooftop trims onto the wet road in a single instanced draw.',
      'Drag the <b>Hour</b> slider: the grade\'s exposure and the amount of night follow Curbside\'s twelve sky keyframes.',
    ],
    cost: [
      ['Grade', 'a node in the output pass: no extra pass'],
      ['Neon reflections', '1 additive instanced draw, every tier, 0 by day'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const grade = createAgxGradeUniforms(DEFAULT_AGX_GRADE_TUNING);
// inside your output or composite node:
const graded = agxGradeNode(hdrColor, grade);
grade.apply({ ...DEFAULT_AGX_GRADE_TUNING, pinkMids: 1.4 });

const neon = new NeonReflectRenderer(128);
scene.add(neon.mesh);
neon.update(packNeonSources(signs), camera.position, night, 0.85, 1, { isOnRoad: () => true });`,
    docs: [{ label: 'Look grade wiring notes', href: GH + 'docs/archive/curbside/WIRING_TASK8_LOOK_GRADE.md' }],
    keywords: ['agx', 'tone mapping', 'bloom', 'neon', 'grade', 'saturation', 'contrast'],
  },
  {
    slug: 'hdr',
    title: 'Brighter than white',
    summary: 'Calm side-by-side comparison of ordinary white and HDR output using GamePipeline.setHdr — a low sun on water, a white wall by day, a night street with headlights and neon, and a small fire.',
    area: 'Post & Grade',
    layer: 'core',
    icon: '☀️',
    tint: 'linear-gradient(135deg,#0f2a4a,#c97a2b)',
    about: [
      'Curbside and Storm Rescue already carry the <b>Brighter lights (HDR)</b> setting (default Off) on screens that support it. What was missing was one calm page to compare ordinary white against HDR side by side without typing a special game URL.',
      'Drag the divider between ordinary white on the left and HDR on the right, switch between <b>Off</b>, <b>Soft</b> and <b>Full</b>, compare <b>Day</b> and <b>Night</b>, and use <b>View &gt; 1.0</b> to colour pixels brighter than white.',
      'On an ordinary screen or WebGL 2, the page explains why and shows the ordinary picture (same as Off). Use the <b>3 questions</b> button on a real HDR screen to copy your notes together with screen, browser and setting details.',
    ],
    cost: [
      ['Headroom', 'Carried in the existing alpha channel; no extra full-screen scene render'],
      ['Safety', 'Area limiter (8% mean cap, 0.5 s recovery) and 1.5× peak under reduced motion'],
      ['Default', 'Off in every game until judged on a real HDR screen'],
      ['Backends', 'WebGPU rgba16float + extended tone mapping (ordinary SDR fallback on WebGL 2)'],
    ],
    snippet: `const pipeline = await GamePipeline.create(scene, camera, {
  hdr: { peak: { day: 4.0, night: 2.5 }, split: true },
});
// Wire pipeline.hdrLift into this page's sun, lamps, neon, and fire.
pipeline.setHdr(1.0, {
  night: 0,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  exposureNoFlash: 1.0,
  splitX: 0.5,
});`,
    docs: [
      { label: 'HDR screen status & judgment notes', href: GH + 'docs/roadmap/hdr-screen-status.md' },
      { label: 'Two-sun HDR screen check', href: '../../hdr-check.html' },
    ],
    keywords: ['hdr', 'brighter than white', 'extended', 'rgba16float', 'dynamic range', 'sun', 'neon', 'setHdr'],
  },
  {
    slug: 'weather-wet-streets',
    title: 'Weather & wet streets',
    summary: 'Rain, snow and sunshine with puddle ripples, see-through building cutouts, searchlights, fireworks and a park sprinkler.',
    area: 'Weather & World',
    layer: 'kit:urban',
    icon: '🌧️',
    tint: 'linear-gradient(135deg,#143a5c,#1c1f33)',
    about: [
      '<code>WeatherCycle</code> blends rain, wetness, snow and snow cover over time. <code>puddleOverlayNode</code> turns wetness into ripple rings and sky or lamp reflections on the road, in the material itself.',
      '<code>seeThroughAlphaNode</code> cuts a 4×4 Bayer-dithered hole in a building when it stands between the camera and the player. Move the beacon with the <b>Beacon</b> slider.',
      'The searchlights, fireworks and sprinkler follow the clock: change the <b>Hour</b> and watch them start and stop.',
    ],
    cost: [
      ['Puddles and see-through', 'pure TSL nodes: no extra passes, no extra draws on the Phone tier'],
      ['Compile', 'all variants are compiled before the first frame'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const puddles = createPuddleUniforms();
const out = puddleOverlayNode(positionWorld.xz, viewDir, baseColor, float(0.95), puddles);
roadMaterial.colorNode = out.color;
roadMaterial.emissiveNode = out.emissive;
// every frame
weather.step(dt);
puddles.uWetness.value = weather.wetness;
puddles.uRain.value = weather.rain;`,
    docs: [{ label: 'Phase 6 wiring notes', href: GH + 'docs/archive/curbside/WIRING_TASK9_PHASE6.md' }],
    keywords: ['rain', 'snow', 'puddles', 'wet', 'see-through', 'fireworks', 'searchlight', 'sprinkler'],
  },
  {
    slug: 'water-interaction',
    title: 'Water that reacts',
    summary: 'Spheres, and anything else you feed it, push the ocean around: wakes, splashes and volume-conserving displacement.',
    area: 'Water',
    layer: 'core',
    icon: '🌊',
    tint: 'linear-gradient(135deg,#0b4f6c,#12223a)',
    about: [
      '<code>WaterDisturbers</code> takes a list of moving bodies each frame. Water is added where a body leaves and removed where it enters (after webgpu-water\'s <code>moveSphere</code>), so a sphere dropped in leaves a ring that spreads and fades.',
      'The wake texture is read by <code>CrestOcean</code>\'s surface. <code>onSplash</code> reports entries and fast wakes so a game can add spray and sound.',
      'The body count is capped per tier. The class is written to drive both the lake\'s <code>WakeField</code> and the ocean; this page shows the open ocean.',
      'For a whole sea with swell, a beach and a view from below, see <a href="../open-water/index.html">Open water</a>.',
    ],
    cost: [
      ['Body caps', 'phone 4 · low 6 · medium 10 · high 16 · ultra 24'],
      ['Wake field', 'a small render-target simulation, WebGPU and WebGL 2'],
      ['Credit', 'after webgpu-water (MIT), Copyright (c) 2026 Su'],
    ],
    snippet: `const disturbers = new WaterDisturbers({ tier: pipeline.tier, span: 48, waterY: 0 });
const wake = disturbers.asOceanWakeSource();
const { mesh, uniforms } = ocean.createMesh({ size: 48, segments: 96, wake });
disturbers.onSplash((e) => spawnSpray(e));
// every frame
disturbers.step(dt, centreX, centreZ, [{ id: 'car', x, y, z, radius: 1.2 }]);
uniforms.uWakeOrigin.value.set(wake.originX, wake.originZ);`,
    docs: [{ label: 'Water disturbers wiring notes', href: GH + 'docs/archive/curbside/WIRING_TASK19_PHASE6_MORE.md' }],
    keywords: ['water', 'ocean', 'wake', 'splash', 'boat', 'buoyancy'],
  },
  {
    slug: 'open-water',
    title: 'Open water',
    summary: 'A bay to look at from above, from a boat, from the beach and from below: swell, a wake, breaking waves, clear shallows and a wreck on the sand.',
    area: 'Water',
    layer: 'experimental',
    icon: '🌊',
    tint: 'linear-gradient(135deg,#0c8a96,#0a2f4a)',
    about: [
      '<b>Open sea.</b> Long swell with short waves on top. On WebGPU the short ones are worked out anew every frame, thousands at a time.',
      '<b>Boat.</b> The wake lifts the water, and the foam stays where it was made. Boats and dolphins ride the same waves you see.',
      '<b>Beach.</b> Waves turn towards the sand, stand up and break. What lies in the water shows through it, bent by the waves; red light goes first, blue goes furthest.',
      '<b>Under water.</b> The waterline runs across the lens, the sky shows only through a round window overhead, and drops stay on the glass on the way up.',
      'Set “Water” to “As it was” to see the older sea from the same place. For things that push small water about, see <a href="../water-interaction/index.html">Water that reacts</a>.',
    ],
    cost: [
      ['Phone', 'one draw for the sea; no copy of the picture'],
      ['High and ultra', 'one draw and one copy of the picture a frame; on WebGPU also 2 or 3 tiles of short waves'],
      ['WebGL 2', 'the same, with drawn ripples instead of the short waves'],
      ['Not measured yet', 'time on real graphics cards and phones'],
    ],
    snippet: `import { OpenWaterPro } from 'fresnel-engine/experimental';
const water = new OpenWaterPro(renderer, { tier: 'high', depthAt, waterType: 'lagoon' });
scene.add(water.group);
// every frame
water.setLighting({ sunDir, sunColor, horizon, zenith });
water.update(renderer, dt, camera, boat);
buoy.position.y = water.heightAt(buoy.position.x, buoy.position.z);`,
    docs: [{ label: 'Open water guide', href: GH + 'docs/roadmap/open-water.md' }],
    keywords: ['ocean', 'sea', 'waves', 'beach', 'surf', 'breakers', 'caustics', 'underwater', 'waterline', 'wake', 'boat', 'foam', 'refraction'],
  },
  {
    slug: 'night-streets',
    title: 'Night streets',
    summary: 'Street-lamp light streaks on wet roads and steam rising from manholes, tuned by time of day and wetness.',
    area: 'Weather & World',
    layer: 'kit:urban',
    icon: '🌃',
    tint: 'linear-gradient(135deg,#3a2a12,#0d1330)',
    about: [
      '<code>LampStreakOverlay</code> draws the long vertical glints that street lamps leave on a wet road. They appear at night and strengthen with wetness.',
      '<code>SteamVentRenderer</code> puffs steam from manholes. The wind sliders blow it sideways, and it follows the camera so only nearby vents are drawn.',
      'Both are single instanced draws, and neither draws anything by day.',
    ],
    cost: [
      ['Lamp streaks', '1 additive instanced draw at night, 0 by day'],
      ['Steam vents', '1 instanced soft-billboard draw at night, 0 by day'],
      ['Pool sizes', 'streaks 64 (phone) / 256, vents 64 (phone) / 192'],
    ],
    snippet: `const streaks = new LampStreakOverlay(lampHeads, tier === 'phone' ? 64 : 256);
const steam = new SteamVentRenderer(planSteamVents(seed), tier === 'phone' ? 64 : 192);
scene.add(streaks.mesh, steam.mesh);
// every frame
streaks.update(camera, night, wetness, 115);
steam.update(dt, camera.position.x, camera.position.z, night, { windX: 0.9, windZ: 0.3 });`,
    docs: [{ label: 'Phase 6 (more) wiring notes', href: GH + 'docs/archive/curbside/WIRING_TASK19_PHASE6_MORE.md' }],
    keywords: ['lamp', 'streaks', 'steam', 'manhole', 'night', 'wet road'],
  },
  {
    slug: 'sky-day-night',
    title: 'Sky, day & night',
    summary: 'A physical sky from dawn to midnight, set by one value: sunsets, volumetric clouds, 9,096 real stars, a phased moon, meteors, lightning and contrails.',
    area: 'Weather & World',
    layer: 'core',
    icon: '🌌',
    tint: 'linear-gradient(135deg,#1b2a5c,#d0753a)',
    about: [
      '<code>GameSky</code> is one object. Set its <code>hour</code> and it moves the sun, colours the sky, lights the scene and fills the night. The sky is the Hillaire 2020 physical atmosphere (Rayleigh, Mie and ozone, with multiple scattering), so sunset and twilight colours come out of the physics, not a gradient. The sun is a shadow-casting key light. After dark a dim blue moonlight takes over, following the moon\'s real phase. The ambient fill and reflections are re-baked from that same sky whenever the sun moves 2°.',
      'The night sky is real. It has the Yale Bright Star Catalogue (9,096 stars to magnitude 8) turning with sidereal time, a procedural Milky Way on the true galactic plane, the planets, and a moon lit at its true phase angle with earthshine. Stars come out one by one in twilight, as each beats the brightness of the sky behind it. Light pollution (Bortle 1–9) and a bright moon drown the faint ones. Meteors fall at the real shower rates for the date, times a multiplier.',
      'Weather goes on the same object. Volumetric clouds come from any WMO genus (<code>setCloudType</code>). Cloud-to-ground lightning has a stepped leader, a return stroke and restrikes, and it lights the clouds and the scene. Airliners at 9–12 km lay contrails that spread and drift with the wind; humidity sets how long they last.',
      'Drag <b>Hour</b>, or turn on the <b>Time-lapse</b>. Press <b>L</b> for lightning, <b>P</b> for a plane and <b>F</b> for a fireball.',
    ],
    cost: [
      ['Sky dome', '1 draw, written before the scene with no depth. Its sky-view LUT (128×64, half float) is re-baked on the CPU and uploaded only when the sun moves (atmosphere.ts: TRANS_W/SKY_W)'],
      ['Night sky', 'stars, planets, comets and meteors: one draw each, drawn just after the dome (nightSky.ts). The moon is part of the dome shader'],
      ['Clouds', 'ray-marched in the post chain on Medium and above (one ray per 4×4 block per frame, 2×2 near the deck). 64³ shape and 32³ detail RGBA8 3D noise textures. Phone tier: flat clouds; Low: none (GUIDE §2.4)'],
      ['Ambient light', 'a PMREM cube bake each time the sun moves more than 2° (<code>envRefreshDegrees</code>), spread over some 15 frames (GUIDE §2.4)'],
      ['Shadows', 'one camera-centred sun/moon shadow map, 2048² (1024² on Phone and Low)'],
      ['Contrails', '3 draws (trails, heads, aircraft), at most 32 trails. Trail bodies age on the GPU; the CPU builds only the heads, 0.15 ms a frame for a full sky (GUIDE, 6.19)'],
      ['Lightning', '1 draw; up to 3 bolts at once, 12 polylines each (lightning.ts). Under volumetric clouds, while a bolt is lit, 1 more draw of its part below the cloud base into a full-res RGBA16F texture, added back over the clouds'],
      ['Downloads', 'none: the star catalogue is 6 bytes a star in code, the moon and noise are baked procedurally'],
    ],
    snippet: `const sky = new GameSky(scene, pipeline, {
  hour: 17.75, envSource: 'atmosphere',
  meteorRate: 10, contrails: { traffic: 30, humidity: 0.7 },
});
sky.setCloudType('Fair-weather mix');
sky.lightPollution = 3;       // Bortle 1–9
sky.moonPhase = 0.5;          // or null: follow the date
sky.lightning.strike(camera.position, { azimuth: 200, distance: 4000 });
// every frame, before pipeline.render(dt):
sky.hour = (sky.hour + dt / 60) % 24;
sky.update(camera.position, dt);`,
    docs: [
      { label: 'GUIDE §2.4: GameSky', href: GH + 'docs/GUIDE.md#24-gamesky' },
      { label: 'CHANGELOG 6.16 / 6.19 / 6.20 (night sky, lightning, contrails)', href: GH + 'CHANGELOG.md' },
      { label: 'Cloud Lab (every control)', href: '../../cloud-lab/index.html' },
    ],
    keywords: ['sky', 'atmosphere', 'time of day', 'sunset', 'sunrise', 'night', 'stars', 'moon', 'milky way', 'clouds', 'lightning', 'contrails', 'meteors', 'hillaire'],
  },
  {
    slug: 'foliage-wind',
    title: 'Grass, trees & wind',
    summary: 'A meadow of instanced grass blades and a 3,800-tree forest that turns into flat impostors in the distance, with one wind field moving both.',
    area: 'Nature',
    layer: 'core',
    icon: '🌲',
    tint: 'linear-gradient(135deg,#1f4a2a,#3d6b2f)',
    about: [
      '<code>buildGrass</code> plants curved three-segment blades in 24 m chunks around the origin, one instanced draw per chunk. Each chunk is shuffled once, so lowering the <b>Grass density</b> drops blades evenly. Far chunks keep fewer blades and draw them wider, and past 30 m each blade becomes a single triangle.',
      '<code>buildForest</code> places conifers and broadleaf trees on the ground you describe with a <code>WorldQuery</code>. Each tree is drawn at full detail when close, as a lower-detail mesh further out, and past about 118 m as an <i>octahedral impostor</i>: a flat card that shows one of 64 pictures of the tree, baked from above and around it at start-up. Turn on <b>Tint LODs</b> to see the bands (green full, yellow low, red impostor, cyan while two levels cross-fade). <b>LOD distance</b> moves both switch points.',
      '<code>buildWind</code> is one wind field that the grass, the trees and the impostors all read, so a gust moves through the meadow and into the forest together. It combines a scrolling noise texture with local pushes: the camera parts the grass when it flies low, <b>Gust</b> (G) sends out a ring of wind, and a small eddy drifts around the meadow. <b>Season</b> recolours the grass and leaves, and broadleaf trees lose their leaves in winter.',
      'The engine field blows along a fixed heading, so this page wraps it in a small adapter that rotates the whole field. The <b>Light</b> set swaps in <code>FoliageSystem</code> with its own <code>WindField</code>, which has a direction setting: simple conifers and grass tufts in 3 draws, the version the alpine and guide samples use.',
    ],
    cost: [
      ['Grass', '1 instanced draw per visible 24 m chunk, up to 14,400 blades a chunk within 64 m (grass.ts: CHUNK, PER_CHUNK, REACH). 5 triangles a blade, 1 past 30 m'],
      ['Forest', 'up to 3,800 trees (trees.ts: placement loop) in 6 draws: full, low and impostor batches for each of the 2 species. Switches at ~68 m and ~118 m for a 5 m tree (trees.ts: t01/t12, deviceFactor 1; this page uses 0.65 on the Phone tier)'],
      ['Impostors', 'per species, 8×8 views of 128² baked once into a 1024² albedo and a 1024² normal target (impostor.ts: ATLAS), 4 RGBA8 1024² targets in all. Culled by a compute pass on WebGPU (not iOS), on the CPU on WebGL (trees.ts: gpuImpCull)'],
      ['Impostor saving, observed', 'from the high camera: 0.27M triangles with impostors, 0.66M with them off (far trees drawn as low-detail meshes), both 36 draws (renderer.info)'],
      ['Whole page, observed', 'low flight, density 0.8: 17 draws, 0.36M triangles, ~122k blades. Phone tier (density 0.3, LOD distance 0.65): 15 draws, 0.18M triangles, ~46k blades (renderer.info, WebGPU)'],
      ['Wind', 'no draws: a 128² RGBA8 noise texture baked once on the CPU plus 4 local pushes (wind.ts)'],
      ['Light set', '<code>FoliageSystem</code>: 3 draws (foliage.ts). 520 trees and 16,000 tufts here (defaults 260 / 3,600)'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const world = gpu.createWorldQuery({ heightAt });
const { pbr } = await gpu.buildPbrLibraryAsync(renderer);
const wind = gpu.buildWind();
const grass = gpu.buildGrass(world, wind, pbr);
const forest = gpu.buildForest(world, renderer, wind, pbr);
scene.add(grass.group, forest.group);
camera.layers.enable(gpu.NO_DEPTH); // impostors draw on this layer
// every frame
wind.update(dt, time, strength, camera, noBoat);
forest.update(camera, { instancing: true, lod: true, smoothLod: true,
  impostors: true, lodColours: false, culling: true, windAnim: true,
  season: 'Autumn', sunDir, sunColor, night: 0, deviceFactor: 1 });
grass.update(camera, { density: 0.8, distanceLod: true, culling: true,
  wind: true, windStrength: strength, time, season: 'Autumn', sunDir, sunColor, night: 0 });
// on G
wind.triggerGust(x, z);`,
    docs: [{ label: 'WebGPU modules (foliage)', href: GH + 'docs/WEBGPU_MODULES.md' }],
    keywords: ['grass', 'trees', 'forest', 'impostor', 'octahedral', 'wind', 'gust', 'lod', 'season', 'instancing', 'foliage'],
  },
  {
    slug: 'roadmap',
    title: 'Roadmap lab',
    summary: 'Break a wall and watch the scout walk through the opening.',
    area: 'Physics & Characters', layer: 'experimental', icon: '🧱', tint: 'linear-gradient(140deg,#31495c,#78452c)',
    about: ['The wall updates the collision world and the route when its support breaks.'],
    cost: [['Blocks', '15'], ['Fragment limit', '24']],
    snippet: `const wall = new BreakablePanel(world, pieces, undefined, { debris, shardsPerPiece: 8 });`,
    keywords: ['breakable', 'wall', 'route', 'roadmap'],
  },
  {
    slug: 'furnishings',
    title: 'Diner and motel furniture',
    summary: 'Compare three variations on a booth, bed or lamp, then see them in a complete room.',
    area: 'Weather & World', layer: 'experimental', icon: '🪑', tint: 'linear-gradient(140deg,#593722,#253d4a)',
    about: ['The same furniture recipes build individual pieces and furnish whole rooms.'],
    cost: [['Designs', '30'], ['Variations shown', '3 per item']],
    snippet: `const booth = buildFurnishing({ kind: 'booth', seed: 17, lod: 'close' });`,
    keywords: ['motel', 'furniture', 'booth', 'diner'],
  },
  {
    slug: 'rooms',
    title: 'Rooms from rules',
    summary: 'Start with a floor plan, then walk into a diner or motel room. Roll a new layout and check the view from the window.',
    area: 'Weather & World', layer: 'experimental', icon: '🛎️', tint: 'linear-gradient(145deg,#163934,#bf6740)',
    about: [
      'The plan and the walk use the same walls, doors and furniture. Clear spaces in front of the furniture let you reach each seat and fixture.',
    ],
    cost: [['Furniture designs', '30 in the collection'], ['Diner footprint', '18 × 8 m']],
    snippet: `const room = floorPlan('diner', 17);
console.log(room.windows.length, room.items.length);`,
    keywords: ['interior', 'walk', 'furniture', 'diner', 'booths', 'motel', 'floor plan', 'buildings'],
  },
  {
    slug: 'towns',
    title: 'A town at Exit 195',
    summary: 'See how a town grows uphill from a highway ramp. Compare three layouts from above, then look around Main Street at eye level.',
    area: 'Weather & World', layer: 'experimental', icon: '🛣️', tint: 'linear-gradient(145deg,#163b45,#779958)',
    about: [
      'The road and survey come from Night Drive and USGS terrain. The town is fictional. Lots face a street and the buildings share one mesh.',
    ],
    cost: [['Seed 17', '49 buildings'], ['Street grade limit', '7.5%']],
    snippet: `const town = townBlocks(survey(exitLand(service)), 17);
console.log(town.streets.length, town.lots.length);`,
    docs: [{ label: 'The Exit 195 study', href: GH + 'docs/roadmap/exit195.md' }],
    keywords: ['streets', 'night drive', 'town', 'terrain', 'lots', 'roads', 'buildings', 'diner', 'motel'],
  },
  {
    slug: 'buildings',
    title: 'Buildings from rules',
    summary: 'Nine kinds of building, from a thatched cottage to glass towers, each made from a handful of numbers. Fly past a whole harbor town at dusk, then roll another one.',
    area: 'Weather & World', layer: 'experimental', icon: '🏙️', tint: 'linear-gradient(145deg,#1c2551,#c8705e)',
    about: [
      'A building is a few numbers: width, depth, floors, windows, a seed. The rules place doors, windows, balconies, signs and roofs, and the same numbers always give the same building.',
      'The town is 49 buildings and 11 cottages. All street buildings share one mesh and one sheet of paint, so their walls are one draw. Each has four distances, down to a flat picture far away.',
      'Every kind has its own page: change its size with the sliders or the handles, lock what you like and roll the rest. In Studio you shape one, save it and place it in your world.',
    ],
    cost: [
      ['Town', 'High: 46 to 60 thousand triangles in view, mirrored water included. See Settings on the page for what is drawn now'],
      ['Walls', '1 draw for up to 60 street buildings; 4 draws for a village of 40 cottages'],
      ['Far away', '2 triangles per building'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { buildStreetHouse, districtSteps, buildingDesign, rollDesign } from 'fresnel-engine/experimental';

const shop = buildingDesign({ kind: 'shop', floors: 3 });
const lots = Array.from({ length: 20 }, (_, i) => ({
  building: buildStreetHouse(rollDesign(shop, new Set(), i)),
  x: i * 15, z: 0,
}));
const work = districtSteps(lots, 19); // seven in the evening: the windows are lit
let step = work.next();
while (!step.done) step = work.next(); // or one step per frame
scene.add(step.value.mesh);
// every frame
step.value.update(camera);`,
    docs: [{ label: 'Buildings from rules', href: GH + 'docs/roadmap/buildings.md' }],
    keywords: ['buildings', 'houses', 'city', 'town', 'skyline', 'street', 'cottage', 'village', 'tower', 'shop', 'factory', 'garage', 'procedural', 'timber', 'LOD'],
  },
  {
    slug: 'ground-tracks',
    title: 'Ground that remembers',
    summary: 'Tire tracks and boot prints in snow, sand, mud and grass. Snow fills them again, waves wash them away, blades of grass stand up behind you.',
    area: 'Weather & World', layer: 'experimental', icon: '🐾', tint: 'linear-gradient(145deg,#2c4a78,#c9d8ee)',
    about: [
      'The car and the walker drive and walk by themselves. Press and hold anywhere and the car comes to your finger; the arrow keys work too.',
      'The engine keeps one small map of a 60 m square that moves with the view: how deep the ground is pressed, the raised edge, bare soil and water. Tires, boots, bodies, blasts and boat hulls press into it in one draw, however many there are.',
      'Each ground forgets in its own time. Grass stands up after half a minute, snow stays until new snow falls, and the sea smooths the beach.',
    ],
    cost: [
      ['Map', '2 pictures of 2048² (High) or 1024² (Phone), 4 bytes per point: 32 MB or 8 MB'],
      ['Draws', '1 for all prints of a frame, 1 for the slow fading (about 8 times a second), 1 where the map moves on'],
      ['In a material', '1 texture. This page reads it seven times per pixel, to shade the walls of a rut'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { buildReactingGround } from 'fresnel-engine/experimental';

const ground = buildReactingGround(renderer, scene, { fiveLane: false, uniformKind: 'snow', attachOverlay: false });
await ground.prepare(renderer); // before play: nothing compiles later

// in your ground material
const { deform, fade } = ground.sampleDeform(positionWorld.xz); // r depth, g edge, b soil, a water

// when a wheel has moved
ground.stamp({ shape: 'tire', ax, az, bx, bz, width: 0.17, phase: travelled });
// every frame
ground.update(dt, player.x, player.z, { wetness: 0, snowRate: 0.1, waveFrontZ: 0, waveActive: false });`,
    docs: [{ label: 'Ground that remembers', href: GH + 'docs/roadmap/ground-tracks.md' }],
    keywords: ['tracks', 'footprints', 'snow', 'sand', 'mud', 'grass', 'tire', 'prints', 'deform', 'beach', 'car'],
  },
  {
    slug: 'lens-light',
    title: 'Light in the lens',
    summary: 'A harbor road from sunset to a rainbow: lens flares, a lighthouse beam, halos round lamps in mist, headlights in the rain.',
    area: 'Lighting', layer: 'experimental', icon: '🌅', tint: 'linear-gradient(145deg,#1d2145,#e08a4e)',
    about: [
      'Bright light does things to a camera and to the air. Sun, lamps and headlights throw flares and reflections inside the lens, and hide behind whatever stands in front of them. In mist and rain every lamp gets a halo.',
      'When a shower ends and the sun is low, a double rainbow stands opposite the sun, where a real one would.',
      'Pick a moment, or let the evening go on by itself.',
    ],
    cost: [
      ['Flares', '2 draws for all lights together: one checks what is hidden, one draws'],
      ['Halos, light pools, car lamps', '1 draw for all of them'],
      ['Rainbow', 'no draw and no texture: part of the sky'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { LensFlares, FLARES, GlowSprites, emitLampHalos, lampHaloAmount } from 'fresnel-engine';

const flares = new LensFlares({ tier: pipeline.tier });
pipeline.setLateLayer(flares);
const glows = new GlowSprites(400);
scene.add(glows.mesh);

// every frame
flares.begin();
flares.offer({ key: 'sun', kind: FLARES.sun, far: true, x: sun.x, y: sun.y, z: sun.z, level: 1, r: 1, g: 0.86, b: 0.62 });
flares.update(dt, camera);
glows.begin();
emitLampHalos(glows, lampPositions, camera.position, () => 0, () => true, { air: mist, strength: lampHaloAmount(night, rain, mist) });
glows.end();`,
    docs: [{ label: 'Light in the lens', href: GH + 'docs/roadmap/lens-light.md' }],
    keywords: ['lens flare', 'glare', 'bloom', 'halo', 'mist', 'rain', 'rainbow', 'headlights', 'lighthouse', 'sunset', 'night'],
  },
  {
    slug: 'tree-designer',
    title: 'Tree designer · The orchard',
    area: 'Nature', layer: 'core', icon: '🌳', tint: 'linear-gradient(145deg,#30473e,#866638)',
    summary: 'Visit 30 kinds of tree. Grow a willow from a sapling, then compare the same seed at 100 years.',
    about: ['One skeleton gives three meshes. At a distance the engine draws two triangles with 16 or 32 baked views of the actual crown.', 'Open Trees in Studio to change the shapes and plant your own grove.'],
    cost: [['Instances', '180 trees · 30 designs'], ['Phone', '1,400 triangles per near tree here'], ['Far', '2 triangles per tree']],
    snippet: `const ash = DesignedTree.build({preset: 'ash_medium', seed: 17});
console.log(ash.triangles);
ash.dispose();`,
    docs: [{label:'Tree designer',href:GH+'docs/roadmap/studio-trees.md'}],
    keywords:['forest','oak','pine','branch','seed','grove','LOD','season'],
  },
  {
    slug: 'dense-scenery',
    unlisted: true,
    title: 'Dense scenery & GPU meshlets',
    summary: 'Three CC0 Poly Haven photogrammetry rock/cliff scans (5.11M tris) driven by three.js r188 MeshletDrawingPipeline vs fair normal-mapped reduced twins.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🪨',
    tint: 'linear-gradient(135deg,#4f4b44,#2d4866)',
    about: [
      'Uses <code>three.js r188</code> native <code>MeshletDrawingPipeline</code> (64-triangle meshlets, hierarchical DAG option, and HZB occlusion culling) on WebGPU desktops.',
      'Instanced across a winding canyon from three CC0 Poly Haven 1k scans (<code>10.71 MB</code>, loaded only on this page): <code>namaqualand_cliff_01</code>, <code>namaqualand_boulders_01</code>, and <code>rock_face_01</code>.',
      'Fair <b>Regular baseline</b> renders the exact same three scans simplified via <code>meshopt_simplifier.simplifyWithAttributes</code> (<code>~403k</code> tris) with their baked albedo, OpenGL normal, and ARM maps.',
    ],
    cost: [
      ['Desktop (WebGPU)', 'GPU-driven cluster culling + LOD (`pipeline.info.triangles`, `lodThreshold`)'],
      ['Shadow maps', 'Cluster LOD selected by shadow texel error (no r186 geometry-swap bug)'],
      ['Phone / WebGL 2', 'Reduced geometry fallback via StandardDrawingPipeline'],
    ],
    snippet: `import { MeshletDrawingPipeline } from 'three/addons/pipelines/MeshletDrawingPipeline.js';
renderer.drawingPipeline = new MeshletDrawingPipeline({
  lodThreshold: 1.0,
  lodTransition: 0.14,
  occlusionCulling: true,
  dag: true,
});`,
    docs: [{ label: 'Dense geometry report', href: GH + 'docs/roadmap/dense-geometry.md' }],
    keywords: ['meshlet', 'cluster', 'nanite', 'dense', 'lod', 'hzb', 'occlusion', 'dag', 'r188'],
  },
  {
    slug: 'hyper-foliage',
    title: 'Biomes: trees, palms, grass & LOD',
    summary: 'RDR2-inspired matte botanical suite: oak/maple/birch/spruce, ponderosa pines, weathered snags, coconut & fan palms, sagebrush, monstera, agave, mossy boulders, grass & 8×8 impostors.',
    area: 'Nature',
    layer: 'core',
    icon: '🌲',
    tint: 'linear-gradient(135deg,#2a4834,#1c3548)',
    about: [
      '<code>buildHyperTextureLibrary</code> + <code>buildBiomeTextureLibrary</code> pack all tree & undergrowth maps into compact 2×2 shared atlases (zero downloads, edge-bleed dilated) with matte <code>MeshLambertNodeMaterial</code> shading to eliminate harsh white PBR sky glare on backlit crowns.',
      '<b>Mountain & Forest</b>: ponderosa pines (tall bare lower bole, asymmetric open horizontal needle pads), weathered dead snags (zero alpha overdraw), mossy granite boulders, dusty silver-sagebrush, oak/maple/birch/spruce, curved-blade sage-olive grass, pinpoint wildflowers, clover & ferns.',
      '<b>Tropical & Coastal</b>: leaning ring-scarred coconut palms with dead hanging skirts & sweeping pinnate fronds, starburst fan palms, fenestrated giant monstera/elephant-ear clumps, and agave/yucca sword rosettes.',
      'Switch between <b>Mountain Foothills</b>, <b>Tropical Coast</b>, <b>Forest Valley</b>, <b>Urban Park (Curbside budget)</b>, and <b>All-Species Arboretum</b>. Mood buttons switch between <b>Crisp RDR2</b>, <b>Golden Hour</b>, <b>Misty Pines</b>, and <b>Overcast</b>.',
    ],
    cost: [
      ['Biomes', 'Mountain (pines/snags/sage/boulders), Tropical (palms/monstera/agave), Forest & Curbside Park'],
      ['Shading', 'Matte Lambert + normal maps + capped directional SSS (zero white Fresnel glare, phone-friendly)'],
      ['LOD & Variety', 'IGN stipple cross-fade, 2 skeletons per species, 3 rock archetypes, bow/lean & grove tinting'],
      ['Impostors', '8×8 2-RT impostors for oak/birch/spruce/maple + pine/palm/fanPalm (~30 MB total VRAM)'],
      ['Backends', 'WebGPU and WebGL 2 from the same TSL node materials'],
    ],
    snippet: `const texLib = gpu.buildHyperTextureLibrary(256, 256);
const wind = gpu.buildWind();
const forest = gpu.buildHyperForest(spots, [], renderer, wind, texLib);
const under = gpu.buildHyperUndergrowth(layout, wind, texLib);
scene.add(forest.group, under.group);
camera.layers.enable(gpu.NO_DEPTH); // 8×8 impostors
forest.update(camera, {
  season: 'Autumn', sunDir, sunColor, windAnim: true, gameBudget: true,
  lodBias: 1, forceLod: -1, smoothLod: true, impostors: true,
  culling: true, debugMode: 'off', snow: 0, wetness: 0, sssStrength: 0.85,
});`,
    docs: [{ label: 'WebGPU modules (foliage)', href: GH + 'docs/WEBGPU_MODULES.md' }],
    keywords: ['hyper', 'trees', 'grass', 'shrub', 'hedge', 'flowers', 'clover', 'oak', 'birch', 'spruce', 'maple', 'lod', 'impostor', 'sss', 'budget', 'curbside', 'foliage'],
  },
  {
    slug: 'world-roads',
    title: 'A road between two towns',
    summary: 'Drive five kilometers from one of Curbside’s towns into another, through traffic, with no loading screen and no fog bank.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🛣️',
    tint: 'linear-gradient(145deg,#33576b,#b8a05c)',
    about: [
      'The road is one smooth line. A hundred meters of it at a time are written into buffers that are there from the start, finer the nearer they are. So nothing is allocated while you drive.',
      'The next town is begun early enough for your speed and built in small pieces between the frames. The one behind you is let go of. Halfway, where neither can be seen, the scene changes over to the next town’s numbers, and nothing jumps.',
      '<b>W</b> and <b>S</b> go faster and slower, <b>A</b> and <b>D</b> steer, <b>T</b> turns you round.',
    ],
    cost: [
      ['Draws', 'One for each piece of road, about 20, and two for each kind of vehicle in sight'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const line = new RoadLine(points, { from: [1, 0], to: [1, 0] });
const places = new RoadPlaces(towns, { sight: 900 }, build, letGo);
// every frame
const { x, y, z } = line.at(s, 0, spot);
if (places.update(x, y, z, speed)) moveEverything(places.shift);
ribbon.update(s, way, speed);`,
    docs: [{ label: 'How it works, and what Curbside would need', href: GH + 'docs/roadmap/world-roads.md' }],
    keywords: ['road', 'highway', 'streaming', 'town', 'loading', 'travel', 'curbside', 'traffic', 'floating origin'],
  },
  {
    slug: 'terrain',
    title: 'Terrain',
    summary: 'A 1.4 km landscape in one instanced draw: quadtree level of detail, a streamed virtual texture and layered PBR ground blended by biome.',
    area: 'Nature',
    layer: 'core',
    icon: '⛰️',
    tint: 'linear-gradient(135deg,#4a3b26,#2c4a3a)',
    about: [
      'The ground is a quadtree (CDLOD): the 1400 m square splits into four, then again, down to 21.9 m patches close to the camera (1.37 m between vertices). Every patch is the same 16×16-cell tile, so the whole landscape is <b>one instanced draw</b>. Vertices slide towards their parent grid as a patch nears the next level, so detail changes without popping, and skirts hide cracks between levels. Patches outside the view are skipped on the CPU.',
      'The height, normal and biome (meadow, dry alpine earth, sand, rock, mud) are baked once into two 512² maps from your <code>heightAt(x, z)</code>. The surface blends four PBR layers by those weights with height-aware edges, triplanar rock on cliffs, hex-tiling to hide repeats, detail normals and micro-AO.',
      'The <b>virtual texture</b> bakes that blend into pages of one 2048×1024 atlas: 96 near pages of 16 m (13 cm per texel) streamed ahead of the camera, a 320 m window that follows it and one page for the whole map. With it on, a pixel reads the atlas instead of blending every layer.',
      'Use <b>Show → LOD levels</b> or <b>Wireframe</b> to see patch size grow with distance (blue = coarse, orange = fine, white = patch borders), <b>Virtual-texture pages</b> for the page grid (green/teal = near pages, blue = the 320 m window, amber = the whole-map page), and <b>Freeze LOD selection</b>, then fly on, to see the chosen patches and the culled ones.',
    ],
    cost: [
      ['Draws', '1 instanced draw for the whole landscape (terrainLod.ts); this page shows 4 in all, with its sky dome and lake'],
      ['Triangles', '640 per patch (16×16 cells + 4 skirts), at most 320 patches = 204,800 (terrainLod.ts). Observed on this page: about 90 patches (58k triangles) on the valley floor (265 with frustum culling off), about 50 (31k) from high altitude'],
      ['Startup bake (CPU)', '512² height+normal (RGBA16F, 2 MB) and biome (RGBA8, 1 MB) maps, "~6 ms" per the comment in terrainLod.ts; 5 heightAt calls per texel'],
      ['Virtual texture', '2048×1024 RGBA8 atlas (8 MB): 96 near pages of 128² px, a 512² window rebaked when the camera moves 32 m, a 512² whole-map page baked once; at most 8 page bakes per frame, none once settled (terrainVt.ts)'],
      ['Surface textures', '3 four-layer 512² array textures (albedo, normal, height/AO/roughness); KTX2 BC7 / ASTC / ETC2 where supported (4.2 MB of files for the 4 terrain layers), else 0.43 MB of WebP with the maps derived on the CPU (pbrTextures.ts)'],
      ['Limits', 'fixed 1400 m extent (TERRAIN_SIZE); near VT pages only within ±256 m of the origin; split distance fixed at 2.05× patch size'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const world = createWorldQuery({ heightAt, waterY: -0.6 });
const { pbr } = await buildPbrLibraryAsync(renderer);
const surface = createSurfaceUniforms();
const maps = buildTerrainMaps(world);          // 512² height/normal + biome
const vt = buildTerrainVT(world, pbr, maps);   // 2048×1024 page atlas
const qt = buildQuadtreeTerrain(world, maps);  // one InstancedMesh
attachTerrainSurface(qt.material, pbr, surface,
  { biomeNode: qt.vBiome, geomNormalNode: qt.vWorldNormal, vt });
scene.add(qt.mesh);
// every frame, before rendering:
qt.update(camera, { enabled: true, culling: true, lodDebug: false });
vt.update(renderer, camera, true, false);`,
    docs: [
      { label: 'WebGPU module map (terrain)', href: GH + 'docs/WEBGPU_MODULES.md' },
      { label: 'terrainLod.ts', href: GH + 'src/webgpu/terrain/terrainLod.ts' },
      { label: 'terrainVt.ts', href: GH + 'src/webgpu/terrain/terrainVt.ts' },
      { label: 'Render Lab (terrain in a full scene)', href: '../../render-lab/index.html' },
    ],
    keywords: ['terrain', 'lod', 'cdlod', 'quadtree', 'virtual texture', 'clipmap', 'biome', 'pbr', 'heightmap', 'landscape'],
  },
  {
    slug: 'shadows-gi',
    title: 'Shadows & bounced light',
    summary: 'Paged virtual shadow maps that stay sharp from your feet to 440 m out, and probe + screen-space GI that fills the shade with light bounced off sunlit surfaces, in their colour.',
    area: 'Lighting',
    layer: 'core',
    icon: '🌗',
    tint: 'linear-gradient(135deg,#2b2b40,#6b5a3a)',
    about: [
      '<b>Virtual shadow maps</b> (<code>buildVirtualShadowMap</code>) cut the sun\'s view into 4 nested clipmap tiers of 2×2 pages each, 36 m, 84 m, 196 m and 440 m across (3.5 to 43 cm a texel), all in one 2048² atlas. Pages snap to their own size, so they are cached: a page is redrawn only when the camera crosses a page boundary or the sun turns more than about 0.15°. With a still camera and sun the shadow pass draws nothing. Sweep the sun and watch the stats count baked pages; switch to the plain shadow map and the obelisks past its 58 m box lose their shadows.',
      '<b>Global illumination</b> (<code>buildGiSystem</code>) relights a grid of 8×3×8 = 192 irradiance probes on the CPU against an analytic signed-distance description of the scene (<code>GlobalSdf</code>), which you write for your level. <b>SSGI + probes</b> adds one half-resolution screen-space bounce ray per pixel, falling back to the SDF and then the probes when the ray leaves the screen. <b>Sky visibility</b> is the cheap mode: it uses an imagined sunlit bounce instead of tracing the sun.',
      'Press <b>G</b> to flip GI on and off: the pergola\'s shadow stripes on the paving, the low wall\'s shaded side and the underside of the ball fill in with light bounced off the sunlit paving and walls. The bounce takes the colour of what it came from and of what it lands on (it is tinted by each surface\'s own albedo, from the normals pre-pass): the white ball\'s shaded underside warms with the terracotta paving, the plinth\'s face toward the red wall picks up a little red, and the red and green walls\' shade fills in red and green. <b>Sky fill light</b> turns down the sky\'s own ambient so the bounce is easier to see. <b>Bounce strength</b> scales the indirect light (<code>gi.uniforms.uStrength</code>; live, no probe relight). The <b>wipe</b> shows the raw lit scene pass on the left: no virtual shadows, GI or AO. <b>Debug view</b> colours the VSM tiers, shows where each pixel\'s GI came from (green screen, gold SDF, cyan probe, blue sky), or draws the 192 probes.',
      'Both plug into <code>GamePipeline</code> through <code>deps</code> and are switched with the <code>shadows</code> and <code>giMode</code> settings. The probe grid\'s placement is still fixed (x −21…21, y 0.95…6.25, z −18…24 m), so build the GI area inside it. Camera moves and jumps need nothing from you: each tier\'s pages carry the light-space depth origin they were baked with in their cache key and are re-baked when it moves; <b>Camera drift</b> keeps the camera swinging so you can watch them.',
    ],
    cost: [
      ['VSM atlas', '2048² half-float colour + depth buffer: 16 pages of 512², 4 tiers (virtualShadowMaps.ts)'],
      ['VSM draws', '0 on still frames; up to 4 dirty pages (one tier) a frame while the camera or sun moves, each a clear quad + a scene draw (MAX_BAKES_PER_FRAME in virtualShadowMaps.ts)'],
      ['VSM shading', '5-tap rotated PCF in a full-screen post pass; needs the normals pre-pass'],
      ['Plain shadow map (compare)', 'GameSky sun: 2048² (1024² on phone / low), a 58 m half-span box round the camera (gameSky.ts)'],
      ['GI probes', '192 probes × 16 rays, one 64×12 RGBA16F texture; all 192 relit on the first frame, then 48 a frame while the sun or the sun / sky colours change, 24 while settling, 2 when still (gi.ts update)'],
      ['GI on the GPU', '2 half-res passes: the trace (8 screen steps + 4 SDF steps) and a 5-tap bilateral denoise, then a composite in the post chain (gi.ts ScreenSpaceGiNode)'],
      ['GI albedo', 'one extra RGBA8 attachment on the normals pre-pass (4 bytes a pixel, written while GI is on), read by the composite (gi.ts SurfaceAlbedoNode)'],
      ['GI on the CPU', '"192 probes priority-relit on CPU (<0.15 ms)" (core/features.ts, giMode)'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const sdf: GlobalSdf = { evalCpu, evalTsl, interiorTsl }; // your level, as boxes & spheres
const gi = buildGiSystem(pipeline.world, scene, sdf);
const vsm = buildVirtualShadowMap();
pipeline.setDeps({ gi, vsmPages: vsm });
pipeline.set('shadows', 'virtual (paged)');
pipeline.set('giMode', 'SSGI + probes');
gi.uniforms.uStrength.value = 1; // bounce strength, live
// every frame, after sky.update(), before pipeline.render(dt):
vsm.update(pipeline.renderer, scene, camera, sky.sunDir, { enabled: true, night: sky.night });
gi.update({ sunDir: sky.sunDir, sunColor: sky.sunColor, skyZenith: sky.skyZenith,
  skyHorizon: sky.skyHorizon, night: sky.night, lampsOn: false, fireIntensity: 0,
  mode: 'SSGI + probes', frozen: false, debugView: 'final' });`,
    docs: [
      { label: 'virtualShadowMaps.ts', href: GH + 'src/webgpu/lighting/virtualShadowMaps.ts' },
      { label: 'gi.ts', href: GH + 'src/webgpu/lighting/gi.ts' },
    ],
    keywords: ['shadows', 'vsm', 'virtual shadow maps', 'clipmap', 'gi', 'global illumination', 'ssgi', 'probes', 'sdf', 'bounce'],
  },
  {
    slug: 'post-optics',
    title: 'Reflections, god rays & lens',
    summary: 'Hi-Z screen-space reflections, god rays, shadowed volumetric light and a physical bokeh lens, all in the pipeline\'s post chain.',
    area: 'Post & Grade',
    layer: 'core',
    icon: '📷',
    tint: 'linear-gradient(135deg,#3a1f4a,#1f3a5c)',
    about: [
      'A roofed hall with a polished floor, lit only through a lattice gate that faces a low sun. Every effect here is part of <code>GamePipeline</code>\'s post chain (<code>buildPost</code>). You switch them with <code>set()</code> and the runtime setters.',
      '<b>Screen-space reflections</b> trace the depth buffer at half resolution. They walk a 5-level min-depth pyramid (Hi-Z), refine each hit, and blend the result over 8 frames. A surface takes part through <code>material.userData.reflectivity</code>, a TSL node from 0 to 1. Only what is on screen can be reflected, so the reflections fade at the screen edges. <b>Trace</b> compares the refined trace with three.js\'s <code>SSRNode</code>.',
      '<b>God rays</b> march 24 steps from each pixel toward the sun on screen at half resolution, looking for open sky in the depth buffer. They cost nothing while the sun is off screen. <b>Volumetric light</b> marches the first 60 m of air against a depth map drawn from the sun, so the gate\'s bars cast real shadows through the haze, even with the sun off screen. <b>Haze density</b> is the frame\'s <code>fogMul</code>.',
      '<b>Depth of field</b> works out a physical circle of confusion from the focus distance and f-stop. It blurs the near and far layers apart and shapes highlights with 5 to 8 aperture blades. The <b>lens</b> pass adds a vignette, chromatic aberration toward the edges and film grain. <b>Split</b> is the chain\'s own before/after wipe: on the left the raw scene pass (Reinhard), on the right the full chain.',
      '<b>Lens flares</b> are what a strong light does to a camera: a glow, a few uneven rays, a thin streak and some faint reflections. The sun and the searchlight on the left share one draw, <code>LensFlares</code>, and so would a hundred more lights. The GPU looks at the depth round each one, so the wall between the slots hides the sun and the glare fades in a tenth of a second. The heart of each glare is brighter than white, which is what feeds the bloom.',
      'The strength sliders, focus, aperture, blades and haze are uniforms: changing them never rebuilds anything. The volumetric, DoF, lens and trace-quality switches rebuild the chain once, behind a short "Applying graphics settings…" notice. AgX grading, the bloom\'s day/night energy and neon road reflections are on the <a href="../colour-grade/index.html">Colour grade &amp; neon</a> page.',
    ],
    cost: [
      ['SSR', '~0.75 ms at 1280×720 on High (Quadro P1000, Curbside; docs/archive/engine/OPTIMIZATION_BACKLOG.md item 0). At strength 0 it skips its pyramid, trace and history passes (CHANGELOG 6.17.3). Also needs the normals and reflectivity pre-pass, which is a second draw of the scene.'],
      ['SSR passes', '5 Hi-Z depth levels from half resolution, a half-res trace (1 ray, or 2 on new glossy pixels), an 8-frame history, then a full-res composite (ssr.ts, hiz.ts)'],
      ['God rays', '1 half-res pass, 24 depth taps a pixel, drawn only while the sun is on screen (post.ts GodRaysNode). Not timed on its own.'],
      ['Volumetric light', 'a 1024² depth map from the sun, redrawn only when the sun or camera moves. Then either half res with 16 steps, history and a depth-aware upsample, or full res with 40 steps every frame (volumetric.ts). Rated "high" in features.ts. Not timed on its own.'],
      ['Depth of field', '1 half-res gather pass (24 golden-angle taps) and a full-res composite (cameraOptics.ts CinematicDofNode)'],
      ['Lens', '1 full-screen pass. With SMAA on, it also keeps SMAA\'s blend out of the output pass, which adds one more pass (CHANGELOG 6.21.0).'],
      ['Bloom', '0.43 ms at 1280×720 on High (P1000; OPTIMIZATION_BACKLOG item 0). 7 half-size levels down and back up (bloom.ts).'],
      ['Lens flares', '2 draw calls for all lights together: a strip a few pixels long that looks at the depth, and the flares\' quads (2 triangles each, up to 7 a light). They cover at most 0.55 of the picture on phone, drawn at half its size, and 1.2 on High. Not timed on its own (lensFlares.ts).'],
      ['Default tiers', 'SSR and volumetric light: Ultra · god rays and lens: Medium and up · DoF: off on every tier (features.ts PRESETS)'],
    ],
    snippet: `const pipeline = await GamePipeline.create(scene, camera, {
  settings: { volumetric: true, lens: true },
});
const sky = new GameSky(scene, pipeline, { hour: 17.6 });
floorMat.userData.reflectivity = float(0.8); // what SSR traces (0 = skip)

pipeline.set('ssr', true);        // compile it in (setSsr alone: High/Ultra)
pipeline.setSsr(1);               // strength; 0 idles it, no rebuild
pipeline.godRaysStrength = 1.4;   // uniform
pipeline.set('dof', 'cinematic bokeh');
pipeline.setDof(1, 6.5);          // focus at 6.5 m
pipeline.set('dofFstop', 1.8);    // uniform
pipeline.setBloomStrength(0.9);

// every frame
sky.update(camera.position, dt);
pipeline.render(dt, undefined, { fogMul: 1.2, splitWipe: false });`,
    docs: [
      { label: 'Guide: GamePipeline settings and setters', href: GH + 'docs/GUIDE.md' },
      { label: 'ssr.ts (refined SSR)', href: GH + 'src/webgpu/post/ssr.ts' },
      { label: 'volumetric.ts', href: GH + 'src/webgpu/post/volumetric.ts' },
      { label: 'cameraOptics.ts (bokeh DoF)', href: GH + 'src/webgpu/post/cameraOptics.ts' },
      { label: 'lensFlares.ts', href: GH + 'src/vfx/lensFlares.ts' },
      { label: 'Optimization backlog item 0 (post-pass timings)', href: GH + 'docs/archive/engine/OPTIMIZATION_BACKLOG.md' },
      { label: 'Colour grade & neon (AgX, bloom energy)', href: '../colour-grade/index.html' },
    ],
    keywords: ['ssr', 'reflections', 'god rays', 'light shafts', 'volumetric', 'depth of field', 'bokeh', 'dof', 'lens', 'vignette', 'chromatic aberration', 'grain', 'bloom', 'hi-z', 'lens flare', 'glare', 'sun', 'headlights'],
  },
  {
    slug: 'measured-body',
    title: 'A measured body (trial)',
    summary: 'The same fall on three bodies: today\'s, and one from Meta\'s Momentum Human Rig without and with its corrections. And ten builds pushed alike.',
    area: 'Physics & Characters',
    layer: 'kit:characters',
    icon: '🧍',
    tint: 'linear-gradient(135deg,#3a4c5e,#6b4a36)',
    about: [
      'A trial, not a part of the engine yet. One file gives a skeleton of 127 joints, a closed skin of 2,461 points and 45 numbers for build, head and hands. The page hangs it on the 21 parts of <a href="../active-ragdoll/index.html">DMS</a>.',
      'Weights, inertia and thickness of each part come from the shape itself: the inside is filled with small cubes and each goes with the bones its skin goes with. So a heavy and a slim person fall differently.',
      'Where a joint bends, the plain blend of bones loses flesh. The 32 corrections that matter most in the poses DMS reaches put it back.',
    ],
    cost: [
      ['One person', '1 draw, 4,918 triangles, 127 bones, 32 morph targets'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const model = new BodyModel(await (await fetch('human.body')).arrayBuffer());
const person = new MeasuredPerson(model, { height: 1.9, weight: -1 });
const rig = new ArticulatedHumanoid(undefined, undefined, measuresFor(person, measure(person)));`,
    docs: [
      { label: 'The plan', href: GH + 'docs/roadmap/production-plan.md' },
      { label: 'Momentum Human Rig’s license (Apache 2.0). Its data is changed here', href: '../../licenses/mhr.txt' },
    ],
    keywords: ['body', 'dms', 'ragdoll', 'mhr', 'momentum', 'human', 'build', 'skinning', 'corrective', 'blend shapes'],
  },
  {
    slug: 'active-ragdoll',
    title: 'Active ragdolls & DMS',
    summary: 'Verlet active ragdolls with tier-capped crowd pools plus a 15-body XPBD Dynamic Motion Synthesis stack: SIMBICON balance, stumbling, wound-reach, ledge grabs, taser/fire and physical get-up.',
    area: 'Physics & Characters',
    layer: 'kit:characters',
    icon: '🤸',
    tint: 'linear-gradient(135deg,#6b2c1a,#1f2b4a)',
    about: [
      '<code>CharacterActor</code> simulates a 17-particle Velocity-Verlet skeleton (2 substeps × 8 distance-constraint iterations per frame) with soft joint limits, NASA Neutral Body Posture, PD muscle drives, self-preservation bracing/head-tuck, rotational impact whip, self-collision, and tier-capped crowd budgets (<code>RagdollBudgetPool</code>: 2 on Phone up to 8 on Ultra).',
      '<b>Dynamic Motion Synthesis (DMS)</b> layers a pure-TypeScript, zero-allocation <b>15-body XPBD articulated rigid-body solver</b> (<code>ArticulatedHumanoid</code>) with anthropometric inertias, 14 swing-twist/hinge joints, force-limited internal motors, 3D stair/box Coulomb friction, and force-limited world pin constraints.',
      '<code>DmsSupervisor</code> composes orthogonal reflex behaviors across body-region masks (<code>DMS_REGION</code>): <b>SIMBICON 3D balance &amp; Capture-Point stumbling</b> (<code>BalanceController</code>), anatomical <b>shot reactions</b> with wound-reach and leg buckle, <b>catch-fall</b> (airborne windmill + near-ground brace), <b>3D ledge grabs</b>, <b>taser / on-fire / writhe</b> status behaviors, and <b>physical roll-over &amp; get-up</b>.',
      'Use keys <b>1–5</b> for Verlet active ragdoll scenarios, <b>6</b> for a 15-body XPBD staircase tumble, <b>7–8</b> for SIMBICON shove &amp; stumble recovery, and <b>9</b> (plus the Taser / On Fire / Ledge Grab buttons) for composed DMS reflexes.',
    ],
    cost: [
      ['Solver', '17 Verlet particles, 2 substeps × 8 constraint iterations, zero per-frame allocations (activeRagdoll.ts)'],
      ['Tier caps', 'phone 2 · low 3 · medium 4 · high 6 · ultra 8 simultaneous active ragdolls; overflow drops to simple mode (RAGDOLL_ACTIVE_LIMIT)'],
      ['CPU, per ragdoll', '<0.08 ms per frame for a full active ragdoll (tests/activeRagdoll.test.ts); simple mode skips PD muscles, soft trig limits, self-collision and terminal twist'],
      ['Draws', '4 draws per procedural mannequin, or 1 skinned draw per material slot on the 18-bone humanoid (6 slots merged via mergeRigidParts)'],
      ['Backends', 'CPU solver; works identically on WebGPU and WebGL 2'],
    ],
    snippet: `const pool = new RagdollBudgetPool(pipeline.tier);
const actor = new CharacterActor(scene, heightAt);
actor.attachSkinnedModel(rig.root, clips);
pool.acquire(actor, actor.activeRagdoll, 100, 'active');

// Localized shoulder shot with BFS cascade, rotational whip & joint weakening:
actor.applyImpulseAtJoint(RAGDOLL_JOINTS.R_SH, new THREE.Vector3(-1, 0.1, 0), 11);

// Every frame:
actor.update(dt, time, null, collisionWorld);
const tel = actor.getRagdollTelemetry(); // muscleTone, braceWeight, headTuckWeight`,
    docs: [
      { label: 'activeRagdoll.ts', href: GH + 'src/physics/activeRagdoll.ts' },
      { label: 'character.ts', href: GH + 'src/physics/character.ts' },
      { label: 'GUIDE: Active ragdolls & RagdollBudgetPool', href: GH + 'docs/GUIDE.md' },
      { label: 'Alpine Sandbox (interactive F-key ragdoll)', href: '../../alpine-sandbox/index.html' },
    ],
    keywords: ['ragdoll', 'active ragdoll', 'verlet', 'pbd', 'physics', 'humanoid', 'skeleton', 'muscles', 'pd', 'bracing', 'nbp', 'crowd', 'budget'],
  },
  {
    slug: 'physics',
    title: 'Physics playground',
    summary: 'One interface for rigid bodies, joints, casts, sensors, water and a walking character, on the engine’s own solver or on Rapier.',
    area: 'Physics & Characters',
    layer: 'core',
    icon: '🧱',
    tint: 'linear-gradient(135deg,#7a3a1c,#16515c)',
    about: [
      'Walk with <b>WASD</b> or the stick, <b>Space</b> jumps, drag to look round, and click or tap to throw a ball at a spot. <b>E</b> blasts away what is near. The numbers <b>1–7</b> take you to each part of the yard.',
      'Everything here is written against <code>PhysicsWorld</code>: crates and a wrecking ball on a chain, a plank bridge on hinges, a sweeper with a motor, a lift on rails, a plate on springs, slopes of 20, 40 and 60 degrees, a moving platform and a turntable, a pool with waves, a gate that knows who is inside, a turning ray, a crate cast down to see where it would land, hills from a height field, a bowl from a mesh, and a curtain on its own layer that people walk through and balls don’t.',
      'The <b>Solver</b> menu builds the same yard on <a href="https://rapier.rs" target="_blank" rel="noopener">Rapier</a>, which is downloaded only then. The <b>Debug view</b> draws shapes, joints and contacts: orange is awake, green asleep, blue moved by hand, violet a sensor.',
      '<b>Save this moment</b> keeps a snapshot of the whole world. Going back to it gives the same bodies, joints, speeds and contacts to the last bit.',
    ],
    cost: [
      ['Built-in solver', '48 KB (gzip) with the character, the debug view and the Rapier adapter'],
      ['Rapier', '1.6 MB (gzip), an optional dependency that only games asking for it download'],
      ['CPU', 'see the bar above for this yard; the comparison has the numbers for fourteen scenes'],
      ['Debug view', '1 draw'],
      ['Backends', 'runs on the CPU, the same on WebGPU and WebGL 2'],
    ],
    snippet: `const world = createPhysicsWorld();
// or: await createRapierWorld(import('@dimforge/rapier3d-deterministic-compat'))
world.addBody({ kind: 'static', shape: { kind: 'box', size: [40, 1, 40] }, position: [0, -0.5, 0] });
const crate = world.addBody({ shape: { kind: 'box', size: [1, 1, 1] }, position: [0, 4, 0] });
const walker = world.addCharacter({ position: [3, 0, 0] });

// every frame:
walker.walk(x, z);
world.step(dt);
world.pose(crate, mesh.position, mesh.quaternion);`,
    docs: [
      { label: 'The interface, and the two solvers compared', href: GH + 'docs/roadmap/physics-world.md' },
      { label: 'Rapier’s licence (Apache 2.0)', href: '../../licenses/rapier.txt' },
    ],
    keywords: ['physics', 'rigid body', 'solver', 'rapier', 'joints', 'hinge', 'spring', 'motor', 'character controller', 'buoyancy', 'sensor', 'raycast', 'shape cast', 'snapshot', 'debug', 'stack'],
  },
  {
    slug: 'planet',
    title: 'From the street to space',
    summary: 'One planet, from the sand under your feet to the whole ball in the dark, in one pull without a cut.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🌍',
    tint: 'linear-gradient(135deg,#0b1d3a,#d9813f)',
    about: [
      'It starts by itself. To take over: <b>scroll</b> or <b>pinch</b> to climb and come down, <b>drag</b> to look round, or from higher up to turn the planet. <b>Tap</b> a spot from above to dive down and stand on it. The bar below sets the time of day: drag it and watch dusk travel round.',
      'Nothing is loaded on the way. One formula gives the height of the ground anywhere, on the CPU and in the shader. The planet is cut into squares that are finer near you, all drawn in one go; a square slides into the shape of the next wider one before it is swapped, so nothing jumps.',
      'The air is computed, not painted: blue by day, orange at the edge of the shadow, a thin bright rim from outside. The clouds are a layer with depth that one flies through. Towns are glows from far away and come apart into streets, lamps and houses on the way down.',
      'The planet has half the radius of the Earth, so the horizon bends sooner. Mountains, clouds and air are as high as on the Earth.',
    ],
    cost: [
      ['Draws', 'at most 23 a frame on a phone, 25 on high, all passes together'],
      ['Triangles', 'at most 130,000 on a phone, 577,000 on high'],
      ['Sent to the GPU', 'up to 44 KB a frame on a phone, 61 KB on high; nothing for new ground'],
      ['Memory', 'about 105 MB of pictures on a phone, 205 MB on high at 1440 x 900'],
      ['Not measured', 'frame rates on a real phone or computer: so far only a software renderer has drawn it'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const planet = await inSteps(planetSteps(planetFor(tier), webgl));
const journey = new PlanetJourney();
journey.stand({ lat: 16.99, lon: -6.73, heading: 98 });

function frame(dt) {
  journey.climb += dt / 15;      // 0 standing on it, 1 far out
  journey.update(dt);
  journey.aim(camera);
  planet.update(camera, { place: journey.place, altitude: journey.altitude, sun, dt });
  planet.render(renderer, camera);
}`,
    docs: [{ label: 'From the street to space: the guide', href: GH + 'docs/roadmap/planet.md' }],
    keywords: ['planet', 'globe', 'earth', 'space', 'orbit', 'atmosphere', 'clouds', 'terrain', 'horizon', 'city lights', 'stars', 'cdlod', 'quadtree', 'zoom'],
  },
  {
    slug: 'scans',
    title: 'Your own places',
    summary: 'A garden made of 630,000 soft splats, with a toy car, a glass ball and a lamp of the engine in it. Open a scan of your own: it stays on your device.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🏡',
    tint: 'linear-gradient(135deg,#6b4a1e,#3f5b2a)',
    about: [
      '<b>Open your own scan</b>, or drop one on the page: a Gaussian splat file (.ply, .splat or .spz) from a phone app or a training program, or a plain coloured point cloud (.ply). It is read here in the browser and is never uploaded.',
      '<b>Drive</b> the toy car with WASD, the arrow keys or a thumb on the screen. <b>Drag</b> to look around, scroll or pinch to come closer. <b>Tap</b> the floor to put the lamp there, or the glass ball or the car: choose in the panel.',
      'The car drives on a floor that is found in the splats themselves. Solid things hide the splats behind them and are hidden by those in front, throw their shadow on the lit ones, and their lamps light them up. If a scan lies on its side, turn it in the panel and the floor is looked for again.',
      'The garden is not a scan of a real place. It was painted by a script out of the engine\'s own cottage, trees and flowers, and lit with rays, to look like one. Its shadows were caught in the evening: another hour changes the colours, not where they fall.',
    ],
    cost: [
      ['Draws', '2 for the splats: closed surfaces into the depth buffer, then all of them, 2 triangles each; sorting in a worker, only when the camera moves'],
      ['Most splats', 'phone 300,000 · low 400,000 · medium 900,000 · high 1.5 million · ultra 3 million; a bigger scan is thinned'],
      ['Quadro P1000, 1080p', 'the garden: about 16 ms a frame, on high and on ultra; not timed on a phone'],
      ['Memory', '32 bytes for each splat on the graphics card, 16 to 48 more for colours that change with the view'],
      ['Download', 'the garden: 5.6 MB'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const { cloud } = await readSplats(file, file.name);
const pose = guessPose(cloud);
const ground = new SplatGround(findGround(cloud, pose));
const splats = new Splats(cloud, splatLimitsFor(tier));
splats.mesh.quaternion.set(...pose.rotation);
splats.mesh.scale.setScalar(pose.scale);
scene.add(splats.mesh);

// every frame, before drawing into a target of display colours:
splats.pixels.value.set(width, height);
splats.update(camera);
car.position.y = ground.heightAt(car.position.x, car.position.z);`,
    docs: [{ label: 'Scans: formats, limits and open points', href: GH + 'docs/roadmap/scans.md' }],
    keywords: ['scan', 'splat', 'gaussian', 'photogrammetry', 'ply', 'spz', 'photo'],
  },
  {
    slug: 'faces',
    title: 'Lively faces',
    summary: 'People who blink, look with their eyes before they turn their head, open their mouth when they speak, have a mood and hair of their own.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🙂',
    tint: 'linear-gradient(135deg,#d99a72,#3c5a72)',
    about: [
      'The head is one surface with real slits for the eyes and the mouth, worked out from numbers. Each thing it can do is the difference between two such heads, so any of them can be mixed.',
      'The <b>eyes</b> are there first, in a twentieth of a second; the head follows. The <b>mouth</b> opens with the loudness of what is heard. Lips are not read.',
      'In the <b>crowd</b> of 40, the four nearest have such a face. Walk along them and it goes over to whoever is nearest then.',
      'Eight <b>cuts</b>, from shorn to long, made of solid locks. All have the same corners, so changing one costs nothing. Press <b>Somebody else</b> for another face.',
    ],
    cost: [
      ['Draws', '1 for all the faces of a game together, 1 more in the shadow map'],
      ['Faces', 'The player and the four people nearest within 12 m; those farther off have a still one of 22 triangles'],
      ['Memory', 'One face for everybody: 10,400 triangles with hair, 3 MB of shapes and cuts'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const people = new CharacterBodies(scene, 'assets', {
  bodies: ['clerk', 'guard'], lod: { distance: 14, split: true },
  faces: { count: 4, distance: 12 },
});
guard.faceLook = { ...someFace(7), hairStyle: 'curly' };
guard.face.mood = 'angry';
guard.face.look(player.position);
guard.face.loudness = meter.read();   // new SpeechMeter(voice)
people.flushAll(undefined, undefined, camera.position, undefined, dt);`,
    keywords: ['face', 'expression', 'emotion', 'mood', 'blink', 'eyes', 'gaze', 'speech', 'mouth', 'hair', 'crowd', 'people'],
  },
  {
    slug: 'ropes',
    title: 'Ropes and cables',
    summary: 'Mooring lines, power lines, lamps on a string and a tow rope that pulls, all in one draw and asleep while they hang still.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🪢',
    tint: 'linear-gradient(135deg,#c8705e,#22304a)',
    about: [
      'A rope is a chain of points with length and weight. Its ends are tied to anything that moves: the boat rocks, and its lines dip, rise and lie on the stones.',
      '<b>Tow</b>: the tractor takes up the slack, the rope comes taut, and then the crate starts. The rope pulls on both and never pushes.',
      'Cables that hang still <b>sleep</b> and are not worked out at all. What you see of the wind in them is drawn by the graphics chip.',
    ],
    cost: [
      ['Draws', '1 for every rope there is, 1 more for all their lamps'],
      ['Processor', 'Nothing for one that sleeps, about 0.01 ms a frame for one that moves'],
      ['Work', '60 steps a second; the same steps give the same rope on every machine'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const ropes = new RopeSim({ ground: (x, z) => 0 });
const view = new RopeView(ropes);
scene.add(view.object);
ropes.add({ from: bollard, to: { on: boat, at: [4, 1.1, 0] }, length: 5 });
ropes.add({ kind: 'lights', from: postA, to: postB, length: 9 });
// every frame:
ropes.update(dt);
view.update(dt, camera, renderer.domElement.height);`,
    docs: [{ label: 'How to use it, what it costs, and its limits', href: GH + 'docs/roadmap/ropes.md' }],
    keywords: ['rope', 'cable', 'line', 'mooring', 'power line', 'string lights', 'tow', 'wire', 'physics', 'harbour'],
  },
  {
    slug: 'cloth',
    title: 'Cloth',
    summary: 'Flags, washing, awnings, sails and a tarpaulin that wave in the wind, lean on what they touch, and can be taken hold of. All in one draw.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '⛵',
    tint: 'linear-gradient(135deg,#b5342c,#f0e9da)',
    about: [
      'Each cloth is a net of points with weight, held at some of them. The wind presses on what stands across it, and eddies run along it. So a flag flaps, a sail fills and washing swings, all by the same rules.',
      'The <b>truck</b> takes the air along with it as it comes by. Its tarpaulin lies on the load and beats between its hooks.',
      '<b>Take hold</b> of any cloth with a finger or the mouse, and let go again.',
    ],
    cost: [
      ['Draws', '1 for all the cloths together, 1 more in the shadow map'],
      ['Processor', 'Out of sight, far away or in still air a cloth costs nothing'],
      ['Quadro P1000, 720p', '0.3 ms on the processor for 6 cloths of 12 × 8 points, 3 ms for 20 of 24 × 16'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const cloths = new ClothSim({ capacity: 6 });
const flag = cloths.add({
  kind: 'flag', size: [3, 1.9], pins: 'left',
  place: (u, v) => [0.1 + u * 3, 8 - v * 1.9, 0],
});
cloths.addBody({ kind: 'post', from: [0, 0, 0], to: [0, 8, 0], radius: 0.05 });
const view = new ClothView(cloths);
scene.add(view.mesh);
// every frame
cloths.setWind(6, 2);
cloths.update(dt);
view.update(dt, camera);`,
    docs: [{ label: 'How to use it, what it costs, and its limits', href: GH + 'docs/roadmap/cloth.md' }],
    keywords: ['cloth', 'flag', 'sail', 'awning', 'tarp', 'tarpaulin', 'washing', 'fabric', 'wind', 'soft'],
  },
  {
    slug: 'flocks',
    title: 'Flocks',
    summary: 'Up to a hundred thousand starlings at dusk that turn as one and part before a falcon, and a shoal that does the same before a shark.',
    area: 'Nature',
    layer: 'experimental',
    icon: '🐦',
    tint: 'linear-gradient(135deg,#b4532a,#1b1f3b)',
    about: [
      'Nobody leads. Each bird minds the seven or so nearest to it, turns by leaning into the turn, keeps its speed and stays over its roost. The cloud, its folds and its dark edges come of that.',
      'When the <b>falcon</b> stoops, those next to it roll over, and those next to them do the same a moment later: the dark wave runs through the flock faster than any of them flies.',
      '<b>Drag</b> and they follow your finger, or flee from it. <b>Roost</b> sends them down into the reeds, and up again. Under water the same rules, with other numbers, make a ball of sardines.',
    ],
    cost: [
      ['Draws', '1 a flock, 1 more for its reflection'],
      ['Animals', 'WebGPU: phone 10,000 · low 16,000 · medium 32,000 · high 60,000 · ultra 100,000. WebGL 2, worked out on the page: 6,000 to 12,000'],
      ['Work', '30 steps a second, each in 11 passes on the graphics chip; only where the thick of the flock is comes back, 16 bytes about four times a second'],
      ['Backends', 'WebGPU (compute) and WebGL 2 (the same rules on the page)'],
    ],
    snippet: `const flock = new Flock({
  renderer, count: flockCount(tier, flocksOnChip(renderer)),
  home: { x: 0, y: 60, z: -150, r: 45 },
});
scene.add(flock.mesh);
await flock.warm(15);           // behind the loading screen
// every frame:
flock.threat(0, falcon.position, 26);
flock.update(dt);`,
    keywords: ['birds', 'starlings', 'murmuration', 'boids', 'fish', 'shoal', 'swarm', 'compute', 'gpu'],
  },
  {
    slug: 'fracture',
    title: 'Things that break',
    summary: 'Any closed mesh breaks into its own pieces where it is hit, or is cut along a line, in a running game.',
    area: 'Physics & Characters',
    layer: 'core',
    icon: '🏺',
    tint: 'linear-gradient(135deg,#5b2333,#8a6a3b)',
    about: [
      '<b>Shoot</b>: tap a thing, and it breaks from that spot. Tap a piece, and it breaks again. <b>Cut</b>: drag a line across, and it is cut along it. With Shoot, a drag turns the view; two fingers or the right mouse button always do. <b>B</b> breaks everything, <b>R</b> puts it back.',
      'Each piece is a cell round a random point, and most points lie round the hit, so the splinters are small there. For the pane the pattern goes straight through. The pieces fit each other without gaps, and the inside has a look of its own: split wood, raw clay, chalk.',
      'Nothing is prepared. The work is spread over frames, about 1.5 ms in each, more in the first breaks and on a phone; the bar above says how much it was. A game can also break its models ahead of time and load the pieces.',
      'A mesh with holes, such as a crate without a bottom, has them filled. One that is open all over breaks as its hull or its box.',
    ],
    cost: [
      ['Breaking', 'crate into 30 pieces 4 ms, figure of 2,500 triangles 19 ms, spread over frames (Node, hive1)'],
      ['Draws', '1 for all pieces of one look, and 1 for their shadow; none while nothing is broken'],
      ['Physics', '24 pieces: 0.2 ms a frame while they fall, nothing once they rest'],
      ['Limits', 'phone 12 pieces and 3,000 triangles each, 3 things at once · high 36 and 6,000, 6 things'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
    ],
    snippet: `const limits = brokenPiecesFor(tier);
const pieces = new BrokenPieces(limits), work = new InFrames();
scene.add(pieces.mesh);

// it is hit at \`point\`:
const impact = crate.worldToLocal(point.clone()).toArray();
const model = await work.add(breakModel(meshArrays(crate), { ...limits, impact }));
crate.visible = false;
pieces.add(model, crate.matrixWorld, { impact: point.toArray() });

// every frame:
work.frame(1); // about a millisecond
pieces.update(dt, camera.position);`,
    docs: [
      { label: 'Things that break: the guide', href: GH + 'docs/roadmap/fracture.md' },
      { label: 'three-pinata, which it builds on (MIT)', href: 'https://github.com/dgreenheck/three-pinata' },
    ],
    keywords: ['fracture', 'break', 'shatter', 'voronoi', 'slice', 'cut', 'pieces', 'shards', 'glass', 'destruction', 'debris', 'pinata'],
  },
  {
    slug: 'fur',
    title: 'Fur you can brush',
    summary: 'A fox with a coat of strands that bend under a finger, move in the wind, clump when wet and glow against the light.',
    area: 'Nature',
    layer: 'experimental',
    icon: '🦊',
    tint: 'linear-gradient(135deg,#7a3412,#c98a3c)',
    about: [
      '<b>Drag over the fox</b> to brush it. The hair lies down the way your finger went, stays for a few seconds and rises again. Drag beside it to turn the view; two fingers or the wheel zoom. <b>Water</b> soaks it, and pressed again it shakes itself dry.',
      'On High and Ultra every hair is a ribbon that grows where the groom says: which way, how long, how flat. Guard hairs of six or seven pieces stand over a fine, shorter undercoat, and all lean together into tufts. A phone draws eleven layers for the depth of the coat and strands for its edge, from the same groom.',
      'Light runs along a hair as it does in life: a white highlight, a second one in the colour of the hair, and light that shines through from behind along the edge. The deeper a spot lies in the coat, the less light reaches it.',
      'The fox has no model file. Rods and eggs melted into each other make its body when the page loads.',
    ],
    cost: [
      ['Strands', 'phone 8,500 and 11 layers · medium 22,000 and 12 layers · high 158,000 · ultra 324,000'],
      ['Memory', '48 bytes a strand: 7.6 MB on High'],
      ['A stroke', 'one small texture is sent while you brush; the hair rises on its own, in the shader'],
      ['Backends', 'WebGPU and WebGL 2 from the same code'],
      ['Speed', 'not measured on a real graphics chip yet'],
    ],
    snippet: `const fur = new FurCoat(animal, {
  tier, coat: 'fox', // or silky, lamb, velvet, winter
  groom: (point, normal, out) => {
    out.way.set(0, -1, -0.3); // down and back
    out.length = 0.03;        // metres
  },
});

// every frame, after the animation:
fur.wind.set(0.4, 0, 0.1);
fur.update(dt, camera, renderer);

// a finger:
const hit = fur.hit(raycaster.ray);
if (hit) fur.brush(hit.point, moved, { radius: 0.03 });`,
    docs: [{ label: 'Fur: the guide', href: GH + 'docs/roadmap/fur.md' }],
    keywords: ['fur', 'hair', 'strands', 'shells', 'fox', 'animal', 'brush', 'groom', 'wet', 'wind', 'kajiya', 'marschner', 'coat'],
  },
  {
    slug: 'room-sound',
    title: 'Rooms you can hear',
    summary: 'Bounce a ball, then take it from a garage into a tunnel, a forest and a small room. Compare an open door with a solid wall.',
    area: 'Sound', layer: 'experimental', icon: '🏓', tint: 'linear-gradient(135deg,#183243,#694735)',
    about: ['Tap a place to hear its echo. Switch the room off for the dry sound. Try the same bounce with headphones and a phone speaker.',
      'Twenty rays find nearby materials and open sky. The early reflections and decay follow the listener. This trial uses box-shaped walls.'],
    cost: [['Acoustics','20 rays per sample'],['Output','Stereo or phone speaker']],
    snippet: `const walls = roomSound.buildDemoAcousticWorld();
const room = new roomSound.RoomSoundEngine(context);
room.update(roomSound.estimateRoomAcoustics([-12, 1.6, 0], [-10, 0.5, 0], walls));
room.playBallBounce();`,
    docs: [{ label: 'Sound guide', href: GH + 'docs/roadmap/sound-complete.md' }],
    keywords: ['audio','rooms','echo','reverb','rays','wall','door','tunnel'],
  },
  {
    slug: 'material-sound',
    title: 'The sound of materials',
    summary: 'Tap glass, drop a steel drum and break a tile. Cut a plank in half and listen to the change in pitch.',
    area: 'Sound', layer: 'experimental', icon: '🥁', tint: 'linear-gradient(135deg,#153c45,#80502c)',
    about: ['Choose an action, then touch anything on the bench. Switch between the measured material and a single plain thud.',
      'This trial uses twelve recipes from the material shelf. Size, shape and contact position change the ringing modes.'],
    cost: [['Materials','12 recipes, 3 sizes'],['Simultaneous sounds','24 maximum']],
    snippet: `const objects = new materialSound.MaterialSoundEngine(context);
objects.trigger({recipeId: 'glass_clear', size: 'small', kind: 'hit'});`,
    docs: [{ label: 'Sound guide', href: GH + 'docs/roadmap/sound-complete.md' }],
    keywords: ['audio','materials','tap','roll','scrape','glass','metal','wood'],
  },
  {
    slug: 'living-sound',
    title: 'A place that lives by ear',
    summary: 'A pond through a night and a morning, 24 hours in two minutes: birds, crickets, frogs, wind in each kind of tree, rain by what it falls on. All of it made in code. Run, and they fall silent.',
    area: 'Sound',
    layer: 'experimental',
    icon: '🐸',
    tint: 'linear-gradient(135deg,#14283a,#4c6a3a)',
    about: [
      'What you hear follows from what is there and what hour it is. Birds wake one after the other from 48 minutes before sunrise; crickets chirp by the warmth, 177 times a minute at 20 °C; a frog answers the one next to it.',
      'Gusts travel, so one tree speaks after the other. Pine needles sing higher the faster the wind; leaves rustle; dry grass hisses. A drop on water rings by the size of the bubble it takes under.',
      'Everything has its place in a <a href="../sound-space/index.html">SoundSpace</a>. No recordings are loaded.',
    ],
    cost: [
      ['Sounds', 'made in code, nothing to download'],
      ['Voices', '12 calls at once, 6 on a phone'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const living = new LivingSound(space); // a SoundSpace
living.place.add('treeFrog', 9, 0.4, 5);
living.addFoliage('pine', -26, -6, 9);
living.addRoof('tin', 14, 24, 3);
await living.prepare(); // while loading
// each frame
Object.assign(living.state, { hour, warmth, wind, rain });
living.step(dt);
space.frame(dt);`,
    docs: [{ label: 'Guide: a place that lives by ear', href: GH + 'docs/GUIDE.md' }],
    keywords: ['sound', 'audio', 'ambience', 'birds', 'crickets', 'frogs', 'rain', 'wind', 'nature', 'night', 'dawn'],
  },
  {
    slug: 'sound-space',
    title: '3D sound',
    summary: 'Sounds come from where they are: a side, a distance, a height, muffled behind walls, falling in pitch as they pass.',
    area: 'Sound',
    layer: 'core',
    icon: '🔊',
    tint: 'linear-gradient(135deg,#1d4f6b,#7a4a1c)',
    about: [
      'Tap once so that the browser lets sound play. Walk with <b>WASD</b> or the stick, drag to look round. The numbers <b>1–7</b> take you to each place. Two ears hear more: use headphones, or hold a phone sideways.',
      'A line runs from you to each sound. It fades where a wall stands between. Walk out of the bar and round the corner: the music loses its highs, not its beat, and they come back at the door.',
      'The siren drives by every twenty seconds. Its pitch falls as it passes. The sea has no single spot: all of the coast sounds, and turning round moves it to the other side. The alley echoes.',
      'Turn <b>Voices at once</b> down and the least audible sound goes first. Turn <b>3D sound</b> off to compare: then there is only left, right, louder and quieter.',
    ],
    cost: [
      ['One voice', 'a low-pass, a gain and a panner, kept for the next sound'],
      ['Walls', 'at most two lines tested a frame, and four more for new sounds'],
      ['CPU, per frame', 'see the bar above; about 0.02 ms for 16 moving voices on a server'],
      ['Headphones (HRTF)', 'several times as dear a voice; off unless you ask'],
      ['Backends', 'Web Audio, no graphics involved'],
    ],
    snippet: `const kit = new SoundKit(specs, Math.random, {
  voices: 24,
  walls: { blocked: (ax, ay, az, bx, by, bz) => world.blocks(ax, ay, az, bx, by, bz) },
});
// every frame:
Object.assign(kit.ear, { x, y, z, dirX, dirZ, vx, vz });
kit.step(audioContext, output, dt);
// car: a VehicleState. A VehicleActor has position, yaw and speed.
kit.loop('siren-1', 'siren', { x: car.x, z: car.z, vx: car.vx, vz: car.vz });
kit.space?.room(0.2 * kit.space.enclosed);`,
    docs: [{ label: 'Guide: 3D sound', href: GH + 'docs/GUIDE.md#3d-sound' }],
    keywords: ['sound', 'audio', '3d', 'spatial', 'panning', 'doppler', 'occlusion', 'walls', 'echo', 'reverb', 'hrtf', 'headphones', 'voices', 'siren'],
  },
  {
    slug: 'listening-mix',
    title: 'A mix that listens',
    summary: 'A street with a hundred sounds in which what matters stays clear, ears that ring after a blast, and a ring on the screen that shows from where a sound comes.',
    area: 'Sound',
    layer: 'experimental',
    icon: '👂',
    tint: 'linear-gradient(135deg,#6a3d22,#2a4a66)',
    about: [
      'Tap once so that the browser lets sound play, then listen: within a minute a phone rings, a parcel ticks, glass breaks on a roof, a drone comes over, a car comes from behind and a key beeps. Turn <b>the mix that listens</b> off and try again.',
      'Every sound says how loud it really is, in decibels. The ear has a window on that. A blast is not made louder than a speaker can play: everything else steps back, a moment before it.',
      '<b>Blast close by</b>: the world goes dull and the ears ring, for some seconds. The ringing can be turned off on its own.',
      'Three switches for what it comes out of. A phone cannot play low notes, so it gets their overtones, from which the ear makes them up again.',
    ],
    cost: [
      ['Weighing a hundred sounds', 'see the counter in the bar; 25 times a second'],
      ['Voices', '26, on a phone 14; the others cost nothing but their place in the list'],
      ['Backends', 'Web Audio, no graphics involved but the ring, a canvas'],
    ],
    snippet: `const ears = new Ears(context, context.destination);
const space = new SoundSpace(context, ears.input, { voices: 12, loops: 12 });
const mix = new ListeningMix(space, { voices: 10 });
mix.onLoud = (level, at) => ears.hit(level, at);
const phone = mix.add({ buffer: bell, x: 6, z: 4, loud: 60, loop: true });
phone.matters = 0.9;
// every frame:
mix.step(dt);
ears.step(dt);
space.frame(dt);`,
    keywords: ['sound', 'audio', 'mix', 'loudness', 'decibel', 'ears', 'ringing', 'blast', 'phone', 'headphones', 'priority', 'voices'],
  },
  {
    slug: 'sound-studio',
    title: 'Sound studio',
    summary: 'A desk for every sound of a game: groups, an equalizer to pull with a finger, compressors, a gate, a limiter that looks ahead, rooms, echoes and dirt, meters, and snapshots that change it all softly.',
    area: 'Sound',
    layer: 'core',
    icon: '🎚️',
    tint: 'linear-gradient(135deg,#1d3a5f,#5b2a6e)',
    about: [
      'Tap once so that the browser lets sound play. A small band, a car and rain, all made in code, play over and over. Tap a strip at the bottom, then pull the points of its equalizer. The wheel makes a bell narrower or wider.',
      'Turn <b>As mixed</b> off to hear it all as it came: the bass and the keys in each other\'s way, hiss between the strokes, and the car on top of the music. On, the music steps back while the car pulls away.',
      'Go <b>in a tunnel</b>, <b>under water</b>, into <b>slow motion</b> or put the band <b>on the phone</b>: each is the same desk with a few things changed, and the way there is soft.',
      'Whatever is off isn\'t in the chain, and costs nothing. Whatever comes, goes or changes places does so in a crossfade, so nothing clicks.',
      'Games made with <code>Mixer</code> before sound as they did, to the last bit.',
    ],
    cost: [
      ['Equalizer, 4 bands', '0.4 % of one core'],
      ['Compressor', '0.6 %; 1.0 % when it looks ahead or listens to another sound'],
      ['Gate · limiter', '1.5 % · 1.7 %, or 0.8 % when it only minds the samples'],
      ['Three bands · reverb · echo', '2.4 % · 3.5 % · 0.6 %'],
      ['Other effects', '0.2 % (width) to 3.1 % (phaser)'],
      ['Measured', 'on a server (an i5-8500T), not on a phone: <code>measureSoundCost</code> tells for yours'],
      ['Backends', 'Web Audio, no graphics involved'],
    ],
    snippet: `const mixer = new Mixer(context, context.destination, {
  channels: { score: { into: 'music' }, radio: { into: 'music' }, engine: 1, rain: 0.6 },
  groups: { music: 0.8 },
});
mixer.rackOf('engine').add(new Equalizer(context, [
  { kind: 'low cut', hz: 45, slope: 24 },
  { kind: 'bell', hz: 320, gain: -5, follow: { above: -24 } },
]));
// The music makes room for the engine.
mixer.rackOf('music').add(new Compressor(context, { side: mixer.tap('engine') }));
mixer.rack.add(new Limiter(context, { ceiling: -1 }));
// The whole desk as data, and other desks to go to softly.
const desk = new SoundDesk(mixer, {}, { tunnel: { strips: { engine: { rack: SOUND_CHAINS.tunnel } } } });
desk.go('tunnel', 0.8); // and desk.step(dt) every frame`,
    docs: [{ label: 'Guide: A desk for sound', href: GH + 'docs/GUIDE.md#a-desk-for-sound' }],
    keywords: ['sound', 'audio', 'mixer', 'equalizer', 'eq', 'compressor', 'limiter', 'gate', 'expander', 'sidechain', 'ducking', 'loudness', 'lufs', 'meter', 'spectrum', 'studio', 'mastering'],
  },
  {
    slug: 'animation',
    title: 'Animated people',
    summary: 'State machines, blends, IK and motions that end on a spot, with a handover to the DMS body and back that never jumps.',
    area: 'Physics & Characters',
    layer: 'core',
    icon: '🚶',
    tint: 'linear-gradient(135deg,#7c2f22,#1f4d63)',
    about: [
      'Tap the ground and they walk there. Tap the car, or press <b>E</b>, and they go to the door, take the handle, open it and get in; again, and they get out. Tap them, or press <b>F</b>, for a push. <b>Q</b> waves, <b>G</b> shows the bones, and drag looks round. Turn <b>Time</b> down to watch a change closely.',
      'Nothing ever jumps: a new motion takes over the pose and the speed of the last one, also in the middle of a change, and lets the difference die away. The way over the ground comes from the motion, bent so that it ends exactly at the door or in the seat.',
      'Hands follow the handle while the door swings. Feet stay where they were put, and take a step when the body turns or moves on without them.',
      'A push gives the body with all its speed to <a href="../active-ragdoll/index.html">DMS</a>, which stumbles, steps, or falls and gets up. Once it stands quietly, the animation has it again.',
    ],
    cost: [
      ['One person', 'about 5 µs a frame for a blend of two motions, 11 µs with feet, eyes and a hand, on a 2018 desktop'],
      ['Under forces', 'about 160 µs a frame'],
      ['This page', 'about 30 draws, with shadows'],
      ['Backends', 'runs on the CPU, the same on WebGPU and WebGL 2'],
    ],
    snippet: `const library = new AnimLibrary(humanoidSkeleton(dims), clips, { Walk: { speed: 1.3 } });
const animator = new Animator(library, {
  params: { speed: 0, seated: false },
  layers: [{
    name: 'body', start: 'ground',
    states: {
      ground: { motion: { by: 'speed', at: [[0, 'Idle'], [1.3, 'Walk'], [5.5, 'Run']] } },
      seat: { motion: 'Ride' },
    },
    transitions: [
      { from: 'ground', to: 'seat', when: { seated: true } },
      { from: 'seat', to: 'ground', when: { seated: false } },
    ],
  }],
});
const person = new AnimCharacter(animator, { body: HUMANOID_BODY });

// every frame:
animator.set('speed', speed);
person.update(dt);
person.write(model, bones);`,
    docs: [{ label: 'How to use it, what it costs, and its limits', href: GH + 'docs/roadmap/animation.md' }],
    keywords: ['animation', 'state machine', 'blend tree', 'root motion', 'motion warping', 'inertialization', 'ik', 'foot', 'retarget', 'bvh', 'skeleton', 'character', 'walk', 'car', 'ragdoll', 'dms'],
  },
  {
    slug: 'liquids',
    title: 'Liquids to play with',
    summary: 'Water, honey, slime, snow and sand from one solver on the graphics chip: pour, stir, tilt the tank and drop things in.',
    area: 'Water',
    layer: 'experimental',
    icon: '💧',
    tint: 'linear-gradient(135deg,#0f4c5c,#d48c3b)',
    about: [
      'One solver of moving particles (MLS-MPM) runs in WebGPU compute for all five materials. Changing the material changes numbers only, so no shader is compiled for it.',
      'Water is a smooth surface taken from the solver\'s grid, with foam, spray and light on the floor. Honey and slime are smoothed on the screen and let light through; snow and sand stay matt.',
      'A ball, a duck and a crate sink or float. Drag to stir, or tilt the tank with a phone.',
      'Without WebGPU the page shows a simpler version on the processor, with 2,000 to 3,400 particles, in which nothing pours.',
    ],
    cost: [
      ['Particles', 'phone 16k · medium 33k · high 66k · ultra 164k'],
      ['Without WebGPU', '2,000 to 3,400, on the processor'],
      ['Quadro P1000, 1080p', '4.5 ms on high, 10.1 ms on ultra'],
      ['Change of material', 'nothing compiled'],
    ],
    snippet: `const liquids = new WebGpuLiquids(canvas, 'high');
await liquids.init();
liquids.setMaterial('honey');
liquids.dropFloater('duck');
// every frame, with the real time since the last one:
liquids.stepAndRender(seconds);`,
    docs: [{ label: 'How to use it, what it costs, and its limits', href: GH + 'docs/roadmap/liquids.md' }],
    keywords: ['liquids', 'fluid', 'water', 'honey', 'slime', 'snow', 'sand', 'mpm', 'mls-mpm', 'webgpu', 'compute', 'caustics'],
  },
  {
    slug: 'baked-light',
    title: 'Baked light',
    summary: 'Light that bounces, worked out once and kept in a file: a parking garage and a room at noon, dusk, night and in a blackout.',
    area: 'Lighting',
    layer: 'core',
    icon: '💡',
    tint: 'linear-gradient(135deg,#2a3a60,#6e4326)',
    about: [
      'Walls and floors read a lightmap. The car, the people and small things read a grid of probes, so they are lit like the place they stand in and take the colour of a wall beside them.',
      'Sky, noon sun, dusk sun and lamps are kept apart and multiplied by live colours, so the hour can change and a blackout puts the lamps out.',
      'A room keeps its light to itself: it comes out through the door and the window, not through the walls.',
      'Switch it off to see the same lamps as ordinary point lights without shadows, under a flat sky light. Experimental: the names and the file may still change.',
    ],
    cost: [
      ['The file, garage and room', '519 KB, 112 KB with brotli'],
      ['Graphics memory', '0.5 MB'],
      ['Walls and floors', '1 texture read a pixel'],
      ['Everything lit by probes', '16 texture reads a pixel'],
      ['Draw calls of its own', '0'],
    ],
    snippet: `const baked = gpu.decodeFblt(new Uint8Array(await (await fetch('garage.fblt')).arrayBuffer()));
const light = gpu.createBakedLightUniforms();
gpu.applyBakedLightEmissive(wall, gpu.createBakedAtlasTexture(baked), 0xccc4b8, light);
const [grid] = baked.probeGrids;
gpu.applyBakedProbeLight(car, gpu.createBakedProbeTexture(grid), grid, light, 0xf0f2f4);
// as the hour changes:
light.uLampColor.value.set(0xffcb7b).multiplyScalar(night);`,
    docs: [{ label: 'How to use it, what it costs, and its limits', href: GH + 'docs/roadmap/baked-light.md' }],
    keywords: ['baked', 'lightmap', 'gi', 'global illumination', 'probes', 'garage', 'room', 'interior', 'blackout', 'bounce'],
  },
  {
    slug: 'grass',
    title: 'Evening meadow grass',
    summary: 'A closed meadow of single thin blades in evening light: clumps, wind, seed heads and flowers, and a car that presses its tracks into it.',
    area: 'Nature',
    layer: 'experimental',
    icon: '🌾',
    tint: 'linear-gradient(135deg,#2a3e19,#70542a)',
    about: [
      'Every blade near you is a curved ribbon of its own, 0.5 to 1.2 cm wide at the foot and 25 to 50 cm long: 7 segments close by, 3 farther away, and tufts of five single triangles beyond that. Short dark tufts between them hide the ground. Nothing is cut out of a picture, so no pixel is drawn for nothing.',
      'The blades lean together in clumps, bend in slow waves of wind, let the low sun through and never get thinner than a pixel. They take their color from the ground they stand on, so the meadow keeps its color where they end.',
      'On WebGPU a compute shader places the blades around the camera in every picture and keeps those in view. On WebGL 2 the processor does it, with fewer blades.',
      'Choose <b>Close-up</b> to see single blades, or switch the grass off to see the ground alone. Experimental: the code is part of this page (<code>examples/features/grass/</code>) and not yet of the engine.',
    ],
    cost: [
      ['Blades in view', 'about 190,000 on High, 330,000 on Ultra, 10,000 to 30,000 on a phone'],
      ['Graphics time, High', '2.7 ms for the grass at 1920×1080 (chase camera), measured on a Quadro P1000'],
      ['Graphics time, Ultra', '4.5 ms at 1920×1080, on the same card'],
      ['Draw calls', '4 for the blades, 2 for seed heads and flowers'],
      ['Compute passes', '5 a picture on WebGPU, none on WebGL 2'],
      ['Tracks', 'one 256×256 picture, painted on the processor'],
      ['Backends', 'WebGPU, and WebGL 2 with about 110,000 blades on High'],
    ],
    snippet: `// These two are files of this page, not of the engine:
import { MeadowTrail } from './meadow';
import { buildMeadowField } from './meadowField';

const trail = new MeadowTrail();
const meadow = buildMeadowField(pipeline.renderer, scene, { tier: pipeline.tier, trail });
// in every picture, before pipeline.render(dt):
trail.stampCar(car.x, car.z, car.yaw, wheels, dt); // wheels: four { x, z }
meadow.update(pipeline.renderer, camera, time, sky.sunDir, sunColor, skyColor, car.x, car.z, car.yaw);`,
    docs: [{ label: 'How it is made, and what was measured', href: GH + 'docs/benchmarks/j118_closed_meadow.md' }],
    keywords: ['grass', 'meadow', 'blades', 'wind', 'tracks', 'evening', 'flowers', 'seed heads', 'compute', 'indirect'],
  },
  {
    slug: 'strand-hair',
    title: 'Real strand hair',
    summary: '160 simulated guide strands lead about 10,000 fine strands (2,900 on a phone, 64 locks far away) on Meta’s measured body, with wind, wet clumping and hair shine.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '💇',
    tint: 'linear-gradient(135deg,#3d251e,#8c5230)',
    about: [
      'Grows the roots out of the scalp of the <a href="../measured-body/index.html">measured body</a> and keeps every guide outside the head, neck, chest and shoulders.',
      'Combines pure TypeScript Position-Based Verlet guide simulation (gravity, head turn/nod inertia, gusty wind, wetness clumping) with the engine’s Kajiya-Kay + Marschner <code>FurLightingModel</code> for shifted white root highlights, hair-colored sheen, and backlit rim glow.',
      'Switches live between <b>Strands</b> (about 10,000), <b>Ribbons</b> (about 2,900, for phones) and <b>Locks</b> (64, for far away).',
    ],
    cost: [
      ['Simulated guides', '160 strands × 8 segments'],
      ['Strands LOD (High/Ultra)', 'about 10,000 strands (~180,000 triangles)'],
      ['Ribbons LOD (Phone max)', 'about 2,900 ribbons (~29,000 triangles)'],
      ['Locks LOD (Far)', '64 locks (640 triangles)'],
    ],
    snippet: `import { strandHair } from 'fresnel-engine/experimental';

const sim = new strandHair.StrandHairSim(scalpRoots, { preset: 'loose', guideCount: 220, segments: 16 });
const hair = new strandHair.StrandHairMesh(sim, 'high', 'chestnut');`,
    docs: [{ label: 'Momentum Human Rig’s license (Apache 2.0). Its data is changed here', href: '../../licenses/mhr.txt' }],
    keywords: ['hair', 'strands', 'melanin', 'marschner', 'fur', 'physics', 'wet', 'wind', 'ponytail', 'coily'],
  },
  {
    slug: 'materials',
    title: 'Materials shelf',
    summary: 'Forty-four procedural PBR materials across eight families — metal, stone, wood, fabric, plastic, glass, paint and living tissue — in true meters with one shared shader per family.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🧱',
    tint: 'linear-gradient(135deg,#4f3b2b,#2c545c)',
    about: [
      'Every material comes from a compact, Three.js-free recipe (<code>MATERIAL_RECIPES</code>) in <code>src/experimental/materialsShelf/</code>. Patterns sample world space at their true repeat size in meters (<code>tileMeters</code>) so a brick wall or ceramic tile matches reality on any object.',
      'All recipes in a family share one TSL shader graph (at most eight programs total across all forty-four materials). Distance-faded micro-bump normals and Kaplanyan curvature specular anti-aliasing eliminate shimmer when the camera moves.',
      'Every material exposes live <b>Wear</b>, <b>Dust</b>, <b>Wetness</b> and <b>Frost</b> layer uniforms, plus a per-channel <code>sssMm</code> subsurface mean-free-path setting in millimeters.',
    ],
    cost: [
      ['Shaders', 'at most 8 family programs for all 44 materials'],
      ['Textures', '0 downloaded maps (pure procedural world-space TSL)'],
      ['Layers', 'live uniform updates (wear, dust, wetness, frost); zero recompiles'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { createShelfMaterial, HERO_TWELVE_IDS } from 'fresnel-engine/experimental';

const brick = createShelfMaterial('brick', { wetness: 0.25, dust: 0.1 });
wall.material = brick.material;
// Live layer change — zero shader recompile:
brick.setLayers({ frost: 0.6 });`,
    keywords: ['materials', 'pbr', 'metal', 'stone', 'wood', 'fabric', 'velvet', 'glass', 'paint', 'sss', 'wear', 'dust', 'wetness', 'frost', 'procedural'],
  },
  {
    slug: 'subsurface',
    title: 'Light under the surface (SSS)',
    summary: 'See how light travels through skin, wax and jade. Change the scattering distance in millimeters.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🕯️',
    tint: 'linear-gradient(135deg,#6e2820,#1c4d40)',
    about: [
      'Extends Render Lab’s bust-bound <code>SssMode</code> into a reusable property (<code>attachSubsurface</code>) driven by mean free path in millimeters per RGB channel (e.g. human skin <code>[12, 4, 2.2]</code>, candle wax <code>[16, 10.5, 4.5]</code>, imperial jade <code>[3, 11, 6.2]</code>).',
      'Every tier uses a shared 128×64 lookup table. Baked thickness lets light shine through thin surfaces without an extra render pass.',
      'Shown here on a sculpted 5-finger articulated sedan driver’s hand gripping a steering wheel rim (backlit by warm oncoming light), alongside skin, wax, jade, milk, orange peel and a waxy leaf.',
    ],
    cost: [
      ['All tiers', '1 shared 128×64 LUT read per SSS pixel, 0 extra render passes'],
      ['Thickness', 'baked once into vertex attribute aThickness (0 extra raycasts per frame)'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { attachSubsurface, bakeVertexThickness } from 'fresnel-engine/experimental';

bakeVertexThickness(handGeo);
const sss = attachSubsurface(skinMat, { mfpMm: [12, 4, 2.2], mode: 'lut', hasThicknessAttr: true });`,
    keywords: ['sss', 'subsurface', 'burley', 'skin', 'wax', 'jade', 'hand', 'thickness', 'lut', 'translucency'],
  },
  {
    slug: 'vehicles',
    title: 'Vehicles from rules',
    summary: 'All 18 unbadged vehicle classes generated from physical measures (metres) and a seed with zero Three.js or DOM dependencies.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🚗',
    tint: 'linear-gradient(135deg,#25364a,#7a3d2b)',
    about: [
      'A pure TypeScript generator (<code>src/experimental/vehicles/</code>) takes physical measures in metres — length, width, height, wheelbase, hood ratio, glass ratio, wheel radius, ground clearance, lamp scale, and seed — and outputs plain typed arrays for <code>body</code>, translucent <code>glass</code>, and a 1-draw <code>combined</code> buffer.',
      'Every class includes sculpted multi-station lofts, open wheel arches with alloy/steel spoked wheels and brake calipers, a plain visible interior (dashboard, steering wheel, seats, headrests), door shutlines, mirrors, and distinct 50 m night lamp signatures.',
      'Returns ready-to-drive metadata alongside the geometry: mass, axles, collision box, seats, driver eye, aligned door hinges, mirrors, glass bounds, and wheel-clearance verification. Switch live between <b>Realistic</b> and <b>Curbside</b> painted palettes or <b>Near</b> / <b>Far</b> LODs.',
    ],
    cost: [
      ['Dependencies', 'Zero Three.js, zero DOM (safe in Node, Web Workers, Studio)'],
      ['Classes', '18 unbadged presets (4 hero + 14 highway traffic classes)'],
      ['Near LOD', '~3.5k–11k triangles depending on vehicle class'],
      ['Far LOD', '~600–1,900 triangles from the exact same measures'],
      ['Runtime draws', '1 draw per class (combined) or 2 draws (body + translucent glass)'],
    ],
    snippet: `import { buildVehicle, rollVehicleMeasures } from 'fresnel-engine/experimental';

const measures = rollVehicleMeasures('suv', 4242, 'realistic');
const vehicle = buildVehicle('suv', { ...measures, length: 5.2 }, { look: 'curbside', lod: 'near' });
// vehicle.body, vehicle.glass, vehicle.combined, vehicle.lamps, vehicle.metadata`,
    keywords: ['vehicles', 'procedural', 'rules', 'cars', 'trucks', 'semi', 'traffic', 'lod', 'curbside'],
  },
  {
    slug: 'animals',
    title: 'Animals from rules',
    summary: 'Dogs, a horse, a cow, a cat and a deer made from rules. They walk, trot and gallop, and keep their feet on uneven ground.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🦌',
    tint: 'linear-gradient(135deg,#3e4d2b,#6e5034)',
    about: [
      'A pure TypeScript quadruped generator (<code>src/experimental/animals/</code>) sculpts <code>deer</code>, <code>shepherd</code>, <code>retriever</code>, <code>small_dog</code>, <code>horse</code>, <code>cow</code> and <code>cat</code> from one shared parameter set and smooth-min SDF skin, with zero external models.',
      'Eyes and nose ray-project outward onto the outer skull and muzzle surface on both full and low detail meshes so nothing gets buried at distance. <code>AnimalWalker</code> selects stand, walk, trot and run gaits by Froude number and locks feet cleanly to sloped ground.',
      'Switch between <b>Clay</b>, <b>Silhouette</b> and <b>Coat</b>, line up all seven species, or inspect the roadside deer trial at night.',
    ],
    cost: [
      ['Full detail', '5,208 verts / 10,388 tris (deer, 76 cells)'],
      ['Low detail', '2,006 verts / 3,992 tris (44 cells)'],
      ['Runtime', 'one continuous skinned body mesh + projected eyes/nose'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { animals } from 'fresnel-engine/experimental';

const skin = animals.buildAnimalMesh(animals.DEER_PARAMS, { detail: 'full' });
const walker = new animals.AnimalWalker(animals.DEER_PARAMS, { speed: 1.4 });
// walker.step(dt, groundHeightAt) -> pose & locked foot targets`,
    keywords: ['animals', 'quadruped', 'deer', 'dog', 'horse', 'cow', 'cat', 'sdf', 'gait', 'fur', 'procedural'],
  },
  {
    slug: 'effects-system',
    title: 'Twelve effects',
    summary: 'A campfire, a waterfall, steam, a portal and eight more, each from one small file. Switch between them without a pause.',
    area: 'VFX',
    layer: 'experimental',
    icon: '✨',
    tint: 'linear-gradient(135deg,#3c1f5c,#b84a1e)',
    about: [
      '<code>src/experimental/effects/</code> defines a compact, validated <code>EffectFile</code> JSON schema shared with Studio. The same effect plays through WebGPU compute (<code>gpuRunner.ts</code>) or the bounded CPU runner (<code>cpuRunner.ts</code>) on Phone and WebGL 2.',
      'Ships twelve ready-to-use presets: <b>Campfire</b>, <b>Waterfall mist</b>, <b>Fireworks</b>, <b>Portal</b>, <b>Confetti</b>, <b>Drone word</b>, <b>Falling leaves</b>, <b>Fireflies</b>, <b>Grate steam</b>, <b>Grinder sparks</b>, <b>Healing spell</b> and <b>Sunbeam dust</b>.',
      'Switch between the 4-up grid, GPU vs CPU parity view, FireFx side-by-side comparison, or the 100k stress benchmark.',
    ],
    cost: [
      ['Format', 'validated JSON EffectFile (shared with Studio feat/together-3)'],
      ['Runners', 'WebGPU compute (High/Ultra) and CPU fallback (Phone/WebGL 2)'],
      ['Switching', '0 shader/pipeline compiles when swapping EffectFile presets'],
      ['Presets', '12 complete procedural effects'],
    ],
    snippet: `import { effects } from 'fresnel-engine/experimental';

const handle = await effects.createEffectRuntime(renderer, scene, effects.CAMPFIRE_EFFECT, {
  tier: 'high',
  runner: 'gpu',
});
handle.update(dt, camera);`,
    docs: [{ label: 'Effects format specification', href: GH + 'docs/roadmap/effects-format.md' }],
    keywords: ['effects', 'particles', 'compute', 'campfire', 'waterfall', 'fireworks', 'portal', 'confetti', 'fireflies', 'steam', 'sparks', 'preset'],
  },
  {
    slug: 'rewind',
    title: 'Take hold of time',
    summary: 'Two cars crash. Hold time, go back up to a minute, turn round the moment, and play on from anywhere: brake this time.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '⏪',
    tint: 'linear-gradient(135deg,#8f2d1c,#d99a5b)',
    about: [
      'The world of physics is kept at every one of its 60 steps a second: whole twice a second, and in between only what is different. A minute stays within 60 MB.',
      '<b>Drag the bar</b> to any moment, also between two steps. <b>Play on</b> from there, and what came after hasn\'t happened: hold <b>Brake</b>, and the cars miss each other.',
      'It goes back to the bit. Leave the brake alone, and the same crash happens again, down to the last brick.',
      'Sparks, glass, dust and dents aren\'t kept at all. They are drawn from how long ago the blow was, so they run backward too.',
    ],
    cost: [
      ['Memory', '60 MB at most, or as much as you say; what sleeps costs almost nothing'],
      ['Processor', '0.2 to 1 ms a step to keep 150 bodies (on a small PC; not measured on a phone)'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `const time = new Rewind(world, { seconds: 60, parts: [{ save: () => [health], load: ([h]) => { health = h; } }] });
// every frame, in place of world.step(dt):
time.update(dt);

time.hold();
time.show(time.last - 3); // three seconds back, also between two steps
time.go();                // and on from there
time.rate = 0.1;          // slowly`,
    docs: [{ label: 'How it works, what it costs, and its limits', href: GH + 'docs/roadmap/rewind.md' }],
    keywords: ['rewind', 'replay', 'time', 'pause', 'slow motion', 'photo mode', 'kill cam', 'undo', 'crash', 'snapshot'],
  },
  {
    slug: 'storm',
    title: 'Supercell storm',
    summary: 'One seeded wind field drives a prairie farmstead, grass, trees, a flag, and a volumetric EF3 tornado that tears the barn down.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🌪️',
    tint: 'linear-gradient(145deg,#253237,#6c7c77)',
    about: [
      'A single seeded <code>WindField</code> couples the volumetric funnel, prairie grass, <code>hyperTrees</code>, cloth flag, and structural barn collapse so every system bends to the same gusts.',
    ],
    cost: [
      ['Phone', '130 draws · 27.5k triangles'],
      ['High', '178 draws calm · 385 draws mid-collapse'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { storm } from 'fresnel-engine/experimental';
const field = new storm.WindField({ seed: 17 });`,
    keywords: ['storm', 'tornado', 'wind', 'collapse', 'barn', 'grass', 'trees', 'weather'],
  },
  {
    slug: 'evening-street',
    title: 'Evening street',
    summary: 'A quiet city block at dusk: old brick, a wet street that mirrors the windows, a bar behind real glass, and a doorway that opens onto the sea.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🏮',
    tint: 'linear-gradient(145deg,#2a3b5c,#c29064)',
    about: [
      'A walkable evening block lit by a lingering twilight sky, with warm streetlamps and storefront glow as accents.',
      'Combines weathered masonry with lime mortar, parallax brick pilasters, real wet-road reflections, refracting pub glass, a street mirror, and a coastal doorway view.',
    ],
    cost: [
      ['Backends', 'WebGPU and WebGL 2'],
      ['Reflections', 'Scaled planar road reflection on both desktop and phone'],
    ],
    snippet: `import { weathering, deepSurfaces, portals, glass } from 'fresnel-engine/experimental';`,
    keywords: ['evening', 'street', 'dusk', 'brick', 'mortar', 'wet', 'reflection', 'mirror', 'portal', 'glass', 'weathering'],
  },
  {
    slug: 'drawings',
    title: 'Drawings come alive',
    summary: 'Hand-drawn strokes turn into plump, wobbling crayon friends with a welded ink edge, keeping every crooked ear and whisker.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🖍️',
    tint: 'linear-gradient(145deg,#f3cf9c,#d97b5d)',
    about: [
      'Cleans raw finger or mouse strokes, recognizes lines, circles, zigzags, and closed free shapes, and keeps inner face strokes like eyes and whiskers.',
      'Pre-allocates fixed vertex/index buffers, one shared atlas canvas, and two compiled TSL materials so nothing compiles during play.',
    ],
    cost: [
      ['Phone budget', 'At most 4 bodies and 6,000 triangles combined (fill + ink)'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { drawings } from 'fresnel-engine/experimental';
const pool = new drawings.LivingDrawingPool({ tier: 'phone' });
pool.spawnPreset(drawings.CROOKED_CAT_DRAWING);`,
    docs: [{ label: 'Short guide and budgets', href: GH + 'docs/guides/living-drawings.md' }],
    keywords: ['drawing', 'sketch', 'crayon', 'inflate', 'stroke', 'ink', 'cat', 'hand-drawn'],
  },
  {
    slug: 'paper',
    title: 'Paper that folds',
    summary: 'Data-driven crease patterns with two distinct sides, persistent folds, wind flutter, and instanced drawing in one draw call.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '⛵',
    tint: 'linear-gradient(145deg,#ead9be,#6f8fae)',
    about: [
      'Everyday folded paper shapes — boat, crane, pleated fan, and pop-up doorway — defined with fold lines as data and persistent creases that stay after unfolding.',
      'Renders dozens of sheets per pattern in a single InstancedMesh draw call using two-sided TSL shading (`frontFacing`) and zero compiles during play.',
    ],
    cost: [
      ['Draws', '1 instanced draw per pattern (up to 32 sheets on phone, 128 on high)'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { paper } from 'fresnel-engine/experimental';
const boats = new paper.InstancedPaperField({ pattern: 'boat', tier: 'phone' });`,
    docs: [{ label: 'Short guide and budgets', href: GH + 'docs/guides/paper.md' }],
    keywords: ['paper', 'fold', 'origami', 'boat', 'crane', 'fan', 'popup', 'crease', 'instanced'],
  },
  {
    slug: 'dream-passage',
    title: 'Falling asleep without a cut',
    summary: 'Two worlds blended through a dripping wet-ink edge expanding from any 3D spot, with the second world pre-prepared and scissored to save phone GPU cost.',
    area: 'Post & Grade',
    layer: 'experimental',
    icon: '🌙',
    tint: 'linear-gradient(145deg,#3f3138,#1b2e52)',
    about: [
      'Transitions continuously between two live 3D worlds (such as a warm bedroom and Moon Pond) with zero black frames and zero runtime shader compiles.',
      'Computes a tight screen-space scissor rectangle around the spreading ink edge so phones only shade the second world inside the visible region.',
    ],
    cost: [
      ['Phone RT scale', '0.72× scaled targets with scissored World B draw'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { dreamPassage } from 'fresnel-engine/experimental';
const passage = new dreamPassage.DreamPassage({ worldA, worldB, tier: 'phone', origin: [0, 0.5, 0] });
await passage.prepare(renderer, camera);`,
    docs: [{ label: 'Short guide and budgets', href: GH + 'docs/guides/dream-passage.md' }],
    keywords: ['transition', 'dream', 'sleep', 'portal', 'ink', 'scissor', 'two worlds', 'crossfade'],
  },
  {
    slug: 'live-light',
    title: 'Everything that glows lights the world',
    summary: 'Any glowing surface (neon, screen, fire, windows, headlights, tube lamps) lights the night street or room live with soft shadows — Radiance Cascades vs GPU sampled lights.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '💡',
    tint: 'linear-gradient(135deg,#1d243b,#7a2658)',
    about: [
      'Gathers diffuse bounce and soft occluder shadows directly from glowing emissive surfaces instead of a manual point-light list, with nothing baked.',
      'Compares <b>GPU Cascades</b> against <b>Sampled Lights (RIS)</b> and <b>Off (direct)</b> on a Night Street, Rest Stop, and Night Room built with real buildings, vehicles, and trees.',
      'Click <b>Shoot Out Lamp</b> to verify decay clears immediately. Phone tier falls back to direct/clustered light only.',
    ],
    cost: [
      ['High (1280×720)', '16.5 ms median (~60 fps, WebGPU, P1000)'],
      ['Phone (844×390)', '16.2 ms median (direct fallback, 0 ms GI)'],
      ['Baked maps', 'None — dynamic fire, headlights & shot lamps'],
      ['Status', 'Trial (`src/experimental/liveLight`)'],
    ],
    snippet: `import { createGpuRadianceCascades, createLiveLightUniforms, makeLiveLitMaterial } from 'fresnel-engine/experimental';

const pack = createLiveLightUniforms();
const mat = makeLiveLitMaterial(pack, { color: 0xbab6b0, roughness: 0.88 });`,
    keywords: ['gi', 'emissive', 'radiance cascades', 'restir', 'neon', 'dynamic lighting', 'soft shadows'],
  },
  {
    slug: 'many-shadows',
    title: 'A shadow for every light',
    summary: '50 shadowed street lamps and moving car headlights backed by a cached paged shadow atlas — static tiles cost 0 redraws when traffic freezes.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🌒',
    tint: 'linear-gradient(135deg,#0f172a,#334155)',
    about: [
      'Packs up to 64 local shadowed lights into a single paged HalfFloat atlas with PCSS contact-hardening shadows.',
      'Toggle <b>Shadows: On/Off</b> for before and after, or <b>Traffic: Freeze</b> to see static lamp tiles drop to 0 redraws per frame.',
      'Phone tier keeps the 4 highest-priority local shadowed lights inside a 512 px atlas.',
    ],
    cost: [
      ['High (1280×720)', '16.5 ms median (50 shadowed lights, 1.60 ms CPU)'],
      ['Phone (844×390)', '17.3 ms median (4 shadowed lights, 0.80 ms CPU)'],
      ['Static tiles', '0 redraws per frame once cached'],
      ['Status', 'Trial (`src/experimental/manyShadows`)'],
    ],
    snippet: `import { createManyShadowsSystem } from 'fresnel-engine/experimental';

const shadows = createManyShadowsSystem('high');
shadows.update(lights, movers);`,
    keywords: ['shadows', 'atlas', 'paged', 'pcss', 'headlights', 'street lamps', 'cached'],
  },
  {
    slug: 'portals',
    title: 'Windows to elsewhere',
    summary: 'Screen-size-budgeted live doorway between two worlds, 4 round-robin CCTV security screens, and 3 true planar car mirrors.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🪞',
    tint: 'linear-gradient(135deg,#0f2942,#0e7490)',
    about: [
      'Schedules every live mirror, CCTV feed, and walkable doorway under a strict per-frame draw budget (3/frame on High, 1/frame on Phone).',
      'Toggle <b>After: Live / Before: Static</b> to compare frozen frames against round-robin live updates, or step straight through the snowy-pass↔beach doorway.',
      'Surroundings use real engine spruce geometry, a roadside guardhouse, curved vehicles, and swaying palms.',
    ],
    cost: [
      ['High (1280×720)', '16.7 ms median (3/f cap, door 384 px)'],
      ['Phone (844×390)', '16.6 ms median (1/f cap, door 192 px)'],
      ['Active views', '1 doorway + 4 CCTV + 3 planar car mirrors'],
      ['Status', 'Trial (`src/experimental/portals`)'],
    ],
    snippet: `import { PortalSystem } from 'fresnel-engine/experimental';

const portals = new PortalSystem('high');
portals.renderAll(renderer, entries, Math.max(width, height), true);`,
    keywords: ['portals', 'mirrors', 'cctv', 'rearview', 'doorway', 'budget', 'render target'],
  },
  {
    slug: 'glass',
    title: 'Glass, ice and crystal',
    summary: 'Physical Beer-Lambert green edges, rainbow prism dispersion, staggered double-pane dividers, stained-glass caustics, and parallax glacial ice.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🥂',
    tint: 'linear-gradient(135deg,#0f3443,#34a0a4)',
    about: [
      'Three scenes: a backlit brick-and-oak <b>Bar Shelf</b>, a Gothic <b>Stained Glass</b> window casting colored floor caustics, and a <b>Frozen Lake</b> with deep internal fractures.',
      'Toggle <b>After: Optical / Before: Plain</b> and sweep sun angle or thickness to inspect colored Beer-Lambert attenuation and dispersion live.',
      'Works on both WebGPU and WebGL 2 at 60 fps on desktop and phone sizes.',
    ],
    cost: [
      ['High (1280×720)', '16.7 ms median (WebGPU, P1000)'],
      ['Phone (844×390)', '16.6 ms median (WebGPU, P1000)'],
      ['Scenes', 'Bar Shelf · Stained Glass · Frozen Lake'],
      ['Status', 'Trial (`src/experimental/glass`)'],
    ],
    snippet: `import { createOpticalGlassUniforms, makeOpticalGlassMaterial } from 'fresnel-engine/experimental';

const u = createOpticalGlassUniforms();
const glassMat = makeOpticalGlassMaterial('clear_soda', u, { thickness: 1.85 });`,
    keywords: ['glass', 'ice', 'crystal', 'refraction', 'dispersion', 'caustics', 'stained glass', 'beer-lambert'],
  },
  {
    slug: 'deep-surfaces',
    title: 'Surfaces with real depth',
    summary: 'Brick, cobbles, bark, roof tiles, gravel, and carved stone rendered with parallax occlusion, grazing self-shadow, and silhouette clipping at 0 extra triangles.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🧱',
    tint: 'linear-gradient(135deg,#432818,#99582a)',
    about: [
      'Swaps 6 procedural height/albedo/normal packs onto a 12-triangle brick wall, 2-triangle cobble street, and oak trunk topped with real hyper foliage.',
      'Compare <b>Flat (Before)</b>, <b>Phone</b> (normal + AO), and <b>High POM</b> (10-step parallax + grazing self-shadow + silhouette clip).',
      'Adds a corner curb, lamp post, parked coupe, and town backdrop with zero extra geometry added to the relief surfaces.',
    ],
    cost: [
      ['High (1280×720)', '17.0 ms median (10-step POM + SH, P1000)'],
      ['Phone (844×390)', '16.6 ms median (normal + AO fallback)'],
      ['Added triangles', '0 extra triangles on relief meshes'],
      ['Status', 'Trial (`src/experimental/deepSurfaces`)'],
    ],
    snippet: `import { createDeepSurfaceTextures, createDeepSurfaceUniforms, makeDeepSurfaceMaterial } from 'fresnel-engine/experimental';

const pack = createDeepSurfaceTextures('brick', 256);
const mat = makeDeepSurfaceMaterial(pack, createDeepSurfaceUniforms('pom', 0.085));`,
    keywords: ['parallax', 'pom', 'bump', 'brick', 'cobbles', 'bark', 'relief', 'self-shadow'],
  },
  {
    slug: 'weathering',
    title: 'Time leaves marks',
    summary: 'Continuously age a brick house, curved sedan, timber fence, and steel truss bridge from 0 to 80 years across Temperate, Coastal, Arid, and Industrial climates.',
    area: 'Weather & World',
    layer: 'experimental',
    icon: '🌧️',
    tint: 'linear-gradient(135deg,#2e3b30,#7f5539)',
    about: [
      'Drives window-sill rain streaks, shady north moss, chimney soot, sun-faded paint, rusty bolts, and dust wash in real time without swapping textures.',
      'Jump between <b>0 yr (New)</b> and <b>20 / 50 / 80 yr</b> or switch climates for instant before-and-after inspection.',
      'Surrounded by real engine oak and spruce trees flanking a stone-lined creek.',
    ],
    cost: [
      ['High (1280×720)', '16.7 ms median (WebGPU, P1000)'],
      ['Phone (844×390)', '16.3 ms median (WebGPU, P1000)'],
      ['Climates', 'Temperate · Coastal · Arid · Industrial'],
      ['Status', 'Trial (`src/experimental/weathering`)'],
    ],
    snippet: `import { createWeatheringUniforms, makeWeatheredMaterial } from 'fresnel-engine/experimental';

const wx = createWeatheringUniforms();
const mat = makeWeatheredMaterial(wx, { recipeId: 'concrete', color: 0x9b9a94 });`,
    keywords: ['weathering', 'aging', 'rust', 'moss', 'soot', 'rain streaks', 'fade', 'dust'],
  },
  {
    slug: 'film-camera',
    title: 'A camera with a hand behind it',
    summary: 'Plays the same live highway car chase three ways: Plain, 35mm Film (director cuts, rack focus, eye adaptation, tungsten 500), and News Helicopter.',
    area: 'Post & Grade',
    layer: 'experimental',
    icon: '🎬',
    tint: 'linear-gradient(135deg,#1c1917,#78350f)',
    about: [
      'Switches the exact same live chase seamlessly between <b>Plain (Before)</b>, <b>Film 35mm</b> (crane, drone, handheld, tunnel eye adaptation, 2.39:1 letterbox), and <b>News Heli</b> (telephoto chopper, reticle, live ticker).',
      'Directly reuses <code>kelvinWhiteBalanceGain</code> and <code>applyColourSpaceAndWb</code> from <code>src/webgpu/post/cameraOptics.ts</code>.',
      'Lit evening skyline towers and widened lamp gantries frame an unobstructed pursuit corridor.',
    ],
    cost: [
      ['High (1280×720)', '16.6 ms median (WebGPU, P1000)'],
      ['Phone (844×390)', '16.9 ms median (WebGPU, P1000)'],
      ['Stocks', 'Neutral · Tungsten 500 · Bleach Bypass · ENG'],
      ['Status', 'Trial (`src/experimental/filmCamera`)'],
    ],
    snippet: `import { pickChaseDirectorShot, sampleCameraRig, adaptExposure } from 'fresnel-engine/experimental';

const cut = pickChaseDirectorShot(t, nearOvertake, inTunnel);
const pose = sampleCameraRig(cut.rig, t, targetPos, policePos, cut.focusTarget, breath);`,
    keywords: ['camera', 'film', '35mm', 'director', 'rack focus', 'eye adaptation', 'helicopter', 'letterbox'],
  },
  {
    slug: 'rt-trial',
    title: 'Ray tracing trial (street block)',
    summary: 'Experimental dual-BVH compute reflection + 4-tap soft shadow trial (WebGPU Ultra only). Verdict: not worth Curbside Ultra today; kept for hardware ray-query comparison.',
    area: 'Lighting',
    layer: 'experimental',
    icon: '🪞',
    tint: 'linear-gradient(135deg,#0f2347,#3b1256)',
    about: [
      'A street block built with coarse stand-ins: buildings, neon signs and a behind-camera neon gantry arch live in a static stackless SAH BVH built once via <code>buildTriangleBvh</code>; moving cars live in a small dynamic BVH renewed every frame into pre-allocated GPU buffers.',
      'Only pixels where screen-space reflections miss or fade near the screen edge trace a single deterministic ray at half resolution, paired with one 4-tap stratified cone RT soft shadow. Non-Ultra tiers and WebGL 2 never download the ray-tracer module.',
      'Switch between <code>painted</code>, <code>ssr</code>, <code>ssr+rt</code>, and <code>split</code> (L Today | R RT). <b>Verdict for Curbside Ultra:</b> software compute BVH adds 2.31 ms GPU + 1.1 ms CPU rebuild on 1,368 box tris vs 0.42 ms today — not worth shipping on Ultra today.',
    ],
    cost: [
      ['Guard', 'WebGPU + Ultra only (lazy import, 0 B on other tiers / WebGL 2)'],
      ['Quadro P1000 (720p)', 'ssr+smap 0.42 ms · rt+shadow 2.31 ms (+1.70 ms shadow)'],
      ['Dynamic BVH', '1.1–1.2 ms/frame CPU rebuild · 5.61 MiB VRAM'],
      ['Status', 'Trial (`src/experimental/rtTrial`)'],
    ],
    snippet: `const rt = await StreetBvhRt.create(renderer, staticTris, halfW, halfH, 2048);
rt.updateDynamic(dynamicCarTris); // every frame, pre-allocated GPU buffers
rt.dispatch(renderer, gPosTex, gNormTex, sceneColTex, depthTex, camera, 'ssr+rt', t, w, h);`,
    docs: [{ label: 'Job 274 — Ray tracing verdict & timings', href: GH + 'docs/roadmap/rt-page.md' }],
    keywords: ['ray tracing', 'bvh', 'ssr', 'reflections', 'soft shadow', 'webgpu', 'ultra', 'compute'],
  },
  {
    slug: 'decals',
    title: 'Placed lit decals',
    summary: 'Persistent surface-wrapping oil stains, grime drips, curb paint, posters and tags clipped to corners and curbs, lit like the wall.',
    area: 'VFX',
    layer: 'experimental',
    icon: '🏷️',
    tint: 'linear-gradient(135deg,#3b4552,#a86f38)',
    about: [
      'Clips each decal once against target static meshes via a 6-plane OBB Sutherland–Hodgman clipper and merges all stamps sharing an atlas into a single lit PBR draw call.',
      'Lives beside the ephemeral <code>DecalSystem</code> (<code>src/vfx/decals.ts</code>): receives sun, lamps, shadows, fog and wetness, skips moving cars unless tagged, and supports plain v1 JSON shared with Studio.',
    ],
    cost: [
      ['Draws', '1 per atlas (200 placed decals in a single draw)'],
      ['Budget', 'Mesh-cut static geometry, 0 depth copies, WebGPU and WebGL 2'],
    ],
    snippet: `import { placedDecals } from 'fresnel-engine/experimental';
const set = new placedDecals.PlacedDecalSet(atlas, { albedo, normal, roughness });
set.loadJSON(jsonDoc, [streetGroup]);
scene.add(set.mesh);`,
    docs: [{ label: 'JSON schema & design', href: GH + 'docs/roadmap/decals.md' }],
    keywords: ['decals', 'graffiti', 'oil', 'stains', 'posters', 'curb', 'pbr', 'clip', 'studio'],
  },
  {
    slug: 'game-feel',
    title: 'Game feel: nine quiet tricks',
    summary: 'A sunlit wooden courtyard you can walk, jump and swing through, toggling each classic trick on and off to feel the difference.',
    area: 'Physics & Characters',
    layer: 'experimental',
    icon: '🎯',
    tint: 'linear-gradient(135deg,#2a484f,#b37a3a)',
    about: [
      'A 3–5 minute playable course exercising every helper in <code>src/experimental/gameFeel</code>: silent first lessons, coyote time (0.10 s) and jump buffer (0.12 s), frame-rate-independent hit pause, camera trauma shake, announced guard attacks, backpack LED gauges (with a plain-numbers option), fair-chance chest odds beside plain 25% rolls, leading floor lines and lanterns, and a 20 s lost-player glow.',
      'Press <b>T</b> for 0.25× slow motion around the gap and dummy. Reduced motion turns hit pause and camera shake off automatically.',
    ],
    cost: [
      ['Logic', 'Zero downloads, zero allocations per step'],
      ['Sound', 'Procedural wood/metal modal hits (MaterialSoundEngine, zero voices)'],
      ['Controls', 'Keyboard, touch thumbstick & buttons, and gamepad'],
      ['Backends', 'WebGPU and WebGL 2'],
    ],
    snippet: `import { gameFeel } from 'fresnel-engine/experimental';
const jump = new gameFeel.JumpHelp({ coyote: 0.1, buffer: 0.12 });
const pause = new gameFeel.HitPause({ shortest: 0.03, longest: 0.08 });
const guard = new gameFeel.Telegraph({ warning: 0.5, strike: 0.12, recover: 0.5 });
const chest = new gameFeel.FairChance(0.25, { atMost: 6 });
if (jump.update(dt, grounded, jumpPressed)) vel.y = 7.4;`,
    docs: [{ label: 'Game feel plan', href: GH + 'docs/roadmap/game-feel.md' }],
    keywords: ['game feel', 'coyote', 'buffer', 'hitstop', 'telegraph', 'pity', 'fair chance', 'diegetic', 'accessibility'],
  },
];

export function featureBySlug(slug: string): FeatureInfo {
  const f = FEATURES.find((x) => x.slug === slug);
  if (!f) throw new Error(`Unknown feature: ${slug}`);
  return f;
}

/** The big, separate labs, linked from the catalog as deep dives. */
export const DEEP_DIVES: { title: string; summary: string; href: string; icon: string; tint: string }[] = [
  {
    title: 'Cloud Lab',
    summary: 'Every cloud genus on three layers, a sun you can drag across the sky, lighting models and cost controls with a step-cost heat map.',
    href: '../cloud-lab/index.html',
    icon: '☁️',
    tint: 'linear-gradient(135deg,#27487a,#6b8fc2)',
  },
  {
    title: 'Render Lab',
    summary: 'The full WebGPU technique library on one scene: atmosphere, terrain, forest, lake, GI, shadows and AA, each toggleable.',
    href: '../render-lab/index.html',
    icon: '🔬',
    tint: 'linear-gradient(135deg,#1d4d3a,#16263a)',
  },
  {
    title: 'WebGPU Starter',
    summary: 'The smallest complete setup: pipeline, sky, adaptive quality and the loop. Start here when building a game.',
    href: '../gpu-starter/index.html',
    icon: '🚀',
    tint: 'linear-gradient(135deg,#4a3a1d,#1b2740)',
  },
  {
    title: 'Studio: roads and land',
    summary: 'Draw a road over nine tiles of hills, move its points, then drive it.',
    href: '../studio/world.html?world=roads',
    icon: '🛣️',
    tint: 'linear-gradient(135deg,#4a5a2a,#2a3a4a)',
  },
  {
    title: 'Studio: trees, buildings, stories',
    summary: 'The editor in the browser. Design a tree or a house, paint a forest, give guards a patrol, build missions, and publish a game of your own.',
    href: '../studio/home.html',
    icon: '🧰',
    tint: 'linear-gradient(135deg,#2f4a63,#7a5a3a)',
  },
  {
    title: 'Studio: music',
    summary: 'Write a score in the browser and hear it at once.',
    href: '../studio/music.html',
    icon: '🎼',
    tint: 'linear-gradient(135deg,#3a2a5a,#8a4a6a)',
  },
  {
    title: 'Curbside',
    summary: 'The engine in a whole game: towns, traffic and boats, rooms behind the windows, headlights that light the road, now and then a rainbow.',
    href: '../curbside-city/index.html?play=1&view=chase',
    icon: '🚕',
    tint: 'linear-gradient(135deg,#5a3a2a,#2a4a6a)',
  },
  {
    title: 'Guards that see and hear',
    summary: 'Paths round walls, sight, hearing and memory for characters. How it works, and how to give a guard its patrol in Studio.',
    href: GH + 'docs/roadmap/navigation.md',
    icon: '👁️',
    tint: 'linear-gradient(135deg,#23323f,#5a6a3a)',
  },
  {
    title: 'Several players',
    summary: 'Shared components, sent as changes only, and your own player answers at once. Tested over a slow and lossy network.',
    href: GH + 'docs/roadmap/replication.md',
    icon: '🛰️',
    tint: 'linear-gradient(135deg,#1d2a4a,#3a6a6a)',
  },
];
