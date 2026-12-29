/**
 * Zero-allocation fast paths for three r186's `NodeBuilder` / `Node` traversal hot loops.
 *
 * Profiled on Curbside Phone WebGPU (`4×` CPU throttle): `getDataFromNode` (`614 ms`), `_getChildren` (`557 ms`),
 * `getChildren` (`349 ms`), and `analyze` (`379 ms`) accounted for `~1.9 s` of main-thread build time plus GC pressure,
 * purely from per-node `new Set()` / generator / `Object.values()` allocations and calling `Object.getPrototypeOf()`
 * on primitive properties.
 *
 * Preserves exact three r186 semantics (underscore ignores, circular-reference guards, `StructNode._getChildren`
 * overrides, `subBuildLayers`, `parent` `NodeCache` lookups, and `isGlobal` overrides). Zero WGSL or visual changes.
 * Install once before the first build ({@link GamePipeline.create} does).
 */
import * as THREE from 'three/webgpu';

interface NodeLike {
  isNode?: boolean;
  global?: boolean;
  parents?: boolean;
  isGlobal(builder: BuilderLike): boolean;
  _getChildren(ignores?: Set<unknown>): Array<{ property: string; index?: number | string; childNode: NodeLike }>;
  getChildren(): Iterable<NodeLike>;
  analyze(builder: BuilderLike, output?: unknown): void;
  build(builder: BuilderLike, output?: unknown): unknown;
}

interface NodeCacheLike {
  parent: NodeCacheLike | null;
  nodesData?: WeakMap<object, Record<string, Record<string, unknown>>>;
  getData(node: object): Record<string, Record<string, unknown>> | undefined;
}

interface BuilderLike {
  shaderStage: string;
  cache: NodeCacheLike;
  globalCache: NodeCacheLike;
  subBuildLayers: unknown[];
  increaseUsage(node: NodeLike): number;
  getNodeProperties(node: NodeLike): Record<string, unknown>;
  getDataFromNode(node: NodeLike, shaderStage?: string, cache?: NodeCacheLike | null): Record<string, unknown>;
}

const getProto = Object.getPrototypeOf;
const objProto = Object.prototype;
const isArray = Array.isArray;

let installed = false;

