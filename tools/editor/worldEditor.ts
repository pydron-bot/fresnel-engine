import { variationPanel, copySummary } from './varyCopies';
import { EditorRaycaster } from './picking';
import { pierWorld, framePier } from './pier';
import { surfaceTool } from './surfaceTool';
import { mountNew, placement, placeAcrossTiles } from './surfacePlacement';
import { aimAt } from './sceneTools';
/// <reference types="vite/client" />
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import { box, type SceneNode, type Triple } from '../../src/experimental/scene';
import { exportProject, importProject, type ModelAsset } from '../../src/experimental/project';
import {
  ASSET_LIMITS,
  AssetError,
  contentAddressProject,
  nodeAssets,
  assetKey,
  validateAssetList,
  type AssetEntry,
} from '../../src/experimental/worldAssets';
import type { Brush } from '../../src/experimental/landscape';
import {
  copyWorld,
  exportWorld,
  importWorld,
  inspectArchive,
  type ArchiveProgress,
} from '../../src/experimental/worldArchive';
import {
  WorldConflictError,
  createWorld,
  decodeTile,
  dropStash,
  newWorldId,
  readStashes,
  stashSnapshot,
  writeStash,
  loadAsset,
  loadTile,
  openWorld,
  saveWorld,
  sceneFromTile,
  tileAt,
  tileKey,
  tileSize,
  worldFromScene,
  worldGround,
  type OpenReport,
  type SaveReport,
  type TileKey,
  type WorldDocument,
  type WorldEdit,
} from '../../src/experimental/worldTiles';
import { WorldRuntime } from '../../src/experimental/worldRuntime';
import { WorldPreparation } from './worldPreparation';
import { WorldLod } from './worldLod';
import { deletePrefab, listPrefabs, prefabModels, savePrefab, type Prefab } from './worldPrefabs';
import { ModelCatalog } from './models';
import { ModelResidency } from './worldModels';
import { IndexedWorldStore, deleteWorld, holdSession, listWorlds, liveSessions, sweepAbandoned } from './worldStore';
import { WorldView } from './worldView';
import { colliderFor, modelWorld, sampleWorld, stoneGarden, stressWorld } from './worldSamples';
import windmillUrl from '../../examples/public/studio-samples/trail-windmill.glb?url';

import { captureGroup, grove, snap, stampGroup, transform, type GroupStamp } from './worldAuthoring';

type Tool = 'grove' | 'stamp' | 'orbit' | Brush | 'move' | 'pine' | 'rock' | 'post' | 'model' | 'erase' | 'spawn';
const el = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const heapBytes = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
const heapMiB = () => {
  const b = heapBytes();
  return b ? Math.round((b / 1048576) * 10) / 10 : null;
};
const mib = (b: number) => Math.round((b / 1048576) * 100) / 100;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** World slots made by Import world or Save a copy. */
const userSlot = (s: string) => /^w-[0-9a-z-]{4,40}$/.test(s);
const BUILT_IN = ['sample', 'models', 'stress', 'pier', 'imported', 'copies'];

/** A bottom sheet with large buttons: progress, confirmations and the World menu. One at a time. */
interface SheetAction {
  id: string;
  label: string;
  primary?: boolean;
}
function sheet(title: string, text: string, actions: SheetAction[], progress = false) {
  const root = document.getElementById('sheet')!;
  document.getElementById('sheetTitle')!.textContent = title;
  const body = document.getElementById('sheetText')!;
  body.textContent = text;
  const bar = document.getElementById('sheetBar') as HTMLProgressElement;
  bar.hidden = !progress;
  bar.removeAttribute('value');
  const row = document.getElementById('sheetActions')!;
  row.replaceChildren();
  let choose!: (id: string) => void;
  const done = new Promise<string>((r) => (choose = r));
  for (const a of actions) {
    const b = document.createElement('button');
    b.textContent = a.label;
    b.dataset.action = a.id;
    if (a.primary) b.className = 'primary';
    b.onclick = () => choose(a.id);
    row.append(b);
  }
  root.hidden = false;
  (row.querySelector<HTMLButtonElement>('button.primary') ?? row.querySelector<HTMLButtonElement>('button'))?.focus({
    preventScroll: true,
  });
  return {
    done,
    text: (t: string) => (body.textContent = t),
    progress(p: ArchiveProgress) {
      bar.max = p.total;
      bar.value = p.done;
    },
    close() {
      root.hidden = true;
      choose('closed');
    },
  };
}
type Sheet = ReturnType<typeof sheet>;
/** Edit mode shows a 3 × 3 window around the orbit target and keeps a 5 × 5 ring of tile
 * data so brushes and moves at the window edge always find their neighbors. */
const SHOW = 1,
  KEEP = 2,
  DROP = 3;

