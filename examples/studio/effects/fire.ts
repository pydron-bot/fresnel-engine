import * as T from 'three/webgpu';
import { createEffectRuntime } from '../../../src/experimental/effects/gpuRunner';
import { EFFECT_TIER_BUDGETS, type EffectFile } from '../../../src/experimental/effects/format';
import type { Item } from '../shell/document';
import { readFire } from './model';

const tier = () => (matchMedia('(pointer:coarse)').matches ? 'phone' : 'high');
/** Use the same CPU simulation in the designer and Play. It reads the live curves
 * every step. Rendering uses the shared instanced particle material on either backend. */
function fire(scene: T.Scene, file: EffectFile) {
  const live = structuredClone(file);
  const runner = createEffectRuntime(live, { tier: tier(), mode: 'cpu' });
  const flame = new T.PointLight(0xff9e53, 0, 4);
  scene.add(runner.group, flame);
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
  const valid: { id: string; file: EffectFile }[] = [];
  for (const n of items) {
    try {
      valid.push({ id: n.id, file: readFire(n.effect) });
    } catch {
      warn('Cannot play the effect on ' + (n.name ?? n.id) + '. Open it in Effects designer.');
    }
  }
  const budget = EFFECT_TIER_BUDGETS[tier()];
  const limit = Math.floor(budget.maxDraws / 4);
  if (valid.length > limit)
    warn('Playing the nearest ' + limit + ' campfire' + (limit === 1 ? '' : 's') + ' within the effects budget.');
  return {
    update(renderer: T.WebGPURenderer, camera: T.Camera, dt: number) {
      camera.getWorldPosition(eye);
      const nearest = valid
        .flatMap((n) => {
          const obj = find(n.id);
          if (!obj || !obj.visible) return [];
          return [{ ...n, obj, d: obj.getWorldPosition(at).distanceToSquared(eye) }];
        })
        .sort((a, b) => a.d - b.d)
        .slice(0, limit);
      for (const [id, e] of active)
        if (!nearest.some((n) => n.id === id)) {
          e.dispose();
          active.delete(id);
        }
      for (const { obj, id, file } of nearest) {
        let e = active.get(id);
        if (!e) {
          e = fire(scene, file);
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
  scene.background = new T.Color(0x0c141e);
  scene.fog = new T.FogExp2(0x0c141e, 0.16);
  const base = new T.Vector3(0, 0.08, 0);
  const fx = fire(scene, file);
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
  pit.add(ground);
  const moon = new T.DirectionalLight(0x9cbdf6, 1.75);
  moon.position.set(-3, 6, -2);
  scene.add(pit, new T.HemisphereLight(0xbad1ff, 0x455060, 0.83), moon);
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
        camera.position.set(0.3, 1.29, Math.max(2.6, 2.35 / camera.aspect));
        camera.lookAt(0, 0.82, 0);
      }
      fx.step(renderer, (now - last) / 1000, base);
      renderer.render(scene, camera);
      canvas.dataset.ready = 'true';
    }
    last = now;
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return {
    apply: fx.apply,
    particles: fx.runner.totalParticles,
    draws: fx.runner.drawCalls,
    dispose() {
      cancelAnimationFrame(frame);
      fx.dispose();
      for (const r of [rock, stone, log, bark, ground.geometry, ground.material]) r.dispose();
      renderer.dispose();
    },
  };
}
