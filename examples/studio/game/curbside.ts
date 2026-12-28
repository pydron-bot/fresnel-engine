import { boot } from './boot';
import { scenery, type TownScene } from '../townScenery';
import type { ModelTown } from '../townModels';
const { level, controls } = await boot('curbside');
const attach = await scenery(level.map as ModelTown);
await import('../../curbside-city/main');
const live = () =>
  (window as unknown as { curbsideDemo?: TownScene & { carPosition: { x: number; z: number } } }).curbsideDemo;
controls(() => live()?.carPosition);
if ((level.map as ModelTown).townModels?.length) {
  const wait = setInterval(() => {
    const game = live();
    if (game) {
      clearInterval(wait);
      attach(game);
    }
  }, 100);
}
