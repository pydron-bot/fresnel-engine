import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  cloudHeapTransformFor,
  CurbsideSky3d,
  isSky3dEligible,
  mapCurbsideCloudState,
  shiftSky3dOrigin,
  SKY3D_CONFIG,
  wantsRichPaintedClouds,
  type CurbsideCloudInput,
} from '../examples/curbside-city/sky3d';
import { PLACE_IDS, type CurbsideMapId } from '../examples/curbside-city/places/index';
import { buildCloudSystem } from '../src/webgpu/sky/clouds';
import { skySunDirection } from '../src/world/timeOfDay';

const base = (over: Partial<CurbsideCloudInput> = {}): CurbsideCloudInput => ({
  mapId: 'city',
  hour: 12,
  night: 0,
  rain: 0,
  snow: 0,
  stormCloud: 0,
  mode: 'auto',
  ...over,
});

describe('Curbside Sky3D gating and weather mapping', () => {
  it('enables 3D clouds strictly on WebGPU high and ultra', () => {
    expect(isSky3dEligible(true, 'high')).toBe(true);
    expect(isSky3dEligible(true, 'ultra')).toBe(true);
    expect(isSky3dEligible(true, 'medium')).toBe(false);
    expect(isSky3dEligible(true, 'low')).toBe(false);
    expect(isSky3dEligible(true, 'phone')).toBe(false);
    expect(isSky3dEligible(false, 'high')).toBe(false);
    expect(isSky3dEligible(false, 'ultra')).toBe(false);
    expect(isSky3dEligible(false, 'phone')).toBe(false);
  });

  it('leaves WebGL 2 its sky: the richer painted clouds are only there to compare, when asked for', () => {
    expect(wantsRichPaintedClouds(false, 'high', '1')).toBe(true);
    expect(wantsRichPaintedClouds(false, 'ultra', '1')).toBe(true);
    expect(wantsRichPaintedClouds(false, 'high', null)).toBe(false);
    expect(wantsRichPaintedClouds(false, 'high', '0')).toBe(false);
    expect(wantsRichPaintedClouds(false, 'phone', '1')).toBe(false);
    expect(wantsRichPaintedClouds(false, 'phone', null)).toBe(false);
    expect(wantsRichPaintedClouds(true, 'high', '1')).toBe(false);
  });

  it('maps clear, broken, overcast, rain, storm, and snow smoothly with zero step jumps', () => {
    const clear = mapCurbsideCloudState(base({ rain: 0, stormCloud: 0 }));
    const rain = mapCurbsideCloudState(base({ rain: 0.7, mode: 'rain' }));
    const storm = mapCurbsideCloudState(base({ rain: 1.0, stormCloud: 1.0, mode: 'storm' }));
    const snow = mapCurbsideCloudState(base({ mapId: 'northridge', snow: 0.9, mode: 'snow' }));

    expect(rain.coverage).toBeGreaterThan(clear.coverage);
    expect(storm.coverage).toBeGreaterThan(rain.coverage);
    expect(storm.towering).toBeGreaterThan(0.9);
    expect(snow.type).toBeLessThan(0.25); // winter stratus/nimbostratus
    expect(snow.towering).toBeLessThan(0.2);

    // Continuity check across 0 -> 1 rain/storm sweep (no sudden jumps).
    let prev = mapCurbsideCloudState(base({ rain: 0, stormCloud: 0 }));
    for (let i = 1; i <= 100; i++) {
      const f = i / 100;
      const cur = mapCurbsideCloudState(base({ rain: f, stormCloud: f }));
      expect(Math.abs(cur.coverage - prev.coverage)).toBeLessThan(0.03);
      expect(Math.abs(cur.type - prev.type)).toBeLessThan(0.03);
      expect(Math.abs(cur.density - prev.density)).toBeLessThan(0.03);
      expect(Math.abs(cur.altitude - prev.altitude)).toBeLessThan(20);
      expect(Math.abs(cur.towering - prev.towering)).toBeLessThan(0.05);
      expect(cur.mid.coverage).toBeGreaterThan(0.01); // stays on to avoid hard cuts
      prev = cur;
    }
  });

  it('thins night clouds on aurora maps so curtains show through and covers every place', () => {
    for (const mapId of PLACE_IDS) {
      const day = mapCurbsideCloudState(base({ mapId, hour: 13, night: 0 }));
      const dusk = mapCurbsideCloudState(base({ mapId, hour: 18.5, night: 0.25 }));
      const night = mapCurbsideCloudState(base({ mapId, hour: 23, night: 1 }));
      expect(day.coverage).toBeGreaterThan(0.1);
      expect(day.coverage).toBeLessThan(0.95);
      expect(dusk.silver).toBeGreaterThanOrEqual(day.silver);
      expect(night.coverage).toBeLessThanOrEqual(day.coverage);
    }
    const nrDay = mapCurbsideCloudState(base({ mapId: 'northridge', hour: 13, night: 0 }));
    const nrNight = mapCurbsideCloudState(base({ mapId: 'northridge', hour: 23, night: 1 }));
    expect(nrNight.coverage).toBeLessThan(nrDay.coverage * 0.72);
    expect(nrNight.coverage).toBeGreaterThanOrEqual(0.20);
    expect(nrNight.mid.coverage).toBeGreaterThanOrEqual(0.12);

    // Clear noon skies stay predominantly blue (never overcast), with denser upper sampling above 28 deg.
    const palmeraNoon = mapCurbsideCloudState(base({ mapId: 'palmera', hour: 12, night: 0 }));
    const lowkeyNoon = mapCurbsideCloudState(base({ mapId: 'lowkey', hour: 12, night: 0 }));
    expect(palmeraNoon.coverage).toBeLessThanOrEqual(0.42);
    expect(lowkeyNoon.coverage).toBeLessThanOrEqual(0.42);
    expect(palmeraNoon.mid.coverage).toBeLessThanOrEqual(0.10);
    expect(SKY3D_CONFIG.warpK).toBeLessThanOrEqual(2.5);
    expect(SKY3D_CONFIG.height).toBeGreaterThanOrEqual(320);
    expect(SKY3D_CONFIG.strips).toBe(24);
    expect(SKY3D_CONFIG.balanceStrips).toBe(true);
  });

  it('turns and shifts the fair-weather heap map uniquely by town and by day', () => {
    const seen = new Set<string>();
    for (const mapId of ['city', 'sterling', 'lowkey', 'palmera', 'northridge'] as const) {
      const t0 = cloudHeapTransformFor(mapId, 0);
      const t1 = cloudHeapTransformFor(mapId, 1);
      const k0 = `${t0.offsetX}:${t0.offsetZ}:${t0.angleRad}`;
      const k1 = `${t1.offsetX}:${t1.offsetZ}:${t1.angleRad}`;
      expect(seen.has(k0)).toBe(false);
      expect(k0).not.toBe(k1);
      seen.add(k0);
    }
  });
});

