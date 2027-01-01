import * as T from 'three/webgpu';
import { createEffectRuntime } from '../../../src/experimental/effects/gpuRunner';
import type { CollisionWorld } from '../../../src/physics/collision';
import { Trigger, fitEffects, readRule } from './rules';
import { estimateEffectCost, type EffectFile, type EffectTier } from '../../../src/experimental/effects/format';
import type { Item } from '../shell/document';
import { SeededRandom } from '../../../src/core/random';
import { readFire, template } from './model';

const tier = (): EffectTier => (matchMedia('(pointer:coarse)').matches ? 'phone' : 'high');
/** Use the same CPU simulation in the designer and Play. It reads the live curves
 * every step. Rendering uses the shared instanced particle material on either backend. */
function fire(scene: T.Scene, file: EffectFile, quality = tier()) {
  const live = structuredClone(file);
  const runner = createEffectRuntime(live, { tier: quality, mode: 'cpu' });
  const flame = new T.PointLight(0xff9e53, 0, 4);
  scene.add(runner.group);
  if (file.emitters.some((e) => e.enabled && e.light)) scene.add(flame);
  return {
    runner,
    apply(next: EffectFile) {
      for (const [i, e] of next.emitters.entries())
        Object.assign(live.emitters[i], { size: e.size, color: e.color, behaviors: e.behaviors });
    },
    step(renderer: T.WebGPURenderer, dt: number, at: T.Vector3) {
      runner.setOrigin(at.x, at.y, at.z);
      runner.update(renderer, dt);
      const cue = runner.lights[0];
      if (cue) {
        flame.position.set(cue.x, cue.y, cue.z);
        flame.color.setRGB(cue.r, cue.g, cue.b);
        flame.intensity = Math.min(8, cue.intensity);
        flame.distance = cue.range;
      }
    },
    dispose() {
      scene.remove(runner.group, flame);
      runner.group.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      flame.dispose();
      runner.dispose();
    },
  };
}

export function playEffects(
  scene: T.Scene,
  items: Item[],
  find: (id: string) => T.Object3D | undefined,
  warn: (s: string) => void,
) {
  const active = new Map<string, ReturnType<typeof fire>>();
  const at = new T.Vector3(),
    eye = new T.Vector3();
  const quality = tier();
  const valid = items.flatMap((n) => {
    try {
      const file = readFire(n.effect);
      return [
        { id: n.id, file, trigger: new Trigger(readRule(n.effectRule)), cost: estimateEffectCost(file, quality) },
      ];
    } catch {
      warn('Check the effect and its start rule on ' + (n.name ?? n.id) + '.');
      return [];
    }
  });
  const impacts = valid.filter((n) => n.trigger.rule?.when === 'hit');
  let warned = false;
  const visible = (o: T.Object3D | null): boolean => !o || (o.visible && visible(o.parent));
  return {
    hit(ray: T.Raycaster) {
      if (!impacts.length) return;
      // A particle quad must never intercept a second tap or hide a solid target.
      const groups = new Set<T.Object3D>(Array.from(active.values(), (e) => e.runner.group));
      const roots = scene.children.filter((o) => !groups.has(o));
      const front = ray.intersectObjects(roots, true).find((h) => h.object instanceof T.Mesh && visible(h.object));
      for (let o: T.Object3D | null = front?.object ?? null; o; o = o.parent) {
        const target = impacts.find((n) => find(n.id) === o);
        if (target) {
          target.trigger.hit();
          break;
        }
      }
    },
    update(
      renderer: T.WebGPURenderer,
      camera: T.Camera,
      dt: number,
      player: { x: number; z: number },
      world?: CollisionWorld,
      radius = 0.28,
    ) {
      camera.getWorldPosition(eye);
      // Include tangency after resolveCircle has pushed the walker clear.
      const contacts = impacts.length ? world?.queryRadius(player.x, player.z, radius + 0.001) : undefined;
      const candidates = valid
        .flatMap((n) => {
          const obj = find(n.id);
          if (!obj || !visible(obj)) {
            n.trigger.reset();
            return [];
          }
          obj.getWorldPosition(at);
          const d2 = (at.x - player.x) ** 2 + (at.z - player.z) ** 2;
          const state = n.trigger.step(dt, d2, contacts?.some((c) => c.id === n.id) ?? false);
          if (state === 'stop') return [];
          return [{ ...n, obj, d: at.distanceToSquared(eye), state }];
        })
        .sort((a, b) => a.d - b.d);
      const nearest = fitEffects(candidates, quality);
      if (!warned && nearest.length < candidates.length) {
        warn('Showing nearby effects within this device’s particle and draw limits.');
        warned = true;
      }
      for (const [id, e] of active)
        if (!nearest.some((n) => n.id === id && n.state !== 'restart')) {
          e.dispose();
          active.delete(id);
        }
      for (const { obj, id, file } of nearest) {
        let e = active.get(id);
        if (!e) {
          e = fire(scene, file, quality);
          active.set(id, e);
        }
        obj.localToWorld(at.set(0, 0.5, 0));
        e.step(renderer, dt, at);
      }
      return active.size;
    },
    dispose() {
      for (const e of active.values()) e.dispose();
      active.clear();
    },
  };
}

