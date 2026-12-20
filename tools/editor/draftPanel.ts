import { exportProject, type Project } from '../../src/experimental/project';
import { listDrafts, readDraft, promoteCopy, removeCopy, type DraftInfo } from './autosave';

interface DraftActions {
  flush: () => Promise<void>;
  current: () => DraftInfo | undefined;
  restore: (project: Project, info: DraftInfo) => Promise<boolean>;
  removed: (info: DraftInfo) => void;
  promoted: (previous: DraftInfo, main: DraftInfo) => void;
  download: (filename: string, content: string) => void;
}

/** Each button captures the exact revision its label describes. A second tab
 * can change the index while this dialog is open, including during confirm(). */
export function reviewDrafts(slot: string, actions: DraftActions): Promise<void> {
  const panel = document.getElementById('draftPanel') as HTMLDialogElement;
  const list = document.getElementById('draftList')!;
  const message = document.getElementById('draftNotice')!;
  const close = document.getElementById('draftClose') as HTMLButtonElement;
  const reload = document.getElementById('draftRefresh') as HTMLButtonElement;
  const active = () => actions.current()?.version;
  let running = false;
  async function run(fn: () => Promise<void>) {
    if (running) return;
    running = close.disabled = reload.disabled = list.inert = true;
    try {
      await fn();
    } catch (error) {
      message.textContent =
        error instanceof Error ? error.message : 'Local drafts unavailable. Export your scene to a file.';
    } finally {
      running = close.disabled = reload.disabled = list.inert = false;
    }
  }
  async function refresh() {
    const { main, copies } = await listDrafts(slot);
    list.replaceChildren();
    message.textContent = !main
      ? 'Edit your scene to create a local draft.'
      : copies.length
        ? 'Restore a copy to inspect it. Make main keeps the previous main as a recovery copy.'
        : 'The main draft is shared by Studio tabs in this browser.';
    for (const info of main ? [main, ...copies] : []) {
      const shared = info.id === 'main';
      const card = document.createElement('section');
      card.dataset.kind = shared ? 'main' : 'copy';
      const title = document.createElement('h3');
      title.textContent =
        (shared ? 'Main draft' : 'Recovery copy') + (info.version === active() ? ' · This tab' : '');
      const detail = document.createElement('p');
      detail.textContent = info.saved
        ? [
            info.name,
            info.nodes + (info.nodes === 1 ? ' node' : ' nodes'),
            ...(info.bytes ? [(info.bytes / 1048576).toFixed(2) + ' MiB of models'] : []),
            new Date(info.saved).toLocaleString(),
          ].join(' · ')
        : info.name;
      const buttons = document.createElement('div');
      const button = (label: string, fn: () => Promise<void>) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.onclick = () => void run(fn);
        buttons.append(b);
      };
      const load = async () => {
        const result = await readDraft(slot, info.id, info.version);
        if (!result) throw Error('Draft unavailable. Refresh the list.');
        return result.project;
      };
      button('Restore', async () => {
        if (await actions.restore(await load(), info)) panel.close();
      });
      button('Export', async () => actions.download('fresnel-draft.json', exportProject(await load())));
      if (!shared) {
        button('Make main', async () => {
          if (!confirm('Make this copy the main draft? The current main will stay available as a recovery copy.'))
            return;
          const next = await promoteCopy(slot, info, main!.version);
          actions.promoted(info, next);
          await refresh();
          message.textContent = 'Main draft updated. Restore it to load it into another tab.';
        });
        button('Delete', async () => {
          if (!confirm('Delete this recovery copy from this browser? Export it first if you want a backup.'))
            return;
          await removeCopy(slot, info);
          actions.removed(info);
          await refresh();
        });
      }
      card.append(title, detail, buttons);
      list.append(card);
    }
  }
  panel.oncancel = (e) => {
    if (running) e.preventDefault();
  };
  close.onclick = () => panel.close();
  reload.onclick = () => void run(refresh);
  list.replaceChildren();
  message.textContent = 'Reading local drafts…';
  panel.showModal();
  void run(async () => {
    await actions.flush();
    await refresh();
  });
  return new Promise(
    (resolve) =>
      (panel.onclose = () => {
        list.replaceChildren();
        resolve();
      }),
  );
}
