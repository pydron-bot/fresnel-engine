# Build a mission in a Studio project

Try this in **Project files**. A new mission becomes the start of this game unless a story is already the start. The existing scene and its files stay in the project. To switch back, use **⋯ → Start the game here** on any playable scene.

## Five minutes to the radio tower

1. Create an empty game and choose **Missions → Signal Ridge**. This adds an editable scene, the **Last signal** mission and its three scores. When a project already has missions, choose **New mission** first.
2. Under **Objectives**, set **Reward** to 325. Try **Undo** and **Redo**. The route starts at the guide and ends at the relay. The coordinates use metres along the scene’s X and Z axes. Radius sets how close to get. Hold counts uninterrupted seconds inside the circle. Leaving it resets the hold. Setting the mission timer to zero removes the deadline.
3. Under **Story**, change **Reply 1** to “Get directions”. Leave the second reply pointing to the relay. A reply can go to another dialogue line or start at any objective. Moving a destination keeps the reply connected. Redirect its replies before removing it.
4. Under **Shots**, choose the camera track, select the first key and set **FOV** to 47 degrees. Select **Guide** to see the performer’s keys. Try a different gesture. The last poses persist after the conversation. **Play** in Shots starts at the selected time. Choose **Objectives** to play from the beginning.
5. In **Sound**, set **Effects** to 62%. The opening cues pan with the guide and fade with distance. Choose **Centre** for narration. **Listen** auditions a cue. **Import voice** takes a recording up to 12 seconds and 3 MiB. **Locate** sets the preview time. **Attach draft** copies a Music Studio draft into a score slot. Music stays centred. Pressure uses its own score on the final leg of a multi-stop route or with 15 seconds left. Without a pressure score it uses Drive. Drive can fall back to the linked scene score.
6. **Save** writes a project revision. The scene can be edited in another tab meanwhile: **Edit in Studio** opens it for a game that starts with a mission. **Play** saves first, then opens the game in a frame. Tap **Play** inside the frame for sound. A gamepad works, too: A chooses, Start pauses. Skip the opening and choose the second reply. You should see the relay immediately. Choose **Back to mission → Done**.
7. Choose **Publish game → Single file**. Open the downloaded HTML in a browser, tap Play, let the opening finish and pick “Get directions”. Walk forward with ↑ or W. The first circle advances to the relay and saves automatically. **Pause → Save checkpoint** records your progress between objectives too. Reload and choose **Resume checkpoint**. Finish at the tower to earn 325. A completed run clears its checkpoint.

Try an existing scene by choosing **Missions → New mission** and selecting its name. In a driving project, choose **Pine Sprint**. Drive with ↑ or W and steer with ◀ and ▶ or A and D. The first root vehicle controls the route. **Stop** requires a speed below 0.8 m/s. Check your coordinates in Play, especially around scenery, terrain and gates. A scene’s Finish object stays visible but only the mission’s last objective finishes the run.

## What travels with the game

[Publishing](studio-publishing.md) works for the web, offline installation and one HTML file. Project and CLI use the same scene, actor tracks, reply graph, HUD, scores and recordings. Missing dependencies stop export. Choose **Repair link** in Project files. Older tools without this optional mission kind may only preserve the file.

The game saves at every objective, when you choose **Save checkpoint**, when it goes out of sight and when the browser stops the graphics, so a closed browser loses nothing. The opening and a conversation hold no progress: leave there and the mission starts again, or from its last checkpoint. There is one checkpoint for each mission. It belongs to a browser and an address. For a standalone mission in a tiled world or component scene, changing only objective labels preserves checkpoints made with this version. Earlier checkpoints need an unchanged first export and a new save before you edit the labels. Other changes to mission files or dependencies, including a moved objective, invalidate the checkpoint. Stories and classic scene missions still require an exact match. Preview uses a separate slot.

A checkpoint includes the route and hold clocks, replies, player pose and velocity, performers, music phase and bar, and mixer levels. Music resumes at a bar boundary. The scene starts fresh, so independent rule triggers, props and dynamic objects outside that state reset. Saves are local. Storage restrictions, clearing site data or changing browsers can remove access. Use a hosted page to keep the same origin across visits.

Choose a scene, component scene or tiled world when you create a mission. [Stories](studio-stories.md) links several missions in the same setting and adds a guide who walks by navigation. Opening performers hold their last pose and have no AI or collision. For a police escape or vehicle destruction, use the separate Curbside Mission Studio.

## Rescue on a tiled island

[Last Light](studio-rescue-test.md) is an editable project made through these pages. On a tiled route choose **Place objective**, then tap the map to move that goal. The map shows spawn, tile edges and goal order. It does not test obstacles. In **Shots** on an actor track, **End track at objective** moves all the keys together so the last pose lands on that goal. The move is a snapshot. Reapply it after moving the goal.

Run `npm run test:studio-rescue` to export the example and play both routes offline by keyboard and touch.

## Local checks

Run `npm run test:studio-missions` for the editor, exported HTML, byte comparison and reload. Run `npm test -- tests/studioMission.test.ts` for validation, failure, branches and checkpoint tests. No game files are uploaded.
