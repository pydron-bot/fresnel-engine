/**
 * Pure-data procedural room pieces for Mơ (Job 207 a).
 * ZERO Three.js, DOM, or rendering imports — every piece is plain geometry/data assembled
 * deterministically from the night's seed and verified with Fresnel Engine's `FlowFieldGrid`.
 *
 * Guarantees checked over 300 seeds (`tests/moRooms.test.ts`):
 *  - Pond room: `44 × 28 m` (`halfW=22, halfH=14`), >= 8 distinct pieces (we define 10), 4–6 joined per night.
 *  - Gray fight rooms: `40 × 26 m` (`halfW=20, halfH=13`), 2–3 distinct pieces joined per night.
 *  - Small calm/boss rooms (`chapel`, `laughing_pavilion`, `mirror_stage`): `22 × 15 m`.
 *  - Minimum solid gap >= `2.5 m` (between obstacles AND to outer room walls).
 *  - Guaranteed open fighting court >= `12 × 9 m` clear near center.
 *  - Every open cell & off-path pickup reachable via `FlowFieldGrid` (`0.5 m` cells).
 *  - Same seed -> identical room.
 */
import { FlowFieldGrid } from '../../../src/ai/flowField';
import type { SeededRng } from './rng';
import type { HazardLane, RectObstacle, RoomKind, RoomPickup, RoomProp } from './types';

export interface RoomSize {
  readonly halfW: number;
  readonly halfH: number;
}

export const POND_ROOM_SIZE: RoomSize = { halfW: 22, halfH: 14 }; // 44 × 28 m
export const FIGHT_ROOM_SIZE: RoomSize = { halfW: 20, halfH: 13 }; // 40 × 26 m
export const SMALL_ROOM_SIZE: RoomSize = { halfW: 11, halfH: 7.5 }; // 22 × 15 m

export function getRoomSize(kind: RoomKind): RoomSize {
  if (kind === 'water_puppet_stage') return POND_ROOM_SIZE;
  if (kind === 'chapel' || kind === 'laughing_pavilion' || kind === 'mirror_stage') return SMALL_ROOM_SIZE;
  return FIGHT_ROOM_SIZE;
}

export interface PieceDef {
  readonly id: string;
  readonly label: string;
  /** Which rooms may use this piece. */
  readonly rooms: readonly RoomKind[];
  /** Preferred anchor slot around the guaranteed central 12 × 9 m fighting court. */
  readonly slots: readonly AnchorSlot[];
  /** Local obstacles relative to placed anchor `(ax, az)` with optional horizontal mirror `mx`. */
  readonly obstacles: readonly Omit<RectObstacle, 'fallen'>[];
  /** Visual-only plain data props (never block movement). */
  readonly props: readonly RoomProp[];
  /** Optional small off-path reward/memory. */
  readonly pickup?: { kind: 'health' | 'memory'; dx: number; dz: number; note: string };
}

type AnchorSlot =
  | 'north_center'
  | 'nw_corner'
  | 'ne_corner'
  | 'sw_corner'
  | 'se_corner'
  | 'west_mid'
  | 'east_mid'
  | 'south_center'
  | 'nw_inner'
  | 'ne_inner';

interface SlotCoord {
  x: number;
  z: number;
  mirrorX: boolean;
}

