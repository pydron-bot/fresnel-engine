import { readProjectArchive, writeProjectArchive } from '../../../src/experimental/projectArchive';
import { readProjectFolder } from '../../../src/experimental/projectFolder';
import type { GameProject, ProjectContents } from '../../../src/experimental/projectStore';
import { make, button, sheet, choose, pickFile, when, download } from '../project/sheet';
import { canUseFolders } from '../project/portable';
import { contents, snapshot, type Review } from './review';
import { catalogs, shareable } from './library';
import { display, summary, type Change, type Answers, type Side } from './fields';
import type { Operation, Request, Reply } from './worker';
import { playable } from '../publish/game';
import { tryGame } from './preview';
import './team.css';

/** With its history, which tells a starting point that is too new. */
const here = async (p: GameProject): Promise<ProjectContents> => ({ ...p.contents(), earlier: await p.earlier() });

async function selectSource(p: GameProject, title: string, now = true) {
  const points = p.restorePoints();
  const source = await choose(title, 'Only local files are read.', [
    ...(now ? [{ label: 'Current project', value: 'current' }] : []),
    { label: 'Open archive', value: 'file', note: 'Choose a .fresnel.zip' },
    ...(canUseFolders() ? [{ label: 'Open folder', value: 'folder' }] : []),
    ...points.map((point) => ({ label: 'Before ' + point.label, note: when(point.at), value: point.hash })),
  ]);
  if (!source) return;
  if (source === 'current') return here(p);
  if (source === 'file') {
    const file = await pickFile('.zip');
    if (file) return readProjectArchive(file, { kinds: p.store.kinds });
    return;
  }
  if (source === 'folder') {
    try {
      const folder = await (
        window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
      ).showDirectoryPicker();
      return await readProjectFolder(folder, { kinds: p.store.kinds });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') throw e;
      return;
    }
  }
  return p.restorePoint(source);
}

async function compute(request: Request): Promise<Review & { ms: number }> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Could not run this review.'));
      worker.onmessage = ({ data }: MessageEvent<Reply>) =>
        data.review ? resolve({ ...data.review, ms: data.ms }) : reject(Error(data.error));
      worker.postMessage(request);
    });
  } finally {
    worker.terminate();
  }
}

function values(change: Change, left: string, right: string, sources: ProjectContents[]) {
  const row = make('div', '', 'teamPair');
  for (const [label, v] of [
    [left, change.before],
    [right, change.after],
  ] as const) {
    const cell = make('div'),
      // The checksum of a file says only that it is another one.
      text = change.path.endsWith('/hash') && typeof v === 'string' ? 'File ' + v.slice(0, 8) : display(v);
    cell.append(make('small', label));
    const id = /^\/assets\/(a-[a-z0-9]{16})\/hash$/.exec(change.path)?.[1];
    const source =
      id && sources.find((p) => p.manifest.assets[id]?.hash === v && p.manifest.assets[id].kind === 'model');
    if (id && source) {
      const preview = button('Show model', async () => {
        preview.disabled = true;
        try {
          const { ModelCatalog } = await import('../../../tools/editor/models');
          const catalog = new ModelCatalog();
          try {
            const asset = source.manifest.assets[id];
            await catalog.add(id, { name: asset.name, data: await source.asset(id) });
            const image = make('img');
            image.alt = label + ' · ' + asset.name;
            image.src = catalog.thumbnail(id);
            if (image.src === 'data:,') throw Error('No preview');
            preview.replaceWith(image);
          } finally {
            catalog.dispose();
          }
        } catch {
          preview.textContent = 'No preview';
        }
      });
      cell.append(preview);
    }
    if (/^#[0-9a-f]{6}$/i.test(text)) {
      const color = make('div', '', 'swatch');
      color.style.background = text;
      cell.append(color);
    }
    if (change.path.endsWith('/position') && Array.isArray(v) && v.length === 3) {
      const plot = make('div', '', 'plot'),
        dot = make('span');
      const extent = Math.max(
        1,
        ...[change.before, change.after].flatMap((pos) => (Array.isArray(pos) ? pos.map((n) => Math.abs(n)) : [])),
      );
      dot.style.left = 50 + (42 * v[0]) / extent + '%';
      dot.style.top = 50 + (42 * v[2]) / extent + '%';
      plot.append(dot);
      cell.append(plot);
    }
    const short = v && typeof v === 'object' && !Array.isArray(v) ? summary(v) : text.length > 400 ? text.slice(0, 400) + '…' : text;
    const code = make('code', short);
    cell.append(code);
    if (short !== text)
      cell.append(
        button('Read all', () => {
          code.textContent = text;
        }),
      );
    row.append(cell);
  }
  return row;
}
function reviewList(box: HTMLElement, changes: Change[], sources: ProjectContents[], sides = ['Before', 'After']) {
  const search = make('input'),
    list = make('div', '', 'teamList');
  search.type = 'search';
  search.placeholder = 'Find a change';
  search.setAttribute('aria-label', search.placeholder);
  let page = 0;
  function draw() {
    const query = search.value.trim().toLowerCase(),
      items = query ? changes.filter((c) => c.message.toLowerCase().includes(query)) : changes;
    const start = page * 20;
    list.replaceChildren();
    for (const item of items.slice(start, start + 20)) {
      const section = make('article');
      section.append(make('strong', item.message), values(item, sides[0], sides[1], sources));
      list.append(section);
    }
    if (!items.length) list.append(make('p', query ? 'No matches.' : 'No changes.'));
    const previous = button('Previous', () => {
      page--;
      draw();
      list.scrollIntoView({ block: 'start' });
    });
    const next = button('Next', () => {
      page++;
      draw();
      list.scrollIntoView({ block: 'start' });
    });
    previous.disabled = !page;
    next.disabled = start + 20 >= items.length;
    if (items.length > 20)
      list.append(
        previous,
        make('span', ' ' + (start + 1) + '–' + Math.min(start + 20, items.length) + ' of ' + items.length + ' '),
        next,
      );
  }
  search.oninput = () => {
    page = 0;
    draw();
  };
  if (changes.length > 5) box.append(search);
  box.append(list);
  draw();
}

