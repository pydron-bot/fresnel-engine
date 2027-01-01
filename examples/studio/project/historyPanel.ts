import { writeProjectArchive, type GameProject } from 'fresnel-engine/experimental';
import {
  bringBack,
  inspectVersion,
  listVersions,
  nameVersion,
  versionLimit,
  type Version,
} from '../../../src/experimental/projectVersions';
import { make, button, download } from './sheet';
import { checkpoint } from './versions';
import { describeVersion } from './versionCard';
import './historyPanel.css';

const label = (v: Version) =>
  v.name || { Play: 'Play', Export: 'Export', Hour: 'Hourly', Manual: 'Saved version' }[v.reason];
const date = (v: Version) => new Date(v.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const picture = (v: Version) => {
  const i = make('img');
  i.alt = 'Layout at ' + date(v);
  i.width = 360;
  i.height = 204;
  if (v.picture.startsWith('data:image/webp;base64,') || v.picture.startsWith('data:image/png;base64,'))
    i.src = v.picture;
  else i.hidden = true;
  return i;
};
/** A local preview. Never switch documents or run code from an old project. */
export async function historyPanel(p: GameProject) {
  const dialog = make('dialog', '', 'pastVersions');
  dialog.setAttribute('aria-label', 'Project versions');
  const top = make('div', '', 'versionTop');
  const title = make('h2', 'Versions');
  const close = button('Done', () => dialog.close(), 'Close versions');
  top.append(title, close);
  const message = make('p', '', 'versionNote');
  message.setAttribute('role', 'status');
  const body = make('div', '', 'versionBody');
  dialog.append(top, message, body);
  let moved = false,
    busy = false;
  const expected = p.commitId;
  function run(work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    close.disabled = true;
    body.inert = true;
    message.textContent = '';
    const active = document.activeElement;
    void work()
      .catch((e) => {
        message.textContent = e instanceof Error ? e.message : String(e);
      })
      .finally(() => {
        busy = false;
        close.disabled = false;
        body.inert = false;
        if (!dialog.open) return;
        if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true });
        else (body.querySelector('button') ?? close).focus({ preventScroll: true });
      });
  }
  async function view(item: Version) {
    const detail = await inspectVersion(p, item.id, async (content) => {
      const { counts, nodes } = await describeVersion(content);
      const files = Object.values(content.manifest.documents).map((d) => d.name + ' · ' + d.kind);
      const objects = nodes
        .slice(0, 100)
        .map(
          (n) =>
            (n.name || n.id) +
            (n.position ? ' · ' + n.position.map((x) => Number(x.toFixed(2))).join(', ') + ' m' : ''),
        );
      return { counts, files, objects, project: content.manifest.name };
    });
    const labelText = label(item);
    const back = button('‹ All versions', () => run(list));
    const preview = make('div', '', 'versionPreview');
    const info = make('div');
    info.append(
      make('strong', labelText),
      make('p', date(item)),
      make('p', item.changes),
      ...(item.changes.startsWith('First version,') ? [] : [make('p', detail.counts.join(' · '))]),
    );
    preview.append(picture(item), info);
    const actions = make('div', '', 'versionButtons');
    const restore = button(
      'Bring this back',
      () =>
        run(async () => {
          moved = await bringBack(p, item.id, expected);
          if (moved) dialog.close();
          else message.textContent = 'This is already the current version.';
        }),
      '',
      'versionPrimary',
    );
    const save = button('Export this version', () =>
      run(async () => {
        const { blob, fileName } = await inspectVersion(p, item.id, (contents) => writeProjectArchive(contents));
        download(blob, fileName);
        message.textContent = 'Exported ' + fileName;
      }),
    );
    actions.append(restore, save);
    const form = make('form');
    const name = make('input');
    name.type = 'text';
    name.maxLength = 64;
    name.placeholder = 'Name this version';
    name.value = item.name ?? '';
    name.setAttribute('aria-label', 'Version name');
    const submit = make('button', item.name ? 'Rename' : 'Name & keep');
    submit.type = 'submit';
    form.onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        if (!name.value.trim()) throw Error('Enter a name to keep this version.');
        await nameVersion(p, item.id, name.value);
        await list();
        message.textContent = 'Named versions stay until you unpin them.';
      });
    };
    form.append(name, submit);
    if (item.name)
      form.append(
        button('Unpin', () =>
          run(async () => {
            await nameVersion(p, item.id, '');
            await list();
          }),
        ),
      );
    const files = make('details');
    files.append(make('summary', 'Documents in ' + detail.project), ...detail.files.map((s) => make('p', s)));
    const objects = make('details');
    objects.append(
      make('summary', 'Objects and positions' + (detail.objects.length === 100 ? ' · first 100' : '')),
      ...detail.objects.map((s) => make('p', s)),
    );
    body.replaceChildren(
      back,
      preview,
      actions,
      make('p', 'Preview only. Bringing this back is one undoable edit.'),
      form,
      ...(detail.objects.length ? [objects] : []),
      files,
    );
    body.scrollTop = 0;
  }
  async function list() {
    const { items, bytes } = await listVersions(p);
    const meter = make('div', '', 'versionUsage');
    const usage = make('div');
    usage.append(
      make('strong', items.length + ' of 30 versions'),
      make(
        'p',
        (bytes > 0 && bytes < 52429 ? '<0.1' : (bytes / 1048576).toFixed(1)) +
          ' of ' +
          versionLimit / 1048576 +
          ' MiB · Shared files count once',
      ),
    );
    meter.append(
      usage,
      button(
        'Save version',
        () =>
          run(async () => {
            const saved = await checkpoint(p, 'Manual', (s) => (message.textContent = s));
            if (saved) await view(saved);
          }),
        '',
        'versionPrimary',
      ),
    );
    body.replaceChildren(
      meter,
      make('p', 'This browser keeps versions on Play, export and each hour you edit. Name one to keep it.'),
    );
    if (!items.length) body.append(make('p', 'No versions yet. Save one before your next change.', 'versionEmpty'));
    for (const v of items) {
      const b = button('', () => run(() => view(v)), 'Preview ' + label(v) + ' · ' + date(v), 'versionItem');
      const copy = make('span');
      copy.append(
        make('strong', label(v)),
        make('small', (v.name ? 'Pinned · ' : '') + date(v)),
        make('span', v.changes),
      );
      b.append(picture(v), copy, make('span', '›'));
      body.append(b);
    }
    body.scrollTop = 0;
  }
  document.body.append(dialog);
  return new Promise<boolean>((resolve) => {
    dialog.oncancel = (e) => {
      if (busy) e.preventDefault();
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(moved);
    };
    dialog.showModal();
    run(list);
  });
}