function slotCoordsFor(size: RoomSize): Record<AnchorSlot, SlotCoord> {
  const hw = size.halfW;
  const hh = size.halfH;
  // Every slot stays cleanly outside the guaranteed open court (`|x| < 6.5, |z| < 4.9` = 13 × 9.8 m)
  // AND keeps >= 2.6 m clearance from walls!
  return {
    north_center: { x: 0, z: -(hh - 4.4), mirrorX: false },
    south_center: { x: 0, z: hh - 4.1, mirrorX: false },
    nw_corner: { x: -(hw - 5.2), z: -(hh - 4.6), mirrorX: false },
    ne_corner: { x: hw - 5.2, z: -(hh - 4.6), mirrorX: true },
    sw_corner: { x: -(hw - 5.4), z: hh - 4.6, mirrorX: false },
    se_corner: { x: hw - 5.4, z: hh - 4.6, mirrorX: true },
    west_mid: { x: -(hw - 5.0), z: 0.4, mirrorX: false },
    east_mid: { x: hw - 5.0, z: 0.4, mirrorX: true },
    nw_inner: { x: -(hw - 9.4), z: -(hh - 4.9), mirrorX: false },
    ne_inner: { x: hw - 9.4, z: -(hh - 4.9), mirrorX: true },
  };
}

/**
 * 10 handcrafted pond pieces (water puppet stage, 44 × 28 m).
 * Each night's seed picks 4–6 pieces, joins them deterministically without dead ends or gaps < 2.5 m.
 */
export const POND_PIECES: readonly PieceDef[] = [
  {
    id: 'timber_jetty',
    label: 'Timber Jetty',
    rooms: ['water_puppet_stage'],
    slots: ['west_mid', 'east_mid'],
    obstacles: [{ x: 0, z: 0, hw: 1.4, hh: 0.65, kind: 'block' }],
    props: [{ kind: 'jetty', x: 0, z: 0, w: 3.6, h: 1.8 }],
  },
  {
    id: 'stepping_stones',
    label: 'Stepping Stones',
    rooms: ['water_puppet_stage'],
    slots: ['sw_corner', 'se_corner', 'east_mid'],
    obstacles: [], // walkable low flat stones!
    props: [
      { kind: 'stepping_stones', x: -1.6, z: -0.4, w: 1.2, h: 1.0 },
      { kind: 'stepping_stones', x: 0.0, z: 0.3, w: 1.1, h: 0.9 },
      { kind: 'stepping_stones', x: 1.6, z: -0.1, w: 1.1, h: 1.0 },
    ],
  },
  {
    id: 'sunken_wall',
    label: 'Sunken Wall',
    rooms: ['water_puppet_stage'],
    slots: ['nw_inner', 'ne_inner', 'south_center'],
    obstacles: [{ x: 0, z: 0, hw: 2.0, hh: 0.52, kind: 'block' }],
    props: [{ kind: 'sunken_wall', x: 0, z: 0, w: 4.1, h: 1.1 }],
  },
  {
    id: 'reed_bank',
    label: 'Reed Bank',
    rooms: ['water_puppet_stage'],
    slots: ['sw_corner', 'nw_corner', 'se_corner'],
    obstacles: [], // reeds sway around knee-deep water cleanly
    props: [
      { kind: 'reeds', x: -1.2, z: -0.4, w: 2.0, h: 1.4 },
      { kind: 'reeds', x: 0.9, z: 0.6, w: 1.8, h: 1.3 },
    ],
    pickup: { kind: 'memory', dx: 0.1, dz: -0.1, note: 'A warm breeze smells like rain on warm mud.' },
  },
  {
    id: 'pavilion_apron',
    label: 'Pavilion Apron',
    rooms: ['water_puppet_stage'],
    slots: ['north_center'],
    obstacles: [{ x: 0, z: -0.3, hw: 2.4, hh: 0.65, kind: 'block' }],
    props: [{ kind: 'pavilion_apron', x: 0, z: -0.3, w: 5.0, h: 1.5 }],
  },
  {
    id: 'tree_bank',
    label: 'Small Tree Bank',
    rooms: ['water_puppet_stage'],
    slots: ['nw_corner', 'sw_corner', 'west_mid'],
    // Kept off the far-right church sightline (west/sw only)!
    obstacles: [{ x: 0, z: 0, hw: 1.25, hh: 0.9, kind: 'block' }],
    props: [{ kind: 'tree_bank', x: 0, z: 0, w: 2.8, h: 2.1 }],
  },
  {
    id: 'water_fire_pair',
    label: 'Water Fire Pair',
    rooms: ['water_puppet_stage'],
    slots: ['nw_inner', 'se_corner', 'east_mid', 'ne_inner'],
    obstacles: [
      { x: -1.8, z: -0.4, hw: 0.95, hh: 0.95, kind: 'fire' },
      { x: 1.8, z: 0.5, hw: 0.95, hh: 0.95, kind: 'fire' },
    ],
    props: [],
  },
  {
    id: 'broken_bridge',
    label: 'Broken Bridge',
    rooms: ['water_puppet_stage'],
    slots: ['south_center', 'ne_inner', 'nw_inner'],
    // Twin low piers with a 4.4 m clear channel between them (> 2.5 m rule!).
    obstacles: [
      { x: -2.9, z: 0, hw: 0.7, hh: 0.6, kind: 'block' },
      { x: 2.9, z: 0, hw: 0.7, hh: 0.6, kind: 'block' },
    ],
    props: [
      { kind: 'bridge_pier', x: -2.9, z: 0, w: 1.5, h: 1.3 },
      { kind: 'bridge_pier', x: 2.9, z: 0, w: 1.5, h: 1.3 },
    ],
  },
  {
    id: 'lotus_cove',
    label: 'Quiet Lily Cove',
    rooms: ['water_puppet_stage'],
    slots: ['se_corner', 'sw_corner'],
    obstacles: [],
    props: [{ kind: 'lily_cove', x: 0, z: 0, w: 3.4, h: 2.6 }],
    pickup: { kind: 'health', dx: 0, dz: 0, note: 'A quiet breath among the leaves (+10 HP).' },
  },
  {
    id: 'shore_lantern_islet',
    label: 'Calm Shore Fire',
    rooms: ['water_puppet_stage'],
    slots: ['ne_corner', 'west_mid', 'east_mid'],
    obstacles: [],
    props: [{ kind: 'shore_fire', x: 0, z: 0, w: 0.8, h: 0.8 }],
  },
];

