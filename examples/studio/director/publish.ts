import type { DirectorProject } from '../../../src/experimental/director';
import type { MapFile } from '../../curbside-city/workshop/mapFile';
import { button, row, tag } from './ui';
import { maxBundleBytes, publishBundle, readBundle, reviewDirector } from './release';

export const importKey = 'studio:director:1:import';
export function publishPanel(
  panel: HTMLElement,
  project: DirectorProject,
  streets: string,
  map: MapFile,
  debug: () => void,
  choose: (i: number, tab: string) => void,
  status: (s: string) => void,
) {
  const notes = reviewDirector(project, map);
  const report = tag('div', '', 'list');
  for (const n of notes.slice(0, 40))
    report.append(button(project.missions[n.i].title + ' · ' + n.message, () => choose(n.i, n.section)));
  const file = tag('input');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.fdirector,.json,application/json';
  file.setAttribute('aria-label', 'Campaign file');
  file.onchange = async () => {
    const item = file.files?.[0];
    file.value = '';
    if (!item) return;
    try {
      if (item.size > maxBundleBytes) throw Error('Choose a campaign under 8 MiB.');
      const bundle = readBundle(await item.text());
      if (!file.isConnected) return;
      if (
        localStorage.getItem(importKey) &&
        !confirm('Replace the imported campaign slot? Publish a copy of it first to keep it.')
      )
        return;
      localStorage.setItem(importKey, publishBundle(bundle.project, bundle.streets));
      location.assign(
        '?map=import&tab=Campaign' +
          (new URLSearchParams(location.search).get('backend') === 'webgl' ? '&backend=webgl' : ''),
      );
    } catch (e) {
      status(String(e));
    }
  };
  function publish() {
    try {
      const text = publishBundle(project, streets);
      const blob = new Blob([text], { type: 'application/json' });
      const a = tag('a');
      a.href = URL.createObjectURL(blob);
      a.download =
        (project.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 64) || 'campaign') + '.fdirector';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      status('Prepared campaign · ' + Math.ceil(blob.size / 1024) + ' KiB');
    } catch (e) {
      status(String(e));
    }
  }
  panel.append(
    tag('h2', project.title),
    tag(
      'p',
      map.name +
        ' · ' +
        project.missions.length +
        ' missions · ' +
        project.missions.reduce((n, m) => n + m.goals.length, 0) +
        ' objectives',
    ),
    tag('h3', notes.length ? notes.length + ' checks to review' : 'Project checks passed'),
    report,
    tag('p', 'Checks cover links, timing and map bounds. Test your route for obstacles and camera clearance.'),
    button('Debug selected mission', debug),
    tag('h3', 'Share this campaign'),
    row(
      button('Publish file', publish, 'primary'),
      button('Import file', () => file.click()),
      file,
    ),
    tag(
      'p',
      'Send the .fdirector file to another player. They can import and play it here. The file includes the map and recordings. It excludes saves and test results.',
    ),
  );
  try {
    const lines = JSON.parse(sessionStorage.getItem('director:trace') || '[]');
    if (Array.isArray(lines) && lines.length) {
      panel.append(tag('h3', 'Last test in this tab'));
      const log = tag('ol');
      for (const s of lines) if (typeof s === 'string') log.append(tag('li', s));
      panel.append(log);
    }
  } catch {}
}
