# Fresnel roadmap progress

Branch `codex/engine-roadmap` · Base 23473a6 · [Plan](FRESNEL_ENGINE_ROADMAP.md) · [Editor instructions](tools/editor/README.md)

[Current status of all 14 projects](docs/roadmap/release9.md#roadmap-status-by-project) · [Compiled API examples](tests/docs/release9.ts) · [Qualification steps](docs/roadmap/release9.md#reproduce-the-release-checks)

## Half the shader building while loading · 9.0.0-rc.50 · Curbside 0.99.12

An iPhone loaded RC49 in 11.3 s and 22.5 s (RC48: 77.5 s, once), about half of it building shaders. Instanced meshes now share those builds. The first part of RC50; the rest of mobile reliability is still to come, and so is a report on this version.

## Loading steps in the session report, and less to compile · 9.0.0-rc.49 · Curbside 0.99.11

First device report: an iPhone in Chrome (WebGPU, `phone` tier) held 57–60 FPS for 3.6 minutes with no frame over 250 ms, and took 77.5 s to load, about 70 s of it preparing shaders. The report now carries the loading steps, and there is less to compile. The 15-minute run and the new loading time are still to come.

## Audit, blank-scene check and session reports · 9.0.0-rc.48 · Curbside 0.99.10

The [production plan](docs/roadmap/production-plan.md) is in, revised after an audit recorded in the [support matrix](docs/roadmap/support.md). CI now fails on a blank 3D scene, saves survive a rollback, and a play session on a device can be saved and judged. No device has been measured yet.

## Recorded sound, and emergency vehicles that keep to the road · 9.0.0-rc.47 · Curbside 0.99.9

Curbside has recorded sound and voices through the engine's new `SoundKit`, emergency and service vehicles that answer calls by road, and a rebuilt fire engine.

## motion and effects · 9.0.0-rc.46 · Curbside 0.99.8

The last of six Curbside graphics releases. A chase camera that answers to the drive (in the engine's camera rig), lit tyre smoke, crash and scrape sparks, and glass and rubble for everyone.

## streets · 9.0.0-rc.45 · Curbside 0.99.7

The fifth of six Curbside graphics releases. Kerb stones, road wear and reflecting puddles in the engine's urban kit, more parked cars, and the avenue's planting for everyone.

## people · 9.0.0-rc.44 · Curbside 0.99.6

The fourth of six Curbside graphics releases. Connected bodies with modelled faces, hands and clothes, and three ways of standing about, all in the engine's humanoid model.

## cars · 9.0.0-rc.43 · Curbside 0.99.5

The third of six Curbside graphics releases. A clear coat and glass that mirror the street, curved panels, soft headlight pools and shade under every car. The new finishes moved into the engine kits.

## light and shade · 9.0.0-rc.42 · Curbside 0.99.4

The second of six Curbside graphics releases. A warm, stronger sun over cool shade, sky light on the world, contact shade under buildings and calmer night bloom on High.

## Buildings with rooms in them · 9.0.0-rc.41 · Curbside 0.99.3

The first of six Curbside graphics releases. Set-back windows with rooms behind them on every City building, shopfronts in normal play, and roof coping, ledges and fins.

## Studio home and unchanged-buffer uploads · 9.0.0-rc.40 · Curbside 0.99.2 · TETHER 0.31.3

One page opens every Studio editor and project, Curbside and TETHER first. Dynamic vertex and instance buffers upload only when they change.

## Playtest and publish Director campaigns · 9.0.0-rc.39 · 0.99.1

Review route and story checks, inspect live objectives and review a test log. Publish a portable .fdirector campaign with the street map, scores, cinematics and voice clips.

## Director campaign progression · 9.0.0-rc.38 · 0.99.0

Order missions, require earlier jobs and continue from the last completed objective. Test Lake’s three-part Dead Air campaign takes a pirate station back on air.

## Director audio and subtitles · 9.0.0-rc.37 · 0.98.1

Add timed voice clips, effects and captions. Attach Studio scores to the opening, driving and pursuit phases.

## Direct the cast in Curbside · 9.0.0-rc.36 · 0.98.0

Stage characters and vehicles, choose animations and costumes, and play the opening on location before dialogue begins. Pause or skip a shot and return to the driving camera.

## Director camera timeline · 9.0.0-rc.35 · 0.97.1

Preview camera tracks in Studio. Scrub between shots, frame an actor, change focal angle and move through cuts or eased transitions.

## Branching conversations · 9.0.0-rc.34 · 0.97.0

Write radio dialogue in Director, connect replies and let the player choose a route. Dead Air has a shortcut to the broadcast deck.

## Studio Director missions · 9.0.0-rc.33 · 0.96.0

Create missions on four Curbside street maps. Place, order and test objectives, set time limits and rewards, and require a stop, escape, arrival on foot or drive through a marker.

## Studio music editor · 9.0.0-rc.32

Compose with the Exo Genesis piano roll, section arranger and drum sequencer in Studio. Open Night Ferry, change the melody and attach a copy to a classic scene for playback. Music JSON imports and exports separately, and scene exports include the attached score.

## Campaign objectives · 9.0.0-rc.31 · 0.95.1

Live driving and combat events advance job and frenzy counters. Named objectives reserve nearby actors from the existing pools, follow the remaining targets on GPS and reject unrelated events. Combo challenges use the highest chain. Chaos Run receives score awards once.

## Campaign transfer rehearsal · 9.0.0-rc.30 · 0.95.0

The showcase now uses a separate copy of campaign progress. A replacement installed at the classic path copies the old wallet and four map saves once, keeping the source for rollback. Other installations retain separate profiles. In Curbside Studio, use Activities to edit existing jobs, dialogue, races, payphones, package locations and timed challenges.

## Battery saver · 9.0.0-rc.29 · 0.94.0

Switch to a 30 FPS display cap during play while retaining the fixed 60 Hz simulation. Turning it off restores the normal display rate.

## Camera comfort · 9.0.0-rc.28 · 0.93.0

Reduce shake and flashes in Display or Settings and Save. The game starts with the device preference for reduced motion and remembers your override.

## Rain and reflections · 9.0.0-rc.27 · 0.92.0

Wet asphalt catches the sky at grazing angles. Rain changes the reflected colour and roof lights. Phone shaders skip rain ripple calculations.

## Traffic and pursuit · 9.0.0-rc.26 · 0.91.0

Police follow the actual rear bumper, disengage after ramming and search in sectors. Traffic slows near wrecks. Pedestrians react based on distance, bravery and where they are looking.

## Blender fleet · 9.0.0-rc.25 · 0.90.0

All 25 vehicle types use one Blender pack. Traffic and police wheels turn with their signed travel. The smallest distant proxies omit wheels.

## Regional scenery · 9.0.0-rc.24 · 0.89.0

Low Key and Northridge now start at their authored locations. Look for locally planted vegetation and new landmark models. Custom test drives use your chosen spawn.

## City districts · 9.0.0-rc.23 · 0.88.0

Five districts have distinct gateway signs, lighting and new planting. The Curbside inspector can show an orbitable 3D preview of street props.

## Test Lake · 9.0.0-rc.22 · 0.87.0

Start on Main Street facing the new gateway. The Studio map includes lakeside planting, a wooded avenue and a mountain skyline.

## World authoring tools · 9.0.0-rc.21 · 0.86.1

In Studio Worlds, select several objects, rotate or resize them, duplicate a group, snap to a grid and scatter a grove. The classic importer can now open multi-megabyte models.

## Curbside Studio · 9.0.0-rc.20 · 0.86.0

Open any of the four maps in Studio. Find and replace street props, adjust buildings, move roads and test-drive the draft with separate progress. Studio Worlds also opens Blender models and stores them in portable world files.

## Patrols and explosions · 9.0.0-rc.19 · 0.85.0

- A witness report now carries the same heat as a direct sighting. Minor collisions cool faster. Patrols search the last known position at one and two stars. Stay hidden to fill the turquoise bar, or leave the circle to fill it twice as fast.
- Vehicle explosions now throw jets of flame and debris, push dust along the road and leave a wind-driven column of smoke. Chain reactions share the particle budget.

[Phone routes and verification](docs/roadmap/curbside.md)

## Sound, Settings and Blender cars · 9.0.0-rc.18.2 · 0.84.2

Sound starts on the first tap or key press. Settings now has a saved Sound switch, a test chime and larger controls. Swipe to scroll while Done stays in reach.

Curbside 0.84.2 loads the eight Blender replacement models by default across normal play, After Hours and the offline edition. The showcase cover and Street Detail button now open the same teal sports car. Race rules, driving physics and the other vehicle types are unchanged.

## Distance transitions · 9.0.0-rc.18.1 · 0.84.1

Fresnel keeps the wind weights, paint, decal coordinates and wheel pivots that Curbside uses on distant meshes. The simplifier copies linked vertex data from a single sample per cluster, so a part ID stays paired with its original color. Instanced traffic state still comes from the culler.

## Park gardens and breakable storefronts · 9.0.0-rc.18 · 0.84.0

Curbside 0.84.0 adds planted flower beds, textured lawns and mulch, and visibly falling shop signs, balconies and trim. It also fixes folded legs after knockdowns, solid utility poles on Low Key, phone HUD overlaps and the three-cooler route in Shore Leave. See the [developer notes](docs/roadmap/curbside.md).

## Street windows · 9.0.0-rc.17 · 0.83.0

Curbside 0.83.0 adds four district-weighted shop interiors with view-dependent depth and night lighting, rebuilt Blender arcades and a single instanced window draw. See the [developer notes](docs/roadmap/curbside.md).

## Wind in the canopy · 9.0.0-rc.16 · 0.82.0

Curbside 0.82.0 animates Blender palms, flowering trees and hedges from wind and local storms. Rooted trunks and hard surfaces stay still, and existing plant batches keep their draw counts. See the [developer notes](docs/roadmap/curbside.md).

## Portable Studio worlds · 9.0.0-rc.15

Studio exports whole worlds as `.fworld` files and imports them into new slots. Concurrent saves detect conflicts and offer a recoverable copy. [Open Studio Worlds](https://deeek.org/fresnel-engine/studio/world.html?world=sample) or [read the archive guide](docs/roadmap/studio-worlds.md#whole-world-files).

## Eight-car garage · 9.0.0-rc.14 · 0.81.0

Curbside 0.81.0 adds pickup, taxi, police SUV and wagon models. All eight Blender cars have visible interiors, wheel travel fitted to the model, and progressive impact deformation in sport mode. See the [developer notes](docs/roadmap/curbside.md).

## Street materials · 9.0.0-rc.13 · 0.80.0

Curbside 0.80.0 adds four original Antigravity textures to Street Detail. Asphalt and concrete respond to wetness, brick follows the wall mask, storefront metal has brushed grain and glass and paint pick up edge highlights. See the [developer notes](docs/roadmap/curbside.md).

## Street lighting · 9.0.0-rc.12 · 0.79.0

Curbside 0.79.0 uses warm white streetlights, dipped beams that soften and spread at low speed, brake reflections tied to wetness and contact shadows fitted to each vehicle. See the [developer notes](docs/roadmap/curbside.md).

## Phone frame pacing · 9.0.0-rc.11 · 0.78.0

Curbside 0.78.0 reduces distant scenery and then internal resolution under sustained pressure on phones. Battery mode caps rendering at 30 fps and preserves 60 Hz physics. See the [developer notes](docs/roadmap/curbside.md).

## Wet streets · 9.0.0-rc.10 · 0.77.1

- [Rain at night](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&hour=22&rain=1) · [Overhead](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=overhead&hour=22&rain=1)
- Filtered road grain replaces the repeating ripple pattern. In a stationary WebGPU test with the phone tier, seed 17, sport handling and dry pavement at 16.5 hours, median draws over 90 frames rose from 86 to 96 with Street Detail. Median triangles rose from 139,389 to 161,749. This measures rendering work at one camera on a desktop GPU. Physical phone frame times and thermal testing remain open.

## Curbside Street Detail · 9.0.0-rc.9 · 0.77.0

- [Day](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1) · [Night](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&hour=20) · [Wall impacts](https://deeek.org/fresnel-engine/curbside-city/index.html?impact=1) · [Asset guide](docs/roadmap/curbside.md)
- Blender exports now feed the vehicle library, prop instancer, nearby storefronts and fragment pools. Street Detail is optional while sustained phone testing remains open.
- Regular Curbside and After Hours share angle-dependent neon reflections. Camera, pause and map taps use the multi-touch recognizer. The controller buffers short pedal presses for one simulation tick.
- The published Worlds entry now starts the editor explicitly. The gallery smoke test loads the production page and exercises Play.

## Studio Worlds · 9.0.0-rc.8

- Verified touch editing, crash recovery and streaming in Chromium on desktop WebGPU. The 256-tile sample peaked at 12 resident tiles in play. Each live tile owns its GPU index buffer so unloading a neighbour leaves visible geometry intact.
- [Touch sample](https://deeek.org/fresnel-engine/studio/world.html?world=sample) · [256 tiles](https://deeek.org/fresnel-engine/studio/world.html?world=stress&n=16) · [Guide and measurements](docs/roadmap/studio-worlds.md)
- The multi-tile editor supports continuous brushes, stable object IDs, undo, dirty saves and streamed play. Imported models, portable whole-world exports, complete gameplay and coordination across tabs remain open.

## Unified weather · 9.0.0-rc.7

- [Drive the tornado route](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&tornado=1), [try snow](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&storm=1&rain=snow) or [fly the valley](https://deeek.org/fresnel-engine/cloud-lab/index.html?tornado=1&at=funnel). These opt-in routes use a shared wind and precipitation field, road history and adaptive rendering.
- Local lighting now feeds sky probes and reflections. Per-ray depth estimates handle overlap with distant cloud layers. [Integration and remaining limits](docs/cloud-formations.md). Physical phone profiling remains open.

## Living storm fronts · 9.0.0-rc.6

- [Scrub a storm](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1) or [stand in the rain](https://deeek.org/fresnel-engine/cloud-lab/index.html?storm=1&at=rain). Three cells share moisture and react to outflow. Lighting includes two indirect transport estimates, mutual shading and optional internal flashes.
- GameSky accepts a local front, combines its precipitation with background weather and exposes point samples. The valley connects the same field to rain particles and sound. [API and verification](docs/cloud-formations.md).

## Cloud generator · 9.0.0-rc.5

- [Generate a cloud](https://deeek.org/fresnel-engine/cloud-lab/formations.html) or [fly through weather](https://deeek.org/fresnel-engine/cloud-lab/index.html?tour=1). The generator runs on the same sky and post pipeline as games. [Integration, budgets and limitations](docs/cloud-formations.md).

## TETHER flagship · 0.27–0.31

[Dock lighting and weapon handling](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) · [Movement course](https://deeek.org/fresnel-engine/tethered/index.html?drill=course) · [Rift Crossing](https://deeek.org/fresnel-engine/tethered/index.html?map=rift) · [Host Quick Play](docs/roadmap/tether-quick.md)

Try directional hit effects and spatial audio, then vault, slide and mantle through the timed range. Rift Crossing adds a Hammer sled and six breakable shutters. Quick Play pairs two users, fills remaining slots with bots and persists server-scored results. The public static client needs a separate match host.

## Curbside regional contracts · 0.76.0

[Choose a region](https://deeek.org/fresnel-engine/curbside-city/index.html?map=northridge&afterhours=1) · [Guide](docs/roadmap/curbside.md#other-regions)

Low Key, Northridge and Test Lake each have three contracts, region-specific lighting, progress and replay boards. Curbside 0.75.1 fixed the swimming offset on respawn. The Test Lake bridge now stays dry across both lanes.

## Shared playback, mobile detail and recovery · 9.0.0-rc.4

[Route playback](https://deeek.org/fresnel-engine/replay/index.html) · [Packet recovery](https://deeek.org/fresnel-engine/sync-lab/index.html#trial)

Inspect game routes in 3D, scrub the speed plot and compare delayed network clients. Studio preserves concurrent edits in recoverable drafts. Curbside and TETHER record compact tracks. Bay and Curbside share adaptive detail. Network trials run locally. [Guide](docs/roadmap/playback.md)

## Curbside After Hours · 9.0.0-rc.3

[After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1) · [Offline edition](https://deeek.org/fresnel-engine/curbside/index.html)

Drive three dusk contracts and chase a replay of your best run. Try sport handling and adaptive phone weather, or install the standalone game. The regular launch keeps its standard driving model. Phone checks used a desktop browser and emulated viewports. [Guide](docs/roadmap/curbside.md)

## TETHER orbital deployment · 9.0.0-rc.2

[Relay Control](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) · [Offline edition](https://deeek.org/fresnel-engine/tether/index.html)

Play Nightfall Array with touch, controller or mouse. Capture relays, rank up locally and take the standalone edition offline. Private rooms use an optional trusted server with two pilots and bots. [Guide](docs/roadmap/tether.md)

## Engine showcase and package checks · 9.0.0-rc.1

[Scene gallery](https://deeek.org/fresnel-engine/index.html#field-guide)

Explore seven scenes from rendered previews and test the packed library with strict NodeNext and Bundler imports. Release candidate. Device qualification and the remaining roadmap items are tracked in the guide. [Guide](docs/roadmap/release9.md)

## Road performance · 8.23.0

[Dry road](https://deeek.org/fresnel-engine/bay/index.html?benchmark=dry) · [Wet road](https://deeek.org/fresnel-engine/bay/index.html?benchmark=wet)

Compare dry and wet chase-camera runs with CPU and GPU percentiles, hitches and the slowest 60 frames. Adaptive mobile rendering also spaces out live reflections under load. Hardware qualification is open. [Guide](docs/roadmap/frame23.md)

## Relay Lab · 8.22.0

[Relay Lab](https://deeek.org/fresnel-engine/sync-lab/index.html)

Compare predicted and accepted motion through delay, a large jump and a dropped connection. The public lab runs locally. A trusted WebSocket relay can enforce displacement limits. [Guide](docs/roadmap/sync22.md)

## Amber Reach · 8.21.0

[Amber Reach](https://deeek.org/fresnel-engine/stream-lab/index.html)

Fly over a streamed landscape, inspect the tile budget and jump 4,096 km to test relocation. The system budgets generated terrain using declared per-tile costs. [Guide](docs/roadmap/stream21.md)

## Studio signals · 8.20.0

[Studio signals](https://deeek.org/fresnel-engine/studio/index.html?sample=signals)

Edit material graphs and time a gate sequence with waits and actions, then play the result. The Signals sample includes graph validation and undo. [Guide](docs/roadmap/studio20.md)

## East Quay crossing · 8.19.0

[Crossing](https://deeek.org/fresnel-engine/bay/index.html?stop=crowd)

Open or close the shortcut to reroute pedestrians around planters and each other. A closing barrier waits for walkers to clear the gap. [Guide](docs/roadmap/crowd19.md)

## Walk, turn and reach · 8.18.0

[Call station](https://deeek.org/fresnel-engine/bay/index.html?stop=reach)

Blend a walking approach with a targeted hand press at three heights and inspect contact at half speed. The panel is authored for the Bay character rig. [Guide](docs/roadmap/reach18.md)

## Recovery in eight directions · 8.17.0

[Side step](https://deeek.org/fresnel-engine/bay/index.html?stop=recover)

Try a protective side step at 32 N·s or change direction and replay in slow motion. Recovery held 116 of 128 trials on level ground, with six falls and six unstable outcomes. [Guide](docs/roadmap/step17.md)

## Wet handling · 8.16.0

[Wet handling](https://deeek.org/fresnel-engine/bay/index.html?stop=handling)

Test load transfer, individual tyre grip, suspension travel, impact dents and repairs on the quay. This optional course leaves the regular drive model in place. [Guide](docs/roadmap/driving16.md)

## Moonlit water · 8.15.0

[Moonrise](https://deeek.org/fresnel-engine/bay/index.html?stop=moon)

Follow moonlight across waves and watch rain soften the reflection. One directional light supplies shadows on the higher tiers. [Guide](docs/roadmap/moon.md)

## Salt garden · 8.14.0

[Salt garden](https://deeek.org/fresnel-engine/bay/index.html?stop=cove)

Explore a sculpted shoreline with wet sand, boulders, flowering succulents and wind-driven palm fronds. The garden is decorative and remains outside the walkable area. [Guide](docs/roadmap/garden.md)

## Frame timing · 8.13.1

[Drive with the counter enabled](https://deeek.org/fresnel-engine/bay/index.html?stop=cockpit&fps=1). The [frame meter](docs/roadmap/bay.md#live-frame-timing) averages CPU work over completed frame intervals and GPU time over available render samples. The switch works independently of adaptive quality.

## Light and landscape · 8.13.0

[Cockpit](https://deeek.org/fresnel-engine/bay/index.html?stop=cockpit) · [Changing light](https://deeek.org/fresnel-engine/bay/index.html?stop=gloss) · [Façades](https://deeek.org/fresnel-engine/bay/index.html?stop=facades) · [Grove](https://deeek.org/fresnel-engine/bay/index.html?stop=grove) · [Sundown](https://deeek.org/fresnel-engine/bay/index.html?stop=sundown)

- The [rolling probe](docs/roadmap/waterfront.md) locks one origin per capture and publishes after six faces and filtering. The coast supplies actual weather and sky colours to the engine's post-processing pipeline.
- The [cockpit](docs/roadmap/cockpit.md) shares the player's driving simulation. [Shop fronts](docs/roadmap/facades.md) use a room atlas. The [highlands](docs/roadmap/highlands.md) add ground cover, pines and rock detail within the existing terrain streamer.
- The probe captures a simplified district without live traffic. Phone and Low use smaller captures and a longer travel threshold. Physical phone timing remains to be measured.

## North Quay · 8.12.0

[Coupé](https://deeek.org/fresnel-engine/bay/index.html?stop=coupe) · [Market](https://deeek.org/fresnel-engine/bay/index.html?stop=market) · [Marina](https://deeek.org/fresnel-engine/bay/index.html?stop=marina) · [Beacon](https://deeek.org/fresnel-engine/bay/index.html?stop=beacon)

- The [waterfront tour](docs/roadmap/waterfront.md) brings Render Lab’s reflection probe into Bay. One simplified district capture lights the car and other reflective materials. The phone tier uses 64 pixels per face.
- Drive the same car you inspect. The market, rigged sailboats and lighthouse share the district’s weather and clock. The boats stay moored. The capture stays at the parking strip during the drive.

## Protective steps, falls and Tidewalk · 8.11.0

[Step](https://deeek.org/fresnel-engine/bay/index.html?stop=step) · [Fall](https://deeek.org/fresnel-engine/bay/index.html?stop=fall) · [Tidewalk](https://deeek.org/fresnel-engine/bay/index.html?stop=trail) · [Portrait](https://deeek.org/fresnel-engine/bay/index.html?stop=portrait)

- [Stepping](docs/roadmap/stepRecovery.md) held 55 of 128 pushes with zero external assistance. The planted profile held 47. The single fore/aft step still fails under strong sideways pushes.
- [Knockdown](docs/roadmap/fall.md) uses the same rig for the stumble, fall and assisted rise. Removing the lift left the character on the ground in testing.
- [Route locomotion](docs/roadmap/trail.md) plans foot placement across the 13.92 m course with animation and inverse kinematics. Autonomous physical walking is still open.
- The [featured athlete](docs/roadmap/characterDetail.md) uses local fabric textures and more detailed geometry on both tiers. Games and crowd meshes retain their current assets.

## Wet surfaces · 8.10.0

[Compare finishes](https://deeek.org/fresnel-engine/bay/index.html?stop=reflections) at the same camera angle. The new [shader feature](docs/roadmap/rain.md) uses the Render Lab ripple function, porous darkening and analytic sky and lamp highlights. It is opt-in on all tiers.

## Adaptive stance and gait preview · 8.9.1

[Try a shove](https://deeek.org/fresnel-engine/bay/index.html?stop=planted) · [Watch a walk and jog](https://deeek.org/fresnel-engine/bay/index.html?stop=movement)

- The [planted controller](docs/roadmap/balance8.md) now damps torso roll, bends the knees under load and uses a continuous stance target. With the same side push, roll reversals fell from 14 to 3. The 128-push sweep returned 47 held, 76 fell and 5 unstable, with zero measured assistance. The trial can continue live after scoring.
- A [scripted gait example](docs/roadmap/movement.md) uses the standard skeleton with a new close-up character, foot placement and contact shadows. It demonstrates walking, jogging and braking without camera bob. Protective stepping, autonomous walking and fall recovery remain open.

## DMS standing posture · 8.9.0

[Compare standing profiles](docs/roadmap/balance8.md) · [Try a shove](https://deeek.org/fresnel-engine/bay/index.html?stop=planted) · [Check quiet standing](https://deeek.org/fresnel-engine/bay/index.html?stop=idle)

- The planted controller uses relative joint motors in double support. Quiet standing stayed below 2.83° for 60 simulated seconds. Following 25 N·s shoves from either side it stayed below 5° from second 3 through second 60 with zero measured assistance.
- The stricter score rejects the old damped lean. Of 128 pushes, 33 held, 12 remained unstable and 83 fell with planted balance. The original 8.4 figures below used a different definition of a hold.
- Next work includes forward and backward disturbances, protective steps outside the support area, fall recovery and locomotion. The flat-ground trial leaves gameplay controllers unchanged.

## Eight follow-up milestones · 8.8.0

[Open the showcase](https://deeek.org/fresnel-engine/#milestones) · [Interactive walkthrough and examples](docs/roadmap/bay.md#try-the-milestones)

| Version | Revision | Working result | Remaining work |
|---|---|---|---|
| 8.1 | da7a048 | [Ocean and materials](docs/roadmap/coast81.md) add wind-driven waves, foam, reflected sky and three generated base colors. | The harbour geometry remains stylized. Water uses an analytic reflection. |
| 8.2 | 7912d01 | [Studio](docs/roadmap/studio8.md) exports prefabs and runs one visual rule per box during Play. | Standalone Bay does not execute Studio blocks. General script graphs and live prefab links remain open. |
| 8.3 | f27eeeb | [North Ridge](docs/roadmap/highlands.md) streams 256 m terrain tiles with stitched level-of-detail transitions and a bounded resident set. | The procedural uplands support flight. Vehicles and walking stay in town. |
| 8.4 | 81240dd | [Balance trials](docs/roadmap/balance8.md) compare an identical shove with stock damping and 20% higher damping. | Both rely on the existing learned motors. Autonomous recovery after falling remains open. |
| 8.5 | 99659b4 | [Rigid debris](docs/roadmap/rigid8.md) rotates, collides, sleeps and accepts a second impulse. | The solver handles boxes and a sampled floor. Loose fragments remain local. |
| 8.6 | f53bbff | [Adaptive quality](docs/roadmap/adaptive8.md) scales underneath the Phone pixel cap and reports its current budget. | Physical iPhone and laptop thermal testing remains open. |
| 8.7 | c6cb844 | [Relay rooms](docs/roadmap/bay-session.md) validate gate distance, restore snapshots and support optional SQLite storage. | Trusted, single-process relay. Authentication, verified movement and public hosting remain open. |
| 8.8 | [Release notes](CHANGELOG.md#880) | A [90-second storm](docs/roadmap/stormFront.md) affects Curbside traction and Tethered precipitation. | The games retain their own simulations. Weather progresses on each local game clock. |

### Verification in 8.8

- Local suite passed 1,777 tests in 221 files. One Tethered symmetry check skips the asymmetric assault map. TypeScript, library, standalone Studio and showcase builds passed. Vite still warns about large chunks. A clean offline consumer compiled and ran [the example](tests/docs/milestones8.ts) from the 8.8 tarball. Balance trials are in `fresnel-engine/characters` so the experimental core has no dependency on character physics.

- The WebGPU High run loaded three 1024 × 1024 base colors. WebGL 2 Phone loaded zero image maps for those surfaces. The timing comparison disables adaptive quality to preserve a consistent drawing size.
- On the controlled 25 N·s lateral push, stock damping fell and the higher damping held with zero measured assistance. Across 128 directions and strengths the scores were 58 and 62 holds. The shipped DMS defaults are unchanged.
- A two-browser WebSocket check opened the pier and restored a local bookmark. A separate relay test checked a restart, expiry and late joins. The public showcase uses local tabs unless a relay is explicitly supplied.
- A Phone-preset launch from Bay at 21:00 and 20% rain reached 23.5% after six simulated seconds in each game. Curbside reported 0.883 grip and Tethered drew 28 rain streaks. These are functional desktop Chromium checks.

## Fresnel Bay · 8.0.0

[Tour the district](https://deeek.org/fresnel-engine/bay/index.html) · [Compare performance](https://deeek.org/fresnel-engine/bay/index.html?benchmark=1) · [Walkthrough and developer examples](docs/roadmap/bay.md)

| Version | Revision | How to verify |
|---|---|---|
| 7.53.0 | 6ef88f4 | Travel the district in Tour, Walk or Fly. Open Options to export frame intervals. |
| 7.54.0 | 7c3af0a | Change time and rain. Watch the sea, sky and shoreline respond. |
| 7.55.0 | 12f22fb | Fly inland to load external tree cells. Check the mounted cell cap of 9 on Phone or 16 on High. |
| 7.56.0 | 9fb2741 | Walk to the pier. Break the five boards into 30 fragments and cross the cleared path. |
| 7.57.0 | 6a91c6c | Observe animated walkers and trigger a supervised shove with Test balance. |
| 7.58.0–7.58.1 | 902cf08, b2b5bc6, 695c977 | Drive in traffic. Check wet grip, sustained suspension height and lane tracking. |
| 7.59.0 | 7c726b0 | Edit a beacon in Studio and reopen the local preview with Save & explore Bay. |
| 7.60.0 | 495ddbb | Share presence and the gate in two tabs. Restore a locally saved view. |
| 7.61.0 | f4668ad | Launch Curbside and Tethered from the same rainy evening in Bay. |
| 8.0.0 | [Release notes](CHANGELOG.md#800) | Inspect the expanded 804-node district and tiered cloud rendering. Compare the same 600-frame flight twice and export the results. |

### Release checks and limits

- Local suite on Node 24 passed 1,737 tests across 215 files. One mirror-symmetry check skips the asymmetric Tethered assault map. Engine, examples, tests and Studio passed TypeScript checks. Library, editor and showcase builds passed with bundle size warnings. A separate offline project installed the packed library, compiled the Bay example and exercised the exported runtime.
- Chromium checks covered WebGPU and WebGL 2. The touch-sized WebGPU run added a node in Studio and loaded an 805-node preview. At 21:00 with 80% rain Curbside reported 0.6 grip and Tethered reported 0.792 cloud coverage. Local tabs shared the open gate and a separate WebSocket trial used the loopback relay.
- The release is a GitHub milestone. Device qualification needs sustained physical phone and laptop runs. The development relay has no authentication or authoritative simulation. DMS reactions still use assistance. The experimental package and Studio remain in development.
- Compared with the 7.52 snapshot below, the editor now handles the Bay district, streaming reads external cells, and presence uses real transport and interpolation. Dense-world stress tests, multi-tile terrain, broader authoring support and network latency trials remain open. The remaining items in the historical table still apply unless superseded above.

### North Quay timing check

One run per setting on hive1 in Chromium with NVIDIA Pascal hardware, a 1,100 × 650 viewport and a 60 Hz display target. Each JSON export matched its 600 recorded intervals after 90 warm-up frames. Phone denotes a graphics preset on the same desktop GPU. The runs check the comparison tool and have no mobile performance threshold.

| Backend | Preset | Buffer | Mean FPS | p95 (ms) | Worst (ms) |
|---|---|---|---:|---:|---:|
| WebGPU | Phone | 858 × 507 | 60.0 | 17.4 | 20.8 |
| WebGPU | High | 1,100 × 650 | 59.6 | 18.0 | 44.8 |
| WebGL 2 | Phone | 858 × 507 | 60.0 | 17.4 | 30.7 |
| WebGL 2 | High | 1,100 × 650 | 58.4 | 17.5 | 77.6 |

## Integrated preview · 7.52.1

Start with the [developer guide and executable examples](docs/roadmap/README.md). In the showcase choose **Engine Features → Roadmap lab**. All 14 projects have working increments. Several APIs and Studio features are still experimental. The table tracks the remaining work for production qualification.

| Version | Revision | How to verify |
|---|---|---|
| 7.46.0 | ae39520 | DMS support probes, evaluation fixes and scene transitions through 9d89fbb. Use the [Workbench controls](docs/roadmap/workbench.md) to distinguish assistance from recovery. |
| 7.47.0 | c1b0db6 | Build the library and import `fresnel-engine/experimental` and `fresnel-engine/vehicles`. |
| 7.48.0 | 3bd6e35 | Open a route in the roadmap lab, drop one packet and synchronize. Open the wall in Studio. Launch [both game integrations](docs/roadmap/games.md). |
| 7.49.0 | d83ed4c, 6db61b9 | Save a hidden prop and reload it in another Play session. Compare fractional-rate replay traces. Check both inspector drawers in the production build. |
| 7.50.0 | 5728f83, 8a12901, 2fc89f5, 5ad2b58 | Filter paused outlines by selection or ray hit, export a single physics step and hide or restore props using touch controls. |
| 7.50.1 | 86a4280 | Select High in Studio and repeatedly switch between Edit, Play and paused inspection. Compare the resource counts after every return to Edit. |
| 7.51.0 | 07b948d, f9d2f4e · [Phone comparison](docs/roadmap/games.md#compare-phone-rendering) | Tap the blue camera button to cycle views. Run Curbside's third-person route with and without the weather demo's phone pixel cap. |
| 7.52.0 | eff6865, db1034a · [Physics walkthrough](docs/roadmap/05-progress.md) | Open the lab wall in Studio, compare one-second walks, resize a collider and inspect contacts from a separate camera. |
| 7.52.1 | 183514b · [Scene benchmark](docs/roadmap/01-progress.md) | Rebuild 250 to 2,500 colliders and verify the ray hit after each run. |

| Track | In the 7.52 branch | Remaining validation or implementation | Commit |
|---|---|---|---|
| [01 · Serialization](docs/roadmap/01-progress.md) | Reject malformed archives and sort embedded assets deterministically | Future component migrations | 2c6949d |
| [02 · Profiler](docs/roadmap/02-progress.md) | Report draw counts, memory counters and optional smoothed GPU time alongside bounded CPU samples | Measure overhead and continuous device performance | c212e32 |
| [03 · Assets](docs/roadmap/03-progress.md) | Inspect GLB hierarchy, bounds, materials, animations and dependencies in Studio | Offline texture and LOD derivatives | 2c6949d |
| [04 · Editor](docs/roadmap/04-progress.md) | Use draggable dividers, keyboard shortcuts, tier switching, mobile panels and a movement pad | Large-scene editing, multi-tile terrain and physical device tests | c212e32 |
| [05 · Physics inspection](docs/roadmap/05-progress.md) | Edit box colliders, record XZ walking contacts and orbit a frozen frame | Dynamic body contacts and rounded-shape handles | eff6865 |
| [06 · Streaming](docs/roadmap/06-progress.md) | Hide and restore props by touch and save visibility across Play sessions with revision checks | Stream source data from disk and measure dense-cell work | d83ed4c |
| [07 · Fracture](docs/roadmap/07-progress.md) | Pool visual shards separately from persistent panel damage | Arbitrary geometry and authoring support graphs | 8c29f1c |
| [08 · Animation](docs/roadmap/08-progress.md) | Choose authored contact events and exponential speed blending | Directional blend spaces and layer masks | acb7818 |
| [09 · Materials](docs/roadmap/09-progress.md) | Import and export shared surfaces with generated base color and roughness maps | External texture catalog and typed shader graph | cadf55f |
| [10 · Navigation](docs/roadmap/10-progress.md) | Check a swept disc against thin obstacles along each gate segment | Baked polygon meshes, alternate corridors and steering | cc0ced0 |
| [11 · IK](docs/roadmap/11-progress.md) | Stabilize bend direction and constrain end-effector orientation | Rig-specific joint limits and asymmetric twist | acb7818 |
| [12 · Vehicles](docs/roadmap/12-progress.md) | Compute wheel loads and compare traces at fractional display rates | Full wheel solver integration and handling validation | 776c216 |
| [13 · Weather](docs/roadmap/13-progress.md) | Restore seeded weather and apply wetness to Curbside visuals and grip on request | Calibrate local zones against rendered surfaces | 488dfc5 |
| [14 · Replication](docs/roadmap/14-progress.md) | Acknowledge per-client baselines and recover after missing deltas | Real transport, interpolation and latency trials | a9908f2 |

### Verification at 7.52.1

- 1,685 tests passed across 207 files, with one skipped. A strict zero-assist walking handoff remains an expected failure in the DMS research suite. The default weights remain unchanged.
- Engine, examples, tests and standalone editor passed TypeScript checks. The library, Studio and showcase production builds passed. Vite still warns about chunks above 500 kB.
- Chromium on hive1 exercised Studio with hardware WebGPU on NVIDIA Pascal and forced WebGL 2 via Vulkan. Checks included a 1.5× pixel ratio, panel dragging, touch-sized controls, GLB round trips, paused inspection, invalid checkpoints and Play isolation.
- The 15-block lab loses three colliders, opens a three-waypoint path and catches up a client from 15 to 12 blocks after a dropped update. The exported scene reopened under the medium tier. The separate tailnet HTTP preview negotiated WebGL 2.
- The seeded one-run assisted shove in Workbench passed the scenario and failed strict-zero with 351.6 J measured. Passing the scenario alone does not establish independent balance.
- These checks cover functionality. No sustained phone or gaming-laptop performance claim follows from an emulated viewport or a short run on hive1.
- After the Tethered fixes, 241 focused tests passed with one skipped. A full 240-frame bot capture ran on both backends with a zero-light phone budget. The smoke test triggers a flash explicitly to exercise the same path independently of bot behavior.

### Collider setup

On hive1 with Node 24.22.2, the [benchmark](scripts/bench-hierarchy.mjs) compared the packaged 7.52.0 library with the 7.52.1 production build. Each number is the median of three runs in fresh processes. Each run used one warm-up and the median of five timed rebuilds.

| Box colliders | 7.52.0 | 7.52.1 |
|---:|---:|---:|
| 250 | 5.66 ms | 1.76 ms |
| 1,000 | 74.57 ms | 2.92 ms |
| 2,500 | 468.62 ms | 5.32 ms |

These times cover construction of static collision bounds and the collision world for independent boxes. Scene loading, frame rendering and the verification raycast are outside the timed interval.

### Rendering experiments

Render Lab’s pavilion window and top-down color pass failed to compile on the NVIDIA WebGPU adapter. The generated WGSL indexed a component of another vector selection. The revised shaders use direct component reads or a named RGB value. The same change covers the reflection probe. Cloud Lab starts its clock on the first animation callback and keeps unbounded frame intervals separate from the capped simulation step.

The [lab checks](docs/roadmap/README.md#verify-a-release) reached 40 frames on Render Lab (Phone), Cloud Lab (Cumulonimbus) and the Wet streets example with both WebGPU and WebGL 2. These short runs check startup and rendering. They include compilation costs and do not measure sustained performance.

### Walk test and physics inspection

On both renderers the same 60 fixed steps ended at Z = 0.52 m with [the intact wall](docs/roadmap/studio-752-contact.png) and Z = 0.00 m with [the opening](docs/roadmap/studio-752-opening.png). The 390-pixel layout returned the same snapshots as desktop. Orbiting and switching views preserved the exported frame. Widening the adjacent collider stopped the walk and Undo restored the opening. The six high-tier Play cycles retained 30 textures, 34 geometries and 22 render targets each time.

### Curbside touch controls

The [on-foot view](docs/roadmap/curbside-751-foot.png) and [left-handed weather demo](docs/roadmap/curbside-751-weather.png) show the 852 × 306 layout in Chromium. The touch test taps the same position to switch through all three cameras, exits the vehicle, rotates the viewport, and checks that the camera button moves to the opposite corner for left-handed play. Tethered records frame samples in the background. Both games expose live readouts through the [diagnostic links](docs/roadmap/games.md).

### Curbside third-person driving

The 7.51.0 weather demo caps the phone canvas at 1.2 pixels per CSS pixel. It uses the same steering, traction and weather simulation. The weather text refreshes at most four times per second. The usual Curbside launch keeps its existing preset. Use [the comparison links](docs/roadmap/games.md#compare-phone-rendering) to try both resolutions.

On hive1, an eight-second `chaseview` run used Chromium with a touch viewport of 852 × 393, 3× display density, iOS device detection and seed 1234. The runs used hive1's NVIDIA GPU. These measurements used the diagnostic readout. Add `&metrics=1` to show it in 7.51.0. Regular play skips creating the readout.

| Renderer | Version | Drawing buffer | Readout changes | Frame time p95 | Peak draws |
|---|---|---|---|---|---|
| WebGPU | 7.50.1 | 1229 × 567 | 474 | 17.4 ms | 107 |
| WebGPU | 7.51.0 | 1022 × 471 | 31 | 17.4 ms | 107 |
| WebGL 2 | 7.50.1 | 1229 × 567 | 474 | 17.4 ms | 107 |
| WebGL 2 | 7.51.0 | 1022 × 471 | 31 | 17.4 ms | 107 |

The weather demo drew 31% fewer pixels. The measured frame time remained the same at this display cadence. The reduced render resolution can soften distant detail. Sustained performance in Chrome on a physical iPhone 15 Pro remains unverified.

The standard launch retained a 1229 × 567 drawing buffer in both 7.45.1 and 7.51.0 under the same WebGPU viewport. The older build reported a shader compiler error during startup on this hardware, so it is unsuitable as a clean frame-rate baseline. The weather comparison uses the 7.50.1 build, which completed the same route without a shader error.

### Resource lifetime check

In 7.50.0 on hive1, the imported 15-block wall retained two additional 1×1 god-rays textures after each Play and Stop cycle on the high tier. With the sun out of view, the renderer sampled the texture without ever binding its render target. Disposing that target alone left the texture registered. The 7.50.1 patch explicitly releases the texture.

| Backend | Textures after each cycle in 7.50.0 | Textures after each cycle in 7.50.1 |
|---|---|---|
| WebGPU | 32, 34, 36, 38, 40, 42 | 30, 30, 30, 30, 30, 30 |
| WebGL 2 | 32, 34, 36, 38, 40, 42 | 30, 30, 30, 30, 30, 30 |

Each cycle enters Play, pauses, inspects the ray hit, steps and returns to Edit. Both backends also held 34 geometries and 22 render targets across the six post-fix captures. These are Three.js resource counters for this scene. The [browser reproduction](docs/roadmap/README.md#verify-a-release) uses the production build.

### Browser captures

The [7.50 paused inspector](docs/roadmap/studio-750-physics.png) shows a single collider hit 3.76 m from the camera. The lab uses a different origin, so its initial support hit is 2.76 m. The Studio screen shows the block above the orange support.

The [desktop editor](docs/roadmap/studio-749-webgpu.png) and [390-pixel viewport](docs/roadmap/studio-749-mobile.png) show the same wall after export from the lab and import into Studio. The browser test checks that both desktop panels share the viewport row and that the compact inspector can open and close.

![Roadmap lab in WebGPU before breaking the orange support](docs/roadmap/lab-749-webgpu.png)

## Historical milestones since 14e2abb

At the earlier bae5515 checkpoint the tracks were internal prototypes outside the package entry points. Each linked record includes a reproduction and remaining work.

The standalone editor now shows its active backend in the footer. Select the readout to export a CPU trace. This capture shows the actual WebGPU viewport on hive1 during the browser test.

![Fresnel editor with terrain, prop placement, light, grouped primitives and imported triangle](docs/roadmap/editor-webgpu.png)

| Track | Working increment | Next check | Commit |
|---|---|---|---|
| [01 · Serialization](docs/roadmap/01-progress.md) | Migrate packed v1 projects on export while preserving plain scene v1 | Component migrations | 989c370 |
| [02 · Profiler](docs/roadmap/02-progress.md) | Export bounded update and submission samples with percentiles and backend metadata | Overhead and GPU counters | 2f970df |
| [03 · Assets](docs/roadmap/03-progress.md) | Verify deterministic GLB manifests and revision markers on reopen | Bounds and derivatives | 989c370 |
| [04 · Editor](docs/roadmap/04-progress.md) | New project, discard confirmation and export markers with undo | High pixel density and panel drag | 2f970df |
| [05 · Physics inspection](docs/roadmap/05-progress.md) | Snapshot ray contacts, normals and collider bounds | Paused overlay | acfa02c |
| [06 · Streaming](docs/roadmap/06-progress.md) | Serialize hidden prop IDs against a scene revision | External storage and dense cell costs | fb51f82 |
| [07 · Fracture](docs/roadmap/07-progress.md) | Remove threshold and unsupported pieces from collision in one tick and restore openings | Debris pool | acfa02c |
| [08 · Animation](docs/roadmap/08-progress.md) | Drive a Three mixer from shared clip phase and emit one contact per half cycle | Authored markers | 9379cac |
| [09 · Materials](docs/roadmap/09-progress.md) | Link named presets across boxes and props or detach for local edits | Texture IDs and shader preview | 2f970df |
| [10 · Navigation](docs/roadmap/10-progress.md) | Route across shared rectangular edges after panel removal | Clearance along smoothed paths | acfa02c |
| [11 · IK](docs/roadmap/11-progress.md) | Hold a foot target across pole crossings and release on physics handoff | Rig orientation constraints | 9379cac |
| [12 · Vehicles](docs/roadmap/12-progress.md) | Test isolated slip forces and replay the stock sedan with optional wet grip | Load transfer | 3ec0933 |
| [13 · Weather](docs/roadmap/13-progress.md) | Sample lighting and road grip together at fixed ticks | Live renderer integration | 3ec0933 |
| [14 · Replication](docs/roadmap/14-progress.md) | Two clients converge after seeded loss, delay, duplicates and interest changes | Acknowledged deltas | fb51f82 |

## Hardware check

Commit a8c2caf fixes nested RGB channel access in the post and bloom shaders that triggered a Tint compilation failure. Both browser runs passed with console errors treated as failures. The hardware run used hive1, NVIDIA Quadro P1000, driver 580.196.07, Chromium on Xvfb and Vulkan. The adapter reported NVIDIA Pascal and no software fallback. The screenshot is a functional check. Its CPU time was sampled under concurrent load and is unsuitable as a performance baseline.

```bash
xvfb-run -a node tools/editor/smoke.mjs --webgpu
xvfb-run -a node tools/editor/smoke.mjs --vulkan
```

## Reproduction

The verification run passed 1,569 tests in 190 files with one skipped test. Engine and editor type checks and production builds passed.

- Run `npm test -- tests/experimentalEngine.test.ts tests/project.test.ts tests/hierarchy.test.ts tests/runtime.test.ts tests/streaming.test.ts tests/panel.test.ts tests/interest.test.ts tests/locomotion.test.ts tests/roadConditions.test.ts tests/editorState.test.ts` for the cross-project unit checks. The editor is exercised separately.
- Run `node tools/editor/smoke.mjs` with Playwright Chromium for the WebGL fallback including preview, single step, stop and scene round trip.
- Run `npm run typecheck`, `npx tsc -p tools/editor`, `npm run build` and `npx vite build --config tools/editor/vite.config.ts`. The standalone editor bundle currently exceeds Vite's default size warning.
- Run `npm test -- --minWorkers=2 --maxWorkers=3 --testTimeout=30000` for a resource-limited full run. This command adjusts the per-test timeout for this run only. It does not modify repository test configuration.

The browser integration check exercises the runtime, camera movement and pause/step, then runs a terrain scene containing grouped objects, a GLB, a collider, a light and props for at least 60 ticks. It hides and restores a streamed prop and compares JSON exports before and after play. Cross-device performance remains unverified. Terrain is one editable patch. Disk-backed world streaming, generalized rigid-body physics and scripting are separate future work.
