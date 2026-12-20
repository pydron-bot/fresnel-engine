/** A closed vocabulary of material operations. All references are local node IDs. */
export type SurfaceNode = { id: string } & (
  | { kind: 'color'; value: string }
  | { kind: 'scalar'; value: number }
  | { kind: 'bands' | 'checker'; scale: number }
  | { kind: 'invert'; input: string }
  | { kind: 'multiply'; a: string; b: string }
  | { kind: 'mix'; a: string; b: string; mask: string }
);
export interface SurfaceGraph {
  nodes: SurfaceNode[];
  /** Multiplied with the base color, vertex color and color map. */
  color: string;
  /** Optional multiplier for roughness and its map. */
  roughness?: string;
}
export const MAX_SURFACE_NODES = 24;
export function graphType(kind: SurfaceNode['kind']) {
  return kind === 'color' || kind === 'mix' ? 'color' : 'scalar';
}

export function starterGraph(): SurfaceGraph {
  return {
    nodes: [
      { id: 'Ink', kind: 'color', value: '#162939' },
      { id: 'Gold', kind: 'color', value: '#ffb44b' },
      { id: 'Stripes', kind: 'bands', scale: 4 },
      { id: 'Paint', kind: 'mix', a: 'Ink', b: 'Gold', mask: 'Stripes' },
      { id: 'Finish', kind: 'invert', input: 'Stripes' },
    ],
    color: 'Paint',
    roughness: 'Finish',
  };
}

function fields(obj: unknown, allowed: string[]) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((key) => !allowed.includes(key))
  )
    throw Error('Unsupported shader graph field');
}

/** Validate every connection, including unused branches. Preserve authoring order and normalize keys. */
export function canonicalGraph(graph: SurfaceGraph): SurfaceGraph {
  fields(graph, ['nodes', 'color', 'roughness']);
  if (!Array.isArray(graph.nodes) || !graph.nodes.length || graph.nodes.length > MAX_SURFACE_NODES)
    throw Error('A shader graph needs 1 to ' + MAX_SURFACE_NODES + ' nodes');
  const byId = new Map<string, SurfaceNode>();
  for (const n of graph.nodes) {
    if (typeof n?.id !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/i.test(n.id) || byId.has(n.id))
      throw Error('Invalid or duplicate shader node ID');
    byId.set(n.id, n);
  }
  const seen = new Map<string, SurfaceNode>(),
    visiting = new Set<string>();
  function visit(id: string, expected: 'color' | 'scalar') {
    const n = byId.get(id);
    if (!n) throw Error('Missing shader connection for ' + expected);
    const { kind } = n;
    if (graphType(kind) !== expected) throw Error('Expected ' + expected + ' at ' + id);
    if (visiting.has(id)) throw Error('Shader cycle at ' + id);
    if (seen.has(id)) return;
    visiting.add(id);
    let node: SurfaceNode;
    switch (kind) {
      case 'color':
        if (typeof n.value !== 'string' || !/^#[0-9a-f]{6}$/i.test(n.value)) throw Error('Invalid color at ' + id);
        node = { id, kind, value: n.value.toLowerCase() };
        break;
      case 'scalar':
        if (!Number.isFinite(n.value) || n.value < 0 || n.value > 1)
          throw Error(id + ' needs a value from 0 to 1');
        node = { id, kind, value: n.value };
        break;
      case 'bands':
      case 'checker':
        if (!Number.isFinite(n.scale) || n.scale < 0.25 || n.scale > 32)
          throw Error(id + ' needs a scale from 0.25 to 32');
        node = { id, kind, scale: n.scale };
        break;
      case 'invert':
        visit(n.input, 'scalar');
        node = { id, kind, input: n.input };
        break;
      case 'multiply':
        visit(n.a, 'scalar');
        visit(n.b, 'scalar');
        node = { id, kind, a: n.a, b: n.b };
        break;
      case 'mix':
        visit(n.a, 'color');
        visit(n.b, 'color');
        visit(n.mask, 'scalar');
        node = { id, kind, a: n.a, b: n.b, mask: n.mask };
        break;
      default:
        throw Error('Unknown shader operation at ' + id);
    }
    fields(n, Object.keys(node));
    visiting.delete(id);
    seen.set(id, node);
  }
  visit(graph.color, 'color');
  if (graph.roughness !== undefined) visit(graph.roughness, 'scalar');
  for (const n of graph.nodes) visit(n.id, graphType(n.kind));
  const result: SurfaceGraph = { nodes: graph.nodes.map((n) => seen.get(n.id)!), color: graph.color };
  if (graph.roughness !== undefined) result.roughness = graph.roughness;
  return result;
}
