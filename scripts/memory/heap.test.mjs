import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshotReader, shortestPaths } from './heap.mjs';

function graph({ key = true, table = true, via = false, anonymous = false, self = false, shader = false } = {}) {
  const strings = [
    'root',
    'closure',
    'Context',
    'key',
    'table',
    'value',
    'tag',
    '__place',
    'sibling',
    '3 / part of key (Object @4) -> value (Object @6) pair in WeakMap (table @5)',
    'session',
    'handle',
  ];
  if (anonymous) strings[9] = '';
  if (shader) strings[9] = strings[9].replace('(Object @6', '(\nstruct Varys {\n\tp : vec4f,\n} @6');
  const nodes = [],
    edges = [];
  const row = (name, ...out) => {
    nodes.push(name + 1, name, out.length);
    for (const [type, prop, to] of out) edges.push(type, prop, to * 3);
  };
  row(0, [0, 11, 1], ...(table ? [[0, 4, 4]] : []));
  row(1, [1, 2, 2]);
  row(2, ...(key ? [[3, 8, 3]] : []), ...(via ? [[3, 10, 5]] : []));
  row(3, [1, 9, 5]);
  row(4, [2, 3, 3], [2, 5, 5], [1, 9, 5]);
  row(5, [0, 7, 6], ...(self ? [[0, 3, 3]] : []));
  row(6);
  const meta = {
    node_fields: ['id', 'name', 'edge_count'],
    edge_fields: ['type', 'name_or_index', 'to_node'],
    edge_types: [['property', 'internal', 'weak', 'context']],
  };
  const data = JSON.stringify({
    snapshot: { meta, node_count: nodes.length / 3, edge_count: edges.length / 3 },
    nodes,
    edges,
    locations: [],
    strings,
  });
  const reader = snapshotReader();
  for (const c of data) reader.push(c);
  return shortestPaths(reader.finish(), '__place');
}
test('a dead key or a dead table cannot retain a value', () => {
  assert.deepEqual(graph({ key: false }), []);
  assert.deepEqual(graph({ table: false }), []);
  assert.deepEqual(graph({ key: false, table: false }), []);
});
test('skips unnamed ephemerons even when the table survives', () => {
  assert.deepEqual(graph({ anonymous: true, key: false }), []);
  assert.deepEqual(graph({ anonymous: true, table: false }), []);
});
test('a key reachable only through the retained value cannot explain that value', () => {
  const paths = graph({ key: false, via: true, self: true });
  assert.match(paths[0], /context session/);
  assert.doesNotMatch(paths[0], /part of key/);
});
test('traverses a named ephemeron when both endpoints are reached independently', () => {
  const paths = graph();
  assert.equal(paths.length, 1);
  assert.match(paths[0], /table.*\n.*part of key/);
  assert.doesNotMatch(paths[0], /session/);
  assert.equal(graph().length, 1);
});
test('reads an ephemeron named after a whole shader', () => {
  assert.match(graph({ shader: true })[0], /part of key/);
  assert.deepEqual(graph({ shader: true, table: false }), []);
});
test('a sibling in the closure context holds references', () => {
  assert.match(graph({ table: false, via: true })[0], /Context.*\n.*context session/);
});

import { memoryRatio } from './check.mjs';
test('counts external arrays once and includes their cost in the 20% ceiling', () => {
  const cold = { usedSize: 200, backingStorageSize: 300 };
  assert.equal(memoryRatio({ ...cold, backingStorageSize: 400 }, cold), 1.2);
  assert.ok(memoryRatio({ ...cold, usedSize: 301 }, cold) > 1.2);
  assert.throws(() => memoryRatio({ usedSize: 200 }, cold));
});

import { textureBytes } from './onebyone.mjs';
test('GPU allocation counts samples and mips and shrinks only the depth of volumes', () => {
  const t = {
    format: 'rgba16float',
    dimension: '2d',
    mipLevelCount: 3,
    width: 4,
    height: 2,
    depthOrArrayLayers: 4,
    sampleCount: 1,
  };
  assert.equal(textureBytes(t), (8 + 2 + 1) * 4 * 8);
  assert.equal(textureBytes({ ...t, dimension: '3d' }), (8 * 4 + 2 * 2 + 1) * 8);
  assert.equal(
    textureBytes({ ...t, format: 'depth24plus', sampleCount: 4, mipLevelCount: 1 }),
    8 * 4 * 4 * 4,
  );
});
test('compressed textures round each mip to a whole block', () => {
  const t = {
    format: 'bc1-rgba-unorm',
    mipLevelCount: 2,
    width: 7,
    height: 5,
    depthOrArrayLayers: 1,
    sampleCount: 1,
  };
  assert.equal(textureBytes(t), (4 + 1) * 8);
  assert.equal(textureBytes({ ...t, format: 'astc-8x5-unorm-srgb' }), 2 * 16);
  assert.throws(() => textureBytes({ ...t, format: 'unrecognised' }), /Unaccounted/);
});
