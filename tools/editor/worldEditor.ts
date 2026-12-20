/// <reference types="vite/client" />
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import { box, type SceneNode } from '../../src/experimental/scene';
import { importProject } from '../../src/experimental/project';
import type { Brush } from '../../src/experimental/landscape';
import {
  createWorld,
  decodeTile,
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
} from '../../src/experimental/worldTiles';
import { WorldRuntime } from '../../src/experimental/worldRuntime';
import { ModelCatalog } from './models';
import { IndexedWorldStore } from './worldStore';
import { WorldView } from './worldView';
import { sampleWorld, stressWorld } from './worldSamples';

type Tool = 'orbit' | Brush | 'move' | 'pine' | 'rock' | 'post' | 'erase' | 'spawn';
const el = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const heapMiB = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? Math.round((m.usedJSHeapSize / 1048576) * 10) / 10 : null;
};
/** Edit mode shows a 3 × 3 window around the orbit target and keeps a 5 × 5 ring of tile
 * data so brushes and moves at the window edge always find their neighbors. */
const SHOW = 1,
  KEEP = 2,
  DROP = 3;

export async function startWorlds() {
  const query = new URLSearchParams(location.search);
  const which = query.get('world') ?? 'sample';
  const stressN = Math.max(4, Math.min(64, Number(query.get('n') ?? 16) | 0));
  const pick = el<HTMLSelectElement>('worldPick');
  pick.value = ['sample', 'stress', 'imported'].includes(which) ? which : 'sample';
  pick.querySelector('option[value=stress]')!.textContent = `Stress ${stressN} × ${stressN}`;
  const store = new IndexedWorldStore(which === 'stress' ? 'stress-' + stressN : which);
  const metrics: Record<string, number | string | null> = { world: which };

  // Open, recovering an interrupted save, or create the sample on first use.
  const t0 = performance.now();
  let opened = query.has('reset') ? undefined : await openWorld(store);
  let report: OpenReport = opened?.report ?? { recovery: 'none', orphans: 0 };
  if (!opened) {
    if (which === 'imported') {
      el('msg').textContent = 'No imported scene yet. Choose Import scene.';
      const s = sampleWorld();
      await createWorld(store, 'Empty import', [s.tiles[4]], s.spawn);
    } else {
      const g0 = performance.now();
      const s = which === 'stress' ? stressWorld(stressN) : sampleWorld();
      metrics.generateMs = Math.round(performance.now() - g0);
      const created = await createWorld(store, s.name, s.tiles, s.spawn);
      metrics.initialSaveMs = Math.round(created.report.ms);
    }
    opened = (await openWorld(store))!;
    report = opened.report;
  }
  const doc: WorldDocument = opened.doc;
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
  const orbit = new OrbitControls(camera, canvas);
  orbit.touches = { ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_PAN };
  orbit.maxPolarAngle = 1.45;
  orbit.maxDistance = 140;
  const [sx, sz] = doc.manifest.spawn;
  orbit.target.set(sx, 0, sz);
  camera.position.set(sx + 26, 30, sz + 34);
  orbit.update();

  const models = new ModelCatalog();
  const view = new WorldView(models);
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
  function save() {
    clearTimeout(saveTimer);
    saving = saving.then(async () => {
      if (doc.inTransaction || dragging) return schedule();
      if (!doc.dirtyKeys().length && !doc.headerDirty) return;
      el('save').textContent = 'Saving…';
      try {
        lastSave = await saveWorld(store, doc);
        saveError = undefined;
      } catch (e) {
        saveError = e;
        notify('Save interrupted: ' + (e as Error).message + '. Your edits are still here; Save to retry.');
      }
      status();
    });
    return saving;
  }
  function schedule() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1500);
  }

  // ---- edits ---------------------------------------------------------------------------
  function refresh(keys: TileKey[], terrainOnly = false) {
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
  el('save').onclick = () => void save();

  // ---- tools ---------------------------------------------------------------------------
  let tool: Tool = 'orbit';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tools button'))
    b.onclick = () => setTool(b.dataset.tool as Tool);
  function setTool(t: Tool) {
    tool = t;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#tools button'))
      b.setAttribute('aria-pressed', String(b.dataset.tool === t));
    orbit.enableRotate = t === 'orbit';
    ring.visible = false;
    notify(
      t === 'orbit'
        ? 'Drag to orbit · pinch or scroll to zoom · two fingers to pan'
        : t === 'move'
          ? 'Drag an object; it may cross into a neighboring tile'
          : 'One finger edits · two fingers pan and zoom',
    );
  }
  const radius = el<HTMLInputElement>('radius');
  const raycaster = new T.Raycaster();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0.5);
  function aim(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
      camera,
    );
  }
  function groundHit() {
    const hit = raycaster.intersectObjects(view.terrainMeshes(), false)[0]?.point;
    return hit ?? raycaster.ray.intersectPlane(plane, new T.Vector3()) ?? undefined;
  }
  const pointers = new Set<number>();
  let stroke: { pointer: number; last?: T.Vector3; level: number; mode: Brush } | undefined;
  let dragging: { pointer: number; id: string; obj: T.Object3D; lift: number } | undefined;
  function cancelGesture() {
    if (stroke) {
      stroke = undefined;
      refresh(doc.rollback());
      notify('Stroke cancelled');
    }
    if (dragging) {
      const k = doc.ownerOf(dragging.id);
      dragging = undefined;
      if (k) refresh([k]);
    }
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
  function place(kind: 'pine' | 'rock' | 'post', p: T.Vector3) {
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
    edit(() => doc.apply({ kind: 'place', node: n }));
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
      if (!id) return notify('Nothing to ' + tool + ' here');
      if (tool === 'erase') return edit(() => doc.apply({ kind: 'remove', id }));
      const obj = view.object(id)!;
      const node = doc.node(id)!;
      dragging = {
        pointer: e.pointerId,
        id,
        obj,
        lift: node.position[1] - (ground(node.position[0], node.position[2]) ?? 0),
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const p = groundHit();
    if (!p) return;
    if (tool === 'pine' || tool === 'rock' || tool === 'post') return place(tool, p);
    if (tool === 'spawn') return edit(() => doc.apply({ kind: 'spawn', x: p.x, z: p.z }));
    doc.begin();
    stroke = { pointer: e.pointerId, level: p.y, mode: tool };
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
      ring.scale.setScalar(['pine', 'rock', 'post', 'spawn'].includes(tool) ? 0.35 : radius.valueAsNumber);
    }
    if (stroke?.pointer === e.pointerId && p) dab(p);
    if (dragging?.pointer === e.pointerId && p) {
      const y = ground(p.x, p.z);
      dragging.obj.position.set(p.x, (y ?? p.y) + dragging.lift, p.z);
      notify('Moving into tile ' + tileKey(...tileAt(p.x, p.z)));
    }
  });
  function release(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (stroke?.pointer === e.pointerId) {
      stroke = undefined;
      const keys = doc.commit();
      refresh(keys);
      if (keys.length) notify(`Stroke changed ${keys.length} tile${keys.length > 1 ? 's' : ''}: ${keys.join(' ')}`);
      schedule();
    }
    if (dragging?.pointer === e.pointerId) {
      const { id, obj } = dragging;
      dragging = undefined;
      const from = doc.ownerOf(id);
      const [x, y, z] = obj.position.toArray();
      edit(() => {
        try {
          const keys = doc.apply({ kind: 'move', id, x, y, z });
          notify(`${doc.node(id)?.name ?? id} → tile ${doc.ownerOf(id)} (id ${id.slice(0, 8)})`);
          return keys;
        } catch (err) {
          notify(err);
          return [from!];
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

  // ---- classic scenes ------------------------------------------------------------------
  const file = el<HTMLInputElement>('sceneFile');
  el('importScene').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const project = importProject(await f.text());
      if (project.models.size) throw Error('Worlds do not carry imported GLB models yet. Remove models first.');
      const w = worldFromScene(project.scene, f.name);
      if (
        !confirm(
          `Replace the Imported scene world with ${f.name} (${w.tiles.length} tile${w.tiles.length > 1 ? 's' : ''})?`,
        )
      )
        return;
      await createWorld(new IndexedWorldStore('imported'), w.name, w.tiles, w.spawn);
      location.search = '?world=imported';
    } catch (e) {
      notify(e);
    }
  };
  el('exportScene').onclick = async () => {
    try {
      await ensure(['0,0']);
      const t = doc.loaded('0,0');
      if (!t) throw Error('This world has no tile 0,0');
      const blob = new Blob([JSON.stringify(sceneFromTile(t, doc.manifest.spawn))], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'scene.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      notify(e);
    }
  };
  pick.onchange = async () => {
    await save();
    location.search = '?world=' + pick.value + (pick.value === 'stress' ? '&n=' + stressN : '');
  };

  // ---- play ----------------------------------------------------------------------------
  let play:
    | { sim: WorldRuntime; scene: T.Scene; camera: T.PerspectiveCamera; view: WorldView; acc: number; t0: number }
    | undefined;
  function look(e: PointerEvent) {
    if (!play || !(e.buttons & 1) || e.target !== canvas) return;
    const p = play.sim.player;
    p.yaw -= e.movementX * 0.006;
    p.pitch = T.MathUtils.clamp(p.pitch - e.movementY * 0.006, -1.4, 1.4);
  }
  async function startPlay() {
    cancelGesture();
    await save();
    const playScene = new T.Scene();
    playScene.background = scene.background;
    playScene.fog = new T.Fog(0x9fc2dc, 25, 58);
    playScene.add(sun.clone(), new T.HemisphereLight(0xeaf3ff, 0x6d7a5a, 1.5));
    const playView = new WorldView(models);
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
    play = { sim, scene: playScene, camera: playCamera, view: playView, acc: 0, t0: performance.now() };
    pipeline.setView(playScene, playCamera);
    el('pad').hidden = false;
    el('play').textContent = '■ Stop';
    el('tools').inert = true;
    await sim.whenReady();
    metrics.playReadyMs = Math.round(performance.now() - play.t0);
  }
  function stopPlay() {
    if (!play) return;
    play.sim.dispose();
    play.view.dispose();
    play.scene.clear();
    play = undefined;
    pipeline.setView(scene, camera);
    el('pad').hidden = true;
    el('play').textContent = '▶ Play';
    el('tools').inert = false;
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
    el('save').textContent = unsaved ? `Save (${dirty.length} tile${dirty.length === 1 ? '' : 's'})` : 'Saved';
    el<HTMLButtonElement>('undo').disabled = !doc.canUndo;
    el<HTMLButtonElement>('redo').disabled = !doc.canRedo;
    const [sx, sz] = doc.manifest.spawn;
    const y = ground(sx, sz);
    spawnMarker.visible = y !== undefined;
    spawnMarker.position.set(sx, (y ?? 0) + 0.15, sz);
    const last = lastSave
      ? ` · gen ${lastSave.generation}: wrote ${lastSave.written.length} tile${lastSave.written.length === 1 ? '' : 's'} (${Math.round(lastSave.bytes / 1024)} KiB, ${Math.round(lastSave.ms)} ms)`
      : '';
    el('status').textContent =
      `${doc.manifest.name} · ${doc.manifest.tiles.length} tiles · ${doc.tiles.size} in memory · ${view.size} shown` +
      last +
      (saveError ? ' · last save failed' : '');
    drawMap();
  }
  if (report.recovery !== 'none')
    notify(
      report.recovery === 'rolled-forward'
        ? 'Finished an interrupted save: every tile it started had been written.'
        : `Discarded an interrupted save; the world is as of the last complete save (${report.orphans} partial tiles removed).`,
    );
  else setTool('orbit');
  metrics.recovery = report.recovery;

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
  });
  resize.observe(viewport);
  const f0 = performance.now();
  await retarget(true);
  status();
  metrics.firstWindowMs = Math.round(performance.now() - f0);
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
      if (frames % 10 === 0) {
        const s = play.sim.stats;
        el('msg').textContent = play.sim.ready
          ? `Tile ${tileKey(...tileAt(p.x, p.z))} · ${p.x.toFixed(1)}, ${p.z.toFixed(1)} · resident ${play.sim.resident.size} · loaded ${s.mounted} · unloaded ${s.released}`
          : 'Loading the spawn tile…';
      }
    } else {
      orbit.update();
      void retarget();
    }
    pipeline.render(dt);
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
      get play() {
        return play?.sim;
      },
      save,
      saving: () => saving,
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
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    void save();
    pipeline.renderer.setAnimationLoop(null);
    stopPlay();
    resize.disconnect();
    view.dispose();
    orbit.dispose();
    pipeline.dispose();
    models.dispose();
  });
}
