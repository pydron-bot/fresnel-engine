# Give a box a brick surface

[Open Classic Studio](../../examples/studio/index.html)

Use the scene editor for a small, self-contained level. This exercise starts in a fresh browser profile. If you have a draft here, **Export** it first. Editing can replace the local draft.

1. Find **Box 1** in **Scene**. Press **＋ Add box**. Look for **Box 2** to its right. A green outline in the list and the arrows on the box show which one you are editing.
2. Scroll down the properties on the right to **Color pattern**. Choose **bricks**. Look for staggered joints on the second box. The first stays plain.
3. Press **Undo**. The pattern goes back to **None**. Press **Redo** to bring the bricks back.
4. Press **Play**, then **Stop** to return to editing. A surface pattern changes what you see. It adds no raised edges for a player to climb.
5. Press **Export**. Keep the downloaded `scene.json`. Choose **Open** and select the file. Check that both boxes return.

![Box 2 has the brick pattern and the move arrows. Box 1 stays plain.](../../examples/docs/pictures/edit-scene.jpg)

## What you keep

This scene uses a built-in texture. No picture needs to travel with the file. A project that embeds models costs more to save and reopen. The file here holds one scene. For a landscape that loads in pieces, use [Worlds](edit-a-world.md).

To give colours and reflections different patterns, try [the gate material](edit-a-graph.md).
