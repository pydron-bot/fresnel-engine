const i=`# Changelog

Version numbers are x.y.z: **x** = major release, **y** = standard release, **z** = minor release.
Each TETHER release updates \`release.json\` and adds an entry at the top of this file.
The game shows these entries under **What's new**. The Fresnel library has its own version.

Entry format: \`## x.y.z — YYYY-MM-DD — Title\`, then \`- \` bullet lines (plain text, \`**bold**\` allowed).

## 0.33.1 — 2026-12-30 — Tap as fast as you like

- Tapping fast on a phone no longer zooms the page.

## 0.33.0 — 2026-12-26 — Hear where they are

- **3D sound.** Shots, engines and steps come from their own side and are muffled behind walls. With headphones on a computer you hear a shot on its side from its first moment.

## 0.32.2 — 2026-12-25 — Downloads try again

- A file that fails to arrive is asked for again, and a download that breaks off goes on where it stopped. Before, one lost answer could leave weapons, frames or props missing until you started the game again.

## 0.32.1 — 2026-12-25 — TETHER as an app

- **Install app** in Options shows the steps on an iPhone, iPad or Mac, where the browser has no dialog of its own. On an iPhone or iPad a card on the menu shows them once, until you close it.
- Chrome and Edge keep TETHER beside Curbside now. Installing one used to replace the other.
- Options says when the game is ready to play offline, and how much it stores.
- Opened from an iPhone's Home Screen, TETHER fills the whole screen, upright and sideways.

## 0.32.0 — 2026-12-24 — The Frontier

- **Tactical map.** Press M or tap the small map to choose where you come back, call vehicles, place a squad beacon and send callouts. The match goes on behind it.
- **Scrap** comes in by itself, and faster for eliminations, repairs, spotting and relays. It pays for vehicles, which arrive where they have room to drive away.
- **The Kestrel** is an aircraft for two. The Anvil and the Kestrel show where the shot will hit.
- **The war.** The eight arenas are sectors on one map. Win at the front line and the sector changes hands. Three orders a day pay XP and points for looks, never for strength.
- **First sortie** teaches one thing at a time, for keys, touch or pad.
- Keys can be changed. New palettes for colour-blind players, a crosshair editor, a music volume and a faster Classic pace for solo matches.
- On a phone: less to draw, and readouts that no longer cover each other, upright or sideways.
- The map designer places vehicle pads, shutters, relays and terrain where you are looking.

## 0.31.6 — 2026-12-24 — Updates that just start

- The offline edition opens the newest version it has downloaded at every launch, even if another TETHER window is still open. That window keeps the version it started with.

## 0.31.5 — 2026-12-24 — Your pilot is safer

- A pilot key is kept even when its saved record can't be read. The record comes back after the next match.
- Match records, maps and tuning presets that can't be read are copied before anything replaces them.
- A map from a newer TETHER says so and stays stored.

## 0.31.4 — 2026-12-24 — Picks up where you left off

- If the browser takes the graphics away, the match waits, the picture is rebuilt and you go on from the same moment, with no reload.
- The arena is prepared behind the menu, so the first view after Deploy is ready. Every device is checked for a blank picture, not only iPhones.
- Menu, pause and spectator buttons answer a second thumb.
- The paused and spectator displays stay clear of the notch and home bar.
- Sound stops in the background and returns after a call.

## 0.31.3 — 2026-12-21 — Controls and steadier endings

- Aim with the mouse on touchscreen laptops. Controls follow whichever you used last, mouse or touch.
- Quick clicks and key taps always register, and lag no longer drops a grenade or alt-fire tap online.
- Fallen frames rest on the floor they fell on and fade where they lie.
- The view holds still after the match, and both teams get their last words on the radio.
- Sound comes back after a call or switching apps. The scoreboard no longer sticks open into a rematch.
- A paused match uses less battery.
- The map designer keeps terrain, and reopens maps that are not playable yet.

## 0.31.2 — 2026-12-20 — Phone startup

- Refresh the iOS drawing buffer after entering a match and when returning to the game. Keep WebGPU first and offer WebGL 2 recovery.
- Keep radio messages, vehicle prompts and score from overlapping in portrait spectator mode.

## 0.31.1 — 2026-12-20 — Touch HUD

- Keep the relay directions below the score on tablets and landscape phones, including screens with a top inset.
- Use singular labels for a pilot’s first game and first win.

## 0.31.0 — 2026-12-20 — Quick play

- Find an opponent on a dedicated server. Play opposite squads with bots and earn server-recorded XP.
- Take your pilot to another device using a private recovery key. Offline careers and private rooms remain independent.

## 0.30.0 — 2026-12-20 — Rift Crossing

- Drive a Hammer through six destructible shutters on the new 10v10 Relay Control map.
- Reserve a sled at spawn, deploy an APC as a forward base or use a Runner to reach the next beacon.

## 0.29.0 — 2026-12-20 — Movement course

- Sprint at low cover and tap Vault. Slide through a hatch and climb onto high ledges using the contextual jump button.
- Try the timed movement course from the range on a phone, controller or keyboard.

## 0.28.0 — 2026-12-20 — Weapons and impact

- Tune Combat motion and Volume under Options. Feel the difference between weapon kicks, reloads and aiming down sights.
- Track incoming rounds by sound and see directional hit reactions. Follow the reticle ring to reload, charge or lock on.

## 0.27.0 — 2026-12-20 — Nightfall dry dock

- Fight beneath the orbital tug at Nightfall Array. Use the relay stencils, amber lane paint and illuminated gantries to find your way.
- See the new reflex sights on Pulse, Duplex and Flechette. The metal finish and raised weapon framing apply in every sector.

## 0.26.0 — 2026-12-20 — Orbital deployment

- Choose a sector, role and faction from a new deployment screen. Finish a match to earn local rank and influence.
- Play with touch sticks on phones and tablets, with mirrored controls in Options.
- The standalone build includes offline matches and tools.
- Fight over rotating uplinks at Nightfall Array. Hold a relay uncontested for 90 seconds total to win.
- Try Support’s Duplex Carbine, fight alongside objective squads and see the ringed planet rise over the yards.
- Open Options for a two-pilot private room with bots. A trusted room server is required.

## 0.25.1 — 2026-12-11 — Performance pass

- **Smoother gunfights and bot matches.** Simulation, pathfinding and collision checks now run around five times faster, keeping frame times steady even in full-lobby matches on large maps like Tailings Basin.
- **Faster graphics on High, Medium and Low.** Bloom, ambient occlusion and motion-blur velocity passes now render at true half resolution, map surface shading is much lighter on the GPU, static props and vehicle parts are batched into fewer draw calls, and **Low** graphics turns off shadows and caps resolution for low-power devices.
- **Less stutter and lower memory use.** HUD updates, kill-cam static and distant audio now skip unnecessary work, and match effects clean up their GPU memory properly between rounds.
- **Quicker startup and smaller offline download.** The main menu no longer builds every map before you play, the Firing Range and dev tools load only when opened, and the offline cache is nearly 2 MB leaner.

## 0.25.0 — 2026-12-10 — Motion blur

- **Motion blur.** The world now smears as you run, dodge and turn: walls rushing past at your side streak, the distance stays crisp. It sells the speed without getting in the way.
- **Built for aiming.** Your gun never blurs. Turning blurs much less than moving, and anything you keep in your sights stays sharp, so an enemy you track while you flick or circle-strafe doesn't smear. Enemies, bikes, APCs and rockets blur by their own motion, not just yours.
- New **Motion blur** slider in the menu settings (off to 100%, default 50%). It needs **Medium** or **High** graphics.
- High graphics runs a little faster: its ambient occlusion no longer redraws the shadows a second time each frame.

## 0.24.0 — 2026-12-08 — Vehicles: the Bastion APC

- **New vehicle: the Bastion APC** on Tailings Basin, one per side, parked in each base yard by the gate. A six-wheeled armoured carrier with **two seats**: the first one in drives, the second mans the roof gun. Same keys as the Runner: **E** (controller **X**) to get in and out.
- **Armoured crew.** Inside a Bastion you can't be shot, blown up or stabbed. Everything hits the hull instead. Bullets barely scratch it. Rockets, mortars, Tripmines and another Bastion's gun are what bring it down. When it blows, both crew are thrown out and hurt.
- **The roof gun.** The gunner aims with the mouse, and the turret swings round after their aim. Fire for a twin autocannon that hits frames hard and vehicles harder. Hold it too long and it **overheats**. Watch the heat bar.
- **Deploy it as a forward spawn.** Stop and press **F** (controller **Y**): legs come down, the beacon pulses, and your side can **respawn beside it**. No spawn while an enemy is right at it. A deployed Bastion can't move (**F** again packs it up). It isn't recalled, but it takes extra damage while deployed.
- **Bots crew it.** A bot drives it out, waits a moment for a gunner, and deploys it partway to the enemy. Gunners track and shoot. The other side sends people to knock it out.
- Long hulls don't clip: the Bastion's nose and tail stop at walls.
## 0.23.0 — 2026-12-08 — Base defences, the console hold, Deepcut rework, easier bots

- **Spawn tubes.** On Deepcut Station the defenders re-tether at spawn tubes beside the courtyard, then in the control hall's galleries. Shoot the tubes out and they have to fall back to the rear yard: a long run back. Explosives and EMP chew through them.
- **Base turrets** guard the approach: two on the outer wall, then two by the console dais. They track attackers in front of them and open up after a beat. They can't turn round, so get past one and it's blind. Shoot them out (BASE TURRET in the kill feed when one gets you).
- **Engineers repair them.** A shot-out tube or turret comes back online once a defending Engineer has patched it half way. With roles off, anyone can repair.
- **The generator powers the courtyard.** When it falls, the courtyard's tubes and turrets go dark.
- **Hack, then hold.** Finishing the hack doesn't win the console any more. Attackers have to hold it for 20 seconds. Defenders standing alone on it resecure it (12 seconds), and that wipes the hack. While it's held the round goes into overtime instead of ending at 0:00, and defenders take longer to re-tether. The hack itself is quicker (10 seconds).
- The objective panel shows the base's power and how many tubes and turrets are still standing, with banners and alarms when they go down or come back.
- **Deepcut's control hall has its own power.** Once the generator falls, the hall runs on a **power relay** in the north side yard behind it. While the relay stands, defenders spawn at tubes in the hall's galleries and two turrets guard the console dais. Slip through the new service door in the courtyard's north-east corner and shoot it out, and the hall goes dark: no gallery spawns, no turrets. Defending Engineers can repair it.
- **Shorter walk to the console.** After the generator falls, attackers now re-tether in the courtyard round its wreck, not back at the outer wall.
- **Flank corridors.** New gaps at the far north and south ends of the outer wall lead into walled lanes along the edge of the courtyard. They come out near the spawn tubes, out of the wall turrets' sight.
- **Bots are easier.** Easy and Normal bots react later, aim worse, take longer to notice you and go for the head far less. Hard bots are a notch gentler too. Bots shoot the tubes and turrets in front of them, and Engineers repair them.
- **Map designer:** new box kinds for spawn tubes, turrets and power relays (name them, and pick the stages a turret fights in or a relay powers). A tube serves the defender spawns within 6 m. A stage with no relay keeps running on its generator after it falls: defenders can rebuild the wreck to bring the power back, and attackers can shoot it down again. Validate warns about tubes with no spawns and stages with no fallback. Fixed the plan view crashing on maps with Rail, Mortar or throwable pickups.

## 0.22.0 — 2026-12-08 — Vehicles: the Runner

- **First vehicle: the Runner hover bike** on Tailings Basin, four per side in each base yard. Walk up to one and press **E** (controller: **X**) to get on, and again to get off.
- **Steer where you look.** **W** is the throttle, **S** brakes then reverses. The camera pulls back behind the bike while you ride. Top speed is about 90 km/h.
- No gun on the bike, and the rider sits out in the open: shoot the rider or the bike. Rockets, mortars and Tripmines hit it hard. Bullets do less.
- **Run them down.** At speed, the Runner flattens enemy frames in its path (**ROADKILL**). Crash into walls and it gets hurt; at 0 it blows up and throws the rider off.
- Lost or abandoned bikes are rebuilt at their pad after a short wait.
- **Bots ride too.** They grab a bike for long trips, hop off to fight, and the aggressive ones will try to run you over.
- **E** is still alt-fire whenever you're not next to a vehicle.

## 0.21.0 — 2026-12-08 — Marksman

- **Infiltrator Marksman loadout.** Pick **Loadout → Marksman** on the menu (under Role, when you're an Infiltrator) to spawn with a Rail Rifle and 10 rounds instead of the Flechette SMG. You keep Overloads and Cloak: take your shot, then disappear.
- Some bot Infiltrators go Marksman too, more often on open maps like Tailings Basin. Watch the ridgelines. The scoreboard tags them **MRK**.

## 0.20.0 — 2026-12-08 — Tailings Basin

- **New map: Tailings Basin.** The first open map: 8 v 8 across a 320 m valley of real hills, banks and gullies instead of flat floors. Pick it from **Map** on the menu.
- Walk up slopes, but steep banks stop you. Hills block sight and shots, so use the ground as cover.
- Bases on raised plateaus at each end. The Rise holds the middle (overshield and Arc Mortar). Pump stations halfway have armour. The cut is a dry channel across the south with the Hydras. The ridge to the north has the Rail Rifles.
- Long fights out here: the Coil Pistol is your friend past 30 m, until vehicles arrive.

## 0.19.0 — 2026-12-08 — Controllers

- **Play with a game controller.** Xbox and PlayStation controllers work everywhere: menus, matches, the Firing Range and watching the bots. Open **Controller** on the menu to see the button layout.
- **Phones and tablets can play.** Connect a controller (Bluetooth) and press any button on it, and the deploy buttons and the Firing Range appear. Without one, phones still watch the bots.
- Left stick moves (click it to dodge), right stick looks (click it for the Arc Blade), triggers fire and aim, **Y** uses your role ability, **Start** pauses, **B** backs out of menus. While you're down, the D-pad ◀ ▶ picks your next role.
- New **Stick** setting for look speed (shown when a controller is connected). Invert Y works for the stick too.
- Hints on screen show controller buttons while you're using one.

## 0.18.0 — 2026-12-08 — Roles

- **Pick a role.** Every frame now goes in as one of four roles, Planetside-style. Choose yours from **Role** on the menu. While you're down (LINK SEVERED), press **1–4** to switch: the new role applies when you re-tether. Everyone still carries the Arc Blade and Coil Pistol, and the Hydra, Rail Rifle and Arc Mortar are still map pickups.
  - **Assault:** Scatter Cannon and Pulse Carbine, Shard grenades, 50 extra plating. **F: Bulwark**, an instant overshield.
  - **Engineer:** Pulse Carbine and Tripmines. **F: Sentry**, an auto-turret that tracks and shoots enemies. You get one at a time, and it can be shot or blown up. Engineers also repair the shield generator twice as fast.
  - **Infiltrator:** Flechette SMG and Overload grenades. **F: Cloak** for 7 seconds: near-invisible, with silent footsteps. Firing, swinging the blade or winding up a throw drops it, and pressing F again drops it early. Bots barely notice you unless you're right on top of them. The Rail Rifle's thermal optics see straight through it. Infiltrators also hack the console faster.
  - **Support:** Pulse Carbine and Haze. **F: Nanite pulse** heals, re-plates and resupplies every teammate close by (and you, a bit less).
- **Bots play the roles too.** Each team gets a spread of all four. Assaults pop Bulwark when a fight turns, Supports pulse when teammates are hurt, Engineers drop Sentries where they hold ground, and Infiltrators cloak to sneak up on you (and hold fire until they're close). Bots shoot enemy Sentries down.
- The scoreboard shows everyone's role. Your HUD shows your ability and its cooldown under your weapon.
- The Firing Range is unchanged: you still carry everything there.

## 0.17.0 — 2026-12-08 — Two new arenas

- **New arena: Smelter Nine** (6v6). A foundry hall built around a **slag pit**. Fall in and you're gone, and if someone knocked you in (a breach slug, a rocket, a grenade) the kill is theirs. A narrow pour bridge crosses the pit. A ladle hangs above it with the overshield, reached by jump pads from the lip. Drop off its ends onto the bridge, carefully. Around the pit: ingot stacks and a gallery on the casting floor (Rail Rifle up top), and mill beds, furnaces and the Arc Mortar in the rolling mill.
- **New arena: Railhead** (8v8). An open ore yard under the sky, with long sightlines. Two lines of parked hauler cars each side, and you have to cross them to reach the other base. A signal footbridge runs down the middle 6 m up with the Rail Rifle at its centre, reached by stairs at both ends and jump pads. The overshield hides under the bridge. Engine sheds in the south hold the Hydras, and there's a fuel depot in the north. Climb the step crates onto a hauler car for armour and a view.
- Pick them from the **Map** list on the menu. They're in the map designer, balance lab and dev panel too.
- Bots no longer dodge off ledges into pits, and they don't steer off course in mid-air after a jump pad.

## 0.16.0 — 2026-12-08 — A calmer pace

- **Everything is a notch calmer.** Frames run, dodge and slide about 13% slower, so fights are easier to follow and targets easier to track. Jumps are unchanged: every ledge and gap you could reach before, you still can.
- **Fights last a little longer.** Every hit does 15% less damage, so you have a moment to react, break away or turn a fight around. A spine cut from behind still kills outright.
- **A breather after dying:** respawning takes 3 seconds instead of 2.5.
- **Matches keep their length:** Ore Terminal now plays to 135 and Refinery Yard to 105, and Deepcut Station's stage clocks are longer (5:45 and 4:35) to make up for the slower walk.
- **Smarter cover:** bots ducking behind cover now hold it for a moment after they get there, instead of popping straight back out.
- The Firing Range movement course best time starts fresh, since it was set at the old speed.

## 0.15.0 — 2026-12-08 — The Firing Range

- **New: the Firing Range**, a practice mode. Press **FIRING RANGE** on the main menu to try every weapon, attack and move without a match going on. You carry all eight weapons, with infinite ammo if you want it.
- **Five drills.** Press **P** for the practice menu and pick one:
  - **Target lanes:** dummies at 10, 20, 35, 50, 75 and 100 m, with distance boards down the sides. Good for range, recoil, headshots, rail charge and mortar arcs.
  - **Close quarters:** a three-room kill house to clear with the blade, Scatter, SMG or grenades round corners.
  - **Duel:** 1 to 3 live bots (easy, normal or hard) that fight back, in an arena with cover and pickups. The tally is at the top of the screen.
  - **Movement course:** slalom, crate climb, a gap jump, a jump pad up a tower, then a sprint to the finish. It times you with splits and keeps your best time.
  - **Free roam:** the whole range, with no targets.
- **Set the dummies up how you like.** They can stand still, strafe, crouch-peek, jump or dodge. They can face you, face away (practise spine cuts with the Arc Blade) or turn slowly. Give them no armour, plating or an overshield. You also choose how quickly they stand back up, and whether they heal when you leave them alone.
- **Numbers for everything.** Damage numbers float off your targets (gold for headshots). A rangefinder under the crosshair shows the distance to what you're aiming at. The HUD and the practice menu show your shots, hits, accuracy, headshot rate, damage, kills and time-to-kill (average and best) for each weapon, plus how many hits and kills you got with each attack (lunges, spine cuts, slugs, stickies and so on).
- You can choose your throwable, and turn on **Invulnerable** so you can spam mortars at your feet. Back to start, Restart drill and Reset stats are all in the practice menu.

## 0.14.0 — 2026-12-07 — A new look

- **The world has real lighting now.** Metal plating reflects the night sky and the floodlights instead of going flat and dark, and shadows get soft fill light, so you can see into them.
- **Glow and bloom.** Light strips, visors, jump pads, muzzle flashes, tracers, rail trails and explosions now glow properly.
- **Ambient occlusion** (Graphics: High) shades the corners and contact points, so crates, frames and stairs sit on the ground instead of floating on it.
- **A new sky.** A warm sodium haze sits on the horizon above the ore works. Beyond the walls is a refinery skyline: smoke stacks with red aviation lights and drifting smoke, gantry cranes, tank farms and lit windows. The gas giant is lit by its sun, with a hazy rim. Distant parts of the map now fade into the haze instead of into black.
- **Softer base lights.** The team floodlights no longer wash the whole base in red or blue.
- **Combat leaves marks.** Shots throw streaking sparks and leave glowing pits in the wall that cool to soot. Grenades, mortars and rockets scorch the floor and send a shockwave ring along it.
- New **Graphics** setting on the menu: High (desktop default), Medium (phones and tablets) or Low (no effects, for slow devices).
- Fixed the integrity number overlapping its bar on the HUD.

## 0.13.0 — 2026-12-07 — Bots with human senses

- **Bots have to notice you now.** They used to see anyone in their field of view the instant you had line of sight. Now spotting takes a moment. They're quick if you're right in front of them, close, moving or shooting, and slow if you're at the edge of their vision, far off, or keeping still. If you're crouched and still, a bot can look right past you.
- **No more eyes in the back of their heads.** The 5 m all-round sense is gone. Bots hear running footsteps nearby and turn round to look. Crouch-walking is silent, so you can sneak up for a spine cut.
- **Sounds give a rough direction, not your exact position.** Gunfire, footsteps and getting hit tell a bot roughly where you are, and the guess gets worse the further off you are. A bot that half-notices you turns to look properly before it reacts.
- **More human aim.** A bot that spots you takes a beat before it moves. Its first flick onto you overshoots, more on a big turn than a small one, and the best bots settle fastest. If you duck out of sight, it pre-aims where you were heading and keeps firing for a moment.
- **Bots check their angles.** When nobody's about they glance down long sightlines and towards teammates' callouts, and every so often over their shoulder. Smarter bots check their back more often.
- Better bots aim down sights with the carbine, pistol and SMG at range.
- Fixed bots sometimes getting stuck against a pillar for a long time. They now step sideways round it.

## 0.12.0 — 2026-12-07 — The full arsenal

- **Flechette SMG (6):** everyone now carries it. A fast dart hose that shreds up close and falls off quickly at range. **Alt:** ricochet darts. For a few seconds your darts bounce once off walls, so you can hit someone round a corner.
- **Rail Rifle (7), map pickup:** hold fire to charge it, then let go to shoot. A full-charge headshot severs a fresh frame. It's inaccurate from the hip: hold right mouse (or alt) for the optics, which also see frames straight through haze. Every shot leaves a glowing violet trail that gives you away, and bots hear rail shots from much further off.
- **Arc Mortar (8), map pickup:** lobs bouncing charges that burst on a timer, or on contact with a frame. **Alt:** fires a sticky charge that clings to walls and frames. Press alt again to set it off. Stickies fizzle if you go down.
- **Grenades on G.** Everyone spawns with 2 **Shard grenades**. Hold G to cook one (the fuse keeps running, so don't hold it too long), and let go to throw. **B** is the alt throw: an underhand roll.
- New throwable pickups replace whatever grenade you're carrying:
  - **Overload grenades** white out the optics of anyone looking at the burst, and their HUD drops out for a moment.
  - **Haze canisters** make a smoke cloud that bots can't see through. B throws **chaff haze**, which also scrambles enemy frames inside it.
  - **Tripmines** plant on the surface you're looking at and arm after a second. G plants a proximity mine; B plants one in **wire mode**, which fires a laser across to the far wall. You can shoot enemy mines off the wall.
- New pickups on every map: a Rail Rifle on the pump-house roof and an Arc Mortar on the quay at Ore Terminal; two Mortars at Refinery Yard (it's too tight for a rifle); and grenades and mines out on the flanks.
- Bots use all of it. They charge rail shots, lob mortar charges and stick charges on targets. They cook and throw Shards (including round the corner you just ducked behind), Overload you before they push, cover a retreat with Haze, mine power-weapon spots, shoot your Tripmines off the wall, and dodge away from a charge about to go off.

## 0.11.0 — 2026-12-07 — Install TETHER as an app

- TETHER can now be **installed as an app**, with its own icon: use **Install app** on the main menu (Chrome, Edge, Android) or, on iPhone and iPad, Share → Add to Home Screen. It opens fullscreen in its own window.
- Once you've loaded the game, it **works offline**: matches, watch mode and the map designer all run without a connection.
- New releases download in the background and are ready the next time you open the game.
- A new icon in your browser tab, too.
## 0.10.0 — 2026-12-07 — Aim down sights

- **Hold right mouse to aim down sights.** The view zooms in, the gun comes up to the centre, and the crosshair tightens. Mouse look slows down to match the zoom.
- While aiming, shots are much more accurate: the Pulse Carbine's spread is less than half and it blooms more slowly when you hold the trigger. The Coil Pistol is pinpoint and the Scatter Cannon groups tighter. The Hydra just zooms.
- You move slower while aimed, and sliding cancels it. The Arc Blade can't aim.
- **Alt-fire moved to the middle mouse button.** E still works too.

## 0.9.0 — 2026-12-07 — Keep screen on

- Your screen no longer dims or locks while you're playing or watching the bots, which is handy for leaving a bot match running on a phone or tablet. It sleeps as usual on the menu and the pause screen.
- Turn it off with the new **Keep screen on** setting on the main menu (phones too). It needs a browser that supports it: most current ones do.

## 0.8.0 — 2026-12-07 — Map designer: build your own Attack/Defend maps

- The map designer can now make **Attack/Defend** maps from scratch: open the new **Stages** tab and switch the mode. Each generator or console box becomes a stage automatically.
- Stages: set each one's name, time limit, objective and where the attackers stand to hack or repair it (drag the gold diamond on the plan). Reorder stages, add or remove them.
- **Shield gates**: draw them with the new gate tool (**E**) and choose which stage opens them, or keep them shut all match.
- Spawns: pick which side they belong to and which stages use them. "Show stage" fades everything that isn't part of that stage, and new spawns go straight into it.
- Validate now checks Attack/Defend maps too: objectives nobody can reach through the gates, work spots off the walkable floor, sides with no spawns in a stage, gates that open too early or are low enough to jump over.
- The Test tab can run a **full match** and shows each round, which objectives fell and when, and who won.

## 0.7.1 — 2026-12-07 — Frame art fix

- Fixed frames sometimes showing up as **grey-box stand-ins** right after an update, when the browser still had the previous version's frame models cached. Models now always come fresh with each release.

## 0.7.0 — 2026-12-07 — Frames that move like machines, not statues

- **New animation for every frame**: knees bend through each stride, the feet stay planted and the body bobs as it runs.
- Frames **lean** into sprints, stops and strafes, turn their legs toward where they're heading, and shuffle their feet to catch up after a fast turn.
- Real **crouch**, **slide** and **jump** poses: a deep squat, lead leg out on a slide, a tuck on the way up and a springy squash on landing.
- **Reactions**: arm cannons kick with recoil, hits make frames flinch and twist, and the Arc Blade swings.
- The mining claw braces the cannon in a fight and pumps when sprinting.
- New **Animation lab** page (\`anim.html\`) to watch and tune all of it, with a side-by-side against the old animation.

## 0.6.0 — 2026-12-07 — Attack/Defend: Deepcut Station

- New mode, **Attack/Defend**, on a new and much bigger map, **Deepcut Station**: pick it from the new **Map** list on the main menu.
- Two rounds and the sides swap. Local 9 attacks first, then Cassius Ore has to beat their result: more objectives wins, and if both sides take everything, the faster time wins.
- Stage 1: shoot down the **shield generator** in the courtyard (explosives and EMP charges hit it hard). Defenders standing next to it repair it.
- Stage 2: hack the **control console** in the hall by holding its zone. A single defender in the zone freezes the hack, and an empty zone drains it.
- Shield gates let defenders through but stop attackers and every shot until the generator falls. Then the attackers re-tether at a forward relay and the defenders fall back to their rear yard.
- Each objective adds time to the attackers' clock. Kills don't score in this mode: objectives do.
- Objective panel under the scores, a marker showing where the objective is and how far, a round-over screen for the swap, alarms and announcements when the generator is under fire or the console is being hacked, and both rounds in the shift report.
- Bots play the objective: most push, shoot the generator and hack; defenders repair, guard and rush the console. A few roam around the fight.

## 0.5.0 — 2026-12-07 — Industrial map kit

- Every map is now skinned with Blender-baked surfaces instead of flat grey-box textures: poured concrete slabs, ribbed wall cladding, diamond tread plate, bar grating, riveted plate, container corrugation and welded tank steel, all with normal maps.
- Edge trims follow the level geometry automatically: hazard edge caps on decks and towers, stair nosings, wall columns, pipes and work lights along the walls, door jambs and light bars on the Pump House doors, container frames on crates.
- Roofs get vents and a hatch. Tanks get a hatch, a valve and a ladder.
- Large-scale grime and tone variation stops floors and walls from looking tiled.
- Phones and tablets load half-resolution textures (0.8 MB instead of 2.2 MB).
- Maps made in the map designer get the same dressing.
- **What's new** panel on the main menu (this changelog).

## 0.4.1 — 2026-12-07 — Map kit preview

- The map kit's first version, viewable on a dev-only demo page (kit-demo.html). Not in the game yet.

## 0.4.0 — 2026-12-07 — Blender art in the game

- Combat frames in each side's livery (Local 9 blue with hand-painted numbers and field repairs; Cassius Ore white and red with corporate logos) replace the block stand-ins.
- New first-person models for the Pulse Carbine, Scatter Cannon, Hydra Launcher, Coil Pistol and Arc Blade.
- New pickup models, jump pads, tether pods on every spawn, base banners and company signs, floodlights, and ore carts on the hauler blocks.

## 0.3.0 — 2026-12-07 — Fundamentals, Ore Terminal and dev tools

- **Coil Pistol** and **Arc Blade** added. The blade's lunge cuts the uplink spine from behind.
- Movement feel and combat feedback pass. Bots learn the new loadout, use cover and call out on the radio.
- Announcer, bot radio chatter, killcam and an end-of-match debrief.
- **Ore Terminal**: a 128 × 84 m three-lane map for 8v8, now the default.
- Balance pass: matches run about 8 minutes, the carbine has damage falloff and bloom, the scatter's slug has a defined role, pickups sit higher.
- Dev panel (F1) with live tuning and match controls, debug overlays (F2–F8), the **Balance lab** and the **Map designer**.

## 0.2.1 — 2026-12-07 — Art assets (files only)

- First Blender-built models (frames, weapons, pickups, props) added to the project. Not shown in the game yet.

## 0.2.0 — 2026-12-07 — Watch mode

- Spectate all-bot matches from a phone or desktop: chase cam or first person, cycle between frames, and an auto-director that follows the fighting.
- Phone-friendly menu and HUD.

## 0.1.0 — 2026-12-07 — Arena prototype

- First playable build: UT-style movement (dodges, wall dodges, slides, jump pads), the Pulse Carbine, Scatter Cannon and Hydra Launcher with alt-fires, and armour, plating, overshield and health pickups.
- 4v4 Team Deathmatch on Refinery Yard against bots with navigation, perception and pickup timing.
- Frame-flavoured HUD (LINK SEVERED, RE-TETHERING) and synth audio.
`;function h(t){const a=[];let e=null;for(const n of t.split(`
`)){const o=/^##\s+(\d+\.\d+\.\d+)\s+[—-]\s+(\d{4}-\d{2}-\d{2})\s+[—-]\s+(.+?)\s*$/.exec(n);o?(e={version:o[1],date:o[2],title:o[3],items:[]},a.push(e)):e&&/^\s*-\s+/.test(n)?e.items.push(n.replace(/^\s*-\s+/,"").trim()):e&&e.items.length&&/^\s{2,}\S/.test(n)&&(e.items[e.items.length-1]+=" "+n.trim())}return a}const l=h(i),r="tethered.seenVersion";function c(t){try{return localStorage.getItem(r)!==t}catch{return!1}}function u(t){try{localStorage.setItem(r,t)}catch{}}const d=t=>t.replace(/[&<>"]/g,a=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[a]);function s(t){return d(t).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/`([^`]+)`/g,"<code>$1</code>")}function p(t,a){t.innerHTML=l.map(e=>`<section class="cl-entry${e.version===a?" current":""}">
  <h3><span class="cl-ver">v${e.version}</span> ${s(e.title)} <span class="cl-date">${e.date}</span></h3>
  <ul>${e.items.map(n=>`<li>${s(n)}</li>`).join("")}</ul>
</section>`).join("")}export{l as CHANGELOG,c as hasUnseenChanges,u as markChangesSeen,h as parseChangelog,p as renderChangelog};
