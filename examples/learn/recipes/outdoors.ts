import * as f from 'fresnel-engine';
import { hdrExpandNode, hdrExposureViewNode, hdrGainNode, seaFoamTexture, seaTextureSteps } from 'fresnel-engine/webgpu';
import * as style from 'fresnel-engine/stylized';
import { createShieldMaterial } from 'fresnel-engine/combat';
import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  Scene,
  PerspectiveCamera,
} from 'three/webgpu';
import { float, vec2, vec3, vec4, positionWorld, uv } from 'three/tsl';

/** Compute a sky orientation at one instant. Use UTC milliseconds for the clock and Julian days for orbits. */
export function observatory() {
  const ms = Date.UTC(2024, 3, 8, 18);
  const jd = f.julianDay(ms);
  const sidereal = f.greenwichSiderealTime(jd);
  const latitude = 30;
  const sky = f.computeSkyEphemeris(ms, latitude, 0, f.createSkyEphemeris());
  const sun = f.solarEclipse(sky, f.createSolarEclipseState());
  const moon = f.lunarEclipse(sky, latitude, f.createLunarEclipseState());
  return {
    jd,
    day: f.ephemerisDay(jd),
    tilt: f.obliquity(jd),
    rotation: f.equatorialToWorld(latitude, sidereal),
    sun,
    moon,
  };
}

/** Inspect heliocentric and apparent positions. A comet can be outside its visibility window. */
export function orbits() {
  const ms = Date.UTC(2020, 6, 14),
    jd = f.julianDay(ms);
  const comet = f.GREAT_COMETS[0];
  return {
    eccentricAnomaly: f.solveKepler(0.4, 0.1),
    planet: f.planetHeliocentric('mars', jd),
    apparent: f.planetPosition('mars', jd, f.createBodyPosition()),
    comet: f.cometHeliocentric(comet, ms),
    fromEarth: f.cometPosition(comet, ms, f.createCometPosition()),
    visible: f.cometInWindow(comet, ms),
  };
}

/** Compare a high aircraft trail with the drop of the horizon. */
export function flight() {
  const sim = new f.ContrailSim();
  sim.update(1, { x: 0, z: 0 });
  const h = sim.humidity;
  return {
    hour: f.wrapHour(25),
    wind: sim.drift,
    lifetime: f.contrailLifetime(h),
    width: f.contrailWidth(5, h),
    opacity: f.contrailOpacity(5, h),
    drop: f.curvatureDrop(10000),
  };
}

/** Place a ring of simple landmarks. Bake only solid, untextured pieces. */
export function hills() {
  const ring = { cx: 0, cz: 0, halfX: 80, halfZ: 50, gap: 10, width: 90, height: 20, seed: 25, base: 0 };
  const hills = f.createHorizonBackdrop({ ...ring, low: 0x506242, high: 0xa2c6ba });
  const block = f.bakeKitPiece(new Mesh(new BoxGeometry(), new MeshBasicNodeMaterial()));
  if (!block) throw Error('Landmark needs solid colours');
  const spots = f.scatterOnRing(ring, 12, { tFrom: 0.1, tTo: 0.8, scale: [1, 3], seed: ring.seed });
  const geometry = f.mergeBackdrop(hills.geometry, [{ geometry: block, spots }]);
  const vertices = geometry.getAttribute('position').count;
  geometry.dispose();
  return { vertices, landmarks: spots.length, firstRoll: f.mulberry32(ring.seed)() };
}

/** Size a directional shadow camera. This does not enable shadows on the renderer. */
export function sundial() {
  const light = new DirectionalLight();
  const box = f.createShadowBox();
  box.position.set(4, 8, 5);
  box.halfWidth = box.halfHeight = 12;
  f.applyShadowBox(light, box);
  return { left: light.shadow.camera.left, right: light.shadow.camera.right };
}

/** Build four tileable material sets. Release maps when leaving the biome. */
export function terrainSamples() {
  const sets = [
    f.createIndustrialConcretePbr(),
    f.createCorrugatedSteelPbr(),
    f.createTailingsGravelPbr(),
    f.createAlienRegolithPbr(),
  ];
  return sets.map((set) => {
    const width = (set.map.image as HTMLCanvasElement).width;
    set.dispose();
    return width;
  });
}

/** Work out what every sea shares before the first one is built. A running game can yield between the steps. */
export function seaAhead() {
  let steps = 0;
  for (const _ of seaTextureSteps()) steps++;
  const { width, height } = seaFoamTexture().image;
  return { inSteps: steps > 1, width, height };
}

