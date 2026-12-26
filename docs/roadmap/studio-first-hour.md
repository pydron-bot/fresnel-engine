# First hour in Studio

The shortest way to try a game is **New project → Template → Driving game → Create → Edit in Studio → Play**. Use **Files** to get back to the project and **Publish game → Single file** to download a playable copy. Use **Export ZIP** to keep the editable project.

## Ten fixes

Each pair shows the same action with a fresh browser profile on either side of the changes. The starting commit is `130756e1`. Only the GLB was supplied through the file picker. The scenes and projects were created in the interface.

| Step | What made me stop | Change | Phone | Desktop |
| --- | --- | --- | --- | --- |
| 1. Home | The empty list pointed to work below it without saying how to start. Two imports had unclear scopes. | Name the three starting points, label the project ZIP import and explain local storage. | [before](studio-proof/first-hour/before/phone-home.png) → [after](studio-proof/first-hour/after/phone-home.png) | [before](studio-proof/first-hour/before/desktop-home.png) → [after](studio-proof/first-hour/after/desktop-home.png) |
| 2. New project | Blank project and Empty game sounded interchangeable. | Describe what each choice opens before Create. Blank starts with no files. Empty game starts with a playable gate. | [before](studio-proof/first-hour/before/phone-create.png) → [after](studio-proof/first-hour/after/phone-create.png) | [before](studio-proof/first-hour/before/desktop-create.png) → [after](studio-proof/first-hour/after/desktop-create.png) |
| 3. Project files | Ten equally prominent buttons hid the path to the editor. Export looked like Publish. | Emphasize Edit in Studio, distinguish the two downloads and label the ZIP. | [before](studio-proof/first-hour/before/phone-project.png) → [after](studio-proof/first-hour/after/phone-project.png) | [before](studio-proof/first-hour/before/desktop-project.png) → [after](studio-proof/first-hour/after/desktop-project.png) |
| 4. Pine Sprint | On the phone the project title looked like static text, save state disappeared and the plus had no label. | Show Files, saving or saved state, and New. Separate Surface from Frame. | [before](studio-proof/first-hour/before/phone-drive.png) → [after](studio-proof/first-hour/after/phone-drive.png) | [before](studio-proof/first-hour/before/desktop-drive.png) → [after](studio-proof/first-hour/after/desktop-drive.png) |
| 5. Open ground | Opening a small scene framed the first post and cut off the rest of the gate. | Frame the whole compact scene on open. Use the narrower field of view on portrait screens. Frame still isolates the selection. | [before](studio-proof/first-hour/before/phone-empty.png) → [after](studio-proof/first-hour/after/phone-empty.png) | [before](studio-proof/first-hour/before/desktop-empty.png) → [after](studio-proof/first-hour/after/desktop-empty.png) |
| 6. Park walk | The sample was tenth in a list of eleven. The route from a blank project was unclear. | Point to the menu from the empty project and bring the two playable examples to the top. | [before](studio-proof/first-hour/before/phone-new.png) → [after](studio-proof/first-hour/after/phone-new.png) | [before](studio-proof/first-hour/before/desktop-new.png) → [after](studio-proof/first-hour/after/desktop-new.png) |
| 7. Beacon Pass | After success and If true could both apply. It was hard to tell which reply skipped Lost signal. | Label the fallback and matched destinations and show the resulting routes in words. | [before](studio-proof/first-hour/before/phone-beacon.png) → [after](studio-proof/first-hour/after/phone-beacon.png) | [before](studio-proof/first-hour/before/desktop-beacon.png) → [after](studio-proof/first-hour/after/desktop-beacon.png) |
| 8. Import | A new GLB and a scene shared the same diamond icon. The file path and parts editor came before placement. | Say which formats to import, mark unloaded models GLB, show the existing preview and prioritize Place in scene. | [before](studio-proof/first-hour/before/phone-model.png) → [after](studio-proof/first-hour/after/phone-model.png) | [before](studio-proof/first-hour/before/desktop-model.png) → [after](studio-proof/first-hour/after/desktop-model.png) |
| 9. Place a model | The windmill landed in the middle of the finish line and floated above the floor. | Ground the model by its bounds and check nearby space before placing it. | [before](studio-proof/first-hour/before/phone-placed.png) → [after](studio-proof/first-hour/after/phone-placed.png) | [before](studio-proof/first-hour/before/desktop-placed.png) → [after](studio-proof/first-hour/after/desktop-placed.png) |
| 10. Publish | There was no feedback during preparation. The choice of web formats required hosting knowledge. | Show progress and explain what to do with each download and how much space it takes. | [before](studio-proof/first-hour/before/phone-publish.png) → [after](studio-proof/first-hour/after/phone-publish.png) | [before](studio-proof/first-hour/before/desktop-publish.png) → [after](studio-proof/first-hour/after/desktop-publish.png) |

