import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
// @ts-expect-error three has no types for its inside.
import Info from '../node_modules/three/src/renderers/common/Info.js';
import { installGpuLeakWorkarounds } from '../src/webgpu/core/gpuLeaks';

it("three's statistics count what two worlds share without holding the scene that made it", () => {
  const info = new Info(), scene = new THREE.Scene(), shared = { name: 'shared' };
  installGpuLeakWorkarounds({ info });
  installGpuLeakWorkarounds({ info });
  info.beginRender(scene, new THREE.PerspectiveCamera(), null, 0, 0);
  info._createResource(shared, 'programs', 100);
  // The call itself is still known while it runs.
  expect(info.currentCall.scene).toBe(scene);
  info.finishRender();
  expect([...info.resources]).toEqual([{ type: 'programs', name: 'shared', size: 100, creator: null }]);
  expect(info.memory.programs).toBe(1);
  info._destroyResource(shared);
  expect(info.resources.size).toBe(0);
  expect(info.memory.total).toBe(0);
});
