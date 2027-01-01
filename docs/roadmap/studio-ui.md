# Interfaces in Fresnel Studio

Open a project in the [workspace](studio-shell.md). Choose **＋** beside the document picker, then **HUD & menu** for the rally example or **Blank interface** to start from scratch. The project keeps all screens in one `UI/*.hud.json` file. Edits, undo and redo use the same history as the rest of the game.

## Make a chapter picker in ten minutes

[Design view](studio-proof/chapters-design.png) · [Phone preview](studio-proof/chapters-phone.png)

1. Start an empty project in Studio. Add **HUD & menu**. In the **Screen** picker choose **＋ New screen…**, accept **Chapters** and leave its Back button in place.
2. Add a **List** from the hierarchy. Give it a descriptive English label, such as "Choose a route". Put one place per line under **List rows**. Try Harbour, Pier lights, Bridge, Old town and Hillside. The label names the group for a screen reader. Each line is a separate button.
3. Choose **Number** for the list's text style, **Start** for alignment and enter `chapters` in **Binding**. Try changing **Preview rows**. Those values are local to the editor session. Clear the binding to use the saved rows alone.
4. Add a text widget. Set its text to "Choose a route", **Text style** to Title, width to 256 and Y to −112. Adjust it in landscape if it crosses the Back button. The four text styles are Body, Caption, Title and Number.
5. Return to Menu. Add a button labelled Chapters. Choose **Open screen** under **On press** and select **Chapters** under **Destination**. Set width to 134 and Y to −150. Check the warning list. If the phone preview is short, use **Customize landscape** and give the button a left anchor, X of 12 and Y of 0.
6. Switch to HUD and press **Play**. Open Settings, then Chapters. Tap a row or use arrows and Enter. Move below the visible rows with the D-pad. The list scrolls to reveal focus. Back returns to the Chapters button in Settings. Back again returns to the HUD.
7. To display the choice elsewhere, copy the list's label key ending in `.label` from the inspector into a text widget's Binding and use `Route {value}` for its text. A list selection updates this value even without a game callback.

### Drive a list from the game

```ts
import { mountHud, type HudDocument } from 'fresnel-engine/experimental';

export function showRoutes(host: HTMLElement, ui: HudDocument) {
  const overlay = mountHud(host, ui, {
    onPick(widget, index, label) {
      if (widget.binding === 'chapters') console.log('Route', index, label);
    },
  });
  overlay.update({ chapters: 'Harbour\nPier lights\nBridge', speed: 65 });
  return () => overlay.dispose();
}
```

An empty string clears the choices. Use one nonempty line per item, up to 128 lines. Bind a localized string from the game for translated rows. A selection writes the zero-based index and the displayed label into `<widget ID>.index` and `<widget ID>.label`, then calls `onPick` and `onAction`. These values record the last choice. They do not track reordering or load another scene automatically.

The HUD and Menu are always available. Up to 32 extra screens use IDs like `screen:Chapters`. Each new screen starts with an editable Back button. Remove links to a screen and delete its widgets to expose **Delete empty screen**. Older projects keep their original two screens. In Play, buttons and list frames grow to at least 44 × 44 CSS pixels and stay inside the safe rectangle wherever it can fit them. The designer shows the authored dimensions so you can correct warnings. Check overlaps after resizing. The runtime does not rearrange neighbouring widgets.

## Build and check a layout

1. Switch between **HUD** and **Menu** above the preview. Add text, a meter, a list or a button with **＋** in the hierarchy. On a phone, open **Tree** for the hierarchy and **Inspect** for the properties.
2. Choose the nearest horizontal and vertical anchors. Right and bottom anchors usually take negative offsets. Drag the widget or enter X and Y in CSS pixels. With the widget focused, arrow keys nudge one pixel and Shift moves ten. **Earlier** and **Later** change both draw and tab order.
3. Switch between portrait (393 × 700), landscape (700 × 393) and tablet (1024 × 768). **Safe** reserves space for the camera and home indicator. The dashed line marks the usable rectangle. **Customize portrait** copies the shared position and size for portrait only. Reset it to follow the shared layout again. In games, a shorter side of at least 600 CSS pixels selects the tablet layout.
4. Write a descriptive label. Add a language using a code such as `fr` or `pt-BR`. The language picker previews one locale. **Longest** measures the translated text after substitution in the runtime font and shows the widest translation of each widget. Check wrapping and truncation by eye. The label also supplies the accessible name.
5. Choose **Fade**, **Slide** or **None** for transitions. Play honors the device’s reduced-motion preference. Check every screen and orientation. The footer and inspector identify controls under 44 × 44 pixels, overlapping buttons and elements outside the safe rectangle. Choose a warning to select the affected widget.
6. **Play** uses the available viewport at actual size. The fitted device view is for editing. Open settings by touch or press Enter on the focused button. Use Tab, arrows or the controller’s D-pad or left stick to move, Enter, Space or the south button to activate, and Escape or the east button to return. **Stop** discards runtime changes.

## Bind a game

Give a text widget the label `Lap {value}` and the binding `lap`. Enter a **Preview value** to try it. Missing values show a dash. A meter reads a number from zero to its **Maximum**. Buttons can open a screen, return to the previous screen, toggle a boolean or send an action identified by the stable widget ID. Preview values belong to the editing session. The game owns the live values and saves its own preferences.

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

Run `npm test -- tests/hudLayout.test.ts tests/hudPages.test.ts` and `npm run test:studio-ui`. The browser check uses actual touch events in Chromium and a simulated gamepad. Set `ROADMAP_SHOTS` to save screenshots.