The import sequence also shows [the old asset list](studio-proof/first-hour/before/phone-imported.png) and [the new GLB label](studio-proof/first-hour/after/phone-imported.png). Compare [the gate during Play](studio-proof/first-hour/before/desktop-empty-play.png) with [the clear route after placement](studio-proof/first-hour/after/desktop-empty-play.png).

## What I tried

- On each device, start at Studio home with a separate empty browser profile. Create Pine Sprint and Lantern Trail separately. Open each, play and stop.
- Choose the Empty game template. In Open ground choose Assets, then Import. Select the repository’s original Blender windmill from `examples/public/studio-samples/trail-windmill.glb`, as a separate file outside the project. Select the model, place it, frame it and play. Return through Files. Publish a single HTML file and verify a nonempty download.
- In a blank project, open Stories, choose Beacon Pass, inspect the two destinations, then play to the first conversation. In another blank project open Studio, choose New, then Park walk. Play until the character and bench appear.
- Run `npm run test:studio-first-hour`, with `ROADMAP_SHOTS=/tmp/studio-audit` to choose where the pictures go, from the repository after `npm ci`. Use `VIEW=phone` or `VIEW=desktop` to inspect one size. The script logs the document width and horizontally scrollable controls. It uses Chromium with software rendering, a 360 × 740 touch profile and a 1280 × 820 mouse profile. A separate browser profile is created for each size. Physical devices and assistive technology still need testing.

## Remaining friction

| Where | Observation |
| --- | --- |
| Home | Import a map and Import ZIP are far apart on desktop. Whether Open folder appears depends on the browser. |
| Creating a project | The name field selects the proposed name. On a physical phone the keyboard may cover the template menu. I did not simulate a system keyboard. |
| Project files | There are still ten actions. Opening an individual file and opening Studio have different destinations for some document types. |
| Editor | First load and switching projects pause while modules and graphics initialize. Automation and concurrent builds affect those waits. A narrow header can shorten a long project name. |
| Pine Sprint | Play opens on a stationary car. The arrow controls and Test turn do not spell out the keyboard equivalents. |
| Lantern Trail | The closed gate reads as a wall until the player approaches it. The timer starts without a visible goal description. |
| Open ground | Gate posts and paint strips repeat names in Tree. The model may land outside a narrow Play view. Frame centers it in edit mode. The placement search tries the center and up to eight nearby positions along X in scenes. Crowded spaces, rough ground and animated extents can still require manual adjustment. Tiled projects keep their spawn-based placement. |
| Assets | Opening the imported file still takes a tap before Place in scene. Loading it on demand avoids reading every model when a large project opens. The stored asset path is technical. |
| Beacon Pass | A first visit still involves Stories, the sample, Play and Start before choosing a reply. The editor uses numbers for replies. The exit button in the preview says Back to mission even when launched from a story. |
| Park walk | Animation controls are in the document picker under Walk and sit. Probe is unexplained in Play. Some narrow screens require vertical scrolling to see all New choices. |
| Download | Publishing creates a local download. Web hosting and installing the result are separate steps. The device’s file manager controls where it goes. |

I saw no required sideways scrolling at the tested widths. No control required a second tap on the same target during these runs. The repeated interactions above were distinct actions.
