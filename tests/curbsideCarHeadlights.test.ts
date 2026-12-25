import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrafficAgent } from '../src/ai/traffic';
import { RoadGraph, TrafficSystem } from '../src/kits/urban';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { addWorldLight, headlightMode, setCityGlow, setHeadlightMode, worldLight } from '../src/world/worldLight';
import { HeadlightShadow } from '../src/world/headlightShadow';
import { warming } from '../src/webgpu/core/warming';
import { BlackoutLook } from '../examples/curbside-city/blackoutLook';
import { CarHeadlights, headlightCars, lampsWorking, type HeadlightCar } from '../examples/curbside-city/carHeadlights';
import { CrewVan } from '../examples/curbside-city/crewVan';
import { CITY_SUBSTATIONS } from '../examples/curbside-city/lightsOut';

afterEach(() => {
  setHeadlightMode('off');
  setCityGlow(1);
});

const car = (key: object, x: number, z: number): HeadlightCar => ({ key, x, y: 0, z, front: 2, mask: 3, cool: 0, strength: 1 });
const node = null as unknown as THREE.Node;

describe('where the headlights are worked out', () => {
  it('gives a game without them no code for them', () => {
    expect(headlightMode()).toBe('off');
  });

  it('writes the lit materials anew only when they have the light themselves, before or after', () => {
    const m = new THREE.MeshStandardNodeMaterial();
    addWorldLight(m);
    const written = (mode: Parameters<typeof setHeadlightMode>[0]): boolean => {
      const was = m.version;
      setHeadlightMode(mode);
      return m.version !== was;
    };
    expect(written('deferred')).toBe(false);
    expect(written('surface')).toBe(true);
    expect(written('surface')).toBe(false);
    expect(written('deferred')).toBe(true);
  });

  it('is one light for the whole picture on high, and the materials’ own on a phone', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    lights.setTier('phone');
    expect(headlightMode()).toBe('surface');
    expect(lights.light(node, node, node, node, node)).toBeNull();
    lights.setTier('high');
    expect(headlightMode()).toBe('deferred');
    lights.dispose();
  });

  it('adds no light to the scene, which would compile every material again', () => {
    const scene = new THREE.Scene();
    const lights = new CarHeadlights(scene);
    let found = 0;
    scene.traverse((o) => { if ((o as THREE.Light).isLight) found++; });
    expect(found).toBe(0);
    lights.dispose();
  });
});

