# Room designer

In **Studio → Curbside → Town designer**, select a diner or cottage and tap **Fit room**. The upper view on a phone shows what the room looks like in that street. The plan below it shows its furniture, windows in blue and doorways in mint. The arrow points in from the street.

## Furnish a town in one step

Choose **File → Fit rooms across town**. The designer fits each untouched diner, motel and cottage in the phone preview. It chooses a layout and finish from each lot’s seed and tries smaller rooms where space is tight. It checks neighbouring lots and pavement before accepting a room. It skips hand edits, removed lots and buildings that would need conversion.

Pick an address marked **Room**, then **Edit room**. Change a booth or a bed as usual. Fitted lots survive **Roll**. A single town **Undo** immediately after fitting restores the previous layout. **Save design** keeps every fitted room. Only the selected interior is shown in detail.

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

## Try the Fifties diner

In **Fit room** choose **Diner → Fifties**. The same floor plan now uses scalloped red vinyl, pedestal stools, fluted mint counters and a neon cup beside the wall sign. Select **Till** for a close look at the register or **Looking out** to see the booths. Change back to **Cherry**, **Sea glass** or **Indigo** to compare. Your furniture edits stay in place. Save with **Attach** or **Save room**.

The register follows the second counter in the dining area, or the first if only one remains. If you remove them all, the Till view goes away. Kitchen counters keep their appliances. A suite has its own three finishes. Switching from Fifties to a suite chooses Sea glass, and **Undo** restores the diner.

| Inside | Looking out | Till |
| --- | --- | --- |
| ![Counter and sign](studio-fifties/phone-fifties-1.png) | ![Scalloped booths](studio-fifties/phone-fifties-seats.png) | ![Mint register](studio-fifties/phone-fifties-till.png) |

### Geometry check

The room uses [the diner study](../benchmarks/from-pictures/diner/README.md). Repeated pieces share surfaces by finish. The phone version keeps the scalloped trim and uses open fronts for the ribs, fewer lathe segments on the stools and wider counter flutes. The table and dishes stay between the two benches.

| Piece | Fifties phone triangles | Lowest original in 16 seeds |
| --- | ---: | ---: |
| Booth with table | 2,012 | 3,940 |
| Stool | 884 | 1,032 |
| Counter | 708 | 972 |
| Counter with till | 1,968 | 3,072 |
| Cup sign in place of menu board | 592 | 1,728 |

Run `npm test -- tests/studioFifties.test.ts` for the footprint and geometry comparisons. The room browser check includes a 390 × 844 touch view, all three sizes and reopening a saved edit. The phone limit includes the surrounding street and is 165 draws and 310,000 triangles. Across the seven Fifties views in this software WebGL 2 run the largest counts were 81 draws and 99,265 triangles. Town seeds change the surrounding buildings. These are geometry counts, and physical phone performance still needs measurement.

## Check locally

Run `npm test -- tests/studioRoomMaker.test.ts` and `node scripts/studio-room-maker.mjs`. Set `ROADMAP_SHOTS` to save views. After `npm run build:site`, add `--preview` to the browser command to check the built site.
