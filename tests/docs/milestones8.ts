import { createBalanceTrial } from 'fresnel-engine/characters';
import {
  box,
  exportPrefab,
  instantiatePrefab,
  highlandHeight,
  surfaceTile,
  StormFrontController,
  createBayWeatherState,
} from 'fresnel-engine/experimental';
import { GamePipeline } from 'fresnel-engine/webgpu';
import type { PerspectiveCamera, Scene } from 'three/webgpu';

export function trialScene() {
  const panel = box('Gate');
  panel.rule = { trigger: { when: 'near', meters: 2 }, action: { do: 'open' } };
  const project = { scene: { version: 1 as const, nodes: [panel] }, models: new Map() };
  const prefab = exportPrefab(project, panel.id);
  const copy = instantiatePrefab(project, prefab, [4, 0, 0]);
  const front = new StormFrontController(createBayWeatherState({ hour: 17, rain: 0.2 }));
  const weather = front.advance(45);
  const trial = createBalanceTrial('planted');
  for (let i = 0; i < 180; i++) trial.update(1 / 60);
  return {
    gate: copy.rootId,
    weather,
    height: highlandHeight(-554, 508),
    tile: surfaceTile('granite', 128),
    report: trial.report(),
  };
}
export function mobileView(scene: Scene, camera: PerspectiveCamera) {
  return GamePipeline.create(scene, camera, {
    tier: 'phone',
    maxPixelRatioByTier: { phone: 1.2 },
    governor: { enabled: true, targetMs: 18, lowWatermark: 0.96, minScale: 0.52 },
  });
}
