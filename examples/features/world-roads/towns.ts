/**
 * The two towns, from Curbside's own map files, built by the engine's `MapCityBuilder` a few milliseconds a frame while
 * somebody drives toward them, and let go of behind. Curbside's own dress (its paving, sea, people) is not here.
 */
import * as THREE from 'three/webgpu';
import { FramePacer, inSteps } from '../../../src/index';
import { MapCityBuilder, type CityMapFile } from '../../../src/kits/urban/index';
import { type Town, type TownId } from './route';

/** Curbside's folder of maps, seen from this page (the site is built for any folder, so there is no address from the root). */
const MAPS = '../../assets/curbside/maps/';
/** What the builder puts round a town that ends at its own horizon. */
const HORIZON = ['city-bay-ring', 'city-skyline-ring', 'city-sidewalk-base', 'island-sea-plane'];

export interface Built { readonly town: Town; readonly group: THREE.Group; readonly city: MapCityBuilder; readonly around: THREE.Mesh | null; /** Not drawn yet even once. */ unseen: THREE.Object3D[] }
export interface Making { stop: boolean }

export class Towns {
  readonly there = new Map<TownId, Built>();
  private readonly making = new Map<TownId, Making>();
  readonly pacer = new FramePacer({ share: 0.3 });
  /** What was done, for the panel and the probe: ms of each piece that took long. */
  readonly longest: { what: string; ms: number }[] = [];

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera, private readonly done: (town: Town, seconds: number) => void) {}

  private note(what: string, ms: number): void {
    this.longest.push({ what, ms });
    this.longest.sort((a, b) => b.ms - a.ms);
    this.longest.length = Math.min(12, this.longest.length);
  }

  /** `now`: behind the loading screen, as fast as it goes. */
  async build(town: Town, now = false): Promise<void> {
    const mine: Making = { stop: false }, from = performance.now();
    this.making.set(town.id, mine);
    const map = (await (await fetch(`${MAPS}${town.id}.json`)).json()) as CityMapFile;
    if (mine.stop) return;
    const group = new THREE.Group();
    group.name = `town-${town.id}`;
    let t = performance.now();
    const rest = (what: string): Promise<void> | void => {
      const ms = performance.now() - t;
      if (!now) this.note(`${town.name}: ${what}`, ms);
      if (mine.stop) throw new Error('let go');
      if (now || this.pacer.hasTime) { t = performance.now(); return; }
      return this.pacer.next().then(() => { t = performance.now(); });
    };
    let city: MapCityBuilder;
    try {
      if (!now) await this.pacer.next();
      t = performance.now();
      city = await inSteps(MapCityBuilder.build(group as unknown as THREE.Scene, map, undefined, { skipSearchlights: true }), rest);
    } catch (e) {
      group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); } });
      if (mine.stop) return;
      throw e;
    }
    for (const name of HORIZON) {
      const o = city.group.getObjectByName(name) as THREE.Mesh | undefined;
      o?.removeFromParent();
      o?.geometry.dispose();
    }
    let around: THREE.Mesh | null = null;
    if (town.id === 'testlake') {
      // Its meadows go on past the map's edge.
      around = new THREE.Mesh(new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2).translate(1340, -0.35, 0), new THREE.MeshStandardNodeMaterial({ color: 0x73793c, roughness: 1 }));
      around.receiveShadow = true;
      group.add(around);
    }
    // Shaders, one thing after the other.
    const parts: THREE.Object3D[] = [];
    group.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) parts.push(o); });
    if (now) await this.renderer.compileAsync(group, this.camera, this.scene);
    else for (const o of parts) {
      if (mine.stop) break;
      await this.pacer.next();
      t = performance.now();
      const compiled = this.renderer.compileAsync(o, this.camera, this.scene);
      this.note(`${town.name}: shader of ${o.name || o.parent?.name || o.type}`, performance.now() - t);
      await compiled;
    }
    const built: Built = { town, group, city, around, unseen: now ? [] : parts };
    if (mine.stop) { this.free(built); return; }
    this.making.delete(town.id);
    // Hidden to the last piece, and shown one piece a frame while nothing of it can be seen: what a first draw uploads is spread out.
    for (const o of built.unseen) o.visible = false;
    this.scene.add(group);
    this.there.set(town.id, built);
    while (built.unseen.length && !mine.stop) {
      await this.pacer.next();
      built.unseen.pop()!.visible = true;
    }
    if (!mine.stop) this.done(town, (performance.now() - from) / 1000);
  }

  drop(town: Town): void {
    const m = this.making.get(town.id), b = this.there.get(town.id);
    if (m) m.stop = true;
    this.making.delete(town.id);
    this.there.delete(town.id);
    if (b) { const t = performance.now(); this.free(b); this.note(`${town.name}: let go`, performance.now() - t); }
  }

  private free(b: Built): void {
    b.group.removeFromParent();
    b.around?.geometry.dispose();
    (b.around?.material as THREE.Material | undefined)?.dispose();
    b.city.dispose();
  }

  /** Every town where it is, in the scene's numbers. */
  count(zero: { x: number; y: number; z: number }): void {
    for (const { town, group } of this.there.values()) group.position.set(town.x - zero.x, town.y - zero.y, town.z - zero.z);
  }
  update(time: number): void {
    for (const b of this.there.values()) if (b.group.visible) b.city.update(time, 0, 0);
  }
}
