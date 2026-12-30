import { Object3D, type Camera, type WebGPURenderer } from 'three/webgpu';
import { playEffects } from '../effects/fire';
import { block } from '../shell/document';
import { boot } from './boot';
import { scenery, type TownScene } from '../townScenery';
import type { ModelTown } from '../townModels';
const { level, controls } = await boot('curbside');
const attach = await scenery(level.map as ModelTown);
// The stock front door pauses a coarse pointer in portrait. The project player
// supports both layouts, including the narrow embedded preview.
const { RotateOverlay } = await import('../../curbside-city/ui/rotateOverlay');
const check = RotateOverlay.prototype.check;
RotateOverlay.prototype.check = function () {
  check.call(this, { coarse: matchMedia('(pointer: coarse)').matches, portrait: false });
};
await import('../../curbside-city/main');
const live = () =>
  (
    window as unknown as {
      curbsideDemo?: TownScene & {
        camera: Camera;
        pipeline: { renderer: WebGPURenderer };
        carPosition: { x: number; z: number };
      };
    }
  ).curbsideDemo;
controls(() => live()?.carPosition);
if ((level.map as ModelTown).townModels?.length || level.effects?.length) {
  const wait = setInterval(() => {
    const game = live();
    if (game) {
      clearInterval(wait);
      attach(game);
      if (level.effects?.length) {
        const anchors = new Map<string, Object3D>();
        const items = level.effects.map(({ x, z, effect }) => {
          const y = game.lift?.at(x, z) ?? 0;
          const anchor = new Object3D();
          anchor.position.set(x, y, z);
          const item = block(effect.name, [x, y, z], [1, 1, 1], '#ffffff');
          item.effect = effect;
          anchors.set(item.id, anchor);
          return item;
        });
        const fx = playEffects(game.scene, items, (id) => anchors.get(id), console.warn);
        let frame = 0,
          last = performance.now();
        const tick = (now: number) => {
          const count = fx.update(
            game.pipeline.renderer,
            game.camera,
            Math.min(0.05, (now - last) / 1000),
            game.carPosition,
          );
          document.body.dataset.gameEffects = String(count);
          last = now;
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        window.addEventListener(
          'pagehide',
          () => {
            cancelAnimationFrame(frame);
            fx.dispose();
          },
          { once: true },
        );
      }
    }
  }, 100);
}