export async function preview(canvas: HTMLCanvasElement, file: EffectFile) {
  const renderer = new T.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
  });
  try {
    await renderer.init();
  } catch (e) {
    renderer.dispose();
    throw e;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(42, 1, 0.04, 45);
  const base = new T.Vector3(0, 0.08, 0);
  let fx = fire(scene, file);
  const pit = new T.Group();
  const rock = new T.DodecahedronGeometry(0.148),
    stone = new T.MeshStandardMaterial({ color: 0x6f797c });
  for (let i = 0; i < 15; i++) {
    const a = (i * Math.PI * 2) / 15;
    const o = new T.Mesh(rock, stone);
    o.position.set(0.62 * Math.cos(a), 0.056, 0.62 * Math.sin(a));
    o.rotation.set(i, a, i * 0.41);
    o.scale.y = 0.77 + 0.17 * Math.sin(i);
    pit.add(o);
  }
  const bark = new T.MeshStandardMaterial({ color: 0x482f20 }),
    log = new T.CylinderGeometry(0.063, 0.086, 0.89, 10);
  for (let i = 0; i < 5; i++) {
    const o = new T.Mesh(log, bark);
    o.rotation.order = 'YXZ';
    o.rotation.set(1.35, i * 2.5, 0);
    o.position.y = 0.095 + i * 0.029;
    pit.add(o);
  }
  const ground = new T.Mesh(new T.PlaneGeometry(30, 30), new T.MeshStandardMaterial({ color: 0x293a46 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const moon = new T.DirectionalLight(0x9cbdf6, 1.75);
  moon.position.set(-3, 6, -2);
  const sky = new T.HemisphereLight(0xbad1ff, 0x455060, 0.83);
  const rng = new SeededRandom(871);
  const drops: number[] = [];
  for (let i = 0; i < 560; i++) {
    const x = rng.range(-6, 6),
      y = rng.range(0, 10),
      z = rng.range(-6, 4);
    drops.push(x, y, z, x - 0.035, y + 0.19, z);
  }
  const lines = new T.BufferGeometry();
  lines.setAttribute('position', new T.Float32BufferAttribute(drops, 3));
  const rain = new T.LineSegments(
    lines,
    new T.LineBasicMaterial({ color: 0xbce3ff, transparent: true, opacity: 0.43, depthWrite: false }),
  );
  const ledge = new T.Mesh(new T.BoxGeometry(2.45, 2.72, 1), stone);
  ledge.position.set(0, 1.36, -0.94);
  scene.add(pit, ledge, sky, moon, rain);
  let condition = 'night';
  function conditions(next: 'day' | 'night' | 'rain') {
    condition = next;
    const day = next === 'day',
      wet = next === 'rain';
    rain.visible = wet;
    const haze = day ? 0xadd8ed : wet ? 0x516e80 : 0x0c141e;
    scene.background = new T.Color(haze);
    scene.fog = new T.FogExp2(haze, wet ? 0.128 : 0.075);
    ground.material.roughness = wet ? 0.23 : 0.92;
    ground.material.color.set(day ? 0x758574 : wet ? 0x324754 : 0x293a46);
    sky.intensity = day ? 2.45 : wet ? 1.6 : 0.83;
    moon.color.set(day ? 0xffe4b5 : 0x9cbdf6);
    moon.intensity = day ? 3 : wet ? 0.62 : 1.75;
    moon.position.set(-3, 6, day ? 3 : -2);
  }
  conditions('night');
  function start() {
    pit.visible = file.id === 'campfire';
    ledge.visible = file.id === 'waterfall_mist';
    const warm = file.emitters[0].bursts ? 6 : file.id === 'falling_leaves' ? 34 : 18;
    for (let i = 0; i < warm; i++) fx.step(renderer, 0.05, base);
  }
  start();
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0,
    last = performance.now(),
    width = 0,
    height = 0;
  const loop = (now: number) => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w && h) {
      if (w !== width || h !== height) {
        width = w;
        height = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const wide = file.id === 'drone_word' || file.id === 'fireworks';
        const center = pit.visible ? 0.82 : wide ? 2.25 : 1.48;
        const distance = pit.visible ? 2.9 : wide ? 7.3 : 5.4;
        camera.position.set(0.3, center + 0.6, Math.max(distance, (wide ? 7.5 : distance * 0.84) / camera.aspect));
        camera.lookAt(0, center, 0);
      }
      if (!paused) {
        rain.position.y = -((now * 0.007) % 5);
        fx.step(renderer, (now - last) / 1000, base);
      }
      renderer.render(scene, camera);
      canvas.dataset.ready = 'true';
      canvas.dataset.preset = file.id;
      canvas.dataset.sky = condition;
    }
    last = now;
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return {
    conditions,
    get paused() { return paused; },
    set paused(value: boolean) { paused = value; },
    apply(next: EffectFile) {
      if (template(next) === template(file)) return fx.apply(next);
      fx.dispose();
      file = next;
      fx = fire(scene, file);
      width = 0;
      start();
    },
    get particles() {
      return fx.runner.totalParticles;
    },
    get draws() {
      return fx.runner.drawCalls;
    },
    dispose() {
      cancelAnimationFrame(frame);
      fx.dispose();
      for (const r of [
        rock,
        stone,
        log,
        bark,
        ledge.geometry,
        lines,
        rain.material,
        ground.geometry,
        ground.material,
      ])
        r.dispose();
      renderer.dispose();
    },
  };
}
