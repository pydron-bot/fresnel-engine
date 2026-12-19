import { test, expect } from 'vitest';
import { SceneHistory, box } from '../src/experimental/scene';
import { ScopeCapture } from '../src/experimental/capture';

test('export markers follow undo and divergent edits while conflicting presets fail atomically', () => {
  const history = new SceneHistory({
    version: 1,
    nodes: ['a', 'b'].map((id) => ({ ...box(id), preset: 'Stone' })),
  });
  expect(() => history.edit((d) => (d.nodes[1].surface.roughness = 0))).toThrow('Inconsistent preset');
  expect(history.dirty).toBe(false);
  history.edit((d) => d.nodes.forEach((n) => (n.surface.roughness = 0)));
  history.markExported();
  history.undo();
  expect(history.dirty).toBe(true);
  history.redo();
  expect(history.dirty).toBe(false);
  history.edit((d) => {
    delete d.nodes[0].preset;
    d.nodes[0].surface.roughness = 1;
  });
  expect(history.read().nodes[1].surface.roughness).toBe(0);
  expect(history.dirty).toBe(true);
});
test('scope traces keep the injected stall in order across wrap without exposing ring storage', () => {
  const capture = new ScopeCapture('update', 4);
  for (const t of [5, 2, 3, 90, 4, 1]) capture.record(t);
  expect(capture.trace()).toEqual([3, 90, 4, 1]);
  capture.trace().fill(0);
  expect(capture.report().p99).toBe(90);
});
