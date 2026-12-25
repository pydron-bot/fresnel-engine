import * as city from 'fresnel-engine/urban';
import { allAtOnce, ParticleSystem } from 'fresnel-engine';
import { BoxGeometry, DepthTexture, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import { cameraPosition, vec3, positionWorld, normalWorld, float, texture, uniform } from 'three/tsl';

/** Clamp a walk to the closest pavement, then pick a route at the next corner. */
export function crossroads() {
  const grid = city.RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 50 });
  const net = city.buildSidewalkNetwork(grid, {});
  const roll = () => 0.42;
  const p = city.nearestWalkPlace(net, 2, 4, 80, roll, { walk: 0, i: 0, dir: 1, cross: -1, from: 0, leg: 0 });
  if (!p) throw Error('No sidewalk nearby');
  city.faceWalkAlong(net, p, 0);
  return {
    walk: p.walk,
    exit: city.chooseWalkAtEnd(net, p, roll),
    refuges: net.crossings.filter((c) => city.hasRefuge(c)).length,
    night: city.nightlifeFactor(23),
    speed: city.rainPace(1.5, 0.7),
    car: city.pickTrafficArchetype(
      [
        ['van', 2],
        ['taxi', 3],
      ],
      roll,
    ),
  };
}

/** Open a road map and test a triangular district boundary. */
export function location() {
  const graph = city.RoadGraph.createGrid({ rows: 3, cols: 3, spacing: 60 });
  const bounds = { minX: -120, minZ: -120, maxX: 120, maxZ: 120 };
  const picks: number[][] = [];
  const map = new city.WorldMapOverlay(graph, bounds, [], [], (x, z) => picks.push([x, z]));
  const open = map.toggle();
  const inside = city.pointInPolygon(
    [
      [0, 0],
      [20, 0],
      [20, 20],
    ],
    15,
    4,
  );
  map.dispose();
  return { open, inside, picks };
}

/** Estimate the direction of a falling pole and query only nearby walls. */
export function impact() {
  const wall = { minX: 0, minZ: 0, maxX: 4, maxZ: 6 };
  const grid = new city.BuildingGrid([wall]);
  const contact = { nx: 0, nz: 0, depth: 0 };
  const hit = city.circleVsRectInto(-0.2, 3, 0.5, grid.near(0, 3, 1)[0], contact);
  const spin = city.poleTwist(1, contact.nx, contact.nz);
  const lamp = {
    kind: 'lamp',
    x: 0,
    y: 2,
    z: 0,
    vx: 1,
    vy: 1,
    vz: 1,
    rx: 0,
    ry: 0,
    rz: 0,
    wx: 0,
    wy: spin,
    wz: 0,
    age: 0,
  };
  city.stepFlyer(lamp, 1 / 60);
  return { hit, contact, height: lamp.y };
}

/** Budget rubble before allocating an instance batch. */
export function demolition() {
  const chips = city.chipCount(city.DESTRUCTION_STYLE.phone, 2);
  const batch = new city.RubbleBatch(chips);
  const chunk = city.chunkGeometry();
  return {
    mode: city.destructionFromUrl('?destruction=phone'),
    physics: city.destructionNeedsPhysics('phone'),
    source: city.blastKindOf('car'),
    scar: city.breachCode(1, true, 'industrial'),
    capacity: batch.capacity,
    vertices: chunk.getAttribute('position').count,
  };
}

/** Show a steam plume and a short burst of dust beside it. */
export function vents() {
  const district = city.defaultCityDistrictOf(1, 0);
  const steam = new city.SteamVentRenderer([{ x: 0, z: 1, district }]);
  steam.update(0.05, 0, 0, 1);
  const particles = new ParticleSystem(new Scene(), 32, 32);
  const street = new city.ParticleStreetEffects(particles);
  const tint = city.puffShade(0.3, { r: 0, g: 0, b: 0 });
  street.puff(0, 0, 0, 0.3, 0.1, 0.9, 0.5);
  particles.update(1 / 60);
  steam.dispose();
  particles.dispose();
  return { district, tint };
}

/** Generate small maps for a block. The facade seed keeps the windows repeatable. */
export function blockMaps() {
  const sets = [
    city.createAsphaltPbrMaps(64),
    city.createFacadePbrMaps(42, 64),
    city.createGrassPbrMaps(64),
    city.createSidewalkPbrMaps(64),
  ];
  const textures = [
    ...sets.map((s) => s.map),
    city.createLightPoolTexture(64),
    city.createContactShadowTexture(64),
  ];
  return textures.map((t) => [t.image.width, t.image.height]);
}

/** Lay kerbs immediately or drain a generator. A game can yield between steps. */
export function paving() {
  const lines: city.KerbLine[] = [
    {
      side: 1,
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    },
  ];
  const now = city.createKerbs(lines);
  const stepped = allAtOnce(city.kerbSteps(lines));
  const counts = [now, stepped].map((k) => k.group.children.length);
  now.dispose();
  stepped.dispose();
  return counts;
}

/** Match wall finish to the material tag. Untagged meshes are left alone. */
export function storefront() {
  const wall = new Mesh(new BoxGeometry(8, 10, 6).translate(0, 5, 0), new MeshStandardNodeMaterial());
  wall.material.name = 'fe-city-brick-pbr-ao';
  const box = { minX: -4, maxX: 4, minZ: -3, maxZ: 3, street: 0, lot: 0 };
  const bays = allAtOnce(city.finishBuildingSteps(wall, [box], true));
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  city.drawPixelFontText(pen, 'CAFE', 150, 75, 3, 3, '#fcc53b');
  return { bays, signBytes: canvas.toDataURL().length, linear: city.hexToNeonLinear('#fcc53b') };
}

