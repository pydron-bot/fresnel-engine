# Fresnel Studio Director

Open [Director](https://deeek.org/fresnel-engine/studio/director.html) in the engine showcase. Choose a world or open **Activities → Open Director** from Curbside Studio. Director uses the last saved street layout for that world, or the original layout. The mission draft is separate from the street layout and from the built-in jobs. The phone and desktop have independent local drafts.

## Build a courier route

1. Start with Test Lake. Tap **+ New**, name the mission and set a reward. Set a time limit in seconds or leave it at zero. A wreck can end the mission. Death always ends it.
2. Choose **Move target** and tap a road. **S** is the street layout's spawn. The dashed line connects objectives in order and ignores street topology. Zoom in for precise placement.
3. Set the first objective to **In a vehicle**. Add a second one, move it to another junction and choose **Park a vehicle** with a hold of 2 seconds. The player must stay below 0.8 m/s inside the ring. Leaving or rolling too fast restarts the hold.
4. Press **Play** and then **Start**. Curbside opens a custom drive in the same tab. Follow the distance and compass to the green rings. The reward goes to the workshop wallet. Use **Studio** to return.

Engine code can call `readDirector(json)` and create a `DirectorRun` from a mission in `fresnel-engine/experimental`. Pass elapsed seconds and a `DirectorFrame` to `step` during gameplay, pausing the clock during menus. Pay the reward on the transition to completion only.

## Write a branch

Open **Story**. Add a line and set the speaker and text. **+ Linked line** creates a reply pointing to a new line. A reply may also jump to another existing line or skip directly to an objective. In Dead Air, asking for a shortcut skips the first marker. Dialogue happens before the timer starts. An unlinked line stays in the draft. A loop must have an exit. Deleting a line sends incoming replies to the first objective.

## Direct the camera

Select **Cinema → Create opening** or try Dead Air's six-second take. The stage uses simplified street and building shapes on level ground. Scrub to a time and tap **+ Key here**. Choose the new key and set the camera position, aim and field of view. **Frame at key** aims at an actor's position at that instant. A cut holds until the next key. Linear movement keeps a constant speed. Smooth movement eases into and out of the key. Shortening a take rescales all tracks. Extending one leaves room at the end. Each track supports 128 keys over up to 180 seconds.

## Block an opening in Curbside

Add a person or a vehicle under **Cinema**. Choose its track, scrub, create a key and edit its X, Z and heading. **Face next** points the actor at the next marker. Set a costume and animation on a person. The animation changes at the key. Motion drives footsteps and wheel rotation. The timeline allows twelve actors.

**Play → Start** runs the opening in the game before the conversation. Pause, resume or skip it. Normal physics and the mission clock wait until control returns. Performers are temporary. They can pass through scenery or parked traffic. The coupe is a cinematic model and cannot be driven. Use Play to check terrain heights and obstructions.

## Score a mission

Open **Sound → Open Music**, compose a track and save it. In Director, **Attach draft** copies the score into Opening, Drive or Pressure. Reattach after making changes. Pressure starts with wanted stars or in the last 15 seconds and falls back to Drive. Playback follows the game's sound and volume settings. The score restarts on resume.

Use **+ Cue** to set a subtitle, effect and start time in the opening. Import up to 12 seconds of browser-decodable audio per cue. Each clip is stored as mono 16 kHz audio with its waveform. Locate the cue, then preview the take. Leaving the tab stops the audition. Shortening the opening can trim or silence cues. Limits are 48 cues and 1.5 MiB per mission soundtrack, and 3 million JSON characters across the entire Director project.

## Build a campaign

Open **Campaign**. Select a mission, arrange it earlier or later and toggle all missions it requires. Duplicate makes an independent copy. The editor refuses circular dependencies. Remove incoming dependencies before deleting a mission. Choose **Play campaign** to run the first available job, or **Play** in the header to rehearse only the selected mission.

Progress lives on this browser, separate for each Director project revision and map slot. Campaign mode records the chosen starting objective, each completed objective, elapsed time at the checkpoint and completed missions. **Continue campaign → Resume checkpoint** restores the objective and timer on a fresh drive from the map spawn. It clears a partial hold. Traffic, player position, heat and damage restart. Reset progress clears this revision's checkpoints and completion list. It leaves workshop cash and ordinary Curbside saves alone.
