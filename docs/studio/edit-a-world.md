# Raise a bank beside a trail

[Open Trail valley](../../examples/studio/world.html?world=sample)

A world saves its ground in square tiles. Trail valley starts with nine. The outline on the little map shows the tile under the camera. If the valley already holds your changes, use **World ⋯** and **Export world** to keep a copy before trying this.

1. Check that the world picker says **Trail valley 3 × 3**. Find the pale path through the trees.
2. Choose **Raise**. Drag a short line across the grass just below the path. Release to finish the stroke. Look for a low bank and the count of changed tiles at the top left.
3. **Undo** removes the whole stroke. **Redo** puts it back. A stroke across a boundary is still one edit.
4. Choose **Save**. The button reads **Saved** when the local write is complete. In a fresh valley the short stroke below changed just the centre tile.
5. Open **World ⋯** and choose **Export world**. Keep the downloaded `.fworld` file somewhere outside this browser.

![A low rise below the trail. The stroke changed tile 0,0 and all nine green tiles are visible on the map.](../../examples/docs/pictures/edit-world.jpg)

## What moves with you

Local saves write changed tiles. Export reads the entire world, including tiles outside the view, and includes its models. Allow time and space for the full file. A second tab saving the same world can leave your copy behind. Use **Save a copy** if you need both versions.

A world file opens in Worlds. For a driving game built from this editor see [Walk, drive and publish a town](../roadmap/studio-town-play.md). Curbside uses [its own town editor](../games/make-a-town.md).
