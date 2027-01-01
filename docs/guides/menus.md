# Menus and settings

Pause Curbside, change a setting and return to the game. Try the same sequence from a keyboard. A control should belong to only one active panel.

## Stack the panels

```ts
import { MenuStack, PauseOverlayShell } from 'fresnel-engine';

const stack = new MenuStack();
const resume = () => { stack.pop(); };
const pause = new PauseOverlayShell(document.body, {
  title: 'Paused',
  buttons: [{ id: 'play', label: 'Resume', onActivate: resume }],
  onResume: resume,
});
stack.push(pause);
```

When opening the first panel, pause simulation and release held actions. Open settings above pause. Return to gameplay only after the final panel closes. In a shared game the local menu can suppress input while the server keeps running.

## Read a stored setting safely

```ts
import { SettingsStore } from 'fresnel-engine';

const settings = new SettingsStore({
  storageKey: 'trail-options',
  defaults: { volume: 0.6 },
  sanitize(raw, defaults) {
    const v = (raw as { volume?: unknown } | null)?.volume;
    return typeof v === 'number' && Number.isFinite(v)
      ? { volume: Math.max(0, Math.min(1, v)) }
      : defaults;
  },
});
settings.update({ volume: 0.4 });
```

Connect the value to the actual gain node as well as the label. Apply costly graphics choices together when the user finishes. Keep the panel open if a change fails. An audio slider alone cannot resume a suspended audio context.