/**
 * Handcrafted pieces for the 5 larger gray fight rooms (`40 × 26 m`, 2–3 pieces picked per night).
 */
export const GRAY_ROOM_PIECES: readonly PieceDef[] = [
  // Lantern Street (Christmas Eve · paper stars)
  {
    id: 'street_gate_pair',
    label: 'Paper Star Gate',
    rooms: ['lantern_street'],
    slots: ['north_center', 'south_center'],
    obstacles: [
      { x: -3.2, z: 0, hw: 0.65, hh: 0.9, kind: 'block' },
      { x: 3.2, z: 0, hw: 0.65, hh: 0.9, kind: 'block' },
    ],
    props: [{ kind: 'lantern_gate', x: 0, z: 0, w: 7.0, h: 1.2 }],
  },
  {
    id: 'street_yard_wall',
    label: 'Courtyard Wall',
    rooms: ['lantern_street'],
    slots: ['nw_corner', 'ne_corner', 'west_mid', 'east_mid'],
    obstacles: [{ x: 0, z: 0, hw: 0.7, hh: 1.6, kind: 'block' }],
    props: [{ kind: 'sunken_wall', x: 0, z: 0, w: 1.5, h: 3.2 }],
    pickup: { kind: 'memory', dx: 1.8, dz: 0.2, note: 'Paper stars glow softly over every gate.' },
  },
  {
    id: 'street_lantern_alcove',
    label: 'Quiet Star Alcove',
    rooms: ['lantern_street'],
    slots: ['sw_corner', 'se_corner'],
    obstacles: [],
    props: [{ kind: 'shore_fire', x: 0, z: 0, w: 0.9, h: 0.9 }],
    pickup: { kind: 'health', dx: 0.2, dz: 0, note: 'Warm ginger tea left by the gate (+10 HP).' },
  },

  // Giant Kitchen
  {
    id: 'kitchen_steam_bank',
    label: 'Steam Bank',
    rooms: ['giant_kitchen'],
    slots: ['nw_corner', 'ne_corner', 'sw_corner', 'se_corner'],
    obstacles: [{ x: 0, z: 0, hw: 2.3, hh: 1.35, kind: 'steam' }],
    props: [],
  },
  {
    id: 'kitchen_chopping_block',
    label: 'Chopping Block',
    rooms: ['giant_kitchen'],
    slots: ['west_mid', 'east_mid', 'north_center'],
    obstacles: [{ x: 0, z: 0, hw: 1.4, hh: 0.95, kind: 'block' }],
    props: [{ kind: 'spice_rack', x: 0, z: 0, w: 2.8, h: 1.9 }],
  },
  {
    id: 'kitchen_spice_corner',
    label: 'Spice Shelf Corner',
    rooms: ['giant_kitchen'],
    slots: ['south_center', 'se_corner'],
    obstacles: [],
    props: [{ kind: 'crate', x: 0, z: 0, w: 1.6, h: 1.2 }],
    pickup: { kind: 'health', dx: 1.5, dz: 0, note: 'Warm rice from the pot (+10 HP).' },
  },

  // Endless Classroom
  {
    id: 'classroom_desk_pair',
    label: 'Desk Row Pair',
    rooms: ['classroom'],
    slots: ['nw_corner', 'ne_corner', 'sw_corner', 'se_corner'],
    obstacles: [
      { x: -2.2, z: 0, hw: 0.92, hh: 0.48, kind: 'desk' },
      { x: 2.2, z: 0, hw: 0.92, hh: 0.48, kind: 'desk' },
    ],
    props: [],
  },
  {
    id: 'classroom_podium',
    label: 'Chalkboard Podium',
    rooms: ['classroom'],
    slots: ['north_center', 'south_center'],
    obstacles: [{ x: 0, z: 0, hw: 1.5, hh: 0.72, kind: 'block' }],
    props: [{ kind: 'chalk_stand', x: 0, z: 0, w: 3.1, h: 1.5 }],
  },
  {
    id: 'classroom_window_row',
    label: 'Window Desk Row',
    rooms: ['classroom'],
    slots: ['west_mid', 'east_mid'],
    obstacles: [{ x: 0, z: 0, hw: 0.95, hh: 1.15, kind: 'desk' }],
    props: [],
    pickup: { kind: 'memory', dx: 1.9, dz: 0, note: 'Chalk dust floats in the moonlight.' },
  },

  // Motorbike River
  {
    id: 'river_median_pair',
    label: 'Crossing Median',
    rooms: ['motorbike_river'],
    slots: ['west_mid', 'east_mid'],
    obstacles: [{ x: 0, z: 0, hw: 1.2, hh: 0.52, kind: 'block' }],
    props: [{ kind: 'sunken_wall', x: 0, z: 0, w: 2.4, h: 1.0 }],
  },
  {
    id: 'river_sidewalk_stall',
    label: 'Sidewalk Post',
    rooms: ['motorbike_river'],
    slots: ['nw_corner', 'ne_corner', 'sw_corner', 'se_corner'],
    obstacles: [{ x: 0, z: 0, hw: 0.75, hh: 0.75, kind: 'block' }],
    props: [{ kind: 'crate', x: 0, z: 0, w: 1.5, h: 1.5 }],
  },
  {
    id: 'river_quiet_curb',
    label: 'Quiet Curb',
    rooms: ['motorbike_river'],
    slots: ['south_center', 'north_center'],
    obstacles: [],
    props: [{ kind: 'shore_fire', x: 0, z: 0, w: 0.7, h: 0.7 }],
    pickup: { kind: 'health', dx: 0.2, dz: 0, note: 'A break between headlights (+10 HP).' },
  },

  // 4 AM Market
  {
    id: 'market_awning_stall',
    label: 'Awning Stall',
    rooms: ['morning_market'],
    slots: ['nw_corner', 'ne_corner', 'sw_corner', 'se_corner'],
    obstacles: [{ x: 0, z: 0, hw: 1.65, hh: 1.05, kind: 'awning', hp: 1 }],
    props: [],
  },
  {
    id: 'market_crate_stack',
    label: 'Crate Stack',
    rooms: ['morning_market'],
    slots: ['west_mid', 'east_mid', 'north_center'],
    obstacles: [{ x: 0, z: 0, hw: 1.15, hh: 0.85, kind: 'block' }],
    props: [{ kind: 'crate', x: 0, z: 0, w: 2.3, h: 1.7 }],
  },
  {
    id: 'market_tea_corner',
    label: 'Tea Stall Corner',
    rooms: ['morning_market'],
    slots: ['south_center'],
    obstacles: [],
    props: [{ kind: 'shore_fire', x: 0, z: 0, w: 0.8, h: 0.8 }],
    pickup: { kind: 'health', dx: 1.0, dz: 0, note: 'Warm broth before dawn (+10 HP).' },
  },
];

