# Jobs, races and frenzies: every field

Open a town in Curbside Studio and tap **Activities**. Turn on **Field help** for the same hints beside the controls. **Check** finds unreachable destinations, actors due after their cue and deadlines that cannot be met. Tap a warning to return to the step. **Undo** restores the previous edit.

## Change a job

In the City, use **Set start** to move from the pavement to the lane at the central intersection. Select **Wrong Number** under Jobs. Change Reward to 817. Pick step 2 and set Destination x to 3.5 and Destination z to 38. Rewrite the instruction and the last opening line to request delivery up the street. Edit the ending too. Keep Activities open and tap **Test drive**. Take the call in landscape and drive the supplied sedan straight to the marker. **Edit town** returns to the same step. The original City file and campaign save stay separate.

In regular play a booth offers jobs assigned to it. A new job gets the first booth or a new one beside the start. A Test drive with a job selected offers that job directly. The selected race similarly goes first in the test copy. Changing a step's type retains its deadline, failure rules and actions. Check those actions before driving. Removing a person or vehicle still needed later will fail validation, so change the references first.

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

For **mayhem**, set a score and tap the centre of a scoring area or choose Score anywhere. For **destroy**, **knockOut** and **knockOutAll**, choose a car, a person or a group. The editor creates the first target. Add people or cars under Start actions and use Add target to include more in a group. Hitting an unrelated character does not count.

## Script a step

Use **Add start action** to place a car or person. Use their tag in later actions. A car can drive straight, follow a list of waypoints or pull another car. A person can walk to someone, board the player's car or get out. Put the spawn before the action that uses it. Use **Earlier** to move an action up. An action under **Finish** runs only on success. A final call appears ahead of the ending.

Use **Add failure** to protect a person, keep a car intact, stay close to it or stop pursuers from reaching someone. Choose the target and write a reason. On failure the player gets another call with no payment. Opening and ending lines use the game's briefing cards. The first call at the start of a step is editable under Call on this step. A blank opening or ending uses the game's default dialogue.

## Field guide

The numbers on repeated fields identify their step, action or line. Directions and distances are in map metres.

| Field | How to use it |
| --- | --- |
| Category | Pick jobs, races, frenzies, payphones or packages. |
| Activity | Select the item to edit and test. |
| Title | The briefing and results show this job title. |
| Reward | Set the first payment in cash, with half paid on replays. |
| Phone | Answer this phone to accept the job during normal play. |
| Step | Steps run from the first instruction to the last. |
| Step type | Changing the objective keeps the script, cast and time limit. |
| Instruction | Tell the player what to do next in at most 160 characters. |
| Seconds | Choose a positive survival time or 5 to 600 seconds for a frenzy. |
| Destination x | Set the east coordinate in metres, using a negative value for west. |
| Destination z | Set the vertical map coordinate in metres, increasing toward the bottom. |
| Score needed | Earn this many points during the mayhem step. |
| Area radius · m | Count points within this many metres of the centre or marked actor. |
| Reach · m | Choose the collection distance or allow at least seven metres for a destination. |
| Travel | Choose whether the player must arrive in a car. |
| Car health · % | Fail delivery if the required car drops below this percentage of full health. |
| Target | Pick a different actor for each target in the group. |
| Named target | Choose the actor the player must find or the car they must use. |
| Time limit · s (0 off) | Finish before this many seconds of play pass or use zero for no deadline. |
| Out of time | Show this message when time runs out. |
| Car supplied | Start the step with this vehicle model or leave the current one alone. |
| Police on arrival | Keep, clear or set the wanted level when the step starts. |
| voice | Choose a speaker already heard in this town. |
| speaker | Type a new speaker name or change the displayed one. |
| line | Write one line of dialogue in at most 160 characters. |
| Add failure | Choose an event that stops this job and offers a retry. |
| Car wrecked | Fail if this vehicle is destroyed. |
| Car damaged | Protect this vehicle from damage below the chosen health threshold. |
| Below health · % | Use 100 to fail after the first scratch. |
| Car left behind | After coming within 25 metres, stay within 90 metres of this car. |
| Person down | Keep this person conscious for the whole step. |
| Person reached | Keep all listed pursuers at least 1.5 metres away from this person. |
| Pursuer | Choose a person who must stay away from the protected character. |
| Reason | Explain what went wrong before the player tries again. |
| Add start action | Run this action when the step begins. |
| Add done action | Run this action only when the step succeeds. |
| paint | Enter a car colour as # followed by six hexadecimal digits. |
| shirt | Enter a shirt colour as # followed by six hexadecimal digits. |
| vehicle | Request a traffic model and use this car type when the player takes it. |
| heading · ° | Point the car down the map at zero degrees or right at 90. |
| wait · s | Wait this many seconds before driving. |
| Walk to | Choose a person for this character to approach. |
| delay · s | Wait this many seconds before walking. |
| stars | Set the wanted level immediately or clear it. |
| weapon | Give the player one pickup of ammunition for this weapon. |
| passenger | Choose who boards the player’s car or gets out beside it. |
| car | Choose the vehicle to drive or tow. |
| truck | Use another vehicle to pull the towed car. |
| speed · m/s | Set the speed in metres per second along the route or straight ahead. |
| Name | Give this street race a name players can recognise. |
| Checkpoint | Pick the start, a gate or the finish to locate or move it. |
| Goal | Choose the event that counts toward the frenzy. |
| Frenzy target | Set a whole number of events or the combo level to reach. |
| Gift | Choose a weapon pickup for the start of the frenzy. |

## Walkthroughs and limits

[Edited instruction and field help](studio-jobs/01-audition.png) · [New briefing](studio-jobs/02-briefing.png) · [Wrong Number payout](studio-jobs/04-paid.png)

[Parcel positions](studio-jobs/02-parcels.png) · [Passenger pickup](studio-jobs/05-on-route.png) · [Harbour Circuit payout](studio-jobs/06-paid.png)

Both runs used a touch viewport and software WebGPU on the phone tier. The City drive peaked at 104 draws and 186,523 triangles. The new town took 30 taps plus form entries including the return to the editor, peaking at 54 draws and 57,041 triangles. Neither run created a pipeline from frame two onward. These counts do not measure phone frame rate.

The campaign keeps its existing mission rules. In custom play the clock runs on simulation ticks, so pausing stops deadlines. Named actors borrow existing traffic and crowd slots. A crowded scene may delay their appearance and a borrowed car may look different until taken. Keep simultaneous groups small. Boarding tracks the passenger inside the vehicle without a seated character model. A tow holds a fixed distance, and routes connect points with straight segments. Keep the path clear of walls. Existing scene hints and character body choices stay in the file. This panel does not direct ambient scenes or select character meshes.

After building the site, run these from the project directory.

```sh
node scripts/curbside-fields.mjs
node scripts/curbside-jobs.mjs --city
node scripts/curbside-jobs.mjs
node scripts/curbside-maker.mjs --models
```
