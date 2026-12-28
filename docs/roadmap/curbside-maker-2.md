# Bring a model and a story to Curbside

Start with [a coastal town](curbside-maker.md). A short straight street is enough to try this.

## Put a windmill beside the road

1. Choose **Assets → Import GLB or world**. Select a self-contained GLB, including one exported by a tree or building tool. For a Worlds archive, [pick a model in the list](curbside-maker-2/worlds.png) and tap **Place**. The rest of that world stays out of your town.
2. Tap the plan to place the model. Drag its preview to look around. Use **Turn · degrees** to face it towards the road. **Scale** applies to the whole model.
3. Tap **Copy**, then tap a second spot. Change **Solid · on** to **Solid · off** if cars should pass through the copy. Solid placements have a single rotated box around the whole model. Leave space around open arches and doorways.
4. Use **Check** before driving. Studio estimates a draw for each primitive in each placement. Above 60 draws or 150,000 triangles for the imported scenery it warns you to leave room for the game. It cannot predict the cost of every material or which props will be visible together.

**Export** stores each distinct GLB once inside the JSON. Deleting its last placement removes its data. The town can have up to 64 models and 256 placements. The map reader limits the complete file to two million characters. A GLB uses about a third more space once encoded. Each GLB must fit under 1.49 MB and a busy map leaves less room. Props stand still in the game. Use a static mesh with embedded textures, no skeleton and no external files. Studio refuses Draco, Meshopt and KTX2, because the game has no decoder for them, and any picture above 2,048 pixels. Lamps and cameras in the file are left out. Write the maker and the license in **Made by · license**: **Check** asks for them while the field is empty.

## Make a timed delivery

Choose **Activities → Add job**, tap the first destination and add four more with **Add step**. Select a step and set **Time limit · s**. Zero clears the deadline. Set **Out of time** to the line that explains the retry. For example, a dockside delivery can say “Missed the ferry”. Take the call again to restart from step one.

- **Add call line** adds a speaker and message at the selected step. Opening and ending lines apply to the whole job.
- **Car supplied** on an ordinary enter or delivery step switches the player vehicle to the selected type. The existing game's tagged vehicles retain their own handling.
- **Police on arrival** can leave the pursuit alone, clear the wanted level or start one at one to five stars.
- The job runs on the game's own clock, step by step, so pausing stops a deadline and no cue is missed. When time runs out the caller offers the job again. **Not now** puts it off.

Select a race in **Activities → Races** before tapping **Test drive**. Tap **Start** with that race's name to run it. The test copy starts the race list there. Your exported file keeps the original order. Tap **‹ Edit town** to return to the same checkpoint.

The game uses its road graph to allow one walker and one parked car per 15 meters of street. Device limits still apply. Moving traffic uses the game’s own pool.

## Open the same town elsewhere

Use the [hosting steps](curbside-maker.md#share-a-town) on a site with this version of Studio. The custom launch path supplies the model, density and step controls. An older game build may read the roads and leave those additions out.

## Try the walkthrough

Run `npm run build:site` and then `ROADMAP_SHOTS=/tmp/quay-models node scripts/curbside-maker.mjs --models`. Omit `--models` for the short original route.

The automated walkthrough took 38 taps plus fields and file selection to build, check and export Quay on a 390 × 780 touch screen. It then switched to 852 × 393 to drive. Both windmills came from the same embedded GLB. Each was turned 30° and scaled to twice its original size. Only the first had a collider. The screenshots predate the revised street counts.

| Try | Screenshots |
| --- | --- |
| Import, turn and copy | [Windmill](curbside-maker-2/05-model.png) · [Passable copy](curbside-maker-2/06-copy.png) |
| Take the five-step job | [Write a call](curbside-maker-2/07-phone.png) · [Five seconds](curbside-maker-2/12-destination.png) · [Delivery confirmed](curbside-maker-2/13-job-done.png) |
| Race the second route | [Breakwater run](curbside-maker-2/15-race-won.png) · [Same selection on return](curbside-maker-2/16-return.png) |
| Load the download on a second server | [Missed the ferry](curbside-maker-2/17-second-server.png) · [Restart delivery](curbside-maker-2/18-retry.png) |

The game paid the delivery reward on the first server and recorded only the second race as won. The second server served the exported JSON from a different origin with no local draft. The driver stayed still, missed the first deadline and got a new briefing without earning the reward. The test checked both model placements and the collision flags on both servers.

Software WebGPU on the phone tier peaked at 89 draws and 50,525 triangles with zero new render or compute pipelines from frame two through the race finish. These results cover this route. Physical phone performance is still unmeasured.
