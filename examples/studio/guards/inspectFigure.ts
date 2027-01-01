import { parseProjectRef, projectRef } from '../../../src/experimental/projectManifest';
import { extractGlbMetadata } from '../../../src/experimental/assetMetadata';
import type { GameProject } from '../../../src/experimental/projectStore';
import type { ModelCatalog } from '../../../tools/editor/models';
import { prepareModel, setups } from '../motion/models';
import { choice, numberField } from '../shell/fields';
import { make } from '../project/sheet';
import { playable, suggestFigure, type GuardFigure } from './figure';

export async function fromProject(project: GameProject, model: string) {
  if (!model) return;
  const files = await setups(project.contents(), () => {});
  const bytes = await project.asset(parseProjectRef(model)!.id);
  const glb = await prepareModel(bytes, files.get(model));
  return suggestFigure(model, extractGlbMetadata(glb).animations);
}

export function figureFields(panel: HTMLElement, p: GameProject, models: ModelCatalog, figure: GuardFigure | undefined,
                            choose: (ref: string) => void, change: (next: GuardFigure) => void) {
  const list: [string, string][] = [['', 'Built-in uniform']];
  for (const [id, asset] of Object.entries(p.manifest.assets))
    if (asset.kind === 'model') list.push([projectRef('model', id), asset.name]);
  if (figure && !list.some(([id]) => id === figure.model)) list.push([figure.model, 'Missing model']);
  panel.append(choice('Guard figure', list, figure?.model ?? '', choose));
  if (!figure) {
    if (list.length === 1) panel.append(make('small', 'Import a GLB with a stand and a walk in Assets to use your own figure.'));
    return;
  }
  const clips = models.clips(figure.model);
  const options: [string, string][] = [];
  clips.forEach((c, i) => { if (playable(c)) options.push([String(i), c.name || 'Clip ' + (i + 1)]); });
  if (options.length < 2) {
    panel.append(make('small', 'Choose another model with two animations or switch back to the built-in uniform.'));
    return;
  }
  for (const key of ['stand', 'walk'] as const) {
    const other = key === 'walk' ? 'stand' : 'walk';
    const index = figure[key];
    panel.append(choice(key === 'walk' ? 'Walk clip' : 'Stand clip', options, String(index), value => {
      const next = Number(value);
      change({ ...figure, [key]: next, [other]: next === figure[other] ? index : figure[other] });
    }));
  }
  panel.append(
    make('small', 'Check both clips. Choosing the other clip swaps them.'),
    numberField('Height (m)', figure.height, height => change({ ...figure, height }), .01, 1.5, 2.1),
    numberField('Meters per loop', figure.stride ?? 0, stride => {
      const next = { ...figure };
      if (!stride) delete next.stride;
      else next.stride = Math.max(.2, stride);
      change(next);
    }, .01, 0, 6),
    make('small', 'Use 0 to measure the walk from the feet. If the feet slip, enter the distance covered by one walk cycle.'),
  );
}
