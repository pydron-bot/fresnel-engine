import { Color, type ColorRepresentation } from 'three';
import type { QualityTier } from '../../core/quality';

/**
 * What a coat is like. Everything here is a number or a colour that the shader reads, so one coat can grow into another
 * ({@link mixLooks}) and nothing compiles. Lengths and widths are metres; "share" means 0 to 1.
 */
export interface FurLook {
  /** Times the length the groom gives. */
  length: number;
  /** How much the strands differ in length, share. */
  vary: number;
  /** How flat it lies: times the groom's. */
  lie: number;
  /** Share of the strands that are undercoat, and how long that is, of the whole. */
  under: number;
  underLength: number;
  /** Of one strand at its widest. */
  width: number;
  /** How far strands lean together into tufts, share. */
  clump: number;
  /** Radius of a curl, of the strand's length; and how many turns it makes. */
  curl: number;
  turns: number;
  /** How far each strand goes its own way, share. */
  frizz: number;
  /** How much it hangs under its own weight, share. */
  droop: number;
  /** How far wind and movement bend it. */
  soft: number;
  /** The three tones of the groom. */
  main: ColorRepresentation;
  light: ColorRepresentation;
  dark: ColorRepresentation;
  /** How strongly the light and dark tones show, share: 0 has one colour all over. */
  marks: number;
  /** The colour of the undercoat, and at the root of every strand. */
  base: ColorRepresentation;
  /** Share of the guard hairs with a dark tip. */
  ticking: number;
  /** The highlight, and the light that comes through from behind. 1 is hair. */
  shine: number;
  glow: number;
  /** Ice on the tips, share. */
  frost: number;
}

export const FUR_LOOKS = {
  fox: {
    length: 1, vary: 0.36, lie: 1, under: 0.6, underLength: 0.64, width: 0.00046, clump: 0.42, curl: 0.012, turns: 0.7, frizz: 0.26, droop: 0.1, soft: 1,
    main: 0xe08428, light: 0xfaf0e2, dark: 0x2c1d18, marks: 1, base: 0xa8683a, ticking: 0.12, shine: 1, glow: 1, frost: 0,
  },
  silky: {
    length: 1.95, vary: 0.25, lie: 1.22, under: 0.28, underLength: 0.5, width: 0.00046, clump: 0.62, curl: 0.03, turns: 0.9, frizz: 0.12, droop: 0.62, soft: 1.5,
    main: 0xc9a27a, light: 0xfaf1e2, dark: 0x5a3c2a, marks: 0.85, base: 0x9a7a5c, ticking: 0.02, shine: 1.7, glow: 0.9, frost: 0,
  },
  lamb: {
    length: 0.62, vary: 0.2, lie: 0.4, under: 0.35, underLength: 0.7, width: 0.0006, clump: 0.9, curl: 0.26, turns: 1.25, frizz: 0.08, droop: 0.05, soft: 0.5,
    main: 0xe6d6ba, light: 0xf6ecdc, dark: 0x3a302c, marks: 0.8, base: 0xb2986f, ticking: 0, shine: 0.55, glow: 1.1, frost: 0,
  },
  velvet: {
    length: 0.24, vary: 0.12, lie: 0.62, under: 0.1, underLength: 0.8, width: 0.0006, clump: 0.05, curl: 0, turns: 0, frizz: 0.1, droop: 0, soft: 0.35,
    main: 0x3b5fae, light: 0x8fb0e6, dark: 0x18224a, marks: 0.75, base: 0x24386e, ticking: 0, shine: 0.3, glow: 1.25, frost: 0,
  },
  winter: {
    length: 1.28, vary: 0.4, lie: 0.86, under: 0.6, underLength: 0.7, width: 0.00048, clump: 0.5, curl: 0.02, turns: 0.8, frizz: 0.32, droop: 0.05, soft: 0.8,
    main: 0xeef2f6, light: 0xffffff, dark: 0x8f98a6, marks: 0.6, base: 0xd6dce6, ticking: 0.04, shine: 0.9, glow: 1.15, frost: 0.75,
  },
} as const satisfies Record<string, FurLook>;
export type FurLookName = keyof typeof FUR_LOOKS;

/** The same with every colour as a `Color`, so that looks can be mixed. */
export type ReadyLook = { [K in keyof FurLook]: ColorRepresentation extends FurLook[K] ? Color : number };
const COLORS = ['main', 'light', 'dark', 'base'] as const;

export function readyLook(look: FurLook): ReadyLook {
  for (const [k, v] of Object.entries(look)) if (typeof v === 'number' && !Number.isFinite(v)) throw RangeError(`${k}: not a number`);
  if (!(look.length > 0) || !(look.width > 0)) throw RangeError('length and width: above 0');
  return { ...look, main: new Color(look.main), light: new Color(look.light), dark: new Color(look.dark), base: new Color(look.base) } as ReadyLook;
}

/** `out` becomes `a` for t = 0 and `b` for t = 1. Makes nothing. */
export function mixLooks(a: ReadyLook, b: ReadyLook, t: number, out: ReadyLook): ReadyLook {
  for (const k in out) {
    const key = k as keyof ReadyLook, x = a[key], y = b[key];
    if (typeof x === 'number') (out[key] as number) = x * (1 - t) + (y as number) * t;
  }
  for (const k of COLORS) out[k].copy(a[k]).lerp(b[k], t);
  return out;
}

export interface FurLimits {
  /** Strands, and pieces along each. */
  strands: number;
  segments: number;
  /** Strands of undercoat besides, of three pieces and hardly curled: they make a coat dense for little. */
  under: number;
  /** Layers of shells under them, 0 for none. */
  shells: number;
  /** Strands that throw a shadow. */
  shadow: number;
  /** Drops of water. */
  drops: number;
}

/**
 * What a tier can carry. Phones draw layers for the depth of the coat and strands for its edge; from `high` on, every hair
 * is a strand.
 */
export function furLimitsFor(tier: QualityTier): FurLimits {
  const [strands, segments, under, shells, shadow, drops] = { phone: [8500, 5, 0, 11, 0, 260], low: [8500, 5, 0, 11, 0, 260], medium: [22_000, 6, 0, 12, 5000, 700], high: [58_000, 6, 100_000, 0, 12_000, 1600], ultra: [104_000, 7, 220_000, 0, 20_000, 2600] }[tier];
  return { strands, segments, under, shells, shadow, drops };
}

/** How much of the coat is strands, layers and plain skin, 0 to 1 each. */
export interface FurDetail {
  strands: number;
  shells: number;
  skin: number;
}

/**
 * How much of the strands to draw when the coat is `distance` away: 1 up to `near`, then fewer and wider (their number
 * falls with the square of the distance, as their size on the screen does), until the layers and at last the skin alone
 * are left. `shells` and `skin` say how far those have taken over.
 */
export function furDetail(distance: number, near: number, out: FurDetail = { strands: 1, shells: 0, skin: 0 }): FurDetail {
  const d = Math.max(0, distance) / near;
  out.strands = d <= 1 ? 1 : Math.min(1, 1 / (d * d)) * (1 - between(4.5, 8, d));
  out.shells = between(2.5, 4.5, d) * (1 - between(10, 14, d));
  out.skin = between(8, 13, d);
  return out;
}
const between = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
