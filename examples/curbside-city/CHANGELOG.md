# Curbside

## [0.124.0] - 2027-01-02 — Shorter stops

- The first touch no longer makes the sound: that is ready behind the title.
- On the way to the next town its sky, its signs, its pictures and the player's motions are made ready in smaller pieces or beside the game.
- The first spike strip and the fanfares no longer hold a picture up in play.
- Unpacked pictures are let go of once the graphics card has them.
- On a computer, a busy processor no longer passes for a busy graphics card: the picture isn't made coarser for it.

## [0.123.1] - 2027-01-02 — Fire inside the smoke

- On Ultra a burning car shows flames inside its smoke, where there was a gray box. The smoke of a blast clears by itself, and fire burns at its own speed at every frame rate.
- High and Ultra no longer copy the whole picture for effects that aren't on screen.

## [0.123.0] - 2027-01-02 — In and out like people do

- Getting out of a car: one leg out, the head ducked under the roof, up, the other leg, and a walk away from the door before it shuts. Somebody in a hurry does all that three times as fast: move the stick or aim.
- Vans, pickups and police trucks are climbed into and out of: a foot on the step, a hand on the wheel and one on the roof's edge. Their cabins are really open too, with a step in the doorway. Buses, campers, ambulances, trucks and the lowest sports cars stay as they were.
- An open door no longer shows a strip of the car's side by the front wheel, nor a shelf across the doorway at the height of the windows.
- When the game can't be loaded, a card says so and offers to load it again.

## [0.122.3] - 2027-01-01 — Be the dock worker

- To try in Port Sterling, on the web page only: `?visit=1&me=worker` makes the dock worker the player.
- Choosing Ultra no longer holds the picture for so long. Its volumetric fire is made ready while you drive on.
- The debug report names a change of quality and what it spent its time on.

## [0.122.2] - 2027-01-01 — A whole road on the Skyway

- Palmera: the Skyway's road had a hole where it leaves the land for the long bridge. The sea showed through, at any time of day, and traffic looked as if it stood in front of a gap. The road is whole now along its full length.

## [0.122.1] - 2027-01-01 — Visitors on the quay

- To try in Port Sterling, on the web page only: `?visit=1` brings a dock worker who talks, his dog and an old cannon, made in a new way.

## [0.122.0] - 2027-01-01 — A port at work

- Port Sterling: tire marks, patched asphalt, oil stains, moss and torn posters.
- Rain lights up in headlights at night. Not on a phone.

## [0.121.4] - 2027-01-01 — Two things to try on the road

- `?shimmer=1`: hot air over dry roads at midday.
- `?beamRain=1`: rain that lights up in headlights at night. Not on a phone.

## [0.121.3] - 2027-01-01 — Smaller steps into the next town

- The next town's people, signs, pictures and first frames are made ready in smaller steps, so the picture holds still for less time on the way there.
- To try in Port Sterling: `?decals=1` adds road repairs, tire prints, oil, moss and torn posters.

## [0.121.2] - 2027-01-01 — Shaders beside the game

- On an iPhone each new shader stopped the picture for up to a second. A worker now makes it first, and the game takes the finished one.
- The next towns' shaders are made while you drive, and a first start no longer waits for them behind the loading screen.
- The report in Settings has a line about it: how many were made beside the page, and the longest the page then needed. `?shaderWorkers=0` turns it off.

## [0.121.1] - 2027-01-01 — Less to load

- The sheet of car stickers is a smaller download with exactly the same pixels.

## [0.121.0] - 2027-01-01 — Into the car like a person

- Getting into a car looks like it does in life: a leg in, down into the seat, the head under the roof, the other leg in, the door shut, hands on the wheel. Worked out from a video clip. It takes about a second longer; touch the pedals and you are in at once, as before.
- A car's front door now opens onto a real cabin with seats, floor and wheel. Until now there was a dark picture behind it. Both are for all low cars; vans, pickups and trucks are got into as before.
- The gun is put away at the door.
- Knocked out, or picking a perk, the game stood still for a second or more, several times over, on an iPhone. It was getting the next towns' materials ready, and took lying in the street for a calm moment. It did the same beside a street they had only stopped in, for up to 3.5 seconds. It now leaves that for menus, and for when nobody has touched or turned the phone for twenty seconds.
- Press the door button a moment too soon, still a step from the car or not quite out of the last one, and it now opens as soon as it can.
- Road materials are lighter to get ready on a phone, and the start waits for the graphics only when they have fallen behind.
- The first start of 0.120.0 took an iPhone almost two minutes. It had to make every material anew, two at a time, while the part of the game that does this ahead stood waiting. Both now work together, this town's materials first. Whether that is quicker on a phone isn't known: on the test computer the whole start takes as long as before. So the loading screen now says when a start is the slow one after an update.
- Before a town is shown, the materials for its first road are ready, and on later starts those of all the towns next door too. Fewer are left to be made on the way.
- Stains, cracks and old paint in Port Sterling are there to look at with `?decals=1` in the address. Off until their look is decided.

## [0.120.0] - 2026-12-31 — On three.js r188

**The new three.js underneath.** The picture was matched to the old one in every town, by day, by night and in the rain. On a Quadro P1000 no town runs slower.

- Preparing materials in the background waits while the graphics have other work. The longest wait on the way from The City to Port Sterling went from 0.48 to 0.27 seconds on that card. The price is a first start that takes up to two seconds longer there.
- An iPhone's browser was measured to shut the graphics down after about three seconds of work in line, and to refuse them for a moment after that. When the game starts again after such a stop, it now asks for WebGPU for up to five seconds before it goes on with the older WebGL 2, and the report says which it was.
- On a phone the town you leave now goes before the next one is built. Until now the page kept most of it until you had arrived. On the test computer the most memory in use from The City to Port Sterling went from 352 to 306 MB.
- Now and then a town you had left stayed in memory whole, through what its page had lent the browser while it was being prepared. Its page is now cut loose as soon as it is on screen.
- Picking a place on the map, or being put somewhere by a job, just as the road to the next town started over could put the car 90 meters beside that place. It no longer does.
- While a town is being prepared, a phone no longer keeps a second copy of the shapes and pictures the graphics already have.
- If a town can't be loaded, the game says so and offers to try again. It goes on by itself when the connection is back.
- After rain the streets dry in patches: tire tracks first, then the open road, gutters and puddles last. It shows best at night under the lamps.
- New in Settings on screens that can show it: brighter lights (HDR), soft or full. Off by default.
- Not tried on a real phone yet.

## [0.119.3] - 2026-12-31 — The sky's light, a step at a time

**The longest line for the graphics came from the sky.** On a real graphics card, lighting a town by its sky was 32 pieces of work sent at once, and the last of them waited up to two seconds. A slower phone could come near the three seconds after which Safari shuts the graphics down.

- The light of the sky is now made one step at a time, each after the last is done, at the first start and on the way to the next town. It looks the same.
- 0.119.2 never went out on its own and comes with this one. Its tests stopped at a dented car on a phone: the page had let go of shapes that still change. It now lets go only of those that never do: curbs, paving and stars.
- Not tried on a real phone yet, and it isn't proven that this is what stopped the game.

