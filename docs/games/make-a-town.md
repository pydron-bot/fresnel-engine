# Make a town of your own

You begin with one street by the sea. You add a road, a park, a shop and a job, and then you drive that job in Curbside. Later sections add talk, a deadline, a model of your own and a race. All of it happens in the browser, on a computer or a phone. You need no copy of the repository, and you write no code.

![The finished town in the editor: the street with START, a second road around a park, a shop above it, and a yellow dot where the job ends](../../examples/docs/pictures/make-town-plan.jpg)

## Begin with an empty sheet

1. Open [the town editor](../../examples/studio/curbside.html) and choose **New town**.
2. Type a name, for example Gull Point, and choose **Create town**.

You get a piece of land in the sea, and one street with a junction at each end. The mint dot is **START**: your car stands there and points to the right.

Every change is saved in this browser at once. ↶ and ↷ go back and forward through the last 16 changes. **+**, **−** and **Fit** change how much you see.

## Draw a road

1. Choose **Build**. It opens at **Roads**.
2. Tap the street, a little to the left of its middle. This is where the new road begins.
3. Tap twice on the open land above the street, to go up and then to the right. Then tap the street again, farther right.
4. Choose **Finish**.

The road is now joined to the street at both ends, and you can drive around the block. Did a tap go wrong? Before **Finish**, drag its dot, or choose **− Point**. Keep junctions at least 8 meters apart.

While **Build** is open, a drag on the map draws. To move the map instead, choose **Assets** first.

To change a road later, choose **Build** and pick the road in the **Road** list. The map shows which one it is. Drag its dots or tap it for a new bend, make it wider, or turn it into a bridge with **Bridge**. Then choose **Finish**. **Delete road** removes it, and **+ Road** begins a new one.

## Lay out a park

1. Choose **Land**, and set **Kind** to park.
2. Tap the four corners inside the block, one after the other around the edge.
3. Choose **Finish**.

For a beach or water, choose **+ Outline**, set another **Kind** and tap the corners. To reshape the coast, pick **shore · land** in the **Outline** list, drag its dots and choose **Finish**.

## Put up a shop

1. Choose **+ Building**, then tap the land above the new road.
2. **Inspector** opens. Set **Kind** to shop.
3. Set its height, walls, roof and sign, if you like. **Angle** turns it to face the road.

Trees, benches and lamps are under **Assets**. A **+** means the town has none yet: tap the name, then tap the map. **Place another** puts up the next one.

## Give the town a job

1. Choose **Activities**. The list at the top says **Jobs**. On a phone, scroll the panel below the map to see all of it.
2. Choose **Add job**, then tap the road in front of the shop. That is where the job sends you first. A town without a phone gets one beside START.
3. Write a **Title** and a **Reward**. Write in **Instruction** what the player should do.
4. Choose **Add step**, then tap the right end of the street. One list now says **2 · goto**: the second step, a place to drive to. **Step type**, the list below it, changes what the step is. There are twelve kinds: bring a car, pick somebody up, collect parcels, lose the police, wreck a car and more. [Every field](jobs-and-races.md) explains them, and **Field help** in the panel does too.

