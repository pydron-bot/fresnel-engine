# A second visit to Studio

[First visit](studio-first-hour.md) · [Work log](studio-status.md)

I used fresh profiles at 360 × 740 with touch and 1280 × 820 with a mouse. The left column is the built site at dd365b7f. The right column shows the same route after the changes. Both use WebGL 2 under software Chromium. A physical keyboard on a touchscreen laptop may still be useful even when the touch hint appears.

### Lantern Trail

The clock stayed at zero for 1.4 seconds without input. Walking with W or holding ↑ started it. Separate rails and pickets leave the finish visible. A simulation test checks all eleven moving parts and the path through to the finish.

| Before | After |
| --- | --- |
| ![Lantern Trail on phone before](studio-proof/second-hour/before/phone-walk-play.png) | ![Lantern Trail on phone after](studio-proof/second-hour/after/phone-walk-play.png) |
| ![Lantern Trail on desktop before](studio-proof/second-hour/before/desktop-walk-play.png) | ![Lantern Trail on desktop after](studio-proof/second-hour/after/desktop-walk-play.png) |

### Pine Sprint

Read the driving controls above the pad. A coarse pointer gets touch instructions. A fine pointer gets the keys, including Space for the handbrake. Both inputs still work.

| Before | After |
| --- | --- |
| ![Pine Sprint on phone before](studio-proof/second-hour/before/phone-drive-play.png) | ![Pine Sprint on phone after](studio-proof/second-hour/after/phone-drive-play.png) |
| ![Pine Sprint on desktop before](studio-proof/second-hour/before/desktop-drive-play.png) | ![Pine Sprint on desktop after](studio-proof/second-hour/after/desktop-drive-play.png) |

### Model import

The windmill opens directly in the inspector. Place in scene is available without opening the file. For a batch this selects the last model. A duplicate uses the project’s existing asset ID. Reopening a project still loads only models needed by the active document.

| Before | After |
| --- | --- |
| ![Model import on phone before](studio-proof/second-hour/before/phone-imported.png) | ![Model import on phone after](studio-proof/second-hour/after/phone-imported.png) |
| ![Model import on desktop before](studio-proof/second-hour/before/desktop-imported.png) | ![Model import on desktop after](studio-proof/second-hour/after/desktop-imported.png) |

### Beacon Pass

Choose the text of the last reply. The saved route still uses the reply’s position. If several conversations end in the same position, the menu shows their texts together. Missing replies remain visible until repaired.

| Before | After |
| --- | --- |
| ![Beacon Pass on phone before](studio-proof/second-hour/before/phone-beacon.png) | ![Beacon Pass on phone after](studio-proof/second-hour/after/phone-beacon.png) |
| ![Beacon Pass on desktop before](studio-proof/second-hour/before/desktop-beacon.png) | ![Beacon Pass on desktop after](studio-proof/second-hour/after/desktop-beacon.png) |

### Preview

Back to story returns to Beacon Pass. A standalone preview still returns to the mission.

| Before | After |
| --- | --- |
| ![Preview on phone before](studio-proof/second-hour/before/phone-choice.png) | ![Preview on phone after](studio-proof/second-hour/after/phone-choice.png) |
| ![Preview on desktop before](studio-proof/second-hour/before/desktop-choice.png) | ![Preview on desktop after](studio-proof/second-hour/after/desktop-choice.png) |

### Open ground

Two gate posts and eight paint stripes have distinct names. Newly created projects get these names and the slatted gate. Opening an older project preserves its objects and names.

| Before | After |
| --- | --- |
| ![Open ground on phone before](studio-proof/second-hour/before/phone-tree.png) | ![Open ground on phone after](studio-proof/second-hour/after/phone-tree.png) |
| ![Open ground on desktop before](studio-proof/second-hour/before/desktop-tree.png) | ![Open ground on desktop after](studio-proof/second-hour/after/desktop-tree.png) |

## Repeat the visit

Run `npm run build:site`, then `ROADMAP_SHOTS=/tmp/studio-visit node scripts/studio-first-hour.mjs --preview`. The check creates new projects, imports a local windmill GLB, places it, plays both starters to the gold gate, tries **Again** and **Edit**, downloads an HTML game, previews Beacon Pass and opens Park walk. It checks for horizontal overflow along the way. The [first visit list](studio-first-hour.md#remaining-friction) records other issues outside these five changes.
