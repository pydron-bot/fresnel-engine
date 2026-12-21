import type { DirectorMission, DirectorProject } from '../../../src/experimental/director';
import { directorProgressKey, readDirectorProgress, unlocked } from '../../../src/experimental/directorCampaign';
import { button, tag, row, input } from './ui';

export function campaignPanel(
  panel: HTMLElement,
  p: DirectorProject,
  m: DirectorMission,
  world: string,
  edit: (fn: (m: DirectorMission, p: DirectorProject) => void) => void,
  choose: (index: number) => void,
  play: (n: number) => void,
) {
  const key = directorProgressKey(p, world);
  const progress = readDirectorProgress(p, localStorage.getItem(key));
  panel.append(
    input('Campaign title', p.title, (v) => edit((_, d) => (d.title = v))),
    tag('h3', 'Campaign · ' + progress.completed.length + ' / ' + p.missions.length),
  );
  const list = tag('div', '', 'list');
  const ready = (d: DirectorMission) => unlocked(d, progress) && !progress.completed.includes(d.id);
  const checkpoint = progress.checkpoint;
  const next = checkpoint ? p.missions.findIndex((a) => a.id === checkpoint.id) : p.missions.findIndex(ready);
  for (const [i, d] of p.missions.entries()) {
    const state = progress.completed.includes(d.id)
      ? '✓'
      : checkpoint?.id === d.id
        ? 'Resume ' + (checkpoint.index + 1)
        : ready(d)
          ? 'Ready'
          : 'Locked';
    list.append(button(i + 1 + '   ' + d.title + ' · ' + state, () => choose(i), d === m ? 'active' : ''));
  }
  panel.append(
    list,
    row(
      button(
        next < 0 ? 'Campaign complete' : checkpoint ? 'Continue campaign' : 'Play campaign',
        () => play(next),
        'primary',
        next < 0,
      ),
      button(
        'Reset progress',
        () => {
          if (confirm('Clear this version’s campaign progress?')) {
            localStorage.removeItem(key);
            choose(p.missions.indexOf(m));
          }
        },
        'danger',
        !checkpoint && !progress.completed.length,
      ),
    ),
  );
  const index = p.missions.indexOf(m);
  function move(dir: number) {
    edit((_, data) => {
      data.missions.splice(index + dir, 0, ...data.missions.splice(index, 1));
    });
    choose(index + dir);
  }
  panel.append(
    tag('h2', m.title),
    row(
      button('Earlier', () => move(-1), '', !index),
      button('Later', () => move(1), '', index === p.missions.length - 1),
      button(
        'Duplicate',
        () => {
          edit((d, data) =>
            data.missions.push({
              ...structuredClone(d),
              id: 'm-' + Date.now(),
              title: d.title.slice(0, 88) + ' copy',
            }),
          );
          choose(p.missions.length);
        },
        '',
        p.missions.length >= 64,
      ),
    ),
    tag('h3', 'Requires all selected missions'),
  );
  const deps = tag('div', '', 'list');
  for (const d of p.missions)
    if (d !== m) {
      const on = m.requires?.includes(d.id);
      deps.append(
        button(
          (on ? '✓ ' : '+ ') + d.title,
          () =>
            edit((a) => {
              a.requires = on ? a.requires!.filter((v) => v !== d.id) : [...(a.requires ?? []), d.id];
            }),
          on ? 'active' : '',
        ),
      );
    }
  panel.append(
    deps,
    tag(
      'p',
      'Campaign follows the first available mission. Play in the header rehearses just the selected mission. Each edit starts a separate campaign revision. Undo to recover its progress.',
    ),
  );
}
