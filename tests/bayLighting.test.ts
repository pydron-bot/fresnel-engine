import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { buildProbe } from '../src/webgpu/post/probe';
import { quayProbe } from '../examples/bay/quayProbe';
import { district } from '../examples/bay/district';
import { coastLighting } from '../examples/bay/coast';

// Each filtered environment is looked at on the GPU before it is used: here every one is good, a moment later.
vi.mock('../src/webgpu/core/textureCheck', () => ({ checkTexture: async () => 'good' }));

function recorder() {
  const result = new T.CubeRenderTarget(16);
  vi.spyOn(T.PMREMGenerator.prototype, 'fromCubemap').mockReturnValue(result);
  const at: number[] = [];
  const xr = { enabled: true };
  const setRenderTarget = vi.fn();
  const renderer = {
    xr,
    setRenderTarget,
    coordinateSystem: T.WebGPUCoordinateSystem,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 2,
    getActiveMipmapLevel: () => 1,
    clear() {},
    copyTextureToTexture() {},
    render(scene: T.Scene, camera: T.Camera) {
      at.push(camera.matrixWorld.elements[12]);
    },
  } as unknown as T.WebGPURenderer;
  return { renderer, xr, setRenderTarget, at };
}
afterEach(() => vi.restoreAllMocks());
/** Answers from the GPU arrive between frames. */
async function frame(draw: () => void) {
  draw();
  await new Promise((done) => setTimeout(done, 0));
}

describe('rolling environment lighting', () => {
  it('draws every face at the same point and waits for the filter before publishing', () => {
    const { renderer, at } = recorder();
    const scene = new T.Scene(),
      origin = new T.Vector3(10, 1, 2);
    const probe = buildProbe({ scene, hide: [], home: origin });
    probe.step(renderer, origin, false);
    expect(at).toEqual([]);
    probe.step(renderer, origin, true);
    expect(probe.capturing).toBe(true);
    for (let i = 0; i < 11; i++) {
      origin.x++;
      probe.step(renderer, origin, false);
    }
    expect(at).toEqual([10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 10, 0]);
    expect(scene.environment).toBeNull();
    let filterSteps = 0;
    while (probe.capturing && filterSteps < 32) {
      expect(scene.environment).toBeNull();
      probe.step(renderer, origin, false);
      filterSteps++;
    }
    expect(filterSteps).toBeGreaterThanOrEqual(1);
    expect(scene.environment).toBeTruthy();
    expect(probe.captures).toBe(1);
    expect(probe.capturing).toBe(false);
    probe.dispose();
    expect(scene.environment).toBeNull();
  });
  it('restores the renderer and scene if a face fails to render', () => {
    const { renderer, xr, setRenderTarget } = recorder();
    const sun = new T.DirectionalLight();
    const scene = new T.Scene(),
      lamp = new T.Object3D();
    scene.add(lamp, sun);
    const sky = { showSunDisc: { value: 1 }, mieCoefficient: { value: 0.08 } };
    const probe = buildProbe({ scene, sky, home: new T.Vector3(), hide: [lamp] });
    renderer.render = () => {
      throw Error('face failed');
    };
    expect(() => probe.bake(renderer, probe.home)).toThrow('face failed');
    expect(lamp.visible).toBe(true);
    expect(xr.enabled).toBe(true);
    expect(sun.shadow.autoUpdate).toBe(true);
    expect(sky.mieCoefficient.value).toBe(0.08);
    expect(sky.showSunDisc.value).toBe(1);
    expect(setRenderTarget).toHaveBeenLastCalledWith(null, 2, 1);
    expect(probe.captures).toBe(0);
    probe.dispose();
  });
  it.each([false, true])('only refreshes on meaningful motion or weather changes (phone=%s)', async (phone) => {
    const { renderer } = recorder();
    const light = coastLighting(),
      probe = quayProbe(district(), phone);
    const car = new T.Vector3(0, 1, 0);
    light.update(12, 0);
    async function run(live = true) {
      for (let i = 0; i < 28; i++) await frame(() => probe.update(renderer, car, light, live));
    }
    await run();
    expect(probe.captures).toBe(1);
    car.x = 1;
    await run();
    expect(probe.captures).toBe(phone ? 1 : 2);
    car.x = 4;
    await run();
    expect(probe.position.x).toBe(4);
    const before = probe.captures;
    light.update(12, 0.6);
    await run(false);
    expect(probe.captures).toBe(before);
    await run();
    expect(probe.captures).toBe(before + 1);
    light.update(19, 0.6);
    await run();
    expect(probe.captures).toBe(before + 2);
    probe.dispose();
  });
  it('paces phone reflections under load and resumes immediately when pressure clears', async () => {
    const { renderer } = recorder();
    const light = coastLighting(),
      probe = quayProbe(district(), true),
      car = new T.Vector3();
    light.update(12, 0);
    await frame(() => probe.update(renderer, car, light, true, 6));
    car.x = 8;
    for (let i = 0; i < 24; i++) await frame(() => probe.update(renderer, car, light, true, 6));
    expect(probe.captures).toBe(1);
    for (let i = 0; i < 24; i++) await frame(() => probe.update(renderer, car, light, true, 6));
    expect(probe.captures).toBe(2);
    car.x = 16;
    for (let i = 0; i < 24; i++) await frame(() => probe.update(renderer, car, light, true, 0));
    expect(probe.position.x).toBe(16);
    probe.dispose();
  });
  it('thickens haze around sunset and softens shafts in rain', () => {
    const light = coastLighting();
    light.update(12, 0);
    const day = light.fogMul;
    expect(light.night).toBe(0);
    light.update(18.6, 0);
    expect(light.fogMul).toBeGreaterThan(day);
    const rays = light.rays;
    light.update(18.6, 1);
    expect(light.rays).toBeLessThan(rays);
    light.update(0, 0);
    expect(light.night).toBe(1);
  });
});
