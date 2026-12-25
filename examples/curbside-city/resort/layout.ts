/**
 * Where Palmera's modelled pieces stand (`resort.glb`, `scripts/blender/curbside_palmera.py`): the pier's rides, the
 * beach's towers, the casino's court, the garden, the market's trucks and every mooring. What the map decides (hotels,
 * piers, bridges) is read from it, so it moves with it in the Studio. Pure: no three.js.
 */
import type { CityMapFile } from '../../../src/kits/urban/index';
import type { ParkPiece, ParkScene, ParkSolid } from '../parkLayout';
import type { SignSpot } from './deco';

const WEST = -Math.PI / 2, EAST = Math.PI / 2;
/** The pier's head: the wheel, the carousel, the chairs. */
export const WHEEL = { x: -497, z: 60, rot: EAST, hub: 25.5, radius: 21, cars: 16 } as const;
export const CAROUSEL = { x: -452, z: 73 } as const;
export const SWING = { x: -452, z: 45 } as const;
/** The beach concert's stage, its back to the town. */
export const STAGE = { x: -258, z: 160, rot: WEST } as const;
/** The casino's court, and its searchlights. */
export const COURT = { x: -72.4, z: 0 } as const;
export const SEARCHLIGHTS = [[-77, -41], [-77, 41], [4, -41], [4, 41]] as const;
/** Lifeguard towers along the beach: z. */
export const TOWERS = [-380, -230, -110, 10, 130, 250] as const;
export const COURTS = [-183, -154] as const;

/** The back of the beach, where the boards run: x at z. */
export const beachBack = (z: number): number => -236 + 2.5 * Math.sin(z / 31);

/** And where the sea begins, between tides. */
export const waterline = (z: number): number => -322 + 9 * Math.sin((z + 90) / 120) + 5 * Math.sin((z - 40) / 47);

/** A boat at its berth: `size` m long over all, for its lines and its bob. */
export interface Mooring { model: 'Yacht' | 'Cruiser' | 'Sloop' | 'Launch'; x: number; z: number; rot: number }

/** Their hulls: how wide and how long, m. */
export const HULLS: Readonly<Record<Mooring['model'], readonly [number, number]>> = { Yacht: [6.4, 27], Cruiser: [4.2, 14], Sloop: [3.1, 10.5], Launch: [2.2, 7.4] };

/** The way the launches take: up one side of the long canal and down the other. */
export const CANAL_ROUND: readonly (readonly [number, number])[] = [[113, -232], [113, 224], [120, 224], [120, -232]];

export function moorings(map: Pick<CityMapFile, 'piers' | 'terrain' | 'surfaces'>): Mooring[] {
  const out: Mooring[] = [];
  // The marina: big ones on one side of each jetty, small ones across from them.
  (map.piers ?? []).filter((p) => p.width < 8).forEach((p, i) => {
    const s = Math.sin(p.rot), c = Math.cos(p.rot), berth = (along: number, off: number, model: Mooring['model'], bow: number) => out.push({ model, x: p.x + s * along + c * off, z: p.z + c * along - s * off, rot: p.rot + (bow > 0 ? EAST : WEST) });
    const one = p.width / 2 + 0.7;
    for (const [k, model] of (['Sloop', 'Cruiser', 'Sloop', 'Cruiser'] as const).entries()) if ((i * 3 + k) % 5) berth(9 + k * 7.4, -(one + (model === 'Sloop' ? 5.3 : 7)), model, k % 2 ? 1 : -1);
    berth(46 + (i % 2) * 2, -(one + 13.5), 'Yacht', i % 2 ? 1 : -1);
    if (i % 2 === 0) berth(59, -(one + 13.5), 'Yacht', -1);
    for (let k = 0; k < 4; k++) if ((i + k * 2) % 6) berth(8 + k * 8.2, one + (k % 3 ? 3.8 : 5.3), k % 3 ? 'Launch' : 'Sloop', k % 2 ? 1 : -1);
  });
  // The long canal: launches at the villas' steps, clear of the bridges and of the lane down the middle.
  const spans = map.terrain?.spans ?? [], clear = (z: number) => spans.every((s) => !s.rise || Math.abs((s.from[0] + s.to[0]) / 2 - 116.5) > 30 || Math.abs((s.from[1] + s.to[1]) / 2 - z) > 19);
  if ((map.surfaces ?? []).some((s) => s.id === 'canal')) {
    for (let k = 0, z = -226; z < 220; k++, z += 17.5) for (const side of k % 3 === 2 ? [-1, 1] : [k % 2 ? 1 : -1]) if (clear(z)) out.push({ model: k % 4 === 1 ? 'Cruiser' : k % 4 === 3 ? 'Sloop' : 'Launch', x: 116.5 + side * 10, z: z + side * 1.4, rot: k % 2 ? Math.PI : 0 });
  }
  return out;
}

