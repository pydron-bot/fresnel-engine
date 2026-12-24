# Interfaces in Fresnel Studio

Open a project in the [workspace](studio-shell.md). Choose **＋** beside the document picker, then **HUD & menu** for the rally example or **Blank interface** to start from scratch. The project keeps both screens in one `UI/*.hud.json` file. Edits, undo and redo use the same history as the rest of the game.

## Build and check a layout

1. Switch between **HUD** and **Menu** above the preview. Add text, a meter or a button with **＋** in the hierarchy. On a phone, open **Tree** for the hierarchy and **Inspect** for the properties.
2. Choose the nearest horizontal and vertical anchors. Right and bottom anchors usually take negative offsets. Drag the widget or enter X and Y in CSS pixels. With the widget focused, arrow keys nudge one pixel and Shift moves ten. **Earlier** and **Later** change both draw and tab order.
3. Switch between portrait (393 × 700), landscape (700 × 393) and tablet (1024 × 768). **Safe** reserves space for the camera and home indicator. The dashed line marks the usable rectangle. **Customize portrait** copies the shared position and size for portrait only. Reset it to follow the shared layout again. In games, a shorter side of at least 600 CSS pixels selects the tablet layout.
4. Write a descriptive label. Add a language using a code such as `fr` or `pt-BR`. The language picker previews one locale. **Longest** measures the translated text after substitution in the runtime font and shows the widest translation of each widget. Check wrapping and truncation by eye. The label also supplies the accessible name.
5. Choose **Fade**, **Slide** or **None** for transitions. Play honors the device’s reduced-motion preference. Check every screen and orientation. The footer and inspector identify controls under 44 × 44 pixels, overlapping buttons and elements outside the safe rectangle. Choose a warning to select the affected widget.
6. **Play** uses the available viewport at actual size. The fitted device view is for editing. Open settings by touch or press Enter on the focused button. Use Tab, arrows or the controller’s D-pad or left stick to move, Enter, Space or the south button to activate, and Escape or the east button to return. **Stop** discards runtime changes.

## Bind a game

Give a text widget the label `Lap {value}` and the binding `lap`. Enter a **Preview value** to try it. Missing values show a dash. A meter reads a number from zero to its **Maximum**. Buttons can open settings, return to the HUD, toggle a boolean or send an action identified by the stable widget ID. Preview values belong to the editing session. The game owns the live values and saves its own preferences.

To test the example in 3D, create a **Test track**, choose **Clear selection**, pick the **Play interface** in the inspector and press **Play**. **Test turn** drives the car. The workspace supplies `speed` in km/h, `pace` as a percentage of top speed, rounded `x` and `z`, and elapsed `seconds`. Settings pause the simulation. The music switch controls an assigned score. Other actions are logged for the game to implement. The same picker works in tiled worlds.

## Open an interface project in another tool

The workspace enables the optional `hudKind` extension in Home, project files and the shell. For a standalone project store use `new ProjectStore(backend, { kinds: new ProjectKinds().with(hudKind) })` from `fresnel-engine/experimental`. Pass the same `kinds` to `readProjectArchive` or `readProjectFolder`. Include any game-specific extensions the project also needs. The base v1 registry is unchanged.

## Use the runtime without Studio

Export the project and serve the interface file alongside the game. Position an empty overlay over the canvas with `position: absolute; inset: 0; pointer-events: none` inside a positioned container. Use `viewport-fit=cover` in the viewport meta tag for full-screen devices. The runtime observes the overlay and uses CSS safe-area insets. Pass an explicit `frame` only for a fixed simulation.

```ts
import { mountHud, validateHud } from 'fresnel-engine/experimental';

export async function raceDisplay(host: HTMLElement, setMusic: (enabled: boolean) => void) {
  const response = await fetch('./UI/Rally%20HUD.hud.json');
  if (!response.ok) throw Error('Could not read the interface.');
  const document: unknown = await response.json();
  validateHud(document);
  const display = mountHud(host, document, {
    state: { music: true, speed: 0, pace: 0 },
    onAction(button, state) {
      if (button.binding === 'music') setMusic(Boolean(state.music));
    },
  });
  display.focus();
  return display;
}
```

Call `display.update({ speed: 85, pace: 42 }, 'es')` to update values and language together. Pass `onPage` to suspend gameplay while the menu is open. For a game with its own controller routing, set `gamepad: false` and feed commands to `display.navigate('down')` and `display.navigate('confirm')`. Dispose the observer, input bindings and DOM with `display.dispose()` when leaving the game.

Run `npm test -- tests/hudLayout.test.ts` and `npm run test:studio-ui`. The browser check uses actual touch events in Chromium and a simulated gamepad. Set `ROADMAP_SHOTS` to save screenshots.
