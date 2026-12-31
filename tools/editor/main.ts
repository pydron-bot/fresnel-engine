import { pierScene, framePier } from './pier';
import { surfaceTool } from './surfaceTool';
import { applyPoses } from './surfacePlacement';
import { EditorRaycaster } from './picking';
import { aimAt, sceneRows } from './sceneTools';
/// <reference types="vite/client" />
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SceneHistory, box, type SceneNode } from '../../src/experimental/scene';
import {
  TEXTURE_PATTERNS,
  applyMaterialPreset,
  cloneSurface,
  decodeMaterialPreset,
  encodeMaterialPreset,
  type TexturePattern,
  type TextureRef,
} from '../../src/experimental/materials';
import { ScopeCapture } from '../../src/experimental/capture';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { duplicateSubtree, exportProject, importProject } from '../../src/experimental/project';
import { exportPrefab, instantiatePrefab } from '../../src/experimental/prefab';
import { previewSurfaceGraphValues } from '../../src/experimental/shaderMaterial';
import { checkShaderPreview } from './shaderPreview';
import { graphPanel } from './graphPanel';
import { rulePanel } from './rulePanel';
import { ModelCatalog } from './models';
import { collisionScene, deleteSelection, reparent, selectionRoots } from '../../src/experimental/hierarchy';
import { type SceneDocument } from '../../src/experimental/scene';
import { type Project } from '../../src/experimental/project';
import { createObject, releaseObject } from './parts';
import { DraftWriter, loadDraft, readDraft, listDrafts, saveBayPreview, type DraftInfo } from './autosave';
import { reviewDrafts } from './draftPanel';
import { ENGINE_VERSION } from '../../src/version';
import { studioLayout } from './layout';
import { inspectFrame } from './inspector';
import { GamePipeline, tierFromUrlOrDevice } from '../../src/webgpu/game/gamePipeline';
import { SceneMusic } from './music/playback';
import { draftKey, downloadScore } from './music/files';
import { readMusic } from '../../src/experimental/sceneMusic';
import { PlaySession } from './play';
import { brushTools } from './brush';
async function boot() {
  let models = new ModelCatalog();
  let busy = false;
  let preview: PlaySession | null = null;

  const el = (id: string) => document.getElementById(id)!;
  const view = document.querySelector('main')!;
  const query = new URLSearchParams(location.search);
  const baySample = query.get('sample') === 'bay';
  const signals = query.get('sample') === 'signals';
  const gateDemo = signals || query.get('sample') === 'gate';
  const wallSample = query.get('sample') === 'wall';
  const pier = query.get('sample') === 'pier';
  const slot = pier ? 'pier-draft' : signals
    ? 'signals-draft'
    : baySample
      ? 'bay-draft'
      : gateDemo
        ? 'gate-draft'
        : wallSample
          ? 'wall-draft'
          : 'latest';
  let initial: SceneDocument = { version: 1, nodes: [box('Box 1')] };
  if (baySample) {
    const { district } = await import('../../examples/bay/district');
    const project = query.has('edited') ? await loadDraft('bay-preview') : undefined;
    initial = project?.scene ?? district();
    if (project) for (const [key, asset] of project.models) await models.add(key, asset);
    (el('rain') as HTMLInputElement).value = String(Number(query.get('rain') ?? 0) * 100);
    el('bayPreview').hidden = false;
  }
  if (pier) initial = pierScene();
  if (gateDemo) {
    const { gateSample, signalsSample } = await import('./gateSample');
    initial = signals ? signalsSample() : gateSample();
  }
  if (wallSample) {
    // Reuse the lab's two deterministic wall states without fetching a project or touching saved drafts.
    const { Range } = await import('../../examples/features/roadmap/range');
    const range = new Range();
    if (query.get('state') === 'open') range.hit();
    initial = range.document();
    (el('rain') as HTMLInputElement).value = query.get('rain') ?? '0';
  }
  let history = new SceneHistory(initial);
  let selected =
    initial.nodes.find((n) => n.id === (baySample ? 'Beacon' : gateDemo ? 'Door' : 'support'))?.id ??
    initial.nodes[0]?.id ??
    '';
  const world = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.05, 500);
  camera.position.set(5, 4, 6);
  const pipeline = await GamePipeline.create(world, camera, {
    tier: new URLSearchParams(location.search).has('tier') ? tierFromUrlOrDevice() : 'phone',
    renderer: { trackTimestamp: new URLSearchParams(location.search).has('timings') },
    autoResize: false,
    container: null,
    backend: location.search.includes('webgl') ? 'webgl' : 'auto',
    onFatal: notify,
  });
  const renderer = pipeline.renderer;
  const layout = studioLayout(pipeline, () => preview?.sim);
  el('catalog').onclick = () =>
    download('fresnel-assets.json', JSON.stringify(Object.fromEntries(models.allMetadata()), null, 2));
  el('perf').dataset.backend = pipeline.backendName;
  el('perf').textContent = pipeline.backendName + ' · Capture CPU';
  const canvas = renderer.domElement;
  view.append(canvas);
  // A quick flick over the picture is no scroll of the page: the browser would swallow the next tap to stop it.
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  const orbit = new OrbitControls(camera, canvas);
  if (baySample) {
    camera.position.set(19, 16, -31);
    orbit.target.set(0, 3, -2);
    orbit.update();
  }
  const key = new T.DirectionalLight(0xffffff, 3);
  key.position.set(4, 7, 3);
  const grid = new T.GridHelper(40, 40, 0x596574, 0x313a48);
  grid.position.y = -0.51;
  world.background = new T.Color(0x11161e);
  world.add(grid, key, new T.HemisphereLight(0xeaf3ff, 0x8392a6, 1.6));

  const meshes = new Map<string, T.Object3D>();
  let surface: ReturnType<typeof surfaceTool> | undefined;
  const gizmo = new TransformControls(camera, canvas);
  gizmo.setSize(0.8);
  world.add(gizmo.getHelper());
  // The proxy inherits the selected mesh's entire hierarchy. Only the local collider
  // fields are committed. The orange outline previews the actual world AABB.
  const colliderProxy = new T.Object3D();
  const unitBox = new T.Box3(new T.Vector3(-0.5, -0.5, -0.5), new T.Vector3(0.5, 0.5, 0.5));
  let colliderTarget: string | undefined;
  function targetCollider(id?: string) {
    colliderTarget = id;
    el('translate').textContent = id ? 'Offset' : 'Move';
    el('scale').textContent = id ? 'Size' : 'Scale';
    (el('rotate') as HTMLButtonElement).disabled = !!id;
    if (id) surface?.off();
    gizmo.setSpace(id ? 'local' : 'world');
    if (id && gizmo.mode === 'rotate') el('translate').click();
  }
  let manipulating = false,
    cancelled = false;
  gizmo.addEventListener('dragging-changed', (e) => {
    orbit.enabled = !e.value;
  });
  /** Put the object back where the drag found it. */
  function cancelDrag() {
    if (!gizmo.dragging) return;
    cancelled = true;
    gizmo.reset();
  }
  // The gizmo only hears a finger lifting. A call or a system gesture takes the touch away instead, and left the
  // drag running: the camera locked, every edit refused. A second finger ends the drag too, as in Worlds.
  const letGo = () => {
    cancelDrag();
    gizmo.pointerUp(null);
  };
  const fingers = new Set<number>();
  let gizmoWas = true,
    pinched = false;
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      fingers.add(e.pointerId);
      if (fingers.size === 1) pinched = false;
      if (fingers.size !== 2) return;
      pinched = true;
      letGo();
      // Nor may the second finger take hold of it, wherever it lands.
      gizmoWas = gizmo.enabled;
      gizmo.enabled = false;
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'] as const)
    window.addEventListener(type, (e) => {
      if (type === 'pointercancel') letGo();
      const pinching = fingers.size > 1;
      if (fingers.delete(e.pointerId) && pinching && fingers.size < 2) gizmo.enabled = gizmoWas;
    });
  gizmo.addEventListener('mouseDown', () => {
    manipulating = true;
    cancelled = false;
  });
  gizmo.addEventListener('objectChange', () => {
    if (gizmo.object === colliderProxy) {
      colliderProxy.updateWorldMatrix(true, false);
      collisions.bounds.get(selected)!.copy(unitBox).applyMatrix4(colliderProxy.matrixWorld);
    } else if (gizmo.object) selection.box.setFromObject(gizmo.object);
  });
  gizmo.addEventListener('mouseUp', () => {
    const obj = gizmo.object;
    if (!obj || cancelled) {
      refresh();
      return;
    }
    guard(() =>
      edit((doc) => {
        const n = doc.nodes.find((n) => n.id === selected)!;
        if (obj === colliderProxy) {
          obj.position.toArray(n.collider!.offset);
          obj.scale.toArray(n.collider!.size);
          return;
        }
        obj.position.toArray(n.position);
        obj.quaternion.toArray(n.rotation);
        obj.scale.toArray(n.scale);
      }),
    );
  });
  for (const mode of ['translate', 'rotate', 'scale'] as const) {
    el(mode).onclick = () => {
      surface?.off();
      gizmo.setMode(mode);
      for (const button of ['translate', 'rotate', 'scale'])
        el(button).setAttribute('aria-pressed', String(button === mode));
    };
  }
  el('translate').click();
  function frame() {
    const obj = meshes.get(selected);
    if (!obj) return;
    const bounds = colliderTarget ? collisions.bounds.get(selected)! : new T.Box3().setFromObject(obj);
    const sphere = bounds.getBoundingSphere(new T.Sphere());
    const radius = Math.max(0.01, sphere.radius);
    const dir = camera.position.clone().sub(orbit.target).normalize();
    const distance =
      (1.3 * radius) / Math.sin(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect)));
    orbit.target.copy(sphere.center);
    camera.position.copy(sphere.center).addScaledVector(dir, distance);
    camera.near = Math.min(0.05, distance / 100);
    camera.far = Math.max(500, distance * 10);
    camera.updateProjectionMatrix();
    orbit.update();
  }
  el('focus').onclick = frame;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && gizmo.dragging) return cancelDrag();
    if (
      busy ||
      preview ||
      gizmo.dragging ||
      (e.target instanceof Element && !!e.target.closest('input,textarea,select,[contenteditable]')) ||
      e.altKey
    )
      return;
    if (e.key === 'Escape' && colliderTarget) {
      targetCollider();
      refresh();
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const shortcut = (
        { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', d: 'duplicate', s: 'save', o: 'open' } as Record<
          string,
          string
        >
      )[e.key.toLowerCase()];
      if (shortcut) {
        e.preventDefault();
        el(shortcut).click();
      }
      return;
    }
    const action = (
      { delete: 'remove', w: 'translate', e: 'rotate', r: 'scale', f: 'focus' } as Record<string, string>
    )[e.key.toLowerCase()];
    if (action) el(action).click();
  });

  const selection = new T.Box3Helper(new T.Box3(), 0x71e9ce);
  world.add(selection);
  function notify(message: unknown) {
    el('msg').textContent = String(message);
  }
  let picks = new Set([selected]);
  function choose(id: string, extend = false) {
    if (!extend) picks.clear();
    if (extend && picks.has(id) && picks.size > 1) picks.delete(id);
    else picks.add(id);
    selected = picks.has(id) ? id : ([...picks].at(-1) ?? '');
  }
  function moveTo(parent: string | null) {
    guard(() => edit((doc) => reparent(doc, picks, parent)));
  }
  function dropTarget(button: HTMLElement, parent: string | null) {
    button.ondragover = (e) => {
      if (e.dataTransfer?.types.includes('application/x-fresnel')) {
        e.preventDefault();
        button.dataset.drop = 'true';
      }
    };
    button.ondragleave = () => delete button.dataset.drop;
    button.ondrop = (e) => {
      e.preventDefault();
      delete button.dataset.drop;
      const id = e.dataTransfer?.getData('application/x-fresnel');
      if (!id || !meshes.has(id)) return;
      if (!picks.has(id)) choose(id);
      moveTo(parent);
    };
  }
  dropTarget(el('root'), null);
  el('root').onclick = () => moveTo(null);
  el('group').onclick = () =>
    guard(() =>
      edit((doc) => {
        if (!picks.size) return;
        const group = box(T.MathUtils.generateUUID());
        group.group = true;
        group.name = 'Group';
        const roots = selectionRoots(doc, picks);
        // Group pivot starts at the world position of the active selection.
        meshes.get(selected)!.getWorldPosition(new T.Vector3()).toArray(group.position);
        doc.nodes.push(group);
        reparent(doc, new Set(roots.map((n) => n.id)), group.id);
        choose(group.id);
      }),
    );
  el('remove').onclick = () => guard(() => edit((doc) => deleteSelection(doc, picks)));
  el('light').onclick = () =>
    guard(() =>
      edit((doc) => {
        const kind = (el('kind') as HTMLSelectElement).value as 'point' | 'spot' | 'directional';
        const lamp = box(T.MathUtils.generateUUID());
        lamp.name = kind + ' light';
        lamp.light = { kind, color: '#fff3da', intensity: kind === 'directional' ? 2 : 30 };
        lamp.position = [0, 3, 0];
        doc.nodes.push(lamp);
        choose(lamp.id);
      }),
    );
  el('snap').onclick = () => {
    const enabled = el('snap').getAttribute('aria-pressed') !== 'true';
    el('snap').setAttribute('aria-pressed', String(enabled));
    gizmo.setTranslationSnap(enabled ? 0.25 : null);
    gizmo.setRotationSnap(enabled ? Math.PI / 12 : null);
    gizmo.setScaleSnap(enabled ? 0.1 : null);
  };
  const nodeFilter = el('searchNodes') as HTMLInputElement;
  function filterTree() {
    const needle = nodeFilter.value.trim().toLowerCase();
    for (const b of el('nodes').querySelectorAll('button'))
      b.hidden = !!needle && !b.dataset.search?.includes(needle);
  }
  nodeFilter.oninput = filterTree;
  function treeRows(nodes: SceneNode[]) {
    const tree = el('nodes');
    for (const { node: n, depth } of sceneRows(nodes)) {
      const b = document.createElement('button');
      b.textContent = (n.group ? '▾ ' : n.light ? '☀ ' : n.model ? '◇ ' : '▫ ') + (n.name ?? n.id);
      b.dataset.search = [n.id, n.name, n.parent].join(' ').toLowerCase();
      b.style.paddingLeft = 6 + depth * 13 + 'px';
      b.title = (n.name ?? n.id) + ' · Ctrl or Shift to select more. Drag onto a parent.';
      b.setAttribute('aria-pressed', String(picks.has(n.id)));
      b.onclick = (e) => {
        choose(n.id, e.ctrlKey || e.metaKey || e.shiftKey);
        refresh();
      };
      b.draggable = true;
      b.ondragstart = (e) => e.dataTransfer?.setData('application/x-fresnel', n.id);
      dropTarget(b, n.id);
      tree.append(b);
    }
    filterTree();
  }
  const outlines: T.Box3Helper[] = [];
  let collisions = collisionScene(history.read());
  function drawBounds(doc: SceneDocument) {
    for (const h of outlines) {
      h.removeFromParent();
      h.dispose();
    }
    outlines.length = 0;
    collisions = collisionScene(doc);
    for (const b of collisions.bounds.values()) {
      const h = new T.Box3Helper(b, 0xffb55d);
      if (b === collisions.bounds.get(colliderTarget ?? '')) {
        (h.material as T.LineBasicMaterial).depthTest = false;
        h.renderOrder = 20;
      }
      world.add(h);
      outlines.push(h);
    }
  }
  function placeAsset(key: string) {
    const asset = models.assets.get(key)!;
    const base = asset.name.replace(/\.glb$/i, '').trim() || 'Model';
    let id = base,
      i = 2;
    while (meshes.has(id)) id = base + ' ' + i++;
    const n = box(id);
    n.model = key;
    if (baySample) n.position = [orbit.target.x, 0, orbit.target.z];
    else n.position[0] = meshes.size * 1.4;
    edit((doc) => doc.nodes.push(n));
    choose(id);
    refresh();
    frame();
  }
  function assetBrowser() {
    const list = el('assets');
    list.replaceChildren();
    for (const [key, asset] of models.assets) {
      const button = document.createElement('button');
      const image = document.createElement('img');
      image.alt = '';
      image.src = models.thumbnail(key);
      const label = document.createElement('span');
      label.textContent = asset.name;
      button.append(image, label);
      button.title = 'Place another ' + asset.name;
      button.onclick = () => guard(() => placeAsset(key));
      list.append(button);
    }
  }
  let timer: number | undefined;
  let generation = 0;
  function dirtyLabel() {
    el('save').textContent = history.dirty ? 'Export *' : 'Export';
  }
  /** A restored draft has a fresh, clean history, but its next replacement would overwrite the only copy. */
  let restoredDraft = false;
  function mayReplace() {
    if (history.dirty) return confirm('Discard changes since the last export?');
    return !restoredDraft || confirm('Replace the restored draft? Export it first to keep a copy.');
  }
  window.addEventListener('beforeunload', (e) => {
    if (history.dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  let writer = new DraftWriter(slot);
  let writing = Promise.resolve();
  const review = el('draftReview') as HTMLButtonElement;
  function draftStatus(status: string, label = 'Drafts', alert = false) {
    el('draft').textContent = status;
    review.textContent = label;
    review.toggleAttribute('data-alert', alert);
  }
  void listDrafts(slot)
    .then(({ main, copies }) => {
      if (generation || !main) return;
      if (query.has('continue')) {
        // From Studio home: straight back into the draft.
        return readDraft(slot).then((found) => {
          if (found && !generation) return restore(found.project, found.info).then(() => undefined);
        });
      }
      draftStatus(
        'Local draft available · Restore to continue',
        copies.length ? 'Drafts · ' + copies.length + (copies.length === 1 ? ' copy' : ' copies') : 'Drafts',
      );
    })
    .catch(() => {
      if (!generation) draftStatus('Local storage unavailable · export JSON', 'Export needed', true);
    });

  function schedule() {
    dirtyLabel();
    clearTimeout(timer);
    generation++;
    el('draft').textContent = 'Saving…';
    timer = window.setTimeout(flush, 400);
  }
  function flush() {
    if (timer === undefined) return writing;
    clearTimeout(timer);
    timer = undefined;
    const revision = generation;
    const scene = history.read();
    const assets = new Map(
      scene.nodes.flatMap((n) => (n.model ? [[n.model, models.assets.get(n.model)!] as const] : [])),
    );
    writing = writer
      .save({ scene, models: assets })
      .then((info) => {
        if (revision !== generation) return;
        if (info.id === 'main') draftStatus('Autosaved locally');
        else draftStatus('Main draft protected · This tab saved a recovery copy', 'Copy saved · Review', true);
      })
      .catch((error) => {
        console.warn('Studio autosave failed', error);
        if (revision === generation) draftStatus('Autosave failed · export JSON', 'Export needed', true);
      });
    return writing;
  }

  async function replaceProject(project: Project) {
    const next = new ModelCatalog();
    try {
      collisionScene(project.scene);
      for (const n of project.scene.nodes) if (n.model && !project.models.has(n.model)) throw Error('Missing GLB');
      for (const [key, asset] of project.models) await next.add(key, asset);
    } catch (error) {
      next.dispose();
      throw error;
    }
    const previous = models;
    targetCollider();
    history = new SceneHistory(project.scene);
    restoredDraft = false;
    dirtyLabel();
    models = next;
    clearTimeout(timer);
    timer = undefined;
    generation++;
    if (writer.last && writer.last.id !== 'main') writer = new DraftWriter(slot);
    choose(project.scene.nodes[0]?.id ?? '');
    refresh();
    previous.dispose();
    assetBrowser();
    el('meta').textContent = models.assets.size + ' embedded models';
    draftStatus('Ready');
  }
  let clipboard = '';
  const stamp = el('stampPrefab') as HTMLButtonElement;
  const remember = (text: string) => {
    clipboard = text;
    stamp.disabled = false;
  };
  el('savePrefab').onclick = () => {
    try {
      if (picks.size !== 1 || !selected) throw Error('Select one root or group your selection first');
      const text = exportPrefab({ scene: history.read(), models: models.assets }, selected);
      download('prefab.json', text);
      remember(text);
      notify('Prefab saved · Place another copy to reuse');
    } catch (error) {
      notify(error);
    }
  };
  async function insertPrefab(text: string) {
    const doc = history.read();
    const result = instantiatePrefab({ scene: doc, models: models.assets }, text);
    const root = result.scene.nodes.find((n) => n.id === result.rootId)!;
    root.position[0] = orbit.target.x + 1.5;
    root.position[2] = orbit.target.z;
    let staged: ModelCatalog | undefined;
    const previous = models;
    try {
      if (result.models.size !== models.assets.size) {
        staged = new ModelCatalog();
        for (const [id, asset] of result.models) await staged.add(id, asset);
      }
      edit((d) => (d.nodes = result.scene.nodes));
    } catch (e) {
      staged?.dispose();
      throw e;
    }
    models = staged ?? previous;
    remember(text);
    targetCollider();
    choose(root.id);
    nodeFilter.value = '';
    refresh();
    if (staged) {
      previous.dispose();
      assetBrowser();
      el('meta').textContent = models.assets.size + ' embedded models';
    }
    frame();
    notify('Inserted prefab · ' + (result.scene.nodes.length - doc.nodes.length) + ' nodes');
  }
  stamp.onclick = async () => {
    if (preview || busy || !clipboard) return;
    busy = true;
    for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = true;
    try {
      await insertPrefab(clipboard);
    } catch (error) {
      notify(error);
    } finally {
      busy = false;
      for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = false;
    }
  };
  el('bayPreview').onclick = async () => {
    if (!baySample || preview || busy) return;
    busy = true;
    const revision = generation;
    const scene = history.read();
    try {
      if (!scene.nodes.length) throw Error('Add an object before opening Bay');
      if (scene.nodes.some((n) => /^pier-lock-[0-4]$/.test(n.id)))
        throw Error('Rename the pier-lock node reserved for Bay');
      const assets = new Map(
        scene.nodes.flatMap((n) => (n.model ? [[n.model, models.assets.get(n.model)!] as const] : [])),
      );
      await saveBayPreview({ scene, models: assets });
      if (revision !== generation) throw Error('Changes detected. Save the updated scene again.');
      const url = new URL('../bay/index.html', location.href);
      query.delete('sample');
      query.set('edited', '1');
      query.set('rain', String((el('rain') as HTMLInputElement).valueAsNumber / 100));
      url.search = query.toString();
      history.markExported();
      location.assign(url);
    } catch (error) {
      notify(error);
    } finally {
      busy = false;
    }
  };
  el('new').onclick = async () => {
    if (preview || busy || !mayReplace()) return;
    await replaceProject({ scene: { version: 1, nodes: [] }, models: new Map() });
    notify('Empty project');
  };
  async function restore(project: Project, info: DraftInfo) {
    if (!mayReplace()) return false;
    await replaceProject(project);
    writer = new DraftWriter(slot, info.id === 'main' ? info.version : undefined);
    writer.last = info;
    restoredDraft = true;
    const shared = info.id === 'main';
    draftStatus(shared ? 'Restored main draft' : 'Restored copy · Edits save separately');
    notify(shared ? 'Restored local autosave' : 'Restored recovery copy');
    return true;
  }
  review.onclick = async () => {
    if (preview || busy || gizmo.dragging) return;
    busy = true;
    try {
      await reviewDrafts(slot, {
        flush,
        current: () => writer.last,
        restore,
        download,
        removed: (info) => {
          if (writer.last?.version !== info.version) return;
          writer = new DraftWriter(slot);
          draftStatus('Local copy deleted · Export to keep this scene', 'Export needed', true);
        },
        promoted: (old, main) => {
          if (writer.last?.version === old.version) {
            writer = new DraftWriter(slot, main.version);
            writer.last = main;
            draftStatus('Autosaved locally');
          } else draftStatus('Shared draft changed · Restore to continue', 'Review drafts', true);
        },
      });
    } catch (error) {
      notify(error);
    } finally {
      busy = false;
    }
  };
  el('restore').onclick = async () => {
    if (preview || busy) return;
    busy = true;
    for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = true;
    try {
      const result = await readDraft(slot);
      if (!result) notify('No autosave on this origin');
      else await restore(result.project, result.info);
    } catch (e) {
      notify(e);
    } finally {
      busy = false;
      for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = false;
    }
  };

  function edit(fn: (doc: SceneDocument) => void) {
    history.edit((d) => {
      fn(d);
      collisionScene(d);
    });
    schedule();
  }
  function guard(fn: () => void) {
    try {
      fn();
    } catch (e) {
      notify(e);
    }
    refresh();
  }
  el('useMusic').onclick = () => guard(() => {
    const raw = localStorage.getItem(draftKey);
    if (!raw) throw Error('Open the music editor to start a draft first');
    const music = readMusic(raw);
    edit((doc) => { doc.music = music; });
    notify('Attached ' + music.name + ' · Press Play to listen');
  });
  el('clearMusic').onclick = () => guard(() => edit((doc) => { delete doc.music; }));
  el('saveMusic').onclick = () => {
    const music = history.read().music;
    if (music) downloadScore(music);
  };
  function refresh() {
    const doc = history.read();
    const { nodes } = doc;
    el('track').textContent = doc.music?.name ?? 'No score attached';
    for (const id of ['clearMusic', 'saveMusic']) (el(id) as HTMLButtonElement).disabled = !doc.music;
    brush.sync(doc);
    grid.visible = !doc.terrain && !brush.active();
    if (!nodes.some((n) => n.id === selected)) selected = nodes[0]?.id ?? '';
    picks = new Set([...picks].filter((id) => nodes.some((n) => n.id === id)));
    if (selected && !picks.has(selected)) choose(selected);
    gizmo.detach();
    colliderProxy.removeFromParent();
    const node = nodes.find((n) => n.id === selected);
    if (colliderTarget && (colliderTarget !== selected || !node?.collider)) targetCollider();
    for (const obj of meshes.values()) obj.removeFromParent();
    for (const obj of meshes.values()) releaseObject(obj);
    meshes.clear();
    const tree = el('nodes'),
      panel = el('props');
    tree.replaceChildren();
    panel.replaceChildren();
    for (const n of nodes) {
      const mesh = createObject(n, models);
      mesh.name = n.id;
      mesh.position.fromArray(n.position);
      mesh.scale.fromArray(n.scale);
      mesh.quaternion.fromArray(n.rotation);
      meshes.set(n.id, mesh);
    }
    treeRows(nodes);
    drawBounds({ version: 1, nodes });
    for (const n of nodes) (n.parent === null ? world : meshes.get(n.parent)!).add(meshes.get(n.id)!);
    selection.visible = !!selected;
    if (!node) return;
    const mesh = meshes.get(selected)!;
    if (colliderTarget && node.collider) {
      colliderProxy.position.fromArray(node.collider.offset);
      colliderProxy.scale.fromArray(node.collider.size);
      mesh.add(colliderProxy);
    }
    world.updateMatrixWorld();
    selection.box.setFromObject(mesh);
    if (!brush.active() && !surface?.active()) gizmo.attach(colliderTarget ? colliderProxy : mesh);
    function heading(text: string) {
      const h = document.createElement('h2');
      h.textContent = text;
      panel.append(h);
    }
    function field(name: string, value: number | string, write: (n: SceneNode, input: HTMLInputElement) => void) {
      const label = document.createElement('label'),
        input = document.createElement('input');
      input.type = typeof value === 'number' ? 'number' : 'color';
      input.value = String(value);
      input.step = '0.1';
      label.append(name, input);
      panel.append(label);
      input.onchange = () =>
        guard(() =>
          edit((d) => {
            const target = d.nodes.find((n) => n.id === selected)!;
            write(target, input);
            if (target.preset)
              for (const other of d.nodes)
                if (other.preset === target.preset) other.surface = cloneSurface(target.surface);
          }),
        );
    }
    for (const prop of ['position', 'scale'] as const) {
      heading(prop);
      node[prop].forEach((v, i) => field('XYZ'[i], v, (n, input) => (n[prop][i] = input.valueAsNumber)));
    }
    heading('Rotation °');
    const euler = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(node.rotation));
    for (const axis of ['x', 'y', 'z'] as const)
      field(axis.toUpperCase(), Number(T.MathUtils.radToDeg(euler[axis]).toFixed(3)), (n, i) => {
        euler[axis] = T.MathUtils.degToRad(i.valueAsNumber);
        new T.Quaternion().setFromEuler(euler).toArray(n.rotation);
      });
    heading('Object');
    const name = document.createElement('input');
    name.setAttribute('aria-label', 'Object name');
    name.value = node.name ?? node.id;
    name.onchange = () =>
      guard(() =>
        edit((d) => {
          d.nodes.find((n) => n.id === selected)!.name = name.value.trim();
        }),
      );
    panel.append(name);
    const parent = document.createElement('select');
    parent.setAttribute('aria-label', 'Parent');
    parent.add(new Option('Scene root', ''));
    for (const n of nodes) if (!picks.has(n.id)) parent.add(new Option(n.name ?? n.id, n.id));
    parent.value = node.parent ?? '';
    parent.onchange = () => moveTo(parent.value || null);
    panel.append(parent);
    if (node.light) {
      heading(node.light.kind + ' light');
      field('Tint', node.light.color, (n, i) => (n.light!.color = i.value));
      field('Intensity', node.light.intensity, (n, i) => (n.light!.intensity = i.valueAsNumber));
      return;
    }
    if (node.group) return;
    if (node.parent === null && !node.collider) {
      const fall = document.createElement('button');
      fall.id = 'fall';
      fall.textContent = node.falling ? 'Gravity on · disable' : 'Enable gravity on Play';
      fall.onclick = () =>
        guard(() =>
          edit((doc) => {
            const n = doc.nodes.find((n) => n.id === selected)!;
            n.falling = !n.falling;
          }),
        );
      panel.append(fall);
    }
    if (!node.prop && !node.model)
      panel.append(
        rulePanel(node.rule, (rule) =>
          guard(() => {
            edit((d) => {
              const target = d.nodes.find((n) => n.id === selected)!;
              if (rule) target.rule = rule;
              else delete target.rule;
            });
            notify(rule ? 'Rule saved · Press Play to test' : 'Rule removed');
          }),
        ),
      );
    heading('Static collision');
    const toggle = document.createElement('button');
    toggle.id = 'collider';
    toggle.textContent = node.collider ? 'Remove box collider' : 'Add box collider';
    toggle.onclick = () =>
      guard(() =>
        edit((doc) => {
          const n = doc.nodes.find((n) => n.id === selected)!;
          if (n.collider) delete n.collider;
          else n.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
        }),
      );
    panel.append(toggle);
    if (node.collider) {
      const handles = document.createElement('button');
      handles.id = 'handles';
      handles.textContent = colliderTarget ? 'Finish collider edit' : 'Edit collider handles';
      handles.setAttribute('aria-pressed', String(!!colliderTarget));
      handles.onclick = () => {
        if (brush.active()) brush.off();
        targetCollider(colliderTarget ? undefined : selected);
        refresh();
        notify(colliderTarget ? 'Orange box · W offset · R size · Esc finish' : 'Object transforms');
      };
      panel.append(handles);
      for (const k of ['size', 'offset'] as const)
        node.collider[k].forEach((v, i) =>
          field(k + ' ' + 'XYZ'[i], v, (n, input) => (n.collider![k][i] = input.valueAsNumber)),
        );
    }
    if (node.model) {
      heading('Source GLB');
      panel.append(models.assets.get(node.model)!.name);
      const metadata = models.metadata(node.model);
      if (metadata) {
        const p = document.createElement('p');
        p.textContent =
          metadata.triangles +
          ' triangles · ' +
          metadata.animations.length +
          ' clips · ' +
          metadata.bounds.size.map((x) => x.toFixed(2)).join(' × ') +
          ' m';
        panel.append(p, ...metadata.warnings);
      }
      return;
    }
    heading('Material');
    const presets = document.createElement('select');
    presets.setAttribute('aria-label', 'Material preset');
    presets.add(new Option('Independent', ''));
    for (const id of new Set(nodes.map((n) => n.preset))) if (id) presets.add(new Option(id, id));
    presets.value = node.preset ?? '';
    function assign(id: string) {
      guard(() =>
        edit((d) => {
          const target = d.nodes.find((n) => n.id === selected)!;
          if (!id) {
            delete target.preset;
            return;
          }
          const source = d.nodes.find((n) => n.preset === id);
          if (source) target.surface = cloneSurface(source.surface);
          target.preset = id;
        }),
      );
    }
    presets.onchange = () => assign(presets.value);
    const create = document.createElement('button');
    create.textContent = 'Create shared preset';
    create.onclick = () => {
      const id = prompt('New preset name')?.trim();
      if (!id) return;
      if (nodes.some((n) => n.preset === id)) return notify('Preset already exists');
      assign(id);
    };
    const exportPreset = document.createElement('button');
    exportPreset.textContent = 'Export preset';
    exportPreset.onclick = () =>
      guard(() => {
        const id = (node.preset ?? node.name ?? node.id).trim() || 'material';
        const data = encodeMaterialPreset({ format: 'fresnel-material-v1', id, surface: node.surface });
        download(id.replace(/[^a-z0-9_-]+/gi, '-') + '.material.json', data);
        notify('Exported preset ' + id);
      });
    const previewPart = node.prop ? mesh.children.at(-1) : mesh;
    const previewGraph = (graph: NonNullable<SceneNode['surface']['shader']>) =>
      previewPart instanceof T.Mesh &&
      previewPart.material instanceof T.MeshStandardNodeMaterial &&
      previewSurfaceGraphValues(previewPart.material, graph);
    async function verifySurface(surface: SceneNode['surface']) {
      if (!surface.shader) return true;
      if (busy || preview || !(previewPart instanceof T.Mesh)) return false;
      busy = true;
      const active = [...document.querySelectorAll<HTMLElement>('header,aside,main')].filter(
        (section) => !section.inert,
      );
      for (const section of active) section.inert = true;
      notify('Checking shader…');
      try {
        await checkShaderPreview(renderer, world, camera, previewPart.geometry, surface);
        return presets.isConnected && !preview;
      } catch (error) {
        if (presets.isConnected && node?.surface.shader) previewGraph(node.surface.shader);
        notify('Shader check failed · Kept prior material');
        throw Error('Kept prior material · ' + (error instanceof Error ? error.message : String(error)));
      } finally {
        for (const section of active) section.inert = false;
        busy = false;
      }
    }
    const importPresetInput = document.createElement('input');
    importPresetInput.type = 'file';
    importPresetInput.accept = '.json,application/json';
    importPresetInput.hidden = true;
    importPresetInput.onchange = async () => {
      const file = importPresetInput.files?.[0];
      if (!file) return;
      try {
        const preset = decodeMaterialPreset(await file.text());
        if (!importPresetInput.isConnected || preview || busy) return;
        if (!(await verifySurface(preset.surface))) return;
        edit((d) => applyMaterialPreset(d, picks, preset));
        refresh();
        notify('Imported preset ' + preset.id);
      } catch (e) {
        notify(e);
      } finally {
        importPresetInput.value = '';
      }
    };
    const importPreset = document.createElement('button');
    importPreset.textContent = 'Import preset';
    importPreset.onclick = () => importPresetInput.click();
    panel.append(presets, create, exportPreset, importPreset, importPresetInput);
    field('Color', node.surface.color, (n, i) => (n.surface.color = i.value));
    for (const k of ['metalness', 'roughness'] as const)
      field(k, node.surface[k], (n, i) => (n.surface[k] = i.valueAsNumber));
    const syncSurface = (write: (target: SceneNode) => void) =>
      guard(() =>
        edit((d) => {
          const target = d.nodes.find((n) => n.id === selected)!;
          write(target);
          if (target.preset)
            for (const other of d.nodes)
              if (other.preset === target.preset) other.surface = cloneSurface(target.surface);
        }),
      );
    const shader = graphPanel(
      node.surface.shader,
      async (graph) => {
        if (graph && !previewGraph(graph) && !(await verifySurface({ ...node.surface, shader: graph }))) return;
        syncSurface((target) => {
          if (graph) target.surface.shader = graph;
          else delete target.surface.shader;
        });
        notify(graph ? 'Applied shader graph' : 'Removed shader graph');
      },
      previewGraph,
    );
    panel.append(shader);
    if (signals && node.id === 'Door' && !node.prop) {
      const rule = panel.querySelector('.rule')!;
      const links = document.createElement('div');
      links.className = 'row';
      for (const [name, target] of [
        ['Shader', shader],
        ['Actions', rule],
      ] as const) {
        const button = document.createElement('button');
        button.textContent = name;
        button.onclick = () => {
          target.setAttribute('open', '');
          target.scrollIntoView({ block: 'start' });
        };
        links.append(button);
      }
      panel.prepend(links, shader, rule);
    }
    const patternControls = (slot: 'map' | 'roughnessMap', label: string) => {
      const current = node.surface[slot];
      const wrap = document.createElement('label');
      const select = document.createElement('select');
      select.setAttribute('aria-label', label);
      select.add(new Option('None', ''));
      for (const pattern of TEXTURE_PATTERNS) select.add(new Option(pattern, pattern));
      select.value = current?.pattern ?? '';
      select.onchange = () =>
        syncSurface((target) => {
          if (!select.value) delete target.surface[slot];
          else {
            const next: TextureRef = {
              pattern: select.value as TexturePattern,
              scale: target.surface[slot]?.scale ?? 1,
              seed: target.surface[slot]?.seed ?? 0,
              strength: target.surface[slot]?.strength ?? 1,
            };
            if (slot === 'map') {
              next.colorA = target.surface[slot]?.colorA ?? '#ffffff';
              next.colorB = target.surface[slot]?.colorB ?? '#9aa4b2';
            }
            target.surface[slot] = next;
          }
        });
      wrap.append(label, select);
      panel.append(wrap);
      if (!current) return;
      const matField = (
        text: string,
        value: number | string,
        write: (ref: TextureRef, input: HTMLInputElement) => void,
        step = '0.1',
      ) => {
        const l = document.createElement('label');
        const input = document.createElement('input');
        input.type = typeof value === 'number' ? 'number' : 'color';
        input.value = String(value);
        input.step = step;
        input.onchange = () =>
          syncSurface((target) => target.surface[slot] && write(target.surface[slot]!, input));
        l.append(text, input);
        panel.append(l);
      };
      matField(slot + ' scale', current.scale ?? 1, (r, i) => (r.scale = i.valueAsNumber), '0.5');
      matField(slot + ' seed', current.seed ?? 0, (r, i) => (r.seed = i.valueAsNumber), '1');
      if (slot === 'map') {
        matField(slot + ' colorA', current.colorA ?? '#ffffff', (r, i) => (r.colorA = i.value));
        matField(slot + ' colorB', current.colorB ?? '#9aa4b2', (r, i) => (r.colorB = i.value));
      }
      matField(slot + ' strength', current.strength ?? 1, (r, i) => (r.strength = i.valueAsNumber), '0.1');
    };
    patternControls('map', 'Color pattern');
    patternControls('roughnessMap', 'Roughness pattern');
  }
  el('add').onclick = () =>
    guard(() =>
      edit((d) => {
        let i = d.nodes.length + 1;
        while (meshes.has('Box ' + i)) i++;
        const n = box('Box ' + i);
        if (baySample) n.position = [orbit.target.x, 0, orbit.target.z];
        else n.position[0] = d.nodes.length * 1.4;
        d.nodes.push(n);
        choose(n.id);
      }),
    );
  el('duplicate').onclick = () => {
    if (!selected) return;
    guard(() =>
      edit((d) => {
        const next = selectionRoots(d, picks).map((n) => duplicateSubtree(d, n.id));
        picks = new Set(next);
        selected = next.at(-1) ?? '';
      }),
    );
    frame();
  };
  el('undo').onclick = () =>
    guard(() => {
      history.undo();
      schedule();
    });
  el('redo').onclick = () =>
    guard(() => {
      history.redo();
      schedule();
    });
  el('save').onclick = () => {
    download('scene.json', exportProject({ scene: history.read(), models: models.assets }));
    history.markExported();
    restoredDraft = false;
    dirtyLabel();
  };
  function download(filename: string, data: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  for (const [action, id] of [
    ['importPrefab', 'prefabFile'],
    ['open', 'file'],
    ['inspect', 'glb'],
  ]) {
    const input = el(id) as HTMLInputElement;
    el(action).onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || preview || busy) return;
      busy = true;
      for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = true;
      notify('Reading ' + file.name);
      try {
        if (id === 'prefabFile') await insertPrefab(await file.text());
        else if (id === 'file') {
          const project = importProject(await file.text());
          if (!mayReplace()) {
            notify('Open cancelled');
            return;
          }
          await replaceProject(project);
          notify('Opened ' + file.name);
        } else {
          const key = T.MathUtils.generateUUID();
          const info = await models.add(key, { name: file.name, data: await file.arrayBuffer() });
          placeAsset(key);
          assetBrowser();
          el('meta').textContent =
            info.meshes + ' meshes · ' + info.materials + ' materials · ' + info.clips + ' clips';
          notify('Imported ' + file.name);
        }
      } catch (e) {
        notify(e);
      } finally {
        input.value = '';
        busy = false;
        for (const section of document.querySelectorAll<HTMLElement>('header,aside,main')) section.inert = false;
      }
    };
  }
  const brush = brushTools(world, camera, canvas, {
    read: () => history.read(),
    blocked: () => busy || !!preview,
    commit: (fn) => guard(() => edit(fn)),
    mode: (on) => {
      if (on) surface?.off();
      // One finger draws, two still move the camera.
      orbit.enableRotate = !on;
      gizmo.enabled = !on;
      if (on) gizmo.detach();
      else if (selected) gizmo.attach(colliderTarget ? colliderProxy : meshes.get(selected)!);
      grid.visible = !on && !history.read().terrain;
      notify(on ? 'Drag to sculpt or tap to place · two fingers move the camera · Esc to finish' : 'Select and orbit');
    },
  });
  surface = surfaceTool({
    camera,
    canvas,
    items: () => history.read().nodes.map((node) => ({ node, object: meshes.get(node.id)! })),
    terrain: brush.terrain,
    selection: () => [...picks],
    choose(ids) {
      picks = new Set(ids);
      selected = ids.at(-1) ?? '';
      refresh();
    },
    grid: () => gizmo.translationSnap ?? 0,
    allowed: () => !preview && !busy && !brush.active() && !gizmo.dragging && !colliderTarget,
    toggle(on) {
      if (on) gizmo.detach();
      else if (selected && meshes.has(selected)) gizmo.attach(meshes.get(selected)!);
    },
    show() {
      selection.box.makeEmpty();
      for (const id of picks) {
        const m = meshes.get(id);
        if (m) {
          m.updateWorldMatrix(true, true);
          selection.box.expandByObject(m);
        }
      }
    },
    commit(poses) {
      try {
        edit((d) => applyPoses(d.nodes, poses));
      } finally {
        refresh();
      }
    },
  });
  const ray = new EditorRaycaster();
  let down = new T.Vector2();
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      manipulating = false;
      down.set(e.clientX, e.clientY);
    },
    true,
  );
  canvas.onpointerup = (e) => {
    // Lifting the fingers of a pinch is not a tap on what is under them.
    if (preview || manipulating || busy || pinched || brush.active()) return;
    if (down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 4) return;
    aimAt(ray, canvas, camera, e);
    const hit = ray.intersectObjects(
      [...meshes.values()].filter((o) => o.parent === world),
      true,
    )[0];
    if (hit) {
      let owner = hit.object;
      while (owner.parent && meshes.get(owner.name) !== owner) owner = owner.parent;
      if (!meshes.has(owner.name)) return;
      choose(owner.name, e.ctrlKey || e.metaKey || e.shiftKey);
      refresh();
    }
  };

  let inspection: ReturnType<typeof inspectFrame> | undefined;
  const filter = el('probeFilter') as HTMLSelectElement;
  let overview: OrbitControls | undefined;
  function viewProbe(enabled: boolean) {
    overview?.dispose();
    overview = undefined;
    if (enabled && preview?.sim.paused) {
      const observer = new T.PerspectiveCamera(48, 1, 0.03, 500);
      const { x, y, z } = preview.sim.player;
      observer.position.set(x + 2.8, y + 3.2, z + 4.8);
      overview = new OrbitControls(observer, canvas);
      overview.target.set(x, y + 1, z - 0.4);
      overview.minDistance = 0.25;
      overview.maxDistance = 80;
      overview.update();
      pipeline.setView(preview.scene, observer);
    } else if (preview) pipeline.setView(preview.scene, preview.camera);
    el('viewProbe').setAttribute('aria-pressed', String(!!overview));
    el('viewProbe').textContent = overview ? 'Player view' : 'Orbit view';
  }
  el('viewProbe').onclick = () => viewProbe(!overview);
  function clearProbe() {
    if (overview) viewProbe(false);
    inspection?.dispose();
    inspection = undefined;
    el('probePanel').hidden = el('snapshot').hidden = true;
    el('probe').setAttribute('aria-pressed', 'false');
  }
  function probe() {
    if (!preview?.sim.paused) return;
    inspection?.dispose();
    const mode = filter.value;
    inspection = inspectFrame(preview, mode === 'hit' || mode === 'selected' ? mode : 'all', picks);
    const { shapes, ray, contacts } = inspection.data;
    el('debugInfo').textContent =
      shapes.length +
      (shapes.length === 1 ? ' collider · ' : ' colliders · ') +
      (ray.hit ? ray.hit.id + ' at ' + ray.hit.distance.toFixed(2) + ' m' : 'Ray clear for 48 m') +
      (contacts.length
        ? ' · XZ contact ' + [...new Set(contacts.map((c) => c.id))].join(', ')
        : ' · No XZ contact');
    el('probePanel').hidden = el('snapshot').hidden = false;
    el('probe').setAttribute('aria-pressed', 'true');
  }
  filter.onchange = () => {
    if (inspection) probe();
  };
  el('probe').onclick = () => (inspection ? clearProbe() : probe());
  el('snapshot').onclick = () => {
    if (inspection) download('fresnel-physics.json', JSON.stringify(inspection.data));
  };
  const propsFile = el('propsFile') as HTMLInputElement;
  let restoring = 0;
  const hideProp = el('hideProp') as HTMLButtonElement;
  const undoProp = el('undoProp') as HTMLButtonElement;
  hideProp.onclick = () => {
    if (!preview?.props || preview.sim.paused) return;
    const { x, z } = preview.sim.player;
    if (!preview.props.hideNearest(x, z)) notify('Move within 4 m of a streamed prop');
    else notify('Prop hidden in Play');
  };
  undoProp.onclick = () => {
    if (preview?.props && !preview.sim.paused)
      notify(preview.props.restoreLast() ? 'Prop restored in Play' : 'No hidden props');
  };
  el('saveProps').onclick = () => {
    if (preview?.props) download('fresnel-props.json', preview.props.checkpoint());
  };
  el('loadProps').onclick = () => propsFile.click();
  propsFile.onchange = async () => {
    const file = propsFile.files?.[0],
      props = preview?.props;
    if (!file || !props) return;
    propsFile.value = '';
    const request = ++restoring;
    try {
      const text = await file.text();
      if (preview?.props !== props || request !== restoring) return;
      props.restoreCheckpoint(text);
      notify('Loaded prop visibility · cells refresh on the next ticks');
    } catch (error) {
      if (preview?.props === props && request === restoring) notify(error);
    }
  };
  function controls() {
    hideProp.hidden = undoProp.hidden = !preview?.props;
    hideProp.disabled = undoProp.disabled = !!preview?.sim.paused;
    filter.value = 'all';
    el('saveProps').hidden = el('loadProps').hidden = !preview?.props;
    layout(!!preview);
    el('probe').hidden = !preview?.sim.paused;
    clearProbe();
    for (const id of ['undo', 'redo', 'open', 'new', 'draftReview'])
      (el(id) as HTMLButtonElement).disabled = !!preview;
    if (preview) surface?.off();
    document.querySelector('aside')!.inert = !!preview;
    document.querySelector('nav')!.hidden = !!preview;
    document.querySelector('nav')!.style.display = preview ? 'none' : 'flex';
    el('props').inert = !!preview;
    orbit.enabled = gizmo.enabled = !preview;
    el('play').textContent = preview ? (preview.sim.paused ? 'Resume' : 'Pause') : '▶ Play';
    (el('stop') as HTMLButtonElement).disabled = !preview;
    (el('step') as HTMLButtonElement).disabled = !preview?.sim.paused;
    el('hud').hidden = !preview;
    if (preview)
      notify(
        'WASD · drag to look · Shift run · Space jump · Esc stop' +
          (preview.props ? ' · H hide nearest prop · U restore' : ''),
      );
  }
  function propSummary(s: { visible: number; total: number; resident: number; pending: number; failed: number }) {
    return (
      'Props ' +
      s.visible +
      '/' +
      s.total +
      ' · Cells ' +
      s.resident +
      ' · Pending ' +
      s.pending +
      (s.failed ? ' · Failed ' + s.failed : '') +
      ' · '
    );
  }
  function renderPose() {
    if (!preview) return;
    preview.cameraPose();
    const { ticks, player: p, paused } = preview.sim;
    el('hud').textContent =
      (preview.props ? propSummary(preview.props.stats) : '') +
      (preview.sim.rules
        ? 'Triggered ' + preview.sim.rules.fired.size + ' · Actions ' + preview.sim.rules.executed + ' · '
        : '') +
      (paused ? 'Paused' : 'Play') +
      ' · tick ' +
      ticks +
      ' · ' +
      [p.x, p.y, p.z].map((v) => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2))).join(' / ');
  }
  function beginPlay() {
    brush.off();
    preview = new PlaySession(
      history.read(),
      models,
      canvas,
      (el('streamProps') as HTMLInputElement).checked,
      (el('rain') as HTMLInputElement).valueAsNumber / 100,
      baySample,
    );
    pipeline.setView(preview.scene, preview.camera);
    return preview;
  }
  el('walkTest').onclick = () => {
    if (preview || busy) return;
    const { sim } = beginPlay();
    sim.keys.add('KeyW');
    for (let i = 0; i < 60; i++) sim.step();
    sim.keys.clear();
    sim.paused = true;
    controls();
    renderPose();
    probe();
    viewProbe(true);
    notify('60 ticks forward · Stop to edit · Run Walk test to compare');
  };
  let soundtrack: SceneMusic | undefined;
  el('play').onclick = () => {
    if (preview) preview.sim.paused = !preview.sim.paused;
    else beginPlay();
    controls();
    try {
      if (!soundtrack) {
        const track = history.read().music;
        if (track) soundtrack = new SceneMusic(track);
      }
      void soundtrack?.pause(preview!.sim.paused).catch(notify);
    } catch (e) { notify(e); }
    renderPose();
  };
  el('step').onclick = () => {
    if (preview?.sim.paused) {
      preview.sim.step();
      renderPose();
      if (inspection) probe();
    }
  };
  el('stop').onclick = () => {
    if (!preview) return;
    clearProbe();
    pipeline.setView(world, camera);
    soundtrack?.dispose();
    soundtrack = undefined;
    preview.dispose();
    preview = null;
    controls();
    notify('Restored authored scene');
  };
  window.addEventListener('keydown', (e) => {
    if (preview && e.key === 'Escape') el('stop').click();
  });
  let capture = new ScopeCapture('submit');
  let update = new ScopeCapture('update');
  let mode = '';
  el('perf').onclick = () =>
    download(
      'fresnel-capture.json',
      JSON.stringify({
        backend: pipeline.backendName,
        version: ENGINE_VERSION,
        quality: pipeline.tier,
        ...pipeline.stats,
        memory: { ...renderer.info.memory },
        resolution: [canvas.width, canvas.height],
        machine: navigator.userAgent,
        revision: import.meta.env.VITE_ENGINE_REVISION ?? null,
        mode,
        warmupFrames: 0,
        gpuMs: pipeline.gpuTimer?.total || null,
        gpuTiming: pipeline.gpuTimer?.supported ? 'smoothed render passes' : 'unavailable',
        scopes: [update, capture].map((scope) => ({ ...scope.report(), samplesMs: scope.trace() })),
      }),
    );
  async function start() {
    let last = performance.now();
    const observe = new ResizeObserver(() => {
      const w = view.clientWidth,
        h = view.clientHeight;
      if (w * h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      pipeline.resize(w, h);
    });
    observe.observe(view);
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted) observe.disconnect();
    });
    refresh();
    if (pier) {
      framePier(camera, orbit.target, canvas, () => history.read().nodes);
      notify('Choose Surface to drop the crates onto the pier');
    } else if (baySample) {
      assetBrowser();
      notify('Fresnel Bay · Edit the district, then Save & explore Bay');
    } else if (gateDemo) {
      orbit.target.set(0, 1.1, 0);
      if (signals)
        camera.position.set(2.4, 2.1, Math.max(5.4, (4.8 * view.clientHeight) / Math.max(1, view.clientWidth)));
      notify(signals ? 'Signals · Play or Inspect' : 'Checkpoint · Play and walk forward to open the gate');
    } else
      notify(wallSample ? 'Lab wall · Choose Walk test to inspect 60 ticks' : 'Orbit · drag    Zoom · scroll');
    let frame = 0;
    renderer.setAnimationLoop(() => {
      const nextMode =
        (preview ? (preview.sim.paused ? 'paused' : 'play') : 'edit') +
        ' ' +
        pipeline.tier +
        ' ' +
        canvas.width +
        'x' +
        canvas.height;
      if (mode !== nextMode) {
        mode = nextMode;
        capture = new ScopeCapture('submit');
        update = new ScopeCapture('update');
      }
      const begin = performance.now();
      if (preview) {
        preview.sim.advance(performance.now());
        renderPose();
      } else orbit.update();
      const t = performance.now();
      update.record(t - begin);
      pipeline.render(Math.min(0.1, (t - last) / 1000));
      last = t;
      capture.record(performance.now() - t);
      if (++frame % 30 === 0)
        el('perf').textContent =
          pipeline.backendName + ' · CPU submit p95  ' + capture.report().p95.toFixed(2) + ' ms';
    });
  }
  await start();
  document.documentElement.removeAttribute('data-opening');
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) {
      renderer.setAnimationLoop(null);
      clearProbe();
      preview?.dispose();
      orbit.dispose();
      gizmo.dispose();
      brush.dispose();
      pipeline.dispose();
      models.dispose();
    }
  });
}
export function startStudio() {
  return boot().catch((error) => {
    console.error(error);
    document.getElementById('msg')!.textContent = String(error);
  });
}