/** Install the patch (idempotent). Returns false where three's internals weren't found (nothing patched). */
export function installFastNodeBuild(): boolean {
  if (installed) return true;
  const nodeProto = (THREE as unknown as { Node?: { prototype: NodeLike } }).Node?.prototype;
  const builderProto = (THREE as unknown as { NodeBuilder?: { prototype: BuilderLike } }).NodeBuilder?.prototype;
  if (
    typeof nodeProto?._getChildren !== 'function'
    || typeof nodeProto?.getChildren !== 'function'
    || typeof nodeProto?.analyze !== 'function'
    || typeof nodeProto?.isGlobal !== 'function'
    || typeof builderProto?.getDataFromNode !== 'function'
  ) {
    console.warn('[fastNodeBuild] three internals not found: node builds run as three does');
    return false;
  }
  installed = true;

  const defaultIsGlobal = nodeProto.isGlobal;
  const origGetDataFromNode = builderProto.getDataFromNode;

  // Same child list and order as three's `_getChildren`, but avoids allocating `new Set()` when `ignores` is omitted
  // and guards `typeof object === 'object' && object !== null` before `.isNode` / `Object.getPrototypeOf()`.
  const fastGetChildren = function (this: NodeLike, ignores?: Set<unknown>) {
    const children: Array<{ property: string; index?: number | string; childNode: NodeLike }> = [];
    if (ignores !== undefined) ignores.add(this);
    const props = Object.getOwnPropertyNames(this);
    const rec = this as unknown as Record<string, unknown>;
    for (let k = 0; k < props.length; k++) {
      const property = props[k];
      if (property.charCodeAt(0) === 95 /* '_' */) continue;
      const object = rec[property];
      if (typeof object !== 'object' || object === null) continue;
      if (object === this || (ignores !== undefined && ignores.has(object))) continue;
      if (isArray(object)) {
        for (let i = 0; i < object.length; i++) {
          const child = object[i];
          if (child && typeof child === 'object' && (child as NodeLike).isNode === true) {
            children.push({ property, index: i, childNode: child as NodeLike });
          }
        }
      } else if ((object as NodeLike).isNode === true) {
        children.push({ property, childNode: object as NodeLike });
      } else if (getProto(object) === objProto) {
        const sub = object as Record<string, unknown>;
        for (const subProperty in sub) {
          if (subProperty.charCodeAt(0) === 95 /* '_' */) continue;
          const child = sub[subProperty];
          if (child && typeof child === 'object' && (child as NodeLike).isNode === true) {
            children.push({ property, index: subProperty, childNode: child as NodeLike });
          }
        }
      }
    }
    return children;
  };
  nodeProto._getChildren = fastGetChildren;

  // Return a plain array instead of a generator wrapping `_getChildren()`, avoiding generator frames and wrapper objects.
  // Respects subclass overrides of `_getChildren` (such as `StructNode._getChildren`).
  nodeProto.getChildren = function (this: NodeLike) {
    if (this._getChildren !== fastGetChildren) {
      const raw = this._getChildren();
      const out = new Array<NodeLike>(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw[i].childNode;
      return out;
    }
    const children: NodeLike[] = [];
    const props = Object.getOwnPropertyNames(this);
    const rec = this as unknown as Record<string, unknown>;
    for (let k = 0; k < props.length; k++) {
      const property = props[k];
      if (property.charCodeAt(0) === 95 /* '_' */) continue;
      const object = rec[property];
      if (typeof object !== 'object' || object === null || object === this) continue;
      if (isArray(object)) {
        for (let i = 0; i < object.length; i++) {
          const child = object[i];
          if (child && typeof child === 'object' && (child as NodeLike).isNode === true) {
            children.push(child as NodeLike);
          }
        }
      } else if ((object as NodeLike).isNode === true) {
        children.push(object as NodeLike);
      } else if (getProto(object) === objProto) {
        const sub = object as Record<string, unknown>;
        for (const subProperty in sub) {
          if (subProperty.charCodeAt(0) === 95 /* '_' */) continue;
          const child = sub[subProperty];
          if (child && typeof child === 'object' && (child as NodeLike).isNode === true) {
            children.push(child as NodeLike);
          }
        }
      }
    }
    return children;
  };

  // Avoid allocating `Object.values(nodeProperties)` on every node during `analyze`.
  nodeProto.analyze = function (this: NodeLike, builder: BuilderLike, output: unknown = null) {
    const usageCount = builder.increaseUsage(this);
    if (this.parents === true) {
      const nodeData = builder.getDataFromNode(this, 'any');
      const stages = (nodeData.stages as Record<string, unknown[]> | undefined) ?? (nodeData.stages = {});
      const list = stages[builder.shaderStage] ?? (stages[builder.shaderStage] = []);
      list.push(output);
    }
    if (usageCount === 1) {
      const nodeProperties = builder.getNodeProperties(this);
      for (const key in nodeProperties) {
        const childNode = nodeProperties[key];
        if (childNode && typeof childNode === 'object' && (childNode as NodeLike).isNode === true) {
          (childNode as NodeLike).build(builder, this);
        }
      }
    }
  };

  // One-slot cache for back-to-back `getDataFromNode` calls (`getShared` -> `build` -> `getNodeType` -> `generate`),
  // plus direct `this.global` read when `isGlobal` is not overridden.
  let lastCache: NodeCacheLike | null = null;
  let lastNode: NodeLike | null = null;
  let lastStage: string | null = null;
  let lastData: Record<string, unknown> | null = null;
  builderProto.getDataFromNode = function (
    this: BuilderLike,
    node: NodeLike,
    shaderStage: string = this.shaderStage,
    cache: NodeCacheLike | null = null,
  ) {
    const c = cache === null
      ? ((node.isGlobal === defaultIsGlobal ? Boolean(node.global) : node.isGlobal(this)) ? this.globalCache : this.cache)
      : cache;
    if (this.subBuildLayers.length === 0 && c.parent === null && c.nodesData) {
      if (c === lastCache && node === lastNode && shaderStage === lastStage) return lastData!;
      let nodeData = c.nodesData.get(node);
      if (nodeData === undefined) {
        nodeData = {};
        c.nodesData.set(node, nodeData);
      }
      let data = nodeData[shaderStage];
      if (data === undefined) {
        data = {};
        nodeData[shaderStage] = data;
      }
      lastCache = c;
      lastNode = node;
      lastStage = shaderStage;
      lastData = data;
      return data;
    }
    return origGetDataFromNode.call(this, node, shaderStage, c);
  };

  return true;
}