/** A renderer that only writes down what it is asked to draw. */
function standIn() {
  const drawn: { frame: number; what: string; into: string }[] = [];
  /** What was only made the current world's, no row of it drawn. */
  const adopted: string[] = [];
  let target: THREE.RenderTarget | null = null;
  const state = { frame: 0 };
  const renderer = new Proxy({ autoClear: true } as Record<string, unknown>, {
    get(own, key: string) {
      if (key in own) return own[key];
      if (key === 'getRenderTarget') return () => target;
      if (key === 'setRenderTarget') return (t: THREE.RenderTarget | null) => void (target = t);
      if (key === 'render') return (o: THREE.Mesh) => void (target?.scissorTest && !target.scissor.w ? adopted.push(target.texture.name) : drawn.push({ frame: state.frame, what: (o.material as THREE.Material).name, into: target?.texture.name ?? '' }));
      if (key === 'getClearColor') return (c: THREE.Color) => c;
      if (key === 'getScissorTest') return () => false;
      return () => null;
    },
  }) as unknown as THREE.Renderer;
  return { renderer, drawn, adopted, state };
}

/** A town with the real clouds and the stand-in renderer. */
function town(renderer: THREE.Renderer, mapId: CurbsideMapId, standby = false) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 3, 0);
  const sky = {
    cloudSystem: buildCloudSystem(new THREE.Scene()), night: 0, sunDir: new THREE.Vector3(), sunColor: new THREE.Color(1, 1, 1),
    skyZenith: new THREE.Color(0.2, 0.4, 0.8), externalClouds: false, skipCloudUpdate: false,
  };
  const islandSky = { mesh: { visible: true }, on: false, setCloud3dActive(v: boolean) { this.on = v; } };
  const now = { hour: 13, rain: 0, snow: 0, mode: 'auto' as const, dt: 1 / 60 };
  const sky3d = new CurbsideSky3d(renderer, true, 'high', standby);
  const fog = new THREE.Fog(0xaabbcc), stormSky = { cloud: 0, bank: { x: 0, z: 1, much: 0 }, flash: 0 };
  const light = (): [number, number, number] => skySunDirection(now.hour);
  const lit = (): void => {
    sky.sunDir.fromArray(light());
    sky.night = THREE.MathUtils.smoothstep(-sky.sunDir.y, -0.1, 0.2);
  };
  return {
    camera, sky, islandSky, now, sky3d,
    prepare: () => (lit(), sky3d.prepare('high', camera, sky as never, islandSky as never, fog, stormSky, mapId, now.hour, now.rain, now.snow, now.mode, 1, light(), async () => {})),
    activate: () => sky3d.activate(sky as never, islandSky as never),
    frame: () => (lit(), sky3d.update({ renderer, camera, sky: sky as never, islandSky: islandSky as never, fog, stormSky, mapId, ...now, cityGlow: 1, light: light(), paused: false })),
  };
}

