import { Color } from 'three';
import {
  firstImport,
  projectRef,
  setMaterial,
  setPart,
  type GameProject,
  type ModelSetup,
} from 'fresnel-engine/experimental';
import { button, make, sheet } from '../project/sheet';
import { choice, numberField, textField } from '../shell/fields';
import { setups, prepareModel } from './models';

import './model.css';

type Point = [number, number, number];

/** Keep model settings in the project's own setup, including fields this small editor does not expose. */
export async function editSetup(p: GameProject, id: string) {
  const m = p.manifest.assets[id],
    ref = projectRef('model', id);
  if (!m) throw Error('Repair the model first.');
  const file = (await setups(p.contents())).get(ref);
  const bytes = await p.asset(id);
  let data: ModelSetup =
    file?.setup ?? firstImport(bytes, ref, m.name.endsWith('.glb') ? m.name : m.name + '.glb');
  const parts = Object.entries(data.parts).filter(([, a]) => !a.gone);
  if (!parts.length) throw Error('There are no parts to edit.');
  const materials = Object.entries(data.materials).filter(([, a]) => !a.gone);
  let part = parts.find(([id]) => data.set.parts[id]?.points?.seat)?.[0] ?? parts[0][0],
    mat = materials[0]?.[0];
  const accepted = await sheet<boolean>(
    'Parts and points',
    m.name + ' · Coordinates in metres from each part’s origin.',
    (box, done) => {
      const fields = make('div', '', 'setupFields'),
        issue = make('p', '', 'warning');
      issue.setAttribute('role', 'alert');
      const save = button(
        'Save setup',
        async () => {
          save.disabled = true;
          try {
            await prepareModel(bytes, { id: file?.id ?? '', hash: file?.hash ?? '', setup: data });
            done(true);
          } catch (e) {
            issue.textContent = String(e);
            save.disabled = false;
          }
        },
        '',
        'primary',
      );
      box.append(fields, issue, save);
      function draw() {
        const values = data.set.parts[part] ?? {};
        const change = (update: Parameters<typeof setPart>[2]) => {
          try {
            data = setPart(data, part, update);
            issue.textContent = '';
          } catch (e) {
            issue.textContent = String(e);
            draw();
          }
        };
        fields.replaceChildren(
          choice(
            'Part',
            parts.map(([k, v]) => [k, v.path]),
            part,
            (k) => {
              part = k;
              draw();
            },
          ),
        );
        const coords = (name: string, point: Point, update: (p: Point) => void) => {
          const vector = make('div', '', 'pointVector');
          const next: Point = [...point];
          for (const [i, key] of ['X', 'Y', 'Z'].entries())
            vector.append(
              numberField(
                name + ' ' + key,
                point[i],
                (v) => {
                  next[i] = v;
                  update([...next]);
                },
                0.001,
                -10000,
                10000,
                key,
              ),
            );
          fields.append(make('strong', name), vector);
        };
        if (values.pivot) coords('Pivot', values.pivot, (pivot) => change({ pivot }));
        fields.append(
          button(values.pivot ? 'Use original pivot' : 'Set pivot', () => {
            change({ pivot: values.pivot ? null : [0, 0, 0] });
            draw();
          }),
        );
        fields.append(
          textField('Damage group', values.damage ?? '', (v) => change({ damage: v.slice(0, 100) || null })),
        );
        const points = values.points ?? {};
        for (const [key, point] of Object.entries(points)) {
          coords('Point · ' + key, point.at, (at) =>
            change({ points: { ...data.set.parts[part].points, [key]: { ...point, at } } }),
          );
          fields.append(
            button('Remove ' + key, () => {
              const next = { ...data.set.parts[part].points };
              delete next[key];
              change({ points: Object.keys(next).length ? next : null });
              draw();
            }),
          );
        }
        const input = make('input');
        input.setAttribute('aria-label', 'New point name');
        input.placeholder = 'Point name';
        input.maxLength = 100;
        if (!points.seat) input.value = 'seat';
        fields.append(
          input,
          button('Add point', () => {
            const key = input.value.trim();
            if (!key || key in points) {
              issue.textContent = 'Choose a new point name.';
              return;
            }
            issue.textContent = '';
            change({ points: { ...data.set.parts[part]?.points, [key]: { at: [0, 0, 0] } } });
            draw();
          }),
        );
        if (mat) {
          const colour = make('input');
          colour.type = 'color';
          colour.setAttribute('aria-label', 'Material colour');
          colour.value =
            '#' +
            new Color()
              .fromArray(data.set.materials[mat]?.color ?? data.materials[mat].look.color ?? [1, 1, 1])
              .getHexString();
          colour.onchange = () => {
            data = setMaterial(data, mat, { color: new Color(colour.value).toArray() as Point });
          };
          fields.append(
            choice(
              'Material',
              materials.map(([k, v]) => [k, v.name]),
              mat,
              (k) => {
                mat = k;
                draw();
              },
            ),
            colour,
            button('Use file colour', () => {
              data = setMaterial(data, mat, { color: null });
              draw();
            }),
          );
        }
      }
      draw();
    },
  );
  if (!accepted) return;
  await p.refresh();
  const existing = (await setups(p.contents())).get(ref);
  if (file?.id !== existing?.id || file?.hash !== existing?.hash) throw Error('The setup changed. Open it again.');
  await p.commit('Edit model setup', async (d) => {
    if (m.hash !== d.manifest.assets[id]?.hash || (file && file.hash !== d.manifest.documents[file.id]?.hash))
      throw Error('The model changed. Open it again.');
    if (file) await d.write(file.id, data);
    else await d.add('model-setup', m.name.slice(0, 90) + ' setup', data);
  });
}
