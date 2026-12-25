import * as g from 'fresnel-engine/webgpu';
import * as t from 'three/webgpu';
import { float, uniform, vec2, vec3, texture, uv, Fn } from 'three/tsl';

/** Sample a storm's wind and debris field after updating its cells. */
export function gust() {
  const front = new g.StormFront({ quality: 'phone', seed: 17 });
  const funnel = new g.Tornado();
  funnel.enabled = true;
  funnel.persistent = true;
  front.advance(30);
  funnel.update(front);
  const { x, z, radius } = funnel;
  const wind = funnel.windAt(x + radius, z);
  const debris = funnel.debrisAt(x + radius, z);
  front.dispose();
  return { radius, wind, debris };
}

/** Share camera and weather values between ground fog, distant fog and the smoke pass. */
export function haze() {
  const depth = texture(new t.DepthTexture(64, 64));
  const u: g.FroxelUniforms = {
    uProjInv: uniform(new t.Matrix4()),
    uCamWorld: uniform(new t.Matrix4()),
    uCamPos: uniform(new t.Vector3()),
    uSunDir: uniform(new t.Vector3(0, 1, 0)),
    uSunCol: uniform(new t.Color(0xffeedd)),
    uFogCol: uniform(new t.Color(0xaaccff)),
    uTime: uniform(0),
    uRain: uniform(0.1),
    uNight: uniform(0),
    uSnow: uniform(0),
    uLogBlend: uniform(1),
    uPhaseMode: uniform(0),
    uFireIntensity: uniform(1),
  };
  const near = new g.FroxelFogNode(g.createWorldQuery(), u, depth, null, null, false);
  const far = new g.FarFogNode(u, depth, null, null);
  const smoke = g.campfireSmokeMarch({
    camPos: u.uCamPos,
    dir: vec3(0, 0, -1),
    sceneDist: float(30),
    sunDir: u.uSunDir,
    sunCol: u.uSunCol,
    skyCol: u.uFogCol,
    time: u.uTime,
    wind: vec2(1, 0),
    enabled: float(1),
    momentShadow: float(0),
    fireIntensity: u.uFireIntensity,
    screenUv: uv(),
  });
  const terms = [
    near,
    far,
    smoke,
    g.fogGlobalDensity(float(1), u),
    g.fogGroundSigma(u),
    g.fogHazeSigma(u),
    g.fogPhase(float(0.7), u.uPhaseMode),
  ];
  near.dispose();
  far.dispose();
  return terms.map((n) => n.isNode);
}

/** Choose a short custom ray march, a full-resolution one, or a temporal pass. Supply live depth maps in a game. */
export function shafts() {
  const shadow = texture(new t.DepthTexture(64, 64)),
    depth = texture(new t.DepthTexture(64, 64));
  const u: g.VolUniforms = {
    projInv: uniform(new t.Matrix4()),
    camWorld: uniform(new t.Matrix4()),
    camPos: vec3(0),
    sunDir: vec3(0, 1, 0),
    sunCol: vec3(1),
    density: float(0.03),
    volMat: uniform(new t.Matrix4()),
    strength: float(1),
  };
  const custom = Fn(() => g.marchLight(u, shadow, vec3(0, 0, -1), float(20), float(0.5), 8))();
  const full = g.volumetricFull(u, shadow, depth);
  const temporal = new g.VolumetricLightNode(u, shadow, depth);
  temporal.dispose();
  return [custom, full, temporal].map((n) => n.isNode);
}

/** Connect direct and indirect lighting passes to the same camera. Build the graph before rendering. */
export function bounce() {
  const world = g.createWorldQuery(),
    scene = new t.Scene(),
    camera = new t.PerspectiveCamera();
  const lights = g.buildExtraLights(world, scene),
    gi = g.buildGiSystem(world, scene);
  const colour = texture(new t.Texture()),
    depth = texture(new t.DepthTexture(64, 64)),
    normal = texture(new t.Texture());
  const inv = uniform(camera.projectionMatrixInverse),
    worldMatrix = uniform(camera.matrixWorld),
    eye = uniform(camera.position);
  const direct = new g.RestirDiNode(lights, depth, normal, inv, worldMatrix, eye, float(0));
  const indirect = new g.ScreenSpaceGiNode(
    gi,
    colour,
    depth,
    normal,
    uniform(camera.projectionMatrix),
    inv,
    uniform(camera.matrixWorldInverse),
    worldMatrix,
    eye,
    vec3(0.5),
    vec3(0, 1, 0),
    vec3(1),
    float(0),
    float(0),
    'off',
  );
  const count = scene.children.length;
  direct.dispose();
  indirect.dispose();
  lights.dispose();
  gi.dispose();
  return { children: count, direct: direct.isNode, indirect: indirect.isNode };
}

/** Build a terrain atlas and configure materials once at load time. This allocates large textures. */
export function terrain() {
  const world = g.createWorldQuery();
  const pbr = g.buildPbrLibrary();
  const maps = g.buildTerrainMaps(world);
  const vt = g.buildTerrainVT(world, pbr, maps);
  const rock = new t.MeshStandardNodeMaterial(),
    stone = new t.MeshStandardNodeMaterial(),
    ground = new t.MeshStandardNodeMaterial(),
    plaza = new t.MeshPhysicalNodeMaterial();
  const surf: g.SurfaceUniforms = {
    uTilingMode: uniform(1),
    uPomShadows: uniform(0),
    uDecals: uniform(0),
    uDetailNormals: uniform(1),
    uNormalStrength: uniform(1),
    uSunDir: uniform(new t.Vector3(0, 1, 0)),
    uSnow: uniform(0),
    uSpecAa: uniform(1),
    uThinFilm: uniform(0),
  };
  g.attachRockSurface(rock, pbr, surf);
  g.attachTravertineSurface(stone, pbr, surf);
  g.attachTerrainSurface(ground, pbr, surf, { vt });
  g.attachPlazaDetails(plaza, pbr, surf, uv(), float(0.5), float(0));
  const pageTable = vt.indirTex.image.width;
  for (const item of [rock, stone, ground, plaza, vt, maps, pbr]) item.dispose();
  return { pageTable };
}

/** Build a forest and a mud patch. Missing compressed textures fall back to generated material maps. */
export async function meadow() {
  const { renderer } = await g.createGpuRenderer({ forceWebGL: true });
  try {
    const scene = new t.Scene(),
      camera = new t.PerspectiveCamera();
    const world = g.createWorldQuery(),
      wind = g.buildWind();
    const { pbr, ktx2 } = await g.buildPbrLibraryAsync(renderer);
    const forest = g.buildForest(world, renderer, wind, pbr);
    const grass = g.buildGrass(world, wind, pbr);
    const mud = g.buildMud(world, renderer, scene, camera, { enabled: true });
    const result = { trees: forest.group.children.length, grass: grass.group.children.length, mud: mud.mesh.type };
    for (const item of [mud, forest, grass, wind, pbr]) item.dispose();
    ktx2?.dispose();
    return result;
  } finally {
    await g.releaseGpuRenderer(renderer);
  }
}
