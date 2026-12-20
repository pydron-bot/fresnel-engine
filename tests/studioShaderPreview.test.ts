import { expect, test, vi } from 'vitest';
import * as T from 'three/webgpu';
import { box } from '../src/experimental/scene';
import { starterGraph } from '../src/experimental/shaderGraph';
import { textureCacheStats } from '../tools/editor/materials';
import { checkShaderPreview } from '../tools/editor/shaderPreview';

const surface = { ...box('Candidate').surface, shader: starterGraph(), map: { pattern: 'noise' as const } };
function fixture() {
  const prior = vi.fn();
  const pipeline = {};
  const result = { pipeline: {} as object | undefined, error: false };
  const gl = { LINK_STATUS: 35714, getProgramParameter: vi.fn(() => true) };
  const renderer = {
    debug: { onNodeBuilderCreated: prior },
    backend: {
      get: vi.fn((key: object) => {
        expect(key).toBe(pipeline);
        return result;
      }),
      gl,
    },
    async compileAsync(mesh: T.Mesh) {
      expect(mesh.parent).toBeNull();
      expect(mesh.frustumCulled).toBe(false);
      this.debug.onNodeBuilderCreated({}, { object: new T.Mesh(), pipeline: {} });
      this.debug.onNodeBuilderCreated({}, { object: mesh, pipeline });
    },
  };
  const geometry = new T.BoxGeometry();
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera();
  const check = () =>
    checkShaderPreview(renderer as unknown as T.WebGPURenderer, scene, camera, geometry, surface);
  return { renderer, prior, check, result, geometry, gl };
}

test('Studio checks only its own detached pipeline and frees temporary map references', async () => {
  const { renderer, prior, check, geometry, gl } = fixture();
  const dispose = vi.spyOn(geometry, 'dispose');
  const before = textureCacheStats();
  await check();
  expect(prior).toHaveBeenCalledTimes(2);
  expect(gl.getProgramParameter).toHaveBeenCalledOnce();
  expect(renderer.debug.onNodeBuilderCreated).toBe(prior);
  expect(textureCacheStats()).toEqual(before);
  expect(dispose).not.toHaveBeenCalled();
});

test('resolved WebGPU failure, GL link rejection and compiler exceptions reject before Apply', async () => {
  const { renderer, prior, check, result, gl } = fixture();
  const before = textureCacheStats();
  result.error = true;
  await expect(check()).rejects.toThrow(/GPU rejected/);
  result.error = false;
  result.pipeline = undefined;
  await expect(check()).rejects.toThrow(/GPU rejected/);
  result.pipeline = {};
  gl.getProgramParameter.mockReturnValue(false);
  await expect(check()).rejects.toThrow(/WebGL rejected/);
  renderer.compileAsync = async () => {
    throw Error('device error');
  };
  await expect(check()).rejects.toThrow('device error');
  expect(renderer.debug.onNodeBuilderCreated).toBe(prior);
  expect(textureCacheStats()).toEqual(before);
});

test('fallback builds and missing diagnostics fail closed', async () => {
  const { renderer, prior, check } = fixture();
  renderer.compileAsync = async (mesh) => {
    const renderObject = { object: mesh, pipeline: {} };
    renderer.debug.onNodeBuilderCreated({}, renderObject);
    renderer.debug.onNodeBuilderCreated({}, renderObject);
  };
  await expect(check()).rejects.toThrow(/failed to compile/);
  renderer.compileAsync = async () => {};
  await expect(check()).rejects.toThrow(/could not be verified/);
  expect(renderer.debug.onNodeBuilderCreated).toBe(prior);
});

test('concurrent checks cannot take over an active check or clobber a later observer', async () => {
  const { renderer, check } = fixture();
  const active = check();
  const replacement = vi.fn();
  renderer.debug.onNodeBuilderCreated = replacement;
  await expect(check()).rejects.toThrow(/already running/);
  await active;
  expect(renderer.debug.onNodeBuilderCreated).toBe(replacement);
});