export const ALL_PIECES: readonly PieceDef[] = [...POND_PIECES, ...GRAY_ROOM_PIECES];

/** Edge-to-edge minimum separation between two axis-aligned boxes (`< 0` means overlapping). */
export function rectGap(a: RectObstacle, b: RectObstacle): number {
  const gx = Math.max(0, Math.abs(a.x - b.x) - (a.hw + b.hw));
  const gz = Math.max(0, Math.abs(a.z - b.z) - (a.hh + b.hh));
  return Math.hypot(gx, gz);
}

/** Check whether an obstacle keeps >= `minGap` from outer room bounds AND existing solid obstacles. */
function isSolid(o: RectObstacle): boolean {
  return o.kind === 'block' || o.kind === 'desk';
}

export interface AssembledRoom {
  halfW: number;
  halfH: number;
  pieceIds: string[];
  obstacles: RectObstacle[];
  lanes: HazardLane[];
  props: RoomProp[];
  pickups: RoomPickup[];
  message: string;
}

/** Build a coarse `0.5 m` engine `FlowFieldGrid` rasterizing all solid room obstacles. */
export function buildRoomFlowField(halfW: number, halfH: number, obstacles: readonly RectObstacle[]): FlowFieldGrid {
  const grid = new FlowFieldGrid({
    minX: -halfW,
    minZ: -halfH,
    maxX: halfW,
    maxZ: halfH,
    cellSize: 0.5,
  });
  for (const o of obstacles) {
    if (!isSolid(o)) continue;
    grid.addBoxObstacle(o.x - o.hw, o.z - o.hh, o.x + o.hw, o.z + o.hh, 0.5);
  }
  return grid;
}

