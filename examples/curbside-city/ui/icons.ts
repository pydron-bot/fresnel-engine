/**
 * `examples/curbside-city/ui/icons.ts` — Inline SVG icons for Curbside's front-door UI
 * (1:1 with original Curbside `src/ui/icons.ts`).
 */
const svg = (body: string, extra = '') =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"${extra}>${body}</svg>`;

export const FRONT_DOOR_ICONS = {
  play: svg('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" fill="currentColor"/>'),
  gear: svg(
    '<path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M10.4 3h3.2l.5 2.4 1.7.9 2.3-.9 1.6 2.8-1.8 1.6v2.4l1.8 1.6-1.6 2.8-2.3-.9-1.7.9-.5 2.4h-3.2l-.5-2.4-1.7-.9-2.3.9-1.6-2.8 1.8-1.6v-2.4L4.3 8.2l1.6-2.8 2.3.9 1.7-.9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  ),
  help: svg(
    '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9v.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.2" fill="currentColor"/>',
  ),
  person: svg(
    '<circle cx="12" cy="7.5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 20.5c.6-4.2 3.3-6.8 7-6.8s6.4 2.6 7 6.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  ),
  restart: svg(
    '<path d="M5 12a7 7 0 1 0 2.1-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M6.2 3.2l.9 3.8 3.8-.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  exit: svg(
    '<path d="M14 4h4.5a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  close: svg('<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  phone: svg(
    '<rect x="7" y="2.5" width="10" height="19" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10.5 5h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  ),
  share: svg(
    '<path d="M8.5 9H6.8A1.3 1.3 0 0 0 5.5 10.3v8.4A1.3 1.3 0 0 0 6.8 20h10.4a1.3 1.3 0 0 0 1.3-1.3v-8.4A1.3 1.3 0 0 0 17.2 9h-1.7M12 14V3.5M8.5 6.8 12 3.3l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  plusSquare: svg(
    '<rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  ),
  map: svg(
    '<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 4.5v13M15 6.5v13" stroke="currentColor" stroke-width="1.6"/>',
  ),
  eye: svg(
    '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/>',
  ),
  sun: svg(
    '<circle cx="12" cy="12" r="4.2" fill="currentColor"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  ),
  peak: svg(
    '<path d="M2.5 19.5 9 8l3.6 6.2L15.5 10l6 9.5z" fill="currentColor" opacity=".22"/>' +
      '<path d="M2.5 19.5 9 8l3.6 6.2L15.5 10l6 9.5zM7 11.5l2 1.3 2-1.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>',
  ),
  wrench: svg(
    '<path d="M14.6 3.4a5 5 0 0 0-5.3 6.6l-6 6a2 2 0 0 0 2.8 2.8l6-6a5 5 0 0 0 6.6-5.3l-3 3-2.8-.4-.4-2.8z" fill="currentColor"/>',
  ),
  bug: svg(
    '<ellipse cx="12" cy="14" rx="5" ry="6.2" fill="currentColor"/><circle cx="12" cy="6.6" r="2.6" fill="currentColor"/><path d="M7 11H3.5M7 15H3M7.6 18.8 4.5 21M17 11h3.5M17 15h4M16.4 18.8l3.1 2.2M10.3 4.6 8.6 2.6M13.7 4.6l1.7-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  ),
  globe: svg(
    '<g fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></g>',
  ),
  bag: svg('<path d="M4 8h16l-1.2 13H5.200Z" fill="currentColor"/><path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3" fill="none" stroke="currentColor" stroke-width="2"/>'),
  medal: svg('<path d="M6 2h5l1.5 5L14 2h4l-3.5 8h-5Z" fill="currentColor"/><circle cx="12" cy="15.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m12 12 1 2.3 2.5.2-1.9 1.6.6 2.4-2.2-1.3-2.2 1.3.6-2.4-1.9-1.6 2.5-.2Z" fill="currentColor"/>'),
  book: svg('<path d="M3 5c3.5-1 6-.5 8.2 1.200V20C9 18.3 6.5 17.8 3 18.800Zm18 0c-3.5-1-6-.5-8.2 1.200V20c2.2-1.7 4.7-2.2 8.2-1.200Z" fill="currentColor"/>'),
  moon: svg('<path d="M20.5 14.500A9 9 0 0 1 9.5 3.500a9 9 0 1 0 11 11Z" fill="currentColor"/>'),
  flame: svg('<path d="M12.5 2c.5 4 5.5 6.5 5.5 12a6 6 0 0 1-12 0c0-2.5 1.2-4.2 2.5-5.5.2 1.8.8 2.7 1.8 3.200C10 8 10.5 4.5 12.5 2Z" fill="currentColor"/>'),
  car: svg('<path d="M5 11 7 5.500h10L19 11l2 1.500V18h-2.500v2h-3v-2h-7v2h-3v-2H3v-5.500Z" fill="currentColor"/><path d="M8.5 7.500h7l1.2 3.500H7.300Z" fill="#14110a"/>'),
} as const;

export type FrontDoorIconName = keyof typeof FRONT_DOOR_ICONS;
