# Last Light · building a rescue game in Studio

Field notes for the [independent game test](production-plan.md#independent-game-test--storm-rescue), starting on RC76 at `09f572e5`. I used the guides and operated the public pages with Playwright in Chromium. The game source is Studio's own Export ZIP. No edited project files, hidden editor calls or hand-built game host. The software renderer makes these elapsed times useful for finding detours, not measuring devices. Times include reading, taking notes and driving the browser.

| Elapsed from 01:11 UTC | I wanted | Studio did | Where I stopped or went around |
| --- | --- | --- | --- |
| 1 min | Start without somebody else's game | Home → New project → Blank project · no files gave me an empty Last Light. | **Empty game** would have included a field and finish line. **Edit in Studio** opens the empty workspace. |
| 1 min | Find a multi-tile island | The [shell guide](studio-shell.md) points to New. The [Worlds guide](studio-worlds.md) starts from a separate page and sample. | I stayed inside the project so the world, boat, mission and score could ship together. |
| 2 min | Import a rescue launch | Assets → Import took the [Storm Rescue model](../../external/storm-rescue/public/models/boat.glb). The preview loaded despite a warning about KHR_mesh_quantization. | With no scene open the boat has nowhere to go. I kept it in Assets. |
| 3 min | Put the boat on an island | New → Trail valley → Skerry Point made nine tiles. Clicking the model and Place in scene put a full-size boat among trees, pointing inland. | The only new world is a populated valley. I found no shoreline control. Vehicle presets are for roads. I chose to walk from a moored launch. |
| 3 min | Bring in the storm | Clear selection offered no world settings. Add object offered Box, Car and Light. No Studio guide mentions weather or sea level. | A storm described on the radio and in music is the closest I can get here. I need both water and weather in Play and in the download. |
| 4 min | Branch at a radio call | Missions → Skerry Point created Last signal with two goals, a guide, a getaway car and three music phases. I set “Light the fire first” to start at goal one and “Coming straight to you” at goal two, with a shared rescue. | Distances, tile edges, spawn and cast positions were absent from Objectives. I worked out Z = −25 from the [story guide](studio-stories.md) and Z = −44 for the keeper on paper. |
| 4 min | Stage a distress call and score it | I removed the car, put the keeper at the last goal, aimed the four camera keys at the boat and the rocks, wrote the two captions, set mix levels and kept the three adaptive tracks. | The opening camera was too close to the boat. Shot positions and objectives use separate forms. Editing the mission title left “Last signal” as the project file label. |
| 5 min | Take the download offline | Publish game → Installable web app made a 2,516,378-byte ZIP. I served it locally, waited for the worker and reloaded with Chromium offline. | The opening played. The boat and keeper were both standing on grass under a blue sky. |
| 6 min | Save beyond the −20 m tile edge and finish | I walked from +6 to the ridge at −25, paused, saved, closed the browser, reopened, resumed 19 m from the keeper and finished for +250. | The rescue uses a timed hold next to the keeper. They stay in their last shot pose. |
| 7 min | Take the other reply | Lighting the fire added a stop before the same ridge and rescue. I saved, reopened and finished this route too for +250. | These are different paths to one rescue. A missed hold makes you backtrack. |
| 8 min | Correct the last prompt without erasing a save | I saved on the far tile, changed only “Pull the keeper clear” to “Rescue the keeper”, replaced the local app and launched the update. | Studio refused the save. A copy edit should keep progress, while changed goals, scripts or terrain still need a restart. |

The five most costly detours were creating an island, bringing the storm into the game, mapping the route, aligning a performer with a goal and preserving a checkpoint across copy edits. The [before pictures](studio-proof/rescue/) show each one at 360 × 740 and 1280 × 820.

## Repeat it with the fixes

Open **Studio Home → Import ZIP** and choose [Last-Light.fresnel.zip](../../examples/studio/Last-Light.fresnel.zip), the untouched download from the second blank project. Choose **Publish game → Installable web app** or **Single file**. The boat comes from the engine's Storm Rescue example. I used its GLB as a local import and left that game alone.

1. **Play** shows the launch and cuts to the stranded keeper. Choose **Light the fire first**. Walk north with W or ↑. Stop in the first ring until the ridge objective appears. **Coming straight to you** skips that stop.
2. Pass the ridge between the posts. With **Rescue the keeper** visible, pause and **Save checkpoint**. Close the game. On the same site, open again and **Resume checkpoint**. The music changes for the final leg. Hold inside the last ring for two seconds. Both routes finish for +250.
3. For an update test, save again at the ridge. In Project files choose **Edit** beside the mission. Change only the wording of **Objective 3**, save and publish the installable app again. Replace the local folder, wait for the update message, close and reopen. Resume should show your new wording.
4. Try editing the music via **Sound → Open Music → Load preset**, then **Attach draft** beside Pressure. Editing the soundtrack changes the dependencies, so finish the checkpoint test first.

### Building from blank

I imported the model, chose **New → Coastal island** and selected **Clear selection → Weather → Coastal storm**. I placed the lifeboat at X −4.8, Y 0, Z 13 beside the jetty. I kept it moored and walked from the shore. The world inspector sets the sea level and weather separately. The top right of the island is north-east. The map covers the entire tiled world, including sea.

In **Missions**, choose this world, turn off the deadline and set three walking goals at X 0 and Z −5, −25, −44. Set holds of 1, 0 and 2 seconds. The orange map marker is the selected goal. Tap to position it, then fine-tune the numbers. **S** is the spawn. Put the first reply on goal 1 and the second on goal 2. In Shots remove the car. Give the person a wave, then choose **End track at objective → 3**. That moves all their keys together once. Moving a goal later requires repeating this step. I aimed the first two camera keys at the launch and the last two at the keeper. Finally I edited both radio captions in Sound, used the three included score phases, saved and exported.

| Change | 360 × 740 | 1280 × 820 |
| --- | --- | --- |
| Coast and sea | [before](studio-proof/rescue/coast-before-phone.png) → [after](studio-proof/rescue/coast-after-phone.png) | [before](studio-proof/rescue/coast-before-desktop.png) → [after](studio-proof/rescue/coast-after-desktop.png) |
| Wind-driven rain and mist | [before](studio-proof/rescue/gale-before-phone.png) → [after](studio-proof/rescue/gale-after-phone.png) | [before](studio-proof/rescue/gale-before-desktop.png) → [after](studio-proof/rescue/gale-after-desktop.png) |
| Route and tile borders | [before](studio-proof/rescue/map-before-phone.png) → [after](studio-proof/rescue/map-after-phone.png) | [before](studio-proof/rescue/map-before-desktop.png) → [after](studio-proof/rescue/map-after-desktop.png) |
| Move the whole actor path | [before](studio-proof/rescue/actor-before-phone.png) → [after](studio-proof/rescue/actor-after-phone.png) | [before](studio-proof/rescue/actor-before-desktop.png) → [after](studio-proof/rescue/actor-after-desktop.png) |
| Keep the far-shore checkpoint | [before](studio-proof/rescue/save-before-phone.png) → [after](studio-proof/rescue/save-after-phone.png) | [before](studio-proof/rescue/save-before-desktop.png) → [after](studio-proof/rescue/save-after-desktop.png) |

### Scope

The route tests the authoring and update loop in a short walk. It does not reach the plan's five-to-ten-minute target. Lighting the signal and helping the keeper are timed actions. There is no fire simulation, boarding, swimming, boat handling or follow animation. Weather is a visual treatment for tiled projects with a live water mesh, fog and rain. No fluid physics or separate audio mix for weather. Standalone Worlds does not preview those project settings. An independent creator handoff, listening on speakers and real-device performance still need people and hardware.

After the fixes I tested an actual update from the two Studio downloads (2,593,781 and 2,593,777 bytes). I saved beyond the seam, changed only the final prompt, installed the update and reopened offline. **Resume checkpoint** showed the new prompt at 19 m and I finished for +250. A regression test covers the inverse case where the goal moves and the checkpoint must be refused.
