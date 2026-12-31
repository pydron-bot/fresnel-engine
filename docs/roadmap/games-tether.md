# TETHER

**119 · First make a crowded fight easier to read.** Use one recorded approach to the same point in Rift Crossing. Compare the playable and spectator views.

1. **Keep the right sounds audible.** Route one capture warning, a teammate, a close hit and engine noise through the listening mix. The warning should remain distinct with ringing disabled and in mono. This helps every encounter without changing aim or damage.
2. **Distinct shield and armour hits.** Reuse a pooled effect and a material cue. Compare a shield break with a miss against the wall behind it. Keep the centre of the reticle clear and the difference readable without colour.
3. **Easier private matches.** Add a copyable invitation or QR code to the existing room flow. Keep the existing match checks. Test two devices, one reconnect and one version mismatch. A shorter route to a second player is worth more than another isolated network demo.

**Check first.** [Rendering](../../examples/tethered/src/client/render.ts) caps pixel ratio at 1.15 on Phone and 1.75 on High. The normal arena turns several lens and volume effects off. Keep a cold portrait start, rotation, return from background and a full firefight in the comparison. The [rooms code](../../examples/tethered/src/client/room.ts) uses a WebSocket. The [Studio room](together-phones.md) is a separate experiment.

**Read the evidence.** [Game](../../examples/tethered/src/main.ts) · [combat effects](../../examples/tethered/src/client/fx.ts) · [audio](../../examples/tethered/src/client/audio.ts) · [falls](../../examples/tethered/src/client/dmsRagdoll.ts) · [arena projects](studio-project-game.md)

[Decision guide](games-table.md) · [Curbside](games-curbside.md) · [TETHER](games-tether.md) · [Storm Rescue](games-storm-rescue.md) · [Night Drive](games-night-drive.md)

## Feature table

A linked status opens the game source. **Live** means used, **Part** means limited use or one part of the feature, **Own** means a separate implementation and **Open** means no integration found. The player column gives the current cue or a proposed first use. Phone and High are qualitative costs for that use, including existing costs for live features. Work estimates cover the first trial. See the [key and release scope](games-table.md) before comparing rows.

