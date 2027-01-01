import {
  fileNameFor,
  parseProjectRef,
  projectRef,
  type GameProject,
  type ProjectRef,
} from 'fresnel-engine/experimental';
import { button, choose, download, make, sheet, size } from '../project/sheet';
import { studioExtensions } from '../project/components';
// Here from the start: after the download there may be no network to fetch it with.
import { checkpoint } from '../project/versions';
import { prepareGame, extensionPreset, PublishError, playable } from './game';
import { rehearse } from './rehearsal';
import { playerFor } from './players';
import { buildSite, presets } from './site';
import { checkDownload, preflight, type Finding } from './preflight';

function showChecks(box: HTMLElement, findings: Finding[], single = false) {
  const problems = findings.some((f) => f.level === 'error');
  const heading = problems ? 'Fix before uploading' : findings.length ? 'Check texture sizes' : 'Web files checked';
  box.append(make('h3', heading));
  for (const f of findings.slice(0, 20)) {
    const line = make('p', f.path + ' · ' + f.advice, 'note');
    box.append(line);
  }
  if (findings.length > 20) box.append(make('p', 'And ' + (findings.length - 20) + ' more. Check again after repairs.'));
  if (!findings.length) box.append(make('p', single ? 'Open the downloaded HTML file in your browser to play offline.' : 'After uploading, open the game link on your phone to check playback.', 'note'));
  return !problems;
}

export async function inspectDownload(file: File) {
  const findings = await checkDownload(file, /\.html?$/i.test(file.name));
  await sheet('Check web export', file.name, (box) => showChecks(box, findings, /\.html?$/i.test(file.name)), 'Done');
}

/** From here on the reader is told that a phone may give up. */
const HEAVY = 60e6;

export async function publish(project: GameProject, repair: (ref: ProjectRef) => void): Promise<string | void> {
  const source = project.contents();
  const { manifest: m } = source;
  const starts = Object.entries(m.documents).filter(([, d]) => playable.includes(d.kind));
  const first = starts.find(([id]) => id === parseProjectRef(m.entry)?.id);
  const edit = (id?: string) => location.assign('./shell.html?id=' + m.id + (id ? '&doc=' + id : ''));
  if (!starts.length) {
    if (
      await choose(
        'Add a starting scene',
        'Make a scene, world or component scene in Studio first. Curbside and TETHER maps need their own games.',
        [{ label: 'Edit in Studio', value: true }],
      )
    )
      edit();
    return;
  }
  const pick = async () => {
    const id = await choose(
      'Start the game here',
      'This also sets the start in the editable project.',
      starts.map(([value, d]) => ({ label: d.name, note: d.path, value })),
    );
    if (id) await project.commit('Set the start', (d) => d.set({ entry: projectRef(m.documents[id].kind, id) }));
    return id;
  };
  if (!first) {
    if (await pick()) return publish(project, repair);
    return;
  }
  let game: Awaited<ReturnType<typeof prepareGame>>;
  try {
    game = await prepareGame(source);
  } catch (error) {
    if (!(error instanceof PublishError)) throw error;
    const choice = await choose('Before publishing', error.message, [
      ...(error.missing ? [{ label: 'Repair link', value: 'repair' }] : []),
      { label: 'Open in Studio', value: 'open' },
      { label: 'Change start', value: 'pick' },
    ]);
    if (choice === 'repair' && error.missing) repair(error.missing);
    if (choice === 'open') {
      if (error.document && m.documents[error.document]?.kind === 'studio-mission')
        await (await import('../mission/editor')).missions(project, error.document);
      else if(error.document&&m.documents[error.document]?.kind==='studio-story')
        await (await import('../mission/storyEditor')).stories(project,error.document);
      else edit(error.document);
    }
    if (choice === 'pick' && (await pick())) return publish(project, repair);
    return;
  }
  const bytes = game.used.reduce((total, f) => total + f.bytes, 0);
  const notes = {
    web: 'Download a ZIP. Unzip it and upload the folder to your website.',
    pwa: 'Host on an HTTPS website. Players can install it and play offline.',
    single: 'Open the HTML file in a browser to play offline. No hosting needed.',
  };
  const answer = await choose(
    'Publish game',
    `Starts with “${first[1].name}” · ${size(bytes)}. Nothing is uploaded.` +
      (game.skipped ? ` Leaves out ${game.skipped} unused file${game.skipped === 1 ? '' : 's'}.` : ''),
    [
      ...[...presets, ...studioExtensions.map((e) => e.output)].map((p) => ({
        label: p.label,
        note: notes[p.base],
        value: p.id,
      })),
      ...(game.hasBehaviors?[{label:'HTML with TypeScript source',value:'with-source',note:'Includes your readable code. Other exports leave it out.'}]:[]),
      ...(starts.length > 1 ? [{ label: 'Change start', value: 'change' }] : []),
    ],
  );
  if (!answer) return;
  if (answer === 'change') {
    if (await pick()) return publish(project, repair);
    return;
  }
  if(answer==='with-source')game=await prepareGame(source,undefined,true);
  const item = studioExtensions.find((e) => e.output.id === answer);
  const preset = item ? await extensionPreset(source, game, item) : presets.find((p) => p.id === (answer==='with-source'?'single':answer))!;
  const site = await buildSite(m, game.json, preset, await playerFor(game));
  const findings = preflight(site.files);
  const name = fileNameFor(m.name) + site.extension;
  const saved = await sheet<boolean>(
    preset.label,
    `Download size ${size(site.blob.size)}, including the player and ${size(game.used.reduce((total, f) => total + f.bytes, 0))} of game files.`,
    (box, done) => {
      if (!showChecks(box, findings, preset.base === 'single')) return;
      const details = make('details');
      details.append(make('summary', 'Included files (' + game.used.length + ')'));
      for (const f of game.used) details.append(make('p', f.name + ' · ' + size(f.bytes)));
      box.append(details);
      if (site.blob.size > HEAVY) box.append(make('p', 'A phone may not have the memory for a game of this size. Smaller models help.'));
      box.append(
        button('Try on phone', () => rehearse(async () => {
          if (preset.base === 'single') return site.blob;
          // Preserve extension settings and the exact prepared game without running the export hooks again.
          return (await buildSite(m, game.json, { ...preset, base: 'single' }, await playerFor(game))).blob;
        }), '', 'wide'),
        make('p', 'Local preview of the player and controls. Saves, hosting and installation need a separate test.'),
        button(
          'Download ' + name,
          () => {
            download(site.blob, name);
            done(true);
          },
          '',
          'primary',
        ),
      );
    },
  );
  if (saved) {
    await checkpoint(project, 'Export');
    return 'Exported ' + name + ' · ' + size(site.blob.size);
  }
}