describe('the cars’ headlights', () => {
  const air = { rain: 0, fog: 0, dust: 0 };
  const frame = (lights: CarHeadlights, night: number, cars: number): void => {
    lights.begin(0, 0, night);
    lights.player(car(lights, 0, 0), new THREE.Quaternion());
    for (let i = 1; i <= cars; i++) lights.other(car(keys[i], i * 5, 0), 0);
    lights.end(1, air);
  };
  const keys = Array.from({ length: 12 }, () => ({}));

  it('are the player’s and the nearest others’, three cars on a phone', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    lights.setTier('phone');
    frame(lights, 1, 10);
    expect(headlightCars('phone')).toBe(3);
    expect(lights.slots.slots.filter((s) => s.key).map((s) => s.key)).toEqual([lights, keys[1], keys[2]]);
    // From the lamps, not from the car's middle.
    expect(lights.slots.slots[0].z).toBeCloseTo(1.85);
    lights.dispose();
  });

  it('throw shadows with the shaders of the sun’s, of its first cascade when it has them', () => {
    const scene = new THREE.Scene();
    const alone = new HeadlightShadow(scene);
    expect(alone.programs()).toBe(alone.light);
    const town = new THREE.Scene(), sun = new THREE.DirectionalLight(), cascade = new THREE.DirectionalLight();
    sun.castShadow = true;
    town.add(sun);
    const shadow = new HeadlightShadow(town);
    expect(shadow.programs()).toBe(sun);
    Object.assign(sun.shadow, { shadowNode: { lights: [cascade] } });
    expect(shadow.programs()).toBe(cascade);
    const material = (light: THREE.DirectionalLight): unknown => (new THREE.ShadowNode(light, light.shadow) as unknown as { getShadowMaterial(): unknown }).getShadowMaterial();
    const own = (shadow as unknown as { node: { getShadowMaterial(): unknown } }).node;
    expect(own.getShadowMaterial()).toBe(material(cascade));
    expect(own.getShadowMaterial()).not.toBe(material(sun));
    // Drawn at the depth of the sun's, wherever it is asked for, or three builds it all again.
    const at: number[] = [];
    const draw = vi.spyOn(THREE.ShadowNode.prototype, 'updateBefore').mockImplementation((f) => void at.push((f.renderer as unknown as { _callDepth: number })._callDepth));
    const renderer = { _callDepth: 4 };
    const pass = { scene: 'quad', renderer };
    const node = own as unknown as { updateBefore(f: unknown): void };
    node.updateBefore(pass);
    shadow.on = true;
    node.updateBefore(pass);
    draw.mockRestore();
    expect([at, renderer._callDepth, pass.scene]).toEqual([[1], 4, 'quad']);
    shadow.dispose();
    expect(material(cascade)).toBe(own.getShadowMaterial());
    alone.dispose();
  });

  describe('what the shadow map leaves out', () => {
    const batch = (...at: THREE.Matrix4[]) => {
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), at.length);
      m.castShadow = true;
      m.frustumCulled = false;
      at.forEach((x, i) => m.setMatrixAt(i, x));
      return m;
    };
    const spot = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    /** Which of them are drawn into the map of lamps at the origin that shine along +z. */
    const drawn = (meshes: THREE.InstancedMesh[], ahead = false): boolean[] => {
      const scene = new THREE.Scene();
      scene.add(...meshes);
      scene.updateMatrixWorld();
      const shadow = new HeadlightShadow(scene, 512, 40);
      shadow.aim(0, 1, 0, 0, 0, 1);
      shadow.on = true;
      let seen: boolean[] = [];
      const draw = vi.spyOn(THREE.ShadowNode.prototype, 'updateBefore').mockImplementation(() => { seen = meshes.map((m) => m.visible); return undefined; });
      warming.on = ahead;
      try {
        (shadow as unknown as { node: { updateBefore(f: unknown): void } }).node.updateBefore({ scene: 'quad', renderer: { _callDepth: 4 } });
      } finally {
        warming.on = false;
        draw.mockRestore();
        shadow.dispose();
      }
      expect(meshes.every((m) => m.visible)).toBe(true);
      return seen;
    };

    it('is a batch with nothing in the lamps’ cone, and it is back for the picture', () => {
      expect(drawn([batch(spot(0, 0, 15)), batch(spot(0, 0, -90)), batch(spot(0, 0, 90)), batch(spot(120, 0, 10)), batch(spot(0, 0, -90), spot(3, 0, 30))]))
        .toEqual([true, false, false, false, true]);
    });

    it('is no wall made of a small box, whose middle is far to the side', () => {
      const wall = new THREE.Matrix4().makeScale(140, 20, 1).setPosition(75, 0, 12);
      expect(drawn([batch(wall), batch(spot(75, 0, 12))])).toEqual([true, false]);
    });

    it('goes by where the batch itself stands and by its size', () => {
      const moved = batch(spot(0, 0, 0)), grown = batch(spot(0, 0, -9));
      moved.position.set(0, 0, -200);
      grown.scale.setScalar(30);
      grown.position.set(0, 0, 250);
      expect(drawn([moved, grown])).toEqual([false, true]);
    });

    it('is nothing while shaders are made ahead of play', () => {
      expect(drawn([batch(spot(0, 0, -90))], true)).toEqual([true]);
    });
  });

  it('go out by day', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    lights.setTier('phone');
    frame(lights, 0, 3);
    expect(worldLight.headlightActive.value).toBe(0);
    expect(lights.shadow.on).toBe(false);
    lights.dispose();
  });

  it('are faint while the sky still has light in it, and full once it is dark', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    const gain = (night: number): number => (frame(lights, night, 1), worldLight.headlightGain.value as number);
    expect(gain(0.62)).toBeLessThan(gain(1) / 2);
    expect(gain(0.92)).toBeCloseTo(gain(1), 6);
    lights.dispose();
  });

  it('throw shadows from the player’s on high, not on a phone', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    lights.setTier('high');
    frame(lights, 1, 1);
    expect(lights.shadow.on).toBe(true);
    lights.setTier('phone');
    frame(lights, 1, 1);
    expect(lights.shadow.on).toBe(false);
    lights.dispose();
  });

  it('turn to high beams by themselves in the dark, unless the player chose', () => {
    const lights = new CarHeadlights(new THREE.Scene());
    expect(lights.high).toBe(false);
    setCityGlow(0.1);
    expect(lights.high).toBe(true);
    expect(lights.toggle()).toBe(false);
    setCityGlow(1);
    expect(lights.high).toBe(false);
    expect(lights.toggle()).toBe(true);
    lights.dispose();
  });

  it('break with the car', () => {
    expect(lampsWorking(100, false, 0)).toBe(3);
    expect([1, 2]).toContain(lampsWorking(50, false, 0));
    expect(lampsWorking(10, false, 0)).toBe(0);
    expect(lampsWorking(100, true, 0)).toBe(0);
  });
});