const at = (model: string, x: number, z: number, rot = 0, y?: number): ParkPiece => ({ model, x, z, rot, ...(y === undefined ? {} : { y }) });

export function resortScenes(map: Pick<CityMapFile, 'lots'>): ParkScene[] {
  const scenes: ParkScene[] = [];
  const scene = (id: string, reach: number, pieces: ParkPiece[]) => { if (pieces.length) scenes.push({ id, reach, pieces }); };
  scene('rides', 1400, [at('FerrisFrame', WHEEL.x, WHEEL.z, WHEEL.rot), at('Carousel', CAROUSEL.x, CAROUSEL.z), at('SwingBase', SWING.x, SWING.z)]);
  // By itself: with the rides, 230 m out, their frames would be drawn, and drawn for shadows, from half the front.
  scene('gate', 900, [at('Gatehouse', -224, 60, EAST)]);
  const stalls: ParkPiece[] = [];
  for (let i = 0; i < 7; i++) stalls.push(at(`Stall${'ABC'[i % 3]}`, -272 - i * 22, 60 + (i % 2 ? -6.3 : 6.3), i % 2 ? 0 : Math.PI));
  scene('stalls', 260, stalls);
  for (const [k, z] of TOWERS.entries()) {
    const x = beachBack(z) - 11;
    scene(`beach-${k}`, 330, [at(`Tower${k % 3}`, x, z, WEST), ...[-1, 1].flatMap((s) => (Math.abs(z + s * 19 - STAGE.z) < 17 ? [] : [at(s > 0 ? 'CabanaA' : 'CabanaB', beachBack(z) - 5.4, z + s * 15, WEST)])), at('SurfRack', beachBack(z) - 5, z - 8.6, 0.4)]);
  }
  scene('courts', 220, COURTS.map((z) => at('Volleyball', beachBack(z) - 26, z)));
  scene('stage', 420, [at('Bandstand', STAGE.x, STAGE.z, STAGE.rot)]);
  scene('casino', 330, [at('Fountain', COURT.x, COURT.z), at('Valet', -52.4, -17, WEST), at('Valet', -52.4, 17, WEST), ...SEARCHLIGHTS.map(([x, z]) => at('Searchlight', x, z, Math.atan2(-30 - x, -z)))]);
  scene('garden', 700, [at('Glasshouse', -36, -240), at('Fountain', -36, -207)]);
  scene('market', 260, [at('TruckA', -66, 240, Math.PI), at('TruckB', -52, 246, Math.PI), at('TruckC', -36, 239, Math.PI), at('TruckB', -204, 77, WEST), at('Bikes', -78, 226, EAST)]);
  scene('walks', 260, [at('Flamingo', -164, -190.6, WEST), at('Bikes', -104, 187, Math.PI), at('Bikes', -104, -173, Math.PI)]);
  // The grand hotels along the front have a man out with an umbrella.
  const front = map.lots.filter((l) => l.kind === 'motel' && Math.sin(l.rot) < -0.7 && l.w > 22 && l.x < -120), stands = front.map((l) => at('Valet', l.x - l.d / 2 - 3.1, l.z + 1.7, WEST));
  scene('valets-north', 200, stands.filter((s) => s.z < -60));
  scene('valets-south', 200, stands.filter((s) => s.z >= -60));
  scene('bikes', 200, [at('Bikes', beachBack(-120) + 11, -120, EAST), at('Bikes', beachBack(150) + 11, 150, EAST), at('Bikes', beachBack(-300) + 11, -300, EAST)]);
  return scenes;
}

