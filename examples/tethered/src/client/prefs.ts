// Dynamic Keybinds, Crosshair Customization & Colorblind Faction Palettes (Phase 6).
// Pure data + DOM CSS-var applier so InputState and Options always stay in sync.

export type BindAction =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'reload'
  | 'throw'
  | 'throwAlt'
  | 'ability'
  | 'use'
  | 'ping'
  | 'beacon'
  | 'quickChat'
  | 'tacticalMap';

export interface BindMeta {
  action: BindAction;
  label: string;
  defaultCode: string;
  group: 'move' | 'combat' | 'squad';
}

export const KEYBIND_DEFS: readonly BindMeta[] = [
  { action: 'forward', label: 'Move forward', defaultCode: 'KeyW', group: 'move' },
  { action: 'back', label: 'Move back', defaultCode: 'KeyS', group: 'move' },
  { action: 'left', label: 'Strafe left', defaultCode: 'KeyA', group: 'move' },
  { action: 'right', label: 'Strafe right', defaultCode: 'KeyD', group: 'move' },
  { action: 'jump', label: 'Jump / Vault / Climb', defaultCode: 'Space', group: 'move' },
  { action: 'crouch', label: 'Crouch / Slide / Descend', defaultCode: 'KeyC', group: 'move' },
  { action: 'reload', label: 'Reload / Repair beam', defaultCode: 'KeyR', group: 'combat' },
  { action: 'throw', label: 'Throw grenade (hold to cook)', defaultCode: 'KeyG', group: 'combat' },
  { action: 'throwAlt', label: 'Alt throw (roll / chaff / wire)', defaultCode: 'KeyB', group: 'combat' },
  { action: 'ability', label: 'Role ability / Deploy Bastion', defaultCode: 'KeyF', group: 'combat' },
  { action: 'use', label: 'Enter / exit vehicle', defaultCode: 'KeyE', group: 'combat' },
  { action: 'ping', label: 'Spot / contextual ping', defaultCode: 'KeyT', group: 'squad' },
  { action: 'beacon', label: 'Deploy squad beacon', defaultCode: 'KeyN', group: 'squad' },
  { action: 'quickChat', label: 'Quick-chat callouts (1-6)', defaultCode: 'KeyV', group: 'squad' },
  { action: 'tacticalMap', label: 'Tactical Map / Frontier', defaultCode: 'KeyM', group: 'squad' },
];

export type KeybindMap = Record<BindAction, string>;

export function defaultKeybinds(): KeybindMap {
  const out = {} as KeybindMap;
  for (const d of KEYBIND_DEFS) out[d.action] = d.defaultCode;
  return out;
}

/** Bind `code` to an action. An action that already had it takes this one's old key, so no key does two things. */
export function rebind(keys: KeybindMap, action: BindAction, code: string): KeybindMap {
  const out = { ...keys };
  for (const d of KEYBIND_DEFS) if (d.action !== action && out[d.action] === code) out[d.action] = keys[action];
  out[action] = code;
  return out;
}

export function sanitizeKeybinds(raw: unknown): KeybindMap {
  const out = defaultKeybinds();
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const d of KEYBIND_DEFS) {
    const v = src[d.action];
    if (typeof v === 'string' && /^[A-Za-z0-9]{1,20}$/.test(v)) out[d.action] = v;
  }
  return out;
}

export function prettyKey(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code === 'Space' ? 'SPACE' : code.toUpperCase();
}

export type CrosshairStyle = 'cross' | 'dot' | 'circle' | 'tshape';

export interface CrosshairPrefs {
  style: CrosshairStyle;
  size: number; // 6..22 px
  gap: number; // 2..10 px
  thickness: number; // 1..4 px
  color: string;
}

export const CROSSHAIR_COLORS = ['#e8f8ff', '#3ef2b0', '#ffab4e', '#ff5a6a', '#ffd666'] as const;

export const DEFAULT_CROSSHAIR: CrosshairPrefs = {
  style: 'cross',
  size: 10,
  gap: 4,
  thickness: 2,
  color: '#e8f8ff',
};

export function sanitizeCrosshair(raw: unknown): CrosshairPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CROSSHAIR };
  const s = raw as Partial<CrosshairPrefs>;
  const style: CrosshairStyle = s.style === 'dot' || s.style === 'circle' || s.style === 'tshape' ? s.style : 'cross';
  const clamp = (v: unknown, lo: number, hi: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fb;
  const color = typeof s.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : DEFAULT_CROSSHAIR.color;
  return {
    style,
    size: clamp(s.size, 6, 22, DEFAULT_CROSSHAIR.size),
    gap: clamp(s.gap, 2, 10, DEFAULT_CROSSHAIR.gap),
    thickness: clamp(s.thickness, 1, 4, DEFAULT_CROSSHAIR.thickness),
    color,
  };
}

export type PaletteId = 'default' | 'deuteranopia' | 'protanopia' | 'tritanopia';

export interface PaletteDef {
  id: PaletteId;
  name: string;
  union: string;
  company: string;
}

export const FACTION_PALETTES: readonly PaletteDef[] = [
  { id: 'default', name: 'Standard (Cyan / Orange)', union: '#4fc8ff', company: '#ff7a42' },
  { id: 'deuteranopia', name: 'Deuteranopia (Cobalt / Gold)', union: '#4da3ff', company: '#f5c242' },
  { id: 'protanopia', name: 'Protanopia (Sky / Yellow)', union: '#58b8ff', company: '#ffe04a' },
  { id: 'tritanopia', name: 'Tritanopia (Teal / Coral)', union: '#2ee6c5', company: '#ff5d6e' },
];

export function paletteById(id: string | undefined): PaletteDef {
  return FACTION_PALETTES.find((p) => p.id === id) ?? FACTION_PALETTES[0];
}

export function applyPaletteCss(id: PaletteId, root = document.documentElement): void {
  const pal = paletteById(id);
  root.style.setProperty('--union', pal.union);
  root.style.setProperty('--company', pal.company);
}

/** What the player's certificates change on screen (style.css): the visor's tint, the readouts' trim, the badge. */
export function applyCertCss(equipped: Partial<Record<string, string>>, root = document.documentElement): void {
  for (const slot of ['visor', 'trim', 'badge']) {
    const id = equipped[slot];
    if (id) root.dataset[slot] = id;
    else delete root.dataset[slot];
  }
}

export function applyCrosshairCss(ch: CrosshairPrefs, root = document.documentElement): void {
  root.style.setProperty('--ch-size', `${ch.size}px`);
  root.style.setProperty('--ch-gap', `${ch.gap}px`);
  root.style.setProperty('--ch-thick', `${ch.thickness}px`);
  root.style.setProperty('--ch-color', ch.color);
  root.dataset.crosshair = ch.style;
}