/** Rule verification used by tests and generator: gaps >= 2.5 m, >= 12 × 9 m open court, full reachability. */
export function validateRoomLayout(room: AssembledRoom): {
  ok: boolean;
  minGap: number;
  openCourtOk: boolean;
  unreachable: number;
  reasons: string[];
} {
  const reasons: string[] = [];
  const solids = room.obstacles.filter(isSolid);
  let minGap = Infinity;

  // Pairwise obstacle clearance >= 2.5 m
  for (let i = 0; i < solids.length; i++) {
    const a = solids[i];
    const wallGap = Math.min(
      room.halfW - Math.abs(a.x) - a.hw,
      room.halfH - Math.abs(a.z) - a.hh,
    );
    minGap = Math.min(minGap, wallGap);
    if (wallGap < 2.5) reasons.push(`wall gap ${wallGap.toFixed(2)} < 2.5m`);
    for (let j = i + 1; j < solids.length; j++) {
      const g = rectGap(a, solids[j]);
      minGap = Math.min(minGap, g);
      if (g < 2.5) reasons.push(`obstacle gap ${g.toFixed(2)} < 2.5m`);
    }
  }

  // Open fighting court >= 12 × 9 m (`|x| <= 6, |z| <= 4.5`) free of solids & fire hazards
  const openCourtOk = room.obstacles.every((o) => {
    if (!isSolid(o) && o.kind !== 'fire') return true;
    const hitX = Math.abs(o.x) - o.hw < 6.0;
    const hitZ = Math.abs(o.z) - o.hh < 4.5;
    return !(hitX && hitZ);
  });
  if (!openCourtOk) reasons.push('central 12x9m open court obstructed');

  // Reachability check via engine FlowFieldGrid (0.5 m cells) from center (0, 0)
  const grid = buildRoomFlowField(room.halfW, room.halfH, room.obstacles);
  grid.computeField(0, 0);
  let unreachable = 0;
  for (let z = -room.halfH + 1.5; z <= room.halfH - 1.5; z += 2.0) {
    for (let x = -room.halfW + 1.5; x <= room.halfW - 1.5; x += 2.0) {
      if (grid.isBlocked(x, z)) continue;
      if (!grid.isReachable(x, z)) unreachable++;
    }
  }
  for (const p of room.pickups) {
    if (!grid.isReachable(p.x, p.z)) unreachable++;
  }
  if (unreachable > 0) reasons.push(`${unreachable} sample spots unreachable`);

  return {
    ok: reasons.length === 0,
    minGap,
    openCourtOk,
    unreachable,
    reasons,
  };
}

