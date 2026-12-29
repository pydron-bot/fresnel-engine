/**
 * Dedicated Web Worker for packing city lot colliders & breach AABBs off the main thread (Job 201).
 * Transfers zero-copy typed arrays matching `MapCityBuilder.raise()` (`src/world/cityMap.ts`) byte-for-byte.
 */
export interface CityPackLotInput {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h?: number;
  readonly rot?: number;
  readonly style?: string;
  readonly wall?: number;
  readonly seed?: number;
}

export interface PackedCityLots {
  /** Per-lot stride 9 floats: `x, z, w, d, rot, h, hx, hz, isOriented`. */
  readonly numbers: Float32Array;
  /** District index into `BREACH_DISTRICTS` (`0..4`, `residential` default). */
  readonly districtIdx: Uint8Array;
  /** Default wall hex color (`0xrrggbb`) matching `MapCityBuilder`. */
  readonly wallHex: Uint32Array;
  /** Bit flags: bit 0 = `isLighthouse`, bit 1 = `isBuildingTag`. */
  readonly flags: Uint8Array;
}

const BREACH_DISTRICTS = ['downtown', 'arts', 'oldtown', 'industrial', 'residential'] as const;
const LOT_WALL_PALETTE = [
  0xd6cfc2, 0xcabfaf, 0xbec2c8, 0xd9d2c5, 0xc8b5a2, 0xb8c4cc,
  0xd4c3b4, 0xc6c9cf, 0xd1b9a5, 0xbfd0c8,
] as const;
const STYLE_WALLS: Record<string, readonly number[]> = {
  downtown: [0xb9c5d1, 0xa8b6c4, 0xc5ccd3, 0x9aa9b8],
  arts: [0xd99b84, 0xd8be7e, 0x8fb8ad, 0xc49bbb, 0xd2a988],
  oldtown: [0xc48b6e, 0xb87d63, 0xd2b59a, 0xa6745d],
  industrial: [0x9aa0a6, 0x8d9398, 0xa8a49c, 0x7f878f],
  residential: [0xe6dcc8, 0xd8e2dc, 0xf0dfd0, 0xcfdce3, 0xede6d1],
};

function lotHeight(l: CityPackLotInput): number {
  if (typeof l.h === 'number' && Number.isFinite(l.h) && l.h > 0) return l.h;
  return l.kind === 'lighthouse' ? 18 : l.kind === 'house' ? 4.8 : 9.0;
}

export function packCityLots(lots: readonly CityPackLotInput[]): PackedCityLots {
  const n = lots.length;
  const numbers = new Float32Array(n * 9);
  const districtIdx = new Uint8Array(n);
  const wallHex = new Uint32Array(n);
  const flags = new Uint8Array(n);
  const resIdx = BREACH_DISTRICTS.indexOf('residential');

  for (let i = 0; i < n; i++) {
    const lot = lots[i];
    const h = lotHeight(lot);
    const rot = lot.rot || 0;
    const c = Math.abs(Math.cos(rot));
    const sn = Math.abs(Math.sin(rot));
    const hx = (lot.w * c + lot.d * sn) * 0.5;
    const hz = (lot.w * sn + lot.d * c) * 0.5;
    const o = i * 9;
    numbers[o] = lot.x;
    numbers[o + 1] = lot.z;
    numbers[o + 2] = lot.w;
    numbers[o + 3] = lot.d;
    numbers[o + 4] = rot;
    numbers[o + 5] = h;
    numbers[o + 6] = hx;
    numbers[o + 7] = hz;
    numbers[o + 8] = Math.abs(rot) > 1e-4 ? 1 : 0;

    const di = lot.style ? BREACH_DISTRICTS.indexOf(lot.style as (typeof BREACH_DISTRICTS)[number]) : -1;
    districtIdx[i] = di >= 0 ? di : resIdx;

    const pal = (lot.style && STYLE_WALLS[lot.style]) || STYLE_WALLS.residential;
    wallHex[i] = lot.kind === 'police'
      ? 0x2b4c7e
      : lot.kind === 'fire'
        ? 0xa82424
        : lot.kind === 'hospital'
          ? 0xeef2f6
          : lot.kind === 'lighthouse'
            ? 0xfafaf9
            : lot.wall !== undefined
              ? LOT_WALL_PALETTE[Math.abs(lot.wall) % LOT_WALL_PALETTE.length]
              : pal[Math.floor((lot.seed || 0) * pal.length) % pal.length];

    let f = 0;
    if (lot.kind === 'lighthouse') f |= 1;
    if (lot.kind === 'building' || lot.kind === 'house' || lot.kind === 'shop') f |= 2;
    flags[i] = f;
  }

  return { numbers, districtIdx, wallHex, flags };
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<{ lots: CityPackLotInput[] }>) => void) | null;
  postMessage(msg: { ok: true; packed: PackedCityLots } | { ok: false; message: string }, transfer?: Transferable[]): void;
};

ctx.onmessage = (ev) => {
  try {
    const packed = packCityLots(ev.data.lots);
    ctx.postMessage(
      { ok: true, packed },
      [packed.numbers.buffer, packed.districtIdx.buffer, packed.wallHex.buffer, packed.flags.buffer],
    );
  } catch (err) {
    ctx.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
