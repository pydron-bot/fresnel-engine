import { stopSoundPreview } from './fields';
import { keyboardAccess } from '../keyboard';
keyboardAccess();
import { inspectorHeight } from './inspectorHeight';
import { stand } from '../trees/stand';
import { EditorRaycaster } from '../../../tools/editor/picking';
import { surfaceTool } from '../../../tools/editor/surfaceTool';
import { applyPoses } from '../../../tools/editor/surfacePlacement';
import { checkFit } from '../dress/attach';
import { DressPanel, setPart } from '../dress/panel';
import { fresh, places } from '../dress/outfit';
import { figureFields, fromProject } from '../guards/inspectFigure';
import { isUniform } from '../guards/styles';
import { cast } from '../motion/runtime';
import { Components } from './entities';
import { Designer } from './designer';
import { rallyHud } from './hudSample';
import type { HudDocument } from 'fresnel-engine/experimental';
import { hold } from '../touch/hold';
import { delegateTaps } from '../../../src/ui/tap';
import { FILE_TYPES } from '../project/files';
import {
  IndexedProjectBackend,
  mountHud,
  isBroken,
  parseProjectRef,
  projectRef,
  type ProjectDraft,
} from 'fresnel-engine/experimental';
import { SceneMusic } from '../../../tools/editor/music/playback';
import type { MusicDef } from '../../../src/audio/musicTypes';
import { Quaternion, Vector3 } from 'three';
import { box } from '../../../src/experimental/scene';
import { checkGuards, coverAt } from '../guards/simulation';
import { islandWorld } from './island';
import { tileAt, tileSize } from '../../../src/experimental/worldTiles';
import { groundAt } from '../../../src/experimental/landscape';
import { sampleWorld } from '../../../tools/editor/worldSamples';
import { keys as decalKeys, titles as decalTitles, type Mark } from '../decals/document';
import { matches, SelectionTrail } from './found';
import { sceneRows } from '../../../tools/editor/sceneTools';
import { checkpoint, watchVersions } from '../project/versions';
import { workspaceStore } from '../project/kinds';
import { studioEditors } from '../project/editors';
import { StudioSync } from '../project/sync';
import { ask, button, choose, make, pickFile } from '../project/sheet';
import {
  carAt,
  kitItem, guardAt,
  duplicate,
  paste,
  label,
  nodes,
  provingGround,
  reorder,
  movedPositions,
  setNodes,
  subtree,
  uid,
  type Layout,
  type Item,
  saved,
} from './document';
import { line, properties, choice, numberField, type Edit } from './fields';
import { course as courseOf } from './course';
import { viewport } from './viewport';
import { Shelf, type Commit } from './assets';

const el = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const url = new URL(location.href),
  params = url.searchParams;
const canvas = el<HTMLCanvasElement>('canvas'),
  fields = el('fields'),
  docs = el<HTMLSelectElement>('docs');
const play = el<HTMLButtonElement>('play'),
  search = el<HTMLInputElement>('search');
