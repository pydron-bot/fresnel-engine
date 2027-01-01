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
