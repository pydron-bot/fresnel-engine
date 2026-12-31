/**
 * Off-main-thread Web Worker running `BurnField` + `BurnSheet`.
 * Receives transferable buffers back from the page to avoid per-frame allocations.
 */
import { BurnField } from './burnField';
import { BurnSheet } from './burnSheet';
import { BURN_PRESETS, type BurnPresetId } from './presets';

export interface BurnWorkerInit {
  type: 'init';
  gen: number;
  widthM: number;
  heightM: number;
  presetId: BurnPresetId;
  gridMaxSide: number;
  meshMaxSide: number;
  seed: number;
}

export interface BurnWorkerStep {
  type: 'step';
  gen: number;
  dt: number;
  upX: number;
  upY: number;
  wind: number;
  heat: { u: number; v: number; radius: number; amount: number } | null;
  buffers?: {
    pixels: Uint8Array;
    browned: Uint8Array;
    stain: Uint8Array;
    pos: Float32Array;
    normal: Float32Array;
  };
}

let field: BurnField | null = null;
let sheet: BurnSheet | null = null;
let activeGen = 0;

self.onmessage = (ev: MessageEvent<BurnWorkerInit | BurnWorkerStep>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    activeGen = msg.gen;
    const preset = BURN_PRESETS[msg.presetId];
    field = new BurnField(msg.widthM, msg.heightM, preset, msg.gridMaxSide, msg.seed);
    sheet = new BurnSheet(msg.widthM, msg.heightM, preset, msg.meshMaxSide, msg.seed + 5);
    (self as unknown as Worker).postMessage({
      type: 'ready',
      gen: activeGen,
      nx: field.nx,
      ny: field.ny,
      pw: field.pw,
      ph: field.ph,
      gx: sheet.gx,
      gy: sheet.gy,
    });
    return;
  }

  if (msg.gen !== activeGen || !field || !sheet) return;
  const t0 = performance.now();
  if (msg.heat) field.heatUv(msg.heat.u, msg.heat.v, msg.heat.radius, msg.heat.amount);
  field.step(msg.dt, msg.upX, msg.upY);
  if (field.hot || sheet.motion > 1e-4 || sheet.pieces.length > 0) {
    sheet.step(msg.dt, field, msg.wind);
  }
  const tookMs = performance.now() - t0;

  const pixels = msg.buffers?.pixels?.length === field.pixels.length ? msg.buffers.pixels : new Uint8Array(field.pixels.length);
  const browned = msg.buffers?.browned?.length === field.browned.length ? msg.buffers.browned : new Uint8Array(field.browned.length);
  const stain = msg.buffers?.stain?.length === field.stain.length ? msg.buffers.stain : new Uint8Array(field.stain.length);
  const pos = msg.buffers?.pos?.length === sheet.pos.length ? msg.buffers.pos : new Float32Array(sheet.pos.length);
  const normal = msg.buffers?.normal?.length === sheet.normal.length ? msg.buffers.normal : new Float32Array(sheet.normal.length);

  pixels.set(field.pixels);
  browned.set(field.browned);
  stain.set(field.stain);
  pos.set(sheet.pos);
  normal.set(sheet.normal);

  (self as unknown as Worker).postMessage(
    {
      type: 'state',
      gen: activeGen,
      tookMs,
      lit: field.lit,
      hot: field.hot,
      flaming: field.flaming,
      glowing: field.glowing,
      burntFraction: field.burntFraction,
      flameCenterX: field.flameCenterX,
      flameCenterY: field.flameCenterY,
      flameMinX: field.flameMinX,
      flameMaxX: field.flameMaxX,
      flameMinY: field.flameMinY,
      flameMaxY: field.flameMaxY,
      blocks: field.blocks,
      spots: field.spots.slice(0, 6),
      pieces: sheet.pieces.slice(0, 20),
      pixels,
      browned,
      stain,
      pos,
      normal,
    },
    [pixels.buffer, browned.buffer, stain.buffer, pos.buffer, normal.buffer],
  );
};