delegateTaps(document.body, 'button:not([data-hold])');
const missionKind = 'studio-mission';
const localKinds = ['scene', 'world', 'hud', 'entities'];
const narrow = matchMedia('(max-width:980px),(max-height:570px)');
let drawerRevision = 0;
function revealRow() {
  const panel = el('tree');
  const row = panel.querySelector<HTMLElement>('[data-node][aria-pressed=true]');
  if (!row || !panel.clientHeight) return;
  const visible = panel.getBoundingClientRect(), item = row.getBoundingClientRect();
  const header = panel.querySelector('h2')!.offsetHeight;
  if (item.top < visible.top + header || item.bottom > visible.bottom)
    panel.scrollTop += item.top - visible.top - (panel.clientHeight + header - item.height) / 2;
}
function drawer(id = '') {
  const old = narrow.matches && !id ? document.querySelector<HTMLElement>('.panel.open') : null;
  const giveBack = old && old.contains(document.activeElement);
  drawerRevision++;
  for (const panel of document.querySelectorAll('.panel')) panel.classList.toggle('open', narrow.matches && panel.id === id);
  for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-for]'))
    tab.setAttribute('aria-expanded', String(narrow.matches && tab.dataset.for === id));
  if (id === 'inspector') revealField();
  if (narrow.matches && id) el(id).querySelector('button')?.focus({ preventScroll: true });
  if (id === 'tree') revealRow();
  if (giveBack) document.querySelector<HTMLButtonElement>('[data-for="' + old.id + '"]')?.focus();
}
for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-for]')) {
  const id = tab.dataset.for!;
  tab.setAttribute('aria-controls', id);
  tab.onclick = () => drawer(el(id).classList.contains('open') ? '' : id);
  el(id)
    .querySelector('h2')!
    .append(
      button(
        '×',
        () => {
          drawer();
          tab.focus();
        },
        'Close ' + tab.textContent,
        'drawerClose',
      ),
    );
}
narrow.addEventListener('change', () => drawer());
const revealField = inspectorHeight(el('inspector'), narrow);
let noticeTimer = 0;
function warn(message: string) {
  const note = el('notice');
  note.hidden = false;
  note.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (note.hidden = true), 6000);
}
async function boot() {
  const backend = new IndexedProjectBackend(),
    store = workspaceStore(backend),
    sync = new StudioSync(store, studioEditors);
  const { project: p, recovered } = await store.open(params.get('id') ?? '');
  watchVersions(p);
  const manager = el<HTMLAnchorElement>('project');
  manager.href = './project.html?id=' + p.id;
  let current = params.get('doc') ?? parseProjectRef(p.manifest.entry)?.id ?? '';
  let layout: Layout | undefined,
    selected = new Set<string>(),
    multi = false,
    playing = false;
  const trail = new SelectionTrail();
  let restored: string[] | undefined;
  let reveal = false;
  let clipboard: { document: string; items: Item[]; copies: number; offset: number } | undefined;
  let changedDuringPlay = false;
  let nextPage: URL | undefined;
  let pending = 0,
    queue = Promise.resolve(),
    lastId = '',
    jump = '';
  // Each event carries its target, with one listener for the entire console.
  el('logs').onclick = (e) => {
    const row = (e.target as HTMLElement).closest('button');
    if (!row?.dataset.node) return;
    stop();
    visit(row.dataset.doc!, undefined, row.dataset.node);
  };
  const log = (message: string, id?: string, level = 'info') => {
    const b = make(id ? 'button' : 'div', message, level);
    if (id) {
      b.dataset.node = id;
      b.dataset.doc = current;
    }
    el('logs').prepend(b);
    if (el('logs').childElementCount > 100) el('logs').lastElementChild!.remove();
  };
  const error = (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    warn(message);
    log(message, selected.values().next().value, 'error');
  };
  window.addEventListener('error', (e) => error(e.message));
  window.addEventListener('unhandledrejection', (e) => error(e.reason));
  const view = await viewport(canvas, el('telemetry'), log, select, move, cast, stand, new EditorRaycaster());
  el('backend').textContent = view.backend;
  // The CSS tray leaves a smaller real canvas. The same projection is used for picking.
  const tray = el('inspector');
  const reframe = () => {
    if (narrow.matches && tray.classList.contains('open') && !canvas.hidden && tray.dataset.height !== 'Full')
      view.frameInspector();
  };
  new ResizeObserver(reframe).observe(tray);
  let stopPainting: (() => void) | undefined;
  const shelf = new Shelf(
    p,
    view.models,
    el('files'),
    fields,
    run,
    visit,
    (ref, tree) => {
      const n = box(uid());
      n.model = ref;
      if (layout && !components.active) n.position = view.modelPosition(ref) ?? n.position;
      n.name = p.manifest.assets[parseProjectRef(ref)!.id].name;
      add([n], tree);
    },
    placeBuilding,
    (ref) => void paint(ref).catch(error),
    design,
    (...change) => commit(...change),
    () => drawer('inspector'),
    (s) => log(s, undefined, 'error'),
  );
  function placeBuilding(id: string, vary: boolean) {
    if (!layout || components.active) return warn('Open a scene or world first.');
    const at = current;
    run(async () => {
      const { buildingGlb, readBuilding } = await import('../buildings/asset');
      const { lot, footing } = await import('../buildings/place');
      const plan = readBuilding(await p.asset(id));
      const seed = vary
        ? await ask('Place a variation', 'Seed', String(crypto.getRandomValues(new Uint32Array(1))[0]), 'Place')
        : String(plan.recipe.seed);
      if (seed === undefined) return;
      if (!/^\d+$/.test(seed) || Number(seed) > 4294967295) return warn('Choose a seed from 0 to 4294967295.');
      const n = box(uid());
      const name = p.manifest.assets[id].name;
      const other = Number(seed) !== plan.recipe.seed;
      n.name = other ? name.slice(0, 46) + ' · ' + Number(seed) : name;
      const bytes = other ? await buildingGlb({
        ...plan, source: plan.source ?? id, recipe: { ...plan.recipe, seed: Number(seed) },
      }) : undefined;
      await commit('Place ' + n.name, async (draft) => {
        const doc = await draft.read(at) as Layout;
        const asset = bytes ? await draft.addAsset('model', n.name!, bytes, 'glb') : id;
        n.model = projectRef('model', asset);
        n.position = 'tiles' in doc ? lot(doc, plan.recipe) : view.modelPosition(projectRef('model', id)) ?? n.position;
        // An empty floor normally starts the player 5 m from the
        // origin. Leave room for either frontage after a quarter turn.
        if (!('tiles' in doc) && !doc.spawn && !doc.nodes.length) {
          const {width,depth} = plan.recipe;
          doc.spawn = [0, Math.min(19, 12 + Math.max(width, depth) / 2)];
        }
        const base = 'tiles' in doc ? footing(doc, n, plan.recipe, uid()) : [];
        setNodes(doc, [...nodes(doc), n, ...base]);
        await draft.write(at, doc);
      });
      selected = new Set([n.id]);
      jump = n.id;
      drawer();
    });
  }
  let designing = false;
  /** One designer at a time, however often its button is pressed. */
  function design(id?: string, kind: boolean | 'vehicle' | 'animal' = false) {
    if (designing || playing) return;
    designing = true;
    run(async () => {
      try {
        const edit = kind === 'animal' ? (await import('../animals/editor')).editAnimal
          : kind === 'vehicle' ? (await import('../vehicles/editor')).editVehicle
          : kind ? (await import('../buildings/editor')).editBuilding
          : (await import('../trees/editor')).editTree;
        const saved = await edit(p, id, commit);
        shelf.request(saved ?? id);
      } finally {
        designing = false;
      }
    });
  }
  async function showMark(mark: Mark) {
    drawer();
    if (!decalPanel) await toggleDecals();
    if (!decalPanel) return;
    decalPanel.select(mark.id);
    selected.clear();
    tree();
    inspect();
    view.findMark(mark);
  }
  let decalPanel: ReturnType<typeof import('../decals/tool').decalTool> | undefined;
  async function toggleDecals() {
    if (decalPanel) return decalPanel.off();
    if (playing || !layout || !('tiles' in layout)) return;
    const at = current;
    const { decalTool, starter } = await import('../decals/tool');
    const first = await starter();
    if (current !== at || playing || !layout || decalPanel) return;
    drawer();
    surface.off();
    view.endPatrol();
    stopPainting?.();
    decalPanel = decalTool(view.surface, first, () => layout?.marks, edit, () => {
      stopPainting = undefined;
      decalPanel = undefined;
    });
    stopPainting = decalPanel.off;
  }
  el('decals').onclick = () => void toggleDecals().catch(error);
  async function paint(ref: string) {
    if (playing) return;
    if (!layout || !('tiles' in layout)) {
      const worlds = Object.entries(p.manifest.documents).filter(([, d]) => d.kind === 'world');
      const world = await choose('Paint a forest', 'Trees are painted in a world.', [
        ...worlds.map(([value, { name: label }]) => ({ value, label })),
        { value: '', label: 'New trail valley', note: 'Adds a world to this project' },
      ]);
      if (world === undefined) return;
      if (world) visit(world);
      else create('world', 'Trail valley', { version: 1, ...sampleWorld(), name: 'Trail valley' });
      await queue;
    }
    const at = current,
      { id } = parseProjectRef(ref)!;
    const [{ paintTrees }, bytes] = await Promise.all([import('../trees/brush'), p.asset(id)]);
    // Meanwhile somebody may have started Play or opened something else.
    if (at !== current || !layout || !('tiles' in layout) || playing || document.querySelector('dialog[open]')) return;
    drawer();
    surface.off();
    view.endPatrol();
    stopPainting?.();
    stopPainting = paintTrees(
      view.surface,
      ref,
      p.manifest.assets[id].name,
      bytes,
      (stroke) => edit('Paint forest', (d) => setNodes(d, [...nodes(d), ...stroke])),
      () => (layout ? nodes(layout).filter((n) => n.model).length : 0),
      () => (stopPainting = undefined),
    );
  }
  async function pull() {
    const report = await sync.pull(p);
    for (const u of report.updated) log('Saved from ' + u.editor + ' · ' + u.name);
    for (const s of report.notes) log(s, undefined, 'warning');
    if (report.conflicts.length) warn('Two versions need review. Open project files to choose.');
  }
  function run(fn: () => Promise<unknown>) {
    if (playing) return;
    pending++;
    el('saved').textContent = 'Saving…';
    document.body.setAttribute('aria-busy', 'true');
    queue = queue.then(async () => {
      let failed = false;
      const doc = current, from = p.manifest.documents[doc]?.hash, before = [...selected];
      try {
        await fn();
        const to = p.manifest.documents[doc]?.hash;
        if (layout && current === doc && from && to && from !== to && !restored) {
          const after = [...selected];
          if (before.length !== after.length || before.some((id, i) => id !== after[i])) {
            trail.record({ doc, from, to, before, after });
            reveal = after.length > 0;
          }
        }
      } catch (e) {
        failed = true;
        error(e);
      }
      try {
        await draw();
      } catch (e) {
        failed = true;
        error(e);
      }
      restored = undefined;
      reveal = false;
      if (--pending === 0) {
        el('saved').textContent = failed ? 'Check console' : '✓ Saved';
        document.body.removeAttribute('aria-busy');
        if (nextPage) {
          const page = nextPage;
          nextPage = undefined;
          location.assign(page);
        }
      }
    });
  }
  window.addEventListener('beforeunload', (e) => {
    enter();
    if (pending) e.preventDefault();
  });
  const commit: Commit = async (title, change) => {
    const save = await p.commit(title, change);
    if (save.changed) log(title, designer.active ? designer.current : selected.values().next().value);
    if (save.conflicts.length) warn('Both versions were saved. Review the copies in project files.');
    for (const s of save.notes) log(s, undefined, 'warning');
  };
  const edit: Edit = (title, change, committed) => {
    const id = current;
    run(() =>
      commit(title, async (draft) => {
        const d = (await draft.read(id)) as Layout;
        change(d);
        setNodes(d, nodes(d));
        if (nodes(d).some(kitItem)) saved(structuredClone(d));
        await draft.write(id, d);
      }).then(committed),
    );
  };
  const designer = new Designer(
    el('view'),
    el('rows'),
    fields,
    search,
    (title, change) => {
      const id = current;
      run(() =>
        commit(title, async (draft) => {
          const d = (await draft.read(id)) as HudDocument;
          change(d);
          await draft.write(id, d);
        }),
      );
    },
    drawer,
    log,
    panel,
  );
  const components = new Components(
    p,
    run,
    () => {
      // A later tap on Inspect (or another drawer) wins over this edit's request to show the viewport.
      const revision = drawerRevision;
      return (target) => {
        if (target.document) current = target.document;
        if (target.select !== undefined) {
          jump = target.select;
          selected = new Set(jump ? [jump] : []);
        }
        if ((target.document || target.select) && revision === drawerRevision) drawer();
      };
    },
    visit,
    warn,
    log,
  );
  const surface = surfaceTool({
    ...view.surface,
    toggle(on) {
      if (on) {
        stopPainting?.();
        view.endPatrol();
      }
      view.surface.toggle();
    },
    openable: () => !!layout && !playing && !designer.active,
    allowed: () => !!layout && !playing && !pending && !designer.active,
    selection: () => [...selected],
    choose(ids) {
      selected = new Set(ids);
      tree();
      inspect();
      view.mark(selected);
    },
    commit(poses) {
      if (components.active) components.placeOnSurface(poses);
      else edit('Place on surface', (d) => applyPoses(nodes(d), poses));
    },
  });
  function move(x: number, z: number) {
    if (components.active && layout) return components.move(new Set(selected), x, z);
    const ids = new Set(selected);
    edit('Move selection', (d) => {
      for (const { n, position } of movedPositions(d, ids, x, z)) n.position = position;
    });
  }
  function add(list: Item[], tree = false) {
    if (components.active) return warn('Open a scene or world to place models.');
    if (!layout) {
      warn('Open a scene or world first.');
      return;
    }
    if ('tiles' in layout) {
      list[0].position[0] = layout.spawn[0];
      list[0].position[2] = layout.spawn[1];
      if (tree) {
        // Keep the spawn clear even on the last tile.
        const [x, z] = layout.spawn;
        const [tx, tz] = tileAt(x, z);
        const terrain = layout.tiles.find((t) => t.x === tx && t.z === tz)?.terrain;
        const offset = x > tx * tileSize ? -4 : 4;
        list[0].position = [x + offset, groundAt(terrain, x + offset - tx * tileSize, z - tz * tileSize), z];
      }
    }
    edit('Add ' + label(list[0]), (d) => {
      setNodes(d, [...nodes(d), ...list]);
      selected = new Set([list[0].id]);
      jump = list[0].id;
    });
    drawer();
  }
  function copySelection() {
    if (!layout || components.active || !selected.size) return;
    clipboard = { document: current, items: structuredClone(subtree(layout, selected)), copies: 0, offset: view.copyOffset() };
    pasteButton.hidden = false;
    const here = fields.querySelector<HTMLButtonElement>('[aria-label="Paste copied objects"]');
    if (here) here.disabled = false;
    log('Copied ' + selected.size + ' to this scene');
  }
  function pasteSelection() {
    const source = clipboard;
    if (!source || source.document !== current || !layout || components.active) return;
    drawer();
    let copies: string[];
    edit('Paste selection', d => {
      copies = paste(d, source.items, source.offset * (source.copies + 1));
    }, () => {
      if (!copies.length) return warn('A scene can have only one goal.');
      selected = new Set(copies);
      source.copies++;
    });
  }
  function duplicateSelection() {
    drawer();
    const ids = new Set(selected);
    const offset = view.copyOffset();
    let copies: string[];
    edit('Duplicate selection', (d) => {
      copies = duplicate(d, ids, offset);
    }, () => {
      if (!copies.length) return warn('A scene can have only one goal.');
      selected = new Set(copies);
    });
  }
  async function remove() {
    if (!layout || !selected.size) return;
    if (components.active) return components.remove([...selected][0]);
    const ids = new Set(selected),
      all = subtree(layout, ids);
    const children = all.length - ids.size;
    const refs = all.filter((n) => n.model || n.figure).length;
    const ok = await choose(
      'Delete ' + all.length + ' objects?',
      children + ' nested · ' + refs + ' model links. The files stay in Assets.',
      [{ label: 'Delete objects', value: true, danger: true }],
    );
    if (ok)
      edit('Delete selection', (d) => {
        const removed = subtree(d, ids);
        // Use stable IDs because the editor reads a fresh snapshot for every commit.
        const gone = new Set(removed.map((n) => n.id));
        setNodes(
          d,
          nodes(d).filter((n) => !gone.has(n.id)),
        );
        selected.clear();
      });
  }
  function select(id: string, more = false) {
    if (!layout || playing) return;
    const extend = !components.active && (more || multi);
    if (!extend) selected.clear();
    if (extend && selected.has(id)) selected.delete(id);
    else selected.add(id);
    tree();
    inspect();
    view.mark(selected);
    reframe();
  }
  const multiple = button('Select several', () => {
    multi = !multi;
    multiple.setAttribute('aria-pressed', String(multi));
  });
  multiple.setAttribute('aria-pressed', 'false');
  const pasteButton = button('Paste', pasteSelection, 'Paste selection');
  pasteButton.hidden = true;
  search.after(multiple, pasteButton);
  // Reuse the hierarchy across transforms and undo. Buttons retain an ID, never an old document.
  type Row = { id: string; title: string; depth: number; kind: string; instance: Item['instance']; button: HTMLButtonElement };
  let treeRows: Row[] = [];
  function tree() {
    const query = search.value.trim(), needle = query.toLowerCase(),
      rows = el('rows'),
      top = el('tree').scrollTop;
    const buttons: HTMLButtonElement[] = [];
    const next: Row[] = [];
    let unchanged = true;
    for (const { node: n, depth } of sceneRows(layout ? nodes(layout).filter((n) => !n.visualOf) : [])) {
      if (!matches(n, needle)) continue;
      const title = label(n);
      const { instance, id } = n as Item;
      const kind = (n as Item).drive ? '◉' : n.group ? '▾' : n.light ? '☼' : n.model ? '◆' : '◇';
      const held = treeRows[next.length];
      const pressed = String(selected.has(id));
      if (held && held.id === id && held.depth === depth && held.title === title && held.instance === instance && held.kind === kind) {
        if (held.button.getAttribute('aria-pressed') !== pressed) held.button.setAttribute('aria-pressed', pressed);
        buttons.push(held.button);
        next.push(held);
        continue;
      }
      unchanged = false;
      const b = make('button', title);
      next.push({ id, title, depth, kind, instance, button: b });
      const icon = make('span', instance === 'missing' ? '!' : instance ? '◈' : kind);
      icon.ariaHidden = 'true';
      if (instance) b.title = instance === 'missing' ? 'Its prefab is missing' : 'Instance of a prefab';
      if (instance === 'missing') b.classList.add('warning');
      b.prepend(icon);
      b.style.paddingLeft = 8 + Math.min(7, depth) * 14 + 'px';
      b.setAttribute('aria-pressed', pressed);
      b.dataset.node = id;
      b.onclick = (e) => {
        select(id, e.ctrlKey || e.shiftKey || e.metaKey);
        if (narrow.matches && !multi && !e.shiftKey) drawer('inspector');
        else b.focus({ preventScroll: true });
      };
      b.ondblclick = () => view.focus();
      buttons.push(b);
    }
    // A mark belongs to the world's brush file, never to scene.nodes.
    if (needle && layout && 'tiles' in layout) {
      for (const [i, mark] of (layout.marks?.decals ?? []).entries()) {
        const name = decalTitles[decalKeys.indexOf(mark.kind)] ?? 'My picture';
        const text = 'Decal ' + (i + 1) + ' · ' + name;
        if (!(text + ' ' + mark.id).toLowerCase().includes(needle)) continue;
        const b = button(text, () => showMark(mark).catch(error));
        b.dataset.decal = mark.id;
        buttons.push(b);
      }
    }
    treeRows = next;
    if (unchanged && buttons.length && buttons.length === next.length &&
        rows.contains(buttons[0]) && rows.querySelectorAll('button').length === buttons.length) return;
    if (buttons.length > 240) {
      // Leave all rows searchable and in the tab order. The browser can skip
      // layout and paint of distant groups until scrolling or focusing them.
      const groups: HTMLElement[] = [];
      for (let i = 0; i < buttons.length; i += 40) {
        const group = make('div');
        const chunk = buttons.slice(i, i + 40);
        group.style.contentVisibility = 'auto';
        group.style.containIntrinsicBlockSize = 'auto ' + chunk.length * 44 + 'px';
        group.append(...chunk);
        groups.push(group);
      }
      rows.replaceChildren(...groups);
    } else rows.replaceChildren(...buttons);
    el('tree').scrollTop = top;
    if (!buttons.length)
      rows.append(make('p', needle ? 'No objects match “' + query + '”.' : unread ? 'Nothing to show.' : !layout && !designer.active ? 'Choose a scene first.' : 'Choose ＋ Add above to place your first object.', 'inset'));
  }
  const dressPanel = new DressPanel();
  function inspect() {
    const point = layout && selected.size === 1 && nodes(layout).find(n => selected.has(n.id) && n.soundPoint);
    stopSoundPreview(point ? point.id : undefined);
    fields.replaceChildren();
    if (!layout) {
      fields.append(make('p', unread || 'Choose a scene or world.'));
      return;
    }
    const id = selected.values().next().value;
    const guard = selected.size === 1 && nodes(layout).find(n => n.id === id && n.guard);
    const wearer = !components.active && !('tiles' in layout) && selected.size === 1 &&
      nodes(layout).find(n => n.id === id && (n.figure || (n.model && !n.prize)));
    if (wearer && (wearer.outfit || view.canDress(wearer.id))) {
      const at = current;
      dressPanel.show(fields, p, wearer, view.models,
        (key, part) => edit((part ? 'Dress ' : 'Remove from ') + places[key], d => {
          setPart(nodes(d).find(n => n.id === wearer.id)!, key, part);
        }),
        (key, file) => run(async () => {
          if (!file.size || file.size > (256 << 20) || !/\.glb$/i.test(file.name)) throw Error('Choose a GLB model.');
          const data = await file.arrayBuffer();
          const name = (file.name.slice(0, -4).trim() || 'Accessory').slice(0, 100);
          const temp = 'dress-' + uid();
          await view.models.add(temp, { name, data });
          try {
            await commit('Dress ' + places[key], async draft => {
              const d = await draft.read(at) as Layout;
              const target = nodes(d).find(n => n.id === wearer.id);
              if (!target || !(target.figure || target.model)) throw Error('Select the person again.');
              const asset = await draft.addAsset('model', name, data, 'glb');
              setPart(target, key, fresh(projectRef('model', asset)));
              await draft.write(at, d);
            });
          } finally { view.models.remove(temp); }
        }));
    }
    if (guard) {
      fields.append(button('Draw patrol', () => {
        surface.off();
        stopPainting?.();
        drawer();
        el('notice').hidden = true;
        view.drawPatrol(guard.id, (x, z) => {
          const cover = coverAt(nodes(layout!), x, z);
          if (cover) return warn('“' + (cover.name ?? 'Something solid') + '” stands there. Tap open ground.');
          if (Math.max(Math.abs(x), Math.abs(z)) > 19.5) return warn('Tap within 19.5 meters of the center.');
          const offset = (v: number) => Math.round(v * 10) / 10;
          const dx = offset(x - guard.position[0]), dz = offset(z - guard.position[2]);
          if (components.active) return components.patrolStop(guard.id, dx, dz);
          edit('Add patrol stop', (d) => {
            const path = nodes(d).find(n => n.id === guard.id)!.patrolPath!;
            if (path.length >= 16) throw Error('This patrol already has 16 stops.');
            path.push([dx, dz]);
          });
        });
      }, 'Draw patrol', 'primary'));
      if (!components.active) {
        const at = current;
        figureFields(fields, p, view.models, guard.figure, ref => run(async () => {
          const figure = await fromProject(p, ref);
          await commit('Choose guard figure', async draft => {
            const d = await draft.read(at) as Layout;
            const target = nodes(d).find(n => n.id === guard.id);
            if (!target?.patrolPath) throw Error('Select the guard again.');
            if (figure) {
              if (target.outfit && figure.model !== target.figure?.model)
                checkFit(figure.model, target.outfit, view.models);
              target.figure = figure;
            } else { delete target.figure; delete target.outfit; }
            await draft.write(at, d);
          });
        }), next => edit('Adjust guard figure', d => { nodes(d).find(n => n.id === guard.id)!.figure = next; }));
        if (!guard.figure) fields.append(choice('Night uniform', [
          ['boxes', 'Boxes · quickest'], ['harbour', 'Harbor · deck jacket'],
          ['station', 'Station · night shift'], ['gatehouse', 'Gatehouse · peaked cap'],
        ], guard.watchStyle ?? 'boxes', value => edit('Change guard uniform', d => {
          const item = nodes(d).find(n => n.id === guard.id)!;
          if (isUniform(value)) item.watchStyle = value;
          else delete item.watchStyle;
        })));
        fields.append(choice('Guard details in published game', [['off', 'Hidden'], ['on', 'Show state and route']],
          layout.showWatch === true ? 'on' : 'off', value => edit('Show guard details', d => {
            if (value === 'on') d.showWatch = true;
            else delete d.showWatch;
          })));
        const count = guard.patrolPath!.length;
        fields.append(make('p', count ? count + ' of 16 stops. Returns home after the last stop.' :
          'Standing watch. Draw stops on the ground to start a round.'));
        if (count) fields.append(button('Remove last stop', () =>
          edit('Remove patrol stop', d => { nodes(d).find(n => n.id === guard.id)!.patrolPath!.pop(); })));
      }
    }
    if (components.active) return components.inspect(fields, id);
    const ids = new Set(selected);
    if (!ids.size) {
      fields.append(
        make('strong', p.manifest.documents[current].name),
        make('p', 'Select an object in the tree or view.'),
        choice('Time of day', [['day', 'Day'], ['evening', 'Evening']], layout.evening === true ? 'evening' : 'day',
          value => edit('Set time of day', d => { if (value === 'evening') d.evening = true; else delete d.evening; })),
      );
      if ('tiles' in layout) {
        fields.append(
          choice('Sea level', [['off', 'Dry land'], ['on', 'Water at 0 m']], layout.sea === true ? 'on' : 'off',
            value => edit('Set sea level', d => { if (value === 'on') d.sea = true; else delete d.sea; })),
          choice('Weather', [['off', 'Clear'], ['on', 'Coastal storm']], layout.storm === true ? 'on' : 'off',
            value => edit('Set weather', d => { if (value === 'on') d.storm = true; else delete d.storm; })),
        );
      }
      const interfaces = Object.entries(p.manifest.documents)
        .filter(([, d]) => d.kind === 'hud')
        .map(([id, d]) => [projectRef('hud', id), d.name] as [string, string]);
      if (interfaces.length || layout.hud)
        fields.append(
          choice('Play interface', [['', 'None'], ...interfaces], layout.hud ?? '', (value) =>
            edit('Set play interface', (d) => {
              if (value) d.hud = value;
              else delete d.hud;
            }),
          ),
        );
      if (!('tiles' in layout)) {
        const scores = Object.entries(p.manifest.documents)
          .filter(([, a]) => a.kind === 'music')
          .map(([id, a]) => [projectRef(a.kind, id), a.name] as [string, string]);
        fields.append(
          choice('Scene score', [['', 'None'], ...scores], String(layout.music ?? ''), (value) =>
            edit('Set scene score', (d) => {
              if ('tiles' in d) return;
              if (value) Object.assign(d, { music: value });
              else delete d.music;
            }),
          ),
        );
      }
      return;
    }
    const n = nodes(layout).find((n) => ids.has(n.id))!;
    const pasteHere = button('Paste', pasteSelection, 'Paste copied objects');
    pasteHere.disabled = clipboard?.document !== current;
    fields.append(
      line(
        button('Earlier', () => edit('Reorder', (d) => reorder(d, ids, -1))),
        button('Later', () => edit('Reorder', (d) => reorder(d, ids, 1))),
        button('Delete', remove, '', 'danger'),
      ),
      line(button('Duplicate', duplicateSelection), button('Copy', copySelection, 'Copy selection'), pasteHere),
    );
    if (ids.size === 1) {
      if (n.soundPoint || kitItem(n)) return properties(fields, p, layout, n, edit, view.previewTransform);
      if (n.model) {
        fields.append(button('Turn 90°', () => {
          edit('Turn model', (d) => {
            const target = nodes(d).find(o => o.id === n.id)!;
            const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
            target.rotation = turn.multiply(new Quaternion().fromArray(target.rotation)).normalize().toArray();
          });
          drawer();
        }));
        fields.append(numberField('Age original finish (%)', (n.variation?.wear ?? 0) * 100, percent => {
          edit('Age original finish', (d) => {
            const target = nodes(d).find(o => o.id === n.id)!;
            target.variation = {tint:'#ffffff', brightness:1, ...target.variation, wear:percent/100};
          });
        },1,0,100));
      }
      if (!n.group && !n.light) fields.append(button('Material shelf', () => {
        drawer();
        const doc = current;
        run(async () => {
          el('saved').textContent = 'Preview';
          const result = await (await import('./finish')).finishShelf(p, view, n.id);
          el('saved').textContent = 'Saving…';
          if (!result) return;
          await commit('Apply material', async (draft) => {
            const data = (await draft.read(doc)) as Layout;
            const target = nodes(data).find((o) => o.id === result.id);
            if (!target) throw Error('The object was removed.');
            delete target.preset;
            if (result.coats) target.surface.coats = result.coats;
            else delete target.surface.coats;
            if (result.preset) await draft.add('material', result.preset.id, result.preset);
            await draft.write(doc, data);
          });
        });
      }, '', 'primary'));
      fields.append(button(n.effect ? 'Edit ' + (typeof n.effect.name === 'string' ? n.effect.name.toLowerCase() : 'effect') : 'Effects designer', () => {
        drawer();
        const doc = current;
        run(async () => {
          el('saved').textContent = 'Preview';
          const result = await (await import('../effects/editor')).designFire(n.effect, label(n));
          if (result === undefined) return;
          el('saved').textContent = 'Saving…';
          await commit(result ? 'Attach effect' : 'Remove effect', async (draft) => {
            const data = (await draft.read(doc)) as Layout;
            const target = nodes(data).find(o => o.id === n.id);
            if (!target) throw Error('The object was removed.');
            if (result) target.effect = result;
            else {
              delete target.effect;
              delete target.effectRule;
            }
            await draft.write(doc, data);
          });
        });
      }));
      properties(fields, p, layout, n, edit, view.previewTransform);
    }
    else
      fields.append(
        make('strong', ids.size + ' selected'),
        line(
          button('← X', () => move(-0.5, 0)),
          button('X →', () => move(0.5, 0)),
          button('− Z', () => move(0, -0.5)),
          button('+ Z', () => move(0, 0.5)),
        ),
      );
    fields.append(
      button('Clear selection', () => {
        selected.clear();
        multi = false;
        multiple.setAttribute('aria-pressed', 'false');
        view.mark(selected);
        tree();
        inspect();
      }),
    );
  }
  function visit(id: string, at?: string, object?: string) {
    const entry = p.manifest.documents[id];
    if (!entry) {
      warn('This document is no longer in the project.');
      return;
    }
    enter();
    drawer();
    if (entry.kind === 'model-setup') {
      run(async () => {
        const ref = (await p.read<{ source: string }>(id)).source;
        await (await import('../motion/setup')).editSetup(p, parseProjectRef(ref)!.id);
      });
      return;
    }
    if(entry.kind==='logic'){
      run(async()=>(await import('../logic/editor')).editLogic(p,id));
      return;
    }
    if(entry.kind==='behavior'){
      const names=layout?nodes(layout).filter(n=>n.behavior?.ref===projectRef('behavior',id)).map(n=>n.name??n.id):[];
      run(async()=>(await import('../behavior/editor')).editBehavior(p,id,undefined,names));
      return;
    }
    if (entry.kind === 'motion') {
      run(async () => (await import('../motion/editor')).editMotion(p, id));
      return;
    }
    if (!localKinds.includes(entry.kind)) {
      run(async () => {
        if (entry.kind === missionKind || entry.kind === 'studio-story') {
          nextPage = new URL('./project.html?id=' + p.id + '&mission=' + id, location.href);
          return;
        }
        const r = await sync.open(p, id);
        if (!('url' in r)) throw Error('This editor has other changes. Open project files to review them.');
        const to = new URL(r.url, location.href);
        to.searchParams.set('workspace', p.id);
        if (current) to.searchParams.set('source', current);
        nextPage = to;
      });
      return;
    }
    run(async () => {
      current = id;
      selected.clear();
      if (at) {
        const match = /^(?:tiles\[(\d+)\]\.)?nodes\[(\d+)\]/.exec(at);
        if (match) {
          const data = await p.read<Layout>(id);
          object = ('tiles' in data ? data.tiles[Number(match[1])] : data).nodes[Number(match[2])]?.id;
        }
      }
      jump = object ?? '';
    });
  }
  function create(kind: string, name: string, data: unknown) {
    run(() =>
      commit('Create ' + name, async (draft) => {
        current = await draft.add(kind, name, data);
        if (kind !== 'hud' && !draft.manifest.entry) draft.set({ entry: projectRef(kind, current) });
      }),
    );
  }
  /** Why the current document can't be shown, when it can't. */
  let unread = '';
  const shown = () => [current, designer.active ? designer.current : [...selected].join()].join('/');
  /** The field somebody is typing in, until the text is entered. */
  let typing: { input: Element; at: string } | undefined;
  /** The inspector has something newer to show once they are done. */
  let stale = false;
  fields.addEventListener('input', (e) => (typing = { input: e.target as Element, at: shown() }));
  fields.addEventListener('change', () => (typing = undefined), { capture: true });
  fields.addEventListener('focusout', () => {
    typing = undefined;
    if (stale)
      setTimeout(async () => {
        await calm();
        if (stale && !pending) panel();
      });
  });
  /** Enter what is in the field now. The page may be about to go. */
  function enter() {
    if (typing) (typing.input as HTMLElement).blur();
  }
  /** Draw the inspector again. A field stays as it is while somebody types in it, and the focus where it is. */
  function panel() {
    const was = document.activeElement;
    stale = typing?.input === was && typing.at === shown();
    if (stale) return;
    const name = was && fields.contains(was) ? was.getAttribute('aria-label') : null;
    if (designer.active) designer.inspect();
    else inspect();
    if (name) fields.querySelector<HTMLElement>('[aria-label="' + CSS.escape(name) + '"]')?.focus({ preventScroll: true });
  }
  // A click is lost when its button is replaced between the press and the release.
  let pressed = false,
    released: (() => void)[] = [];
  const release = () => {
    if (!pressed) return;
    pressed = false;
    // After the click that follows it.
    setTimeout(() => {
      for (const go of released.splice(0)) go();
    });
  };
  window.addEventListener('pointerdown', (e) => (pressed = e.button === 0), { capture: true });
  for (const type of ['pointerup', 'pointercancel', 'dragend']) window.addEventListener(type, release, { capture: true });
  window.addEventListener('blur', release);
  window.addEventListener('pagehide', release);
  document.addEventListener('visibilitychange', () => document.hidden && release());
  for (const type of ['touchcancel', 'touchend'] as const)
    window.addEventListener(type, (e) => !e.touches.length && release(), { capture: true });
  // The list of a select may keep the release to itself.
  window.addEventListener('change', (e) => e.target instanceof HTMLSelectElement && release(), { capture: true });
  window.addEventListener('pointermove', (e) => !e.buttons && release(), { capture: true });
  /** When nobody holds a button or drags. */
  const calm = () => (pressed ? new Promise<void>((go) => released.push(go)) : undefined);
  let knownBroken = new Set<string>();
  async function draw() {
    await calm();
    const m = p.manifest;
    manager.replaceChildren(make('span', narrow.matches ? 'Files · Publish' : '‹ Files & publish'), make('span', ' · ' + m.name));
    manager.title = 'Project files and publishing · ' + m.name;
    manager.setAttribute('aria-label', 'Files & publish · ' + m.name);
    document.title = m.name + ' · Fresnel Studio';
    for (const [id, title] of [
      ['undo', p.undoLabel],
      ['redo', p.redoLabel],
    ]) {
      const b = el<HTMLButtonElement>(id!);
      b.disabled = !title;
      b.title = title ?? 'Nothing here';
    }
    const entries = Object.entries(m.documents).filter(
      ([, d]) => localKinds.includes(d.kind) || d.kind === 'motion' || d.kind==='logic' || d.kind==='behavior' || d.kind===missionKind || d.kind==='studio-story' || sync.editorFor(d.kind),
    );
    const local = entries.filter(([, d]) => localKinds.includes(d.kind));
    // A game that starts with a mission is edited here in the mission's own scene.
    if ([missionKind,'studio-story'].includes(m.documents[current]?.kind))
      current = parseProjectRef((await p.read<{ scene: string }>(current).catch(() => undefined))?.scene)?.id ?? '';
    if (!local.some(([id]) => id === current)) current = local[0]?.[0] ?? '';
    const changed = lastId !== current;
    lastId = current;
    docs.replaceChildren(
      ...entries
        .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        .map(([id, d]) => new Option(d.name, id)),
    );
    if (!current) docs.prepend(new Option('Select document', ''));
    docs.value = current;
    params.set('doc', current);
    history.replaceState(null, '', url);
    await shelf.sync(current);
    const kind = current ? m.documents[current].kind : '';
    let hud: HudDocument | undefined, next: Layout | undefined;
    unread = '';
    try {
      next = await components.load(kind === 'entities' ? current : '');
      if (kind === 'hud') hud = await p.read<HudDocument>(current);
      else if (current) next ??= saved(await p.read<Layout>(current));
    } catch (e) {
      await components.load('');
      next = undefined;
      unread = e instanceof Error ? e.message : String(e);
      if (changed) log(m.documents[current].name + ' · ' + unread, undefined, 'error');
    }
    await calm();
    const focused = document.activeElement;
    if (changed || !next) {
      view.endPatrol();
      stopPainting?.();
      surface.off();
    }
    else surface.cancel();
    layout = next;
    el('unread').hidden = !unread;
    if (unread)
      el('unread').replaceChildren(
        make('h1', m.documents[current].name + ' can’t be shown'),
        make('p', unread),
        make('p', 'It is kept as it is. Undo, or choose another document.'),
      );
    if (changed) {
      multi = false;
      multiple.setAttribute('aria-pressed', 'false');
    }
    search.placeholder = hud ? 'Find a widget' : 'Name or kind · light, decal, person';
    multiple.hidden = !!hud || components.active;
    pasteButton.hidden = !layout || components.active || clipboard?.document !== current;
    el('backend').hidden = !!hud;
    el('focus').hidden = !!hud;
    el('decals').hidden = !layout || !('tiles' in layout) || !!hud;
    el('surface').hidden = !layout || !!hud;
    el('add').setAttribute('aria-label', hud ? 'Add widget' : components.active ? 'Add entity' : 'Add object');
    if (changed && focused !== search) search.value = '';
    const restoreWidget =
      focused instanceof HTMLElement && el('view').contains(focused) ? focused.dataset.widget : undefined;
    if (hud) treeRows = [];
    designer.show(hud, changed, jump);
    if (restoreWidget && !changed)
      el('view')
        .querySelector<HTMLElement>('[data-widget="' + CSS.escape(restoreWidget) + '"]')
        ?.focus({ preventScroll: true });
    el('welcome').hidden = !!current;
    canvas.hidden = !layout;
    play.disabled = !layout && !hud;
    el<HTMLButtonElement>('focus').disabled = !layout;
    el<HTMLButtonElement>('add').disabled = !layout && !hud;
    score = undefined;
    playHud = undefined;
    if (layout) {
      if (layout.hud) {
        const r = parseProjectRef(layout.hud);
        if (r && m.documents[r.id]?.kind === 'hud') playHud = await p.read<HudDocument>(r.id);
        else log('Interface missing', undefined, 'warning');
      }
      if (!('tiles' in layout) && layout.music) {
        const r = parseProjectRef(layout.music);
        if (!r) score = layout.music;
        else if (p.manifest.documents[r.id]) score = await p.read<MusicDef>(r.id);
        else log('Scene score missing', undefined, 'warning');
      }
      const all = nodes(layout);
      if (changed) {
        selected = new Set(all[0] ? [all[0].id] : []);
      }
      if (restored) selected = new Set(restored);
      else if (jump) selected = new Set([jump]);
      const present = new Set(all.map((n) => n.id));
      selected = new Set([...selected].filter((id) => present.has(id)));
      if (reveal && search.value && all.some(n => selected.has(n.id) && !matches(n, search.value.trim().toLowerCase())))
        search.value = '';
      view.show(layout, selected, changed || (!!jump && !reveal), changed && !jump);
      if (reveal) view.ensureVisible();
      decalPanel?.refresh();
      jump = '';
      for (const n of all)
        if (n.model && !view.models.has(n.model)) log('Missing model · ' + label(n), n.id, 'error');
    }
    // Once, not again with every change that leaves it as it is.
    const broken = new Set(shelf.refs.filter(isBroken).map((r) => r.name));
    for (const name of broken) if (!knownBroken.has(name)) log('Broken reference · ' + name, undefined, 'warning');
    knownBroken = broken;
    if (!hud) {
      tree();
      if (reveal || changed) revealRow();
      panel();
    } else {
      selected.clear();
      jump = '';
    }
    shelf.showRequested();
  }
  const layer = make('div', '', 'gameHud');
  el('view').append(layer);
  new ResizeObserver(() => {
    const pad = el('pad');
    if (!pad.hidden) layer.style.bottom = pad.offsetHeight + 14 + 'px';
  }).observe(el('pad'));
  let playHud: HudDocument | undefined, overlay: ReturnType<typeof mountHud> | undefined;
  let score: MusicDef | undefined, soundtrack: SceneMusic | undefined;
  let monitor:import('../logic/editor').SignalMonitor|undefined;
  let liveItems:Item[]=[];
  const liveCode=el<HTMLButtonElement>('liveCode');
  liveCode.onclick=async()=>{
    if(!playing||!layout)return;
    const active=liveItems.filter(n=>n.behavior);
    const refs=[...new Set(active.map(n=>n.behavior!.ref))];
    const ref=refs.length===1?refs[0]:await choose('Edit in Play','Choose a behavior.',refs.map(r=>({value:r,label:p.manifest.documents[parseProjectRef(r)!.id].name})));
    if(!ref)return;
    try{
      const graph=active.find(n=>n.behavior?.ref===ref)?.behavior?.program.graph;
      if(graph&&monitor){
        await (await import('../logic/editor')).editLogic(p,parseProjectRef(ref)!.id,{monitor,file:graph});
        canvas.focus();
        return;
      }
      const objects=active.filter(n=>n.behavior!.ref===ref).map(n=>n.name??n.id);
      const result=await (await import('../behavior/editor')).editBehavior(p,parseProjectRef(ref)!.id,view.replaceBehavior,objects);
      if(result!==undefined){changedDuringPlay=true;log(result);warn(result);}
    }catch(e){error(e);}
    canvas.focus();
  };
  /** The preview's arrows. Each lets go when play ends. */
  let held: (() => void)[] = [];
  function stop() {
    if (!playing) return;
    for (const end of held) end();
    held = [];
    overlay?.dispose();
    overlay = undefined;
    el('telemetry').hidden = false;
    if (designer.active) designer.stop();
    else view.stop();
    soundtrack?.dispose();
    soundtrack = undefined;
    playing = false;
    liveCode.hidden=true;monitor=undefined;liveItems=[];
    document.body.classList.remove('playing');
    play.textContent = '▶ Play';
    el('pad').hidden = true;
    for (const id of ['tree', 'inspector', 'assets', 'toolbar']) el(id).inert = false;
    if (changedDuringPlay) {
      changedDuringPlay = false;
      run(() => p.refresh());
    }
    log('Stopped · returned to edit');
    play.focus();
  }
  /** The gold gate ends the run here as it does in the published game. */
  function finish(seconds: number, message?: string) {
    if (!playing) return;
    view.pause(true);
    const result = make('div', '', 'courseHint');
    result.setAttribute('role', 'status');
    result.tabIndex = -1;
    if (message) view.winSound();
    result.append(make('strong', message || 'Finish · ' + seconds.toFixed(1) + ' s'));
    const again = button('Again', () => {
      stop();
      void start();
    }, '', 'primary');
    const pad = el('pad');
    const edit = button('Edit', stop);
    // The finger that held Forward lets go over one of these. Only a press that began here counts.
    for (const b of [again, edit]) {
      let pressed = false;
      b.addEventListener('pointerdown', () => (pressed = true));
      b.addEventListener('click', (e) => e.detail && !pressed && e.stopImmediatePropagation(), true);
    }
    pad.replaceChildren(result, again, edit);
    pad.hidden = false;
    // Not the button itself: Space is the handbrake, and somebody may be holding it.
    result.focus();
    log('Finish · ' + seconds.toFixed(1) + ' s');
  }
  let asking = false;
  async function start() {
    if (playing) {
      stop();
      return;
    }
    if (pending) {
      void queue.then(start);
      return;
    }
    if (!layout && !designer.active) return;
    try {
      const approvedLayout=layout;
      const route:import('../logic/session').Route={};
      view.endPatrol();
      if (layout && !('tiles' in layout)) checkGuards(nodes(layout));
      if(components.active&&components.codeIssue)throw Error(components.codeIssue);
      if(components.active&&layout&&nodes(layout).some(n=>n.behavior)){
        // A second tap on Play must not put a second question on top of the first.
        if(asking)return;
        asking=true;
        try{
          liveItems=nodes(layout);
          let approval=liveItems;
          if(liveItems.some(n=>n.behavior?.program.graph)){
            const {targets,allItems}=await import('../logic/session');
            monitor=new (await import('../logic/editor')).SignalMonitor();
            route.trace=monitor.send;
            route.entered=(name,scene)=>{
              liveItems=nodes(scene);
              liveCode.hidden=!liveItems.some(n=>n.behavior);
              liveCode.textContent=liveItems.some(n=>n.behavior?.program.graph)?'Wires':'Code';
            };
            if(targets(layout).size){
              const snapshot=p.contents();
              snapshot.manifest.entry=projectRef('entities',current);
              const game=JSON.parse((await (await import('../publish/game')).prepareGame(snapshot)).json) as import('../publish/game').Game;
              route.first=game.first;
              route.stages=game.stages;
              approval=allItems(layout,game.stages);
            }
          }
          if(!await (await import('../behavior/permission')).permit(p.id,approval))return;
        }finally{
          asking=false;
        }
        if(pending||playing||approvedLayout!==layout)return;
        liveCode.textContent=liveItems.some(n=>n.behavior?.program.graph)?'Wires':'Code';
        liveCode.hidden=false;
      }
      drawer();
      stopPainting?.();
      surface.off();
      // What it says about editing would cover the game.
      el('notice').hidden = true;
      stopSoundPreview();
      playing = true;
      void checkpoint(p, 'Play', (message) => {
        warn(message);
        log(message, undefined, 'warning');
      });
      play.textContent = '■ Stop';
      document.body.classList.add('playing');
      for (const id of ['tree', 'inspector', 'assets', 'toolbar']) el(id).inert = true;
      if (designer.active) {
        designer.play();
        log('Play interface');
        return;
      }
      let course = layout && courseOf(layout);
      const entered=route.entered;
      if(entered)route.entered=(name,scene)=>{
        course=courseOf(scene);
        entered(name,scene);
      };
      const trail = course && !course.car;
      let testing = false,
        over = false;
      const lost = make('span');
      const car = await view.start(score, (values, at) => {
        overlay?.update(values);
        if (!course || testing || over) return;
        if (at.respawned) course.restart();
        const state = course.step(at);
        if (state === 'finish') {
          over = true;
          queueMicrotask(() => finish(at.seconds, course?.goal.winText));
        } else if (state === 'away') {
          view.home();
          lost.textContent = 'That was the edge. Back at the start.';
        }
      }, undefined, undefined, components.active, !!trail,route);
      if (car === undefined) return;
      if (score) {
        soundtrack = new SceneMusic(score);
        void soundtrack.pause(false).catch(error);
      }
      const pad = el('pad');
      pad.hidden = false;
      pad.replaceChildren();
      if (course) {
        const hint = make('div', '', 'courseHint');
        const touch = matchMedia('(pointer: coarse)').matches;
        if (course.goal.winText || course.goal.required) {
          hint.append(make('strong', course.goal.required
            ? 'Find ' + course.goal.required + ' and reach the gold goal' : 'Reach the gold goal'));
        } else if (car) {
          hint.append(
            make('strong', 'Drive through the gold gate'),
            make('span', touch ? 'Hold ↑ to drive · ↓ brake · ◀ ▶ steer' : 'W drive · S brake · A D steer · Space handbrake'),
          );
        } else if (course.guarded) {
          hint.append(make('strong', 'Slip past the guards to the gold gate'));
        } else {
          hint.append(
            make('strong', 'Walk to the gold finish'),
            make('span', 'The wooden gate opens as you approach.'),
            make('span', (touch ? 'Hold ↑' : 'Hold W') + ' to walk and start the clock.'),
          );
        }
        hint.append(lost);
        pad.append(hint);
      }
      for (const [name, code] of [
        ['◀', car ? 'KeyA' : 'ArrowLeft'],
        ['▶', car ? 'KeyD' : 'ArrowRight'],
        ['↓', 'KeyS'],
        ['↑', 'KeyW'],
      ]) {
        const b = button(
          name,
          () => {},
          code === 'KeyW' ? 'Forward' : code === 'KeyS' ? 'Back' : name === '◀' ? 'Left' : 'Right',
        );
        held.push(hold(b, (down) => view.key(code, down)));
        pad.append(b);
      }
      if (car)
        pad.append(
          button('Test turn', () => {
            testing = true;
            view.restart(true);
            canvas.focus();
          }),
          button('Reset', () => {
            testing = false;
            course?.restart();
            view.restart(false);
            canvas.focus();
          }),
        );
      else if (layout && !('tiles' in layout)) pad.append(button('Collisions', view.inspect));
      if (playHud) {
        el('telemetry').hidden = true;
        overlay = mountHud(layer, playHud, {
          state: { music: !!soundtrack, vibration: false },
          onPage: (page) => {
            const menu = page !== 'hud';
            pad.hidden = menu;
            layer.style.bottom = menu ? '0' : pad.offsetHeight + 14 + 'px';
            view.pause(menu);
            if (!menu) canvas.focus();
          },
          onAction: (w, state) => {
            if (w.binding === 'music' && w.action === 'toggle') void soundtrack?.pause(!state.music).catch(error);
            log('Interface · ' + w.id);
          },
        });
      }
      log('Play · ' + p.manifest.documents[current].name);
    } catch (e) {
      stop();
      error(e);
    }
  }
  play.onclick = start;
  el('focus').onclick = () => view.focus();
  search.oninput = () => (designer.active ? designer.tree() : tree());
  docs.onchange = () => visit(docs.value);
  el('clear').onclick = () => el('logs').replaceChildren();
  function track() {
    run(async () => {
      const response = await fetch('../studio-samples/rally.glb');
      if (!response.ok) throw Error('The track car could not load.');
      const data = await response.arrayBuffer();
      await commit('Create test track', async (draft) => {
        const model = await draft.addAsset('model', 'Rally GT', data, 'glb');
        const scene = provingGround();
        const car = scene.nodes[0];
        delete car.group;
        car.model = projectRef('model', model);
        scene.nodes = scene.nodes.filter((n) => n.parent !== car.id);
        current = await draft.add('scene', 'Test track', scene);
        if (!draft.manifest.entry) draft.set({ entry: projectRef('scene', current) });
      });
    });
  }
  el('sample').onclick = track;
  el('ground').onclick = () => {
    create('scene', 'Open ground', {version: 1, nodes: []});
    warn(narrow.matches ? 'Open Tree, then ＋ Add to place a house or tree.' : 'Choose ＋ Add in Hierarchy to place a house or tree.');
  };
  el('new').onclick = async () => {
    const kind = await choose('New document', '', [
      { label: 'Test track', value: 'track' },
      { label: 'Park walk', value: 'park', note: 'Animate a character and replace the bench' },
      { label: 'Blank scene', value: 'scene' },
      { label: 'Trail valley', value: 'world' },
      { label: 'Coastal island', value: 'island', note: 'Nine tiles, a jetty and a beacon' },
      { label: 'Building designer', value: 'building', note: 'Shape and save a house, shop or tower' },
      { label: 'Animal designer', value: 'animal', note: 'Breed, coat and six motions' },
      { label: 'Vehicle designer', value: 'vehicle', note: 'Shape, test drive and save a vehicle' },
      { label: 'Tree designer', value: 'trees', note: 'Grow an editable model from a seed' },
      { label: 'Three trees', value: 'grove', note: 'Walk through a grove and paint more trees' },
      { label: 'HUD & menu', value: 'hud', note: 'Race display and settings' },
      { label: 'Blank interface', value: 'blank' },
      { label: 'Fleet workshop', value: 'fleet', note: 'Shared vehicle and police variant' },
      { label: 'Night watch', value: 'watch', note: 'Slip past two guards to the gold gate' },
      { label: 'Lift ride', value: 'lift', note: 'Step on a platform and edit its script' },
      { label:'Bell walk',value:'bell',note:'Wire a rising gate without code' },
      { label:'Logic graph',value:'logic',note:'Connect events and actions for a Behavior' },
      { label: 'Key walk', value:'keygate',note:'A gate prefab, a key and editable TypeScript' },
      { label: 'TypeScript behavior', value:'behavior',note:'Write a component in the project' },
      { label: 'Motion graph', value: 'motion', note: 'States, blends and imported clips' },
      { label: 'Component scene', value: 'entities' },
    ]);
    if (kind === 'island') {
      const name = await ask('New world', 'Name', 'Coastal island', 'Create');
      if (name) create('world', name, islandWorld(name));
      return;
    }
    if (kind === 'building') return design(undefined, true);
    if (kind === 'animal') return design(undefined,'animal');
    if (kind === 'vehicle') return design(undefined,'vehicle');
    if (kind === 'trees') return design();
    if (kind === 'grove') return run(async () => {
      const { threeTrees } = await import('../trees/sample');
      await commit('Grow three trees', async (d) => { current = await threeTrees(d); });
    });
    if (kind === 'motion') return run(async () => (await import('../motion/editor')).editMotion(p));
    if (kind === 'watch') return components.watch();
    if (kind === 'lift') return components.lift();
    if(kind==='bell')return components.bell();
    if(kind==='logic')return run(async()=>(await import('../logic/editor')).editLogic(p));
    if(kind==='keygate')return components.gate();
    if(kind==='behavior')return run(async()=>(await import('../behavior/editor')).editBehavior(p));
    if (kind === 'park') return components.park();
    if (kind === 'fleet' || kind === 'entities') return components.create(kind === 'fleet');
    if (kind === 'hud' || kind === 'blank') {
      const name = await ask('New interface', 'Name', kind === 'hud' ? 'Rally HUD' : 'Interface', 'Create');
      if (name) create('hud', name, kind === 'hud' ? rallyHud() : { version: 1, widgets: [] });
    } else if (kind === 'track') track();
    else if (kind) {
      const name = await ask('New ' + kind, 'Name', kind === 'world' ? 'Trail valley' : 'Scene', 'Create');
      if (name)
        create(kind, name, kind === 'world' ? { version: 1, ...sampleWorld(), name } : { version: 1, nodes: [] });
    }
  };
  // Import and place is one Undo step. The Files panel still accepts
  // library-only imports, including recordings and other documents.
  function importHere(file: File) {
    const doc = current;
    const revision = drawerRevision;
    run(async () => {
      if (!file.size || file.size > (256 << 20) || !/\.glb$/i.test(file.name)) throw Error('Choose a GLB model.');
      const data = await file.arrayBuffer();
      const name = (file.name.slice(0, -4).trim() || 'Model').slice(0, 100);
      const n = box(uid());
      n.name = name;
      const temporary = 'preview-' + n.id;
      await view.models.add(temporary, { name, data });
      try {
        const position = view.modelPosition(temporary);
        await commit('Import and place ' + name, async draft => {
          const d = await draft.read(doc) as Layout;
          if ('tiles' in d) {
            const [x, z] = d.spawn;
            const [tx, tz] = tileAt(x, z);
            const terrain = d.tiles.find(t => t.x === tx && t.z === tz)?.terrain;
            n.position = [x, groundAt(terrain, x - tx * tileSize, z - tz * tileSize), z];
          } else if (position) n.position = position;
          n.model = projectRef('model', await draft.addAsset('model', name, data, 'glb'));
          setNodes(d, [...nodes(d), n]);
          await draft.write(doc, d);
        });
      } finally {
        view.models.remove(temporary);
      }
      selected = new Set([n.id]);
      if (revision === drawerRevision) drawer();
    });
  }
  el('add').onclick = async () => {
    if (designer.active) return designer.add();
    if (components.active) return components.add();
    const kind = await choose(
      'Add object',
      layout && !('tiles' in layout) ? 'Choose Guard for a walking person or Collectible for a prize.' : '',
      ['Box', 'House', 'Car', 'Light', 'Pine', 'Rock', 'Import GLB here', ...(layout && !('tiles' in layout) ? ['Guard', 'Sound point', 'Collectible', 'Gate', 'Goal'] : [])].map((label) => ({ label, value: label })),
    );
    if (!kind) return;
    el('notice').hidden = true;
    if (['Collectible', 'Gate', 'Goal'].includes(kind) && layout && !('tiles' in layout)) {
      const [x, z] = layout.spawn ?? [0, 5];
      const all = nodes(layout);
      const count = all.filter(n => n.prize).length;
      if (kind === 'Goal' && all.some(n => n.winText)) return warn('Select the existing goal to move it.');
      const n: Item = box(uid());
      const step = Math.min(count, 4);
      let distance = 3 + step * 1.6;
      n.surface = {color: '#ffbf19', metalness: .25, roughness: .32};
      if (kind === 'Collectible') {
        n.name = 'Gold';
        n.prize = 'gold';
        n.scale = [.62, .62, .62];
      } else if (kind === 'Gate') {
        n.name = 'Gate';
        n.opensAt = Math.max(1, Math.min(999, count));
        n.scale = [3.6, 2.2, .32];
        n.surface.color = '#197775';
        distance += 1;
      } else {
        n.name = 'Goal';
        n.winText = 'You made it!';
        n.scale = [3, .18, 1.35];
        distance += 4;
      }
      n.position = view.boxPosition(n, [x, z - distance < -19 ? z + distance : z - distance])!;
      if (n.prize) n.position[1] += .5;
      add([n]);
      warn(n.prize ? 'Use Inspect to choose a coin, apple or key.' : n.opensAt
        ? 'Gate added. Set how many to find in Inspect.' : 'Goal added. Write a message in Inspect.');
      return;
    }
    if (kind === 'Sound point' && layout && !('tiles' in layout)) {
      if (nodes(layout).filter(n => n.soundPoint).length >= 16) return warn('This scene already has 16 sound points.');
      const [x, z] = layout.spawn ?? [0, 5];
      warn(narrow.matches ? 'Wind chimes added. Open Inspect to listen.' : 'Wind chimes added. Choose Listen to preview.');
      const marker: Item = {
        ...box(uid()), name: 'Sound point',
        scale: [.56, .56, .56], surface: {color: '#ffb648', roughness: .4, metalness: .2},
        soundPoint: {voice: 'chime', volume: .65, radius: 18},
      };
      marker.position = view.boxPosition(marker, [x + (x > 17 ? -2 : 2), z > -15 ? z - 4 : z + 4])!;
      marker.position[1] += .8;
      add([marker]);
      return;
    }
    if (kind === 'Guard' && layout && !('tiles' in layout)) {
      const [x,z] = layout.spawn ?? [0,5];
      const [gx, , gz] = view.boxPosition({ ...box(uid()), scale: [1, 1.8, 1] },
        [x > -16 ? x - 2.4 : x + 2.4, z > -13 ? z - 5 : z + 5])!;
      add(guardAt([gx, -.5, gz]));
      warn(narrow.matches ? 'Guard added. Open Inspect → Draw patrol to make the guard walk.' : 'Guard added. Choose Draw patrol to make the guard walk.');
      return;
    }
    if (kind === 'House') {
      drawer();
      return design(undefined, true);
    }
    if (kind === 'Import GLB here') {
      const file = await pickFile('.glb,model/gltf-binary');
      if (file) importHere(file);
      return;
    }
    if (kind === 'Car') {
      const [x, , z] = view.boxPosition({ ...box(uid()), scale: [2.15, 1.3, 4.25] }) ?? [0, 0, 0];
      add(carAt([x, -0.45, z]));
      return;
    }
    const n = box(uid());
    n.name = kind;
    if (kind === 'Light') {
      n.light = { kind: 'point', intensity: 10, color: '#ffefd1' };
      n.position[1] = 2;
    }
    if (kind === 'Pine' && layout && !('tiles' in layout)) {
      const at = current;
      const [x, z] = layout.spawn ?? [0, 5];
      const count = nodes(layout).filter(o => o.name === 'Pine').length;
      const near: [number, number] = [
        Math.max(-18, Math.min(18, x + (count % 2 ? -3.5 : 3.5))),
        Math.max(-18, Math.min(18, z - 10 + 3 * Math.floor(count / 2))),
      ];
      drawer();
      run(async () => {
        const { starterPine, readTree } = await import('../trees/asset');
        const name = 'Hillside pine';
        let id: string | undefined;
        for (const [key, asset] of Object.entries(p.manifest.assets)) {
          if (asset.kind === 'model' && asset.name === name && readTree(await p.asset(key))) {
            id = key;
            break;
          }
        }
        const temporary = 'pine-' + n.id;
        const ref = id && projectRef('model', id);
        const data = id ? await p.asset(id) : await starterPine();
        const loaded = ref && view.models.has(ref);
        if (!loaded) await view.models.add(temporary, { name, data });
        try {
          n.position = view.modelPosition(loaded ? ref! : temporary, near) ?? n.position;
          await commit('Add Pine', async draft => {
            const d = await draft.read(at) as Layout;
            n.model = ref || projectRef('model', await draft.addAsset('model', name, data, 'glb'));
            setNodes(d, [...nodes(d), n]);
            await draft.write(at, d);
            selected = new Set([n.id]);
            jump = n.id;
          });
        } finally {
          if (!loaded) view.models.remove(temporary);
        }
      });
      return;
    }
    if (kind === 'Pine' || kind === 'Rock') n.prop = kind === 'Pine' ? 'pine' : 'rock';
    if (n.prop) n.position = view.propPosition(n) ?? n.position;
    if (kind === 'Box' && layout && !('tiles' in layout) && layout.nodes.length)
      n.position = view.boxPosition(n) ?? n.position;
    add([n]);
  };
  el('import').onclick = async () => {
    const f = await pickFile(FILE_TYPES);
    if (f) run(() => shelf.import([f]));
  };
  window.ondragover = (e) => e.preventDefault();
  window.ondrop = (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (e.target === canvas && layout && !components.active && files.length === 1 && /\.glb$/i.test(files[0].name))
      return importHere(files[0]);
    if (files.length) run(() => shelf.import(files));
  };
  function historyStep(redo: boolean) {
    if (playing) return;
    run(async () => {
      const before = p.manifest;
      const previous = p.commitId;
      if (!(await (redo ? p.redo() : p.undo()))) {
        if (p.commitId !== previous) {
          const message = 'Loaded changes from another tab. Review them before you ' + (redo ? 'redo.' : 'undo.');
          warn(message);
          log(message, undefined, 'warning');
        }
        return;
      }
      const touched = Object.keys(p.manifest.documents).filter(
        (id) => p.manifest.documents[id].hash !== before.documents[id]?.hash,
      );
      if (touched.length === 1 && localKinds.includes(p.manifest.documents[touched[0]].kind)) current = touched[0];
      const from = before.documents[current]?.hash, to = p.manifest.documents[current]?.hash;
      if (from && to) restored = trail.recall(current, from, to, redo);
      if (restored) {
        reveal = restored.length > 0;
        if (reveal && narrow.matches) drawer();
      }
      log(redo ? 'Redid change' : 'Undid change');
    });
  }
  const versions = el<HTMLButtonElement>('versions');
  versions.onclick = async () => {
    if (playing || pending || versions.disabled) return;
    versions.disabled = true;
    try {
      const { historyPanel } = await import('../project/historyPanel');
      if (playing || pending) return;
      const moved = await historyPanel(p);
      run(async () => {
        if (moved) {
          selected.clear();
          search.value = '';
          log('Brought back an earlier version. Undo to return to your previous work.');
        } else await p.refresh();
      });
    } catch (e) {
      error(e);
    } finally {
      versions.disabled = false;
      versions.focus({ preventScroll: true });
    }
  };
  el('undo').onclick = () => historyStep(false);
  el('redo').onclick = () => historyStep(true);
  window.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      document.querySelector('dialog[open]') ||
      (e.target instanceof HTMLElement && e.target.isContentEditable) ||
      e.target instanceof HTMLTextAreaElement ||
      (e.key !== 'Escape' && (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement))
    )
      return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') {
      if (playing) stop();
      else drawer();
      return;
    }
    if (e.key === 'F5') {
      e.preventDefault();
      start();
      return;
    }
    if (playing) {
      // A touch browser can put focus back on the launch button after canvas.focus().
      // Keep Enter and Space for Stop and send movement to the same input as the pad.
      if (e.target === play && !mod && !e.altKey && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
        canvas.focus();
        view.key(e.code, true);
      }
      return;
    }
    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      historyStep(e.shiftKey);
    }
    if (mod && e.code === 'KeyY') {
      e.preventDefault();
      historyStep(true);
    }
    if (mod && e.code === 'KeyF') {
      e.preventDefault();
      drawer('tree');
      search.focus();
    }
    if (!layout) return;
    if (!mod && e.code === 'KeyF') view.focus();
    if (e.key === 'Delete') void remove();
    if (mod && !components.active && !e.shiftKey && !e.altKey) {
      if (e.code === 'KeyC' && selected.size && !window.getSelection()?.toString()) {
        e.preventDefault();
        copySelection();
      } else if (e.code === 'KeyV' && clipboard?.document === current) {
        e.preventDefault();
        pasteSelection();
      }
    }
    if (mod && e.code === 'KeyD' && selected.size) {
      e.preventDefault();
      if (components.active) void components.place();
      else duplicateSelection();
    }
    if (e.target === canvas && e.key.startsWith('Arrow') && selected.size) {
      e.preventDefault();
      move(
        ({ ArrowLeft: -0.25, ArrowRight: 0.25 } as Record<string, number>)[e.key] ?? 0,
        ({ ArrowUp: -0.25, ArrowDown: 0.25 } as Record<string, number>)[e.key] ?? 0,
      );
    }
  });
  backend.listen((id) => {
    if (id === p.id) {
      if (playing) {
        changedDuringPlay = true;
        warn('Changes in another tab will appear when you stop.');
      } else
        run(async () => {
          const open = p.manifest.documents[current];
          await p.refresh();
          if (!open || p.manifest.documents[current]) return;
          const message = '“' + open.name + '” was taken out of the project in another tab.';
          warn(message);
          log(message, undefined, 'warning');
        });
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') enter();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      stop();
      run(pull);
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) view.dispose();
  });
  for (const _ of recovered) log('Recovered a project save');
  if (import.meta.env.DEV && params.has('check')) Object.assign(window, { studioMemory: view.memory });
  const initial = current;
  run(pull);
  if (['motion', 'model-setup','behavior','logic'].includes(p.manifest.documents[initial]?.kind)) visit(initial);
  // Straight from Studio home into a designer, once: a reload shows the project.
  const wanted = params.get('design');
  if (wanted) {
    params.delete('design');
    history.replaceState(null, '', url);
    if (wanted === 'trees') design();
    else if (wanted === 'animal') design(undefined,'animal');
    else if (wanted === 'building' || wanted === 'vehicle') design(undefined, wanted === 'vehicle' ? 'vehicle' : true);
  }
}
boot().catch((e) => {
  warn(String(e));
  el('saved').textContent = 'Could not open';
});
