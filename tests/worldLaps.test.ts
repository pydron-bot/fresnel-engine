import { readFileSync } from 'node:fs';
import * as T from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { box, type SceneNode } from '../src/experimental/scene';
import { assetId, encodeAsset } from '../src/experimental/worldAssets';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import {
  MemoryWorldStore,
  createWorld,
  emptyTile,
  loadAsset,
  loadTile,
  openWorld,
  tileSize,
  type StudioTile,
} from '../src/experimental/worldTiles';
import { ModelCatalog } from '../tools/editor/models';
import { ModelResidency } from '../tools/editor/worldModels';
import { WorldView } from '../tools/editor/worldView';

/**
 * What three's renderer keeps for what it has drawn: a geometry, a material and a texture each until its own
 * `dispose`, and a render object per mesh until the mesh or its material is disposed.
 */
class Ledger {
  readonly geometries = new Set<object>();
  readonly materials = new Set<object>();
  readonly textures = new Set<object>();
  readonly renderObjects = new Set<object>();
  private readonly meshes = new Map<T.Material, Set<object>>();
  draw(root: T.Object3D) {
    const keep = (set: Set<object>, thing: { addEventListener(type: 'dispose', fn: () => void): void }, gone?: () => void) => {
      if (set.has(thing)) return;
      set.add(thing);
      const drop = () => {
        (thing as unknown as T.EventDispatcher<{ dispose: object }>).removeEventListener('dispose', drop);
        set.delete(thing);
        gone?.();
      };
      thing.addEventListener('dispose', drop);
    };
    root.traverseVisible((o) => {
      if (!(o instanceof T.Mesh)) return;
      keep(this.geometries, o.geometry);
      for (const material of [o.material].flat() as T.Material[]) {
        keep(this.materials, material, () => {
          for (const mesh of this.meshes.get(material) ?? []) this.renderObjects.delete(mesh);
          this.meshes.delete(material);
        });
        if (!this.meshes.has(material)) this.meshes.set(material, new Set());
        this.meshes.get(material)!.add(o);
        for (const value of Object.values(material)) if (value instanceof T.Texture) keep(this.textures, value);
      }
      keep(this.renderObjects, o as unknown as T.EventDispatcher<{ dispose: object }>);
    });
  }
  get counts() {
    return {
      geometries: this.geometries.size,
      materials: this.materials.size,
      textures: this.textures.size,
      renderObjects: this.renderObjects.size,
    };
  }
}

/** The sample model carries no pictures: give each loaded copy one of its own, as a painted model would have. */
class PaintedCatalog extends ModelCatalog {
  override async add(...args: Parameters<ModelCatalog['add']>) {
    const added = await super.add(...args);
    const paint = new T.DataTexture(new Uint8Array(4), 1, 1);
    this.instance(args[0]).traverse((o) => {
      if (o instanceof T.Mesh) (o.material as T.MeshStandardMaterial).map = paint;
    });
    return added;
  }
}

/** The windmill, with one node renamed so that every column of the world has a model of its own. */
function windmill(i: number) {
  const bytes = new Uint8Array(readFileSync('examples/public/studio-samples/trail-windmill.glb'));
  const json = new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true)));
  bytes[20 + json.indexOf('"Base"') + 1] = 97 + i;
  return bytes.buffer as ArrayBuffer;
}

async function walkingWorld(columns: number) {
  const models = await Promise.all(
    Array.from({ length: columns }, async (_, i) => {
      const data = windmill(i);
      return { entry: { id: await assetId(data), name: `mill-${i}.glb`, bytes: data.byteLength }, data: encodeAsset(data) };
    }),
  );
  const tiles: StudioTile[] = [];
  for (let x = 0; x < columns; x++)
    for (let z = -1; z <= 1; z++) {
      const tile = emptyTile(x, z);
      const at = (id: string, dx: number, dz: number, extra: Partial<SceneNode>) =>
        tile.nodes.push(Object.assign(box(`${id}-${x}_${z}`), { position: [x * tileSize + dx, 0, z * tileSize + dz] }, extra));
      const collider = { size: [1, 2, 1] as [number, number, number], offset: [0, 1, 0] as [number, number, number] };
      at('mill', 6, 12, { model: models[x].entry.id, collider });
      at('pine', -8, 10, { prop: 'pine', collider });
      at('wall', 9, -12, { collider });
      tiles.push(tile);
    }
  const store = new MemoryWorldStore();
  await createWorld(store, 'Laps', tiles, [0, 0], models);
  return { store, doc: (await openWorld(store))!.doc };
}

