/**
 * The feature catalog: one entry per feature page under `examples/features/<slug>/`.
 * Read by the catalog page (`features/index.html`) and by each page's lab shell (`shell.ts`), so a feature's
 * summary, cost and code sample are written once. Numbers below come from the engine's own measurements
 * (docs/VFX_EXPLOSIONS_INTEGRATION.md, docs/WIRING_TASK19_PHASE6_MORE.md, the clustered-lighting benchmark in
 * CHANGELOG.md); nothing here is a guess.
 */
export type FeatureArea = 'Lighting' | 'Post & Grade' | 'VFX' | 'Weather & World' | 'Water';

export interface FeatureInfo {
  slug: string;
  title: string;
  summary: string;
  area: FeatureArea;
  /** Where it sits in the 7.0 split (docs/SPLIT_7_0.md). */
  layer: 'core' | 'kit:urban' | 'kit:vehicles' | 'kit:characters' | 'kit:combat';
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
}

const GH = 'https://github.com/pydron-bot/fresnel-engine/blob/main/';

export const FEATURES: FeatureInfo[] = [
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
    docs: [{ label: 'Look grade wiring notes', href: GH + 'docs/WIRING_TASK8_LOOK_GRADE.md' }],
    keywords: ['agx', 'tone mapping', 'bloom', 'neon', 'grade', 'saturation', 'contrast'],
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
    docs: [{ label: 'Phase 6 wiring notes', href: GH + 'docs/WIRING_TASK9_PHASE6.md' }],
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
    docs: [{ label: 'Water disturbers wiring notes', href: GH + 'docs/WIRING_TASK19_PHASE6_MORE.md' }],
    keywords: ['water', 'ocean', 'wake', 'splash', 'boat', 'buoyancy'],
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
    docs: [{ label: 'Phase 6 (more) wiring notes', href: GH + 'docs/WIRING_TASK19_PHASE6_MORE.md' }],
    keywords: ['lamp', 'streaks', 'steam', 'manhole', 'night', 'wet road'],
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
];
