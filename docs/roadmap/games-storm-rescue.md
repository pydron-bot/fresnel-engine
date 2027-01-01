# Storm Rescue

**119 · Make a squall legible before it hits.** Use the same approach from shelter to a person in the water. Keep the rescue playable with sound muted.

1. **One gust across the scene.** Use one time and direction for spray, gulls, trees and the flag. The direction is shared already. A crest travelling across those cues should give the player warning without another HUD element.
2. **Searchlight in rain.** Brighten existing spray and rain within the beam. Compare the moment a survivor first becomes visible. Reject a brighter effect if it obscures the person or harms night steering.
3. **A line that tightens at pickup.** Pin a short visible line to the rail and the survivor’s hand. Keep boarding authoritative. Test the transfer on a crest and at a trough with no change in the success window. This makes the rescue itself easier to follow.

**Check first.** [Tier limits](../../external/storm-rescue/src/tiers.ts) allow 960 rain and 290 spray particles on Phone, 3,600 and 780 on High. Foam resolution goes from 112 to 176. The [water path](../../external/storm-rescue/src/world.ts) already selects advanced waves on High WebGPU. Compare with WebGL 2 and the simpler water path before increasing those limits.

**Read the evidence.** [Package consumer](../../external/storm-rescue/src/main.ts) · [wind](../../external/storm-rescue/src/wind.ts) · [gulls](../../external/storm-rescue/src/gulls.ts) · [boarding](../../external/storm-rescue/src/boarding.ts) · [audio](../../external/storm-rescue/src/sound.ts)

[Decision guide](games-table.md) · [Curbside](games-curbside.md) · [TETHER](games-tether.md) · [Storm Rescue](games-storm-rescue.md) · [Night Drive](games-night-drive.md)

## Feature table

A linked status opens the game source. **Live** means used, **Part** means limited use or one part of the feature, **Own** means a separate implementation and **Open** means no integration found. The player column gives the current cue or a proposed first use. Phone and High are qualitative costs for that use, including existing costs for live features. Work estimates cover the first trial. See the [key and release scope](games-table.md) before comparing rows.