describe('crossing world tiles', () => {
  it('returns to the same geometries, textures, bodies and models at home after every lap', async () => {
    const columns = 7;
    const { store, doc } = await walkingWorld(columns);
    const catalog = new PaintedCatalog();
    const residency = new ModelResidency(catalog, async (id) => ({ name: id, data: await loadAsset(store, doc, id) }));
    const view = new WorldView(catalog, { residency, user: 'play', animate: true });
    const sim = new WorldRuntime(doc.manifest, async (key) => (await loadTile(store, doc, key))!, {
      onMount: (tile) => view.show(tile),
      onUnmount: (tile) => view.hide(`${tile.x},${tile.z}`),
    });
    const ledger = new Ledger();
    const turn = () => new Promise((r) => setTimeout(r, 0));
    const settle = async () => {
      for (let i = 0; i < 40; i++) {
        sim.step();
        await turn();
        await residency.settled();
      }
      ledger.draw(view.root);
    };
    /** Bodies the player could bump into, counted over the whole world. */
    const bodies = () => {
      const found = new Set<string>();
      for (let x = 0; x < columns; x++)
        for (let z = -1; z <= 1; z++)
          for (const id of ['mill', 'pine', 'wall']) if (sim.collision.get(`${id}-${x}_${z}`)) found.add(`${id}-${x}_${z}`);
      return found.size;
    };
    const count = () => ({
      ...ledger.counts,
      bodies: bodies(),
      tiles: sim.resident.size,
      shown: view.size,
      models: catalog.size,
      mixers: view.mixers.length,
      standIns: view.standIns(),
    });
    await sim.whenReady();
    await settle();
    expect(count()).toMatchObject({ standIns: 0, tiles: 6, bodies: 18, models: 2, textures: 2 });

    const released: number[] = [];
    let home: ReturnType<typeof count> | undefined;
    let far = home;
    for (let lap = 0; lap < 7; lap++) {
      for (const goal of [(columns - 1) * tileSize, 0]) {
        while (sim.player.x !== goal) {
          // Fast enough that some laps leave a tile again while its models are still loading.
          const step = Math.min(Math.abs(goal - sim.player.x), lap % 2 ? 9 : 3);
          const next = sim.player.x + Math.sign(goal - sim.player.x) * step;
          sim.teleport(next, 0);
          sim.step();
          await turn();
          view.update(1 / 60);
          ledger.draw(view.root);
        }
        if (goal) {
          await settle();
          far = count();
        }
      }
      await settle();
      // The first lap sets the mark: coming home from the east, one more column is still kept than at the start.
      home ??= count();
      expect(home).toMatchObject({ standIns: 0, tiles: 9, bodies: 27, models: 3, textures: 3 });
      expect(count(), `lap ${lap + 1}`).toEqual(home);
      released.push(sim.stats.released);
    }
    // It did go somewhere: other tiles and models were in memory at the far end, and each lap let them go.
    expect(far).toMatchObject({ standIns: 0, tiles: 9, bodies: 27, models: 3 });
    for (let i = 1; i < released.length; i++) expect(released[i] - released[i - 1]).toBeGreaterThan(columns);
    expect(residency.stats.releases).toBeGreaterThan(columns);
    expect(residency.stats.failures).toBe(0);

    sim.dispose();
    view.dispose();
    await turn();
    // What stays belongs to the module, not to a world: the cube, the pine's two parts and the stand-in for a model
    // that is still loading; the terrain's material and the stand-in's.
    expect(count()).toEqual({
      ...{ geometries: 4, materials: 2, textures: 0, renderObjects: 0, bodies: 0, tiles: 0, shown: 0 },
      ...{ models: 0, mixers: 0, standIns: 0 },
    });
    residency.dispose();
  }, 60_000);
});
