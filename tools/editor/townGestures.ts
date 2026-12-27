import type { TownHouse } from '../../src/experimental/town';
import { roadGround } from '../../src/experimental/worldRoads';
import type { RoadProject } from './roadProject';
import type { roadView } from './roadView';
import './townGestures.css';
type Point = { x: number; z: number };

export function corners(h: TownHouse) {
  const c = Math.cos(h.turn),
    s = Math.sin(h.turn);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => ({
    x: h.x + (c * i * h.width + s * j * h.depth) / 2,
    z: h.z + (-s * i * h.width + c * j * h.depth) / 2,
  }));
}
export function townGestures(
  project: RoadProject,
  v: Awaited<ReturnType<typeof roadView>>,
  update: (f: () => void) => boolean,
  map: () => void,
  notify: (t: string) => void,
  enabled: () => boolean,
) {
  const canvas = v.canvas,
    parent = canvas.parentElement!;
  const bar = document.createElement('div');
  bar.id = 'pinBar';
  bar.innerHTML =
    '<button id="savePin">Pin</button><button id="freePin">Release</button><button aria-label="Cancel move">×</button>';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'lotOverlay';
  const line = document.createElementNS(svg.namespaceURI, 'polygon');
  svg.append(line);
  parent.append(svg, bar);
  const wood = document.getElementById('wood')!;
  const [pin, release, close] = bar.querySelectorAll('button');
  let house: TownHouse | undefined,
    woodland = false,
    boundary: Point[] = [],
    drag: { id: number; start: Point; h?: TownHouse } | undefined;
  const draw = (path: Point[]) =>
    line.setAttribute('points', path.map((p) => v.screen({ ...p, y: 0 }).join(',')).join(' '));
  function present() {
    if (!house) return;
    draw(corners(house));
    const [x, y] = v.screen({ ...house, y: 0 });
    release.hidden = !project.town.pinned.some((p) => p.id === house!.id);
    bar.hidden = false;
    bar.style.left =
      Math.max(3, Math.min(x - bar.offsetWidth / 2, parent.clientWidth - bar.offsetWidth - 3)) + 'px';
    bar.style.top = Math.max(0, Math.min(y < 78 ? y + 27 : y - 76, parent.clientHeight - bar.offsetHeight)) + 'px';
  }
  function cancel() {
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = undefined;
    bar.hidden = true;
    house = undefined;
    draw([]);
    woodland = false;
    boundary = [];
    wood.setAttribute('aria-pressed', 'false');
  }
  function save(remove: boolean) {
    if (!house) return;
    const h = house;
    if (
      update(() =>
        project.edit((_, t) => {
          t.pinned = t.pinned.filter((q) => q.id !== h.id);
          if (!remove) t.pinned.push(h);
        }),
      )
    )
      cancel();
  }
  pin.onclick = () => save(false);
  release.onclick = () => save(true);
  close.onclick = cancel;
  wood.onclick = () => {
    const on = !woodland;
    map();
    cancel();
    woodland = on;
    if (on) {
      wood.setAttribute('aria-pressed', 'true');
      notify('Trace the edge of a wood. Lift to plant.');
    }
  };
  function hit(p: Point) {
    return project.plan.houses.find((h) => {
      const dx = p.x - h.x,
        dz = p.z - h.z,
        c = Math.cos(h.turn),
        s = Math.sin(h.turn);
      return Math.abs(dx * c - dz * s) <= h.width / 2 + 0.45 && Math.abs(dx * s + dz * c) <= h.depth / 2 + 0.45;
    });
  }
  const pick = (e: PointerEvent) => {
    const { x, z } = v.pick(e.clientX, e.clientY);
    return { x: Math.max(-60, Math.min(60, x)), z: Math.max(-60, Math.min(60, z)) };
  };
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!enabled()) return;
      if (drag || !e.isPrimary) {
        if (drag) {
          cancel();
          e.stopImmediatePropagation();
        }
        return;
      }
      const start = pick(e),
        h = woodland ? undefined : hit(start);
      if (!h && !woodland) {
        cancel();
        return;
      }
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, start, h };
      bar.hidden = true;
      house = h ? { ...h } : undefined;
      boundary = [start];
      draw(h ? corners(h) : boundary);
    },
    true,
  );
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const q = pick(e);
    if (woodland) {
      const p = boundary.at(-1)!;
      if (Math.hypot(p.x - q.x, p.z - q.z) > 1 && boundary.length < 128) boundary.push(q);
      draw(boundary);
    } else if (house && drag.h) {
      const dx = q.x - drag.start.x,
        dz = q.z - drag.start.z;
      house.x = drag.h.x + dx;
      house.z = drag.h.z + dz;
      if (Math.hypot(dx, dz) > 0.05) {
        const heights = corners(house)
          .filter((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= 60)
          .map((p) => roadGround(project.plan.tiles, p.x, p.z));
        if (heights.length) house.y = Math.max(...heights) + 0.015;
      } else house.y = drag.h.y;
      draw(corners(house));
    }
  }
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerId !== drag?.id) return;
    move(e);
    drag = undefined;
    if (!woodland) {
      present();
      return;
    }
    const pts = boundary;
    cancel();
    if (pts.length < 3) return notify('Draw around the wood with one finger.');
    const axis = (k: 'x' | 'z') => {
      const a = pts.map((p) => p[k]);
      return (Math.max(...a) + Math.min(...a)) / 2;
    };
    const x = axis('x'),
      z = axis('z'),
      radius = Math.min(60, Math.max(...pts.map((p) => Math.hypot(p.x - x, p.z - z))));
    const area = pts.reduce((sum, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return sum + p.x * q.z - p.z * q.x;
    }, 0);
    if (Math.abs(area) < 24) return notify('Draw a larger area for the wood.');
    update(() => project.edit((_, town) => town.woods.push({ x, z, radius, spacing: 4, boundary: pts })));
  });
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', () => {
    if (drag) cancel();
  });
  window.addEventListener('blur', cancel);
  new ResizeObserver(() => {
    if (!drag) present();
  }).observe(canvas);
  cancel();
  return cancel;
}