describe('Curbside Sky3D in play (the real clouds, a stand-in renderer)', () => {
  const STRIP = 'cached-sky-strip-march', SHADOW = 'cached-sky-ground-shadow';
  const most = (drawn: { frame: number; what: string }[], what: string, from = 1): number => {
    const by = new Map<number, number>();
    for (const d of drawn) if (d.what === what && d.frame >= from) by.set(d.frame, (by.get(d.frame) ?? 0) + 1);
    return Math.max(0, ...by.values());
  };

  it('draws one strip a frame through rain, midnight and a drive, and a few after an hour set by hand', async () => {
    const { renderer, drawn, state } = standIn();
    const city = town(renderer, 'city');
    await city.prepare();
    expect(drawn.filter((d) => d.what === STRIP)).toHaveLength(SKY3D_CONFIG.strips); // behind the loading screen
    expect(drawn.some((d) => d.what === SHADOW)).toBe(true);
    // The next picture fades in over this one: not over the ring's other one, which is still empty (a black sky).
    const { texPrevNode, texCurrNode } = (city.sky3d as unknown as { slot: Record<string, { value: THREE.Texture }> }).slot;
    city.frame();
    expect(texPrevNode.value).toBe(texCurrNode.value);
    const run = (frames: number, each: (i: number) => void): void => {
      for (let i = 0; i < frames; i++) { state.frame++; each(i); city.frame(); }
    };
    run(60, () => {});
    run(90, (i) => { city.now.rain = i / 90; });
    run(200, () => { city.camera.position.x += 1.3; });
    run(90, (i) => { city.now.rain = 1 - (i + 1) / 90; });
    expect(most(drawn, STRIP)).toBe(1);
    let from = state.frame + 1;
    city.now.hour = 23.9;
    run(60, () => {});
    expect(most(drawn, STRIP, from)).toBe(3);
    expect(city.sky3d.stats().displayed!.sunDir.y).toBeLessThan(0); // the night's clouds, a second later
    from = state.frame + 1;
    run(600, (i) => { city.now.hour = (23.9 + i / 1500) % 24; });
    expect(most(drawn, STRIP, from)).toBe(1);
    city.sky3d.dispose();
  });

  it('keeps the sky in the reflections and the shadows on the ground going in the view from above', async () => {
    const { renderer, drawn, state } = standIn();
    const city = town(renderer, 'city');
    await city.prepare();
    city.islandSky.mesh.visible = false;
    for (let i = 0; i < 400; i++) { state.frame++; city.camera.position.x += 1.5; city.frame(); }
    const strips = drawn.filter((d) => d.frame && d.what === STRIP).length;
    expect(strips).toBeGreaterThan(40);
    expect(strips).toBeLessThan(60);
    expect(most(drawn, STRIP)).toBe(1);
    const at = shadowOf(city).centre;
    expect(Math.abs(at.x - city.camera.position.x)).toBeLessThan(150);
    city.sky3d.dispose();
  });

  it('has the ground of the next town in shadows that were drawn, also when it is entered from above', async () => {
    const { renderer, drawn, adopted, state } = standIn();
    const city = town(renderer, 'city');
    await city.prepare();
    for (let i = 0; i < 30; i++) { state.frame++; city.frame(); }
    const before = drawn.length;
    const next = town(renderer, 'lowkey', true);
    await next.prepare();
    expect(drawn.length).toBe(before); // it draws nothing while the other town is played
    // But all four pictures are its own too: with the first town go those no other town has drawn into.
    expect(new Set(adopted).size).toBe(4);
    next.islandSky.mesh.visible = false;
    shiftSky3dOrigin(renderer, -300, 20);
    next.activate();
    city.sky3d.dispose(city.sky as never);
    const from = ++state.frame;
    next.frame();
    expect(next.islandSky.on).toBe(true);
    expect(next.sky3d.stats().memoryBytes).toBeGreaterThan(0);
    // The one map that is bound is the one that is drawn into.
    expect(shadowOf(next).texture.name).toBe(drawn.find((d) => d.what === SHADOW)!.into);
    for (let i = 0; i < 30; i++) { state.frame++; next.frame(); }
    expect(drawn.some((d) => d.what === SHADOW && d.frame >= from)).toBe(true);
    next.sky3d.dispose();
  });

  it('lets its memory go on a phone and with the last town, and draws again after', async () => {
    const { renderer } = standIn();
    const city = town(renderer, 'city');
    const { lightMap, skyProbes } = city.sky.cloudSystem.quality;
    await city.prepare();
    expect(city.sky3d.stats().memoryBytes).toBeGreaterThan(13e6);
    city.sky3d.deactivate(city.sky as never, city.islandSky as never);
    expect(city.sky3d.stats().memoryBytes).toBe(0);
    expect(city.islandSky.on).toBe(false);
    expect(city.sky.skipCloudUpdate).toBe(false);
    expect(city.sky.cloudSystem.quality).toMatchObject({ lightMap, skyProbes });
    await city.prepare();
    expect(city.sky3d.stats()).toMatchObject({ active: true });
    city.sky3d.dispose();
    expect(city.sky3d.stats().memoryBytes).toBe(0);
  });

  it('gives a town got ready on High its clouds also when the one being played has none', async () => {
    const { renderer, drawn } = standIn();
    const next = town(renderer, 'palmera', true);
    await next.prepare();
    expect(drawn.filter((d) => d.what === STRIP)).toHaveLength(SKY3D_CONFIG.strips);
    next.activate();
    next.frame();
    expect(next.islandSky.on).toBe(true);
    expect(next.sky3d.stats().loaded).toBe(true);
    next.sky3d.dispose();
  });
});

/** The shadow map the ground's shaders have now. */
function shadowOf(t: ReturnType<typeof town>): { texture: THREE.Texture; centre: THREE.Vector2 } {
  const { shadowTexNode, uShadowCenter } = (t.sky3d as unknown as { slot: { shadowTexNode: { value: THREE.Texture }; uShadowCenter: { value: THREE.Vector2 } } }).slot;
  return { texture: shadowTexNode.value, centre: uShadowCenter.value };
}