async function author(p: GameProject) {
  const files = Object.entries(p.manifest.documents).filter(([, d]) => shareable.includes(d.kind));
  if (!files.length) throw Error('Add a prefab, component scene, score or HUD first.');
  const selection = await sheet<{ version: string; roots: string[] }>(
    'Share a library',
    'Choose files to include. Referenced files come with them.',
    (box, done) => {
      const label = make('label', 'Version'),
        version = make('input');
      version.value = '1.0.0';
      label.append(version);
      box.append(label);
      const roots = new Set<string>();
      for (const [id, file] of files) {
        const line = make('label', '', 'teamCheck'),
          check = make('input');
        check.type = 'checkbox';
        check.onchange = () => {
          if (check.checked) roots.add(id);
          else roots.delete(id);
        };
        line.append(check, make('span', file.name + ' · ' + file.kind));
        box.append(line);
      }
      box.append(
        button(
          'Download library',
          () => done({ version: version.value.trim(), roots: [...roots] }),
          '',
          'primary',
        ),
      );
    },
  );
  if (!selection) return;
  const local = p.contents();
  const { result } = await compute({
    operation: 'pack',
    items: [await snapshot(local)],
    answers: {},
    ...selection,
  });
  const { blob } = await writeProjectArchive(contents(result, [local]));
  download(blob, 'library-' + selection.version + '.fresnel.zip');
  return 'Library ' + selection.version + ' exported.';
}