## [0.119.2] - 2026-12-31 — A quarter less memory on a phone

**A town took 400 MB on a phone.** Counted on the test computer, The City now takes about 300, and the most at any moment of a crossing is 400 instead of 490.

- On an iPhone or iPad the game no longer hands the graphics a whole town at once. Safari shuts them down when they fall three seconds behind, and an iPhone's reports had waits of 3.1 and 3.4 seconds. That may be what stopped the game on the way to a third town; it isn't proven.
- If the game is cut short, the report in the menu now says how: closed by the device or its graphics stopped, in which town, at which step, and how far the graphics were behind. An iPhone was measured to give a page 1.9 GB, so memory alone doesn't explain it.
- What the graphics chip already has is no longer kept a second time by the page.
- The models are unpacked one after another instead of all at once. They still arrive together, so the start takes about a second longer at most.
- Street furniture seen close is drawn from pictures half as wide on a phone.
- Computers keep everything as it was, but for ground maps and curbs, which take less room for the same picture.
- Not tried on a real phone yet.

## [0.119.1] - 2026-12-31 — One town at a time on an iPhone

**An iPhone closed the game on the way to the third town, and 0.118.1 did not cure it.** Counted whole this time, with shapes, code and every texture: one town takes about 400 MB, and two at once took 660. Now the most held at any moment is one town.

- On an iPhone the town you leave goes before the next one comes. The crossing is a short card in the mist instead of a road that runs on. Computers, iPads and Android devices with memory to spare keep the seamless road.
- While the next town was loading, the last one was still kept whole in memory, twice over: by the page, and by the lens flares of a town with hills. It isn't any more.
- If the device closes the game all the same, it opens again where you were, with the same car, health and stars, and says so. A job under way is lost. It does so once: closed again soon after, it opens at the title.
- Not tried on a real phone yet.

## [0.119.0] - 2026-12-31 — A shorter start, and streets that answer

**Less to prepare before you drive.** On a phone The City needs 120 kinds of drawing instead of 162, and less than half the shader text. On the test computer the towns came 0.5 to 3 seconds sooner; how much an iPhone gains is not measured yet.

- The radio breaks up in a tunnel, walls answer the street, and music comes from next door behind the pause sheet.
- On a phone, small things are drawn more simply: glowing signs, and no dust in the air.
- Not tried on a real phone yet.

## [0.118.1] - 2026-12-31 — The town you leave is really gone

**An iPhone stopped the graphics on the way to the third town.** The town you had left stayed in memory whole, so the third came on top of two others.

- What a town takes up is let go once you have left it, also what it shared with the next one.
- The next town is not begun before the last one has gone.
- Stopping behind a bridge no longer builds the town you have just come from once more.
- Not tried on a real phone yet.

## [0.118.0] - 2026-12-30 — No standing still on the way to the next town

**An iPhone stood still up to four seconds at a time on the bridge to Port Sterling.** Ground, walls, walks, containers and buildings had new shaders since 0.115.0, and the book that prepares them was not written again. It is now, and a release fails when one of its large shaders is missing.

- At the title the shaders of the other neighboring towns are prepared again once nobody has touched the screen for four seconds.
- Building the next town behind the one you play takes shorter turns: its coast, its lights and what is cut away in front of the camera.
- The performance report says how long the start took, on what, and how well the book of shaders fits.
- Not tried on a real phone yet.

## [0.117.0] - 2026-12-30 — Better things to stand beside

**Street furniture is detailed up close.** Benches, bins, recycling bins, dumpsters, parking meters and drink machines change to finer models within 28 meters on a phone and 38 on a computer. They still fall over as before. Six models by Horrd, CC0.

- Port Sterling: rain streaks, rust below the seams and moss at the foot of containers and cranes.
- Measured on a Quadro P1000 at the phone setting: 4 more draws, 2,000 more triangles, 0.1 ms more per picture.
- Not tried on a real phone yet.

## [0.116.0] - 2026-12-30 — Real grass at Test Lake

**Lawns are lawns now.** Around the houses the grass is short and closed, by the water it is a meadow of single blades with flowers, and the ground beneath has the same green. A phone draws it too, with fewer blades.

- Ultra with WebGPU: fire and explosions near you have real volume, with smoke that rises and shades itself. When the graphics card gets too slow, they go back to the usual fire on their own.
- Northridge's shops have signs one can read from the street, and shelves behind the glass by day.
- Northpass's waterfall is no longer plain white.
- People standing still no longer smear on High.
- Changing the window's size on Ultra no longer stops the picture for a moment.
- Not tried on a real phone yet.

## [0.115.0] - 2026-12-29 — A sixth off the start

**A phone gets on the road about a sixth sooner.** Measured on a computer with its processor slowed four times, in a phone's size, five starts each: 29.8 seconds instead of 35.6 on the first visit, 27.7 instead of 33.3 on the next. The picture is the same.

- 39 of the 206 surfaces that were prepared at the start were prepared twice or in several nearly equal kinds. They now share one.
- The moon, the clouds, bark, leaves, shore and the shadows under things are worked out by quicker ways that give the very same result.
- Pictures for awnings, signs, spray and smoke go to the graphics chip before the first frame needs them.
- Not tried on a real phone yet.

## [0.114.0] - 2026-12-28 — Sooner on the road, smoother into town

**The start on a phone is shorter, and arriving in the next town is smoother.** Measured on a computer with its processor slowed four times, in a phone's size: 4 % less time until one can drive on the first visit, 11 % on the next (corrected; 13 and 23 % were measured with plainer cars than the game shows). The worst frame of the way from the City to Port Sterling is 67 ms instead of 150 at full speed, and 283 instead of 383 slowed.

- A phone no longer prepares the big clouds, which only strong computers draw.
- The cars, the effects and the models are fetched while the town is being built, not after it.
- The first touch no longer builds the music, the radio and the siren in one go, and the shaders of the neighboring towns wait until the title is left.
- On arrival the picture changes its size once at most. It changed four times: the town left behind still listened, and the new one began with a size of its own.
- The next town's pictures go to the graphics chip beforehand and in smaller pieces, those of awnings, signs and spray too.
- The sky's light is no longer made twice on arrival.
- Not tried on a real phone yet.

## [0.113.2] - 2026-12-28 — A phone on High is still a phone

**A phone set to High could be closed by the system on the road between two towns.** Near a road out, the next town is built while the last one still plays. On High the game took an iPhone for a computer and gave the two towns four times the memory it should.

- How much memory two towns may take goes by the device now, not by the picture quality. Where there isn't enough, the towns come one after the other, with a loading screen.
- If a phone or tablet closes the game in the middle of play on a level heavier than its own, the next start is on Automatic again and says why.
- When a level you chose is too slow for your phone, the game says so once, and where to change it.
- The report in Settings says which picture quality was chosen, and whether the last visit ended that way.
- An iPhone counts as a phone also with a mouse or a controller.
- Found in a report from an iPhone. The mend has not been tried on one yet.

