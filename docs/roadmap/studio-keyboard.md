# Using Studio by keyboard

From **Studio home**, Tab to **New project**, press Enter, type the name and choose **Start editing**. Select **New** for the list of scene templates and designers. On a narrow screen, Tab to the bottom bar to open Tree, Inspect, Assets or Console. Escape closes the drawer. To leave a native select, close its list first.

| What you want to do | Keys |
| --- | --- |
| Move between controls | Tab and Shift + Tab. Enter activates a button. Space toggles a checkbox. |
| Jump over a long hierarchy | F6 and Shift + F6 cycle through workspace regions. Browsers can reserve F6 for their own interface. Tab works independently. |
| Find a named object or kind | Ctrl or Command + F when focus is outside a text field. Tab into the results. |
| See a model from another side | Tab to the preview canvas. Use arrows to orbit and + or − to zoom. Hold Shift for small changes. In a scene, plain arrows move the selection by 0.25 m. Shift + arrows orbit even with a selection. F frames it. |
| Change the shape of a vehicle | Tab from its preview to Length, Height or Wheel radius. Use arrows, with Shift for fine steps. In Test drive, arrows steer and control speed. |
| Place a decal, plant a tree or add a patrol stop | Enable the relevant tool and focus the scene canvas. Arrows move a ring. Shift reduces the step. Press Enter for each placement. |
| Paint a wear mask | Open Material shelf → Layers. Add a layer, choose **Paint by hand** for its mask and Tab to the square. Arrows move the amber point. Space paints in the chosen mode, Backspace erases. Apply keeps the edits. |
| Move a logic block | Tab to its name. Use the arrows for 16 pixels or Shift + arrow for one pixel. Select the output and destination buttons to connect blocks. |
| Move a HUD item | Arrow keys move a focused widget by one pixel. Shift changes the step to ten. Enter selects it for the inspector. |
| Edit an arena | Choose the plan item and Move, Turn or Size. Tab to the plan and use arrows. With a placement tool active, pan with arrows and press Enter to place at the crosshair. |
| Edit a Curbside street | Tab to the map, pan with arrows and zoom with + or −. Enter taps the centre. In the road tool hold Space as you move to draw. |
| Inspect profiler frames | Focus the frame graph. Use Left, Right, Home and End. |

## Motion and magnification

When your system requests reduced motion, the animal, effect and motion previews begin paused and the tree opens without wind. Play or raise Wind when you want to see the motion. A paused preview can still be inspected. The editor honors the setting when you open a designer. It leaves the saved game alone.

The focus ring has both light and dark edges. At 200% browser zoom on a 1280 × 800 display, the available layout is 640 × 400. Studio uses the narrow drawer layout. The New sheet scrolls to the focused entry.

## Check the route

Run `npm run test:studio-keys` locally or add `-- --preview` after building the site. Set `ROADMAP_SHOTS` to save pictures. The route uses keyboard events for travel and edits, inspects visibility and control names, and checks focus after dialogs close. It uses Chromium with reduced motion. It does not replace a screen reader trial on the target platform.
