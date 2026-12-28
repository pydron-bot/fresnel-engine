# Jobs of every kind: how they are tested

[Jobs, races and frenzies: every field](../games/jobs-and-races.md) is the guide to **Activities**. This page has two walkthroughs and how to run them.

## Change a job

In the City, use **Set start** to move from the sidewalk to the lane at the central intersection. Select **Wrong Number** under Jobs. Change Reward to 817. Pick step 2 and set Destination x to 3.5 and Destination z to 38. Rewrite the instruction and the last opening line to request delivery up the street. Edit the ending too. Keep Activities open and tap **Test drive**. Take the call in landscape and drive the supplied sedan straight to the marker. **Edit town** returns to the same step. The original City file and campaign save stay separate.

In regular play a booth offers jobs assigned to it. A new job gets the first booth or a new one beside the start. A Test drive with a job selected offers that job directly. The selected race similarly goes first in the test copy. Changing a step's type retains its deadline, failure rules and actions. Check those actions before driving. A person or car still needed later cannot be removed: change the references first.

## Build a job by touch

Create a coastal town and place a job on the starting street. Tap **Add step** and then its location for each subsequent step. For a drive east from the start try this sequence.

| Step type | What to set |
| --- | --- |
| enter | Leave Any car selected. |
| loseHeat | Stay out of trouble for more than 1.5 seconds. |
| survive | Set Seconds to 1. |
| pickup | Place the passenger beside the road. Choose Get in under Add done action. |
| collect | Place a parcel on the road and add another farther along. Either order works. |
| race | Place the first gate and add another. Drive through them in order. |
| goto | Choose Drive only and mark the next junction. |
| deliver | Put the finish beyond the junction. Require 25 percent health and add Get out at the finish. |

For **mayhem**, set a score and tap the center of a scoring area or choose Score anywhere. For **destroy**, **knockOut** and **knockOutAll**, choose a car, a person or a group. The editor creates the first target. Add people or cars under Start actions and use Add target to include more in a group. Hitting an unrelated character does not count.

## Script a step

Use **Add start action** to place a car or person. Use their tag in later actions. A car can follow the streets, follow a list of waypoints or pull another car. A person can walk to someone, board the player's car or get out. Put the spawn before the action that uses it. Use **Earlier** to move an action up. An action under **Finish** runs only on success. A final call appears ahead of the ending.

Use **Add failure** to protect a person, keep a car intact, stay close to it or stop pursuers from reaching someone. Choose the target and write a reason. On failure the player gets another call with no payment, and can put it off with **Not now**. Opening and ending lines use the game's briefing cards. The first call at the start of a step is editable under Call on this step. A blank opening or ending uses the game's default dialogue.

## Walkthroughs and limits

[Edited instruction and field help](studio-jobs/01-audition.png) · [New briefing](studio-jobs/02-briefing.png) · [Wrong Number payout](studio-jobs/04-paid.png)

[Parcel positions](studio-jobs/02-parcels.png) · [Passenger pickup](studio-jobs/05-on-route.png) · [Harbor Circuit payout](studio-jobs/06-paid.png)

Both runs used a touch viewport and software WebGPU on the phone tier. The City drive peaked at 104 draws and 186,523 triangles. The new town took 30 taps plus form entries including the return to the editor, peaking at 54 draws and 57,041 triangles. Neither run created a pipeline from frame two onward. These counts do not measure phone frame rate.

The campaign keeps its existing mission rules. In custom play the clock runs on simulation ticks, so pausing stops deadlines. Named actors borrow existing traffic and crowd slots. A crowded scene may delay their appearance and a borrowed car may look different until taken. Keep simultaneous groups small. Boarding tracks the passenger inside the vehicle without a seated character model. A tow holds a fixed distance, and routes connect points with straight segments. Keep the path clear of walls. Existing scene hints and character body choices stay in the file. This panel does not direct ambient scenes or select character meshes.

After building the site, run these from the project directory.

```sh
node scripts/curbside-fields.mjs
node scripts/curbside-jobs.mjs --city
node scripts/curbside-jobs.mjs
node scripts/curbside-maker.mjs --models
```