## [0.113.1] - 2026-12-28 — Drive off at once

**Drive off at once.** The first road out of the town you begin in is prepared first now, behind the loading screen. Setting off from the City to Port Sterling without a rest met 13 shaders on the way before, and held the car for 11 seconds in our test. Now it meets none, there and back.

- Driven on a computer without a graphics card. Nobody has driven it on an iPhone yet.

## [0.113.0] - 2026-12-28 — Towns without the wait

**Driving from town to town on a phone no longer waits for shaders.** An iPhone shows nothing while it prepares one, up to two seconds each, and the road from the City to Port Sterling met 23 of them, 41 on the way back.

- They are prepared behind the loading screen now, and then whenever nothing moves: on the title, in the pause menu, on the map, or standing still. What was prepared once stays for as long as the game is open.
- After such a rest there are none left between the City, Port Sterling, Palmera, Low Key and Northridge (two were met on the way from Palmera to Low Key and into Northpass, before the last mend).
- **Limit:** whoever drives off at once still meets 13 on the first way out. By our reckoning a phone needs about 20 seconds of rest if you begin in the City, 50 in Port Sterling and 80 in Low Key, all at once or in pieces.
- Measured on a desktop at a phone's pace. Nobody has driven it on an iPhone yet.

## [0.112.0] - 2026-12-27 — Real clouds, and jobs that wait for a race

**Real clouds.** On High and Ultra the clouds have depth: they drift over the town, dim the sun, and their shadows cross the streets. In a storm they hang low and dark. (With WebGPU; phones keep the painted sky.)

**Races and jobs.** You can race with a job open: the race keeps its gates, and the job waits with its marker and time as you left it.

**Names on the roofs** in Northridge and Northpass are no longer sunk into them, and roof names are dark enough to read by day.

**Your own towns.** Towns made in Studio can have your own models and every kind of job, with cast, talk and deadlines. **Not now** puts a call off.

## [0.111.1] - 2026-12-27 — Names on the roofs

**Names on the roofs.** The boards on the roofs of Low Key, Northridge, Test Lake, Port Sterling and Northpass were upside down and carried another shop's name. Now each shows its own, the right way up.

**Awnings in The City** show what their shop sells, and their stripes and hem follow the awning.

On every quality level.

## [0.111.0] - 2026-12-27 — Lighter to draw

**The same picture for less work.** The sky is worked out only where nearly everything else has left it free, and mist, police lights, puddles and snow cost nothing while there are none. It should help most on High and Ultra. The gain was not measured again after the last corrections.

**Fixed.** A day that ended at the very moment you drove into the next town was not counted.

On every quality level. Not timed on a real phone.

## [0.110.0] - 2026-12-27 — The road ahead

**Shorter pauses on the road.** While you drive towards the next town, it gets ready in smaller steps. The game should stop less on the way, most of all towards Palmera and Northpass. The towns look the same as before.

