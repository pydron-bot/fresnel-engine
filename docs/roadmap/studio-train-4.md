# Studio integration review

The base is `wip/release-113` at `87b466ebf`. The seven merges below retain the logic documents from rc.112 as well as the whole-game documents. In Studio home, Beacon Run sits after Profiler and Faces. The projects under Review in [requested features](requested-features.md) still need release-owner review.

## Try it at phone width

The linked pictures are Chromium touch views of each feature at 390 CSS pixels. The tap picture shows the offline test fixture and its recorded counters. None measures a physical phone.

| Feature and guide | Try this | Picture |
|---|---|---|
| [Sound](sound-complete.md) | Bounce the ball, change the room, then switch reflections off. | [Tunnel](studio-proof/sound/phone-room-sound.jpg) |
| [Playing together](together-phones.md) | In Studio home open Beacon Run, invite the second device and return its answer. | [Two boats](studio-proof/together/phone-playing.jpg) |
| [Whole game](studio-project-game.md) | Create a project, choose Whole game and play the combined project. | [Game menu](studio-project-game/both-menu.png) |
| [Street minds](street-minds.md) | Trigger an incident and follow the response through the crowd. | [Reaction](street-minds/phone-impact.png) |
| [Building ages](building-ages.md) | Change the year and upkeep while keeping the building seed. | [Designer](building-ages/phone-designer.png) |
| [Layered materials](layered-materials.md) | Paint through one layer into the next and undo a stroke. | [Mask](studio-proof/layers/phone-paint.png) |
| Exported players | Run `ROADMAP_SHOTS=tmp node scripts/studio-publish-taps.mjs`. Each control receives three presses. Repeated touches in the text field stay native. | [Tap counters](studio-proof/phone-published-taps.png) |

The sound experiments and the two-device session start after user input. For physical Wi-Fi testing, use a shared HTTPS origin, keep both tabs visible and use a network that permits peer connections. Hosting an internet relay is a separate decision.