| Feature | Today | In play or first trial | Phone | High | Work |
|---|---|---|---|---|---|
| [Lights in clusters](../../examples/features/clustered-lighting/index.html) | [Live](../../examples/tethered/src/client/render.ts) | Team, vehicle and weapon lights already share clusters. Protect objective contrast. | Mid · nearby list | Mid · larger list | Medium · tag light owners |
| [Colour grade](../../examples/features/colour-grade/index.html) | [Live](../../examples/tethered/src/client/render.ts) | The mood and night map choose the grade. Check team colours. | Low · final pass | Low · final pass | Small · tune a preset |
| [Night streets](../../examples/features/night-streets/index.html) | [Own](../../examples/tethered/src/client/render.ts) | Floodlights already mark the arena. Use only for a depot. | Mid · lamp pools | High · shaded beams | Medium · author emitters |
| [Sky and clock](../../examples/features/sky-day-night/index.html) | [Part](../../examples/tethered/src/client/render.ts) | Mood and map pick the hour. Keep lighting fixed during a round. | Low · sky sheet | High · cloud history | Medium · bind the clock |
| [Rain and wet ground](../../examples/features/weather-wet-streets/index.html) | [Part](../../examples/tethered/src/client/render.ts) | Storm and Bay rain. Restrict reflections to exterior plates. | Mid · 120 drops | Mid · 320 drops | Medium · tag surfaces |
| [Storm and wind](../../examples/features/storm/index.html) | [Part](../../examples/tethered/src/client/render.ts) | Bay weather can cross the arena. Keep aiming lanes clear. | Mid · local gusts | High · clouds and rain | Large · unify fields |
| [Wind in foliage](../../examples/features/foliage-wind/index.html) | Open | Move rare scrub near the perimeter. | Low · vertex bend | Mid · canopy detail | Small · share wind |
| [Lens light](../../examples/features/lens-light/index.html) | Open | Lens effects are disabled for normal play. Keep the reticle clean. | Low · capped sprites | Mid · visibility taps | Small · set glare limits |
| [Shadows and indirect light](../../examples/features/shadows-gi/index.html) | [Part](../../examples/tethered/src/client/render.ts) | No Phone sun map, High uses 2048. Test one shaded gantry. | Off · no sun map | High · cascades or probes | Medium · bound the lit area |
| [Bloom and optics](../../examples/features/post-optics/index.html) | [Part](../../examples/tethered/src/client/render.ts) | Bloom is on, lens is off. Cap the shield glow. | Mid · reduced buffer | High · depth passes | Small · tune passes |
| [Baked light](../../examples/features/baked-light/index.html) | Open | Bake static corners of a training room. | Low · atlas read | Mid · atlas storage | Medium · bake static pieces |
| [Evening street scene](../../examples/features/evening-street/index.html) | Open | Use a sunset arrival before a match. | Mid · chosen lights | High · long shadows | Medium · reuse art direction |
| [Live light](../../src/experimental/liveLight) | Open | Let a reactor tint one short corridor. | Off · use probes | High · radiance grid | Large · limit updates |
| [Shadows per lamp](../../src/experimental/manyShadows) | Open | Try a moving door shadow, never hide a combatant. | Off · use blobs | High · shadow tiles | Medium · rank casters |
| [Windows and mirrors](../../src/experimental/portals) | Open | Show a linked test room outside competition. | Off · use proxy | High · second view | Large · clip view and cull |
| [Optical glass](../../src/experimental/glass) | [Own](../../examples/tethered/src/client/render.ts) | Energy shields are separate. Glaze a booth away from sight lines. | Low · tint only | High · scene sampling | Medium · sort glazing |
| [Surface relief](../../src/experimental/deepSurfaces) | Open | Recessed seams in armour plating. | Low · normals | High · stepped lookup | Medium · author depth |
| [Wear over time](requested-features.md) | Open | Show abrasion on handrails. | Low · baked mask | Mid · live layers | Medium · bind wear |
| [Film camera](../../src/experimental/filmCamera) | Own | Use the spectator rig for a pre-match reveal. | Low · exposure | Mid · focus taps | Small · set limits |
| [Road shimmer · 116 plan](requested-features.md) | Open | Reserve for a furnace vent outside combat. | Off · distant only | Mid · distortion | Medium · mask hot surfaces |
| [Headlight rain and dust · 116 plan](requested-features.md) | Open | Show dust at the edge of a floodlight. | Low · shade existing drops | Mid · local cones | Medium · share beam data |
| [Patchy drying · 116 plan](requested-features.md) | Open | Keep indoor plates dry after a storm. | Low · coarse mask | Mid · surface history | Medium · persist wetness |
| [HDR output · 116 trial](requested-features.md) | Open | Separate shield bloom from team markers. | Off · SDR fallback | High · display path | Large · calibrate output |
| [Wake, foam and contact](../../examples/features/water-interaction/index.html) | Open | Show ripples where a projectile hits a coolant pool. | Mid · local field | Mid · finer field | Medium · tag hulls and shore |
| [Sea and waves](../../examples/features/open-water/index.html) | Open | Use a distant harbour below a map, without a second physics world. | Mid · ring mesh | High · spectral waves | Large · match contact height |
| [Liquid simulation](../../examples/features/liquids/index.html) | Open | Try a ruptured tank outside competitive play. | Off · use particles | High · local solver | Large · handle overflow |
| [Terrain and biomes](../../examples/features/terrain/index.html) | Own | Built arenas. Try a rock apron beyond the perimeter. | Mid · coarse mesh | Mid · detailed tiles | Medium · fit heights |
| [Planet surface](../../examples/features/planet/index.html) | Own | Orbital set dressing. Try a curved horizon from the hangar. | Off · sky card | High · distant tiles | Large · change scale |
| [Scans and splats](../../examples/features/scans/index.html) | Open | Try a hangar backdrop without affecting hit boxes. | Off · proxy | High · sort and blend | Large · supply proxy geometry |
| [Continuous roads](../../examples/features/world-roads/index.html) | Open | A road between rounds would delay the match. | Mid · preload cells | High · distant traffic | Large · join boundaries |
| [Town blocks and traffic](../../examples/features/towns/index.html) | Open | Use a static skyline rather than simulate traffic. | Mid · nearby lots | High · extra streets | Large · retain road graph |
| [Procedural buildings](../../examples/features/buildings/index.html) | Own | Modular arena kit. Test an exterior workshop. | Mid · shared pieces | Mid · closer trim | Medium · author parcels |
| [Building periods and repairs](building-ages.md) | Open | Show repairs in the industrial yard. | Low · bake variants | Mid · additional materials | Medium · set dates and upkeep |
| [Walkable interiors](../../examples/features/rooms/index.html) | Own | Authored corridors. Use a room kit in training only. | Mid · near room | High · connected rooms | Large · align doors and collisions |
| [Furniture sets](../../examples/features/furnishings/index.html) | Own | Kit dressing. Add a bench that cannot block a route. | Low · combine meshes | Mid · local props | Small · place interactables |
| [Tree authoring](../../examples/features/tree-designer/index.html) | Open | Plant a windbreak outside a practice map. | Low · exported mesh | Mid · crown variants | Small · export species |
| [Dense trees and shrubs](../../examples/features/hyper-foliage/index.html) | Open | Restrict foliage to the horizon beyond the firefight. | Mid · instance caps | High · deeper forest | Medium · bound visibility |
| [Grass blades](../../examples/features/grass/index.html) | Open | Place only beyond the playable boundary. | Low · near strips | Mid · longer fade | Small · paint coverage |
| [Tracks on ground](../../examples/features/ground-tracks/index.html) | Own | Wall decals exist. Add short skid trails beneath the rover. | Low · local stamps | Mid · persistent field | Medium · map tyre contacts |
| [Material shelf](../../examples/features/materials/index.html) | [Own](../../examples/tethered/src/client/materials.ts) | Custom arena shaders. Save armour colours as reusable presets. | Low · share maps | Mid · varied surfaces | Small · select a palette |
| [Layered materials](layered-materials.md) | Open | Wear through painted steel along a handrail. | Low · bake mask | Mid · blend near surfaces | Medium · author UV masks |
| [Material node graphs](../../src/experimental/shaderGraph.ts) | Open | Prototype shield falloff on a test plate. | Low · baked variant | Mid · shader variants | Medium · limit permutations |
| [Bodies, joints and queries](../../examples/features/physics/index.html) | [Own](../../examples/tethered/src/sim/physics.ts) | Combat simulation owns hits. Use rigid bodies only for cosmetic debris. | Mid · sleeping bodies | High · more contacts | Large · map collision rules |
| [Road vehicles and boats](../../examples/features/vehicles/index.html) | [Own](../../examples/tethered/src/sim/vehicles.ts) | Game vehicles have their own combat rules. Keep steering deterministic. | Mid · fixed steps | Mid · more traffic | Medium · tune contacts |
| [Character animation](../../examples/features/animation/index.html) | [Own](../../examples/tethered/src/client/frameanim.ts) | Frame animation and model poses. Blend the transition from sprint to aim. | Mid · nearby rigs | High · more bones | Medium · retarget clips |
| [Active balance and falls](../../examples/features/active-ragdoll/index.html) | [Live](../../examples/tethered/src/client/dmsRagdoll.ts) | Up to four DMS falls. Keep them cosmetic. | Mid · pool bodies | High · more joints | Medium · hand back to clips |
| [Motion matching · 112](engine-train-gpu-3.md) | Open | Test feet after a vault without moving the network body. | Mid · short library | High · larger search | Large · collect clips |
| [Face controls and speech](../../examples/features/faces/index.html) | Open | Animate one debrief portrait with subtitles. | Low · one speaker | Mid · face rigs | Medium · bind speech cues |
| [Light through thin materials](../../examples/features/subsurface/index.html) | Open | Use only for an unhelmeted portrait. | Low · colour wrap | High · diffusion | Medium · mask thin parts |
| [Measured body · 117 plan](requested-features.md) | Open | Test the hangar character against armour sockets. | Low · baked mesh | Mid · fitted rig | Large · retarget joints |
| [Strand hair · 117 plan](requested-features.md) | Open | Restrict to the ready room. | Low · hair cards | High · strand shading | Large · author levels |
| [Fitted clothing · 117 plan](requested-features.md) | Open | A flexible suit under fixed armour. | Low · skinned coat | High · cloth contacts | Large · fit morphs |
| [Close-up skin · 117 plan](requested-features.md) | Open | Try the campaign briefing portrait. | Low · small atlas | High · fine normals | Medium · light portraits |
| [Detailed people set · 117 plan](requested-features.md) | Open | A quartermaster visible at the loadout screen. | Mid · one proxy | High · near hero | Large · validate full rig |
| [Individual decisions](../../examples/features/street-minds/index.html) | [Own](../../examples/tethered/src/sim/bot.ts) | Tactical bots decide independently. Use social behaviour only on spectators. | Mid · stagger sensing | Mid · extra neighbours | Large · preserve AI rules |
| [Routes and steering](navigation.md) | [Own](../../examples/tethered/src/sim/nav.ts) | Arena routes serve bots. Try shared path checks in a training room. | Low · cached routes | Mid · more agents | Medium · connect obstacles |
| [Animal movement](../../examples/features/animals/index.html) | Open | No role during a match. | Low · limited rigs | Mid · more walkers | Medium · mark safe space |
| [Flock motion](../../examples/features/flocks/index.html) | Open | No gain near the aiming line. | Low · small group | High · mass simulation | Medium · mark perches |
| [Groomed coats](../../examples/features/fur/index.html) | Open | No exposed animal coats. | Low · baked colour | High · moving strands | Medium · fit coat |
| [Ropes under load](../../examples/features/ropes/index.html) | Open | A hanging cable across a sealed bay. | Low · short chain | Mid · collision bends | Medium · set anchors |
| [Fabric motion](../../examples/features/cloth/index.html) | Open | Team pennants out of the combat lane. | Low · bone bend | Mid · patch solver | Medium · pin edges |
| [Breakage and support](../../examples/features/fracture/index.html) | Own | Marks and combat effects. Break a decorative crate without changing cover. | Mid · capped pieces | High · live fracture | Large · keep collisions stable |
| [Spatial sound](../../examples/features/sound-space/index.html) | [Live](../../examples/tethered/src/client/audio.ts) | Audio follows position. Verify the direction of an unseen rival. | Mid · limit voices | Mid · more emitters | Medium · place sources |
| [Acoustic rooms](../../examples/features/room-sound/index.html) | Open | Footsteps should change under the gantry. Avoid revealing an unseen enemy through a wall. | Low · zone presets | Mid · early echoes | Medium · fit enclosure boxes |
| [Impact and scrape synthesis](../../examples/features/material-sound/index.html) | Own | Existing impact cues. Distinguish deck, concrete and shield hits. | Low · short voices | Mid · resonances | Medium · map impulse and surface |
| [Responsive ambience](../../examples/features/living-sound/index.html) | Open | Cut machinery noise when the relay goes down. | Low · occasional calls | Mid · local emitters | Medium · bind conditions |
| [Priority and hearing](../../examples/features/listening-mix/index.html) | Open | Keep objectives and teammate calls above a blast. Offer ringing off. | Low · rank voices | Mid · limited effects | Medium · set priorities |
| [Mixing desk](../../examples/features/sound-studio/index.html) | [Own](../../examples/tethered/src/client/audio.ts) | Game has its own audio. Give the menu and combat separate states. | Low · bus gains | Mid · bus effects | Medium · define scenes |
| [Score, voice and radio](../../src/audio/musicDirector.ts) | [Live](../../examples/tethered/src/client/audio.ts) | Music director and synthetic callouts. Let the last bar resolve at victory. | Low · schedule bars | Mid · more stems | Medium · compose transitions |
| [Reusable effects](../../examples/features/effects-system/index.html) | [Own](../../examples/tethered/src/client/fx.ts) | Game FX and engine decals. Convert a shield break first. | Low · small pool | Mid · layered particles | Medium · convert one recipe |
| [Explosion presets](../../examples/features/explosions/index.html) | [Own](../../examples/tethered/src/client/fx.ts) | Combat has custom blasts. Distinguish a missed rocket from a shield hit. | Mid · pooled burst | High · lights and debris | Medium · bind events |
| [Volume fire](../../examples/features/fire-volume/index.html) | Open | Reserve for a high-end inspection scene. | Off · sprites | Off · keep sprites | Large · isolate compute |
| Marks and transient lights | [Live](../../examples/tethered/src/client/render.ts) | Wall hits cool down. Keep marks readable across surfaces. | Low · ring buffer | Mid · longer lifetime | Small · pool marks |
| [Rewind and branch](../../examples/features/rewind/index.html) | Open | Let a spectator study a missed jump offline. | Mid · short snapshots | High · long history | Large · capture simulation |
| [Personal ghost](../../src/experimental/ghostTrack.ts) | [Live](../../examples/tethered/src/main.ts) | Solo Nightfall uses a flight track. Compare the approach to a gate. | Low · path samples | Low · longer trace | Small · record checkpoints |
| [Animated drawings](../../examples/features/drawings/index.html) | Open | Give a squad badge a short victory animation. | Low · one outline | Mid · deform mesh | Small · import strokes |
| [Paper folds](../../examples/features/paper/index.html) | Open | Open a briefing card in the lobby. | Low · fixed creases | Mid · deform sheets | Small · author folds |
| [Blended scene change](../../examples/features/dream-passage/index.html) | Open | Transition between a briefing still and the arena. | Off · use fade | High · two worlds | Large · cap residency |
| [Whole-game projects · 113](studio-project-game.md) | Part | Arena projects are supported. Assemble a training rotation. | Low · manifest | Low · manifest | Large · define save boundaries |
| [Tiled editing, GLB and archives](studio-worlds.md) | Own | Arena editor. Retain compact arenas and their checksums. | Mid · active tiles | High · wider radius | Large · bridge coordinates |
| Prefab, component and import tools | Own | Reuse a kit module. Keep cover dimensions unchanged. | Low · shared assets | Mid · extra variants | Medium · preserve IDs |
| [Logic without code · 112](studio-logic.md) | Open | Light up a practice gate after a successful roll. | Low · few triggers | Low · more triggers | Medium · bind allowed events |
| [Animation graphs · 112](studio-animation-graph.md) | Open | Switch ready, reload and rest without snapping. | Low · one rig | Mid · more blends | Medium · define transitions |
| [Screen designer · 112](studio-ui.md) | Own | Game menu. Try a role selector before spawning. | Low · layout on change | Low · layout on change | Medium · bind navigation |
| [Language tables · 112](studio-languages.md) | Open | Localise objective text without shrinking the timer. | Low · active strings | Low · extra fonts | Medium · extract strings |
| [HUD designer and input hints](studio-ui.md) | [Own](../../examples/tethered/src/client/hud.ts) | Touch HUD. Move a nonessential stat outside the reticle. | Low · dirty widgets | Low · extra panels | Medium · respect safe areas |
| [Stories, goals and cinematics](studio-stories.md) | [Own](../../examples/tethered/src/sim/campaign.ts) | Campaign and callouts. Preview a briefing without starting a match. | Low · event steps | Mid · camera tracks | Medium · connect progression |
| [Perception and patrol](navigation.md) | [Own](../../examples/tethered/src/sim/bot.ts) | Tactical AI. Mark a training patrol and show last heard position. | Mid · few sight tests | Mid · shared routes | Medium · author patrols |
| [Score editor](../../examples/studio/music.html) | [Own](../../examples/tethered/src/client/music.ts) | Music definitions exist. Author one victory bar. | Low · scheduled notes | Low · layered arrangement | Small · export one loop |
| [Two-device rooms · 113](together-phones.md) | [Own](../../examples/tethered/src/client/room.ts) | Room protocol already exists. Test a link to join an existing private match. | Mid · signalling and input | Mid · same sync | Large · pair and reconnect |
| [Components and prediction](replication.md) | [Own](../../examples/tethered/src/client/room.ts) | Match protocol. Compare a tiny practice room under loss before considering migration. | Mid · compressed deltas | Mid · more entities | Large · specify authority |
| [Offline install and publishing](studio-project-game.md) | [Live](../../examples/tethered/src/client/installcard.ts) | Offline edition. Practice must remain available without a room. | Mid · download and cache | Mid · larger cache | Medium · split optional assets |
| Saves, upgrades and recovery | [Live](../../examples/tethered/src/main.ts) | Career and recovery storage. Keep loadout on return. | Low · checkpoints | Low · checkpoints | Medium · test migrations |
| [Renderer and quality](../../src/webgpu/game/gamePipeline.ts) | [Live](../../examples/tethered/src/client/render.ts) | GamePipeline caps pixel ratio at 1.15 and 1.75. Verify a first frame in portrait. | Mid · pixel ratio ≤1.15 | High · pixel ratio ≤1.75 | Medium · verify both backends |
| [Layered clouds](../../examples/cloud-lab/main.ts) | [Part](../../examples/tethered/src/client/render.ts) | Clouds in the Bay path above Phone. Keep the arena skyline. | Low · cached sky | High · volume rays | Medium · freeze a sky seed |
| [Actions, camera and touch](../../src/input) | [Part](../../examples/tethered/src/main.ts) | Touch and gamepad code with quick tap protection. Check jumping while aiming. | Low · event routing | Low · extra bindings | Small · test two inputs |
| [Frame pacing and lifecycle](../../src/experimental/frameMeter.ts) | [Part](../../examples/tethered/src/client/audio.ts) | Suspend audio and recheck the running match on return. | Low · idle savings | Low · idle savings | Small · suspend work |
| Device loss and restart | [Live](../../examples/tethered/src/main.ts) | Check first picture after restart in spectator mode. | Mid · rebuild once | High · restore more assets | Medium · recovery checkpoint |
| Streaming, instancing and culling | [Part](../../examples/tethered/src/client/render.ts) | Arena batches and light lists. Release one map before a long session rotates. | Mid · small window | High · further horizon | Large · define residency |
| [Detail by speed · 112](engine-train-gpu-3.md) | Open | Save detail outside a dash, preserve target silhouettes. | Low · lower distant work | Mid · look ahead | Medium · connect speed to LOD |
| [Model packing and import · 112](small-models.md) | Open | Start with one weapon and check sockets. | Low · download saving | Mid · decode and upload | Medium · check source pairs |
| [Compressed texture trials · 115](texture-inventory.md) | Open | Keep team colours distinct on armour. | Mid · transcode peak | Mid · larger mip chain | Medium · test actual loaders |
| [Shader preparation and shorter WGSL](curbside-travel.md) | [Part](../../examples/tethered/src/client/render.ts) | Shared renderer. Prepare one shield break before the round. | Mid · more startup work | Mid · fewer stalls | Medium · audit variants |
| [Road conditions and capture lab](../../examples/features/roadmap/index.html) | [Part](../../examples/tethered/src/dev/roadmapCapture.ts) | Optional frame scopes. Capture a heavy team fight. | Low · optional sampling | Low · optional sampling | Small · turn on a probe |
| [Performance recordings · 112](../../src/webgpu/core/perfRecording.ts) | [Live](../../examples/tethered/src/main.ts) | GamePipeline recorder. Trace a frame with two shield bursts. | Low · opt in | Low · opt in | Small · add a marker |
| [Quality comparison · 115 plan](requested-features.md) | Open | Compare a shield against the refinery. | None · offline review | None · offline review | Small · capture same pose |
| [Three r188 · 115 plan](requested-features.md) | Open | Watch the first portrait frame on both renderers. | Mid · retest shaders | Mid · retest passes | Large · compare rendering |
| [Travel memory suite · 115 plan](requested-features.md) | Open | Compare after repeated arena swaps. | None · outside tests | None · outside tests | Medium · instrument transitions |
| [Health and weapons](../../src/combat) | [Own](../../examples/tethered/src/sim/weapons.ts) | Arena rules own damage. Keep the network result authoritative. | Low · event costs | Low · event costs | Medium · align damage rules |
| Swimming and boarding | Open | A flooded practice area would need clear exit prompts. | Mid · one rig | Mid · more poses | Medium · fit handholds |
| Foot and hand placement | Own | Check weapon sockets at a vault without moving aim. | Low · nearest rig | Mid · extra chains | Medium · define targets |
| [Tyres, grip and steering](../../src/experimental/wheelDynamics.ts) | [Own](../../examples/tethered/src/sim/vehicles.ts) | Tune the rover for a readable slide without changing prediction. | Mid · substeps | Mid · more contacts | Medium · tune vehicle classes |
| [Traffic and autopilot](../../src/ai/traffic.ts) | Own | Bots use game-specific driving. No civilian traffic needed. | Mid · limited neighbours | High · longer horizon | Large · share road rules |
| Weather zones and road response | Open | Keep sheltered footing stable on a wet arena. | Low · surface lookup | Mid · blend zones | Medium · tag shelters |
| Tornado and wind damage | Open | Use a far storm beyond the playable wall. | Off · distant art | High · volume and debris | Large · shelter and collision |
| Photo tools and camera paths | Own | Spectators can chase bots. Save a broadcast angle. | Low · still capture | Mid · sampled path | Small · save framing |
| Studio play checks and export | Part | Reject a blocked start before sharing an arena. | None · at runtime | None · at runtime | Small · add content checks |
| [Meshlet culling trial](dense-geometry.md) | Open | Use an ornate hangar wall behind simple collision. | Off · use LOD | High · compute and memory | Large · build clusters |
| [Ray tracing experiment](../../src/webgpu/compute/bvhRt.ts) | Open | Test reflections on a static suit. | Off · raster | High · dedicated lab | Large · test in isolation |
| Benchmarks and resource counters | [Part](../../examples/tethered/src/dev/roadmapCapture.ts) | Compare first frame and combat frame timing. | Low · sampled | Low · sampled | Small · log a route |