describe('the night without the city', () => {
  it('takes the light, and gives all of it back', () => {
    const scene = new THREE.Scene();
    const fill = new THREE.AmbientLight(0xffffff, 0.1);
    const glass = new THREE.MeshStandardMaterial({ envMapIntensity: 0.7 });
    glass.envMap = new THREE.Texture();
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), glass));
    const sky = { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() };
    const look = new BlackoutLook(scene, sky, fill);
    const frame = (night: number): number => {
      sky.hemi.intensity = sky.sun.intensity = scene.environmentIntensity = 1;
      return look.apply(night);
    };
    expect(frame(1)).toBe(0);
    setCityGlow(0);
    expect(frame(1)).toBe(1);
    expect(sky.hemi.intensity).toBeLessThan(0.3);
    expect(scene.environmentIntensity).toBeLessThan(0.6);
    expect(glass.envMapIntensity).toBeLessThan(0.2);
    // Not by day.
    expect(frame(0)).toBe(0);
    expect(frame(1)).toBe(1);
    setCityGlow(1);
    frame(1);
    expect([sky.hemi.intensity, sky.sun.intensity, fill.intensity, scene.environmentIntensity, glass.envMapIntensity]).toEqual([1, 1, 0.1, 1, 0.7]);
  });
});

describe('the van without lights', () => {
  function town(free: string[]) {
    const van = { x: 100, z: 0, hp: 140, maxHp: 140, wear: 0.5, speed: 12, paintHex: 5, panicTimer: 0, call: { onScene: false } } as unknown as TrafficAgent;
    const sent: { x: number; z: number }[] = [];
    let ended = 0;
    const crew = new CrewVan({
      dispatch: (kind: string) => (free.includes(kind) ? van : null),
      redirect: (_a: TrafficAgent, x: number, z: number) => { sent.push({ x, z }); return true; },
      endCall: () => { ended++; },
      updateAgentPaint: () => {},
    } as unknown as ConstructorParameters<typeof CrewVan>[0]);
    return { crew, van, sent, ended: () => ended };
  }

  it('drives from place to place', () => {
    const { crew, van, sent } = town(['van']);
    expect(crew.start(CITY_SUBSTATIONS, { x: 0, z: 0 })).toBe(true);
    expect(van.lightsOut).toBe(true);
    expect(crew.step()).toBe(false);
    expect(sent).toEqual([]);
    van.x = CITY_SUBSTATIONS[0].x;
    van.z = CITY_SUBSTATIONS[0].z;
    crew.step();
    expect(sent).toEqual([{ x: CITY_SUBSTATIONS[1].x, z: CITY_SUBSTATIONS[1].z }]);
  });

  it('is something else when no van is free, and nothing in an empty town', () => {
    expect(town(['pickup']).crew.start(CITY_SUBSTATIONS, { x: 0, z: 0 })).toBe(true);
    expect(town([]).crew.start(CITY_SUBSTATIONS, { x: 0, z: 0 })).toBe(false);
  });

  it('stops once it is hit hard enough, with its lights back on, and drives on when it is let go', () => {
    const { crew, van, ended } = town(['van']);
    crew.start(CITY_SUBSTATIONS, { x: 0, z: 0 });
    van.hp = van.maxHp * 0.8;
    expect(crew.step()).toBe(false);
    expect(crew.health).toBeGreaterThan(0);
    van.hp = van.maxHp * 0.5;
    expect(crew.step()).toBe(true);
    expect(crew.health).toBe(0);
    expect([van.speed, van.lightsOut, van.hazards, van.sceneLocked]).toEqual([0, false, true, true]);
    crew.release();
    expect([crew.car, van.sceneLocked, ended()]).toEqual([null, false, 1]);
  });

  it('counts as stopped when the player drives off in it, and the town has an ordinary car back', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8'));
    const traffic = new TrafficSystem(new THREE.Scene(), RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges), 40, () => 0, { seed: 5, profile: CURBSIDE_CITY_TRAFFIC });
    for (const told of [true, false]) {
      const crew = new CrewVan(traffic);
      expect(crew.start(CITY_SUBSTATIONS, { x: 0, z: 0 })).toBe(true);
      const van = crew.car!;
      expect(crew.step()).toBe(false);
      const was = { ...crew.at };
      if (told) crew.took(van);
      // Its agent comes back at once, on another road.
      traffic.takeAgent(van, van.x, van.z, 64, 132);
      expect(van.away).toBeFalsy();
      expect(crew.step()).toBe(true);
      expect([crew.car, crew.health, crew.at]).toEqual([null, 0, was]);
      expect([van.lightsOut, van.sceneLocked]).toEqual([false, false]);
      crew.release();
    }
  });
});
