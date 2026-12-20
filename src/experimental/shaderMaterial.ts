import * as T from 'three/webgpu';
import { floor, fract, materialColor, materialRoughness, mix, mod, step, uniform, uv } from 'three/tsl';
import { canonicalGraph, type SurfaceGraph } from './shaderGraph';

interface Bindings {
  wiring: string;
  rgb: Map<string, T.Color>;
  numbers: Map<string, { value: number }>;
}
const bindings = new WeakMap<T.MeshStandardNodeMaterial, Bindings>();
function wiring(graph: SurfaceGraph) {
  return JSON.stringify(graph, (key, value) => (key === 'scale' || key === 'value' ? undefined : value));
}

/** Preview parameter changes in place. A structural edit returns false without touching the material. */
export function previewSurfaceGraphValues(material: T.MeshStandardNodeMaterial, graph: SurfaceGraph) {
  const active = bindings.get(material);
  if (!active) return false;
  const valid = canonicalGraph(graph);
  if (active.wiring !== wiring(valid)) return false;
  for (const node of valid.nodes) {
    if (node.kind === 'color') active.rgb.get(node.id)?.set(node.value);
    else if ('scale' in node || node.kind === 'scalar') {
      const input = active.numbers.get(node.id);
      if (input) input.value = 'scale' in node ? node.scale : node.value;
    }
  }
  return true;
}

/** Install the graph on a standard node material. Keep the underlying maps, tint and roughness editable. */
export function applySurfaceGraph(material: T.MeshStandardNodeMaterial, graph: SurfaceGraph) {
  const valid = canonicalGraph(graph);
  const params: Bindings = { wiring: wiring(valid), rgb: new Map(), numbers: new Map() };
  function parameter(id: string, initial: number) {
    const node = uniform(initial);
    params.numbers.set(id, node);
    return node;
  }
  const byId = new Map(valid.nodes.map((n) => [n.id, n]));
  const colors = new Map<string, T.Node<'vec3'>>();
  const scalars = new Map<string, T.Node<'float'>>();
  function scalar(id: string): T.Node<'float'> {
    const cached = scalars.get(id);
    if (cached) return cached;
    const n = byId.get(id)!;
    let value: T.Node<'float'>;
    switch (n.kind) {
      case 'scalar':
        value = parameter(id, n.value);
        break;
      case 'bands':
        value = step(0.5, fract(uv().x.add(uv().y).mul(parameter(id, n.scale))));
        break;
      case 'checker': {
        const grid = floor(uv().mul(parameter(id, n.scale)));
        value = mod(grid.x.add(grid.y), 2);
        break;
      }
      case 'invert':
        value = scalar(n.input).oneMinus();
        break;
      case 'multiply':
        value = scalar(n.a).mul(scalar(n.b));
        break;
      default:
        throw Error('Expected scalar');
    }
    scalars.set(id, value);
    return value;
  }
  function rgb(id: string): T.Node<'vec3'> {
    const cached = colors.get(id);
    if (cached) return cached;
    const n = byId.get(id)!;
    let value: T.Node<'vec3'>;
    switch (n.kind) {
      case 'color': {
        const color = new T.Color(n.value);
        params.rgb.set(id, color);
        value = uniform(color).rgb;
        break;
      }
      case 'mix':
        value = mix(rgb(n.a), rgb(n.b), scalar(n.mask));
        break;
      default:
        throw Error('Expected color');
    }
    colors.set(id, value);
    return value;
  }
  material.colorNode = materialColor.rgb.mul(rgb(valid.color));
  material.roughnessNode = valid.roughness ? materialRoughness.mul(scalar(valid.roughness)) : null;
  bindings.set(material, params);
  material.needsUpdate = true;
  return material;
}
