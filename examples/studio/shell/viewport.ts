import { attachOutfit } from '../dress/attach';
import { aimKeys, orbitKeys } from '../viewKeys';
import { listen } from './placeSound';
import { inView } from './found';
import { WorldMarks } from '../decals/display';
import {journey,type Route} from '../logic/session';
import { stops } from '../guards/simulation';
import { dressModel } from '../guards/model';
import { checkFigure } from '../guards/figure';
import { watch } from '../guards/play';
import { weather } from './weather';
import { dressKit } from './treasure';
import {playBehaviors} from "../behavior/runtime";
import type {Program} from "../behavior/document";
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { flatPatch, groundAt } from '../../../src/experimental/landscape';
import { tileAt, tileKey, tileSize } from '../../../src/experimental/worldTiles';
import { WorldRuntime } from '../../../src/experimental/worldRuntime';
import { pictureReady, picturesPending } from '../../../tools/editor/finishMaps';
import { aimAt } from '../../../tools/editor/sceneTools';
import { inspectFrame } from '../../../tools/editor/inspector';
import { LiveObjects, PlaySession } from '../../../tools/editor/play';
import { ModelCatalog } from '../../../tools/editor/models';
import { WorldView } from '../../../tools/editor/worldView';
import { selectionBounds, boundsOf, initialModelPosition, DriveTest, movedPositions, kitItem, nodes, subtree, label, type Layout, type Item } from './document';
import { propParts } from '../../../tools/editor/parts';
import { speed } from '../../../src/physics/arcadeVehicle';

/** A published mission can direct the scene without replacing its live objects or player. */
export interface Direction {
  attach(
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    pawn: import('../mission/session').Pawn,
    ground: (x: number, z: number) => number,
    collision: WorldRuntime['collision'],
    loaded: (x:number,z:number)=>boolean,
  ): void;
  blocked(): boolean;
  elapsed(): number;
  step(dt: number): void;
  render(): void;
  pause(value: boolean): void;
  dispose(): void;
}

/** Whole numbers for a display, and the exact place and time beside them. */
export type Report = (values: Record<string, number>, at: { x: number; z: number; seconds: number; respawned?: boolean; collected?: number }) => void;
/** The browser took the graphics away, as a phone may while a game is out of sight. Only a fresh page gets them back. */
export const GRAPHICS_LOST = 'The browser stopped the graphics. Load the page again.';
type Log = (message: string, id?: string, level?: 'error' | 'warning' | 'info', source?: 'behavior') => void;
const sky = () => {
  const scene = new T.Scene();
  scene.background = new T.Color('#b4d5e7');
  const key = new T.DirectionalLight(0xfff2d8, 2.4);
  key.position.set(4, 8, 3);
  scene.add(key, new T.HemisphereLight(0xecf6ff, 0x90898d, 1.65));
  return scene;
};

