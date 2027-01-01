import { orbitKeys } from '../viewKeys';
import {
  Color,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  Mesh,
  MeshStandardMaterial,
  BoxGeometry,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { person } from './actor';
import { fitPreview } from './rigPreview';
import { button, make, pickFile } from '../project/sheet';
import { stance, motions, isPlane, type Layer, type Link, type MotionFile } from './document';

/** Pause, orbit or scrub. Seeking restores the same pose and replays fixed ticks up to the selected time. */
export function preview(root: HTMLElement) {
  const mount = make('div', '', 'motionStage'),
    bar = make('div', '', 'motionBar'),
    state = make('output'),
    now = make('output');
  const title = make('span'),
    info = make('div', '', 'motionLive');
  info.append(title, state);
  const scrub = make('input');
  scrub.type = 'range';
  scrub.min = '0';
  scrub.step = '1';
  scrub.setAttribute('aria-label', 'Transition time');
  const toggle = button('Pause', () => running(!playing), 'Pause preview');
  const reset = button(
    '↺',
    () => {
      seek(0);
      running(true);
    },
    'Replay transition',
  );
  bar.append(toggle, scrub, now, reset);
  const rail = make('div', '', 'motionRail');
  root.append(mount, info, rail, bar);
  const scene = new Scene(),
    camera = new PerspectiveCamera(36, 1, 0.03, 50);
  scene.background = new Color(0x182733);
  const key = new DirectionalLight(0xfff0dd, 2.45);
  key.position.set(4, 5, 4);
  const rim = new DirectionalLight(0x8bd6fe, 2.2);
  rim.position.set(-2, 3, -4);
  const floor = new GridHelper(18, 36, 0x5c8894, 0x324855);
  const chair = new Mesh(new BoxGeometry(1.38, 0.09, 0.48), new MeshStandardMaterial({ color: 0xa1724f }));
  chair.position.set(0, 0.425, -stance);
  scene.add(key, rim, new HemisphereLight(0xe4faff, 0x988994, 1.55), floor, chair);
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  const canvas = renderer.domElement;
  mount.append(canvas);
  canvas.setAttribute('aria-label', 'Animated character. Drag to orbit, pinch to zoom.');
  const controls = new OrbitControls(camera, canvas);
  orbitKeys(canvas, controls);
  controls.target.set(0, 0.87, 0);
  controls.minDistance = 1;
  controls.maxDistance = 8;
  controls.enablePan = false;
  camera.position.set(2, 1.48, 2.8);
  controls.update();
  let actor: ReturnType<typeof person> | undefined;
  let reference: Awaited<ReturnType<typeof fitPreview>> | undefined;
  let closed = false;
  const picker = make('select', '', 'motionRig');
  picker.setAttribute('aria-label', 'Preview character');
  picker.add(new Option('Studio', 'studio'));
  picker.add(new Option('Curbside', 'curbside'));
  picker.add(new Option('Ella · GLB…', 'ella'));
  root.append(picker);
  let current = 'studio';
  picker.onchange = async () => {
    const next = picker.value;
    picker.disabled = true;
    try {
      let rig: typeof reference;
      if (next === 'curbside') {
        const response = await fetch(new URL('../assets/curbside/player.glb', document.baseURI));
        if (!response.ok) throw Error('Curbside player is unavailable.');
        rig = await fitPreview(await response.arrayBuffer(), true);
      } else if (next === 'ella') {
        const file = await pickFile('.glb');
        if (!file) return;
        if (file.size > 16 * 1024 * 1024) throw Error('Choose a rig under 16 MiB.');
        rig = await fitPreview(await file.arrayBuffer());
      }
      if (closed) {
        rig?.dispose();
        return;
      }
      reference?.dispose();
      reference = rig;
      current = next;
      if (rig) scene.add(rig.model);
      const scale = rig?.scale ?? 1;
      chair.scale.setScalar(scale);
      chair.position.set(0, 0.425 * scale, -stance * scale);
      controls.target.y = next === 'ella' ? 0.64 : 0.87;
      controls.update();
      show();
    } catch (error) {
      state.textContent = error instanceof Error ? error.message : String(error);
      running(false);
    } finally {
      picker.value = current;
      picker.disabled = false;
    }
  };
  let time = 0,
    frames = 180,
    playing = true,
    started = 0,
    raf = 0,
    layer = '',
    expected = '',
    changed = () => {},
    restore = () => {},
    dirty = true;
  function running(on: boolean) {
    playing = on;
    started = performance.now() - (time * 1000) / 60;
    toggle.textContent = on ? 'Pause' : 'Play';
    toggle.setAttribute('aria-label', toggle.textContent + ' preview');
  }
  let audition: Record<string, number> = {};
  function seek(frame: number) {
    if (!actor) return;
    if (frame <= time) {
      restore();
      time = 0;
    }
    for (const [name, v] of Object.entries(audition)) actor.set(name, v);
    while (time < frame) {
      if (time === 30) changed();
      actor.step(1 / 60);
      time++;
    }
    show();
  }
  function show() {
    if (!actor) return;
    // Walk in place so an arbitrarily long stride stays in the shot.
    actor.model.position.set(0, 0, 0);
    actor.model.visible = !reference;
    reference?.pose(actor.model);
    const view = actor.animator.inspect().find((v) => v.layer === layer)!;
    state.textContent =
      view.state +
      ' · ' +
      view.motions.map((v) => v.name + ' ' + Math.round(v.weight * 100) + '%').join(' + ');
    chair.visible = view.motions.some((m) => ['Sit down', 'Stand up', 'Seated'].includes(m.name));
    now.textContent = (time / 60).toFixed(2) + ' s';
    scrub.value = String(time);
    rail.style.setProperty('--at', (100 * time) / frames + '%');
    dirty = true;
  }
  scrub.oninput = () => {
    running(false);
    seek(scrub.valueAsNumber);
  };
  controls.addEventListener('change', () => {
    dirty = true;
  });
  function draw(t: number) {
    const w = mount.clientWidth,
      h = mount.clientHeight;
    if (actor && w && h) {
      const next = Math.floor((t - started) * 0.06);
      if (playing && next !== time) {
        if (next >= frames) {
          seek(0);
          started = t;
        } else if (next >= 0) seek(next);
      }
      if (dirty) {
        renderer.render(scene, camera);
        dirty = false;
      }
    }
    raf = requestAnimationFrame(draw);
  }
  const resize = new ResizeObserver(() => {
    const w = mount.clientWidth,
      h = mount.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  });
  resize.observe(mount);
  raf = requestAnimationFrame(draw);
  return {
    suspend() {
      const resume = playing;
      running(false);
      return () => running(resume);
    },
    sample(values: Record<string, number>) {
      audition = values;
      if (actor) {
        for (const [key, v] of Object.entries(values)) actor.set(key, v);
        actor.step(0);
        show();
      }
    },
    load(file: MotionFile, l: Layer, selected: string, edge?: Link) {
      audition = {};
      actor?.dispose();
      // Isolate this link so another condition cannot send the preview elsewhere.
      // Keep the other layers running, with the original document untouched.
      const layers = file.layers.map((item) =>
        item !== l
          ? item
          : {
              ...item,
              transitions: edge ? [{ ...edge, from: selected }] : [],
            },
      );
      const source = l.states[selected].motion;
      if (!edge && source && typeof source !== 'string' && isPlane(source)) {
        // The pad shows the exact mixed pose, including while paused at zero.
        const copy = layers.find((v) => v.name === l.name)!;
        const direct = { ...source, follow: 0 };
        copy.states = { ...copy.states, [selected]: { ...l.states[selected], motion: direct } };
      }
      actor = person({ ...file, layers });
      scene.add(actor.model);
      const { body, animator } = actor;
      layer = l.name;
      const s = l.states[selected];
      expected = edge?.to ?? s.next ?? '';
      title.textContent = layer + '  /  ' + selected + (expected ? ' → ' + expected : '');
      const fade = edge?.fade ?? s.fade ?? 0.2;
      const begin = edge
        ? 0.5
        : typeof s.motion === 'string' && (s.next || file.clips.some((c) => c.name === s.motion))
          ? motions(file).get(s.motion).duration
          : 0;
      frames = Math.max(180, Math.ceil((begin + Math.min(10, fade) + 1) * 60));
      scrub.max = String(frames);
      rail.style.setProperty('--start', (100 * begin * 60) / frames + '%');
      rail.style.setProperty('--fade', (100 * fade * 60) / frames + '%');
      rail.hidden = !expected;
      rail.replaceChildren(make('span', selected), make('span', expected));
      const drive = (on: boolean) => {
        for (const [key, test] of Object.entries(edge?.when ?? {})) {
          const value =
            typeof test === 'boolean'
              ? on
                ? test
                : !test
              : test.above !== undefined
                ? test.above + (on ? 0.1 : 0)
                : test.below !== undefined
                  ? test.below - (on ? 0.1 : 0)
                  : (test.is ?? 0) + (on ? 0 : 1);
          actor!.set(key, value);
        }
      };
      drive(false);
      animator.go(selected, { layer, fade: 0 });
      body.feet = false;
      actor.step(0);
      const initial = body.save();
      changed = () => drive(true);
      restore = () => {
        body.restore(initial);
        actor!.step(0);
      };
      seek(0);
      running(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    },
    dispose() {
      closed = true;
      reference?.dispose();
      cancelAnimationFrame(raf);
      resize.disconnect();
      actor?.dispose();
      controls.dispose();
      floor.dispose();
      chair.geometry.dispose();
      chair.material.dispose();
      renderer.dispose();
    },
  };
}