function tryPlacePiece(
  piece: PieceDef,
  slotName: AnchorSlot,
  slots: Record<AnchorSlot, SlotCoord>,
  halfW: number,
  halfH: number,
  placedObstacles: RectObstacle[],
): { obstacles: RectObstacle[]; props: RoomProp[]; pickup?: RoomPickup } | null {
  const anchor = slots[slotName];
  const sign = anchor.mirrorX ? -1 : 1;
  const candidateObs: RectObstacle[] = piece.obstacles.map((o) => ({
    ...o,
    x: anchor.x + o.x * sign,
    z: anchor.z + o.z,
    ...(o.kind === 'awning' ? { fallen: false } : {}),
  }));

  for (const co of candidateObs) {
    // Keep central 12 × 9 m open court clear of solids & fires!
    if ((isSolid(co) || co.kind === 'fire') && Math.abs(co.x) - co.hw < 6.2 && Math.abs(co.z) - co.hh < 4.7) {
      return null;
    }
    if (isSolid(co)) {
      const wallGap = Math.min(halfW - Math.abs(co.x) - co.hw, halfH - Math.abs(co.z) - co.hh);
      if (wallGap < 2.65) return null;
      for (const ex of placedObstacles) {
        if (!isSolid(ex)) continue;
        if (rectGap(co, ex) < 2.65) return null;
      }
    }
    if (co.kind === 'fire') {
      for (const ex of placedObstacles) {
        if (rectGap(co, ex) < 1.6) return null;
      }
    }
  }

  const props: RoomProp[] = piece.props.map((p) => ({
    ...p,
    x: anchor.x + p.x * sign,
    z: anchor.z + p.z,
  }));
  const pickup: RoomPickup | undefined = piece.pickup
    ? {
        id: Math.abs(Math.round((anchor.x + anchor.z) * 100)) + piece.id.length,
        kind: piece.pickup.kind,
        x: Math.max(-halfW + 2.2, Math.min(halfW - 2.2, anchor.x + piece.pickup.dx * sign)),
        z: Math.max(-halfH + 2.2, Math.min(halfH - 2.2, anchor.z + piece.pickup.dz)),
        collected: false,
        note: piece.pickup.note,
      }
    : undefined;

  return { obstacles: candidateObs, props, pickup };
}