| Feature | Today | In play or first trial | Phone | High | Work |
|---|---|---|---|---|---|
| [Lights in clusters](../../examples/features/clustered-lighting/index.html) | Own | The sea takes four or eight lamps. Keep the beacon distinct. | Mid · nearby list | Mid · larger list | Medium · tag light owners |
| [Colour grade](../../examples/features/colour-grade/index.html) | [Live](../../external/storm-rescue/src/main.ts) | Daylight is lifted. Guard white foam from clipping. | Low · final pass | Low · final pass | Small · tune a preset |
| [Night streets](../../examples/features/night-streets/index.html) | [Own](../../external/storm-rescue/src/tiers.ts) | Harbour lamps guide approach. Add a restrained pier pool. | Mid · lamp pools | High · shaded beams | Medium · author emitters |
| [Sky and clock](../../examples/features/sky-day-night/index.html) | [Live](../../external/storm-rescue/src/world.ts) | The trip moves through daylight and storm. Retain a readable horizon. | Low · sky sheet | High · cloud history | Medium · bind the clock |
| [Rain and wet ground](../../examples/features/weather-wet-streets/index.html) | [Part](../../external/storm-rescue/src/world.ts) | Rain and spray work. Give the pier a visible wet edge. | Mid · 960 drops | Mid · 3,600 drops | Medium · tag surfaces |
| [Storm and wind](../../examples/features/storm/index.html) | [Part](../../external/storm-rescue/src/world.ts) | Sea, birds and trees share a direction. Drive their gust strength and timing together. | Mid · local gusts | High · clouds and rain | Large · unify fields |
| [Wind in foliage](../../examples/features/foliage-wind/index.html) | [Live](../../external/storm-rescue/src/world.ts) | Island trees lean with the weather. Match the pennant. | Low · 165 trees | Mid · 1,080 trees | Small · share wind |
| [Lens light](../../examples/features/lens-light/index.html) | [Live](../../external/storm-rescue/src/flares.ts) | Lighthouse and signal flares must remain distinguishable. | Low · capped sprites | Mid · visibility taps | Small · set glare limits |
| [Shadows and indirect light](../../examples/features/shadows-gi/index.html) | [Part](../../external/storm-rescue/src/world.ts) | 1024 sun map on Phone, 2048 on High. Watch mast shadows. | Mid · one sun | High · cascades or probes | Medium · bound the lit area |
| [Bloom and optics](../../examples/features/post-optics/index.html) | [Part](../../external/storm-rescue/src/tiers.ts) | Finish the scene below the chart. Keep rain clear of text. | Mid · reduced buffer | High · depth passes | Small · tune passes |
| [Baked light](../../examples/features/baked-light/index.html) | Open | Bake cabin trim under the roof. | Low · atlas read | Mid · atlas storage | Medium · bake static pieces |
| [Evening street scene](../../examples/features/evening-street/index.html) | Own | The opening already has evening light. Preserve route contrast. | Mid · chosen lights | High · long shadows | Medium · reuse art direction |
| [Live light](../../src/experimental/liveLight) | Open | Try the beacon reflected inside the wheelhouse. | Off · use probes | High · radiance grid | Large · limit updates |
| [Shadows per lamp](../../src/experimental/manyShadows) | Open | Cast rail shadows near the work lamp. | Off · use blobs | High · shadow tiles | Medium · rank casters |
| [Windows and mirrors](../../src/experimental/portals) | Open | Use a small aft view for docking. | Off · use proxy | High · second view | Large · clip view and cull |
| [Optical glass](../../src/experimental/glass) | [Live](../../external/storm-rescue/src/world.ts) | Optical panes and a crystal lens on High. Keep simple glass on Phone. | Low · simple glass | Mid · optical presets | Medium · sort glazing |
| [Surface relief](../../src/experimental/deepSurfaces) | Open | Scored boards at the landing. | Low · normals | High · stepped lookup | Medium · author depth |
| [Wear over time](requested-features.md) | [Part](../../external/storm-rescue/src/kit.ts) | Coastal wear above Low on scenery. Keep the boat paint distinct. | Off · plain paint | Mid · live layers | Medium · bind wear |
| [Film camera](../../src/experimental/filmCamera) | Own | Focus the rescuer on arrival, never blur the helm. | Low · exposure | Mid · focus taps | Small · set limits |
| [Road shimmer · 116 plan](requested-features.md) | Open | Little benefit in the wet harbour. | Off · distant only | Mid · distortion | Medium · mask hot surfaces |
| [Headlight rain and dust · 116 plan](requested-features.md) | Open | Searchlight catches spray toward a survivor. | Low · shade existing drops | Mid · local cones | Medium · share beam data |
| [Patchy drying · 116 plan](requested-features.md) | Open | A sheltered deck dries first between squalls. | Low · coarse mask | Mid · surface history | Medium · persist wetness |
| [HDR output · 116 trial](requested-features.md) | Open | Protect the white of the searchlight. | Off · SDR fallback | High · display path | Large · calibrate output |
| [Wake, foam and contact](../../examples/features/water-interaction/index.html) | [Live](../../external/storm-rescue/src/world.ts) | The boat leaves foam. Make a swimmer visible against its wake. | Mid · foam 112 | Mid · foam 176 | Medium · tag hulls and shore |
| [Sea and waves](../../examples/features/open-water/index.html) | [Live](../../external/storm-rescue/src/world.ts) | StormSea on Phone, FFT on High WebGPU by default. Test hull contact in both. | Mid · ring mesh | High · spectral waves | Large · match contact height |
| [Liquid simulation](../../examples/features/liquids/index.html) | Open | Test water sloshing in a deck well before it reaches gameplay. | Off · use particles | High · local solver | Large · handle overflow |
| [Terrain and biomes](../../examples/features/terrain/index.html) | [Live](../../external/storm-rescue/src/world.ts) | TerrainSystem supplies the islands. Keep chart and shoreline aligned. | Mid · coarse mesh | Mid · detailed tiles | Medium · fit heights |
| [Planet surface](../../examples/features/planet/index.html) | Open | A flat nautical chart works at this distance. | Off · sky card | High · distant tiles | Large · change scale |
| [Scans and splats](../../examples/features/scans/index.html) | Open | Capture a distant rock face with a simpler contact mesh. | Off · proxy | High · sort and blend | Large · supply proxy geometry |
| [Continuous roads](../../examples/features/world-roads/index.html) | Open | Adapt only for long sea routes outside the chart. | Mid · preload cells | High · distant traffic | Large · join boundaries |
| [Town blocks and traffic](../../examples/features/towns/index.html) | Open | Cluster homes behind the harbour without extra navigation. | Mid · nearby lots | High · extra streets | Large · retain road graph |
| [Procedural buildings](../../examples/features/buildings/index.html) | Own | Harbour kit. Add a distinct rescue station. | Mid · shared pieces | Mid · closer trim | Medium · author parcels |
| [Building periods and repairs](building-ages.md) | Open | Give the lighthouse an older base and a repaired cap. | Low · bake variants | Mid · additional materials | Medium · set dates and upkeep |
| [Walkable interiors](../../examples/features/rooms/index.html) | [Own](../../external/storm-rescue/src/boat.ts) | Cabin and deck layouts. Fit a walkable station room. | Mid · near room | High · connected rooms | Large · align doors and collisions |
| [Furniture sets](../../examples/features/furnishings/index.html) | Own | Modelled cabin. Add a shelf of rescue gear. | Low · combine meshes | Mid · local props | Small · place interactables |
| [Tree authoring](../../examples/features/tree-designer/index.html) | [Own](../../external/storm-rescue/src/world.ts) | Existing biome trees. Author a windswept coastal shape. | Low · exported mesh | Mid · crown variants | Small · export species |
| [Dense trees and shrubs](../../examples/features/hyper-foliage/index.html) | [Own](../../external/storm-rescue/src/world.ts) | Biome instances already vary with tier. Try a single detailed island. | Mid · instance caps | High · deeper forest | Medium · bound visibility |
| [Grass blades](../../examples/features/grass/index.html) | Open | Add reeds above the tide line. | Low · near strips | Mid · longer fade | Small · paint coverage |
| [Tracks on ground](../../examples/features/ground-tracks/index.html) | Open | Show wet boot marks from boat to dock. | Low · local stamps | Mid · persistent field | Medium · map tyre contacts |
| [Material shelf](../../examples/features/materials/index.html) | [Own](../../external/storm-rescue/src/kit.ts) | Painted kit. Standardise rescue orange between boat and gear. | Low · share maps | Mid · varied surfaces | Small · select a palette |
| [Layered materials](layered-materials.md) | Open | Paint a rubbed strip by the boarding ladder. | Low · bake mask | Mid · blend near surfaces | Medium · author UV masks |
| [Material node graphs](../../src/experimental/shaderGraph.ts) | Open | Try a pulsing safety stripe inside the cabin. | Low · baked variant | Mid · shader variants | Medium · limit permutations |
| [Bodies, joints and queries](../../examples/features/physics/index.html) | [Part](../../external/storm-rescue/src/handling.ts) | Hull, contacts and boarding helpers. Preserve handover at the rail. | Mid · sleeping bodies | High · more contacts | Large · map collision rules |
| [Road vehicles and boats](../../examples/features/vehicles/index.html) | [Live](../../external/storm-rescue/src/handling.ts) | BuoyantHull follows the sea. Compare a turn at the edge of shelter. | Mid · fixed steps | Mid · more traffic | Medium · tune contacts |
| [Character animation](../../examples/features/animation/index.html) | [Live](../../external/storm-rescue/src/actors.ts) | Seated, swimming and boarding poses. Align a hand with the rail. | Mid · nearby rigs | High · more bones | Medium · retarget clips |
| [Active balance and falls](../../examples/features/active-ragdoll/index.html) | [Own](../../external/storm-rescue/src/actors.ts) | Puppet poses. Try a braced stumble in rough water without breaking rescue controls. | Mid · pool bodies | High · more joints | Medium · hand back to clips |
| [Motion matching · 112](engine-train-gpu-3.md) | Open | Step onto a rocking deck without a foot jump. | Mid · short library | High · larger search | Large · collect clips |
| [Face controls and speech](../../examples/features/faces/index.html) | [Own](../../external/storm-rescue/src/portraits.ts) | Portraits and story already carry emotion. Try a speaking radio portrait. | Low · one speaker | Mid · face rigs | Medium · bind speech cues |
| [Light through thin materials](../../examples/features/subsurface/index.html) | Open | Backlight the edge of a rescued face. | Low · colour wrap | High · diffusion | Medium · mask thin parts |
| [Measured body · 117 plan](requested-features.md) | Open | Align the rescuer with a ladder pose. | Low · baked mesh | Mid · fitted rig | Large · retarget joints |
| [Strand hair · 117 plan](requested-features.md) | Open | Bind wet locks to the hood. | Low · hair cards | High · strand shading | Large · author levels |
| [Fitted clothing · 117 plan](requested-features.md) | Open | Keep a life jacket clear of hands on the rail. | Low · skinned coat | High · cloth contacts | Large · fit morphs |
| [Close-up skin · 117 plan](requested-features.md) | Open | Show a wet cheek in the pickup scene. | Low · small atlas | High · fine normals | Medium · light portraits |
| [Detailed people set · 117 plan](requested-features.md) | Open | One recognisable crew member at the dock. | Mid · one proxy | High · near hero | Large · validate full rig |
| [Individual decisions](../../examples/features/street-minds/index.html) | [Own](../../external/storm-rescue/src/crew.ts) | Scripted crew. Let one point at a visible casualty. | Mid · stagger sensing | Mid · extra neighbours | Large · preserve AI rules |
| [Routes and steering](navigation.md) | [Live](../../external/storm-rescue/src/pilot.ts) | A flow field can steer around shoals. Confirm the approach lane. | Low · cached routes | Mid · more agents | Medium · connect obstacles |
| [Animal movement](../../examples/features/animals/index.html) | [Own](../../external/storm-rescue/src/gulls.ts) | Gull behaviour is local. Keep bird landings on pilings. | Low · limited rigs | Mid · more walkers | Medium · mark safe space |
| [Flock motion](../../examples/features/flocks/index.html) | [Own](../../external/storm-rescue/src/gulls.ts) | Gulls shelter before the storm. Retain that timing if replacing the flight solver. | Low · small group | High · mass simulation | Medium · mark perches |
| [Groomed coats](../../examples/features/fur/index.html) | Open | Low value on seabirds. | Low · baked colour | High · moving strands | Medium · fit coat |
| [Ropes under load](../../examples/features/ropes/index.html) | [Own](../../external/storm-rescue/src/boarding.ts) | Rescue line actions exist. Render tension from rail to swimmer. | Low · short chain | Mid · collision bends | Medium · set anchors |
| [Fabric motion](../../examples/features/cloth/index.html) | Open | Signal flag indicates wind even with sound muted. | Low · bone bend | Mid · patch solver | Medium · pin edges |
| [Breakage and support](../../examples/features/fracture/index.html) | Open | Split loose driftwood away from the boat. | Mid · capped pieces | High · live fracture | Large · keep collisions stable |
| [Spatial sound](../../examples/features/sound-space/index.html) | [Live](../../external/storm-rescue/src/sound.ts) | Engine and harbour surround the listener. Locate a call in fog. | Mid · limit voices | Mid · more emitters | Medium · place sources |
| [Acoustic rooms](../../examples/features/room-sound/index.html) | Open | Move from open deck to enclosed helm by ear. | Low · zone presets | Mid · early echoes | Medium · fit enclosure boxes |
| [Impact and scrape synthesis](../../examples/features/material-sound/index.html) | Open | Ropes, fenders and timber give separate docking cues. | Low · short voices | Mid · resonances | Medium · map impulse and surface |
| [Responsive ambience](../../examples/features/living-sound/index.html) | [Own](../../external/storm-rescue/src/sound.ts) | Weather already sounds. Let sheltered gulls fall quiet before the squall. | Low · occasional calls | Mid · local emitters | Medium · bind conditions |
| [Priority and hearing](../../examples/features/listening-mix/index.html) | Open | Preserve the radio above the storm and motor. | Low · rank voices | Mid · limited effects | Medium · set priorities |
| [Mixing desk](../../examples/features/sound-studio/index.html) | [Own](../../external/storm-rescue/src/sound.ts) | Game mix. Switch deck and cabin tone on entering shelter. | Low · bus gains | Mid · bus effects | Medium · define scenes |
| [Score, voice and radio](../../src/audio/musicDirector.ts) | [Live](../../external/storm-rescue/src/sound.ts) | Director and score. Bring a theme back when the boat reaches safety. | Low · schedule bars | Mid · more stems | Medium · compose transitions |
| [Reusable effects](../../examples/features/effects-system/index.html) | [Part](../../external/storm-rescue/src/effects.ts) | Particles and glows. Author a short spray burst at pickup. | Low · small pool | Mid · layered particles | Medium · convert one recipe |
| [Explosion presets](../../examples/features/explosions/index.html) | Open | Use a brief distress flare in place of a blast. | Mid · pooled burst | High · lights and debris | Medium · bind events |
| [Volume fire](../../examples/features/fire-volume/index.html) | Open | Skip in the rescue view to keep smoke clear. | Off · sprites | Off · keep sprites | Large · isolate compute |
| Marks and transient lights | [Own](../../external/storm-rescue/src/effects.ts) | Foam and spray. Add a short wet boot trail. | Low · ring buffer | Mid · longer lifetime | Small · pool marks |
| [Rewind and branch](../../examples/features/rewind/index.html) | Open | Practice the final docking turn without changing career saves. | Mid · short snapshots | High · long history | Large · capture simulation |
| [Personal ghost](../../src/experimental/ghostTrack.ts) | Open | Trace a successful approach on the chart. | Low · path samples | Low · longer trace | Small · record checkpoints |
| [Animated drawings](../../examples/features/drawings/index.html) | Open | A sketch in the logbook recalls a rescued crew. | Low · one outline | Mid · deform mesh | Small · import strokes |
| [Paper folds](../../examples/features/paper/index.html) | Open | Fold a chart at the end of the trip. | Low · fixed creases | Mid · deform sheets | Small · author folds |
| [Blended scene change](../../examples/features/dream-passage/index.html) | Open | Blend a still from the logbook into the harbour. | Off · use fade | High · two worlds | Large · cap residency |
| [Whole-game projects · 113](studio-project-game.md) | Open | Wrap a short training voyage separately from career progress. | Low · manifest | Low · manifest | Large · define save boundaries |
| [Tiled editing, GLB and archives](studio-worlds.md) | Open | Prototype harbour geography without replacing the live sea. | Mid · active tiles | High · wider radius | Large · bridge coordinates |
| Prefab, component and import tools | Own | Existing assembly kit. Preserve sockets on model replacement. | Low · shared assets | Mid · extra variants | Medium · preserve IDs |
| [Logic without code · 112](studio-logic.md) | Open | Ring a buoy bell as the trainee arrives. | Low · few triggers | Low · more triggers | Medium · bind allowed events |
| [Animation graphs · 112](studio-animation-graph.md) | Open | Blend seated and bracing at a wave crest. | Low · one rig | Mid · more blends | Medium · define transitions |
| [Screen designer · 112](studio-ui.md) | [Own](../../external/storm-rescue/src/ui.ts) | Game overlay. Offer crew and route pages in port. | Low · layout on change | Low · layout on change | Medium · bind navigation |
| [Language tables · 112](studio-languages.md) | Open | Match a translated rescue call to its subtitle. | Low · active strings | Low · extra fonts | Medium · extract strings |
| [HUD designer and input hints](studio-ui.md) | [Own](../../external/storm-rescue/src/ui.ts) | Chart overlay. Keep the rescue button clear of the helm. | Low · dirty widgets | Low · extra panels | Medium · respect safe areas |
| [Stories, goals and cinematics](studio-stories.md) | [Own](../../external/storm-rescue/src/story.ts) | Scripted crew. Add a short arrival shot that can be skipped. | Low · event steps | Mid · camera tracks | Medium · connect progression |
| [Perception and patrol](navigation.md) | Open | Teach a search boat to listen for a call. | Mid · few sight tests | Mid · shared routes | Medium · author patrols |
| [Score editor](../../examples/studio/music.html) | [Own](../../external/storm-rescue/src/music.ts) | Score definitions exist. Try a returning motif. | Low · scheduled notes | Low · layered arrangement | Small · export one loop |
| [Two-device rooms · 113](together-phones.md) | Open | One player plots the route while one steers. | Mid · signalling and input | Mid · same sync | Large · pair and reconnect |
| [Components and prediction](replication.md) | Open | Send helm and target state, never individual waves. | Mid · compressed deltas | Mid · more entities | Large · specify authority |
| [Offline install and publishing](studio-project-game.md) | [Live](../../external/storm-rescue/src/main.ts) | Offline setup. Retain the last trip when disconnected. | Mid · download and cache | Mid · larger cache | Medium · split optional assets |
| Saves, upgrades and recovery | [Live](../../external/storm-rescue/src/save.ts) | SaveStore remembers the voyage. Test a return after rescue. | Low · checkpoints | Low · checkpoints | Medium · test migrations |
| [Renderer and quality](../../src/webgpu/game/gamePipeline.ts) | [Live](../../external/storm-rescue/src/main.ts) | Package GamePipeline uses tier tuning. Keep the horizon visible after rotation. | Mid · pixel ratio ≤1.6 | High · pixel ratio ≤2 | Medium · verify both backends |
| [Layered clouds](../../examples/cloud-lab/main.ts) | [Part](../../external/storm-rescue/src/world.ts) | Sheet fallback on Phone. Check the storm opening on High. | Low · cached sky | High · volume rays | Medium · freeze a sky seed |
| [Actions, camera and touch](../../src/input) | [Live](../../external/storm-rescue/src/main.ts) | Virtual controls and haptics. Test docking while operating the radio. | Low · event routing | Low · extra bindings | Small · test two inputs |
| [Frame pacing and lifecycle](../../src/experimental/frameMeter.ts) | [Part](../../external/storm-rescue/src/main.ts) | Loop and pause. Resume at the same point in a rescue. | Low · idle savings | Low · idle savings | Small · suspend work |
| Device loss and restart | [Live](../../external/storm-rescue/src/main.ts) | Restart around a known voyage save. | Mid · rebuild once | High · restore more assets | Medium · recovery checkpoint |
| Streaming, instancing and culling | [Part](../../external/storm-rescue/src/world.ts) | Biome batches. Cull the far bank from the cockpit. | Mid · small window | High · further horizon | Large · define residency |
| [Detail by speed · 112](engine-train-gpu-3.md) | Open | Hold the rescue target at full detail while culling distant rocks. | Low · lower distant work | Mid · look ahead | Medium · connect speed to LOD |
| [Model packing and import · 112](small-models.md) | Open | Pack one hull and check ladder grip positions. | Low · download saving | Mid · decode and upload | Medium · check source pairs |
| [Compressed texture trials · 115](texture-inventory.md) | Open | Keep the small rescue lettering legible. | Mid · transcode peak | Mid · larger mip chain | Medium · test actual loaders |
| [Shader preparation and shorter WGSL](curbside-travel.md) | [Part](../../external/storm-rescue/src/main.ts) | Shared renderer. Warm up spray before boarding. | Mid · more startup work | Mid · fewer stalls | Medium · audit variants |
| [Road conditions and capture lab](../../examples/features/roadmap/index.html) | Open | Use a short scope around the rescue approach. | Low · optional sampling | Low · optional sampling | Small · turn on a probe |
| [Performance recordings · 112](../../src/webgpu/core/perfRecording.ts) | [Live](../../external/storm-rescue/src/main.ts) | GamePipeline recorder. Trace the return to port. | Low · opt in | Low · opt in | Small · add a marker |
| [Quality comparison · 115 plan](requested-features.md) | Open | Compare the flare and white water. | None · offline review | None · offline review | Small · capture same pose |
| [Three r188 · 115 plan](requested-features.md) | Open | Test the package build and sea fallback. | Mid · retest shaders | Mid · retest passes | Large · compare rendering |
| [Travel memory suite · 115 plan](requested-features.md) | Open | Check a rescue restart does not keep the previous boat. | None · outside tests | None · outside tests | Medium · instrument transitions |
| [Health and weapons](../../src/combat) | Open | Rescue feedback should remain separate from weapon damage. | Low · event costs | Low · event costs | Medium · align damage rules |
| Swimming and boarding | [Live](../../external/storm-rescue/src/boarding.ts) | Boarding helpers place people on deck. Check rail clearance in swells. | Mid · one rig | Mid · more poses | Medium · fit handholds |
| Foot and hand placement | [Part](../../external/storm-rescue/src/boarding.ts) | Keep hands on the ladder through the transfer. | Low · nearest rig | Mid · extra chains | Medium · define targets |
| [Tyres, grip and steering](../../src/experimental/wheelDynamics.ts) | Open | The boat needs hull drag instead. | Mid · substeps | Mid · more contacts | Medium · tune vehicle classes |
| [Traffic and autopilot](../../src/ai/traffic.ts) | [Own](../../external/storm-rescue/src/pilot.ts) | Pilot steers on water. Try yielding to a rescue vessel. | Mid · limited neighbours | High · longer horizon | Large · share road rules |
| Weather zones and road response | [Part](../../external/storm-rescue/src/world.ts) | Coast shelters affect waves. Carry the boundary into spray. | Low · surface lookup | Mid · blend zones | Medium · tag shelters |
| Tornado and wind damage | Open | A distant waterspout could communicate the edge of danger. | Off · distant art | High · volume and debris | Large · shelter and collision |
| Photo tools and camera paths | Open | Save the moment a survivor reaches the deck. | Low · still capture | Mid · sampled path | Small · save framing |
| Studio play checks and export | Open | Check every rescue spot has a safe return. | None · at runtime | None · at runtime | Small · add content checks |
| [Meshlet culling trial](dense-geometry.md) | Open | Test a rocky headland away from the boat. | Off · use LOD | High · compute and memory | Large · build clusters |
| [Ray tracing experiment](../../src/webgpu/compute/bvhRt.ts) | Open | Evaluate a cabin reflection in a still scene. | Off · raster | High · dedicated lab | Large · test in isolation |
| Benchmarks and resource counters | [Part](../../external/storm-rescue/src/main.ts) | Sample the exposed game and loop around heavy spray. | Low · sampled | Low · sampled | Small · log a route |
