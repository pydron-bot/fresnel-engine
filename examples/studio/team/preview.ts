import type { ProjectContents } from '../../../src/experimental/projectStore';
import { projectRef } from '../../../src/experimental/projectManifest';
import { button, choose, make } from '../project/sheet';
import { playable, prepareGame } from '../publish/game';
import { buildSite, presets } from '../publish/site';

/** Trial runs get an isolated save slot. No page navigation, upload or write to the project. */
export async function tryGame(source: ProjectContents) {
  const starts = Object.entries(source.manifest.documents).filter(([, d]) => playable.includes(d.kind));
  if (!starts.length) throw Error('Choose a project that has a playable scene.');
  const id =
    starts.length === 1
      ? starts[0][0]
      : await choose(
          'Test a scene',
          'Nothing is saved to the project.',
          starts.map(([value, d]) => ({ value, label: d.name, note: d.path })),
        );
  if (!id) return;
  const compiled = await prepareGame({
    ...source,
    manifest: { ...source.manifest, entry: projectRef(source.manifest.documents[id].kind, id) },
  });
  const game = JSON.parse(compiled.json);
  if(game.behaviors && !(await (await import('../behavior/permission')).permit(source.manifest.id,game.layout.nodes)))return;
  if (game.mission) game.mission.previewAt = 0;
  const { default: player } = compiled.hasTrees ? await import('virtual:studio-forest') : compiled.hasMission
    ? await import('virtual:studio-mission')
    : compiled.hasMotion ? await import('virtual:studio-motion') : await import('virtual:studio-player');
  const { blob } = await buildSite(
    { id: source.manifest.id, name: source.manifest.documents[id].name },
    JSON.stringify(game).replaceAll('<', '\\u003c'),
    presets.find((p) => p.base === 'single')!,
    player,
  );
  const modal = make('dialog', '', 'teamPlay'),
    frame = make('iframe');
  frame.title = 'Trial run';
  frame.srcdoc = await blob.text();
  modal.append(
    frame,
    button('Back to review', () => modal.close()),
  );
  document.body.append(modal);
  modal.showModal();
  await new Promise<void>((done) => {
    modal.onclose = () => {
      modal.remove();
      done();
    };
  });
}
