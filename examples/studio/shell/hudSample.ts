import type { HudBox, HudWidget, HudDocument } from 'fresnel-engine/experimental';

export const previewState = { speed: 128, boost: 72, music: true, vibration: false };
export function widget(id: string, type: HudWidget['type'], page: HudWidget['page'], label: string): HudWidget {
  return {
    id,
    type,
    page,
    text: { en: label },
    box: { horizontal: 'center', vertical: 'center', x: 0, y: 0, width: 180, height: 52 },
    color: '#80eed3',
    animation: 'fade',
    ...(type === 'button' ? { action: 'emit' as const } : {}),
  };
}

export function rallyHud(): HudDocument {
  const center = (y: number): HudBox => ({ horizontal: 'center', vertical: 'center', x: 0, y, width: 252, height: 50 });
  const setting = (id: string, en: string, de: string, es: string, y: number): HudWidget => ({
    ...widget(id, 'button', 'menu', en),
    box: center(y),
    animation: 'slide',
    text: { en, de, es },
    action: 'toggle',
    binding: id,
  });
  return {
    version: 1,
    widgets: [
      {
        ...widget('boost', 'meter', 'hud', 'Boost'),
        box: { ...center(16), vertical: 'top', horizontal: 'left', x: 16, width: 158, height: 58 },
        text: { en: 'Boost  {value}%', de: 'Schub  {value}%', es: 'Turbo  {value}%' },
        binding: 'boost',
        max: 100,
      },
      {
        ...widget('settings', 'button', 'hud', 'Settings'),
        box: { ...center(16), vertical: 'top', horizontal: 'right', x: -16, width: 146 },
        text: { en: 'Settings', de: 'Einstellungen', es: 'Ajustes' },
        action: 'open',
      },
      {
        ...widget('speed', 'text', 'hud', '{value} km/h'),
        box: { ...center(-18), vertical: 'bottom', width: 148 },
        binding: 'speed',
        color: '#ffe29d',
        animation: 'slide',
      },
      {
        ...widget('title', 'text', 'menu', 'Settings'),
        box: center(-92),
        text: { en: 'Race settings', de: 'Renneinstellungen', es: 'Ajustes de carrera' },
      },
      setting('music', 'Music', 'Musik', 'Música', -30),
      setting('vibration', 'Vibration', 'Vibration', 'Vibración', 30),
      {
        ...widget('resume', 'button', 'menu', 'Resume'),
        box: center(94),
        text: { en: 'Resume', de: 'Weiterfahren', es: 'Continuar' },
        action: 'back',
        color: '#ffd192',
      },
    ],
  };
}
