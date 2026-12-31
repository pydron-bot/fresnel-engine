# Logic without code

[Wire a gate](studio-proof/logic-desktop-editor.png) · [Touch controls](studio-proof/logic-phone-editor.png) · [Watch it run](studio-proof/logic-phone-live.png)

## Ten minutes to a working gate

1. Create an empty Studio project, choose **Edit in Studio**, then **＋ New → Bell walk**. The teal gate has a **Behavior** component. Its **Logic graph** field points to Bell gate. Studio makes this scene the starting scene in an empty project.
2. Press **Play** and allow the listed versions. The gate rises after three seconds and a bell sounds. If you approach first, entering the three-metre circle adds a count and can open it sooner.
3. During Play choose **Wires**. You can follow the last twelve signals even if the gate has already opened. The active line flashes and the count is shown below. Close the graph and stop Play.
4. Open **Bell gate** from the document picker or the selected gate's **Edit logic** button. Pick **Timer**, change **Seconds** to 0.5, and leave the field. Try **Undo** and **Redo**. Drag the dotted grip to move a block. Scroll the dotted canvas on a phone.
5. Select **Condition**. Follow **If no** back to Timer. Follow **If yes** to Move, then Play sound. To reconnect a wire, tap **Next**, **Yes** or **No**, then the receiving block. The destination lists work with a keyboard too. Select **Unwired** to disconnect. **Delete** removes a block with all its wires in one undo step.
6. Save and play. Without walking, the gate now rises in about 1.5 seconds. To try it offline, open **Files → Publish game → Single file**, download, open and start the game.

To change levels, add another **Component scene** called Landing. Put a bright block there so you can recognize it. Return to Bell walk, open Bell gate and add a **Change level** block. Pick Landing and connect Play sound to the new block. The trip happens immediately after the cue. Add a second timer on that wire if you want time to see the gate move first.

## Use it on your own object

Use **＋ New → Logic graph** and give it a name. Add a Move block and connect Start to it. Save. In a component scene select a block, add **Behavior** and choose this graph under **Logic graph**. Leave **TypeScript file** empty. A project can mix both kinds on different objects. Prefab instances share the file and keep separate timers and counters. Enable **Block walking** to stop a walker until a barrier rises 1.8 metres.

| Block | What it does |
| --- | --- |
| Start | Sends a signal on the first simulation step after entry. |
| Touch | Signals when the player enters the horizontal radius in metres. Leave and return to trigger again. |
| Timer | Delays its incoming signal in simulation seconds. A pending timer ignores another input until it fires. |
| Counter | Adds a signed number to this instance's count, initially zero. |
| Condition | Takes Yes if the count meets the threshold. Otherwise it takes No. |
| Move | Sets the attached object's target height in metres and yaw in degrees relative to its starting transform. Height eases at 3.9 m/s. Guards keep control of their own transforms. |
| Play sound | Plays a short bell, click or bass note when browser audio is available. |
| Start scene | Starts the selected component scene at its spawn, keeping collected keys. |
| Change level | Starts the destination with an empty key ring. |

Both transitions restart graph instances. The same entry controls, HUD and soundtrack stay active. Use the same driving or walking mode throughout. Mission and story directors own their scene and cannot be combined with graph travel. The player packs only linked content. Choose at most 32 linked destinations. A guard stops trips after 64 switches in a run. Each graph can have 64 blocks and 128 wires, one destination per output. Put a timer on any loop. Touch uses player proximity. There is no screen picking or general rigid-body contact event. Live graphs are read-only. Stop to change one.

## Verify

Logic is a JSON document with stable block IDs, positions, parameters, project references and output connections. The component binder validates and snapshots it for the same behavior runtime in both players. No code is generated. The editor checks the saved revision before overwriting. Saving is one project history step. Unsaved local changes remain only while the graph dialog is open.

```sh
npx vitest run tests/studioLogic.test.ts tests/studioBehavior.test.ts tests/studioComponents.test.ts tests/studioExport.test.ts
node scripts/studio-logic-smoke.mjs
```

The browser check uses a desktop and a touch phone viewport. It edits, undoes, reconnects a wire, opens the live monitor and checks a real transition in Play and the downloaded HTML with the browser offline. This verifies execution, without measuring device performance or audible output.
