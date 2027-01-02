/** Shaders compiled ahead of a drawing (`src/webgpu/core/compileAhead.ts`): what is drawn once isn't used up by it. */
import { describe, expect, it } from 'vitest';
import { rtt, vec4 } from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { compileAhead } from '../src/webgpu/core/compileAhead';

/** A renderer as far as `compileAhead` reaches into it, whose one object draws these pictures for itself first. */
function rendererWith(...updateBeforeNodes: unknown[]) {
  const ticked: unknown[] = [];
  const nothing = () => {};
  const ro = { getNodeBuilderState: () => ({ updateBeforeNodes }) };
  const r = {
    _currentRenderContext: {},
    _objects: { get: () => ro },
    _nodes: {
      // As three's nodes do it: one that is due is ticked off and drawn.
      updateBefore: () => {
        for (const n of updateBeforeNodes as { autoUpdate: boolean; textureNeedsUpdate: boolean }[]) {
          if (!n.textureNeedsUpdate && !n.autoUpdate) continue;
          n.textureNeedsUpdate = false;
          ticked.push(n);
        }
      },
      updateForRender: nothing, updateAfter: nothing,
    },
    _geometries: { updateForRender: nothing }, _bindings: { updateForRender: nothing }, _pipelines: { getForRender: nothing },
    _renderObjectDirect: nothing as (...a: unknown[]) => void,
  };
  return { renderer: r as unknown as THREE.WebGPURenderer, draw: () => r._renderObjectDirect({ geometry: {} }), ticked };
}

describe('compiling ahead', () => {
  it('leaves a picture that is drawn once to be drawn (the clouds of the sky, for its light)', async () => {
    const once = rtt(vec4(1), 8, 8, { autoUpdate: false });
    const { renderer, draw, ticked } = rendererWith(once);
    await compileAhead(renderer, draw);
    expect(ticked).toEqual([once]);
    expect(once.textureNeedsUpdate).toBe(true);
  });

  it("doesn't ask again for one that had been drawn, nor for one that is drawn every time", async () => {
    const drawn = rtt(vec4(1), 8, 8, { autoUpdate: false });
    drawn.textureNeedsUpdate = false;
    const always = rtt(vec4(1), 8, 8);
    const { renderer, draw } = rendererWith(drawn, always);
    await compileAhead(renderer, draw);
    expect(drawn.textureNeedsUpdate).toBe(false);
    expect(always.textureNeedsUpdate).toBe(false);
  });
});