/** Share one particle pool for fire and an explosion. Advance emitters before the particle batch. */
export function sparks() {
  const pool = new f.FxParticleBatch({ capacity: 256, sceneDepth: f.placeholderDepthNode(), sceneColor: null });
  const smoke = new f.SmokeFx(pool);
  const decals = new f.DecalSystem(new Scene(), 8);
  const burst = new f.ExplosionFx(pool, smoke, null, f.decalSinkFrom(decals));
  const fire = new f.FireFx(pool, null);
  fire.start(0, 0, 0);
  burst.spawn(2, 0, 0);
  const dt = 1 / 30;
  for (const effect of [burst, fire, smoke]) effect.update(dt);
  pool.update(dt, new PerspectiveCamera(), dt);
  const count = pool.liveCount;
  decals.dispose();
  pool.dispose();
  return { count, grey: f.smokeGrey(0.6, 0.1) };
}

/** Sprite textures need a canvas. The corner and alpha expressions are evaluated later on the GPU. */
export function softEdges() {
  const corner = f.billboardCorner(positionWorld, vec2(1, 1));
  const shape = f.glowShapeAlpha(float(0), uv());
  return {
    nodes: [corner.isNode, shape.isNode],
    sizes: [f.getFxNoiseTexture(), f.getSoftGlowTexture(), f.getSoftSmokeTexture()].map((t) => t?.image.width),
  };
}

/** Keep foliage and building fades on separate materials. */
export function visibility() {
  const u = f.createSeeThroughUniforms();
  const wall = new MeshStandardNodeMaterial(),
    leaves = new MeshStandardNodeMaterial();
  f.addSeeThrough(wall, u);
  f.addCanopyCut(leaves, vec3(0, 1, 0));
  const terms = [f.bayer4x4Node(), f.seeThroughKNode(u), f.seeThroughAlphaNode(u)];
  return { nodes: terms.map((t) => t.isNode) };
}

/** Build wet pavement colour before applying the display grade, and where it mirrors. This constructs shader nodes only. */
export function wetRoad() {
  const puddles = f.createPuddleUniforms();
  const wet = f.puddleOverlayNode(positionWorld.xz, vec3(0, 1, 0), vec3(0.25), float(0), puddles);
  const graded = f.agxGradeNode(vec4(wet.color, 1), f.createAgxGradeUniforms());
  // The same puddles for the screen-space reflections: a puddle mirrors, the wet road around it a little.
  const material = new MeshStandardNodeMaterial();
  const ssrState = f.evalPuddleWetNode(positionWorld.xz, float(1), puddles, undefined, { enabled: float(1) });
  material.userData.reflectivity = f.evalPuddleMaskNode(positionWorld.xz, float(1), puddles).mul(0.5).add(0.3);
  return { mask: wet.puddle.isNode, graded: graded.isNode, localWet: ssrState.localWet.isNode, reflectivity: material.userData.reflectivity.isNode };
}

/** Build HDR headroom-in-alpha encoding, display expansion, and exposure view shader nodes. */
export function hdrNodes() {
  const gain = hdrGainNode(vec3(2.0, 1.5, 1.0), float(1));
  const expanded = hdrExpandNode(vec3(0.8, 0.7, 0.6), gain, float(1));
  const view = hdrExposureViewNode(vec3(2.0, 1.5, 1.0), float(1));
  return { gain: gain.isNode, expanded: expanded.isNode, view: view.isNode };
}

/** Prepare a cutaway and its wire pass with one shared progress value. */
export function printing() {
  const target = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial());
  const print = new style.PrintedConstruction(target);
  const wire = style.createPrintWireMaterial(print.uniforms);
  const feature = style.printCutFeature(print.uniforms);
  const shield = createShieldMaterial(0x20dddf);
  return { cut: feature.id, wire: wire.type, shield: shield.material.type };
}

/** Weld normals for the outline pass and prepare the final video treatment. */
export function broadcast() {
  const geometry = new BoxGeometry();
  style.computeWeldedOutlineNormals(geometry);
  const ink = style.stylizedOutlineMaterial();
  const shading = new style.BandedLambertLightingModel(float(0.5));
  const post = new style.BroadcastPost();
  const pass = new style.BroadcastNode(vec4(1), post.uniforms);
  return {
    outline: ink.type,
    attributes: Object.keys(geometry.attributes),
    shading: shading.constructor.name,
    pass: pass.isNode,
  };
}