/** Assemble a room deterministically from handcrafted pieces for the given seed. */
export function assembleRoomFromPieces(kind: RoomKind, rng: SeededRng): AssembledRoom {
  const size = getRoomSize(kind);
  const { halfW, halfH } = size;
  const obstacles: RectObstacle[] = [];
  const lanes: HazardLane[] = [];
  const props: RoomProp[] = [];
  const pickups: RoomPickup[] = [];
  const pieceIds: string[] = [];

  if (kind === 'chapel') {
    obstacles.push({ x: 0, z: -4.4, hw: 2.0, hh: 0.9, kind: 'block' });
    return { halfW, halfH, pieceIds: ['chapel_core'], obstacles, lanes, props, pickups, message: 'Quiet — candles and a bell. Sit and rest a moment.' };
  }
  if (kind === 'laughing_pavilion') {
    obstacles.push({ x: 0, z: -3.6, hw: 1.3, hh: 0.9, kind: 'block' });
    return { halfW, halfH, pieceIds: ['pavilion_core'], obstacles, lanes, props, pickups, message: 'Chú Tễu grins: "Take a breath before the mirror."' };
  }
  if (kind === 'mirror_stage') {
    return { halfW, halfH, pieceIds: ['mirror_core'], obstacles, lanes, props, pickups, message: 'Con Nhà Người Ta steps forward.' };
  }

  const isPond = kind === 'water_puppet_stage';
  const pool = isPond ? [...POND_PIECES] : GRAY_ROOM_PIECES.filter((p) => p.rooms.includes(kind));
  const wantCount = isPond ? rng.int(4, 6) : rng.int(2, 3);
  const slots = slotCoordsFor(size);
  const usedSlots = new Set<AnchorSlot>();
  const shuffled = rng.shuffle([...pool]);

  for (const piece of shuffled) {
    if (pieceIds.length >= wantCount) break;
    const candidateSlots = rng.shuffle([...piece.slots]).filter((s) => !usedSlots.has(s));
    for (const slot of candidateSlots) {
      const placed = tryPlacePiece(piece, slot, slots, halfW, halfH, obstacles);
      if (!placed) continue;
      // Avoid crowding motorbike lanes directly on top of crossing medians
      if (kind === 'motorbike_river' && placed.obstacles.some((o) => Math.abs(o.z) < 1.0 && Math.abs(o.x) < 12)) {
        continue;
      }
      usedSlots.add(slot);
      pieceIds.push(piece.id);
      obstacles.push(...placed.obstacles);
      props.push(...placed.props);
      if (placed.pickup && pickups.length < 1) pickups.push(placed.pickup);
      break;
    }
  }

  if (kind === 'motorbike_river') {
    // 3 headlight lanes spanning full 40 m room width (leaving generous clear gaps at north/south & center!)
    lanes.push(
      { z: -5.8, speed: 7.4, x: rng.range(-16, -2), halfLen: 1.6, halfWidth: 0.65 },
      { z: 0.0, speed: -8.2, x: rng.range(2, 16), halfLen: 1.6, halfWidth: 0.65 },
      { z: 5.8, speed: 7.0, x: rng.range(-16, 4), halfLen: 1.6, halfWidth: 0.65 },
    );
  }

  const messages: Record<RoomKind, string> = {
    water_puppet_stage: 'Moon pond — wide water under the pavilion.',
    lantern_street: 'Christmas Eve — paper stars glow over quiet gates.',
    giant_kitchen: 'Giant kitchen — steam rises and hides the floor.',
    classroom: 'Endless classroom — weave between the desks.',
    motorbike_river: 'Motorbike river — time the headlights.',
    morning_market: '4 AM market — hit awnings to drop them on troubles.',
    chapel: '',
    laughing_pavilion: '',
    mirror_stage: '',
  };

  return { halfW, halfH, pieceIds, obstacles, lanes, props, pickups, message: messages[kind] };
}
