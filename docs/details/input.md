# Input and touch · integration notes

[Current guide](../guides/input.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 3.5 Input: `ActionInput`, `VirtualController`, `InputManager`, `TouchControls`

`InputManager` tracks keys by **physical code** (`KeyboardEvent.code`), so WASD keeps working on AZERTY and Dvorak
layouts, and a key released while Shift is held is still released. `isDown` and `consumeEdge` accept a code
(`'KeyW'`, `'Space'`, `'ShiftLeft'`) or a legacy name (`'w'`, `' '`, `'shift'`, `'arrowup'`); legacy names map to
the US-layout codes. It also handles:

- **Mouse buttons**, including chorded presses that arrive as `pointermove`.
- **Interruptions.** Window blur and tab hide release every key and button (`releaseAll()`). `pointercancel` and
  lost pointer capture end a mouse drag.
- **Gamepad.** The sticks use a radial deadzone, and right-stick look is scaled by `dt`.

```ts
const input = new InputManager();
input.attach(canvas);
const snap = input.poll(dt); // dt scales gamepad look
if (input.consumeEdge('KeyR')) console.info('reload'); // physical key code…
if (input.isDown('shift')) console.info('sprint'); // …or a legacy name ('shift' = ShiftLeft | ShiftRight)

const touch = new TouchControls(
  [
    { id: 'fire', label: 'Fire', hold: true, accent: true },
    { id: 'jump', label: 'Jump', hold: true },
    { id: 'cam', label: 'Cam', onPress: toggleCamera },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 20 },
);
const moveX = THREE.MathUtils.clamp(snap.moveX + touch.state.moveX, -1, 1);
const firing = !!touch.state.holds.fire;
```

`poll()` returns the following and then resets the look and zoom deltas, so call it once per frame:

- `moveX`, `moveY`, `lookX`, `lookY`, `zoomDelta`.
- `jump`, `boost`, `handbrake`, `ads`.
- The edge flags `interactPressed` (E), `ragdollPressed` (F), `gustPressed` (G) and `cameraTogglePressed` (V).

`requestPointerLock()` and `exitPointerLock()` are for first-person games. A `TouchActionDef` with `aimStick: true`
turns that button into a twin-stick aim pad (`state.aimX`, `state.aimY`, `state.aimActive`).

#### The virtual-controller system (`src/input`)

`InputManager` and `TouchControls` stay for simple games. For a full phone-and-pad control scheme the engine ships
Original Curbside's control system, generalised (the Curbside demo uses it: `examples/curbside-city/controls/`):

- **`ActionInput<Hold, Press>`** — the per-device action layer. A game declares its held actions, its press actions
  and the default bindings (`ActionBindings`: keyboard codes, mouse buttons and wheel, `PAD.*` gamepad buttons, each
  optionally only in a *context* such as `'foot'` / `'car'`). Every device writes its own `ControlSource`
  (`keyboard`, `mouse`, `touch`, `gamepad`); reads merge them: `readVehicle(car, dt)` (strongest steer / throttle,
  any handbrake; the touch stick as point-to-steer when `steering === 'point'`), `readMove()` (the most-deflected
  vector, any sprint), `readAim()` (touch aim stick, right stick, or the mouse — whose `mouse.aimX/aimY` the game
  writes with `aimToward` / `groundUnderCursor`), `isHeld(h)`. Presses are counters consumed once (`consume`,
  `consumeOnce`); auto-repeat never counts. `lastDevice` follows the device in use (a drifting stick doesn't steal
  it); `consumeNav()` gives menu commands (`NavCommand`) from keys and the D-pad / left stick with hold-to-repeat. `resetAll()`
  (blur, pause, resume) forgets everything held and runs reset hooks; keys still held must be pressed afresh.
  `setContext()` + `resetContextActions()` on a foot ↔ car switch drop pending presses and make held action keys and
  buttons need a fresh press (Space as handbrake must not become gunfire).
- **`VirtualController`** — the touch layer over the canvas, written into `input.touch`: a floating move stick under
  the thumb (walk with continuous walk → run via `footScale`, or drive: classic steer with expo plus the shaped
  direction for point-to-steer), an aim stick (twin-stick fire past `fireAt`, tap to fire, with a throwable
  `setAimMode(armed, true)` the release throws once), a pedal pad (one element tracking every finger: slide
  GAS ↔ BRAKE, the GAS + HAND band presses both), buttons (`press` counters, `hold`s, optional `dragAim`), modes,
  left-handed mirroring (`setLeftHanded`, mirrored to `body[data-hand]` for the HUD), safe-area insets, pointer
  capture with `pointercancel` / `lostpointercapture`, and haptics. `reset()` releases everything; a thumb still down
  takes its stick back when it moves. A finger whose release never reaches the page (a system gesture, an alert) is
  noticed at the next touch anywhere, by the browser's own list of fingers, and lets go of what it held; one that
  only rests keeps its control. A stick comes up under the thumb and at rest
  (within 0.6 of its radius of the screen's edge it is held in, so there is room to push that way). Over the controller's buttons, and over your own where `avoid: () => document.querySelectorAll('…')` names
  them, it has the class `over` and is drawn fainter. The pedals are read out to the glass beside and below them,
  up to 72 px past the pad, if your skin lets those touches reach it (as the default skin does: a `::before` with a
  negative `inset`). The layout and look are CSS
  (`installControllerSkin(css)`); the engine's `DEFAULT_CONTROLLER_SKIN` is neutral (six `vc-slot-*` button spots), a game ships its own. The layer covers the whole
  screen at `z-index: 10`: put your own buttons above it, and where a drag should still reach the canvas (a free
  camera), add `.touch-layer { pointer-events: none } .stick-zone, .pedal-pad { pointer-events: auto }`.
- **Pure helpers** (unit-testable, the same numbers as Curbside): `shapeStick`, `shapeAxis`, `followThumb`,
  `clampToRect`, `footScale`; `directionalControls` (point-to-steer over the arcade `VehicleState`: lifts for sharp
  turns, brakes into corners, three-point turns, backs off a wall); `pedalsAt`, `chordBetween`; `aimToward`,
  `approachAngle`, `groundUnderCursor`.
- **`TuningRegistry`** — named values with defaults, ranges and steps, clamped and snapped, persisted under a
  game-chosen key (only the changed ones), applied only while `setEnabled(true)` (a debug overlay), with `changed()` /
  `summary()` to report the numbers to bake in. `createTouchTuning(key)` builds one from `TOUCH_TUNING_SPECS` (stick
  and aim radius, deadzones, steer gain / expo, pedal reach and size); `createTuningPanel()` is a −/+ sheet for it.
- `Haptics` (gamepad rumble, Android vibrate, the iOS 18 switch tick from inside a touch), `blockBrowserGestures`
  (pinch, double-tap zoom, callouts), `safeInsets`, `padLines` (gamepad readout).
- **Fast taps don't zoom.** A phone takes the second of two quick taps for "zoom in here", also on a button.
  `InputManager.attach` stops that for the whole page; a page without one calls `stopQuickTapZoom()`. Scrolling and
  pinching stay as they are, and every tap still brings its `click`. (`blockBrowserGestures` also takes the pinch away.)
- **Buttons under a second thumb.** A browser sends `click` only for a lone finger. Bind HUD buttons with `onTap`, or
  call `delegateTaps(root)` once for a page that already uses `click`. Both time a tap by the browser's own stamps
  (`eventTime`), so a slow frame doesn't turn it into a long press.
- **What counts as a press.** A `<button>` bound with either fires when the finger lifts on or near it, however the thumb
  rolled and however long it stayed, as a phone's own buttons do. In a list that scrolls, a push up or down is a scroll.
  Anything else (a map's canvas) takes only a short, still tap. For a button on the driving display pass
  `onTap(el, fn, { hud: true, press: () => haptics.touch(true) })`: it answers 12 px beside itself (`--tap-reach`, or
  `--tap-top` … `--tap-left`, in CSS), the nearer of two wins, the phone's own gestures are kept off it, a short press
  the phone takes away still counts, and a finger that lands beside it and rolls on to it presses it. A thumb that goes
  down beside it and pushes away, or is still there after 600 ms, gets the stick. An element with `overflow: hidden`
  clips what it answers beside itself. `press` runs as the finger goes down. Every pressed control has the class
  `tap-pressed`, at once and for at least 120 ms: style that rather than `:active`, which iOS may not show.
  `tapCounts()` has each control's presses, and those that did nothing by why.

```ts
type Hold = 'fire' | 'handbrake' | 'sprint' | 'boost';
type Press = 'shoot' | 'use' | 'pause';
const input = new ActionInput<Hold, Press>(
  {
    holds: ['fire', 'handbrake', 'sprint', 'boost'],
    presses: ['shoot', 'use', 'pause'],
    keyboard: {
      up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
      bindings: [
        { codes: ['Space'], hold: 'handbrake' },
        { codes: ['Space'], hold: 'fire', press: 'shoot', context: 'foot' }, // Space fires only on foot
        { codes: ['ShiftLeft', 'ShiftRight'], hold: ['sprint', 'boost'] },
        { codes: ['KeyE'], press: 'use' },
        { codes: ['Escape'], press: 'pause' },
      ],
      contextResetKeys: ['Space'],
    },
    mouse: { primary: { press: 'shoot', hold: 'fire' } },
    gamepad: { buttons: [{ button: PAD.A, hold: ['handbrake', 'sprint'], nav: 'confirm' }, { button: PAD.X, hold: 'fire', press: 'shoot' }] },
    vehicle: { handbrake: 'handbrake', boost: 'boost' },
    move: { sprint: 'sprint' },
  },
  window,
  { tuning: tune.values, context: 'foot' }, // tune = createTouchTuning('mygame.tune', localStorage)
);
const pad = new VirtualController<Hold, Press>({
  root: document.body, out: input.touch, tuning: tune, modes: ['foot', 'car'],
  stick: { roles: { foot: 'walk', car: 'drive' }, walk: { walkSpeed: 2.4, runSpeed: 6, sprint: 'sprint' } },
  aim: { modes: ['foot'], tapPress: 'shoot' },
  pedals: { modes: ['car'], hand: 'handbrake', gas: { label: 'GAS', icon: '' }, brake: { label: 'BRAKE', icon: '' }, handPedal: { label: 'HAND', icon: '' } },
  buttons: [{ id: 'fire', className: 'vc-slot-1', html: '<b>FIRE</b>', modes: ['foot'], press: 'shoot', hold: 'fire' }],
});
input.addResetHook(() => pad.reset());
// Per frame / step: input.pollGamepad(); input.readVehicle(car, dt); input.readMove(); input.readAim(); input.consume('use')
```

The full sample is `virtualControllerSample` in `examples/_docs/guideSamples.ts`. Curbside's own bindings
(`CURBSIDE_BINDINGS`, `CurbsideInput` with the original's `consumePunch` / `consumeCycle` / … API) and pad
(`mountCurbsidePad`) are in `examples/curbside-city/controls/`; `tests/controls*.test.ts` are the original's tests.

### 13.7 Input Layer: Steer Shaping, Handling Tuning, 1P and Chase Look (`core` + `kit:vehicles`)

- **Input (`core`, `src/input/`):** `ActionInput` binds physical key codes to held/pressed actions; `VirtualController`
  and `TouchControls` provide floating sticks, steer shaping, pedal zones, and haptics on touch devices.
- **Handling tuning (`kit:vehicles`, `src/physics/handlingTuning.ts`):** `tuneSpec(baseSpec, tuning)` applies live
  `HandlingTuning` sliders (grip, etc.) without mutating base vehicle specs.
- **Camera (`core`, `src/core/camera.ts`):** `GameCameraRig` supports `chase` (vehicle-scaled framing), `thirdPerson`,
  `firstPerson` (eye-locked to interpolated render pose with cockpit offset), and `orbit` views. Compiled snippet:
  [`tests/docs/humanoidAndInput.ts`](../../tests/docs/humanoidAndInput.ts).
