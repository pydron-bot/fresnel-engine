import type { DirectorMission } from '../../../src/experimental/director';
import { unusedLines, type DirectorLine } from '../../../src/experimental/directorStory';
import { tag, input, pick, row, button } from './ui';
let selected = 0;
export function storyPanel(
  root: HTMLElement,
  m: DirectorMission,
  edit: (fn: (d: DirectorMission) => void) => void,
  refresh: () => void,
) {
  const lines = m.story ?? [];
  const update = (fn: (data: DirectorLine[]) => void) => edit((d) => fn((d.story ??= [])));
  selected = Math.min(selected, Math.max(0, lines.length - 1));
  const i = selected;
  const newChoice = () => ({ text: 'Let’s go', next: null });
  const append = (link: boolean) =>
    update((a) => {
      if (link) a[i].choices.push({ text: 'Tell me more', next: a.length });
      selected = a.length;
      a.push({ speaker: 'Dispatch', line: 'Are you ready?', choices: [newChoice()] });
    });
  root.append(
    tag('h2', m.title),
    tag(
      'p',
      'The first line opens the conversation. Each reply leads to another line or starts the mission at a chosen objective.',
    ),
    button('+ Line', () => append(false)),
  );
  if (!lines.length) return;
  const unused = unusedLines(lines);
  const list = tag('div', '', 'list');
  const names = lines.map((l, j) => [String(j), j + 1 + ' · ' + l.speaker + ' — ' + l.line.slice(0, 32)]);
  names.forEach(([, name], j) =>
    list.append(
      button(
        name + (unused.includes(j) ? ' · unlinked' : ''),
        () => {
          selected = j;
          refresh();
        },
        i === j ? 'active' : '',
      ),
    ),
  );
  const l = lines[i];
  const area = tag('textarea');
  area.value = l.line;
  area.rows = 3;
  area.setAttribute('aria-label', 'Dialogue line');
  area.style.width = '100%';
  area.onchange = () => update((a) => (a[i].line = area.value.trim()));
  root.append(
    list,
    input('Speaker', l.speaker, (v) => update((a) => (a[i].speaker = v))),
    area,
  );
  l.choices.forEach((c, k) => {
    root.append(
      tag('h3', 'Reply ' + (k + 1)),
      input('Reply ' + (k + 1), c.text, (v) => update((a) => (a[i].choices[k].text = v))),
      row(
        pick(
          'Destination ' + (k + 1),
          c.next === null ? 'g' + (c.start ?? 0) : String(c.next),
          [...m.goals.map((g, j) => ['g' + j, 'Start ' + (j + 1) + ' · ' + g.label]), ...names],
          (v) =>
            update((a) => {
              const dest = a[i].choices[k];
              delete dest.start;
              if (v.startsWith('g')) {
                dest.next = null;
                dest.start = +v.slice(1);
              } else dest.next = +v;
            }),
        ),
        button('Remove', () => update((a) => a[i].choices.splice(k, 1)), 'danger', l.choices.length === 1),
      ),
    );
  });
  root.append(
    row(
      button('+ Reply', () => update((a) => a[i].choices.push(newChoice())), '', l.choices.length === 6),
      button('+ Linked line', () => append(true), '', l.choices.length === 6),
    ),
    button(
      'Delete line',
      () =>
        update((a) => {
          a.splice(i, 1);
          for (const node of a)
            for (const c of node.choices)
              if (c.next !== null) c.next = c.next === i ? null : c.next > i ? c.next - 1 : c.next;
        }),
      'danger',
    ),
  );
}