**A town of your own.** In [Curbside Studio](https://deeek.org/fresnel-engine/studio/curbside.html), **New town** starts from an empty sheet: draw streets, land and districts, place houses, add jobs and races, and drive through it in the real game. A small town gets a crowd that fits its streets.

On every quality level. Not timed on a real phone.

## [0.109.0] - 2026-12-27 — Wet streets

**Wet streets mirror what stands on them.** After rain, tail lights, cars, people, lamp posts and lit shop windows show in the road. This is on Ultra, in a browser with WebGPU, in the chase and first-person views. The top-down view stays as it was. If your machine gets too slow, the reflections fade out by themselves.

**Changing the picture quality** while tire tracks are fading no longer causes a graphics error.

## [0.108.0] - 2026-12-27 — Tracks

**Tire tracks and footprints.** Sand, snow, grass and dirt keep the marks of whoever passes: your car, the police, traffic, people on foot, and a boat pulled up on the beach. Tracks fade by themselves, and fresh snow fills them up. Streets, sidewalks and tiles stay clean, and nothing marks the ground under water.

**Every vehicle leaves its own.** Cars leave two tracks, scooters and police motorbikes one, the snowmobile a wide trail.

On every quality level.

## [0.107.0] - 2026-12-26 — Small lights

**Rooms behind the windows.** Shops and houses in Low Key, Northridge and Port Sterling have real depth behind the glass, by day and at night, with shelves, lamps and here and there a television. By day the glass still mirrors the sky. In a power cut they go dark.

**Lamps glow in rain and mist.** At night a soft halo stands round the street lamps when it rains or the mist rolls in.

**Rainbows.** Now and then, when a shower clears under a low sun, look the other way.

**Snow glitters** in the light of the sun, and at night in the moon's.

**Night skies without steps.** Dark skies fade smoothly instead of in bands.

## [0.106.2] - 2026-12-26 — Less work in every frame

**Less work in every frame.** The game hands the graphics chip about half as much while you drive through The City and Port Sterling, and makes and throws away about half as much in memory. Crowds, street furniture and the police behind you were the largest parts. The aim is fewer small hitches on a phone. The picture and the handling stay the same.

**The travel picture stands still for less time.** When the graphics chip falls behind while a town loads, the game waits for it before it hands over more. On a slow device the whole wait can grow a little.

## [0.106.1] - 2026-12-26 — Smoother between towns

**Shorter hitches on the way to the next town.** The game gets the next town ready in smaller pieces while you drive, and clears away the one you left little by little. Turning back on the road gives all of that memory back.

**A clearer performance report.** It now tells whether the game or the graphics chip held up a slow moment, what was being made ready then, and how long the sound took to open at your first touch. You find it under Pause, Settings, About.

## [0.106.0] - 2026-12-26 — To pieces

**Benches, café tables and beach loungers break.** Drive into one and it comes apart where you hit it. The pieces fall, tumble and lie where they land. Drive down a row of loungers and you leave a trail behind you. A stronger computer shows more and smaller pieces than a phone.

**Mended.** After a trip to another town, choosing another picture quality could leave the game standing still.

## [0.105.0] - 2026-12-26 — Light in the lens

**Light in the lens.** The low sun, oncoming headlights and street lamps in the rain glare and bloom. A house or a car in front hides the glare.

**Picture quality.** On a computer, choose Automatic, Low, Medium, High or Ultra in Settings, Display. Automatic finds out what your computer runs smoothly and stays with it. It gives up motion blur and far detail first and sharpness last. On High and Ultra, shadows reach further ahead. On a phone, Automatic is the lightest and smoothest choice.

**Changing the quality** keeps the last picture on the screen until the new one is ready. Until now the screen went black.

**Mended.** White lines flickered across the road on the long bridges. A town you picked on the map right after changing the quality could come up on the old one.

## [0.104.0] - 2026-12-26 — In by the door

**You get in and out by the door.** You run to the car, take the handle, open the door and climb in. You get out past the open door and it shuts behind you. A driver you throw out leaves by the same door, and so do the police. Press a pedal on the way in and you are at the wheel at once.

**Feet stay on the ground.** They no longer sink into the pavement or slide along it. You start, stop, turn and go up kerbs in steps, look where you are going, and lower a gun you don't use. Your shadow stays under you.

**Arrests are shown.** Officers take you out of the car, and you kneel in handcuffs. Until now everybody just stood still.

**People near you** turn to look, stop in steps and step aside when somebody bumps into them. The police climb out of their cars and no longer appear beside them.

**Mended.** Somebody who was knocked down vanished for a moment. You floated while getting up from a fall.

## [0.103.0] - 2026-12-26 — Hear where things are

**You hear where things are.** Sirens, passing cars, horns, crashes, the helicopter, boats, bars, brooks and the sea come from their own side, get quieter further off, change pitch as they pass, and are muffled behind buildings. Settings, Audio, "3D sound" turns it off.

**Towns from the world map** get ready faster. While the travel picture covers the screen, all the time goes to the next town, and the bar follows the work.

**Steadier driving.** The next town is built in smaller pieces. One that has been begun is kept for a while when you turn away from its road, and street textures, foam, boats and wind are prepared once for all towns. A phone that cannot hold the full picture tries it again less often.

**More life on the water.** Mirror Lake in Northpass has boats at its jetties. Out at sea you meet an angler, a sailing boat, somebody in a hurry, and the coastguard, who picks up swimmers and brings them ashore. The big map shows where boats lie. At a helm the hand brake is STOP, a hard stop, and together with the gas it is TURN, a hard turn. Palmera's yachts and the lake's jetties and canoes are solid. Swimmers lie forward and no longer hold a pistol.

**Weak connection.** A download that falls silent is asked for again, and one that a town you turned away from had begun is no longer lost.

**Mended.** A boat race that never ended. Boats that steered across the shore or pushed along a quay. Police launches that lost sight of you too early, circled behind piers, or slowed down for every moored boat.

## [0.102.5] - 2026-12-26 — Bridges that hold

**Palmera's bridges.** The pavements of its seven humped bridges were open water: a car that left the road there sank through the bridge. They have a floor now, from wall to wall, and you can drive and walk on all of it.

**Lightning on High and Ultra** no longer turns the whole sky, the horizon and the waves white. Phones look as before. No more than three strikes come within a second, on any device.

## [0.102.4] - 2026-12-26 — Steadier driving

**Less stutter while driving about.** The game got the next town ready behind you whenever a bridge was near, and between two bridges it kept throwing one half-built town away to begin the other. That was nearly always so in Port Sterling and along The City's seafront. Now it begins only when you are on your way out, stays with one town, and takes smaller bites of each frame. If you turn off, the work waits. The price: if you drive to another town without stopping, the road through the fog can take some seconds longer.

**A Performance report.** Pause, Settings, About, "Performance report", Copy. The text says where the game ran slowly, when and why, in every town of your drive. "Session file" shares or saves the whole recording. Both work from an iPhone's Home Screen. Nothing is sent anywhere unless you send it.

**Pause, map, view and talk** answer like the phone's own buttons. A thumb may roll, stay long or land a little beside the button, also while the other thumb steers. The button lights up at once. A thumb that steers past presses nothing.

**From an iPhone's Home Screen, held sideways,** the top row sits a little lower, because iOS keeps touches at the very top edge for itself.

## [0.102.3] - 2026-12-25 — Lights over calm water

**The City's lights from the water.** At night its street lamps are separate small lights again. They ran together into one blinding bar along the horizon. Lamps behind houses are hidden.

**Storms at sea.** The haze has the grey of the clouds, so the far sea passes evenly into the sky at every hour, and in lightning too. Port Sterling had a bright blue band there.

**A car that ends up in the sea** goes on sinking after you get out, and waits for you where the map starts. It used to stand on the water.

**Driving to another town** should stutter less. The next town's land and roads are built in smaller pieces while you drive, and more shaders are used again instead of being built twice.

## [0.102.2] - 2026-12-25 — Buttons where you press them

**Buttons on an iPhone's Home Screen.** After the phone was turned upright and back, a press could land about one button's height below the button you touched. The game now lines its touches up again several times after every turn and every return to it. It waits while you are holding a stick or a pedal.

## [0.102.1] - 2026-12-25 — Neon in wet streets

**Neon in wet streets.** In the City at night, signs shine in the wet road again. Since December 24 the paving had covered their light. High and Ultra now show it as strongly as a phone does.

**People stand on their shadows again** in the City, Low Key, Test Lake and Port Sterling, for the same reason.

**Ultra** is clear by day: a grey haze that nobody planned is gone. High and Ultra no longer prepare reflections that had nothing to show.

## [0.102.0] - 2026-12-25 — Out on the water

**Boats.** The coasts of Low Key, Palmera, Port Sterling, Test Lake and the City have boats to take: Rescue Seven from Storm Rescue, a speedboat, a jet ski, a fishing boat and the police launch. Climb aboard from a pier or out of the water, throw the crew off, and steer like a car. Race round the buoys or bring people ashore. Boats ride the waves, can be wrecked, and are still there when you come back. Jump off and yours stops nearby.

**The sea.** The water from Storm Rescue lies around the towns: calm on a clear day, high and grey in a storm, dark at night. Swimmers go up and down with the waves. Far out, the sea slows your boat and tells you to turn back.

**Roads over the water.** The bridges between towns have real decks, feet, lamps and rails. A rail holds a slow bump. Hit it hard enough and you go through, into the sea.

**Closer up.** Roads show stones, tyre tracks and seams. Sun shadows have softer edges. The glow under your car is dimmer at night, so you see the road.

**Fixed.** The camera keeps its height on hills and no longer drops under Palmera's piers. Whoever walks on a pier stands on its planks.

## [0.101.2] - 2026-12-25 — On the road sooner

There is less to wait for before you drive, on phones and on High. On High at night, the shadows your headlights throw cost a little less.

## [0.101.1] - 2026-12-25 — Controls where your thumbs are

The joystick comes up exactly under your thumb and at rest, except right at the edge of the screen. The pedals answer out to the edges of the screen, and the round buttons a little past their rims.

## [0.101.0] - 2026-12-25 — Lights Out

The power fails in the City, one district after the other, until only headlights are left. In **Lights Out** you stop a van that drives without lights, then switch on five substations before the time runs out. A payphone offers the job at night once side work is open. After that it is under Activities.

Cars have real headlights now: yours and the nearest others light the road, walls and people in front of them, in every town. Press L for high beams. On the High setting your beams throw shadows. A broken lamp stays dark.

Driving through shallow water leaves broken foam and spray instead of a smooth wave, and wet tracks on the way out. The sea no longer glows at night.

The next town could stop getting ready while you drove towards it, and the drive ended in a wait. That is fixed.

## [0.100.2] - 2026-12-25 — Nothing missing after a bad connection

A file that fails to arrive is asked for again, and a download that breaks off goes on where it stopped. Before, one lost answer could leave people, weapons or props missing until you started the game again.

On phones, a crowd round an accident costs less to draw, and so does a night sky.

## [0.100.1] - 2026-12-25 — Curbside as an app

Curbside tells you how to install it. **Install** on the title screen opens your browser's dialog, or shows the steps on an iPhone, iPad or Mac. The title screen counts along while the game is saved, and the version history says when it is ready to play offline.

Opened sideways from an iPhone's Home Screen, the game fills the whole screen. A newly added icon opens with Curbside's own picture instead of a white screen.

## [0.100.0] - 2026-12-25 — Northpass, Palmera, and the roads between

Two new places. Northpass is a national park in the mountains: old forest, waterfalls, hot springs, a gorge bridge, a small town with shops and murals, and stars you can see. Palmera is a resort by the sea: pastel hotels, neon, a fairground with a big wheel, piers, canals and a long beach. Each has its own jobs, After Hours races, sounds and theme.

The towns are joined by road. Drive out of one over a foggy bridge or through a pass, and you come out in the next, in the same car at the same speed with the same song, and with the police still behind you. The next place is built while you drive. Test Lake stays on its own.

Things happen whether or not you look for them: a van robbery, a runaway truck, a burst water main, a carnival, an escaped ostrich, a waterspout, a fog bank and a car with nobody in it. Many can be joined, stopped or simply watched. The car radio reports what really happened, and people remember. To pick one and watch it from the air, choose **Observe** in the pause menu.

The town's day shows more: boards put out at opening time, umbrellas, briefcases at rush hour, people filming trouble from a distance. The music follows what happens in the street and marks your arrival by road.

Roads can climb hills now, distant land has shape, and the sun and sky light changes without a hitch.

## [0.99.36] - 2026-12-25 — Sticks that let go, and a new northern sky

The sticks no longer get stuck: if the phone loses track of a finger, your next touch frees the stick. They also stay clear of the radar and the buttons. On phones the camera, map, pause and talk buttons now sit two by two.

Northridge's aurora hangs in the sky as folded curtains, green below and violet above. Its brightness travels along the folds, clouds pass in front of it and it colours the light on the ground a little. Stars are small round points in every place, each with its own brightness and colour, and an overcast hides nearly all of them.

Traffic no longer drives through the barriers of a closed road. Cars turn round before them, one at a time. The barriers are solid along the whole row, and the barrels in front of them fly when you hit them. Tow trucks and ambulances no longer stand for ever behind a parked car.

Leaves and litter lie on the street until a gust or a passing car lifts them, and then glide down again. They used to bob up and down in the air.

## [0.99.35] - 2026-12-24 — Streets that stay lit, on the whole screen

Streets, walls and cars could turn black on an iPhone until the game was opened again. The game now checks that the light for shiny surfaces reached the graphics chip and sends it again if it did not. Even then nothing is drawn black.

Opened from an iPhone's Home Screen and turned, the game fills the whole screen. The black strip along the top is gone.

## [0.99.34] - 2026-12-24 — Music all over town

Every song on the radio is now its own piece: 36 of them on nine stations, with verses, breakdowns and endings. Two stations are new: CALOR 101.7 plays Latin house and HIGH PASS 90.3 plays folk and ambient. Songs keep going while you are away, so you tune in part way through. The game remembers your station.

Turn the radio off or get out, and each place has a theme, with versions for day, dusk, night and rain. Stars, chases, races and jobs add layers to it, and they drop away when things calm down. Passing, failing, getting wasted or busted and near misses each have a short tune of their own. The last three seconds against the clock are counted out.

The radio is in the car: muffled from outside, open on a bike and lost in tunnels. Get out and it plays on until you walk away.

Music makes room for voices, the police scanner and explosions. Settings has volumes for the car radio, the score, effects and voices, and a switch for music when paused.

Opening Settings with a tap no longer moves a volume slider that appears under your finger.

## [0.99.33] - 2026-12-24 — Updates that just start

The offline edition now opens the newest version it has downloaded every time you launch it, even if another Curbside window is still open. That window carries on with the version it started with.

Raindrops close to the camera are finer and fade out, so they no longer cross the picture as pale bars.

## [0.99.32] - 2026-12-24 — A new front seat

The whole interface is new. The title plays over the live streets of the place you picked, with a slow camera that moves from corner to corner. Places are now on a world map with the roads between them, the time, the weather and how much you have done in each. Palmera and Northpass are on it too, with their roads still closed.

While you drive, speed, health, score and weapon show when they matter and fade when they don't. The radar has moved up out of your thumb's way. The town map is drawn from the real streets and buildings: drag it, pinch it, set a route or go straight there. Every marker has its own letter and shape, so you never have to tell them apart by colour.

Pause, settings, the shop, jobs, progress, dialogue, After Hours and Observe share one look, work with touch, keys or a gamepad, and fit small phones, tablets and ultrawide screens. Settings has text size, subtitles, colour-blind safe markers, reduced motion and how much to show while driving. Menus have sounds of their own, in key with the radio.

## [0.99.31] - 2026-12-24 — Real trees

Every map has new trees and plants. Northridge's woods are spruce, fir and pine with ferns, boulders and fallen logs underneath. The City's parks have broadleaf trees, clipped hedges and flowering shrubs. Low Key has proper palms, cypresses and flame trees, and gardens along its houses. Port Sterling has grass and trees on its verges.

Leaves move with the wind and catch the light, and snow settles on Northridge's branches. New trunks, boulders, logs and hedges are solid.

In the views we compared, most have fewer triangles to draw on phones than before.

## [0.99.30] - 2026-12-24 — Your progress is safer

Each map keeps its own packages, exports and gang respect. Before, what you had on the last map showed up on the next one and was saved there. Cash, upgrades, jobs and frenzies still come with you. Maps that were already mixed stay as they are.

Money and respect are saved within about a second, so a crash costs you little.

Going back to an older version no longer drops unlocks, perks or records a newer one added. A damaged wallet or After Hours record is copied before the game starts a new one, if the browser has room. A backup from a newer Curbside says so.

## [0.99.29] - 2026-12-24 — Two thumbs

The camera button, and every other button, answers a second thumb while you hold the accelerator or the stick.

The game pauses when you switch away, and asks you to turn the phone if you open it upright. Sound comes back after a call.

If your phone takes the graphics away in the background, Curbside waits until you come back, then picks up where you were, even when loading is slow. If it happens twice in a row, choose between starting again and lighter graphics. Both bring you back where you were.

## [0.99.28] - 2026-12-24 — Your runs, replayed

Replay shows your own After Hours runs again. Since December 20 it had looked for them in the wrong place and showed the example route instead. The runs themselves were saved all along: open Replay and your fastest are there.

## [0.99.27] - 2026-12-23 — Lighter traffic

Cars, people and police take much less of the processor, most of all in busy streets. That leaves more of each frame for the picture, and fewer pauses while memory is tidied up. Everyone drives and walks as they did.

## [0.99.26] - 2026-12-23 — Room for more

A busy street is much less work to draw on phones. People, dogs, props and flying glass are skipped until they come into view. Kerbs, street furniture, shop signs and each weapon are now a single piece instead of many, and the streets look as they did.

Dogs and wildlife have their coats back: they had all turned white.

## [0.99.25] - 2026-12-23 — Words in the street

Drivers get out after a real crash and have it out: words, sometimes blows, until the police or a tow truck turn up. Hit somebody yourself and they may want a word with you. Road rage ends in an argument or a chase, and on bends the cars pull onto the verge so everyone else gets by.

On foot there are street fights, officers on the beat, shoplifters with a guard behind them, pickpockets, people stopping to chat and people crossing where they shouldn't. Road crews cone off a lane by day (the cones fly if you hit them) and couriers double-park to run parcels in.

Northridge gets a snowplough when it snows, hunters in the woods by day, campers round their fires and hands at the mill. Low Key has anglers and beachgoers, Port Sterling dockers and anglers, Test Lake both by the water, and the City's food carts have vendors and a queue.

High quality no longer sometimes fails to load its picture: moving objects drawn many at a time could be handed each other's shader.

## [0.99.24] - 2026-12-23 — Lights on the water

Port Sterling now has cool maritime twilight, amber work lights, stencilled loading bays, fenders and mooring posts. Choose Freight yard for an eight-second opening view, or drive immediately to take control. Phones now skip traffic models outside the camera view across all maps, leaving simulation and wheel motion unchanged.

## [0.99.23] - 2026-12-23 — Steel and salt

Five weathered shipping lines now cover both sides of the yard stacks and deck cargo. Look for the gantry catwalks and cab, bridge ladders, ship railings, refrigerated deliveries and navigation lights after dark. Wet paint catches the light and only the lamp lenses glow.

## [0.99.22] - 2026-12-23 — Waterfront streets

Walk past the working shops on both banks to see recessed interiors, counters and awnings. The port now uses brick, worn concrete, brushed metal and asphalt materials on phones as well as desktops. Upper floors have divided windows, damp plinths and a warmer night shift.

## [0.99.21] - 2026-12-23 — Traffic that moves, and a town that answers

- **Fewer jams.** Northridge's queues for no reason are mostly gone, and Low Key flows better too. Cars keep out of a junction they can't clear, leave each other room to turn on narrow roads, and there are only as many as the roads can hold.
- **Drivers go round.** A breakdown, a wreck or a crew at work no longer holds up the whole street. Only the cars a siren is coming up behind, or meeting, pull over.
- **Fire crews and medics get out.** Two firefighters hose a burning wreck until it is out. Two medics treat someone who is down, walk them to the ambulance and leave with the siren on.
- **Tow trucks take more.** Burnt-out wrecks once the fire is out, broken-down cars, and cars left empty in the road.
- **Police work.** Patrol cars turn up for muggings, crashes and shots. Officers run muggers down and take them away, and a chased driver can end up pulled over and arrested, or get away.
- **Street life in its place.** Each kind of scene comes round on its own time, and Northridge has no buskers, buses or bin lorries.

## [0.99.20] - 2026-12-23 — Port fleet and crumple zones

Port Sterling gets a larger share of vans, pickups and wagons with local fleet colors. Hard impacts in Sport and After Hours can expose radiator fins or the rear crash beam on the nine cars with deformable bodies. Repairing the vehicle restores its shell.

## [0.99.19] - 2026-12-23 — Heavy weather

Working wipers, rain and cracked glass now cover all 21 enclosed player vehicles. Dirt feeds the existing paint shader and hard braking heats the rotors on the smaller cars. Painted gables and soft ground shadows anchor the waterfront. Job phones have new two-sided kiosks. Look east of the second payphone for a parked delivery van.

## [0.99.18] - 2026-12-23 — Shift change

Look for the morning ferry queue, café terraces, the NET WORKS renovation, sweeper brushes and unloading vans. Flags and shop cables move with the wind. Container ribbing and locks drop away at a distance while the painted shells stay in view.

## [0.99.17] - 2026-12-23 — Weather over the wharves

Cloud Lab weather profiles drive a shared sky and cloud-shadow field. Port Sterling gets dawn mist, a distant industrial skyline with warning lights, muted dockside paint and gravel verges. Trees respond to wind across the maps. Street-level walls pick up warm reflected light.

## [0.99.16] - 2026-12-23 — Roads and weathering

Look for asphalt repairs, worn edges and reflective lane studs after dark. Eleven player cars now pick up dust and mud around the wheel arches. Rain washes the bodywork and starts the wipers.

## [0.99.15] - 2026-12-23 — Port Sterling

Drive the twin bridges between six waterfront districts. Watch the container cranes from West Span, take two jobs from Nell, race Twin Spans or sign up for three new After Hours runs. Open Port Sterling in Studio to edit the roads and jobs.

## [0.99.14] - 2026-12-23 — Storms that pass over

- **Showers arrive.** Rain comes across the map as a front: a dark bank of cloud on the horizon, gusts, then the rain, and clearing behind it. One street can be wet while the next is still dry.
- **Thunderstorms.** The hardest showers bring lightning in the clouds, with thunder that takes longer to reach you the farther off it struck. "Reduce shake & flashes" turns the lightning off.
- **Wet streets are slippery in every city.** You need more room to brake and turn, and so does everyone else. Strong gusts nudge a moving car.
- **Observe & Sandbox.** The free camera has a panel for the time, the weather, slow motion and staged scenes. Open it with `?observe=1`.

## [0.99.13] - 2026-12-22 — Driving and the Proving Ground

- Balanced steering gives you more room for small corrections at speed. Choose Arcade, Simulation or Classic in Settings → Driving.
- The driving stick holds its centre until you lift your thumb. Switch on Horizontal steering to ignore up/down movement.
- The chase camera follows corners sooner. Feel weight transfer under braking, correct a slide and test the wet lane change on the Proving Ground.
- **Lights in the distance.** At night you can see lamps, windows, signs and traffic far beyond where the street fades out, and the City across the water from Low Key.
- **Less chatter.** Passing remarks are silent bubbles, fewer and rarely repeated, with lines of their own for each map. People still shout when something happens to them.
- **Each place sounds like itself.** Surf, palms and bars on Low Key, pines and owls on Northridge, people talking near by, cars rushing past, and tyres and footsteps that change with the ground.

## [0.99.12] - 2026-12-22 — Half the shader building while loading

- **Faster loading.** Cars, props and street furniture of the same kind share the work of preparing their shaders, which was the longest part of loading on an iPhone.

## [0.99.11] - 2026-12-22 — Loading steps in the session report, and less to compile

- **Less to do while loading.** The game compiles 20 fewer shaders on a phone, building shadows no longer work out every window, and the moon is drawn up faster. How much sooner a phone starts is still to be measured.
- **Session report.** It now lists each step of loading, so a slow start can be traced.
- **Offline edition.** A downloaded update starts the next time you open the game.

## [0.99.10] - 2026-12-22 — Audit, blank-scene check and session reports

- **Rolling back keeps your progress.** An older version that finds a newer save now sets it aside instead of starting over it, and the newer version picks it up again when it returns.
- **No black flash when a graphics setting changes.** The last picture stays up while the new one is prepared.
- **Session report.** With `?fresneldev=1`, the Debug panel saves the whole session as a file: frame times by half minute, what each long frame waited for, quality changes, memory where the browser gives it, and a session the phone cut short.
- The debug panel lets go of the page when you travel to another map, and names the graphics chip on WebGPU where the browser allows it.

## [0.99.9] - 2026-12-22 — Recorded sound, and emergency vehicles that keep to the road

- **Recorded sound.** Guns, explosions, crashes, glass, horns, doors, skids, footsteps, water, fire and the helicopter are now recordings, with several takes of the common ones, panned to where they happen and duller with distance.
- **Engines.** The car you drive plays recorded engine layers that follow its revs and load; vans, buses, trucks and the fire engine have a diesel of their own. The nearest traffic can be heard passing.
- **Sirens you can place.** Police, ambulances and fire engines each have their own siren, coming from the vehicle itself.
- **Streets with a sound.** City and country, day and night, the sea near the shore, and rain.
- **Voices.** Passers-by say their speech bubbles aloud, and police dispatch reads out the call and the district.
- **Emergency vehicles keep to the road.** Ambulances, fire engines, tow trucks and police answer calls along the streets, pass queues with their sirens on, and the tow truck hauls the wreck away. They no longer cut through buildings.
- **A new fire engine** with roller-shutter lockers, a pump panel, a hose bed and a stowed ladder.
- Headlights no longer grow into big yellow balls up close, traffic lights show red, amber and green on their own boxes instead of a floating white ball, and speech bubbles stay clear of the score panel.
- The recordings add 2.9 MB, fetched after the game has started and kept for offline play. Until they arrive the earlier synthesised sounds play.

## [0.99.8] - 2026-12-22 — motion and effects

- The chase camera answers to your driving. It falls back as you pull away and closes in as you brake, drops toward the road and widens at speed, leans into turns, and jolts when you hit something or land. "Reduce shake & flashes" turns all of that off.
- Tyre smoke billows, hangs behind a slide and takes the colour of the light. On medium and up, dust and wet-road spray do the same.
- Hard hits throw a spray of sparks, and grinding along a wall at speed leaves a stream of them.
- Blown-up cars, snapped lamp posts and broken walls shed glass, torn panels and rubble. That was part of Street Detail only.
- Explosions and gunfire now shake the overhead view too, and motion blur starts earlier and goes further.

## [0.99.7] - 2026-12-22 — streets

- Every street in town has raised kerb stones, with joints and tyre scuffs. They drop flush at crossings and driveways, curve round the corners, line the boulevards' medians, and are painted red beside fire hydrants.
- Roads look used: stone chips up close, oil where cars wait, grime along the gutter, iron drain grates, and fallen leaves and paper against the kerb.
- About twice as many cars are parked along the streets: 30 on phones and 54 on every other tier.
- Puddles have soft edges and mirror the street: dark walls and lit shop windows at a distance, the sky underneath you. They were flat grey patches.
- The palms and planters along the City's main avenue, once part of Street Detail only, are there for everyone.

## [0.99.6] - 2026-12-22 — people

- Everyone in the city has a new body. Sleeves, trousers and shirts are whole garments that bend at the elbow, knee and waist, where people used to be made of separate stiff pieces.
- People have real faces: a jaw, a nose, lips, eyes with whites and lids, and hair with a hairline. Hands have fingers and shoes have soles.
- Clothes have shape and shade: jackets with zips and collars, short sleeves, a belted coat that swings with the legs, soft backpacks, bags on a strap that lies across the chest.
- People standing about put their weight on one leg, breathe and look around. Some fold their arms or put a hand on their hip.

## [0.99.5] - 2026-12-22 — cars

- Every car has a clear coat that mirrors the street. By day it carries the sky and the skyline; at night, signs, lit windows and street lamps slide over the bodywork as you drive.
- Bodywork shades as curved panels instead of flat facets, and car windows reflect the sky instead of showing black.
- Headlights throw soft pools on the road with no hard edges. Their flares sit on the lamps themselves and no longer show through the car from behind.
- Cars sit on the road with a soft shade under them, and neon underglow stays off in daylight.
- Maps test driven from Fresnel Studio get the City's shopfronts too.

## [0.99.4] - 2026-12-22 — light and shade

- Daylight has a warm sun and cool blue shade now, in place of one flat mauve wash. Sunlit walls, awnings and pavements stand clear of the shaded side of the street, and golden hour is richer.
- The sky lights the streets and buildings as well as the cars, so walls take the colour of the sky they face.
- Buildings sit on the pavement with a soft shade at their foot, on phones too.
- Midday haze starts farther out, so the city reads for longer down a street.
- On High and Ultra, night signs no longer burn out to white, and walls the sun only grazes have lost their streaks.

## [0.99.3] - 2026-12-21 — Buildings with rooms in them

- Every building in The City has set-back windows with furnished rooms behind the glass. By day the panes mirror the sky and the rooftops across the street. At night each room has its own lamp, or a television.
- Shopfronts, balconies, cornices and lettered signs now line the streets in normal play, on phones too. They were only in the Street Detail preview.
- Roofs have coping, shops have a ledge above them and the Glass Heights towers have metal fins between their windows.
- Windows fit each wall, so none is cut off at a corner or a roof.

## [0.99.2] - 2026-12-21 — Saves and side jobs

- Money and progress are saved before crossing to another map, after shopping, and when the game goes to the background.
- Dying ends the current job, race, fare or service call, and a new life starts from no score.
- Race wins are recorded with your best time. Cash crates pay out. Taxi fares count once.
- Service duty ends when you leave the vehicle, and the beacon follows your current fare or call.

## [0.99.1] - 2026-12-20 — Playtest and publish Director campaigns

Review route and story checks, inspect live objectives and review a test log. Publish a portable .fdirector campaign with the street map, scores, cinematics and voice clips.

## [0.99.0] - 2026-12-20 — Director campaign progression

Order missions, require earlier jobs and continue from the last completed objective. Test Lake’s three-part Dead Air campaign takes a pirate station back on air.

## [0.98.1] - 2026-12-20 — Director audio and subtitles

Add timed voice clips, effects and captions. Attach Studio scores to the opening, driving and pursuit phases.

## [0.98.0] - 2026-12-20 — Direct the cast in Curbside

Stage characters and vehicles, choose animations and costumes, and play the opening on location before dialogue begins. Pause or skip a shot and return to the driving camera.

## [0.97.1] - 2026-12-20 — Director camera timeline

Preview camera tracks in Studio. Scrub between shots, frame an actor, change focal angle and move through cuts or eased transitions.

## [0.97.0] - 2026-12-20 — Branching conversations

Write radio dialogue in Director, connect replies and let the player choose a route. Dead Air has a shortcut to the broadcast deck.

## [0.96.0] - 2026-12-20 — Studio Director missions

Create missions on four Curbside street maps. Place, order and test objectives, set time limits and rewards, and require a stop, escape, arrival on foot or drive through a marker.

## [0.95.1] - 2026-12-20 — Campaign objectives

Live driving and combat events advance job and frenzy counters. Named objectives reserve nearby actors from the existing pools, follow the remaining targets on GPS and reject unrelated events. Combo challenges use the highest chain. Chaos Run receives score awards once.

## [0.95.0] - 2026-12-20 — Campaign transfer rehearsal

The showcase now uses a separate copy of campaign progress. A replacement installed at the classic path copies the old wallet and four map saves once, keeping the source for rollback. Other installations retain separate profiles. In Curbside Studio, use Activities to edit existing jobs, dialogue, races, payphones, package locations and timed challenges.

## [0.94.0] - 2026-12-20 — Battery saver

Switch to a 30 FPS display cap during play while retaining the fixed 60 Hz simulation. Turning it off restores the normal display rate.

## [0.93.0] - 2026-12-20 — Camera comfort

Reduce shake and flashes in Display or Settings and Save. The game starts with the device preference for reduced motion and remembers your override.

## [0.92.0] - 2026-12-20 — Rain and reflections

Wet asphalt catches the sky at grazing angles. Rain changes the reflected colour and roof lights. Phone shaders skip rain ripple calculations.

## [0.91.0] - 2026-12-20 — Traffic and pursuit

Police follow the actual rear bumper, disengage after ramming and search in sectors. Traffic slows near wrecks. Pedestrians react based on distance, bravery and where they are looking.

## [0.90.0] - 2026-12-20 — Blender fleet

All 25 vehicle types use one Blender pack. Traffic and police wheels turn with their signed travel. The smallest distant proxies omit wheels.

## [0.89.0] - 2026-12-20 — Regional scenery

Low Key and Northridge now start at their authored locations. Look for locally planted vegetation and new landmark models. Custom test drives use your chosen spawn.

## [0.88.0] - 2026-12-20 — City districts

Five districts have distinct gateway signs, lighting and new planting. The Curbside inspector can show an orbitable 3D preview of street props.

## [0.87.0] - 2026-12-20 — Test Lake

Start on Main Street facing the new gateway. The Studio map includes lakeside planting, a wooded avenue and a mountain skyline.

## [0.86.1] - 2026-12-20 — World authoring tools

In Studio Worlds, select several objects, rotate or resize them, duplicate a group, snap to a grid and scatter a grove. The classic importer can now open multi-megabyte models.

## [0.86.0] - 2026-12-20 — Curbside Studio

Open any of the four maps in Studio. Find and replace street props, adjust buildings, move roads and test-drive the draft with separate progress. Studio Worlds also opens Blender models and stores them in portable world files.

## [0.85.0] - 2026-12-20 — Patrols and explosions

- A witness report now carries the same heat as a direct sighting. Minor collisions cool faster. Patrols search the last known position at one and two stars. Stay hidden to fill the turquoise bar, or leave the circle to fill it twice as fast.
- Vehicle explosions now throw jets of flame and debris, push dust along the road and leave a wind-driven column of smoke. Chain reactions share the particle budget.

## [0.84.2] - 2026-12-20 — Sound, Settings and Blender cars

- Sound starts on the first tap or key press. Settings now has a saved Sound switch, a test chime and larger controls. Swipe to scroll while Done stays in reach.
- Curbside 0.84.2 loads the eight Blender replacement models by default across normal play, After Hours and the offline edition. The showcase cover and Street Detail button now open the same teal sports car. Race rules, driving physics and the other vehicle types are unchanged.

## [0.84.1] - 2026-12-20

- Distant trees keep swaying and traffic keeps its paint and trim when the renderer simplifies the meshes.

## [0.84.0] - 2026-12-20

- This update adds planted flower beds, textured lawns and mulch, and visibly falling shop signs, balconies and trim. It also fixes folded legs after knockdowns, solid utility poles on Low Key, phone HUD overlaps and the three-cooler route in Shore Leave.

## [0.83.0] - 2026-12-20

- This update adds four district-weighted shop interiors with view-dependent depth and night lighting, rebuilt Blender arcades and a single instanced window draw.

## [0.82.0] - 2026-12-20

- This update animates Blender palms, flowering trees and hedges from wind and local storms. Rooted trunks and hard surfaces stay still, and existing plant batches keep their draw counts.

## [0.81.0] - 2026-12-20

- This update adds pickup, taxi, police SUV and wagon models. All eight Blender cars have visible interiors, wheel travel fitted to the model, and progressive impact deformation in sport mode.

## [0.80.0] - 2026-12-20

- This update adds four original Antigravity textures to Street Detail. Asphalt and concrete respond to wetness, brick follows the wall mask, storefront metal has brushed grain and glass and paint pick up edge highlights.

## [0.79.0] - 2026-12-20

- This update uses warm white streetlights, dipped beams that soften and spread at low speed, brake reflections tied to wetness and contact shadows fitted to each vehicle.

## [0.78.0] - 2026-12-20

- This update reduces distant scenery and then internal resolution under sustained pressure on phones. Battery mode caps rendering at 30 fps and preserves 60 Hz physics.

## [0.77.1] - 2026-12-20

- Wet roads now pick up softer sign colors. Filtered asphalt grain removes the repeating pattern visible in chase view.

## [0.77.0] - 2026-12-20

- Choose Street Detail on the title screen. Try the new sports coupe, sedan, muscle car and patrol car, palms and flowering planters. The City adds street-facing shops and neon signs.
- Neon reflections taper smoothly in every direction and change with camera angle and surface wetness, including in regular play.
- Watch glass, masonry and torn metal tumble across the street on impact.
- Camera, map, pause and action buttons accept taps while another finger is steering. Quick taps count between updates.

## [0.76.0] - 2026-12-20

- Choose a region from the After Hours briefing. Low Key, Northridge and Test Lake add nine contracts with local records, ghosts and medals.
- Slow for amber delivery gates, carry fragile loads and race the speed cameras. Look for the northern lights over Northridge and shooting stars over Test Lake.
- The City retains its original saves. Campaign backups include all four regions.

## [0.75.1] - 2026-12-20

- Fixed the player appearing waist-deep in the street after dying in water or coming ashore.

## [0.75.0] - 2026-12-20

- Drive After Hours, a three-contract night series with sport suspension, timed speed traps, a fragile delivery and a replay of your fastest run.
- See lit shop windows, skyline reflections, animated wheels and body damage in sport mode.
- Chase weather adapts to the phone rendering budget. High and Ultra support an articulated crowd impact.
- Install the Fresnel edition on your home screen. An initial online visit downloads the game, four maps, vehicles, people and effects for offline play.
- Edit junctions and roads in My Maps. Download maps, try isolated test drives and transfer campaign progress with a backup.
- The game and its version history now have a release number independent of the engine.
