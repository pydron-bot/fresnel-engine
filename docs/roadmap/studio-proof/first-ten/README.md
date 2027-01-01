# First ten minutes in Studio

Job 393. The first two visits used train 8 at `9935bf4f7`. [Compare the changes](#repeat-after-the-changes) at `e071d5f59`.

I first opened the classic editor by mistake. Its New button emptied the grid, Raise made ground, and Export cleared an asterisk without explaining what I had saved. I set that run aside. Below are two clean starts at Studio Home. I used screen captures and coordinates in Chromium with software graphics, without looking up how to do the steps. These are observations from one operator who already knows Studio. The second run benefited from the first. No physical device or independent user was tested.

## What I could finish

- **390 × 844, touch.** From an empty project I made open ground, saved a cottage, placed it, added three pines, drew a guard patrol with two stops, added a box and a wind chime, pressed Play, then Stop → Files → Publish game → Web page. [Pine Hill.zip downloaded](p-download.jpg) about six minutes after opening Home. I used taps, plus a wheel scroll in the phone inspector and keyboard input for the project name.
- **1280 × 800, mouse.** Repeated from scratch. [Play showed a guard walking](d-play.jpg). Files & publish → Publish game → Single file [downloaded Brook.html](d-offline.jpg) in the fourth minute. Both downloads were local. I did not host the game or test playback of the downloads.
- **Missing on both.** I could add a box but could not make it collectible using the controls I found. I set up the wind chime and saw the range and volume. I did not verify audible playback. Timings include stopping to inspect each screen and are not performance measurements.

## Ten things to fix first

| # | Where I lost the thread | What would have helped |
| --- | --- | --- |
| 1 | [Phone Home](p-start.jpg) starts with a row of designers and eight links. I had to look below them to begin a game. | Put New project first for an empty library. |
| 2 | [Blank project](p-choice.jpg) mentions Stories and Beacon Pass. I could not tell whether Create or Start editing would give me ground. | Say what each button opens and where to get empty ground. |
| 3 | [Desktop](d-blank.jpg) says to choose Tree, but that word is missing on the left. It also suggests adding an object when the plus is disabled. I clicked [New](d-newwrong.jpg) and got document templates. | Use the visible desktop label and distinguish adding an object from making a document. |
| 4 | On [open ground](p-ground.jpg) the phone hint vanished. I had to recall Tree and then find the small, unlabeled [plus](p-tree.jpg). | Give Add object a visible name and an unambiguous route from the empty view. |
| 5 | [Saving the cottage](p-savehouse.jpg) left the ground empty. I had to expand the inspector to Full to find Place in scene below Edit and Place with seed. | Put placement first and say that the model was saved in Assets. |
| 6 | Adding three pines gave me [three rows but one obvious tree](d-trees.jpg). In [Play](d-play.jpg) one was in the doorway. The box was hard to find too. | Keep new placements clear of the building and one another. Show what was just added. |
| 7 | I wanted a person. The [list](p-add.jpg) offered Guard. [After adding one](p-guard.jpg) I had to guess that Inspect would reveal Draw patrol. | Name the walking option and point to Draw patrol. The stop drawing itself was clear. |
| 8 | [Box settings](p-collect.jpg) offered a driver and a collider. I also tried Assets, Missions and the desktop New menu. Key walk was a different scene with scripts. | Provide an actual collectible in the existing Add list and show that it was picked up in Play and the published game. |
| 9 | [Wind chimes](p-sound.jpg) explained proximity but gave no way to tell whether the sound was working before walking. [Play](p-play.jpg) had a large patrol readout and a Probe button with no explanation. | Make sound easy to check and explain the controls before showing diagnostics. |
| 10 | On the phone I guessed that [Files](p-ground.jpg) meant Publish. The [offline download](d-single.jpg) told me to open a published link when all I wanted was an HTML file. | Make Publish visible on the phone and give instructions for the chosen download. |

Other pauses included a short wait after tapping New project before its sheet appeared, another empty interval while Files loaded, and a choice between a preset mission and starting a new one that would change my game's start. I cancelled that choice. I did not know whether the amber dot by the guard was draggable. The first guard inspector had enough information to proceed.

## Repeat after the changes

The repeat used fresh browser profiles and the same steps at each size. Both made Pine Hill, exported the editable ZIP and downloaded the single HTML game. I opened the file with the browser offline. Holding ↑ on the phone and W on desktop collected the gold in both Studio Play and the downloaded game. The desktop download was 5,059,468 bytes and the phone download 5,059,464 bytes. This is a local publishing check. No upload was needed.

![The published game with one pine on the left and two on the right, clear of the cottage](after/d-offline.jpg)

| # | Before | After |
| --- | --- | --- |
| 1 | [Projects below designers](p-start.jpg) | [New project first](after/p-start.jpg) |
| 2 | [Unclear choice](p-choice.jpg) | [What Create and Start editing open](after/p-choice.jpg) |
| 3 | [Desktop suggests Tree](d-blank.jpg) | [Build on open ground, then Add](after/d-blank.jpg) |
| 4 | [Blank ground](p-ground.jpg) | [Tree → Add hint](after/p-ground.jpg) |
| 5 | [Place below the fold](p-savehouse.jpg) | [Place beside the preview](after/p-savehouse.jpg) |
| 6 | [Tree in doorway](d-play.jpg) | [Three distinct positions, clear door](after/d-offline.jpg) |
| 7 | [Guard without a clue](p-guard.jpg) | [Choice](after/p-add.jpg), [how to start](after/p-guard.jpg) and [two stops](after/p-patrol.jpg) |
| 8 | [Box only](p-collect.jpg) | [Add a prize](after/p-collect.jpg) and [collect it](after/p-gold.jpg) |
| 9 | [No preview](p-sound.jpg) and [large inspector](p-play.jpg) | [Stop preview](after/p-sound.jpg) and [compact route summary](after/p-play.jpg) |
| 10 | [Instructions for a link](d-single.jpg) | [Open the downloaded file](after/d-single.jpg) and [phone download](after/p-single.jpg) |

Run `xvfb-run -a node scripts/studio-first-ten.mjs`. Set `ROADMAP_SHOTS` to an empty directory to keep the pictures and downloads. The repeat used headless Chromium with software graphics, touch emulation and an automated check for three distinct positions and two saved patrol stops. The preview reached its playing state. This cannot confirm physical speaker output or frame rate on a phone.

## Second visit with the finished starter art

[Three shared pines](finish/p-trees.jpg) · [Phone Play](finish/p-play.jpg) · [Collected Gold](finish/p-gold.jpg) · [Published game on desktop](finish/d-offline.jpg)

Each **Add → Pine** in a plain scene now shares one Tree Designer model. In these visits it cost 203,360 bytes for 1,398 triangles, with the same mesh on both tiers. Editing the design in Tree Designer allows the usual moving foliage again. Existing cone props are unchanged.

The gold coin turns in Play unless the browser asks for reduced motion. The new scene guard's state and route are for the editor. To show details to a player, select the guard in Inspect and change **Guard details in published game**. Component games with an existing Watch display keep it.

Offline HTML grew by 273,813 bytes per game, to 5,333,277 on the phone and 5,333,281 on desktop. Both visited the cottage, picked up the gold and repeated the pickup in the downloaded page with networking off. Run `node scripts/studio-first-ten.mjs` to repeat. Set `ROADMAP_SHOTS` to a local output directory to save the pictures.
