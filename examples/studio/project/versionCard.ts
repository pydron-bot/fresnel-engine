import { parseProjectRef } from '../../../src/experimental/projectManifest';
import type { ProjectContents } from '../../../src/experimental/projectStore';
import type { Illustrate } from '../../../src/experimental/projectVersions';

interface ObjectCard {
  id: string;
  name?: string;
  position?: number[];
  scale?: number[];
  rotation?: number[];
  surface?: { color?: string };
  prop?: string;
  model?: string;
  group?: boolean;
}
type Layout = { nodes?: ObjectCard[]; tiles?: { nodes?: ObjectCard[] }[] };
function parts(s: Layout) {
  return (s.nodes ?? s.tiles?.flatMap((t) => t.nodes ?? []) ?? []).filter((o) => o && typeof o.id === 'string');
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function kind(o: ObjectCard) {
  if (o.prop === 'pine' || /^(pine|oak|spruce|tree|willow)\b/i.test(o.name ?? '')) return 'tree';
  return o.prop ?? (o.model ? 'model' : o.group ? 'group' : 'object');
}
export function changedObjects(before: Layout, after: Layout) {
  const old = new Map(parts(before).map((n) => [n.id, n]));
  const changes: string[] = [];
  const count = new Map<string, { noun: string; verb: string; first: string; n: number }>();
  function add(o: ObjectCard, verb: string) {
    const noun = kind(o),
      key = noun + verb;
    const item = count.get(key) ?? { noun, verb, first: o.name || noun, n: 0 };
    item.n++;
    count.set(key, item);
  }
  for (const o of parts(after)) {
    const a = old.get(o.id);
    old.delete(o.id);
    if (!a) add(o, 'added');
    else if (!same(a.rotation, o.rotation)) add(o, 'turned');
    else if (!same(a.position, o.position)) add(o, 'moved');
    else if (!same(a.scale, o.scale)) add(o, 'resized');
    else if (a.name !== o.name) changes.push((a.name ?? kind(a)) + ' renamed to ' + (o.name ?? kind(o)));
    else if (!same(a.surface, o.surface)) add(o, 'repainted');
    else if (!same(a, o)) add(o, 'edited');
  }
  for (const o of old.values()) add(o, 'removed');
  for (const { noun, verb, n, first } of count.values())
    changes.push((n === 1 ? first : n + ' ' + noun + 's') + ' ' + verb);
  return changes;
}

type Entry = { name: string; hash: string; kind: string };
async function layout(c: ProjectContents, id: string) {
  try {
    return JSON.parse(await c.text(id)) as Layout;
  } catch {
    return {};
  }
}
export async function describeVersion(now: ProjectContents, old?: ProjectContents) {
  const m = now.manifest;
  const all: Record<string, Entry> = { ...m.assets, ...m.documents };
  const then: Record<string, Entry> = { ...old?.manifest.assets, ...old?.manifest.documents };
  const focus = parseProjectRef(m.entry ?? '')?.id;
  const scenes = Object.keys(m.documents).filter((id) => ['scene', 'world'].includes(all[id].kind));
  const chosen = scenes.find((id) => then[id]?.hash !== all[id].hash) ?? scenes.find((id) => id === focus) ?? scenes[0];
  const scene = chosen ? await layout(now, chosen) : {};
  const changes: string[] = [];
  const nodes = parts(scene);
  const counts = [
    nodes.length + ' object' + (nodes.length === 1 ? '' : 's'),
    Object.keys(m.documents).length + (Object.keys(m.documents).length === 1 ? ' document' : ' documents'),
    Object.keys(m.assets).length + (Object.keys(m.assets).length === 1 ? ' asset' : ' assets'),
  ];
  if (!old) changes.push('First version', ...counts);
  else {
    if (old.manifest.name !== m.name) changes.push('Project renamed');
    for (const [id, n] of Object.entries(all)) {
      const a = then[id];
      if (!a) changes.push(n.name + ' added');
      else if (a.hash !== n.hash) {
        const details = id === chosen ? changedObjects(await layout(old, id), scene) : [];
        changes.push(...(details.length ? details : [n.name + ' edited']));
      } else if (a.name !== n.name) changes.push(n.name + ' renamed');
    }
    for (const [id, a] of Object.entries(then)) if (!all[id]) changes.push(a.name + ' removed');
    if (!changes.length) changes.push('Project settings changed');
  }
  return {
    title: chosen ? all[chosen].name : m.name,
    nodes,
    counts,
    changes: changes.slice(0, 4).join(', ') + (changes.length > 4 ? ' and ' + (changes.length - 4) + ' more' : ''),
  };
}
/** A plan view made from this exact revision. No renderer, script execution or image requests. */
export const illustrate: Illustrate = async (now, previous) => {
  const { title, nodes, counts, changes } = await describeVersion(now, previous);
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 204;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { changes, picture: '' };
  ctx.fillStyle = '#102331';
  ctx.fillRect(0, 0, 360, 204);
  ctx.strokeStyle = '#1f3b49';
  for (let i = 0; i < 360; i += 18) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 204);
    ctx.moveTo(0, i);
    ctx.lineTo(360, i);
    ctx.stroke();
  }
  const valid = nodes.filter((o) => o.position?.length === 3 && o.position.every(Number.isFinite));
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const n of valid) {
    const [x, , z] = n.position!;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, z);
    bottom = Math.max(bottom, z);
  }
  const scale = Math.min(298 / Math.max(6, right - left), 110 / Math.max(6, bottom - top));
  for (const n of valid) {
    const [x, , z] = n.position!;
    const w = Math.min(90, Math.max(3, scale * Math.abs(n.scale?.[0] ?? 1)));
    const h = Math.min(80, Math.max(3, scale * Math.abs(n.scale?.[2] ?? 1)));
    ctx.save();
    ctx.translate(180 + (x - (left + right) / 2) * scale, 78 + (z - (top + bottom) / 2) * scale);
    const [a, b, c, d] = n.rotation ?? [0, 0, 0, 1];
    ctx.rotate(-Math.atan2(2 * (d * b + a * c), 1 - 2 * (b * b + c * c)));
    ctx.fillStyle = '#7fe6c8';
    if (n.surface?.color) ctx.fillStyle = n.surface.color;
    ctx.strokeStyle = '#bce7ee';
    if (kind(n) === 'tree') {
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, w / 2), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = '#ffd681';
      ctx.fillRect(-w / 2, -h / 2, w, 2);
    }
    ctx.restore();
  }
  if (!valid.length) {
    ctx.fillStyle = '#7fe6c8';
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText(counts.slice(1).join(' · '), 18, 86, 320);
  }
  ctx.fillStyle = '#0a1825';
  ctx.fillRect(0, 156, 360, 48);
  ctx.fillStyle = '#effaff';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(title, 14, 187, 332);
  return { changes, picture: canvas.toDataURL('image/webp', 0.8) };
};
