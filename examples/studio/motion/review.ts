import './model.css';
import type { GameProject, ModelSetup } from 'fresnel-engine/experimental';
import { buildModel, MemoryBuildCache } from '../../../src/experimental/imports';
import { ModelCatalog } from '../../../tools/editor/models';
import { button, make, sheet, size } from '../project/sheet';
import { reviewModel } from './models';

async function picture(label: string, data: ArrayBuffer | undefined, setup?: ModelSetup) {
  const figure = make('figure');
  figure.append(make('figcaption', label));
  if (!data || !setup) {
    figure.append(make('small', 'Missing file'));
    return figure;
  }
  const result = await buildModel(data, setup, { cache: new MemoryBuildCache() });
  const models = new ModelCatalog();
  try {
    await models.add(label, { name: setup.file, data: result.glb });
    const image = make('img');
    image.src = models.thumbnail(label);
    image.alt = label + ' · ' + setup.file;
    const count = Object.values(setup.parts).filter((p) => !p.gone).length;
    figure.append(image, make('small', count + ' parts · ' + size(data.byteLength)));
    for (const issue of result.issues) figure.append(make('small', issue, 'warning'));
  } finally {
    models.dispose();
  }
  return figure;
}

export async function replaceModel(p: GameProject, id: string, file: File) {
  if (!/\.glb$/i.test(file.name)) throw Error('Drop one GLB file on a model.');
  const bytes = await file.arrayBuffer();
  const review = await reviewModel(p, id, file.name, bytes);
  if (review.same) return;
  const answers: Record<string, string | null> = Object.create(null);
  const before = await picture('Current', review.old, review.before);
  const ok = await sheet<boolean>('Replace model', file.name, (box, done) => {
    box.classList.add('reviewModel');
    const pair = make('div', '', 'modelPair'),
      changes = make('div'),
      question = make('div'),
      status = make('p');
    status.setAttribute('role', 'status');
    const go = button('Replace model', () => done(true), '', 'primary');
    const back = button('Previous choice', () => {
      delete answers[Object.keys(answers).at(-1)!];
      void display();
    });
    pair.append(before, make('figure'));
    box.append(pair, status, question, back, changes, go);
    async function display() {
      go.disabled = true;
      back.hidden = true;
      question.replaceChildren();
      changes.replaceChildren();
      status.textContent = 'Checking the new file…';
      try {
        const { plan, setup } = review.review(answers);
        pair.lastChild!.replaceWith(await picture('Replacement', bytes, setup));
        const count = Object.entries(setup.parts).filter(([k, p]) => !p.gone && review.before?.parts[k]).length;
        const lines: string[] = [];
        for (const part of plan?.parts ?? []) {
          lines.push(
            (part.was ? part.was + ' → ' : '') +
              part.name +
              ' · ' +
              part.what +
              (part.by ? ' · matched by ' + part.by : ''),
          );
        }
        for (const m of plan?.materials ?? [])
          lines.push('Material · ' + (m.was ? m.was + ' → ' : '') + m.name + ' · ' + m.what);
        for (const c of plan?.carried ?? [])
          lines.unshift(
            c.name +
              ' · ' +
              c.setting.replace('points.', '') +
              ' · ' +
              (c.why === 'guess'
                ? 'Estimated position. Check this spot.'
                : c.why === 'scale'
                  ? 'Scaled with part'
                  : 'Same spot, new origin'),
          );
        const settings = Object.entries(setup.set.parts);
        for (const [key, s] of settings)
          lines.push(
            setup.parts[key].name +
              ' · ' +
              (setup.parts[key].gone ? 'Waiting for part' : 'Kept') +
              ' · ' +
              [s.pivot && 'pivot', s.damage && 'damage ' + s.damage, ...Object.keys(s.points ?? {}), s.collision]
                .filter(Boolean)
                .join(', '),
          );
        for (const key of Object.keys(setup.set.materials))
          lines.push(
            setup.materials[key].name +
              ' · ' +
              (setup.materials[key].gone ? 'Waiting for material' : 'Kept material settings'),
          );
        const pending = plan?.questions ?? [];
        status.textContent =
          count +
          ' matched · ' +
          (plan?.carried.filter((c) => c.why === 'guess').length ?? 0) +
          ' estimated · ' +
          pending.length +
          ' unresolved';
        const coords = (s: ModelSetup) => {
          const out = make('div');
          for (const [id, part] of Object.entries(s.set.parts)) {
            const print = (label: string, at: number[]) =>
              out.append(
                make('small', s.parts[id].name + ' · ' + label),
                make('code', at.map((v) => Number(v.toFixed(4))).join(', ')),
              );
            if (part.pivot) print('pivot', part.pivot);
            for (const [name, point] of Object.entries(part.points ?? {})) print(name, point.at);
          }
          return out;
        };
        if (review.before && plan?.carried.length) {
          const positions = make('div', '', 'modelPair');
          positions.append(coords(review.before), coords(setup));
          changes.append(make('strong', 'Local positions (m)'), positions);
        }
        if (lines.length) {
          const list = make('ul');
          for (const line of lines) list.append(make('li', line));
          if (lines.length > 16) {
            const details = make('details');
            details.append(make('summary', 'All changes (' + lines.length + ')'), list);
            changes.append(details);
          } else changes.append(list);
        } else changes.append(make('p', 'No changes to part names or settings.'));
        back.hidden = !Object.keys(answers).length;
        const q = pending[0];
        if (q) {
          const label = make('label', 'Which part replaces ' + q.path + '?');
          const select = make('select');
          select.append(
            new Option('Choose a part', ''),
            ...q.candidates.map((s, i) => new Option(s, String(i))),
            new Option('Keep settings for later', 'wait'),
          );
          label.append(select);
          select.onchange = () => {
            if (select.value) {
              answers[q.id] = select.value === 'wait' ? null : q.candidates[Number(select.value)];
              void display();
            }
          };
          question.append(label);
          select.focus();
        } else go.disabled = false;
      } catch (e) {
        status.textContent = (e as Error).message;
      }
    }
    void display();
  });
  if (ok) await review.apply(answers);
}