/** Own a single canvas. The edit graph stays mounted and untouched while a simulation runs. */
export async function viewport(
  canvas: HTMLCanvasElement,
  readout: HTMLElement,
  log: Log,
  select: (id: string, multi: boolean) => void,
  move: (x: number, z: number) => void,
  cast?: typeof import('../motion/runtime').cast,
  plant?: typeof import('../trees/stand').stand,
  ray = new T.Raycaster(),
) {
  const renderer = new T.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
  });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const lost = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    lost.call(renderer, info);
    log(GRAPHICS_LOST, undefined, 'error');
  };
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  const scene = sky(),
    camera = new T.PerspectiveCamera(44, 1, 0.05, 900);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 1;
  controls.maxDistance = 220;
  controls.maxPolarAngle = 1.54;
  const models = new ModelCatalog();
  const view = new WorldView(models);
  scene.add(view.root);
  const grid = new T.GridHelper(40, 40, 0x708592, 0x677587);
  grid.position.y = -0.42;
  grid.material.transparent = true;
  grid.material.opacity = 0.23;
  scene.add(grid);
  const selection = new T.Box3Helper(new T.Box3(), 0x61ffda);
  const axes = new T.Group();
  axes.matrixAutoUpdate = false;
  axes.add(selection);
  scene.add(axes);
  const worldBox = new T.Box3();
  function outline() {
    const { frame, box } = selectionBounds(view.root, [...selected].flatMap((id) => objects.get(id) ?? []));
    axes.matrix.copy(frame);
    axes.matrixWorldNeedsUpdate = true;
    selection.visible = !box.isEmpty();
    selection.box.copy(box);
    worldBox.copy(box).applyMatrix4(frame);
  }
  const objects = new Map<string, T.Object3D>();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0.5);
  let doc: Layout,
    selected = new Set<string>(),
    dirty = true,
    width = 0,
    height = 0;
  orbitKeys(canvas, controls, () => selected.size > 0);
  let play: PlaySession | undefined, walk: WorldRuntime | undefined, worldView: WorldView | undefined;
  let mounted: LiveObjects | undefined, body: T.Object3D | undefined;
  let clearance = 0;
  /** The walking player at the start of Play. */
  let begin = { x: 0, y: 0, z: 0, yaw: 0 };
  const wheels: T.Object3D[] = [];
  let drive: DriveTest | undefined,
    driver: Item | undefined,
    test = false,
    activeScene = scene,
    activeCamera = camera;
  let last = 0,
    acc = 0,
    overlay: ReturnType<typeof inspectFrame> | undefined;
  const keys = new Set<string>();
  /** A brush has the first finger and the left button. */
  let brushing = false;
  let gesture: { pointer: number; id?: string; origin: T.Vector3; client: T.Vector2; moving: boolean } | undefined;
  const listeners = new AbortController();
  const signal = listeners.signal;
  const invalidate = () => {
    dirty = true;
  };
  const reportMarks = (message: string) => log(message, undefined, 'error');
  const editMarks = new WorldMarks(invalidate, reportMarks);
  const playMarks = new WorldMarks(invalidate, reportMarks);
  pictureReady.addEventListener('change', invalidate);
  controls.addEventListener('change', invalidate);
  const resize = new ResizeObserver(invalidate);
  resize.observe(canvas);
  let drawing: { id: string; add: (x: number, z: number) => void; bar: HTMLElement; keys: AbortController } | undefined;
  const route = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xffd65c, depthTest: false }));
  const pins = new T.Group();
  const pinShape = new T.SphereGeometry(0.14, 8, 6);
  const pinPaint = new T.MeshBasicMaterial({ color: 0xffd65c, depthTest: false });
  scene.add(pins);
  route.renderOrder = 100;
  route.frustumCulled = false;
  route.visible = false;
  scene.add(route);
  function endPatrol() {
    drawing?.keys.abort();
    drawing?.bar.remove();
    drawing = undefined;
    controls.enabled = activeScene === scene;
  }
  function drawPatrol(id: string, add: (x: number, z: number) => void) {
    endPatrol();
    const bar = document.createElement('div'),
      done = document.createElement('button'),
      hint = document.createElement('output');
    bar.className = 'surfacePanel';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Draw patrol');
    done.type = 'button';
    done.textContent = 'Done';
    done.onclick = endPatrol;
    hint.textContent = 'Tap ground to add stops. The guard returns home after the last one.';
    bar.append(done, hint);
    canvas.parentElement!.append(bar);
    const keys = new AbortController();
    drawing = { id, add, bar, keys };
    aimKeys(canvas, keys.signal, point => {
      const hit = ground(point);
      if (hit) add(hit.x, hit.z);
    });
    // A tap adds a stop. Drag and pinch still navigate the view.
    const guard = nodes(doc).find(n => n.id === id)!;
    controls.target.set(guard.position[0], -.5, guard.position[2]);
    camera.position.copy(controls.target).add(new T.Vector3(0, 24, 9));
    controls.update();
    invalidate();
  }
  function highlight() {
    const guard = nodes(doc).find(n => n.guard && selected.has(n.id));
    if (drawing && drawing.id !== guard?.id) endPatrol();
    pins.visible = route.visible = !!guard;
    if (guard) {
      const points = stops(guard);
      while (pins.children.length < points.length) {
        const pin = new T.Mesh(pinShape, pinPaint);
        pin.renderOrder = 101;
        pins.add(pin);
      }
      pins.children.forEach((pin, i) => {
        pin.visible = i < points.length;
        if (pin.visible) pin.position.set(points[i].x, -.4, points[i].z);
      });
      route.geometry.dispose();
      route.geometry = new T.BufferGeometry().setFromPoints([...points, points[0]].flatMap(p => [
        new T.Vector3(p.x, -.4, p.z), new T.Vector3(p.x, .15, p.z), new T.Vector3(p.x, -.4, p.z),
      ]));
    }
    outline();
    invalidate();
  }
  function focus(opening = false, detail = false) {
    const center = new T.Vector3(...([doc.spawn?.[0] ?? 0, 0, doc.spawn?.[1] ?? 0] as const));
    let r = 'tiles' in doc ? 24 : 9;
    if (opening && 'tiles' in doc && doc.sea === true) {
      r = 38;
      center.z -= 13;
    } else if (selection.visible) {
      let box = worldBox;
      // On first open a post alone says little about the gate it belongs to.
      // Include the whole arrangement for small scenes. Frame still isolates the selection.
      if (opening && !('tiles' in doc) && doc.nodes.length <= 24) {
        const all = boundsOf(view.root, [...objects.values()]);
        if (!all.isEmpty() && all.getSize(new T.Vector3()).length() <= 12) box = all;
      }
      box.getCenter(center);
      const diagonal = box.getSize(new T.Vector3()).length();
      r = detail ? Math.max(0.8, diagonal * 1.14) : Math.max(6, diagonal * 1.55);
      const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
      if (aspect > 0 && aspect < 1) {
        const halfFov = Math.atan(Math.tan(camera.fov * Math.PI / 360) * aspect);
        const fit = 0.58 * diagonal / Math.sin(halfFov);
        r = Math.max(r, fit / Math.hypot(0.67, 0.59, 0.92));
      }
    }
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(new T.Vector3(0.67, 0.59, 0.92), r);
    controls.update();
    invalidate();
  }
  /** Tight framing in the uncovered part of the stage, from the current orbit direction. */
  function frameInspector() {
    if (!doc || !selection.visible || !selected.size || activeScene !== scene || !canvas.clientWidth) return;
    const direction = camera.position.clone().sub(controls.target).normalize();
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(1, aspect));
    // Look down over the posts when the finish is on the far side of a gate.
    if (nodes(doc).some(n => selected.has(n.id) && n.winText)) {
      direction.y = Math.max(direction.y, 1.5);
      direction.normalize();
    }
    const marker = nodes(doc).some(n => selected.has(n.id) && (n.soundPoint || n.prize));
    const radius = Math.max(marker ? 1.25 : 0, worldBox.getSize(new T.Vector3()).length() * 0.5);
    worldBox.getCenter(controls.target);
    camera.position.copy(controls.target).addScaledVector(direction, 1.08 * radius / Math.sin(half));
    controls.update();
    invalidate();
  }
  // The document, undo stack and saved project only change at pointer-up.
  function previewTransform(node: Item) {
    const object = objects.get(node.id);
    if (!object || activeScene !== scene || !selected.has(node.id)) return;
    object.position.fromArray(node.position);
    object.quaternion.fromArray(node.rotation);
    object.scale.fromArray(node.scale);
    object.updateWorldMatrix(true, true);
    outline();
    invalidate();
  }
  let guards: ReturnType<typeof watch>;
  let sounds: ReturnType<typeof listen>;
  let behaviors: ReturnType<typeof playBehaviors>;
  let trip:ReturnType<typeof journey>|undefined;
  let switching=false;
  let actors: ReturnType<NonNullable<typeof cast>['play']>;
  const worn: ReturnType<typeof attachOutfit>[] = [];
  let undress: (() => void) | undefined;
  const posed:(()=>void)[]=[];
  function clearPoses(){for(const remove of posed.splice(0))remove();}
  let editWeather: ReturnType<typeof weather>, playWeather: ReturnType<typeof weather>, weatherTime = 0;
  function show(data: Layout, ids: Set<string>, reset: boolean, opening = false, tile?: [number, number]) {
    // Ordinary layout changes in a flat scene need no GPU resource churn.
    // The specialized views below own their own terrain, lighting, poses and decals.
    const flat = (d: Layout) => !('tiles' in d) && !d.terrain && !d.marks && !d.sea && !d.storm && !d.evening &&
      !nodes(d).some(n => kitItem(n) || n.outfit || n.soundPoint || n.guard || n.person || n.instance || n.visualOf);
    if (!reset && doc && doc !== data && !('tiles' in data) && flat(doc) && flat(data) && view.moveBoxes(data.nodes)) {
      doc = data;
      selected = ids;
      highlight();
      return;
    }
    editWeather?.dispose();
    models.setEvening(data.evening === true);
    editWeather = weather(scene, data);
    doc = data;
    selected = ids;
    clearPoses();
    view.dispose();
    scene.add(view.root);
    objects.clear();
    grid.visible = !('tiles' in doc) && !doc.terrain;
    if ('tiles' in doc) {
      const first = doc.tiles.find((t) => t.nodes.some((n) => ids.has(n.id)));
      const [x, z] = tile ?? (first ? [first.x, first.z] : tileAt(...doc.spawn));
      for (const t of doc.tiles) if (Math.max(Math.abs(t.x - x), Math.abs(t.z - z)) <= 2) view.show(t);
    } else view.show({ x: 0, z: 0, terrain: doc.terrain ?? flatPatch(), nodes: doc.nodes });
    editMarks.show(scene, view.root, data.marks, 'tiles' in data && !!data.storm);
    view.root.traverse((o) => {
      if (o.userData.node) objects.set(o.userData.node, o);
    });
    const items = nodes(doc);
    posed.push(dressKit(items, id => objects.get(id)));
    for (const n of items) {
      const person = objects.get(n.id);
      if (n.model && n.outfit && person) {
        try { posed.push(attachOutfit(person, n.outfit, models).dispose); }
        catch (e) { log(String(e), n.id, 'warning'); }
      }
    }
    if(cast)for(const n of items){
      if (n.guard) {
        try {
          const object = (id: string) => objects.get(id);
          const actor = dressModel(n, items, object, models, true) ?? cast.dress(n, items, object);
          if (actor) posed.push(actor.dispose);
        } catch (e) {
          log(String(e), n.id, 'warning');
        }
      }
      const parent=objects.get(n.id);
      if(n.person&&parent)posed.push(cast.rest(n.person,parent));
    }
    highlight();
    if (reset) focus(opening);
  }
  function mark(ids: Set<string>) {
    selected = ids;
    if ('tiles' in doc && [...ids].some((id) => !objects.has(id))) show(doc, ids, true);
    else highlight();
  }
  function ground(e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    return aimAt(ray, canvas, camera, e).ray.intersectPlane(plane, new T.Vector3());
  }
  function cancel() {
    if (gesture?.moving) {
      for (const n of nodes(doc)) if (selected.has(n.id)) objects.get(n.id)?.position.fromArray(n.position);
      highlight();
    }
    gesture = undefined;
    controls.enabled = activeScene === scene;
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (activeScene !== scene && fires && !paused && e.isPrimary && e.button === 0)
        fires.hit(aimAt(ray, canvas, activeCamera, e));
      if (activeScene !== scene || brushing || e.button !== 0) return;
      if (!e.isPrimary) {
        cancel();
        return;
      }
      const origin = ground(e);
      if (!origin) return;
      const hit = view.pick(ray);
      const id = hit ? (nodes(doc).find((n) => n.id === hit)?.visualOf ?? hit) : hit;
      const moving = !drawing && !!id && selected.has(id) && !e.shiftKey && !e.ctrlKey && !e.metaKey;
      gesture = { pointer: e.pointerId, id, origin, client: new T.Vector2(e.clientX, e.clientY), moving };
      if (moving) {
        controls.enabled = false;
        canvas.setPointerCapture(e.pointerId);
      }
    },
    { capture: true, signal },
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!gesture?.moving || gesture.pointer !== e.pointerId) return;
      const delta = ground(e)?.sub(gesture.origin);
      if (!delta) return;
      for (const { n, position } of movedPositions(doc, selected, delta.x, delta.z))
        objects.get(n.id)?.position.fromArray(position);
      highlight();
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (!gesture || gesture.pointer !== e.pointerId) return;
      const g = gesture;
      cancel();
      if (g.client.distanceTo(new T.Vector2(e.clientX, e.clientY)) < 5) {
        if (drawing) return drawing.add(g.origin.x, g.origin.z);
        if (g.id) select(g.id, e.shiftKey || e.ctrlKey || e.metaKey);
      } else if (g.moving) {
        const delta = ground(e)?.sub(g.origin);
        if (delta) move(delta.x, delta.z);
      }
    },
    { signal },
  );
  canvas.addEventListener('pointercancel', cancel, { signal });
  function key(code: string, down: boolean) {
    for (const set of [keys, walk?.keys, play?.sim.keys]) if (set) down ? set.add(code) : set.delete(code);
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (activeScene === scene || e.ctrlKey || e.metaKey || e.altKey) return;
      if(actors&&e.code==='KeyE'&&!e.repeat&&!paused&&!(e.target as Element).matches?.('input,textarea,select')){actors.use();e.preventDefault();return;}
      if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft'].includes(e.code) &&
        e.target === canvas
      ) {
        key(e.code, true);
        e.preventDefault();
      }
    },
    { signal },
  );
  window.addEventListener('keyup', (e) => key(e.code, false), { signal });
  const clear = () => {
    keys.clear();
    walk?.keys.clear();
    play?.sim.keys.clear();
  };
  window.addEventListener('blur', clear, { signal });
  let direction: Direction | undefined;
  let paused = false;
  let elapsed = 0;
  let waitingForWalk = false;
  let report: Report | undefined;
  function pause(value: boolean) {
    paused = value;
    sounds?.pause(value);
    if (value) guards?.refresh();
    actors?.pause(value);
    direction?.pause(value);
    if (play) play.sim.paused = value || !!direction?.blocked();
    clear();
    last = performance.now();
  }
  let trees:ReturnType<typeof import('../trees/stand').stand>, planting=false;
  /** Covers the view while a forest grows, which takes some seconds on a phone. */
  let growing: HTMLElement | undefined;
  function grown() {
    growing?.remove();
    growing = undefined;
  }
  /** Whether there is a car to drive. Nothing when Play was stopped while its trees grew. */
  async function start(
    score?: import('../../../src/audio/musicTypes').MusicDef,
    update?: Report,
    game?: Layout,
    controller?: Direction,
    runBehaviors=false,
    waitForWalk = false,
    route:Route={},
    nextStage?: Layout,
  ) {
    // Published games have no edit graph. Start directly from the shipped document.
    if (game && !nextStage) {
      doc = game;
      selected.clear();
    }
    report = update;
    elapsed = 0;
    waitingForWalk = waitForWalk;
    paused = false;
    cancel();
    controls.enabled = false;
    clear();
    test = false;
    acc = 0;
    last = performance.now();
    const copy = structuredClone(nextStage??doc);
    if (!nextStage && nodes(copy).some(n => kitItem(n) || (runBehaviors && n.behavior?.program.graph)))
      trip=journey(route,copy);
    if (!('tiles' in copy)) {
      sounds = listen(nodes(copy), message => log(message, undefined, 'warning'));
      // Sound markers belong in the editor only.
      copy.nodes = copy.nodes.filter(n => !(n as Item).soundPoint);
    }
    const effects = nodes(copy).filter(n => n.effect);
    const loadFire = effects.length ? (await import('../effects/fire')).playEffects : undefined;
    const stand=trees=plant?.(nodes(copy),models,'tiles' in copy&&copy.storm===true,(text)=>log(text,undefined,'warning'));
    if (stand) {
      growing = document.createElement('div');
      growing.setAttribute('role', 'status');
      growing.textContent = 'Growing the trees…';
      growing.style.cssText =
        'position:absolute;inset:0;z-index:4;display:grid;place-content:center;background:#102424;color:#91ebc3;font:600 18px system-ui';
      canvas.parentElement!.append(growing);
    }
    const cars = nodes(copy).filter((n) => n.drive && n.parent === null);
    driver = cars.find((n) => selected.has(n.id)) ?? cars[0];
    models.setEvening(copy.evening === true);
    if ('tiles' in copy) {
      activeScene = sky();
      weatherTime = 0;
      playWeather = weather(activeScene, copy);
      activeCamera = new T.PerspectiveCamera(65, 1, 0.04, 400);
      const world = (worldView = new WorldView(models, { animate: true }));
      activeScene.add(world.root);
      if (driver) {
        const pinned = subtree(copy, new Set([driver.id]));
        if (pinned.some((n) => n.model && !models.has(n.model))) throw Error('Repair the vehicle model first.');
        const own = new Set(pinned.map((n) => n.id));
        for (const tile of copy.tiles) tile.nodes = tile.nodes.filter((n) => !own.has(n.id));
        mounted = new LiveObjects(pinned, models, activeScene);
        copy.spawn = [driver.position[0], driver.position[2]];
      }
      const tiles = new Map(copy.tiles.map((t) => [tileKey(t.x, t.z), t]));
      walk = new WorldRuntime(copy, async (k) => tiles.get(k)!, {
        // Keep all physics nodes, but submit static trees once through the grove.
        onMount: (t) => {
          world.show(stand ? { ...t, nodes: t.nodes.filter(n => !stand.ids.has(n.id)) } : t);
          if (copy.marks) playMarks.show(activeScene, world.root, copy.marks, !!copy.storm);
        },
        onUnmount: (t) => {
          world.hide(tileKey(t.x, t.z));
          if (copy.marks) playMarks.show(activeScene, world.root, copy.marks, !!copy.storm);
        },
        onError: (k, e) => log('Tile ' + k + ' · ' + String(e), undefined, 'error'),
      });
    } else {
      for (const n of copy.nodes)
        if (n.model && !models.has(n.model)) throw Error('Repair the missing models before playing.');
      for (const n of nodes(copy)) if (n.figure) checkFigure(n.figure, models.clips(n.figure.model));
      copy.music = score;
      play = new PlaySession(copy, models, canvas);
      undress = dressKit(nodes(copy), id => play!.object(id));
      for (const n of nodes(copy)) {
        if (n.model && n.outfit) worn.push(attachOutfit(play.object(n.id)!, n.outfit, models));
      }
      begin = { ...play.sim.player };
      activeScene = play.scene;
      playWeather = weather(activeScene, copy);
      activeCamera = play.camera;
      if(stand)for(const id of stand.ids){
        const object=play.object(id);
        if(object)object.visible=false;
      }
      if (runBehaviors || nodes(copy).some(kitItem))
        behaviors = playBehaviors(nodes(copy), (id) => play!.object(id), play.sim.collision,
          (message, id, level) => log(message, id, level, 'behavior'),trip && {
            ...trip,travel(change){
              if(switching||!trip)return;
              const stage=trip.next(change),before=behaviors;
              switching=true;
              // Release the current physics step before disposing its objects.
              queueMicrotask(()=>{
                if(!before||before!==behaviors)return;
                stop(true);
                canvas.dataset.logicStage=stage.name;
                log('Entered '+stage.name);
                void start(score,update,game,undefined,true,false,route,stage.layout)
                  .catch(e=>log(String(e),undefined,'error'));
              });
            }
          });
      guards = watch(nodes(copy), play, canvas, !game, selected.values().next().value, cast?.dress, copy.showWatch === true, models);
      if(cast) actors=cast.play(nodes(copy),id=>play!.object(id),activeScene,activeCamera,play.sim.collision);
    }
    if (loadFire) {
      fires = loadFire(activeScene, effects,
        id => play?.object(id) ?? mounted?.instances.get(id) ?? worldView?.object(id),
        text => log(text, undefined, 'warning'));
    }
    if (driver) {
      body = play?.object(driver.id) ?? mounted!.instances.get(driver.id)!;
      body.traverse((o) => {
        if (o.name.includes('_wheel_')) wheels.push(o);
      });
      clearance =
        driver.position[1] -
        ('tiles' in doc
          ? groundInWorld(doc, driver.position[0], driver.position[2])
          : groundAt(doc.terrain, driver.position[0], driver.position[2]));
      restart(false);
    }
    if (controller) {
      direction = controller;
      const pawn = drive?.state ?? walk?.player ?? play!.sim.player;
      if (actors && !drive) {
        const { x, y, z, yaw } = actors.body;
        Object.assign(pawn, { x, y, z, yaw });
      }
      direction.attach(activeScene, activeCamera, pawn,
        (x,z) => 'tiles' in copy ? groundInWorld(copy,x,z) : groundAt(copy.terrain,x,z),
        walk?.collision ?? play!.sim.collision,
        (x,z) => walk ? walk.ground(x,z)!==undefined : Math.max(Math.abs(x),Math.abs(z))<=20,
      );
      if (walk && drive) walk.teleport(pawn.x,pawn.z);
      if (actors && !('heading' in pawn)) actors.body.place(pawn);
      if (play) play.sim.paused = direction.blocked();
    }
    if(stand){
      planting=true;
      try{await stand.mount(renderer,activeScene,activeCamera)}
      finally{if(stand===trees){planting=false;grown()}}
      if(stand!==trees)return;
      last=performance.now();
    }
    canvas.focus();
    invalidate();
    return !!driver;
  }
  function groundInWorld(world: Extract<Layout, { tiles: unknown }>, x: number, z: number) {
    const [tx, tz] = tileAt(x, z);
    return groundAt(world.tiles.find((t) => t.x === tx && t.z === tz)?.terrain, x - tx * tileSize, z - tz * tileSize);
  }
  /** Back to where Play began, with the clock running on. */
  function home() {
    if (drive) restart(false);
    else if (play) {
      Object.assign(play.sim.player, begin);
      actors?.body.place(begin);
    }
  }
  function restart(auto: boolean) {
    if (!driver) return;
    test = auto;
    walk?.teleport(driver.position[0], driver.position[2]);
    drive = new DriveTest(
      driver,
      new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(driver.rotation), 'YXZ').y + Math.PI,
    );
    log((auto ? 'Testing the bend · ' : 'Driving · ') + label(driver), driver.id);
  }
  function stop(transition=false) {
    switching=false;
    if(!transition){
      trip?.close();trip=undefined;
      delete canvas.dataset.logicStage;
    }
    fires?.dispose();
    fires = undefined;
    delete canvas.dataset.campfires;
    delete canvas.dataset.effects;
    trees?.dispose();
    trees=undefined;
    planting=false;
    grown();
    delete canvas.dataset.forest;
    direction?.dispose();
    direction = undefined;
    report = undefined;
    paused = false;
    overlay?.dispose();
    overlay = undefined;
    mounted?.dispose();
    mounted = undefined;
    body = undefined;
    sounds?.dispose();
    sounds = undefined;
    guards?.dispose();
    guards = undefined;
    behaviors?.dispose(); behaviors=undefined;
    actors?.dispose(); actors=undefined;
    for (const outfit of worn.splice(0)) outfit.dispose();
    undress?.(); undress = undefined;
    play?.dispose();
    walk?.dispose();
    playWeather?.dispose();
    playWeather = undefined;
    playMarks.dispose();
    worldView?.dispose();
    if (activeScene !== scene) activeScene.clear();
    play = undefined;
    walk = undefined;
    wheels.length = 0;
    drive = undefined;
    driver = undefined;
    worldView = undefined;
    activeScene = scene;
    activeCamera = camera;
    controls.enabled = true;
    clear();
    readout.textContent = '';
    invalidate();
  }
  function inspect() {
    if (!play) return;
    if (overlay) {
      overlay.dispose();
      overlay = undefined;
      return;
    }
    overlay = inspectFrame(play, 'all', selected);
    const hit = overlay.data.ray.hit;
    log(hit ? 'Ray hit · ' + hit.id : 'No object in sight', hit?.id);
  }
  function tick() {
    if (walk) {
      const { x, z } = walk.player;
      walk.step();
      // Keep a walker on the bank. An existing underwater spawn can still climb out.
      if (doc.sea === true && !drive && (walk.ground(x, z) ?? -1) >= 0 &&
          (walk.ground(walk.player.x, walk.player.z) ?? 0) < 0) walk.teleport(x, z);
      worldView!.update(1 / 60);
      if (!drive || !walk.ready) return;
      for (const mixer of mounted!.mixers) mixer.update(1 / 60);
    }
    if (drive) {
      if (test && drive.ticks >= 96) return;
      const k = (code: string) => Number(keys.has(code));
      const { x, z } = drive.state;
      drive.step(
        test ? undefined : { throttle: k('KeyW') - k('KeyS'), steer: k('KeyD') - k('KeyA'), handbrake: !!k('Space') },
      );
      trees?.drive(drive.state);
      if (walk) {
        if (walk.ground(drive.state.x, drive.state.z) === undefined) Object.assign(drive.state, { x, z, vx: 0, vz: 0 });
        walk.teleport(drive.state.x, drive.state.z);
      }
      for (const wheel of wheels) wheel.rotateX(speed(drive.state) / (60 * 0.31));
      if (test && drive.ticks === 96)
        log('Bend finished · X ' + drive.state.x.toFixed(3) + ' m · Z ' + drive.state.z.toFixed(3) + ' m', driver!.id);
    }
    if (!play) return;
    const fired = play.sim.rules?.fired;
    const before = fired?.size;
    play.sim.step();
    actors?.step(keys);
    if (fired && before !== fired.size) for (const id of [...fired].slice(before)) log('Rule triggered · ' + id, id);
  }
  let fires: ReturnType<typeof import('../effects/fire').playEffects> | undefined;
  let windTime=0;
  function render(time: number) {
    if(planting || (activeScene === scene && picturesPending()))return;
    const windDt=Math.max(0,Math.min(.06,(time-windTime)/1000));
    windTime=time;
    const resized = width !== canvas.clientWidth || height !== canvas.clientHeight;
    // A phone turned round while the game is paused still gets its picture in the new shape.
    if (paused ? !resized : !dirty && activeScene === scene) return;
    dirty = false;
    if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
    if (resized) {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      renderer.setSize(width, height, false);
    }
    if (activeCamera.aspect !== width / height) {
      activeCamera.aspect = width / height;
      activeCamera.updateProjectionMatrix();
    }
    if (activeScene !== scene && !paused) {
      acc += Math.min(0.2, (time - last) / 1000);
      last = time;
      let respawned = false;
      while (acc >= 1 / 60) {
        if (playWeather) weatherTime += 1 / 60;
        if (direction && play) play.sim.paused = direction.blocked();
        if (direction?.blocked()) {
          clear();
          walk?.step();
        }
        else {
          tick();
          for (const outfit of worn) outfit.step(1 / 60);
          if (guards?.step()) respawned = true;
          behaviors?.step(drive?.state ?? actors?.body ?? play!.sim.player, !drive && !actors ? play?.sim.player : undefined, guards?.sees);
          if (waitingForWalk && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((code) => keys.has(code))) waitingForWalk = false;
          if (!waitingForWalk) elapsed += 1 / 60;
        }
        if (direction && play && actors && !drive) {
          const { x, y, z, yaw } = actors.body;
          Object.assign(play.sim.player, { x, y, z, yaw });
        }
        if (!walk || walk.ready) direction?.step(1 / 60);
        acc -= 1 / 60;
      }
      if (report) {
        const v = drive ? speed(drive.state) : 0;
        const position = drive?.state ?? actors?.body ?? walk?.player ?? play?.sim.player ?? activeCamera.position;
        const seconds = direction?.elapsed() ?? elapsed;
        const readings = {
          speed: Math.round(v * 3.6),
          pace: drive ? Math.round((100 * v) / drive.tuning.maxSpeed) : 0,
          x: Math.round(position.x),
          z: Math.round(position.z),
          seconds: Math.floor(seconds),
        };
        report(readings, { x: position.x, z: position.z, seconds, respawned, collected: behaviors?.collected });
      }
      if (drive && body && driver) {
        const s = drive.state,
          obj = body;
        obj.position.set(
          s.x,
          clearance +
            ('tiles' in doc
              ? (walk?.ground(s.x, s.z) ?? driver.position[1] - clearance)
              : groundAt(doc.terrain, s.x, s.z)),
          s.z,
        );
        obj.rotation.y = s.heading - Math.PI;
        activeCamera.position
          .copy(obj.position)
          .add(new T.Vector3(-Math.sin(s.heading) * 6, 3.5, -Math.cos(s.heading) * 6));
        activeCamera.lookAt(s.x, obj.position.y + 0.6, s.z);
        readout.textContent =
          (test && drive.ticks === 96 ? 'Finish · ' : '') +
          Math.round(speed(s) * 3.6) +
          ' km/h · X ' +
          s.x.toFixed(3) +
          ' · Z ' +
          s.z.toFixed(3);
      } else if (play && !actors) play.cameraPose();
      else if (walk) {
        const p = walk.player;
        activeCamera.position.set(p.x, p.y + 1.6, p.z);
        activeCamera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
        readout.textContent = walk.resident.size + ' tiles · ' + p.x.toFixed(1) + ' / ' + p.z.toFixed(1);
      }
    }
    direction?.render();
    if (activeScene === scene) editWeather?.update(activeCamera, 0);
    else playWeather?.update(activeCamera, weatherTime);
    trees?.update(activeCamera,paused?0:windDt);
    if (fires && !paused) {
      const runtime = walk ?? play?.sim;
      const player = drive?.state ?? actors?.body ?? runtime?.player ?? activeCamera.position;
      const count = fires.update(renderer, activeCamera, windDt, player, drive ? undefined : runtime?.collision, runtime?.radius);
      canvas.dataset.effects = canvas.dataset.campfires = String(count);
    }
    const count = activeScene === scene ? editMarks.visibleCount : playMarks.visibleCount;
    if (count && canvas.dataset.decals !== String(count)) canvas.dataset.decals = String(count);
    if (!count && canvas.dataset.decals) delete canvas.dataset.decals;
    if (!paused) sounds?.update(activeCamera);
    renderer.render(activeScene, activeCamera);
  }
  await renderer.setAnimationLoop(render);
  function placement(bounds: T.Box3, near?: [number, number]) {
    if ('tiles' in doc || bounds.isEmpty()) return;
    view.root.updateMatrixWorld();
    const occupied = doc.nodes.flatMap(n => {
      const o = objects.get(n.id);
      return !n.parent && o ? [new T.Box3().setFromObject(o)] : [];
    });
    return initialModelPosition(doc, bounds, occupied, near);
  }
  return {
    drawPatrol, endPatrol, invalidate,
    winSound: () => trip?.win(),
    surface: {
      renderer,
      canvas,
      camera,
      // Snapshot the actual edit lighting, including evening and storm changes.
      compareLight() {
        const sky = scene.background, fog = scene.fog;
        const lights = scene.children.filter((o): o is T.Light => o instanceof T.Light)
          .map((l) => [l, l.intensity] as const);
        return (mode: 'Scene' | 'Noon' | 'Night') => {
          const reset = mode === 'Scene', dark = mode === 'Night';
          scene.background = reset ? sky : new T.Color(dark ? '#121c34' : '#b4d5e7');
          scene.fog = reset ? fog : null;
          for (const [l, value] of lights) {
            const sun = l instanceof T.DirectionalLight;
            l.intensity = reset ? value : dark ? (sun ? 0.08 : 0.18) : (sun ? 2.4 : 1.65);
          }
          invalidate();
        };
      },
      items: () => view.surfaceItems().filter(({node}) => !(node as Item).visualOf),
      terrain: () => view.terrainMeshes(),
      show: highlight,
      toggle: cancel,
      brush(on: boolean, spacing = 0) {
        cancel();
        // After framing a sapling the entire phone screen can be narrower than one brush step.
        // Keep the orbit and target, but leave room for at least two intervals across the view.
        if (on && spacing > 0 && canvas.clientWidth && canvas.clientHeight) {
          const aspect = canvas.clientWidth / canvas.clientHeight;
          const distance = spacing / (Math.tan(T.MathUtils.degToRad(camera.getEffectiveFOV() / 2)) * aspect);
          const offset = camera.position.clone().sub(controls.target);
          if (offset.length() < distance) {
            camera.position.copy(controls.target).add(offset.setLength(distance));
            controls.update();
            invalidate();
          }
        }
        brushing = on;
        controls.touches.ONE = on ? null : T.TOUCH.ROTATE;
        controls.mouseButtons.LEFT = on ? null : T.MOUSE.ROTATE;
      },
    },
    show,
    focus,
    frameInspector,
    previewTransform,
    ensureVisible() {
      if (!selection.visible) return;
      camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      camera.updateProjectionMatrix();
      if (!inView(camera, worldBox)) focus(false, true);
    },
    findMark(mark: import('../decals/document').Mark) {
      const [x, y, z] = mark.position;
      show(doc, selected, false, false, tileAt(x, z));
      controls.target.set(x, y, z);
      const normal = new T.Vector3(...mark.normal).normalize();
      const width = Math.max(mark.size[0], mark.size[1]);
      camera.position.copy(controls.target).addScaledVector(normal, Math.max(2, width * 2 / Math.min(1, camera.aspect)));
      controls.update();
      invalidate();
    },
    mark,
    models,
    canDress(id: string) {
      const root = objects.get(id);
      return !!root && ['head', 'neck', 'hips', 'chest', 'gripL', 'gripR'].every(key => root.getObjectByName(key));
    },
    modelPosition(ref: string, near?: [number, number]) {
      const box = models.metadata(ref)?.bounds;
      if (!box || box.empty || 'tiles' in doc) return;
      return placement(new T.Box3(new T.Vector3(...box.min), new T.Vector3(...box.max)), near);
    },
    boxPosition(item: Item, near?: [number, number]) {
      return placement(new T.Box3().setFromCenterAndSize(new T.Vector3(), new T.Vector3(...item.scale)), near);
    },
    propPosition(item: Item) {
      const bounds = new T.Box3();
      for (const {geometry, local} of propParts(item)) {
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        bounds.union(geometry.boundingBox!.clone().applyMatrix4(local));
      }
      return placement(bounds);
    },
    copyOffset() {
      if ('tiles' in doc || selected.size !== 1) return .6;
      const [id] = selected;
      const object = objects.get(id);
      if (!object || doc.nodes.find(n => n.id === id)?.parent) return .6;
      return Math.max(.6, boundsOf(view.root, [object]).getSize(new T.Vector3()).x + .35);
    },
    backend,
    replaceBehavior:(ref:string,program:Program)=>behaviors?.replace(ref,program)??'Stop and play again to start this behavior.',
    start,
    pause,
    stop,
    inspect,
    restart,
    home,
    key,
    memory: () => ({ ...renderer.info.memory }),
    dispose() {
      void renderer.setAnimationLoop(null);
      listeners.abort();
      resize.disconnect();
      pictureReady.removeEventListener('change', invalidate);
      controls.dispose();
      stop();
      clearPoses();
      editMarks.dispose();
      playMarks.dispose();
      view.dispose();
      endPatrol();
      route.geometry.dispose();
      route.material.dispose();
      pinShape.dispose();
      pinPaint.dispose();
      editWeather?.dispose();
      selection.dispose();
      grid.dispose();
      models.dispose();
      renderer.dispose();
    },
  };
}