![Activities on a phone: the list with one job, Add job, and the job's title and reward](../../examples/docs/pictures/make-town-job.jpg)

## Drive it

1. Choose **Check**. It looks for a road that leads nowhere, a start inside a building, a place no car can reach, or a deadline no car can meet. A race gate has to stand on a road, or no more than 3 m beside it. Tap a line to see where it is. **No route or density warnings** means that it found nothing.
2. On a phone, turn it sideways. Choose **▶ Test drive**.
3. The phone beside your car rings at once. Read who calls and what it pays, and choose **TAKE THE JOB**. **Not now** puts the job off, and you can drive around first.
4. Drive to the marker in front of the shop, then on to the end of the street. The reward is yours.
5. **‹ Edit town**, beside the radar and in the pause menu, leads back to your map.

![The job in the game: your car at START beside a blue phone. The small map shows the way in yellow](../../examples/docs/pictures/make-town-drive.jpg)

A test drive begins from nothing every time. To keep your progress and money, open [Studio home](../../examples/studio/home.html) and choose **Play** at your town.

## Write the talk, and set a deadline

Go back to **Activities** and pick a step of your job. Everything below belongs to that step, except the opening and the ending: these belong to the whole job.

1. Choose **Add intro line**. Write who speaks, and what they say when the phone is answered. **Add outro line** does the same for the end of the job.
2. Choose **Add call line** for something the player hears while driving, at the beginning of this step.
3. Write 60 in **Time limit**. In **Out of time**, write what went wrong, for example "Missed the ferry". Zero takes the deadline away.
4. **Add start action** puts a person or a car on the map, sends the police after the player, or hands out a weapon. **Add failure** ends the job when a car is wrecked or somebody gets hurt.

After a failure the caller offers the job again, from its first step.

## Bring your own model

You can put up a building, a tree or anything else that is one GLB file. Take a still model, without a skeleton, with its pictures inside the file.

1. Choose **Assets**, then **Import GLB or world**, and pick the file. From a world made in Studio's **Worlds** you choose one model in a list.
2. Tap the map to place it. **Turn** and **Scale** are in **Inspector**.
3. **Solid · on** stops cars at a box around the whole model. Tap it for an arch or a gate that you want to drive through.
4. Write who made it, and under which license, in **Made by · license**. Whoever gets the town can read it there. **Check** reminds you while it is empty.

The game cannot read every GLB. Studio refuses these, and says why:

| | At most |
| --- | --- |
| One file | 1.49 MB |
| A picture in it | 2,048 pixels on a side, as PNG, JPEG, WebP or AVIF |
| Compression | None: no Draco, Meshopt or KTX2 |
| Models in a town | 64 different ones, in 256 places |
| The whole town file | 2 million characters. A model takes a third more room in it than on the disk |

A lamp or a camera inside the file is left out, and an animation stands still. **Check** warns when your models ask a lot of a phone.

## Add a race

1. In **Activities**, set the list at the top to **Races** and choose **Add race**.
2. Tap the finish on a road, at least 16 meters from START. Studio puts one gate halfway, in a straight line.
3. If that gate is not on a road, pick **Gate 1** in the list below the name. The map comes closer. Choose **Move on map** and tap the road. **Add checkpoint** puts one more gate after the one you picked.

While that race is still picked in the list, choose **▶ Test drive** and turn down the call with **Not now**. A yellow button at the left edge says **Start** and the name of the race. In **Play**, races are under **Pause**, **Story & Modes**, **Watch**, **Race**.

## Keep it, and give it away

The town lives in this browser only. Clear the browser's data and it is gone. **Export** saves it as one file, here `town-gull-point.json`. Keep that file.

On another phone or computer, open the editor, choose **Import** and pick the file. A friend can do the same with a file you send. The editor has room for one imported town at a time, and asks before it replaces the last one.

Do you have [a copy of the repository](../start/get-the-engine.md#work-in-the-repository)? Put the file in `examples/public/assets/curbside/maps/` and run `npm run dev`. This address, after the one it prints, starts the town at once:

```text
/studio/curbside.html?play=town-gull-point
```

## What it cannot do yet

- **Models that move.** Yours stand still. You cannot bring in a car or a person.
- **A place in the game's menu.** Your town is not on Curbside's world map, and no road leads to the other towns. [Add a place](../curbside-places.md#add-a-place) shows how a town becomes part of the game. That takes code.
- **Voices and scenes.** Talk is written, not spoken. Extras who only stand around, and what a person looks like, stay in the file: the editor has no field for them.
- **Turn the start.** The car always points to the right at first. Put START on a road that runs that way, or [write another heading](change-a-town.md#what-this-editor-cannot-do) into the exported file.
- **Know what is too much.** **Check** warns of a very crowded block, but it does not measure the speed of your phone. Drive the town on the slowest device you care about.

[Jobs, races and frenzies: every field](jobs-and-races.md) lists what a job can do. [Every control, and how it is tested](../roadmap/curbside-maker.md) has the details of the map. To change a town that is already in the game, see [Change a Curbside town](change-a-town.md).
