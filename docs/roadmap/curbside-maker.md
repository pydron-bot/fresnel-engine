# Make a town for Curbside: every control, and how it is tested

To make your first town, follow [Make a town of your own](../games/make-a-town.md). This page has the details behind it.

Open [Curbside Studio](../../examples/studio/curbside.html) on the served site. Choose **New town**, give it a name and choose **Create town**. A new local draft starts with a coast, residential district, two junctions and a two-way street. The mint dot is the start. Duplicate town names get different file IDs.

For custom scenery, timed calls and choosing a race, see [Bring a model and a story to Curbside](curbside-maker-2.md).

## Draw the plan

- In **Build → Roads**, tap corners or trace a street. Touch an existing street with either end to make a junction. A road may leave a street and come back to it, for a block. The arrow points from the first end to the last. **Highlight** marks the side you choose. Drag dots or tap an existing line for another bend. The yellow deck stays at the height you set until you change it. Set zero to return to the ground. Leave enough room on both sides for the ramps. Use **Finish** to save the change.
- A crossing in the middle of a stroke passes over the other line without linking it. To make a connected crossing, draw up to the existing street, finish, then start again at that dot. Decks only connect at their ends.
- In **Build → Land**, draw a coast, park, beach or water outline with at least three corners. **Districts** uses the same gestures. Pick a district style and give it a name. Select a saved outline to reshape or remove it. Keep at least one street, surface and district.
- Tap **+ Building**, then a spot beside the road. In **Inspector**, choose a kind, dimensions and angle. For a city building pick its district look. Other buildings use indexed paints and signs from the game. The map's theme can change the wall palette. **Copy** asks where to place the copy.
- Use **Assets** to pan. **Fit** shows the whole town. **Set start** then a tap moves the start. Finish a drawing before changing tools. Undo and redo cover committed edits for the current session.

## Give it a job and a race

1. Choose **Activities → Add job** and tap its destination. If the town has no phone, Studio sets one beside the car so the job rings immediately. Choose the job's phone and reward. A phone rings with its own jobs in order, and in turn once all are done. Add steps in order by tapping their destinations. Pick a step to move it, change its instruction or replace it with an enter, delivery, survival or escape step.
2. Select **Races → Add race**. Tap a finish at least 16 metres away. Studio puts the start at the town start and a gate halfway to the finish. Use **Move on map** to bring them onto the course. Select a gate and choose **Add checkpoint** to insert one after it.
3. Add frenzies, phones or packages by choosing the category and tapping a place. Removing a phone redirects calls to the first remaining phone. If the last phone has callers, remove or reassign the jobs first.
4. Use **Check** to find blocked starts, unreachable gates or tasks and crowded blocks. Tap a warning to see its location. In an edited town of the game only what your edits brought is listed. The check uses nearby roads, direction of travel, land and building footprints. It doesn't drive the route or predict rendering cost. The density hint starts above 150 objects in an 80 m square.
5. **Test drive** opens the real game in the same tab. **‹ Edit town** returns to the saved draft, camera and selection. Finish sketches before leaving. Every Test drive starts the town from the beginning, with your settings kept. **Play** in Studio home keeps its own progress. The button is also there after **Play** and opens that town's draft.
6. With the same town open in two tabs, each tab takes over what the other saved, before it changes anything itself. Undo leads back.

## Share a town

**Export** downloads one JSON file. Keep its filename, for example `town-quay.json`. Import it on another device or put it under `examples/public/assets/curbside/maps/` and serve the site. Open `studio/curbside.html?play=town-quay`. This validates the file and opens Curbside using the same custom map handoff as Test drive. No game source edits or town-specific registration are needed. A hosted game in a different tab needs its own launch link. A test drive itself needs no hosting step or file copy.

## Quay walkthrough

To repeat this test, run `npm run build:site`, then `ROADMAP_SHOTS=/tmp/quay node scripts/curbside-maker.mjs`.

On a 390 × 780 touch viewport the automation took 21 taps, four picker selections and one name entry from **New town** through **Check** and **Export**. The script took 1.78 s for that part, including screenshots. A person will take longer. The game ran in landscape at 852 × 393. Eight further taps and two presses of the gas pedal completed the job and the race and returned to the race editor. Use **Pause → Story & Modes → Watch → Race** for the race. If the scene tray is closed, open **Scene**.

| Step | Pictures |
| --- | --- |
| Start and draw | [Coast](curbside-maker/01-coast.png) · [Junction](curbside-maker/02-junction.png) · [Park](curbside-maker/03-park.png) · [House](curbside-maker/04-house.png) |
| Add activities | [Job](curbside-maker/05-job.png) · [Race](curbside-maker/06-race.png) · [Checks](curbside-maker/07-ready.png) |
| Answer the call | [Briefing](curbside-maker/08-start.png) · [Delivery marker](curbside-maker/09-destination.png) · [Reward](curbside-maker/10-job-done.png) |
| Race and resume editing | [Start](curbside-maker/11-race-start.png) · [Finish](curbside-maker/12-race-won.png) · [Same checkpoint](curbside-maker/13-return.png) |

![Seafront sprint finish](curbside-maker/12-race-won.png)

Software WebGPU on the phone tier peaked at 69 draws and 67,259 triangles. The probe recorded zero render or compute pipeline creations from frame two through the finish. These counts describe this short, straight sprint in a tiny town. They cannot predict hardware frame rates. The number of people and parked cars goes by the length of the roads, so the starter street has a small crowd. The pictures were made before that, and before the START label moved above its dot. Test drive offers the selected race first. The test serves the downloaded file at its public URL through Playwright, clears the previous handoff and compares the bytes handed to the game.
