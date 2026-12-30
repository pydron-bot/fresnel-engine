import * as T from 'three/webgpu';
import { CellStream } from '../../src/experimental/streaming';
import { surfaceKey } from '../../src/experimental/materials';
import { PropCells } from '../../src/experimental/propCells';
import { encodeScene } from '../../src/experimental/scene';
import type { SceneDocument, SceneNode, Surface } from '../../src/experimental/scene';
import { createStudioMaterial, disposeSurfaceMaterial } from './materials';
import { paintInstances, propFinish, type CopyPart } from './copyColor';
import { propParts } from './parts';

const cellSize = 6;
type Batch = { geometry: T.BufferGeometry; surface: Surface; parts: CopyPart[] };
type PropCell = { nodes: SceneNode[]; batches: Map<string, Batch> };
export class StreamedProps {
  readonly index: PropCells;
  private readonly revision: string;
  private readonly stream: CellStream<PropCell>;
  private readonly materials = new Map<
    string,
    { material: ReturnType<typeof createStudioMaterial>; users: number }
  >();
  private readonly active = new Map<string, SceneNode[]>();
  private readonly undo: string[] = [];
  private cx = NaN;
  private cz = NaN;
  private idle = false;
  constructor(
    doc: SceneDocument,
    private readonly scene: T.Scene,
  ) {
    // Local change marker for authored scene JSON. GLB payloads are never streamed props.
    let hash = 2166136261;
    const source = encodeScene(doc);
    for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
    this.revision = source.length + '-' + (hash >>> 0).toString(16);
    this.index = new PropCells(doc, cellSize);
    this.stream = new CellStream<PropCell>(
      {
        has: (key) => this.index.has(key),
        load: async (key, signal) => {
          // The local catalog is already in memory. Defer grouping to the next microtask.
          await Promise.resolve();
          signal.throwIfAborted();
          const nodes = this.index.members(key);
          const batches = new Map<string, Batch>();
          for (const n of nodes) {
            const transform = new T.Matrix4().compose(
              new T.Vector3(...n.position),
              new T.Quaternion(...n.rotation),
              new T.Vector3(...n.scale),
            );
            for (const part of propParts(n)) {
              const { surface, color } = propFinish(n, part.surface);
              const k = JSON.stringify([part.geometry.uuid, surfaceKey(surface)]);
              if (!batches.has(k)) batches.set(k, { geometry: part.geometry, surface, parts: [] });
              batches.get(k)!.parts.push({ matrix: transform.clone().multiply(part.local), color });
            }
          }
          return { nodes, batches };
        },
        mount: (key, cell) => this.mount(key, cell),
        release: (cell) => cell.batches.clear(),
        onError: (id, e) => console.error('Prop cell failed', id, e),
      },
      { size: cellSize, radius: 2, budget: 2, concurrency: 4, retryTicks: 60 },
    );
  }
  private mount(key: string, cell: PropCell) {
    const group = new T.Group();
    group.name = 'Props ' + key;
    const cleanup: Array<() => void> = [];
    const unmount = () => {
      group.removeFromParent();
      for (const fn of cleanup) fn();
      this.active.delete(key);
    };
    try {
      for (const [id, batch] of cell.batches) {
        let shared = this.materials.get(id);
        if (!shared) {
          shared = { material: createStudioMaterial(batch.surface), users: 0 };
          this.materials.set(id, shared);
        }
        shared.users++;
        const ref = shared;
        cleanup.push(() => {
          if (--ref.users === 0) {
            disposeSurfaceMaterial(ref.material);
            this.materials.delete(id);
          }
        });
        const mesh = new T.InstancedMesh(batch.geometry, shared.material, batch.parts.length);
        cleanup.push(() => mesh.dispose());
        paintInstances(mesh, batch.parts);
        group.add(mesh);
      }
      this.scene.add(group);
      this.active.set(key, cell.nodes);
      return unmount;
    } catch (e) {
      unmount();
      throw e;
    }
  }
  tick(x: number, z: number) {
    const cx = Math.floor(x / cellSize),
      cz = Math.floor(z / cellSize);
    if (this.idle && this.cx === cx && this.cz === cz) return;
    this.cx = cx;
    this.cz = cz;
    this.stream.tick(x, z);
    const s = this.stream.stats;
    this.idle = !s.pending && !s.failed && !s.inFlight && !s.retiring;
  }
  get stats() {
    let visible = 0;
    for (const nodes of this.active.values()) visible += nodes.length;
    return { ...this.stream.stats, visible, total: this.index.count, materials: this.materials.size };
  }
  hideNearest(x: number, z: number) {
    let nearest: SceneNode | undefined,
      distance = 4;
    for (const nodes of this.active.values())
      for (const n of nodes) {
        const d = Math.hypot(n.position[0] - x, n.position[2] - z);
        if (d < distance) {
          nearest = n;
          distance = d;
        }
      }
    if (!nearest) return false;
    this.undo.push(nearest.id);
    this.stream.invalidate(this.index.setHidden(nearest.id, true));
    this.idle = false;
    return true;
  }
  restoreLast() {
    const id = this.undo.pop();
    if (id !== undefined) {
      this.stream.invalidate(this.index.setHidden(id, false));
      this.idle = false;
    }
    return id !== undefined;
  }
  checkpoint() {
    return this.index.checkpoint(this.revision);
  }
  restoreCheckpoint(text: string) {
    const changed = this.index.applyCheckpoint(text, this.revision);
    for (const key of changed) this.stream.invalidate(key);
    this.undo.length = 0;
    for (const id of this.index.snapshot()) this.undo.push(id);
    this.idle = false;
  }
  dispose() {
    this.stream.dispose();
  }
}
