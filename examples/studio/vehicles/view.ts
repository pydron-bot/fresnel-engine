import { viewKeys } from '../viewKeys';
import * as T from 'three/webgpu';
import { studio } from '../designerRenderer';
import { wheelPose, type GeneratedVehicle } from '../../../src/experimental/vehicles';
import { hold } from '../touch/hold';
import { testTrack } from './track';

export async function showroom(
  host: HTMLElement,
  drag: (axis: 'height' | 'length' | 'wheelRadius', t: number, end: boolean, cancel: boolean) => void,
) {
  const renderer = await studio();
  const canvas = renderer.domElement;
  host.prepend(canvas);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(34, 1, 0.05, 600);
  const bg = new T.Color(0x233340);
  scene.background = bg;
  scene.fog = new T.Fog(bg, 35, 190);
  const sky = new T.HemisphereLight(0xf5fbff, 0xc2a996, 1.75);
  scene.add(sky);
  function light(color: number, x: number, y: number, z: number, level: number) {
    const sun = new T.DirectionalLight(color, level);
    sun.position.set(x, y, z);
    scene.add(sun);
  }
  light(0xfff4e8, 4, 8, 5, 2.4);
  light(0xb4ddff, -3, 3, -2, 2.2);
  const floor = new T.Mesh(
    new T.PlaneGeometry(300, 300),
    new T.MeshStandardMaterial({ color: 0x344656, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.025;
  scene.add(floor);
  const grid = new T.GridHelper(260, 130, 0x485766, 0x405260);
  grid.position.y = -0.02;
  scene.add(grid);
  const vehicle = new T.Group();
  scene.add(vehicle);
  const body = new T.Mesh(
    new T.BufferGeometry(),
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, metalness: 0.2, roughness: 0.34 }),
  );
  const surface = document.createElement('canvas');
  surface.width = surface.height = 96;
  const ctx = surface.getContext('2d')!,
    grad = ctx.createRadialGradient(48, 48, 5, 48, 48, 48);
  grad.addColorStop(0, '#000e');
  grad.addColorStop(0.62, '#000a');
  grad.addColorStop(1, '#0000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 96, 96);
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(surface), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.008;
  vehicle.add(body, shadow);
  const course = new T.Group();
  const marker = new T.BoxGeometry(1, 0.025, 1);
  const paint = new T.MeshBasicMaterial({ color: 0xffc36c });
  const stripes = new T.InstancedMesh(marker, paint, 100);
  let count = 0;
  for (const x of [-125, 125])
    for (const turn of [0, 1]) {
      const line = new T.Mesh(marker, paint);
      line.position.set(turn ? 0 : x, 0, turn ? x : 0);
      line.scale.set(turn ? 250 : 0.3, 1, turn ? 0.3 : 250);
      course.add(line);
    }
  for (let z = -120; z <= 120; z += 6)
    for (const x of [-5, 5])
      stripes.setMatrixAt(count++, new T.Matrix4().makeScale(0.16, 1, 3).setPosition(x, 0, z));
  stripes.count = count;
  course.add(stripes);
  const cone = new T.ConeGeometry(0.3, 0.95, 12),
    rubber = new T.MeshStandardMaterial({ color: 0xff642f });
  for (let z = 15; z <= 105; z += 15) {
    const p = new T.Mesh(cone, rubber);
    p.position.set(z % 30 ? 1.4 : -1.4, 0.48, z);
    course.add(p);
  }
  scene.add(course);
  course.visible = false;
  const handles = ['length', 'height', 'wheelRadius'] as const;
  const knobs = handles.map((axis) => {
    const b = host.querySelector<HTMLButtonElement>('[data-handle="' + axis + '"]')!;
    b.setAttribute('aria-description', 'Use arrows to adjust. Hold Shift for a finer step.');
    b.onkeydown = (e) => {
      if (track || !model || e.ctrlKey || e.metaKey || e.altKey) return;
      const sign = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 0;
      if (!sign) return;
      e.preventDefault();
      drag(axis, sign * (e.shiftKey ? .002 : .02), false, false);
      drag(axis, 0, true, false);
    };
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      const x = e.clientX,
        y = e.clientY,
        sign = Math.sin(angle) >= 0 ? -1 : 1;
      const move = (a: PointerEvent) => {
        if (e.pointerId === a.pointerId)
          drag(
            axis,
            (axis === 'length' ? sign * (a.clientX - x) : y - a.clientY) / Math.min(190, host.clientWidth * 0.48),
            false,
            false,
          );
      };
      b.onpointermove = move;
      b.onlostpointercapture = () => {
        b.onpointermove = null;
        drag(axis, 0, true, false);
      };
      b.onpointercancel = () => {
        b.onlostpointercapture = null;
        b.onpointermove = null;
        drag(axis, 0, true, true);
      };
    };
    return b;
  });
  let angle = -1.04,
    rise = 0.25,
    zoom = 1;
  let model: GeneratedVehicle, track: ReturnType<typeof testTrack> | undefined;
  const held = new Set<string>();
  const pad = host.querySelector<HTMLElement>('.drivePad')!;
  const meter = host.querySelector('output')!;
  const profile = host.querySelector<HTMLButtonElement>('[data-profile]')!;
  let side = false;
  profile.onclick = () => {
    side = !side;
    profile.textContent = side ? 'Chase view' : 'Side view';
  };
  const releasePads = Array.from(pad.querySelectorAll('button'), (b) =>
    hold(b, (down) => {
      b.setAttribute('aria-pressed', String(down));
      if (down) held.add(b.value);
      else held.delete(b.value);
    }),
  );
  const arrows: Record<string, string> = {
    a: 'left',
    d: 'right',
    w: 'gas',
    s: 'brake',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'gas',
    ArrowDown: 'brake',
  };
  const controller = new AbortController(),
    { signal } = controller;
  window.addEventListener(
    'keydown',
    (e) => {
      const k = arrows[e.key];
      if (track && k) {
        e.preventDefault();
        held.add(k);
      }
    },
    { signal },
  );
  window.addEventListener('keyup', (e) => held.delete(arrows[e.key]), { signal });
  window.addEventListener('blur', () => held.clear(), { signal });
  function draw() {
    const m = model.measures;
    const l = m.length,
      w = m.width,
      h = m.height;
    if (!track) {
      const distance = Math.max(l * 0.96, (l * 0.92 + w * 0.5) / cam.aspect, h * 1.9) * 1.95 * zoom;
      cam.position.set(
        distance * Math.sin(angle) * Math.cos(rise),
        distance * Math.sin(rise) + h * 0.48,
        distance * Math.cos(angle) * Math.cos(rise),
      );
      cam.lookAt(0, h * 0.48, 0);
      cam.updateMatrixWorld();
      const wheel = model.metadata.axles[0];
      const points = [
        [0, h * 0.42, l / 2],
        [0, h, 0],
        [Math.sign(Math.sin(angle)) * (wheel?.halfTrack ?? w * 0.45), m.wheelRadius, wheel?.z ?? l * 0.3],
      ];
      knobs.forEach((b, i) => {
        const p = new T.Vector3(...points[i]).project(cam);
        const clamp = (v: number, edge: number) => Math.max(24, Math.min(edge - 24, v));
        b.style.left = clamp(((p.x + 1) * host.clientWidth) / 2, host.clientWidth) + 'px';
        b.style.top = clamp(((1 - p.y) * host.clientHeight) / 2 + [0, -16, 19][i], host.clientHeight) + 'px';
      });
    }
    renderer.render(scene, cam);
  }
  const set = (v: GeneratedVehicle) => {
    model = v;
    const a = v.combined,
      g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(a.positions, 3));
    g.setAttribute('color', new T.BufferAttribute(a.colors, 3));
    g.setAttribute('normal', new T.BufferAttribute(a.normals, 3));
    g.setIndex(new T.BufferAttribute(a.indices, 1));
    body.geometry.dispose();
    body.geometry = g;
    shadow.scale.set(v.measures.width * 1.65, v.measures.length * 1.55, 1);
    draw();
  };
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (w && h) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      if (model) draw();
    }
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  canvas.setAttribute('aria-label', 'Vehicle preview');
  const releaseKeys = viewKeys(canvas, (x, y, z) => {
    angle -= x * Math.PI / 24;
    rise = T.MathUtils.clamp(rise + y * .1, .02, 1.48);
    zoom = T.MathUtils.clamp(zoom - z * .1, .65, 1.5);
    draw();
  }, () => !track && !!model);
  canvas.onpointerdown = (e) => {
    if (track) return;
    canvas.setPointerCapture(e.pointerId);
    const theta = angle,
      phi = rise;
    canvas.onpointermove = (a) => {
      if (a.pointerId === e.pointerId) {
        angle = theta - (a.clientX - e.clientX) * 0.012;
        rise = T.MathUtils.clamp(phi + (a.clientY - e.clientY) * 0.009, 0.02, 1.48);
        draw();
      }
    };
    canvas.onlostpointercapture = () => (canvas.onpointermove = null);
  };
  canvas.onwheel = (e) => {
    if (track) return;
    e.preventDefault();
    zoom = T.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.65, 1.5);
    draw();
  };
  let wheels: ReturnType<typeof wheelPose> | undefined;
  let last = 0,
    frame = 0;
  function update(t: number) {
    if (!track) return;
    const n = (k: string) => Number(held.has(k));
    const kph = track.step((t - last) / 1000, {
      steer: n('right') - n('left'),
      throttle: n('gas') - n('brake'),
      handbrake: false,
    });
    wheels!.set(track.travel, track.steering);
    for (const name of ['position', 'normal']) {
      const attr = body.geometry.getAttribute(name) as T.BufferAttribute;
      for (const range of model.wheelRanges!) attr.addUpdateRange(3 * range.first, 3 * (range.end - range.first));
      attr.needsUpdate = true;
    }
    last = t;
    meter.value = kph + ' km/h';
    const { x, z, heading: a } = track.body;
    vehicle.position.set(x, 0, z);
    vehicle.rotation.y = a;
    const dist = Math.max(10, model.measures.length * 1.32 + 5, 7 / cam.aspect);
    if (side) {
      const { length, height, width } = model.measures;
      const offset = width / 2 + 0.61 * Math.max(length / cam.aspect, height * 1.55) / Math.tan(cam.fov * Math.PI / 360);
      cam.position.set(x - Math.cos(a) * offset, height * 0.66, z + Math.sin(a) * offset);
      cam.lookAt(x, height * 0.5, z);
    } else {
      cam.position.set(x - Math.sin(a) * dist, model.measures.height + dist * 0.31, z - Math.cos(a) * dist);
      cam.lookAt(x + Math.sin(a) * 3, model.measures.height * 0.45, z + Math.cos(a) * 3);
    }
    draw();
    frame = requestAnimationFrame(update);
  }
  return {
    set,
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      releaseKeys();
      controller.abort();
      for (const release of releasePads) release();
      canvas.onpointerdown = canvas.onpointermove = canvas.onlostpointercapture = canvas.onwheel = null;
      canvas.remove();
      const resources = new Set<T.Material | T.BufferGeometry>();
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Line) {
          o.dispatchEvent({ type: 'dispose' } as never);
          resources.add(o.geometry);
          for (const m of [o.material].flat()) resources.add(m);
        }
      });
      stripes.dispose();
      shadow.material.map?.dispose();
      for (const r of resources) r.dispose();
    },
    drive(on: boolean) {
      held.clear();
      cancelAnimationFrame(frame);
      track = on ? testTrack(model) : undefined;
      course.visible = on;
      grid.visible = !on;
      pad.hidden = meter.hidden = profile.hidden = !on;
      side = false;
      profile.textContent = 'Side view';
      knobs.forEach((b) => (b.hidden = on));
      if (on) {
        wheels = wheelPose(model);
        // Keep the original attributes and pipeline. Only update the wheel sections.
        (body.geometry.getAttribute('position') as T.BufferAttribute).array = wheels.positions;
        (body.geometry.getAttribute('normal') as T.BufferAttribute).array = wheels.normals;
        last = performance.now();
        frame = requestAnimationFrame(update);
      } else {
        wheels = undefined;
        (body.geometry.getAttribute('position') as T.BufferAttribute).array = model.combined.positions;
        (body.geometry.getAttribute('normal') as T.BufferAttribute).array = model.combined.normals;
        body.geometry.getAttribute('position').needsUpdate = body.geometry.getAttribute('normal').needsUpdate =
          true;
        vehicle.position.set(0, 0, 0);
        vehicle.rotation.y = 0;
        draw();
      }
    },
    reset() {
      angle = -1.04;
      rise = 0.25;
      zoom = 1;
      draw();
    },
  };
}
