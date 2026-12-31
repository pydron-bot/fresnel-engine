import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshotReader, shortestPaths } from './heap.mjs';

function graph({ key = true, table = true, via = false } = {}) {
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
  row(5, [0, 7, 6]);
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
test('replays breadth first after both WeakMap endpoints were reached', () => {
  const paths = graph({ via: true });
  assert.equal(paths.length, 1);
  assert.match(paths[0], /table.*\n.*part of key/);
  assert.doesNotMatch(paths[0], /session/);
  assert.equal(graph().length, 1);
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
