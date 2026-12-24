import { eachPlace, placeFor, type CurbsideMapId } from '../curbside-city/places/index';
import atlas from './regions.json';

export type Region = CurbsideMapId;
interface Board { lines: number[][]; polygons: Record<string, number[][]>; roofs: number[][] }
/** The places' boards, drawn from their maps (`extract-regions.mjs`). One without (the City) is a plain grid. */
export const boards: Partial<Record<Region, Board>> = eachPlace((p) => (atlas as Record<string, Board>)[p.id]);
const colors: Record<string, string> = {
  land: '#30594f',
  sand: '#bd935c',
  water: '#196174',
  mountain: '#536072',
  woods: '#224341',
  gorge: '#132e44',
  meadow: '#436052',
  gravel: '#5d584f',
  dirt: '#58483e',
};

/** Redraw only on track change. One textured plane accounts for all local roads. */
export function mapCanvas(region: Region, x: number, z: number, w: number, d: number) {
  const canvas = document.createElement('canvas');
  const scale = 1024 / Math.max(w, d);
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(d * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = placeFor(region).board.ground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / w, canvas.height / d);
  ctx.translate(w / 2 - x, d / 2 - z);
  const { polygons, lines } = boards[region]!;
  function path(points: number[], offset: number) {
    ctx.beginPath();
    ctx.moveTo(points[offset], points[offset + 1]);
    for (let i = offset + 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  }
  for (const [kind, areas] of Object.entries(polygons)) {
    ctx.fillStyle = colors[kind];
    for (const points of areas) {
      path(points, 0);
      ctx.fill();
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Draw the shoulders before the pavement to keep junctions open.
  for (const shoulder of [true, false])
    for (const line of lines) {
      ctx.lineWidth = line[0] + (shoulder ? 2 : 0);
      ctx.strokeStyle = shoulder ? '#799399' : line[0] <= 8 ? '#776859' : '#203345';
      path(line, 1);
      ctx.stroke();
    }
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = '#eab073';
  ctx.setLineDash([5, 4]);
  for (const line of lines) {
    if (line[0] < 14) continue;
    path(line, 1);
    ctx.stroke();
  }
  return canvas;
}

/** A rectangular board can be four times longer than it is wide. Project
 * both axes to fit the whole route during rotation and on portrait phones. */
export function fitRegion(
  halfX: number,
  halfZ: number,
  aspect: number,
  azimuth: number,
  pitch: number,
  plan: boolean,
) {
  const longAxisIsX = halfX > halfZ;
  const landscape = aspect > 1;
  const turn = longAxisIsX !== landscape;
  const rotation = plan ? 0 : azimuth + (turn ? Math.PI / 2 : 0);
  const c = Math.abs(Math.cos(rotation)),
    s = Math.abs(Math.sin(rotation));
  const horizontal = halfX * c + halfZ * s;
  const vertical = (halfX * s + halfZ * c) * Math.sin(pitch);
  return { rotation, radius: Math.max(horizontal / aspect, vertical) * 1.08 };
}

export function roofs(region: Region) {
  return boards[region]!.roofs;
}