/** Compare land masks and generate a small ring of ground around the player. */
export function outOfTown() {
  const ground = city.liftedGroundGeometry({ across: 16, rings: 2 });
  const terrain = ['meadow', 'sand', 'water'].map((k) => ({
    land: city.isLandKind(k),
    rural: city.isRuralKind(k),
    code: city.ruralCode(k),
  }));
  const vertices = ground.getAttribute('position').count;
  ground.dispose();
  return { terrain, vertices, gorge: city.gorgeHeight(4), mountain: city.mountainHeight(4, 3, 2) };
}

/** Move a dynamic marker. Attribute edits need an explicit dirty mark. */
export function marker() {
  const xyz = new Float32Array([0, 1, 2]);
  const pin = city.createPointSprites(xyz, { size: 4, color: 0xffaa22 });
  xyz[1] += 1;
  city.markPointSpritesDirty(pin);
  return { height: xyz[1], type: pin.type };
}

/** Add rain, road wear and ambient occlusion to the street shader. */
export function pavementShader() {
  const mat = new MeshStandardNodeMaterial();
  const u = city.createCityShadingUniforms(0.7, 0.9);
  city.addGroundAo(mat);
  city.addWetAsphalt(mat, u, {
    noise: [0.2, 0.5, 0.1, 0.2],
    puddle: [0.1, 0.5],
    reflect: [0.1, 0.4],
    roughness: 0.4,
    dark: 0.1,
    wetAll: 0.3,
    wetPuddle: 0.6,
    fresnelPow: 3,
    neonA: [1, 0.2, 0.1],
    neonB: [0, 0.4, 1],
    hue: [0.2, 0.6],
    base: 0.1,
    fres: 0.3,
    dayFloor: 0.1,
    nightGain: 0.5,
  });
  const at = positionWorld.xz;
  const worn = city.streetWear(vec3(0.2), {
    at,
    along: at.x,
    kerb: float(1),
    lane: at.y,
    seed: float(4),
    pixel: float(0.02),
  });
  return { material: mat.type, wear: worn.isNode };
}

/** Prepare light and mist terms in world coordinates. A game supplies their changing inputs. */
export function cityLights() {
  const mat = new MeshStandardNodeMaterial();
  city.addColourTintedEmissive(mat);
  city.addPowerCut(mat);
  const p = positionWorld,
    n = normalWorld;
  const effects = [
    city.streetLight(p, n),
    city.sirenWash(p, n),
    city.blastFlash(p, n),
    city.powerAt(p.xz),
    city.worldMist(p.xz, p.y, float(30)),
    city.worldMistColour(),
    city.worldNoise(p.xz),
    city.worldFbm(p.xz),
  ];
  return effects.map((e) => e.isNode);
}

/** Project a streetlamp over wet ground. Compare its contribution at one point. */
export function lamp() {
  const overlay = new city.LampStreakOverlay([{ x: 1, z: -4 }]);
  overlay.update(new PerspectiveCamera(), 1, 0.5);
  const tint = city.createLampStreakUniforms().uLampColor.value;
  const glints = [city.lampGlint(positionWorld, vec3(1, 5, -4)), city.lampGlints(positionWorld)];
  overlay.dispose();
  return { term: city.lampTerm(0, 0, 0, 0, 1, 0, 1, -4), tint, nodes: glints.map((g) => g.isNode) };
}

/** Cut the power to the north side of a district, then restore it. One byte for each square: 0 dark, 255 lit. */
export function powerCut() {
  const cols = 8,
    rows = 8;
  const power = new Uint8Array(cols * rows).fill(255);
  power.fill(0, 0, cols * 4);
  const half = (cols * city.POWER_CELL) / 2;
  city.setPowerGrid(-half, -half, city.POWER_CELL, cols, rows, power);
  city.setCityGlow(0.5);
  const cut = { north: city.hasPower(0, -half / 2), south: city.hasPower(0, half / 2) };
  city.clearPowerGrid();
  city.setCityGlow(1);
  return { cut, restored: city.hasPower(0, -half / 2) };
}

/** Light a road from headlights. Choose the mode before making materials. The game fills the light slots each frame. */
export function headlights() {
  city.setHeadlightMode('surface');
  const road = new MeshStandardNodeMaterial();
  const wash = city.headlightWash(positionWorld, normalWorld);
  const shine = city.headlightWetStreak(positionWorld, cameraPosition);
  road.emissiveNode = wash.mul(0.4).add(shine.mul(0.2));
  road.dispose();
  // On a fast computer light the finished picture once, from its depth and normals.
  city.setHeadlightMode('deferred');
  const camera = new PerspectiveCamera();
  const light = city.deferredHeadlightsNode(
    texture(new DepthTexture(64, 64)),
    texture(new Texture()),
    uniform(camera.projectionMatrixInverse),
    uniform(camera.matrixWorld),
    uniform(camera.position),
    { wetness: float(0.6) },
  );
  const mode = city.headlightMode();
  city.setHeadlightMode('off');
  return { mode, surface: wash.isNode, wet: shine.isNode, picture: light.isNode };
}
