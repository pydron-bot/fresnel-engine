// A city snapshot can exceed V8's limit on a single JS string. Decode numeric
// sections in blocks as they arrive from CDP, retaining no second copy.
export function snapshotReader() {
  let header,
    nodes,
    edges,
    tail = '',
    n = 0,
    state = 'header';
  function push(chunk) {
    tail += chunk;
    if (state === 'header') {
      const i = tail.search(/"nodes"\s*:\s*\[/);
      if (i < 0) return;
      header = JSON.parse(tail.slice(0, i).trimEnd().slice(0, -1) + '}').snapshot;
      const { meta, node_count, edge_count } = header;
      // Node IDs may exceed uint32. Edge values are offsets and string indices.
      nodes = new Float64Array(node_count * meta.node_fields.length);
      edges = new Uint32Array(edge_count * meta.edge_fields.length);
      tail = tail.slice(tail.indexOf('[', i) + 1);
      state = 'nodes';
    }
    while (state === 'nodes' || state === 'edges') {
      const end = tail.indexOf(']');
      if (end < 0 && tail.length < 524288) return;
      const stop = end < 0 ? tail.lastIndexOf(',') : end;
      const array = state === 'nodes' ? nodes : edges;
      const nums = JSON.parse('[' + tail.slice(0, stop) + ']');
      array.set(nums, n);
      n += nums.length;
      tail = tail.slice(stop + 1);
      if (end < 0) return;
      if (n !== array.length) throw Error('Incomplete snapshot ' + state);
      n = 0;
      state = state === 'nodes' ? 'between' : 'trace';
    }
    if (state === 'between') {
      const i = tail.indexOf('[');
      if (i < 0) return;
      tail = tail.slice(i + 1);
      state = 'edges';
      push('');
    }
    if (state === 'trace') {
      const i = tail.indexOf('"strings"');
      if (i < 0) {
        tail = tail.slice(-10);
        return;
      }
      state = 'strings';
      tail = tail.slice(i);
    }
  }
  return {
    push,
    finish() {
      if (state !== 'strings') throw Error('Incomplete heap snapshot');
      const strings = JSON.parse('{' + tail).strings;
      tail = '';
      return { nodes, edges, strings, snapshot: header };
    },
  };
}

// V8 emits a synthetic internal edge from the WeakMap's table and another
// from its key. Neither alone keeps a value alive. Ordinary context slots
// are strong edges, including slots read only by a sibling closure.
// (A name may be a whole shader with line breaks.)
const pair = /part of key \(.*?@(\d+)\) -> value .*?pair in WeakMap \(table @(\d+)\)/s;
export function shortestPaths({ snapshot: { meta }, nodes, edges, strings }, marker) {
  const nf = meta.node_fields,
    ef = meta.edge_fields,
    ns = nf.length,
    es = ef.length;
  const nn = nf.indexOf('name'),
    id = nf.indexOf('id'),
    count = nf.indexOf('edge_count');
  const et = ef.indexOf('type'),
    en = ef.indexOf('name_or_index'),
    to = ef.indexOf('to_node');
  const types = meta.edge_types[et],
    weak = types.indexOf('weak'),
    internal = types.indexOf('internal');
  const prop = types.indexOf('property');
  const total = nodes.length / ns,
    offsets = new Uint32Array(total + 1);
  const wanted = strings.indexOf(marker),
    targets = [];
  for (let v = 0; v < total; v++) {
    offsets[v + 1] = offsets[v] + nodes[v * ns + count] * es;
    for (let e = offsets[v]; e < offsets[v + 1]; e += es) {
      if (edges[e + et] === prop && edges[e + en] === wanted) targets.push(v);
    }
  }
  if (!targets.length) return [];
  const queue = new Uint32Array(total),
    via = new Int32Array(total),
    parent = new Int32Array(total);
  const live = new Set(),
    deferred = new Map();
  function walk() {
    let size = 0;
    parent.fill(-1);
    function add(v, from, e) {
      if (parent[v] !== -1) return;
      parent[v] = from;
      via[v] = e;
      queue[size++] = v;
    }
    add(0, 0, -1);
    for (let head = 0; head < size; head++) {
      const v = queue[head],
        source = nodes[v * ns + id];
      live.add(source);
      for (const [w, p, edge] of deferred.get(source) ?? []) add(w, p, edge);
      deferred.delete(source);
      for (let e = offsets[v]; e < offsets[v + 1]; e += es) {
        if (edges[e + et] === weak) continue;
        const w = edges[e + to] / ns;
        if (parent[w] !== -1) continue;
        if (edges[e + et] === internal) {
          const text = strings[edges[e + en]];
          // Recent Chromium snapshots also emit anonymous synthetic
          // ephemeron edges. With no key or table they cannot prove liveness.
          if (!text) continue;
          if (text.includes('part of key')) {
            // (Named by neither key nor table, it proves as little.)
            if (/^part of key -> value pair in ephemeron table$/.test(text.replace(/^\d+ \/ /, ''))) continue;
            const match = pair.exec(text);
            if (!match) throw Error('Unknown WeakMap edge ' + text);
            const other = source === Number(match[1]) ? Number(match[2]) : Number(match[1]);
            if (!live.has(other)) {
              if (!deferred.has(other)) deferred.set(other, []);
              deferred.get(other).push([w, v, e]);
              continue;
            }
          }
        }
        add(w, v, e);
      }
    }
  }
  // Preserve the first discovery tree. Once the value itself has kept a
  // key alive, replaying the walk would offer a circular shortcut via that key.
  walk();
  const at = new Map();
  for (let v = 0; v < total; v++) at.set(nodes[v * ns + id], v);
  function describe(v, seen = new Set()) {
    const path = [],
      keys = [];
    for (; v !== 0; v = parent[v]) {
      const e = via[v],
        kind = types[edges[e + et]],
        raw = edges[e + en];
      const key = kind === 'element' || kind === 'hidden' ? raw : strings[raw];
      path.push(kind + ' ' + key + ' → ' + strings[nodes[v * ns + nn]] + ' @' + nodes[v * ns + id]);
      const match = kind === 'internal' && pair.exec(key);
      if (match) keys.push(Number(match[1]));
    }
    path.reverse();
    // What holds the key of a WeakMap is the thing to mend: its table is often a module's own.
    for (const key of keys) {
      if (seen.has(key) || !at.has(key)) continue;
      seen.add(key);
      path.push('the key @' + key + ' is held by', ...describe(at.get(key), seen).map((line) => '  ' + line));
    }
    return path;
  }
  return targets.filter((v) => parent[v] !== -1).map((v) => describe(v).join('\n    '));
}