/** What of a model nobody walks through: blocks in its own metres, [x, z, w, d, h]. */
const SOLID: Readonly<Record<string, readonly (readonly [number, number, number, number, number])[]>> = {
  FerrisFrame: [[0, 0, 24, 11, 3], [8.6, 7.6, 3, 3, 3]], Carousel: [[0, 0, 11.4, 11.4, 4]], SwingBase: [[0, 0, 5, 5, 6]],
  Gatehouse: [[-8.2, 0, 4.6, 4.6, 9], [8.2, 0, 4.6, 4.6, 9]], StallA: [[0, -0.1, 4.3, 2.7, 3]], StallB: [[0, -0.1, 4.3, 2.7, 3]], StallC: [[0, -0.1, 4.3, 2.7, 3]],
  Tower0: [[0, 0, 3.6, 3.6, 4]], Tower1: [[0, 0, 3.6, 3.6, 4]], Tower2: [[0, 0, 3.6, 3.6, 4]],
  Bandstand: [[0, -2, 16.4, 12, 2]], Fountain: [[0, 0, 10.6, 10.6, 1]], Valet: [[0, 0, 1.2, 0.8, 1.2]], Searchlight: [[0, 0, 1.6, 1.6, 2]],
  Glasshouse: [[0, 0, 39, 10.4, 7], [0, 0, 14, 14, 9]], TruckA: [[0, 0.1, 2.5, 6.2, 3]], TruckB: [[0, 0.1, 2.5, 6.2, 3]], TruckC: [[0, 0.1, 2.5, 6.2, 3]],
  Flamingo: [[0, 0, 3.4, 3.4, 5]], Volleyball: [[0, -4.75, 0.3, 0.3, 2.4], [0, 4.75, 0.3, 0.3, 2.4]], SurfRack: [[0, 0, 4, 0.7, 1.4]],
};
export function resortSolids(scenes: readonly ParkScene[]): ParkSolid[] {
  return scenes.flatMap((s) => s.pieces).flatMap((p) => (SOLID[p.model] ?? []).map(([x, z, w, d, h]) => {
    const c = Math.cos(p.rot), n = Math.sin(p.rot);
    return { x: p.x + x * c + z * n, z: p.z - x * n + z * c, w, d, rot: p.rot, h };
  }));
}

/** Lettering on the pieces: [text, x, y, z, w, h, turn, accent] in a model's own metres. */
const LETTERS: Readonly<Record<string, readonly (readonly [string, number, number, number, number, number, number, number])[]>> = {
  Gatehouse: [['PLEASURE PIER', 0, 8.2, 1.5, 9.6, 1.5, 0, 1], ['PLEASURE PIER', 0, 8.2, -1.5, 9.6, 1.5, Math.PI, 1]],
  Bandstand: [['PALMERA LIVE', 0, 11.1, 0.4, 9, 1.5, 0, 0]],
  TruckA: [['LA SIRENA TACOS', 1.18, 3.35, -0.7, 4.4, 0.7, EAST, 1]], TruckB: [['MANGO COLD', 1.18, 3.35, -0.7, 3.8, 0.7, EAST, 2]], TruckC: [['CUBANO NIGHTS', 1.18, 3.35, -0.7, 4.2, 0.7, EAST, 4]],
  StallA: [['HOOK A DUCK', 0, 4.15, 0.1, 3.6, 0.72, 0, 2]], StallB: [['CANDY FLOSS', 0, 4.15, 0.1, 3.6, 0.72, 0, 0]], StallC: [['RING TOSS', 0, 4.15, 0.1, 3.2, 0.72, 0, 1]],
};
export function resortLetters(scenes: readonly ParkScene[]): SignSpot[] {
  return scenes.flatMap((s) => s.pieces).flatMap((p) => (LETTERS[p.model] ?? []).map(([text, x, y, z, w, h, turn, accent]) => {
    const c = Math.cos(p.rot), n = Math.sin(p.rot);
    return { text, x: p.x + x * c + z * n, y, z: p.z - x * n + z * c, rot: p.rot + turn, w, h, tall: false, accent };
  }));
}
