# Build a branching story

A story joins missions in one scene, component scene or tiled world. All routes use the same playable character or vehicle. The world keeps running between missions. You can edit the world, graph and missions separately in the same project.

## Play both ways in Beacon Pass

1. Create an empty project. Open **Project files → Stories → Beacon Pass**. This adds nine editable terrain tiles, a guide motion graph and three missions. The story becomes the start of the game.
2. Choose **Play**, then **Start**. Pick **Repair the relay**. Hold **↑** or **W** to walk through the first two sets of posts. The guide leads the way and waits if you stop.
3. After the relay you are across a tile border. Pause and **Save checkpoint**, then reload the published game and choose **Resume checkpoint**. Walk through the arch for **+300**.
4. Choose **Play again → Go straight through**. This reply sends you from The fork directly to North light. You can pass the hut without stopping. Finish for **+150**.
5. Try changing the first **Branch on** to **Time at most** and set **Seconds** to 5. Keep **If true, go to** on North light. Press **Save → Play**. A quick walk now skips the relay whatever you say. Try standing still for six seconds before walking.

## Make your own

In **Project files → Missions**, create at least two [missions](studio-missions.md) in the same setting. Set objectives in world metres, including across tile edges. For example, starting at Z = −13 and walking straight ahead through Z = −25 crosses the seam at −20. The destination tile must exist. World borders and obstacles can still block a route, so walk it yourself. A root vehicle makes this a driving mission. A component scene resolves its prefabs, variants, overrides, motion and [behaviors](studio-behaviors.md) when you play or publish.

1. Open **Stories → New story**. Pick the first mission and name the story. **Add mission** lists unused missions in this setting. Append them in play order. The buttons across the top jump to their settings. **Edit mission** opens its own editor. Saving there updates every story using it.
2. **After success** is the normal destination. Pick a later mission or **End story**. **Branch on** can replace this destination if a condition passes. Pick a different destination under **If true, go to**.
3. Set the optional **Trail guide** graph, name and waiting distance. **Save** commits your edits. **Play** saves and tries the result. **Undo** and **Redo** here apply to story edits. Removing a mission from the story keeps its document.
4. Use **⋯ → Start the game here** on the story if another file is the start. Choose **Publish game → Single file** to share the playable HTML. **Export** instead gives you the editable project archive.

| Condition | What the game checks when the mission succeeds |
| --- | --- |
| Last reply | The number on the reply that left the conversation, starting at 1. Earlier choices leading to another line do not count. |
| Time at most | Gameplay seconds in this mission, including time spent holding objectives. Shots, conversation and pauses are excluded. |
| Total at least | All rewards on the completed route, including this mission. A skipped mission contributes nothing. |

A story holds 1–64 distinct missions. It must link forward and give every chapter a route from the first. This is a check on the links. It cannot tell whether the required score or speed is possible. A failed mission ends the run. Timed publishing presets cap the time of each mission separately.

## The guide

Choose a [motion graph](studio-motion.md) with a numeric `speed` parameter. The sample blends standing, walking and running. The guide steers beside the objective, changes pace as you pass, and stops and turns toward you when you fall behind. Set the waiting distance between 2 and 15 metres. The guide stays out of the camera at very close range.

Navigation samples the local terrain and solid colliders into four 16 m navigation tiles around the guide. The tiles move with the actor. Long journeys use successive nearby targets. This is one walking guide. A car can outrun the guide, and a long detour around a cliff or an unloaded tile can leave them behind. The guide has no combat or mission triggers. The cast in each opening follows its own shot tracks.

## Saves and verification

A story keeps one local checkpoint per project and story. Preview and the published game have separate slots. The game saves when gameplay begins, objectives advance and chapters change. It also tries to save during gameplay when the page goes out of sight. At a chapter boundary, an unfinished introduction replays. A checkpoint saves the player, guide position, route, replies, mission clock, active objective and mix. Completed rewards are recomputed from the route. Changes to the shipped documents invalidate the checkpoint. Finishing clears it.

A reload rebuilds navigation, motion and the level. Independent props, rule triggers, collected keys and custom behavior state return to their initial values. Browser storage can be cleared or disabled. Use the same browser and site address for reliable access.

Run these from the repository root.

```sh
npm test -- tests/studioStories.test.ts tests/studioMission.test.ts
npm run test:studio-stories
```

The browser test creates the sample from an empty project, edits a branch, undoes it, changes the waiting distance, previews, exports and publishes. It compares the entire standalone page with the CLI export, then plays both paths with a reload on each. Set `ROADMAP_SHOTS` to a local directory for captures.
