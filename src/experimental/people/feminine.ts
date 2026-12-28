/**
 * From masculine over neutral to feminine: what `BodyBuild.feminine` moves, and people of their own from a number.
 *
 * Height, bone lengths and girths come from the 2012 Anthropometric Survey of U.S. Army Personnel (ANSUR II: Gordon et al.
 * 2014, NATICK/TR-15/007), the means of 1986 women and 4082 men, each as a share of the height. `scripts/mhr/women.ts`
 * works the 20 body numbers out from those. The head's are chosen by eye.
 */
import type { FaceLook } from '../../assets/livelyFaces';
import type { BodyBuild } from './measuredPerson';

/** Mean height and its standard deviation, meters. */
const WOMEN = [1.6285, 0.0642] as const, MEN = [1.7562, 0.0686] as const, RIG = 1.725;

/** Height of somebody of whom only this is known. */
export function usualHeight(feminine = 0): number {
  return RIG + ((feminine > 0 ? WOMEN[0] : MEN[0]) - RIG) * Math.min(1, Math.abs(feminine));
}

/** Of the shape's 45 numbers, those of a woman as average as can be (`feminine` 1). A man's are the same below 0. */
const BODY = [-0.39, 1.01, 0.39, -0.31, -0.24, 0.12, 0.71, -0.71, -0.2, 0.46, 0.35, -0.09, -0.26, -0.19, -0.2, -0.02, 0.26, 0.18, 0.19, 0.1];
/** The face: narrow, a small jaw, a smooth forehead, a small nose. The rig's average looks like a man, so men need less. */
const HEAD: readonly (readonly [number, number, number])[] = [[20, -1.6, 0.5], [21, -1.5, 0.5], [24, 1.1, -0.3], [28, -1.1, 0.3]];

export function feminineShape(feminine: number, shape: Float64Array): void {
  BODY.forEach((v, i) => { shape[i] += v * feminine; });
  for (const [i, woman, man] of HEAD) shape[i] += feminine > 0 ? woman * feminine : -man * feminine;
}

/** Centimeters longer or wider at `feminine` 1, at the height the person has. */
export const FEMININE_BONES = { shoulders: -0.5, hips: 0.45, lowerArms: -0.37, neck: 0.3, spine: -0.3 } as const;
/** How much thinner the neck is, over what the shapes do. */
export const FEMININE_NECK = 0.08;

/** Chance, always the same for the same number. */
function dice(seed: number): { even(): number; bell(): number } {
  let s = Math.imul(seed | 0, 0x9e3779b1) ^ 0x51f15e5d;
  const even = (): number => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  even();
  // Between -2 and 2: nobody is one in a thousand.
  const bell = (): number => { for (;;) { const v = Math.sqrt(-2 * Math.log(1 - even())) * Math.cos(2 * Math.PI * even()); if (Math.abs(v) < 2) return v; } };
  return { even, bell };
}

/** Somebody nobody described: any height, weight and build, and a face of their own. The same number is always the same person. */
export function someBody(seed: number, feminine?: number): BodyBuild {
  const d = dice(seed), f = feminine ?? (d.even() < 0.5 ? -1 : 1) * (0.7 + 0.4 * d.even()), [, spread] = f > 0 ? WOMEN : MEN, shape: Record<number, number> = {};
  const build = { feminine: f, height: usualHeight(f) + spread * d.bell(), weight: 0.95 * d.bell(), pear: 0.6 * d.bell(), muscle: 0.6 * d.bell(), legs: 0.7 * d.bell() };
  // The strongest of the head's numbers keep near what tells a woman from a man.
  for (let i = 20; i < 40; i++) shape[i] = d.bell() * (i === 20 || i === 21 ? 0.45 : 0.75);
  return { ...build, shape };
}

/** The face that goes with a build: brows, lips and lashes. Give it to a `LivelyFace` over what `someFace` says. */
export function feminineLook(feminine = 0, look: Partial<FaceLook> = {}): Partial<FaceLook> {
  const f = Math.max(-1, Math.min(1, feminine)), w = Math.max(0, f), up = (v: number | undefined, to: number): number => (v ?? 0) + (Math.max(v ?? 0, to) - (v ?? 0)) * w;
  return { ...look, brows: (look.brows ?? 1) * (1 - 0.34 * f + 0.05 * f * f), lips: up(look.lips, 0.55 + 0.45 * (look.lips ?? 0.4)), lipColour: up(look.lipColour, 0.62), lids: look.lids ?? 0.2, lashes: up(look.lashes, 1), soft: up(look.soft, 0.75), jaw: (look.jaw ?? 0) * (1 - w), nose: (look.nose ?? 0) * (1 - 0.6 * w), old: (look.old ?? 0) * (1 - 0.35 * w) };
}
