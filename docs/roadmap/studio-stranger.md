# A first visit to Studio

Can someone build a small guardhouse on open ground, turn it, weather its timber,
put a sound at the door, give a guard a route and play the exported game?

## First attempt on RC120

Two clean Chromium profiles, local development server, software WebGPU,
390 × 844 touch and 1280 × 820 mouse. This is one agent trying both layouts,
not a user study. I used the page controls. No saved scenes or injected objects.
I downloaded and opened each single HTML file and pressed Play.

[Phone actions and waits](../proof/j372/before/phone.txt) ·
[Desktop actions and waits](../proof/j372/before/desktop.txt)

Each row gives elapsed milliseconds for the action, including any time spent
waiting for the control. “ready” means the Saved indicator, “seen” and “off”
wait for a control to appear or disappear. “at” gives a tap in viewport pixels.
“set” is one field edit. The remaining controls use their labels or selectors.
I left out screenshots, time spent reading and three automation errors.
An exact Template lookup could not find the default select, a phone download
wait used a CSS selector as a button name and I tried the disabled Wear slider
before choosing timber on desktop. Each wait expired at 30 s. On the phone I
also tried New behind the open Tree drawer for 30 s before closing the drawer.
The file opened after a 300 or 500 ms wait for the download. I waited 1.2 or
1.6 seconds after Play before capturing the player. Software rendering and
other checks on this machine make these unsuitable for device speed claims.

### Ten points where I lost the thread

1. [Empty workspace](../proof/j372/before/phone-blank.jpg). The prominent action builds a racetrack. To start with open ground I needed the small New button and [a long list](../proof/j372/before/phone-new.jpg).
2. [Add object](../proof/j372/before/desktop-add.jpg) lists five things. A house lives under New, separately from the objects. Cancel left Tree covering the New button on the phone.
3. [Turning](../proof/j372/before/phone-turn.jpg) took a guess at Rotation Y. On touch the inspector hides almost the entire change.
4. [Material shelf](../proof/j372/before/phone-wear.jpg). Apply runs below the screen. It fits [on desktop](../proof/j372/before/desktop-wear.jpg).
5. [A wooden cottage](../proof/j372/before/phone-worn.jpg). Whole object covered the windows and chimney too. I wanted an easy way to weather a smaller area.
6. [Assets](../proof/j372/before/phone-assets.jpg) can import a recording. I found no way to make sound come from a spot on this floor. Scene score is music everywhere. This step failed on both devices.
7. [Guard](../proof/j372/before/phone-guard.jpg). I could only find a guard via Night watch in New. This opened a different scene, leaving the house behind.
8. [Patrol](../proof/j372/before/desktop-stops.jpg). I drew two more points on the existing route. The guard moved in Play. I could not tell from the drawing hint whether the guard would come home.
9. [Publish](../proof/j372/before/phone-publish.jpg) was behind Files. It used the first scene and silently left the guard in the other document. The review did name the scene and count one unused file.
10. Play opened against a wall on [phone](../proof/j372/before/phone-result.jpg) and [desktop](../proof/j372/before/desktop-result.jpg). The first building went at the origin, close enough to fill the player's view after a quarter turn.

## Second visit

[Phone actions and waits](../proof/j372/after/phone.txt) ·
[Desktop actions and waits](../proof/j372/after/desktop.txt)

Same two sizes and a new project each time. The trial uses a real tap on
the phone profile and a click on desktop. It edits fields by label. Each
time includes finding the control and waiting until it accepts input.
The log also records the wait for the saved indicator after edits, the
download, the offline launch and the first measured audio. The script
takes pictures between steps. It omits capture time from the table.

1. [Build on open ground](../proof/j372/after/phone-blank.jpg) makes an empty scene in the current project.
2. Open Tree and choose **+**. [House](../proof/j372/after/phone-add.jpg) opens the building designer. Choose Cottage, name it Gatehouse, save it and place it in the current scene.
3. Choose **Inspect** and [Turn 90°](../proof/j372/after/phone-turn.jpg). It turns around world Y and lets you see the result. You can still type other angles.
4. [Apply stays in reach](../proof/j372/after/phone-wear.jpg) on the material shelf. I made a crate by adding a box at (−4, 0, 6) and applying Old Barn Planks with 72% Wear.
5. On the cottage I used **Age original finish** at 65%. [The walls, windows and roof](../proof/j372/after/phone-worn.jpg) keep their distinct finishes. This ages a model as a whole. It cannot paint individual boards.
6. Add a [Sound point](../proof/j372/after/phone-audio.jpg). Set its position to (2, 1, 6) and choose Harbour bell. The amber marker disappears in Play. The sound falls away within 18 m, pans with the listener and stops when you leave Play. Each plain scene can have up to 16 points with a radius of 1 to 60 m. Choose birds, chimes or a bell. These synthesize locally. Imported recordings and tiled worlds do not use this tool.
7. [Add a Guard](../proof/j372/after/phone-guard.jpg) to the same scene. It stands watch until you give it stops. Use the component designer for more detailed behaviour.
8. Choose **Draw patrol**. [Three taps](../proof/j372/after/phone-round.jpg) add three stops. **Done** returns to editing. The route closes back at home. The patrol stores up to 16 stops relative to the guard. Play shows the guard's current target.
9. [Files & publish](../proof/j372/after/phone-publish.jpg) leads to **Publish game**. Here I chose **Single file** then downloaded Quay.html.
10. [Phone](../proof/j372/after/phone-result.jpg) · [Desktop](../proof/j372/after/desktop-result.jpg). The first building on a blank scene without a start point now leaves room to face either side. Existing starts stay put. The guard passed in front of the cottage in the offline game. The script also measured the audio signal at the output in Studio and in the downloaded file. This cannot test physical speakers or a device's mute switch.

To repeat, run `ROADMAP_SHOTS=/tmp/visit node scripts/studio-stranger.mjs`.
Use `--preview` after a production site build. The trial reads the guard's
decision in Play, checks that Stop closes the audio context and looks
for the watch indicator again in the downloaded file with networking off.

The second run measured peak output of 0.0337 in Play and 0.0323 offline
on the phone layout, 0.0477 and 0.0205 on desktop. These are samples
of the bell signal after the compressor, not volume targets. Both files
showed the watch indicator and opened without console or page errors.
The longest waits in these logs are 6.34 s for Saved on the phone and
1.96 s for the single-file choice on desktop, on a busy test machine.
The inspector still covers most of the phone while typing a value.
The first guard uses simple block geometry, and the gable still fills
most of a narrow screen.
