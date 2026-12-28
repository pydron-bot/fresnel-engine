# Jobs, races and frenzies: every field

Look up a field of **Activities** in [the town editor](../../examples/studio/curbside.html). For a first town with a job, begin with [Make a town of your own](make-a-town.md).

Turn on **Field help** in the panel for the same sentences beside the controls.

## Steps of a job

A job is a list of up to 40 steps. **Add step** puts a new one after the step you picked. **Step type** says what the player has to do:

| Step type | It is done when the player |
| --- | --- |
| goto | reaches a place, on foot or by car. **Drive only** asks for a car |
| enter | gets into a car: any car, one model, or a car you placed |
| pickup | reaches a person you placed |
| collect | has picked up every parcel, in any order |
| deliver | brings the car to a place, with as much health left as you ask for |
| race | drives through every gate, in order |
| destroy | wrecks the cars you name |
| knockOut | knocks out one person you name |
| knockOutAll | knocks out everyone on a list |
| mayhem | scores enough points, anywhere or inside a circle |
| loseHeat | has no stars left |
| survive | stays alive for some seconds |

A new type keeps the talk, the cast, the deadline and the failures of the step. Look through them afterward.

A named car or person that is lost without the player's doing comes back at its place, so that the step can still be finished. A delivery car that is wrecked fails the job.

## Cast and talk

**Add start action** runs something as the step begins, and **Add done action** as it succeeds. The actions run from top to bottom. **Earlier** moves one up.

- **Car** and **Person** put somebody on the map under a name such as car1. Later actions and steps use that name, so place somebody before you use them.
- **Drive** sends a car off: along the points you tap, or along the streets if there are none. **Tow** hangs one car behind another.
- **Get in** and **Get out** move a person into and out of the player's car. Nobody is seen sitting in it.
- **Wanted level** and **Weapon** set the police on the player, or hand out a weapon.
- **Call** shows lines of talk while the player drives.

**Opening** and **Ending** are the talk on the card before and after the job. Without lines of your own the game writes one from the title.

## When a job fails

**Time limit** gives a step a deadline, and **Out of time** says what the player reads then. **Add failure** ends the job when a car is wrecked, damaged or left behind, or when a person is down or reached by the people you list. Each takes a reason.

After a failure the caller offers the job again from the first step. **Not now** puts it off, and the phone rings again later.

## Every field

Numbers behind a name tell the step, action or line it belongs to. Distances are in meters on the map.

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
| Destination x | Set the east coordinate in meters, using a negative value for west. |
| Destination z | Set the vertical map coordinate in meters, increasing toward the bottom. |
| Score needed | Earn this many points during the mayhem step. |
| Area radius · m | Count points within this many meters of the center or marked actor. |
| Reach · m | Choose the collection distance or allow at least seven meters for a destination. |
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
| Car left behind | After coming within 25 meters, stay within 90 meters of this car. |
| Person down | Keep this person conscious for the whole step. |
| Person reached | Keep all listed pursuers at least 1.5 meters away from this person. |
| Pursuer | Choose a person who must stay away from the protected character. |
| Reason | Explain what went wrong before the player tries again. |
| Add start action | Run this action when the step begins. |
| Add done action | Run this action only when the step succeeds. |
| paint | Enter a car color as # followed by six hexadecimal digits. |
| shirt | Enter a shirt color as # followed by six hexadecimal digits. |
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
| speed · m/s | Set the speed in meters per second along the route or, without one, along the streets. |
| Name | Give this street race a name players can recognize. |
| Checkpoint | Pick the start, a gate or the finish to locate or move it. |
| Goal | Choose the event that counts toward the frenzy. |
| Frenzy target | Set a whole number of events or the combo level to reach. |
| Gift | Choose a weapon pickup for the start of the frenzy. |

## What the game holds you to

- Named people and cars take the place of others in the street. In a crowded scene they can take a moment to appear. Keep groups small.
- A route goes straight from point to point. Keep it clear of walls.
- **Check** lists steps nobody can reach, cast that is missing or placed at sea, and deadlines too short for any car. It cannot tell whether a job is fun or fair: drive it.
- A town of the game keeps its own rules in the campaign. What is said here about lost cars, calls and **Not now** holds in your own towns and in test drives.
