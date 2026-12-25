/**
 * What the radar and the town map mark, and how: a letter and a shape for each kind of place, and a colour from the
 * design tokens on top. The letters are the ones How to play lists, so a marker reads without its colour.
 */
import { RADAR_LEGEND } from './types';

export type MarkerKind = 'spray' | 'police' | 'hospital' | 'fire' | 'phone' | 'package' | 'race' | 'frenzy' | 'trouble' | 'road' | 'boat';

export interface MarkerStyle {
  glyph: string;
  shape: 'dot' | 'square' | 'diamond';
  /** A token of tokens.css. */
  token: string;
  label: string;
}

const legend = (glyph: string): string => RADAR_LEGEND.find(([g]) => g === glyph)?.[1] ?? '';

export const MARKERS: Readonly<Record<MarkerKind, MarkerStyle>> = {
  phone: { glyph: 'M', shape: 'square', token: '--yellow', label: legend('M') },
  race: { glyph: 'R', shape: 'square', token: '--ink', label: legend('R') },
  frenzy: { glyph: '!', shape: 'diamond', token: '--violet', label: legend('!') },
  package: { glyph: '?', shape: 'diamond', token: '--amber', label: 'Hidden package' },
  spray: { glyph: 'S', shape: 'square', token: '--green', label: legend('S') },
  hospital: { glyph: '+', shape: 'square', token: '--ink', label: legend('+') },
  police: { glyph: '★', shape: 'square', token: '--blue', label: legend('★') },
  fire: { glyph: 'F', shape: 'square', token: '--red', label: 'Fire station' },
  trouble: { glyph: '!', shape: 'dot', token: '--red', label: 'Something is happening' },
  road: { glyph: '→', shape: 'square', token: '--ink', label: 'Road out of town' },
  boat: { glyph: 'B', shape: 'dot', token: '--green', label: 'A boat to take' },
};

export interface Marker {
  kind: MarkerKind;
  x: number;
  z: number;
  /** Its own name, where it has one. */
  name?: string;
}

/** The tokens' values now (they change with the marker colours setting). */
export function tokenColours(root: Element = document.documentElement): (token: string) => string {
  const style = getComputedStyle(root);
  const seen = new Map<string, string>();
  return (token) => {
    let v = seen.get(token);
    if (v === undefined) seen.set(token, (v = style.getPropertyValue(token).trim() || '#f3efe4'));
    return v;
  };
}

/** Draw a marker's shape and letter, `r` px from its middle to its edge. */
export function drawMarker(ctx: CanvasRenderingContext2D, style: MarkerStyle, colour: string, x: number, y: number, r: number): void {
  const path = (s: number): void => {
    ctx.beginPath();
    if (style.shape === 'square') ctx.roundRect(x - s, y - s, s * 2, s * 2, s * 0.25);
    else if (style.shape === 'diamond') {
      ctx.moveTo(x, y - s * 1.3);
      ctx.lineTo(x + s * 1.3, y);
      ctx.lineTo(x, y + s * 1.3);
      ctx.lineTo(x - s * 1.3, y);
      ctx.closePath();
    } else ctx.arc(x, y, s, 0, Math.PI * 2);
  };
  path(r + 2);
  ctx.fillStyle = '#090c0e';
  ctx.fill();
  path(r);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.fillStyle = '#14110a';
  ctx.font = `800 ${r * 1.75}px 'Barlow Condensed', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.glyph, x, y + r * 0.1);
}
