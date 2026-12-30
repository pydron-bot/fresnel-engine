# Put a score on the screen

Open Pine Sprint in Studio. Compare the time and score in a narrow portrait window and a shallow landscape one. The game should remain visible between the controls.

## Make one display

```ts
import { ScoreHudWidget } from 'fresnel-engine';

const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;right:16px;top:16px;pointer-events:none';
document.body.append(overlay);
const score = new ScoreHudWidget(overlay);
score.update(120, 350, 2, 'Gate cleared');
```

Pass current points, best points, the multiplier and an optional message. Keep the model in the simulation. A changed score updates this display. It should never be parsed back out of a label. Remove the overlay on leaving the game.

## Leave space for hands

Position the display inside the safe area. Move low-priority messages before making the type smaller. Test the longest translation, six digits and a message together. Set pointer events only on interactive elements.

Repeated layout reads and writes can cost a frame even with a cheap scene. Update on value changes. A DOM display will not appear in a capture of the canvas alone. For a visual layout saved in a project, see [HUD and menus](../roadmap/studio-ui.md).