async function review(p: GameProject, operation: Operation, sources: ProjectContents[], commit: string) {
  const items = await Promise.all(sources.map(snapshot)),
    answers: Answers = {},
    /** What each tap answered: one question, or all that were open. */
    picked: string[][] = [];
  const ask = (choices: Answers) => compute({ operation, items, answers: choices });
  const library = operation === 'library' ? catalogs(items[1])[0] : undefined;
  const old = library && catalogs(items[0]).find((c) => c.source === library.source);
  const caption = library
    ? library.name + ' · ' + (old ? old.version + ' → ' : '') + library.version
    : operation === 'merge'
      ? 'Merge projects'
      : 'Compare projects';
  for (;;) {
    const result = await ask(answers);
    const count = result.changes.length === 1 ? '1 change' : result.changes.length + ' changes';
    const canPlay = Object.values(result.result.manifest.documents).some((file) => playable.includes(file.kind));
    const open = result.questions.filter((item) => !item.choice);
    const q = open.at(0);
    const decision = await sheet<Side | { rest: Side } | 'back' | 'apply'>(
      caption,
      q
        ? 'Question ' + (result.questions.length - open.length + 1) + ' of ' + result.questions.length
        : count,
      (box, done) => {
        box.classList.add('teamReview');
        box.dataset.ms = String(result.ms);
        const error = make('p', '', 'issue');
        error.setAttribute('role', 'alert');
        const trial = async (side?: Side) => {
          try {
            const test = side && q ? await ask({ ...answers, [q.path]: side }) : result;
            if (test.issues.length) throw Error(test.issues[0]);
            await tryGame(contents(test.result, sources));
          } catch (e) {
            error.textContent = (e as Error).message;
          }
        };
        if (q) {
          box.append(
            make('strong', q.message),
            ...(q.ancestor === undefined || (q.ancestor && typeof q.ancestor === 'object') ? [] : [make('p', 'Original · ' + display(q.ancestor).slice(0, 200))]),
            values(q, 'Ours · this project', 'Theirs · incoming', sources),
          );
          const buttons = make('div', '', 'teamPair');
          for (const side of ['ours', 'theirs'] as const) {
            const wrap = make('div'),
              name = side === 'ours' ? 'ours' : 'theirs',
              value = side === 'ours' ? q.before : q.after;
            wrap.append(
              button('Use ' + name + (value === undefined ? ' · leave out' : ''), () => done(side), '', 'primary'),
              button('Try ' + name, () => trial(side)),
            );
            buttons.append(wrap);
          }
          box.append(buttons);
          if (open.length > 1) {
            box.append(make('small', 'Trial runs use this project for unanswered questions.'));
            const rest = make('div', '', 'teamPair');
            for (const side of ['ours', 'theirs'] as const)
              rest.append(button('Use ' + side + ' for all ' + open.length, () => done({ rest: side })));
            box.append(rest);
          }
        } else {
          for (const line of [...result.issues, ...result.notes]) box.append(make('p', line, 'issue'));
          if (operation !== 'compare' && result.changes.length && !result.issues.length)
            box.append(button(library ? 'Apply library' : 'Apply merge', () => done('apply'), '', 'primary'));
          if (canPlay && !result.issues.length) box.append(button('Try result', () => trial()));
        }
        if (picked.length) box.append(button('Previous answer', () => done('back')));
        box.append(error);
        if (!q) {
          if (result.left.length) {
            const more = make('details');
            more.append(make('summary', 'Left out: ' + result.left.length + ' of the incoming project’s things, deleted here'));
            more.ontoggle = () => {
              if (more.childElementCount === 1) reviewList(more, result.left, sources, ['Incoming', 'Result']);
            };
            box.append(more);
          }
          reviewList(box, result.changes, sources);
        }
      },
    );
    if (!decision) {
      if (!picked.length) return;
      // A tap beside the sheet closes it. That must not take the answers with it.
      const go = await choose('Stop this review?', 'Your answers so far are not kept.', [
        { label: 'Continue the review', value: true },
        { label: 'Stop', value: false, danger: true },
      ]);
      if (go === false) return;
      continue;
    }
    if (decision === 'back') {
      for (const path of picked.pop()!) delete answers[path];
      continue;
    }
    if (decision === 'apply') {
      await p.refresh();
      if (commit !== p.commitId)
        throw Error('Another tab changed this project. Review the new version before applying.');
      const saved = await p.replace(
        contents(result.result, sources),
        library ? 'Apply library' : 'Merge projects',
      );
      if (saved.merged) return 'Another tab also saved. Check the files and any conflict copies.';
      return 'Applied ' + count + '. Undo restores the previous project.';
    }
    const now = typeof decision === 'object' ? open : [q!];
    for (const { path } of now) answers[path] = typeof decision === 'object' ? decision.rest : decision;
    picked.push(now.map(({ path }) => path));
  }
}

export async function teamwork(p: GameProject) {
  const installed = catalogs(await snapshot(p.contents()));
  const mode = await choose<Operation>('Teamwork', 'Reviews stay on this device.', [
    { value: 'compare', label: 'Compare versions', note: 'Archives, folders or restore points' },
    { value: 'merge', label: 'Merge into this project', note: 'Start with the version both editors used' },
    { value: 'pack', label: 'Share a library', note: 'Prefabs, components, scores and HUDs' },
    {
      value: 'library',
      label: 'Install or update library',
      note: installed.map((c) => c.name + ' ' + c.version).join(' · ') || 'Review changes first',
    },
  ]);
  if (!mode) return;
  if (mode === 'pack') return author(p);
  const commit = p.commitId;
  const sources: ProjectContents[] = [];
  if (mode === 'compare') {
    const first = await selectSource(p, 'Before');
    if (!first) return;
    sources.push(first);
    const last = await selectSource(p, 'After');
    if (!last) return;
    sources.push(last);
  } else {
    if (mode === 'merge') {
      const base = await selectSource(p, 'Common starting point', false);
      if (!base) return;
      sources.push(base);
    }
    sources.push(await here(p));
    const incoming = await selectSource(p, mode === 'merge' ? 'Incoming project' : 'Choose a library', false);
    if (!incoming) return;
    sources.push(incoming);
  }
  return review(p, mode, sources, commit);
}
