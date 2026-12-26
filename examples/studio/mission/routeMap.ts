import type { DirectorGoal } from '../../../src/experimental/director';
import { span, stride, segments } from '../../../src/experimental/landscape';
import { tileAt } from '../../../src/experimental/worldTiles';
import type { Layout } from '../shell/document';
import { pick, tag } from '../director/ui';

type World = Extract<Layout, { tiles: unknown }>;
export function mapBounds(world: World) {
  const xs = world.tiles.map((t) => t.x),
    zs = world.tiles.map((t) => t.z);
  const minX = Math.min(...xs),
    minZ = Math.min(...zs),
    w = 1 + Math.max(...xs) - minX,
    h = 1 + Math.max(...zs) - minZ;
  const side = Math.max(w, h) * span;
  const left = (minX - 0.5 + w / 2) * span - side / 2,
    top = (minZ - 0.5 + h / 2) * span - side / 2;
  return {
    side,
    left,
    top,
    point: (u: number, v: number) => {
      const x = Math.round((left + u * side) * 10) / 10,
        z = Math.round((top + v * side) * 10) / 10;
      const [tx, tz] = tileAt(x, z);
      return world.tiles.some((t) => t.x === tx && t.z === tz) ? { x, z } : undefined;
    },
  };
}
export function routeMap(
  world: World,
  goals: DirectorGoal[],
  selected: number,
  select: (i: number) => void,
  move: (x: number, z: number) => void,
) {
  const box = tag('div', '', 'routeMap'),
    map = tag('canvas'),
    aside = tag('div');
  const { side, left, top, point } = mapBounds(world),
    scale = 600 / side;
  const X = (x: number) => (x - left) * scale,
    Z = (z: number) => (z - top) * scale;
  map.width = map.height = 600;
  const g = map.getContext('2d')!;
  g.fillStyle = '#0d1826';
  g.fillRect(0, 0, 600, 600);
  for (const tile of world.tiles) {
    const x = X((tile.x - 0.5) * span),
      z = Z((tile.z - 0.5) * span),
      s = span * scale;
    const step = side > 200 ? 8 : 2;
    for (let i = 0; i < segments; i += step)
      for (let j = 0; j < segments; j += step) {
        const k = i * stride + j,
          paint = tile.terrain.paint[k],
          size = (s * step) / segments;
        g.fillStyle =
          world.sea === true && tile.terrain.heights[k] < 0
            ? '#204760'
            : paint < 0
              ? '#526e59'
              : '#' + paint.toString(16).padStart(6, '0');
        g.fillRect(x + (j * s) / segments, z + (i * s) / segments, size + 1, size + 1);
      }
    g.strokeStyle = '#adc8db88';
    g.lineWidth = 2;
    g.strokeRect(x, z, s, s);
  }
  const [sx, sz] = world.spawn,
    goal = goals[selected];
  g.strokeStyle = '#e5fbf3';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(X(sx), Z(sz));
  for (const a of goals) g.lineTo(X(a.x), Z(a.z));
  g.stroke();
  function mark(x: number, z: number, color: string, label: string) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(X(x), Z(z), 19, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#0b1e2c';
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = '#0b1e2c';
    g.font = 'bold 23px sans-serif';
    g.textAlign = 'center';
    g.fillText(label, X(x), Z(z) + 8);
  }
  mark(sx, sz, '#f2f8ff', 'S');
  goals.forEach((a, i) => {
    if (i !== selected) mark(a.x, a.z, '#6af1d5', String(i + 1));
  });
  mark(goal.x, goal.z, '#ffbf70', String(selected + 1));
  const where = (x: number, z: number) => x + ', ' + z + ' m · tile ' + tileAt(x, z).join(', ');
  const info = tag('span', 'S · ' + where(sx, sz)),
    now = tag('strong', where(goal.x, goal.z));
  const note = tag('span', 'Tap the map to move this objective. Or edit X and Z below. North is −Z.');
  note.setAttribute('role', 'status');
  map.setAttribute(
    'aria-label',
    'Route from ' +
      info.textContent +
      ' to ' +
      goals.map((a, i) => i + 1 + ' ' + a.label + ' ' + where(a.x, a.z)).join(', '),
  );
  map.onclick = (e) => {
    const r = map.getBoundingClientRect(),
      a = point((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (a) move(a.x, a.z);
    else note.textContent = 'Choose a coloured tile.';
  };
  aside.append(
    pick(
      'Place objective',
      String(selected),
      goals.map((a, i) => [String(i), i + 1 + ' · ' + a.label]),
      (v) => select(Number(v)),
    ),
    now,
    info,
    note,
  );
  box.append(map, aside);
  return box;
}
