# Room designer

In **Studio → Curbside → Town designer**, select a diner or cottage and tap **Fit room**. The upper view on a phone shows what the room looks like in that street. The plan below it shows its furniture, windows in blue and doorways in mint. The arrow points in from the street.

## Try a diner

1. Start with the diner in a new small town. Pick a size and **Cherry**. Try **Roll** twice. The layout comes from the seed shown next to the dimensions. Changing the type, size or seed starts a new layout. A finish change preserves your work.
2. Pick a booth by number or tap it on the plan. Use **Swap** to replace it with a stool. Drag the stool toward the counter. The plan snaps to 10 cm. X runs right and Z runs toward the back wall, in metres. Enter either number to make precise adjustments.
3. Try moving a piece across the entrance. Studio checks the footprint, space to use each piece, and an 80 cm route from the street through every door to the furniture. A refused move leaves the draft intact.
4. Choose **Door** to see the opening from the street. **Inside** and **Looking out** show the same room and street. Drag the view to orbit.
5. **Undo** here reverses one room edit. **Cancel** discards this draft. **Attach** or **Save room** keeps the room on this lot and returns to the town. Town **Undo** then reverses the whole operation.

## Fit a guest suite

Choose a cottage for a bedroom and bathroom. A motel uses a single ground-floor bay. A different type of building needs conversion. For example, **Fit cottage** replaces a shop with a cottage. Check the button before committing. If the new building would overlap a road or another hand edit, try a smaller size or another lot.

Tap **Edit room** to reopen it. **Detach** removes the room and keeps the current building. Detach before changing its type in town. **Restore** in town removes all hand edits to that lot, including its room.

The design stores one room layout per building. The editor renders the detailed interior of the room being edited and uses the regular exteriors for the rest of town. **Roll** in town leaves fitted lots alone. **File → Save design** includes the rooms and furniture edits. Old designs still open. The **Open map** copy uses Curbside's exterior buildings. Furniture and interiors stay in the Studio design.

## Check locally

Run `npm test -- tests/studioRoomMaker.test.ts` and `node scripts/studio-room-maker.mjs`. Set `ROADMAP_SHOTS` to save views. After `npm run build:site`, add `--preview` to the browser command to check the built site.