export async function startWorlds() {
  const query = new URLSearchParams(location.search);
  const asked = query.get('world') ?? 'sample';
  const which = BUILT_IN.includes(asked) || userSlot(asked) ? asked : 'sample';
  const stressN = Math.max(4, Math.min(64, Number(query.get('n') ?? 16) | 0));
  const pick = el<HTMLSelectElement>('worldPick');
  pick.querySelector('option[value=stress]')!.textContent = `Stress ${stressN} × ${stressN}`;
  const slot = which === 'stress' ? 'stress-' + stressN : which;
  const store = new IndexedWorldStore(slot);
  const worldUrl = (w: string) =>
    '?world=' + w + (w === 'stress' ? '&n=' + stressN : '') + (query.has('webgl') ? '&webgl' : '');
  const metrics: Record<string, unknown> = { world: which };
  // This tab's identity, and the locks that tell other tabs it is alive and has this world open.
  const session: string = globalThis.crypto?.randomUUID?.() ?? newWorldId();
  await Promise.all([store.holdOpen(), holdSession(session)]);
  /** Set when the page is about to be replaced on purpose, so leaving does not save or stash. */
  let leaving = false;
  const go = (search: string) => {
    leaving = true;
    location.search = search;
  };
  /** Leave for another world or a reload, after dropping a backup that is no longer needed.
   * `leaving` goes first so no autosave can write the backup again in between. */
  async function leaveDropping(search: string, stashSession: string) {
    leaving = true;
    clearTimeout(saveTimer);
    await saving;
    await dropStash(store, stashSession).catch(() => {});
    go(search);
  }

  // Open, recovering an interrupted save, or create the sample on first use.
  const t0 = performance.now();
  const reset = query.has('reset') && !userSlot(which);
  if (query.has('reset')) {
    query.delete('reset');
    history.replaceState(history.state, '', '?' + query + location.hash);
  }
  let opened = reset ? undefined : await openWorld(store);
  let report: OpenReport = opened?.report ?? { recovery: 'none', orphans: 0 };
  if (!opened && userSlot(which)) {
    leaving = true;
    location.replace(worldUrl('sample') + '&missing');
    return;
  }
  if (!opened) {
    if (which === 'imported') {
      el('msg').textContent = 'No imported scene yet. Choose Import scene.';
      const s = sampleWorld();
      await createWorld(store, 'Empty import', [s.tiles[4]], s.spawn);
    } else if (which === 'models') {
      const g0 = performance.now();
      const glb = await (await fetch(windmillUrl)).arrayBuffer();
      const s = await modelWorld(glb);
      metrics.generateMs = Math.round(performance.now() - g0);
      const created = await createWorld(store, s.name, s.tiles, s.spawn, s.assets);
      metrics.initialSaveMs = Math.round(created.report.ms);
    } else {
      const g0 = performance.now();
      const s = which === 'stress' ? stressWorld(stressN) : which === 'pier' ? pierWorld() : which === 'copies' ? stoneGarden() : sampleWorld();
      metrics.generateMs = Math.round(performance.now() - g0);
      const created = await createWorld(store, s.name, s.tiles, s.spawn);
      metrics.initialSaveMs = Math.round(created.report.ms);
    }
    opened = (await openWorld(store))!;
    report = opened.report;
  }
  const doc: WorldDocument = opened.doc;
  pick.value = which;
  metrics.openMs = Math.round(performance.now() - t0);
  metrics.tiles = doc.manifest.tiles.length;
  metrics.storedKiB = Math.round(doc.manifest.tiles.reduce((n, t) => n + t.bytes, 0) / 1024);

  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(55, 1, 0.05, 900);
  scene.background = new T.Color(0x9fc2dc);
  scene.fog = new T.Fog(0x9fc2dc, 70, 160);
  const sun = new T.DirectionalLight(0xffffff, 2.6);
  sun.position.set(30, 50, 20);
  scene.add(sun, new T.HemisphereLight(0xeaf3ff, 0x6d7a5a, 1.5));
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: 'phone',
    autoResize: false,
    container: null,
    backend: query.has('webgl') ? 'webgl' : 'auto',
    onFatal: (e) => notify(e),
  });
  const canvas = pipeline.renderer.domElement;
  const viewport = el('viewport');
  viewport.prepend(canvas);
  // A quick flick over the picture is no scroll of the page: the browser would swallow the next tap to stop it.
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  // No continuous animation in Edit. Redraw on input and data changes so idle frames
  // do not compete with IndexedDB, especially on phones. Play always draws at full speed.
  let redraw = true;
  const invalidate = () => { redraw = true; };
  const orbit = new OrbitControls(camera, canvas);
  orbit.addEventListener('change', invalidate);
  for (const event of ['pointermove', 'pointerleave', 'pointerdown', 'pointerup'])
    canvas.addEventListener(event, invalidate);
  orbit.touches = { ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_PAN };
  orbit.maxPolarAngle = 1.45;
  orbit.maxDistance = 140;
  const [sx, sz] = doc.manifest.spawn;
  orbit.target.set(sx, 0, sz);
  camera.position.set(sx + 26, 30, sz + 34);
  if (which === 'copies') camera.position.set(7, 17, 17);
  if (which === 'pier')
    framePier(camera, orbit.target, canvas, () => [...doc.tiles.values()].flatMap(t => t.nodes), 20);
  orbit.update();

  // One catalog and one residency for the editor and Play: a model used by several tiles, or by
  // both views, is parsed and uploaded once, and released when no shown tile uses it.
  const preparation = new WorldPreparation();
  const models = new ModelCatalog(preparation.metadata);
  const lod = new WorldLod((job) => preparation.simplify(job), invalidate);
  metrics.preparation = preparation.stats;
  const residency = new ModelResidency(models, async (id) => {
    const name = doc.asset(id)?.name ?? id;
    const source = doc.pendingAssets.get(id) ?? (await store.get(assetKey(id)));
    if (source === undefined) throw Error('Model ' + name + ' is missing from storage');
    try {
      const { data } = await preparation.model({ source, expected: id });
      return { name, data };
    } catch {
      throw Error('Model ' + name + ' is damaged in storage');
    }
  });
  const modelErrors = new Map<string, string>();
  metrics.modelErrors = modelErrors.size;
  residency.subscribe((id, state) => {
    invalidate();
    if (state === 'failed') {
      const why = residency.failed.get(id)!;
      modelErrors.set(id, why);
      metrics.modelErrors = modelErrors.size;
      notify(why + '. Its objects show a magenta box and keep their reference; import the same GLB again to repair it.');
    }
    status();
  });
  const view = new WorldView(models, { residency, lod, user: 'edit' });
  scene.add(view.root);
  const spawnMarker = new T.ArrowHelper(new T.Vector3(0, 0, -1), new T.Vector3(), 1.4, 0x6bfadd, 0.5, 0.35);
  const ring = new T.Mesh(
    new T.RingGeometry(0.95, 1, 64),
    new T.MeshBasicMaterial({ color: 0xffcc74, side: T.DoubleSide, depthTest: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 10;
  ring.visible = false;
  scene.add(spawnMarker, ring);

  function notify(m: unknown) {
    el('msg').textContent = String(m instanceof Error ? m.message : m);
  }
  const ground = (x: number, z: number) => worldGround((k) => doc.loaded(k), x, z);

  // ---- residency -----------------------------------------------------------------------
  let center = '';
  let loading: Promise<void> = Promise.resolve();
  const inFlight = new Set<TileKey>();
  async function ensure(keys: TileKey[]) {
    const need = doc.missing(keys).filter((k) => !inFlight.has(k));
    for (const k of need) inFlight.add(k);
    try {
      for (const k of need) await loadTile(store, doc, k);
    } finally {
      for (const k of need) inFlight.delete(k);
    }
  }
  function around([cx, cz]: [number, number], r: number) {
    const out: TileKey[] = [];
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) out.push(tileKey(cx + i, cz + j));
    return out;
  }
  function retarget(force = false) {
    const c = tileAt(orbit.target.x, orbit.target.z);
    const key = tileKey(...c);
    if (key === center && !force) return loading;
    center = key;
    loading = loading.then(async () => {
      const l0 = performance.now();
      await ensure(around(c, KEEP).filter((k) => doc.exists(k)));
      if (center !== key) return;
      const show = new Set(around(c, SHOW));
      for (const k of view.keys()) if (!show.has(k)) view.hide(k);
      for (const k of show) {
        const t = doc.loaded(k);
        if (t && !view.has(k)) view.show(t);
      }
      for (const k of [...doc.tiles.keys()]) {
        const [x, z] = k.split(',').map(Number);
        if (Math.max(Math.abs(x - c[0]), Math.abs(z - c[1])) >= DROP) doc.detach(k);
      }
      showSelection();
      metrics.lastWindowMs = Math.round(performance.now() - l0);
      drawMap();
    });
    return loading.catch((e) => notify(e));
  }

  // ---- saving --------------------------------------------------------------------------
  let saving: Promise<SaveReport | void> = Promise.resolve();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSave: SaveReport | undefined;
  let saveError: unknown;
  /** Set once another tab has committed this world after we opened it. From then on nothing
   * is committed from this tab: autosave keeps a stash of the edits instead, until Reload or
   * Save a copy. */
  let conflict: WorldConflictError | undefined;
  /** Exports, imports and copies in progress. The view renders rarely meanwhile. */
  let busy = 0;
  const unsaved = () => doc.dirtyKeys().length > 0 || doc.headerDirty;
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('fresnel-worlds');
  function save() {
    clearTimeout(saveTimer);
    saving = saving.then(async () => {
      if (leaving) return;
      if (doc.inTransaction || dragging) return schedule();
      if (conflict) return stash();
      if (!unsaved()) return;
      el('save').textContent = 'Saving…';
      try {
        lastSave = await saveWorld(store, doc);
        saveError = undefined;
        channel?.postMessage({ slot, session, id: doc.manifest.id, generation: doc.manifest.generation });
      } catch (e) {
        if (e instanceof WorldConflictError) return enterConflict(e);
        saveError = e;
        notify('Save interrupted: ' + (e as Error).message + '. Your edits are still here; Save to retry.');
      }
      status();
    });
    return saving;
  }
  /** Keep the conflicting edits beside the world, so closing or losing this tab keeps them. */
  async function stash() {
    try {
      if (unsaved()) await writeStash(store, doc, session, 'conflict');
      else await dropStash(store, session);
      metrics.stashed = doc.dirtyKeys().length;
    } catch (e) {
      notify('Could not keep a backup of your edits: ' + (e as Error).message);
    }
    status();
  }
  async function enterConflict(e: WorldConflictError) {
    const first = !conflict;
    conflict = e;
    metrics.conflict = e.current?.generation ?? null;
    metrics.conflictAt = [...((metrics.conflictAt as string[]) ?? []), e.at];
    await stash();
    // During an export, import or copy the progress sheet stays; Save reads Conflict… instead.
    if (first && !busy) void showConflict();
  }
  async function showConflict() {
    if (!conflict) return;
    const n = doc.dirtyKeys().length;
    const edits = unsaved()
      ? `Your unsaved edits${n ? ` on ${plural(n, 'tile')}` : ''} are kept in this tab and backed up, but were not saved over theirs.`
      : 'You have no unsaved edits here.';
    const ui = sheet(
      'Another tab saved this world',
      `${conflict.current ? `It is now at generation ${conflict.current.generation}; this tab opened generation ${doc.manifest.generation}.` : 'It was removed.'} ${edits}`,
      [
        ...(unsaved() ? [{ id: 'copy', label: 'Save a copy', primary: true }] : []),
        { id: 'reload', label: unsaved() ? 'Reload (discard mine)' : 'Reload', primary: !unsaved() },
        { id: 'later', label: 'Not now' },
      ],
    );
    const choice = await ui.done;
    if (choice === 'reload') {
      ui.close();
      return leaveDropping(worldUrl(which), session);
    }
    if (choice === 'copy') return saveCopy(ui);
    ui.close();
  }
  /** Commit this tab's version of the world, edits included, as a new world and open it. */
  async function saveCopy(ui: Sheet, from = doc.snapshot(), session0 = session) {
    const target = 'w-' + newWorldId();
    ui.text('Copying every tile into a new world…');
    busy++;
    try {
      await copyWorld(store, from, new IndexedWorldStore(target), {
        name: from.manifest.name.replace(/( \(copy\))*$/, '') + ' (copy)',
        onProgress: (p) => ui.progress(p),
      });
      ui.close();
      await leaveDropping(worldUrl(target), session0);
    } catch (e) {
      ui.text('The copy failed: ' + (e as Error).message + '. Nothing was changed; your edits are still here.');
    } finally {
      busy--;
    }
  }
  channel?.addEventListener('message', (e: MessageEvent) => {
    const m = e.data as { slot: string; session: string; id?: string; generation: number | null };
    if (m.slot !== slot || m.session === session || leaving) return;
    if (m.generation !== null && m.id === doc.manifest.id && m.generation === doc.manifest.generation) return;
    // Another tab committed: this tab is behind. Say so now rather than at the next save.
    void enterConflict(
      new WorldConflictError(
        { id: doc.manifest.id, generation: doc.manifest.generation },
        m.generation === null ? null : { id: m.id, generation: m.generation },
        'notice',
      ),
    );
  });
  function schedule() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1500);
  }

  // ---- edits ---------------------------------------------------------------------------
  function refresh(keys: TileKey[], terrainOnly = false) {
    invalidate();
    for (const k of keys) {
      const t = doc.loaded(k);
      if (!t) view.hide(k);
      else if (view.has(k) || around(tileAt(orbit.target.x, orbit.target.z), SHOW).includes(k))
        view.show(t, terrainOnly);
    }
    if (!terrainOnly) status();
  }
  function edit(fn: () => TileKey[]) {
    try {
      refresh(fn());
      schedule();
    } catch (e) {
      notify(e);
    }
  }
  function undo() {
    if (stroke || dragging) return;
    edit(() => doc.undo());
  }
  function redo() {
    if (stroke || dragging) return;
    edit(() => doc.redo());
  }
  el('undo').onclick = undo;
  el('redo').onclick = redo;
  el('save').onclick = () => (conflict ? void showConflict() : void save());

  // ---- tools ---------------------------------------------------------------------------
  let surface: ReturnType<typeof surfaceTool> | undefined;
  let tool: Tool = 'orbit';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tools button[data-tool]'))
    b.onclick = () => setTool(b.dataset.tool as Tool);
  function setTool(t: Tool) {
    if (t !== 'move') surface?.off();
    tool = t;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#tools button[data-tool]'))
      b.setAttribute('aria-pressed', String(b.dataset.tool === t));
    orbit.enableRotate = t === 'orbit';
    showSelection();
    ring.visible = false;
    if (t === 'orbit') return notify('Drag to orbit · pinch or scroll to zoom · two fingers to pan');
    if (t === 'move') return notify('Tap to select · drag to move · Multi or Shift adds to selection');
    if (t === 'grove') return notify('Tap to plant a grove · set radius and seed for repeatable placements');
    if (t === 'stamp') return notify('Tap to place a copy of your selection · first object anchors the group');
    if (t === 'model') {
      return notify(
        selectedModel
          ? `Tap to place ${doc.asset(selectedModel)?.name ?? 'the model'}`
          : 'Import a GLB, or choose a model in the strip',
      );
    }
    notify('One finger edits · two fingers pan and zoom');
  }
  const radius = el<HTMLInputElement>('radius');
  const raycaster = new EditorRaycaster();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0.5);
  function aim(e: PointerEvent) {
    aimAt(raycaster, canvas, camera, e);
  }
  function groundHit() {
    const hit = raycaster.intersectObjects(view.terrainMeshes(), false)[0]?.point;
    const p = hit ?? raycaster.ray.intersectPlane(plane, new T.Vector3()) ?? undefined;
    if (p && snapSize() && ['pine', 'post', 'rock', 'model', 'stamp', 'move', 'spawn', 'grove'].includes(tool)) {
      const x = snap(p.x, snapSize()),
        z = snap(p.z, snapSize());
      p.set(x, ground(x, z) ?? p.y, z);
    }
    return p;
  }
  const pointers = new Set<number>();
  let stroke: { pointer: number; last?: T.Vector3; level: number; mode: Brush } | undefined;
  let dragging:
    | { pointer: number; id: string; startX: number; startY: number; dx: number; dz: number; deselect: boolean }
    | undefined;
  /** What a tap will do, once the finger lifts: until then it may be the first of two. */
  let tap: { pointer: number; run: () => void } | undefined;
  function cancelGesture() {
    tap = undefined;
    if (stroke) {
      stroke = undefined;
      refresh(doc.rollback());
      notify('Stroke cancelled');
    }
    if (dragging) {
      dragging = undefined;
      resetPreview();
    }
  }
  function resetPreview() {
    view.editCopies([]);
    for (const id of selection) view.object(id)?.position.fromArray(doc.node(id)!.position);
    showSelection();
  }
  function dab(p: T.Vector3) {
    if (!stroke) return;
    const r = radius.valueAsNumber;
    const distance = stroke.last?.distanceTo(p) ?? 0;
    if (stroke.last && distance < 0.25) return;
    const steps = Math.max(1, Math.ceil(distance / 0.45));
    const start = stroke.last ?? p;
    const touched = new Set<TileKey>();
    for (let i = 1; i <= steps; i++) {
      const q = start.clone().lerp(p, i / steps);
      const need = doc.missing(doc.stampKeys(q.x, q.z, r));
      if (need.length) {
        void ensure(need);
        notify('Loading tile ' + need.join(', ') + '…');
        continue;
      }
      const target =
        stroke.mode === 'paint' ? parseInt(el<HTMLInputElement>('pigment').value.slice(1), 16) : stroke.level;
      for (const k of doc.apply({ kind: 'stamp', mode: stroke.mode, x: q.x, z: q.z, radius: r, target }))
        touched.add(k);
    }
    stroke.last = p.clone();
    refresh([...touched], true);
  }
  function addNew(n: SceneNode, ray?: T.Ray, bounds?: T.Box3) {
    edit(() => {
      if (ray) {
        const { index } = placement(view.surfaceItems(), view.terrainMeshes(), []);
        mountNew(index, ray, n, snapSize(), bounds);
      }
      return doc.apply({ kind: 'place', node: n });
    });
  }
  function place(kind: 'pine' | 'rock' | 'post', p: T.Vector3, ray?: T.Ray) {
    const n: SceneNode = box(T.MathUtils.generateUUID());
    if (kind === 'post') {
      n.name = 'Post';
      n.position = [p.x, p.y + 0.75, p.z];
      n.scale = [0.4, 1.5, 0.4];
      n.surface.color = '#f2a541';
      n.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
    } else {
      n.name = kind === 'pine' ? 'Pine' : 'Rock';
      n.prop = kind;
      n.position = [p.x, p.y, p.z];
      n.surface.color = kind === 'pine' ? '#27634b' : '#878881';
    }
    addNew(n, ray, kind === 'post' ? new T.Box3().setFromCenterAndSize(new T.Vector3(), new T.Vector3(...n.scale)) : undefined);
  }

  // ---- Selection, group stamps and local collision bounds --------------------------------
  let selection: string[] = [];
  const copyTools = variationPanel(doc, view, () => selection, (keys) => {
    refresh(keys);
    schedule();
  }, notify);
  let clipboard: GroupStamp | undefined;
  const uid = () => T.MathUtils.generateUUID();
  const snapSize = () => Number(el<HTMLSelectElement>('snap').value);
  const stampButton = document.querySelector<HTMLButtonElement>('[data-tool=stamp]')!;
  const selectionFrames: T.Box3Helper[] = [];
  const multi = el('multi');
  const multiple = () => multi.getAttribute('aria-pressed') === 'true';
  multi.onclick = () => multi.setAttribute('aria-pressed', String(!multiple()));
  function showSelection() {
    invalidate();
    if (!play) selection = selection.filter((id) => !!view.object(id) && !!doc.node(id));
    const n = selection.length;
    const active = tool === 'move' && n > 0 && !play;
    el('selection').hidden = !active;
    if (active) copyTools();
    el('groveControls').hidden = tool !== 'grove';
    el<HTMLButtonElement>('bounds').disabled = n !== 1;
    el('selected').textContent = n === 1 ? (doc.node(selection[0])!.name ?? 'Object') : n + ' objects';
    for (const frame of selectionFrames) frame.visible = false;
    if (!active) return;
    selection.forEach((id, i) => {
      if (!selectionFrames[i]) {
        const frame = new T.Box3Helper(new T.Box3(), 0x6bfadd);
        frame.renderOrder = 11;
        Object.assign(frame.material, { depthTest: false, depthWrite: false });
        scene.add(frame);
        selectionFrames.push(frame);
      }
      const frame = selectionFrames[i];
      frame.box.setFromObject(view.object(id)!).expandByScalar(0.04);
      frame.visible = !frame.box.isEmpty();
    });
  }
  function select(ids: string[]) {
    selection = ids;
    showSelection();
  }
  surface = surfaceTool({
    camera,
    canvas,
    tiled: true,
    items: () => view.surfaceItems(),
    terrain: () => view.terrainMeshes(),
    selection: () => [...selection],
    choose: select,
    editing: (ids) => view.editCopies(ids),
    grid: snapSize,
    allowed: () => !play && !stroke && !dragging,
    toggle(on) {
      if (on) setTool('move');
      showSelection();
    },
    show: showSelection,
    commit(poses) {
      refresh(placeAcrossTiles(doc, poses));
      showSelection();
      schedule();
    },
  });
  function adjust(change: Parameters<typeof transform>[2]) {
    if (!stroke && !dragging && !play && selection.length) edit(() => transform(doc, selection, change));
  }
  el('leftTurn').onclick = () => adjust({ turn: Math.PI / 12 });
  el('rightTurn').onclick = () => adjust({ turn: -Math.PI / 12 });
  el('smaller').onclick = () => adjust({ factor: 1 / 1.1 });
  el('larger').onclick = () => adjust({ factor: 1.1 });
  el('lift').onclick = () => adjust({ lift: 0.25 });
  el('sink').onclick = () => adjust({ lift: -0.25 });
  el('clear').onclick = () => select([]);
  el('copy').onclick = () =>
    edit(() => {
      const group = captureGroup(doc, selection);
      const offset = Math.max(2, snapSize());
      const copy = stampGroup(doc, group, group.x + offset, group.z, uid);
      selection = copy.ids;
      return copy.keys;
    });
  function armStamp(group: GroupStamp) {
    clipboard = group;
    stampButton.disabled = false;
    stampButton.textContent = 'Stamp (' + clipboard.items.length + ')';
    setTool('stamp');
    stampButton.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  el('group').onclick = () => armStamp(captureGroup(doc, selection));

  // Prefabs keep their own bytes. Stamping writes independent objects into the current world.
  const library = el<HTMLDialogElement>('prefabs');
  const prefabName = el<HTMLInputElement>('prefabName');
  const libraryMessage = el('libraryMessage');
  let pending = false;
  let chosen: GroupStamp | undefined;
  async function libraryTask(fn: () => Promise<void>) {
    if (pending) return;
    pending = true;
    el('libraryBody').inert = true;
    try {
      await fn();
    } catch (e) {
      libraryMessage.textContent = (e as Error).message;
    } finally {
      pending = false;
      el('libraryBody').inert = false;
    }
  }
  library.oncancel = (event) => {
    if (pending) event.preventDefault();
  };
  el('closeLibrary').onclick = () => library.close();
  async function applyPrefab(p: Prefab) {
    libraryMessage.textContent = 'Preparing ' + p.name + '…';
    const files = await prefabModels(p);
    // Include unsaved models on loaded tiles and references on streamed-out tiles.
    const used = new Set(doc.keys.flatMap((k) => doc.tileAssets(k)));
    const entries = new Map(p.assets.map((a) => [a.id, a]));
    for (const id of used) entries.set(id, doc.asset(id)!);
    validateAssetList([...entries.values()]);
    const blobs: [string, string][] = [];
    for (const [i, a] of p.assets.entries()) {
      const { text } = await preparation.model({ source: files[i], expected: a.id, encode: true });
      blobs.push([assetKey(a.id), text!]);
    }
    if (blobs.length) await store.putAll(blobs);
    for (const [i, a] of p.assets.entries()) {
      doc.addAsset(a, blobs[i][1]);
      modelErrors.delete(a.id);
      residency.retry(a.id);
    }
    metrics.modelErrors = modelErrors.size;
    library.close();
    armStamp(p.group);
    notify('Tap to place ' + p.name + ' · each copy is independent');
  }
  async function showPrefabs() {
    const all = await listPrefabs();
    const list = el('prefabList');
    list.replaceChildren();
    libraryMessage.textContent = all.length
      ? 'Choose a prefab, then tap the terrain to place copies.'
      : 'Select objects and choose Save prefab to reuse them across worlds in this browser.';
    for (const prefab of all) {
      const add = document.createElement('button');
      add.textContent = prefab.name + ' · ' + plural(prefab.group.items.length, 'object');
      add.dataset.prefab = prefab.id;
      add.onclick = () => void libraryTask(() => applyPrefab(prefab));
      const remove = document.createElement('button');
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', 'Delete ' + prefab.name);
      remove.onclick = () => {
        if (confirm('Delete ' + prefab.name + ' from the library? Placed copies stay in their worlds.'))
          void libraryTask(async () => {
            await deletePrefab(prefab.id);
            await showPrefabs();
          });
      };
      list.append(add, remove);
    }
  }
  function openLibrary(save: boolean) {
    chosen = save ? captureGroup(doc, selection) : undefined;
    el('prefabForm').hidden = !chosen;
    prefabName.value = chosen?.items[0].tree[0].name?.slice(0, 64) ?? '';
    el('prefabList').replaceChildren();
    libraryMessage.textContent = save
      ? 'Give this selection a name to reuse it across worlds in this browser.'
      : 'Opening library…';
    library.showModal();
    if (save) {
      prefabName.focus();
      prefabName.select();
    } else void libraryTask(showPrefabs);
  }
  el('openLibrary').onclick = () => openLibrary(false);
  el('savePrefab').onclick = () => openLibrary(true);
  el('prefabForm').onsubmit = (e) => {
    e.preventDefault();
    const group = chosen;
    if (!group) return;
    void libraryTask(async () => {
      libraryMessage.textContent = 'Saving to this browser…';
      const name = prefabName.value.trim();
      if (!name) throw Error('Give the prefab a name.');
      const assets: AssetEntry[] = [];
      const glbs = new Map<string, ArrayBuffer>();
      for (const id of nodeAssets(group.items.flatMap((item) => item.tree))) {
        const entry = doc.asset(id);
        if (!entry) throw Error('Missing model');
        const data = models.assets.get(id)?.data ?? (await loadAsset(store, doc, id));
        glbs.set(id, data);
        assets.push(entry);
      }
      await savePrefab({ id: uid(), name, group, assets }, glbs);
      el('prefabForm').hidden = true;
      await showPrefabs();
      libraryMessage.textContent = 'Saved ' + name + ' in this browser.';
    });
  };

  const dialog = el<HTMLDialogElement>('collision');
  const fields = Array.from(dialog.querySelectorAll('input'));
  let fitted: SceneNode['collider'];
  function fillBounds(b: SceneNode['collider']) {
    const values = b ? [...b.size, ...b.offset] : [1, 1, 1, 0, 0, 0];
    fields.forEach((f, i) => (f.valueAsNumber = values[i]));
  }
  el('bounds').onclick = () => {
    const id = selection[0];
    const n = doc.node(id)!;
    const obj = view.object(id)!;
    // Measure in root-local space. A world box converted back after rotation would be oversized.
    obj.updateWorldMatrix(true, true);
    const inverse = obj.matrixWorld.clone().invert();
    const local = new T.Box3();
    obj.traverse((part) => {
      if (!(part instanceof T.Mesh)) return;
      const g = part.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      local.union(g.boundingBox!.clone().applyMatrix4(inverse.clone().multiply(part.matrixWorld)));
    });
    fitted = n.model
      ? colliderFor(models.metadata(n.model)?.bounds)
      : colliderFor({
          empty: local.isEmpty(),
          size: local.getSize(new T.Vector3()).toArray(),
          center: local.getCenter(new T.Vector3()).toArray(),
        });
    fillBounds(n.collider ?? fitted);
    el<HTMLButtonElement>('fit').disabled = !fitted;
    el<HTMLButtonElement>('removeBounds').disabled = !n.collider;
    el('usage').textContent = n.model
      ? modelUsage(n.model) + '. Changes affect only this instance.'
      : 'Set the solid area used by Play for this object.';
    dialog.showModal();
  };
  el('fit').onclick = () => fillBounds(fitted);
  el('closeBounds').onclick = () => dialog.close();
  el('removeBounds').onclick = () => {
    adjust({ collider: null });
    dialog.close();
  };
  el('boundsForm').onsubmit = (e) => {
    e.preventDefault();
    const values = fields.map((f) => f.valueAsNumber);
    adjust({ collider: { size: values.slice(0, 3) as Triple, offset: values.slice(3) as Triple } });
    dialog.close();
  };
  function modelUsage(id: string) {
    let count = 0;
    for (const t of doc.tiles.values()) for (const n of t.nodes) if (n.model === id) count++;
    const saved = doc.manifest.tiles.filter((t) => t.assets?.includes(id)).length;
    return plural(count, 'instance') + ' on loaded tiles · ' + plural(saved, 'saved tile');
  }

  // ---- models --------------------------------------------------------------------------
  let selectedModel: string | undefined;
  const solid = el<HTMLInputElement>('solid');
  function selectModel(id: string | undefined) {
    selectedModel = id;
    // The strip's selection stays in memory so placing never waits for a load.
    residency.use('palette', id ? [id] : []);
    drawModels();
  }
  function drawModels() {
    const strip = el('modelStrip');
    strip.replaceChildren();
    const used = new Set(doc.manifest.assets?.map((a) => a.id));
    for (const t of doc.tiles.values()) for (const id of nodeAssets(t.nodes)) used.add(id);
    if (selectedModel) used.add(selectedModel);
    for (const a of doc.assetList()) {
      if (!used.has(a.id)) continue;
      const b = document.createElement('button');
      const state = residency.state(a.id);
      b.textContent = (state === 'failed' ? '⚠ ' : '◇ ') + a.name.replace(/\.glb$/i, '');
      b.title = `${a.name} · ${Math.round(a.bytes / 1024)} KiB · ${state === 'failed' ? residency.failed.get(a.id) : state === 'ready' ? 'in memory' : 'not loaded'}`;
      b.dataset.model = a.id;
      b.setAttribute('aria-pressed', String(a.id === selectedModel));
      if (state === 'failed') b.className = 'failed';
      b.onclick = () => {
        selectModel(a.id);
        setTool('model');
        notify(modelUsage(a.id) + ' · tap to place a copy');
      };
      strip.append(b);
    }
  }
  function placeModel(p: T.Vector3, ray?: T.Ray) {
    const id = selectedModel;
    if (!id) return notify('Import a GLB first, or choose a model in the strip');
    if (!models.has(id))
      return notify(residency.state(id) === 'failed' ? residency.failed.get(id)! : 'The model is still loading');
    const a = doc.asset(id)!;
    const n: SceneNode = box(T.MathUtils.generateUUID());
    n.model = id;
    n.name = a.name.replace(/\.glb$/i, '').trim() || 'Model';
    n.position = [p.x, p.y, p.z];
    const collider = solid.checked ? colliderFor(models.metadata(id)?.bounds) : undefined;
    if (collider) n.collider = collider;
    const b = models.metadata(id)?.bounds;
    const bounds = b && !b.empty ? new T.Box3().setFromCenterAndSize(new T.Vector3().fromArray(b.center), new T.Vector3().fromArray(b.size)) : undefined;
    addNew(n, ray, bounds);
  }
  /**
   * Bring a GLB into this world. The classic editor's importer parses and checks it first; only a
   * model it accepts is written, once, under its content ID. A file this world already has is
   * not stored again, and importing it repairs a missing or damaged stored copy.
   */
  async function importModel(data: ArrayBuffer, fileName: string) {
    const t0 = performance.now();
    if (data.byteLength > ASSET_LIMITS.assetBytes)
      throw new AssetError(`${fileName} is larger than the ${ASSET_LIMITS.assetBytes >> 20} MiB model limit`);
    notify('Checking ' + fileName + '…');
    const ready = await preparation.model({ source: data, encode: true });
    const { id } = ready;
    data = ready.data;
    const added = !models.has(id);
    if (added) await models.add(id, { name: fileName, data });
    try {
      const known = doc.asset(id);
      const entry = {
        id,
        name: known?.name ?? (fileName.trim().slice(0, ASSET_LIMITS.nameLength) || 'Model'),
        bytes: data.byteLength,
      };
      await store.put(assetKey(id), ready.text!);
      const staged = { entry: doc.addAsset(entry, ready.text!), duplicate: !!known };
      modelErrors.delete(id);
      metrics.modelErrors = modelErrors.size;
      selectModel(id);
      // Objects that showed a stand-in because the stored copy was missing or damaged.
      residency.retry(id);
      view.reloadModel(id);
      play?.view.reloadModel(id);
      setTool('model');
      const info = models.metadata(id);
      metrics.lastModelImport = {
        id,
        bytes: data.byteLength,
        ms: Math.round(performance.now() - t0),
        duplicate: staged.duplicate,
      };
      notify(
        staged.duplicate
          ? `${staged.entry.name} is already in this world; it is stored once. Tap the ground to place it.`
          : `Imported ${fileName}: ${info?.triangles ?? '?'} triangles, ${info?.animations.length ?? 0} clips. Tap the ground to place it.`,
      );
      return staged.entry;
    } catch (e) {
      // Nothing references it yet: let it go.
      if (added && !residency.held.includes(id)) models.remove(id);
      throw e;
    }
  }
  const modelFile = el<HTMLInputElement>('modelFile');
  el('importModel').onclick = () => modelFile.click();
  modelFile.onchange = async () => {
    const f = modelFile.files?.[0];
    modelFile.value = '';
    if (!f) return;
    try {
      await importModel(await f.arrayBuffer(), f.name);
    } catch (e) {
      metrics.modelImportError = (e as Error).message;
      notify('Model not imported: ' + (e as Error).message + '. Nothing was changed.');
    }
  };
  /** What a tap at `p` does with the tools that put something there. Nothing for a brush. */
  function putAt(p: T.Vector3): (() => void) | undefined {
    const t = tool;
    const ray = el<HTMLInputElement>('mountNew').checked ? raycaster.ray.clone() : undefined;
    if (t === 'pine' || t === 'rock' || t === 'post') return () => place(t, p, ray);
    if (t === 'model') return () => placeModel(p, ray);
    if (t === 'stamp') return () => edit(() => stampGroup(doc, clipboard!, p.x, p.z, uid).keys);
    if (t === 'spawn') return () => edit(() => doc.apply({ kind: 'spawn', x: p.x, z: p.z }));
    if (t !== 'grove') return;
    return () =>
      edit(() => {
        const seed = el<HTMLInputElement>('seed').valueAsNumber || 0;
        const result = grove(doc, p.x, p.z, radius.valueAsNumber, seed, uid);
        notify(result.count ? 'Planted ' + plural(result.count, 'pine') : 'No room here · try a larger radius');
        return result.keys;
      });
  }
  canvas.addEventListener('pointerdown', (e) => {
    pointers.add(e.pointerId);
    if (play) return;
    // A second finger turns any edit into a camera gesture.
    if (pointers.size > 1) return cancelGesture();
    if (tool === 'orbit' || e.button !== 0) return;
    aim(e);
    if (tool === 'move' || tool === 'erase') {
      const id = view.pick(raycaster);
      if (!id) {
        select([]);
        return notify('Tap an object to ' + tool);
      }
      if (tool === 'erase') {
        tap = { pointer: e.pointerId, run: () => edit(() => doc.apply({ kind: 'remove', id })) };
        return;
      }
      const additive = multiple() || e.shiftKey;
      const deselect = additive && selection.includes(id);
      if (!selection.includes(id)) select(additive ? [...selection, id] : [id]);
      dragging = { pointer: e.pointerId, id, startX: e.clientX, startY: e.clientY, dx: 0, dz: 0, deselect };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    // A wall may fill the view above the horizon with no terrain behind it.
    const mounting = el<HTMLInputElement>('mountNew').checked && ['pine','rock','post','model'].includes(tool);
    const p = mounting ? new T.Vector3() : groundHit();
    if (!p) return;
    const put = putAt(p);
    if (put) {
      tap = { pointer: e.pointerId, run: put };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    doc.begin();
    stroke = { pointer: e.pointerId, level: p.y, mode: tool as Brush };
    canvas.setPointerCapture(e.pointerId);
    dab(p);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (play) return look(e);
    if (tool === 'orbit') return;
    aim(e);
    const p = groundHit();
    ring.visible = !!p && tool !== 'move' && tool !== 'erase';
    if (p) {
      ring.position.set(p.x, p.y + 0.02, p.z);
      ring.scale.setScalar(
        ['pine', 'rock', 'post', 'model', 'spawn', 'stamp'].includes(tool) ? 0.35 : radius.valueAsNumber,
      );
    }
    if (stroke?.pointer === e.pointerId && p) dab(p);
    if (dragging?.pointer === e.pointerId && p) {
      if (Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY) < 4) {
        if (dragging.dx || dragging.dz) {
          dragging.dx = dragging.dz = 0;
          resetPreview();
        }
        return;
      }
      if (!dragging.dx && !dragging.dz) view.editCopies(selection);
      const [ax, , az] = doc.node(dragging.id)!.position;
      dragging.dx = p.x - ax;
      dragging.dz = p.z - az;
      for (const id of selection) {
        const [x, y, z] = doc.node(id)!.position;
        const nx = x + dragging.dx,
          nz = z + dragging.dz;
        view.object(id)!.position.set(nx, y + (ground(nx, nz) ?? p.y) - (ground(x, z) ?? 0), nz);
      }
      showSelection();
      notify('Moving into tile ' + tileKey(...tileAt(p.x, p.z)));
    }
  });
  function release(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (tap?.pointer === e.pointerId) {
      const { run } = tap;
      tap = undefined;
      run();
    }
    if (stroke?.pointer === e.pointerId) {
      stroke = undefined;
      const keys = doc.commit();
      refresh(keys);
      if (keys.length)
        notify(`Stroke changed ${keys.length} tile${keys.length > 1 ? 's' : ''}: ${keys.join(' ')}`);
      schedule();
    }
    if (dragging?.pointer === e.pointerId) {
      const { id, dx, dz, deselect } = dragging;
      view.editCopies([]);
      dragging = undefined;
      if (!dx && !dz) {
        if (deselect) select(selection.filter((other) => other !== id));
        return;
      }
      edit(() => {
        try {
          const keys = transform(doc, selection, { dx, dz });
          notify(`${doc.node(id)?.name ?? id} → tile ${doc.ownerOf(id)} (id ${id.slice(0, 8)})`);
          return keys;
        } catch (err) {
          resetPreview();
          throw err;
        }
      });
    }
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    cancelGesture();
  });
  canvas.addEventListener('pointerleave', () => (ring.visible = false));

  // ---- map -----------------------------------------------------------------------------
  function drawMap() {
    const map = el('map');
    map.replaceChildren();
    const [cx, cz] = tileAt(orbit.target.x, orbit.target.z);
    const dirty = new Set(doc.dirtyKeys());
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const x = cx + i,
          z = cz + j,
          k = tileKey(x, z);
        const b = document.createElement('button');
        const exists = doc.exists(k);
        b.className = [
          exists && 'tile',
          dirty.has(k) && 'dirty',
          !i && !j && 'here',
          exists && !doc.loaded(k) && 'unloaded',
        ]
          .filter(Boolean)
          .join(' ');
        b.title = exists ? `Tile ${k}${dirty.has(k) ? ' · unsaved' : ''}` : `Add tile ${k}`;
        b.textContent = exists ? '' : '+';
        b.onclick = async () => {
          if (play) return;
          if (exists) {
            const dx = x * tileSize - orbit.target.x,
              dz = z * tileSize - orbit.target.z;
            orbit.target.x += dx;
            orbit.target.z += dz;
            camera.position.x += dx;
            camera.position.z += dz;
            orbit.update();
            return void retarget();
          }
          await ensure(around([x, z], 1).filter((n) => doc.exists(n)));
          edit(() => doc.apply({ kind: 'addTile', x, z }));
          await retarget(true);
        };
        map.append(b);
      }
  }

  // ---- whole-world files ---------------------------------------------------------------
  function download(blob: Blob, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  /** Peak JS heap while `fn` runs, sampled on every progress tick. */
  function heapWatch() {
    const base = heapBytes() ?? 0;
    let peak = base;
    return {
      sample: () => (peak = Math.max(peak, heapBytes() ?? 0)),
      peakMiB: () => (base ? mib(peak - base) : null),
    };
  }
  async function exportFile() {
    // Synchronous snapshot: edits made while the file is written stay unsaved for the next save.
    const snap = doc.snapshot();
    busy++;
    const ui = sheet('Export world', `Writing ${plural(snap.manifest.tiles.length, 'tile')}…`, [], true);
    const heap = heapWatch();
    try {
      const r = await exportWorld(store, snap, {
        onProgress: (p) => (ui.progress(p), heap.sample()),
      });
      metrics.export = {
        tiles: r.tiles,
        objects: r.objects,
        unsavedTiles: snap.dirty.length,
        fromMemory: r.fromMemory,
        fromStore: r.fromStore,
        uncompressedMiB: mib(r.bytes),
        fileMiB: mib(r.blob.size),
        compressed: r.compressed,
        ms: Math.round(r.ms),
        peakHeapMiB: heap.peakMiB(),
      };
      download(r.blob, r.fileName);
      ui.close();
      notify(
        `Exported ${plural(r.tiles, 'tile')}${snap.dirty.length ? `, ${snap.dirty.length} with unsaved edits,` : ''} to ${r.fileName} (${mib(r.blob.size)} MiB, ${Math.round(r.ms)} ms)`,
      );
    } catch (e) {
      ui.close();
      notify('Export failed: ' + (e as Error).message);
    } finally {
      busy--;
    }
  }
  /** Validate a world file completely, then write it as a new world. Never touches this one. */
  async function importFile(f: Blob, fileName: string) {
    const ctrl = new AbortController();
    const ui = sheet('Import world', `Checking ${fileName}…`, [{ id: 'cancel', label: 'Cancel' }], true);
    void ui.done.then((c) => c === 'cancel' && ctrl.abort());
    const heap = heapWatch();
    const onProgress = (p: ArchiveProgress) => {
      ui.progress(p);
      heap.sample();
      ui.text(`${p.phase === 'check' ? 'Checking' : 'Writing'} tile ${p.done} of ${p.total}…`);
    };
    const target = 'w-' + newWorldId();
    busy++;
    try {
      const t0 = performance.now();
      const checked = await inspectArchive(f, { signal: ctrl.signal, onProgress });
      const r = await importWorld(f, new IndexedWorldStore(target), { checked, signal: ctrl.signal, onProgress });
      busy--;
      metrics.import = {
        tiles: r.tiles,
        objects: r.objects,
        fileMiB: mib(f.size),
        uncompressedMiB: mib(r.bytes),
        checkMs: Math.round(checked.ms),
        writeMs: Math.round(r.writeMs),
        ms: Math.round(performance.now() - t0),
        peakHeapMiB: heap.peakMiB(),
        slot: target,
      };
      ui.close();
      const next = sheet(
        'Imported',
        `“${r.manifest.name}” is a new world with ${plural(r.tiles, 'tile')} and ${plural(r.objects, 'object')}. This world is unchanged.`,
        [
          { id: 'open', label: 'Open it', primary: true },
          { id: 'stay', label: 'Stay here' },
        ],
      );
      void refreshWorldList();
      if ((await next.done) === 'open') {
        next.close();
        await leaveFor(target);
      } else next.close();
    } catch (e) {
      busy--;
      ui.close();
      const cancelled = ctrl.signal.aborted;
      metrics.importError = cancelled ? 'cancelled' : (e as Error).message;
      notify(
        (cancelled ? 'Import cancelled.' : 'Import failed: ' + (e as Error).message + '.') +
          ' No world was created or changed.',
      );
    }
  }
  const worldFile = el<HTMLInputElement>('worldFile');
  worldFile.onchange = () => {
    const f = worldFile.files?.[0];
    worldFile.value = '';
    if (f) void importFile(f, f.name);
  };
  async function menu() {
    const ui = sheet(
      doc.manifest.name,
      `${plural(doc.manifest.tiles.length, 'tile')} · generation ${doc.manifest.generation}`,
      [
        { id: 'export', label: 'Export world', primary: true },
        { id: 'import', label: 'Import world…' },
        { id: 'importScene', label: 'Import scene…' },
        { id: 'exportScene', label: 'Export tile 0,0' },
        ...(userSlot(which) ? [{ id: 'delete', label: 'Delete this world' }] : []),
        { id: 'close', label: 'Close' },
      ],
    );
    const choice = await ui.done;
    ui.close();
    if (choice === 'export') await exportFile();
    else if (choice === 'import') worldFile.click();
    else if (choice === 'importScene') file.click();
    else if (choice === 'exportScene') await exportScene();
    else if (choice === 'delete') {
      const sure = sheet(
        'Delete this world?',
        `“${doc.manifest.name}” and all its tiles will be removed from this browser. Export it first to keep a copy.`,
        [
          { id: 'delete', label: 'Delete', primary: true },
          { id: 'keep', label: 'Keep' },
        ],
      );
      if ((await sure.done) !== 'delete') return sure.close();
      try {
        await deleteWorld(store);
        channel?.postMessage({ slot, session, generation: null });
        sure.close();
        go(worldUrl('sample'));
      } catch (e) {
        sure.text((e as Error).message);
      }
    }
  }
  el('worldMenu').onclick = () => void menu();
  el('sheet').addEventListener('keydown', (e) => {
    if (e.key === 'Escape')
      (
        el('sheet').querySelector(
          '[data-action=close],[data-action=later],[data-action=cancel],[data-action=stay],[data-action=keep]',
        ) as HTMLButtonElement | null
      )?.click();
  });

  // ---- worlds in this browser ----------------------------------------------------------
  async function refreshWorldList() {
    const { worlds } = await listWorlds();
    pick.querySelector('optgroup')?.remove();
    const mine = worlds.filter((w) => userSlot(w.slot)).sort((a, b) => a.name.localeCompare(b.name));
    if (mine.length) {
      const group = document.createElement('optgroup');
      group.label = 'Your worlds';
      for (const w of mine) group.append(new Option(`${w.name} · ${w.tiles}`, w.slot));
      pick.append(group);
    }
    pick.value = which;
  }

  // ---- classic scenes ------------------------------------------------------------------
  const file = el<HTMLInputElement>('sceneFile');
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const project = importProject(await f.text());
      // Models are keyed by content in worlds; two imports of one file become one model.
      const addressed = await contentAddressProject(project.scene, project.models);
      const w = worldFromScene(addressed.scene, f.name);
      if (
        !confirm(
          `Replace the Imported scene world with ${f.name} (${w.tiles.length} tile${w.tiles.length > 1 ? 's' : ''})?`,
        )
      )
        return;
      await createWorld(new IndexedWorldStore('imported'), w.name, w.tiles, w.spawn, addressed.assets);
      // The world just replaced was this one: its old edits have nowhere to go.
      if (which === 'imported') go(worldUrl('imported'));
      else await leaveFor('imported');
    } catch (e) {
      notify(e);
    }
  };
  async function exportScene() {
    try {
      await ensure(['0,0']);
      const t = doc.loaded('0,0');
      if (!t) throw Error('This world has no tile 0,0');
      const scene = sceneFromTile(t, doc.manifest.spawn);
      const used = new Map<string, ModelAsset>();
      for (const id of nodeAssets(scene.nodes))
        used.set(id, { name: doc.asset(id)?.name ?? id, data: await loadAsset(store, doc, id) });
      const blob = new Blob([exportProject({ scene, models: used })], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'scene.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      notify(e);
    }
  }
  /** Open another world, unless this one still has edits a save could not store (`go` skips the unload warning). */
  async function leaveFor(slot: string) {
    await save();
    if (unsaved()) {
      pick.value = which;
      if (conflict) void showConflict();
      else notify('Not saved, so this world stays open. Export it from the menu, or free some space and Save.');
      return;
    }
    go(worldUrl(slot));
  }
  pick.onchange = () => void leaveFor(pick.value);

  // ---- play ----------------------------------------------------------------------------
  let play:
    | {
        sim: WorldRuntime;
        scene: T.Scene;
        camera: T.PerspectiveCamera;
        view: WorldView;
        acc: number;
        t0: number;
      }
    | undefined;
  function look(e: PointerEvent) {
    if (!play || !(e.buttons & 1) || e.target !== canvas) return;
    const p = play.sim.player;
    p.yaw -= e.movementX * 0.006;
    p.pitch = T.MathUtils.clamp(p.pitch - e.movementY * 0.006, -1.4, 1.4);
  }
  let starting = false;
  async function startPlay() {
    if (starting) return;
    starting = true;
    cancelGesture();
    try {
      await save();
    } finally {
      starting = false;
    }
    const playScene = new T.Scene();
    playScene.background = scene.background;
    playScene.fog = new T.Fog(0x9fc2dc, 25, 58);
    playScene.add(sun.clone(), new T.HemisphereLight(0xeaf3ff, 0x6d7a5a, 1.5));
    const playView = new WorldView(models, { residency, lod, user: 'play', animate: true });
    playScene.add(playView.root);
    const playCamera = new T.PerspectiveCamera(65, camera.aspect, 0.04, 400);
    const manifest = structuredClone(doc.manifest);
    const sim = new WorldRuntime(
      manifest,
      async (key) => {
        // Unsaved tiles stay pinned in the document, so Play always sees the latest edits.
        const t = doc.loaded(key);
        if (t) return structuredClone(t);
        const e = manifest.tiles.find((m) => tileKey(m.x, m.z) === key)!;
        const text = await store.get(`tile:${key}:${e.rev}`);
        if (text === undefined) throw Error('Missing tile ' + key);
        return decodeTile(text);
      },
      { onMount: (t) => playView.show(t), onUnmount: (t) => playView.hide(tileKey(t.x, t.z)) },
    );
    surface?.off();
    play = { sim, scene: playScene, camera: playCamera, view: playView, acc: 0, t0: performance.now() };
    pipeline.setView(playScene, playCamera);
    el('pad').hidden = false;
    el('play').textContent = '■ Stop';
    el('tools').inert = true;
    showSelection();
    await sim.whenReady();
    if (play?.sim !== sim) return;
    view.suspendObjects(true);
    residency.use('palette', []);
    metrics.playReadyMs = Math.round(performance.now() - play.t0);
  }
  function stopPlay() {
    if (!play) return;
    // Reacquire shared models before dropping the Play view's last reference.
    view.suspendObjects(false);
    residency.use('palette', selectedModel ? [selectedModel] : []);
    play.sim.dispose();
    play.view.dispose();
    play.scene.clear();
    play = undefined;
    pipeline.setView(scene, camera);
    el('pad').hidden = true;
    el('play').textContent = '▶ Play';
    el('tools').inert = false;
    showSelection();
    notify('Back to editing');
  }
  el('play').onclick = () => (play ? stopPlay() : void startPlay().catch((e) => notify(e)));
  const held = (code: string, on: boolean) => {
    if (!play) return;
    if (on) play.sim.keys.add(code);
    else play.sim.keys.delete(code);
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('#pad button')) {
    const code = b.dataset.key!;
    b.onpointerdown = (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      held(code, true);
    };
    b.onpointerup = b.onpointercancel = () => held(code, false);
  }
  window.addEventListener('keydown', (e) => {
    if (dialog.open || library.open) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      return void save();
    }
    if (e.key === 'Escape') return play ? stopPlay() : (cancelGesture(), setTool('orbit'));
    if (play && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
      play.sim.keys.add(e.code);
    }
  });
  window.addEventListener('keyup', (e) => play?.sim.keys.delete(e.code));
  window.addEventListener('blur', () => play?.sim.keys.clear());

  // ---- status --------------------------------------------------------------------------
  function status() {
    const dirty = doc.dirtyKeys();
    const unsaved = dirty.length + (doc.headerDirty && !dirty.length ? 1 : 0);
    el('save').textContent = conflict
      ? 'Conflict…'
      : unsaved
        ? `Save (${dirty.length} tile${dirty.length === 1 ? '' : 's'})`
        : 'Saved';
    el('save').classList.toggle('conflict', !!conflict);
    el<HTMLButtonElement>('undo').disabled = !doc.canUndo;
    el<HTMLButtonElement>('redo').disabled = !doc.canRedo;
    const [sx, sz] = doc.manifest.spawn;
    const y = ground(sx, sz);
    spawnMarker.visible = y !== undefined;
    spawnMarker.position.set(sx, (y ?? 0) + 0.15, sz);
    const last = lastSave
      ? ` · gen ${lastSave.generation}: wrote ${lastSave.written.length} tile${lastSave.written.length === 1 ? '' : 's'} (${Math.round(lastSave.bytes / 1024)} KiB, ${Math.round(lastSave.ms)} ms)`
      : '';
    const listed = doc.manifest.assets?.length ?? 0;
    el('status').textContent =
      doc.manifest.name +
      // Trouble first: a phone shows two lines.
      (saveError ? ' · last save failed' : '') +
      (conflict ? ' · not saving: another tab saved first' : '') +
      (view.copyStats.copies ? ' · ' + copySummary(view) : '') +
      ` · ${doc.manifest.tiles.length} tiles · ${doc.tiles.size} in memory · ${view.size} shown` +
      (listed || models.size ? ` · ${plural(listed, 'model')}, ${residency.resident} loaded` : '') +
      last;
    drawMap();
    drawModels();
    showSelection();
  }
  if (report.recovery !== 'none')
    notify(
      report.recovery === 'rolled-forward'
        ? 'Finished an interrupted save: every tile it started had been written.'
        : `Discarded an interrupted save; the world is as of the last complete save (${report.orphans} partial tiles removed).`,
    );
  else setTool('orbit');
  if (query.has('missing')) notify('That world is not in this browser any more.');
  metrics.recovery = report.recovery;
  /** Edits a closed or crashed tab could not save because another tab had saved first. */
  async function offerStashes() {
    const live = await liveSessions();
    for (const s of await readStashes(store)) {
      // Without Web Locks a live tab cannot be told from a closed one; offer it anyway; a live
      // tab writes its backup again at its next autosave.
      if (s.session === session || live?.has(s.session)) continue;
      const ui = sheet(
        'Unsaved edits from a closed tab',
        `A tab closed on ${new Date(s.saved).toLocaleString()} with edits on ${plural(s.texts.length, 'tile')} that it could not save, because another tab had saved this world first.`,
        [
          { id: 'copy', label: 'Save them as a copy', primary: true },
          { id: 'discard', label: 'Discard them' },
          { id: 'later', label: 'Not now' },
        ],
      );
      const choice = await ui.done;
      if (choice === 'copy') return saveCopy(ui, stashSnapshot(s), s.session);
      if (choice === 'discard') await dropStash(store, s.session);
      ui.close();
      metrics.stashChoice = choice;
    }
  }

  // ---- loop ----------------------------------------------------------------------------
  const resize = new ResizeObserver(() => {
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (play) {
      play.camera.aspect = w / h;
      play.camera.updateProjectionMatrix();
    }
    pipeline.resize(w, h);
    invalidate();
  });
  resize.observe(viewport);
  const f0 = performance.now();
  await retarget(true);
  status();
  metrics.firstWindowMs = Math.round(performance.now() - f0);
  void refreshWorldList()
    .then(() => sweepAbandoned())
    .then((n) => (metrics.sweptSlots = n))
    .catch((e) => console.warn('World list', e));
  const stashes = offerStashes().catch((e) => notify(e));
  let last = performance.now(),
    frames = 0,
    firstFrame = false;
  pipeline.renderer.setAnimationLoop(() => {
    const now = performance.now(),
      dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (play) {
      play.acc = Math.min(play.acc + dt, 0.25);
      while (play.acc >= 1 / 60) {
        play.sim.step();
        play.acc -= 1 / 60;
      }
      const p = play.sim.player;
      play.camera.position.set(p.x, p.y + 1.6, p.z);
      play.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      play.view.update(dt);
      if (frames % 10 === 0) {
        const s = play.sim.stats;
        el('msg').textContent = play.sim.ready
          ? `Tile ${tileKey(...tileAt(p.x, p.z))} · ${p.x.toFixed(1)}, ${p.z.toFixed(1)} · resident ${play.sim.resident.size} · loaded ${s.mounted} · unloaded ${s.released} · models ${residency.resident}`
          : 'Loading the spawn tile…';
      }
    } else {
      orbit.update();
      void retarget();
    }
    // A progress sheet covers the view: leave the main thread to the export or import.
    if (busy && frames % 30) return void frames++;
    if (redraw || play || frames % 60 === 0) {
      redraw = false;
      if (play) play.view.detail(play.camera.position);
      else view.detail(camera.position);
      pipeline.render(dt);
    }
    if (!firstFrame) {
      firstFrame = true;
      metrics.firstFrameMs = Math.round(performance.now() - t0);
    }
    if (++frames % 60 === 0) {
      metrics.heapMiB = heapMiB();
      el('perf').textContent = ` · ${pipeline.backendName}` + (metrics.heapMiB ? ` · heap ${metrics.heapMiB} MiB` : '');
    }
  });

  // Test and debugging hooks. Not part of a stable API.
  Object.assign(window, {
    __world: {
      doc,
      store,
      metrics,
      view,
      models,
      residency,
      importModel,
      selectModel,
      /** Renderer memory and model residency, for leak checks. */
      memory() {
        const info = pipeline.renderer.info as unknown as { memory?: { geometries: number; textures: number } };
        return {
          geometries: info.memory?.geometries ?? null,
          textures: info.memory?.textures ?? null,
          catalog: models.size,
          held: residency.held.length,
          resident: residency.resident,
          stats: { ...residency.stats },
          standIns: view.standIns() + (play?.view.standIns() ?? 0),
          mixers: play?.view.mixers.length ?? 0,
          savedTriangles: (play?.view ?? view).savedTriangles,
          heapMiB: heapMiB(),
          failed: Object.fromEntries(residency.failed),
        };
      },
      get playView() {
        return play?.view;
      },
      backend: () => pipeline.backendName,
      gpuFailed: () => pipeline.failed,
      get play() {
        return play?.sim;
      },
      save,
      saving: () => saving,
      session,
      slot,
      stashes: () => stashes,
      get conflict() {
        return conflict;
      },
      exportFile,
      importFile,
      listWorlds,
      /** Apply an edit the way a tool does: refresh the view and schedule autosave. */
      apply(e: WorldEdit) {
        edit(() => doc.apply(e));
      },
      setWriteDelay(ms: number) {
        IndexedWorldStore.writeDelayMs = ms;
      },
      setTool,
      failNextSave(afterWrites: number) {
        store.failAfter = afterWrites;
      },
      async lookAt(x: number, z: number) {
        const dx = x - orbit.target.x,
          dz = z - orbit.target.z;
        orbit.target.x += dx;
        orbit.target.z += dz;
        camera.position.x += dx;
        camera.position.z += dz;
        orbit.update();
        camera.updateMatrixWorld();
        await retarget();
      },
      /** Screen position of a world point, for driving pointer input in tests. */
      project(x: number, y: number, z: number) {
        const v = new T.Vector3(x, y, z).project(camera);
        const r = canvas.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
      ground,
    },
  });
  window.addEventListener('beforeunload', (e) => {
    if (leaving || (!unsaved() && !conflict)) return;
    // A save may still be on its way, or edits conflict: ask before the tab goes.
    void save();
    if (unsaved()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted || leaving) return;
    void save();
    pipeline.renderer.setAnimationLoop(null);
    stopPlay();
    resize.disconnect();
    for (const frame of selectionFrames) frame.dispose();
    view.dispose();
    residency.dispose();
    preparation.dispose();
    orbit.dispose();
    pipeline.dispose();
    models.dispose();
  });
}
