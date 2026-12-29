import { forget } from './worldView';
import { onLand } from '../../examples/bay/district';
import { roadConditions } from '../../src/experimental/roadConditions';
import { StreamedProps } from './streamedProps';
import * as T from 'three/webgpu';
import { SceneRuntime } from '../../src/experimental/runtime';
import { flatPatch, groundAt } from '../../src/experimental/landscape';
import type { SceneDocument } from '../../src/experimental/scene';
import { CopyGroups } from './copyGroups';
import { releaseObject } from './parts';
import type { ModelCatalog } from './models';
import { Ground } from './ground';

/** Build a separate render graph and ECS. Library geometry, textures and materials are shared read-only. */
export class PlaySession {
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(65, 1, 0.04, 500);
  readonly sim: SceneRuntime;
  private ground: Ground;
  private instances: Map<string, T.Object3D>;
  private disposeInput = new AbortController();
  private pinned: LiveObjects;
  readonly props?: StreamedProps;
  constructor(
    doc: SceneDocument,
    models: ModelCatalog,
    canvas: HTMLCanvasElement,
    streamProps = false,
    rain = 0,
    bay = false,
  ) {
    this.sim = new SceneRuntime(doc, {
      captureContacts: true,
      onRule: (id, action) => {
        const mesh = this.instances.get(id) as T.Mesh<T.BoxGeometry, T.MeshStandardMaterial>;
        for (const material of new Set(Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
          if (action.do === 'open') material.visible = false;
          else if (action.do === 'glow') material.emissive.set(action.color);
          else material.color.set(action.color);
        }
      },
      walkable: bay ? onLand : undefined,
    });
    this.scene.background = new T.Color(0x9fc2dc);
    this.ground = new Ground(this.scene);
    this.ground.sync(doc.terrain ?? flatPatch());
    if (bay && !doc.terrain) this.ground.terrain.mesh.visible = false;
    const conditions = roadConditions({ tick: 0, seed: 0, rain, wetness: rain });
    const sun = new T.DirectionalLight(0xffffff, 3 * conditions.sun);
    this.scene.background.lerp(new T.Color(0x445562), rain);
    if (rain > 0) this.scene.fog = new T.FogExp2(this.scene.background, rain * 0.045);
    sun.position.set(4, 7, 3);
    this.scene.add(sun, new T.HemisphereLight(0xeaf3ff, 0x8392a6, 1.6 * conditions.fill));
    if (streamProps) {
      const props = (this.props = new StreamedProps(doc, this.scene));
      const player = this.sim.player;
      this.sim.world.addSystem({
        name: 'prop streaming',
        fixedUpdate: () => props.tick(player.x, player.z),
        dispose: () => props.dispose(),
      });
      props.tick(player.x, player.z);
    }
    const pinned = this.props ? doc.nodes.filter((n) => !this.props!.index.owns(n.id)) : doc.nodes;
    this.pinned = new LiveObjects(pinned, models, this.scene);
    this.instances = this.pinned.instances;
    const fixed = new Set<T.Object3D>();
    for (const n of pinned)
      if (n.collider || n.light) {
        let root = this.instances.get(n.id)!;
        while (root.parent && root.parent !== this.scene) root = root.parent;
        fixed.add(root);
      }
    const drops = pinned.flatMap((n) => {
      const obj = this.instances.get(n.id)!;
      if (!n.falling || n.parent !== null || fixed.has(obj)) return [];
      const bounds = new T.Box3().setFromObject(obj);
      if (bounds.isEmpty()) return [];
      const center = bounds.getCenter(new T.Vector3());
      const dist = Math.max(0, bounds.min.y - groundAt(doc.terrain, center.x, center.z));
      const hit = this.sim.collision.raycast3D(center.x, bounds.min.y, center.z, 0, -1, 0, dist);
      return [{ obj, vy: 0, floor: obj.position.y - (hit?.dist ?? dist) }];
    });
    this.sim.world.addSystem({
      name: 'animation and gravity',
      fixedUpdate: (dt) => {
        for (const mixer of this.pinned.mixers) mixer.update(dt);
        for (const b of drops) {
          b.vy -= 9.81 * dt;
          b.obj.position.y = Math.max(b.floor, b.obj.position.y + dt * b.vy);
          if (b.obj.position.y === b.floor) b.vy = 0;
        }
      },
    });
    const opts = { signal: this.disposeInput.signal };
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        if (this.props && !e.repeat && !this.sim.paused) {
          if (e.code === 'KeyH') this.props.hideNearest(this.sim.player.x, this.sim.player.z);
          if (e.code === 'KeyU') this.props.restoreLast();
        }
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          e.preventDefault();
          this.sim.keys.add(e.code);
        }
      },
      opts,
    );
    window.addEventListener('keyup', (e) => this.sim.keys.delete(e.code), opts);
    window.addEventListener('blur', () => this.sim.keys.clear(), opts);
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (this.sim.paused || !(e.buttons & 1)) return;
        const p = this.sim.player;
        p.yaw -= e.movementX * 0.005;
        p.pitch = T.MathUtils.clamp(p.pitch - e.movementY * 0.005, -1.45, 1.45);
      },
      opts,
    );
    this.cameraPose();
  }
  object(id: string) {
    return this.instances.get(id);
  }
  cameraPose() {
    const p = this.sim.player;
    this.camera.position.set(p.x, p.y + 1.6, p.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
  }
  dispose() {
    this.disposeInput.abort();
    this.sim.dispose();
    this.pinned.dispose();
    this.ground.dispose();
    this.scene.clear();
  }
}

/** A hierarchy that stays mounted while cells stream past, such as the player's car. */
export class LiveObjects {
  readonly copies: CopyGroups;
  readonly instances = new Map<string, T.Object3D>();
  readonly mixers: T.AnimationMixer[] = [];
  constructor(
    pinned: SceneDocument['nodes'],
    models: ModelCatalog,
    private scene: T.Scene,
  ) {
    this.copies = new CopyGroups(this.scene, models, pinned);
    for (const n of pinned) {
      const obj = this.copies.make(n);
      if (obj.userData.handle) obj.userData.handle.visible = false;
      obj.position.fromArray(n.position);
      obj.quaternion.fromArray(n.rotation);
      obj.scale.fromArray(n.scale);
      this.instances.set(n.id, obj);
      if (n.model) {
        const clip = models.clips(n.model)[0];
        if (clip) {
          const mixer = new T.AnimationMixer(obj.children[0]);
          mixer.clipAction(clip).play();
          this.mixers.push(mixer);
        }
      }
    }
    for (const n of pinned)
      (n.parent === null ? this.scene : this.instances.get(n.parent)!).add(this.instances.get(n.id)!);
    this.copies.mount();
    this.scene.updateMatrixWorld();
  }
  dispose() {
    this.copies.dispose();
    for (const m of this.mixers) {
      m.stopAllAction();
      m.uncacheRoot(m.getRoot());
    }
    for (const o of this.instances.values()) o.removeFromParent();
    for (const o of this.instances.values()) {
      releaseObject(o);
      forget(o);
    }
  }
}
