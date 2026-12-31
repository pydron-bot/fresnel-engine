# Night Drive

**120 · Make distances and approaching traffic easier to judge in the dark.** Compare a fixed route in rain from the driver’s seat, then replay it in chase view.

1. **Rain in the beams.** Weight the existing streaks by beam direction and distance. Watch an unlit road, a passing truck and a sign in succession. The change should improve depth cues on Phone without a second view.
2. **A rear-view mirror.** First show nearby lights using the traffic state. Try a small cropped rear camera at a lower rate on High. Compare the time a passing truck becomes visible with the time it reaches the side window. Hide the camera version if it costs an extra road stream.
3. **Finish one occupied stop.** Reuse the existing lit apron, give one attendant a look-up and a wave and park a vehicle by the pump. Check shadows as the truck turns, then verify the stop unloads. A single inhabited stop tests the benefit before repeating it along the route.

**Check first.** [The driver](../../examples/night-drive/main.ts) uses a direct Three renderer, 120 rain streaks on Phone and 280 above it. [Exit lights and shadows](../../examples/night-drive/light/exitLiveRig.ts) already exist at selected stops. Keep the Phone fallback. Check the [streaming budget](night-drive.md) and new compiles at speed.

**Read the evidence.** [Road](../../examples/night-drive/world/worldStream.ts) · [Studio lots](../../examples/night-drive/world/placeHost.ts) · [towns](../../examples/night-drive/world/exitTownHost.ts) · [traffic](../../examples/night-drive/traffic/road.ts) · [audio](../../examples/night-drive/sound/stage.ts)

[Decision guide](games-table.md) · [Curbside](games-curbside.md) · [TETHER](games-tether.md) · [Storm Rescue](games-storm-rescue.md) · [Night Drive](games-night-drive.md)

## Feature table

A linked status opens the game source. **Live** means used, **Part** means limited use or one part of the feature, **Own** means a separate implementation and **Open** means no integration found. The player column gives the current cue or a proposed first use. Phone and High are qualitative costs for that use, including existing costs for live features. Work estimates cover the first trial. See the [key and release scope](games-table.md) before comparing rows.

| Feature | Today | In play or first trial | Phone | High | Work |
|---|---|---|---|---|---|
| [Lights in clusters](../../examples/features/clustered-lighting/index.html) | [Own](../../examples/night-drive/main.ts) | Traffic lamps have a dedicated rig. Test at a busy ramp. | Mid · nearby list | Mid · larger list | Medium · tag light owners |
| [Colour grade](../../examples/features/colour-grade/index.html) | [Own](../../examples/night-drive/main.ts) | Exposure is in the road shaders. Preserve dark adaptation. | Low · final pass | Low · final pass | Small · tune a preset |
| [Night streets](../../examples/features/night-streets/index.html) | [Own](../../examples/night-drive/light/nightShader.ts) | The route is built around a dedicated night shader. Check beam reach. | Mid · lamp pools | High · shaded beams | Medium · author emitters |
| [Sky and clock](../../examples/features/sky-day-night/index.html) | [Own](../../examples/night-drive/main.ts) | Dedicated night sky. Add dawn only for a long drive. | Low · sky sheet | High · cloud history | Medium · bind the clock |
| [Rain and wet ground](../../examples/features/weather-wet-streets/index.html) | [Own](../../examples/night-drive/main.ts) | Rain and road wetness use local shaders. Tie spray to wheel contact. | Low · 120 streaks | Low · 280 streaks | Medium · tag surfaces |
| [Storm and wind](../../examples/features/storm/index.html) | Own | Scripted rain. Add one passing rain band west of an exit. | Mid · local gusts | High · clouds and rain | Large · unify fields |
| [Wind in foliage](../../examples/features/foliage-wind/index.html) | [Own](../../examples/night-drive/world/roadsideInstancer.ts) | The forest is instanced. Bend only nearby crowns in gusts. | Low · vertex bend | Mid · canopy detail | Small · share wind |
| [Lens light](../../examples/features/lens-light/index.html) | [Own](../../examples/night-drive/main.ts) | Headlight glare uses the local exposure model. Shield the lane markers. | Low · capped sprites | Mid · visibility taps | Small · set glare limits |
| [Shadows and indirect light](../../examples/features/shadows-gi/index.html) | [Part](../../examples/night-drive/light/exitLiveRig.ts) | Local bounce at selected exits. Leave the highway cheap. | Mid · one sun | High · cascades or probes | Medium · bound the lit area |
| [Bloom and optics](../../examples/features/post-optics/index.html) | [Own](../../examples/night-drive/main.ts) | Exposure and glare are local. Keep instrument digits sharp. | Mid · reduced buffer | High · depth passes | Small · tune passes |
| [Baked light](../../examples/features/baked-light/index.html) | Open | Put a warm pool under a fuel canopy. | Low · atlas read | Mid · atlas storage | Medium · bake static pieces |
| [Evening street scene](../../examples/features/evening-street/index.html) | Open | Try last light over the first ramp. | Mid · chosen lights | High · long shadows | Medium · reuse art direction |
| [Live light](../../src/experimental/liveLight) | [Part](../../examples/night-drive/light/exitLiveRig.ts) | ExitLiveRig already lights selected exits above Phone. Check spill at the next stop. | Off · use probes | High · radiance grid | Large · limit updates |
| [Shadows per lamp](../../src/experimental/manyShadows) | [Part](../../examples/night-drive/light/exitLiveRig.ts) | Already in the exit rig above Phone. Watch the tiles as the truck turns. | Off · use blobs | High · shadow tiles | Medium · rank casters |
| [Windows and mirrors](../../src/experimental/portals) | Open | A rear-view mirror would show overtaking traffic. Update less often than the road. | Off · use proxy | High · second view | Large · clip view and cull |
| [Optical glass](../../src/experimental/glass) | [Own](../../examples/night-drive/light/nightShader.ts) | Vehicle glass uses local materials. Start with a wet windshield edge. | Low · tint only | High · scene sampling | Medium · sort glazing |
| [Surface relief](../../src/experimental/deepSurfaces) | Open | Tyre grooves in a service lane. | Low · normals | High · stepped lookup | Medium · author depth |
| [Wear over time](requested-features.md) | Open | Stain sign supports below the bolts. | Low · baked mask | Mid · live layers | Medium · bind wear |
| [Film camera](../../src/experimental/filmCamera) | [Part](../../examples/night-drive/main.ts) | Exposure and rack focus helpers are wired. Test the shift between dash and road. | Low · exposure | Mid · focus taps | Small · set limits |
| [Road shimmer · 116 plan](requested-features.md) | Open | Low priority on a night road. | Off · distant only | Mid · distortion | Medium · mask hot surfaces |
| [Headlight rain and dust · 116 plan](requested-features.md) | Open | Brighten only drops inside the beam. Keep the rest dark. | Low · shade existing drops | Mid · local cones | Medium · share beam data |
| [Patchy drying · 116 plan](requested-features.md) | Open | Retain damp wheel tracks after the rain stops. | Low · coarse mask | Mid · surface history | Medium · persist wetness |
| [HDR output · 116 trial](requested-features.md) | Open | Preserve bright lamps against a dark road. | Off · SDR fallback | High · display path | Large · calibrate output |
| [Wake, foam and contact](../../examples/features/water-interaction/index.html) | Open | Reserve for a flooded crossing. | Mid · local field | Mid · finer field | Medium · tag hulls and shore |
| [Sea and waves](../../examples/features/open-water/index.html) | Open | Little benefit on the present highway. | Mid · ring mesh | High · spectral waves | Large · match contact height |
| [Liquid simulation](../../examples/features/liquids/index.html) | Open | Use a splash decal for roadside drains. | Off · use particles | High · local solver | Large · handle overflow |
| [Terrain and biomes](../../examples/features/terrain/index.html) | [Own](../../examples/night-drive/world/worldStream.ts) | Streamed route mesh. Extend a distant hillside without changing the lane. | Mid · coarse mesh | Mid · detailed tiles | Medium · fit heights |
| [Planet surface](../../examples/features/planet/index.html) | Open | No gain inside the cab. | Off · sky card | High · distant tiles | Large · change scale |
| [Scans and splats](../../examples/features/scans/index.html) | Open | Distant cuttings could mask repeated slopes. | Off · proxy | High · sort and blend | Large · supply proxy geometry |
| [Continuous roads](../../examples/features/world-roads/index.html) | [Own](../../examples/night-drive/world/worldStream.ts) | Continuous corridor already has its own route and streaming. Reuse interchange data. | Mid · preload cells | High · distant traffic | Large · join boundaries |
| [Town blocks and traffic](../../examples/features/towns/index.html) | [Live](../../examples/night-drive/world/exitTownHost.ts) | Exit towns use generated blocks. Give a stop a distinct outline. | Mid · nearby lots | High · extra streets | Large · retain road graph |
| [Procedural buildings](../../examples/features/buildings/index.html) | [Live](../../examples/night-drive/world/exitTownHost.ts) | Street houses populate exits. Test one roof silhouette against the sky. | Mid · shared pieces | Mid · closer trim | Medium · author parcels |
| [Building periods and repairs](building-ages.md) | Open | Mix old diners and recent service buildings. | Low · bake variants | Mid · additional materials | Medium · set dates and upkeep |
| [Walkable interiors](../../examples/features/rooms/index.html) | Open | Start with a lit room behind glass. | Mid · near room | High · connected rooms | Large · align doors and collisions |
| [Furniture sets](../../examples/features/furnishings/index.html) | Open | Fill the silhouettes in one diner window. | Low · combine meshes | Mid · local props | Small · place interactables |
| [Tree authoring](../../examples/features/tree-designer/index.html) | [Own](../../examples/night-drive/world/roadsideInstancer.ts) | Procedural species on the verge. Author a deciduous roadside mix. | Low · exported mesh | Mid · crown variants | Small · export species |
| [Dense trees and shrubs](../../examples/features/hyper-foliage/index.html) | [Live](../../examples/night-drive/world/roadsideInstancer.ts) | Instanced trees and shrubs line the highway. Test gaps at exit turns. | Mid · instance caps | High · deeper forest | Medium · bound visibility |
| [Grass blades](../../examples/features/grass/index.html) | [Live](../../examples/night-drive/world/roadsideInstancer.ts) | Clumps and tall grass soften the shoulder. Keep signs clear. | Low · near strips | Mid · longer fade | Small · paint coverage |
| [Tracks on ground](../../examples/features/ground-tracks/index.html) | Open | Use brief marks under a braking trailer. | Low · local stamps | Mid · persistent field | Medium · map tyre contacts |
| [Material shelf](../../examples/features/materials/index.html) | Own | Vehicle materials. Tie a fleet colour to the showroom. | Low · share maps | Mid · varied surfaces | Small · select a palette |
| [Layered materials](layered-materials.md) | Open | Add road grime below the door line. | Low · bake mask | Mid · blend near surfaces | Medium · author UV masks |
| [Material node graphs](../../src/experimental/shaderGraph.ts) | Open | Preview sign reflectors under a moving beam. | Low · baked variant | Mid · shader variants | Medium · limit permutations |
| [Bodies, joints and queries](../../examples/features/physics/index.html) | [Part](../../examples/night-drive/driving/driver.ts) | RoadVehicle handles the driver. Test a trailer hitch at low speed. | Mid · sleeping bodies | High · more contacts | Large · map collision rules |
| [Road vehicles and boats](../../examples/features/vehicles/index.html) | [Live](../../examples/night-drive/driving/driver.ts) | RoadVehicle and traffic models. Verify grip during a lane change. | Mid · fixed steps | Mid · more traffic | Medium · tune contacts |
| [Character animation](../../examples/features/animation/index.html) | [Part](../../examples/night-drive/world/deerHost.ts) | Deer walk. Add a simple wave at a service stop. | Mid · nearby rigs | High · more bones | Medium · retarget clips |
| [Active balance and falls](../../examples/features/active-ragdoll/index.html) | Open | Unnecessary inside the cab. | Mid · pool bodies | High · more joints | Medium · hand back to clips |
| [Motion matching · 112](engine-train-gpu-3.md) | Open | Little benefit until a person leaves the vehicle. | Mid · short library | High · larger search | Large · collect clips |
| [Face controls and speech](../../examples/features/faces/index.html) | Open | One attendant greeting at a stop. | Low · one speaker | Mid · face rigs | Medium · bind speech cues |
| [Light through thin materials](../../examples/features/subsurface/index.html) | Open | Try a leaf against the headlamp. | Low · colour wrap | High · diffusion | Medium · mask thin parts |
| [Measured body · 117 plan](requested-features.md) | Open | A single attendant at the fuel stop. | Low · baked mesh | Mid · fitted rig | Large · retarget joints |
| [Strand hair · 117 plan](requested-features.md) | Open | Skip at normal driving distances. | Low · hair cards | High · strand shading | Large · author levels |
| [Fitted clothing · 117 plan](requested-features.md) | Open | A reflective coat at the stop. | Low · skinned coat | High · cloth contacts | Large · fit morphs |
| [Close-up skin · 117 plan](requested-features.md) | Open | Little benefit outside a parked conversation. | Low · small atlas | High · fine normals | Medium · light portraits |
| [Detailed people set · 117 plan](requested-features.md) | Open | Place a person by the pumps, outside the lane. | Mid · one proxy | High · near hero | Large · validate full rig |
| [Individual decisions](../../examples/features/street-minds/index.html) | Open | Have an attendant look up when a car arrives. | Mid · stagger sensing | Mid · extra neighbours | Large · preserve AI rules |
| [Routes and steering](navigation.md) | [Live](../../examples/night-drive/traffic/road.ts) | Highway traffic follows ramps. Test merges near stopped vehicles. | Low · cached routes | Mid · more agents | Medium · connect obstacles |
| [Animal movement](../../examples/features/animals/index.html) | [Live](../../examples/night-drive/world/deerHost.ts) | Deer use AnimalWalker near the forest. Keep the verge safe. | Low · limited rigs | Mid · more walkers | Medium · mark safe space |
| [Flock motion](../../examples/features/flocks/index.html) | Open | Birds above the horizon only near dawn. | Low · small group | High · mass simulation | Medium · mark perches |
| [Groomed coats](../../examples/features/fur/index.html) | [Part](../../examples/night-drive/world/deerHost.ts) | Deer use a groom profile. Keep strands off distant silhouettes. | Low · baked colour | High · moving strands | Medium · fit coat |
| [Ropes under load](../../examples/features/ropes/index.html) | Open | A tied cargo strap on a parked trailer. | Low · short chain | Mid · collision bends | Medium · set anchors |
| [Fabric motion](../../examples/features/cloth/index.html) | Open | A flag at the fuel stop shows crosswind. | Low · bone bend | Mid · patch solver | Medium · pin edges |
| [Breakage and support](../../examples/features/fracture/index.html) | Open | Keep roadside debris away from traffic. | Mid · capped pieces | High · live fracture | Large · keep collisions stable |
| [Spatial sound](../../examples/features/sound-space/index.html) | [Own](../../examples/night-drive/sound/stage.ts) | Passing sound and cabin filters track traffic. Check blind spots. | Mid · limit voices | Mid · more emitters | Medium · place sources |
| [Acoustic rooms](../../examples/features/room-sound/index.html) | Own | Cab and road filters. Try a distinct underpass tail. | Low · zone presets | Mid · early echoes | Medium · fit enclosure boxes |
| [Impact and scrape synthesis](../../examples/features/material-sound/index.html) | [Own](../../examples/night-drive/sound/stage.ts) | Road joints sound different. Give the trailer a metallic rattle. | Low · short voices | Mid · resonances | Medium · map impulse and surface |
| [Responsive ambience](../../examples/features/living-sound/index.html) | [Own](../../examples/night-drive/sound/stage.ts) | Weather and traffic already sound. Add insects only when stopped. | Low · occasional calls | Mid · local emitters | Medium · bind conditions |
| [Priority and hearing](../../examples/features/listening-mix/index.html) | [Own](../../examples/night-drive/sound/stage.ts) | Mixer exists. Protect warnings over radio and engine. | Low · rank voices | Mid · limited effects | Medium · set priorities |
| [Mixing desk](../../examples/features/sound-studio/index.html) | [Part](../../examples/night-drive/sound/stage.ts) | Mixer handles traffic and cabin. Try a quieter stop state. | Low · bus gains | Mid · bus effects | Medium · define scenes |
| [Score, voice and radio](../../src/audio/musicDirector.ts) | [Part](../../examples/night-drive/sound/stations.ts) | Transmitter reception. Crossfade stations beyond the ridge. | Low · schedule bars | Mid · more stems | Medium · compose transitions |
| [Reusable effects](../../examples/features/effects-system/index.html) | Own | Local rain instances. Try gravel kicked up on the shoulder. | Low · small pool | Mid · layered particles | Medium · convert one recipe |
| [Explosion presets](../../examples/features/explosions/index.html) | Open | The drive needs brake cues more than explosions. | Mid · pooled burst | High · lights and debris | Medium · bind events |
| [Volume fire](../../examples/features/fire-volume/index.html) | Open | No burning object in the normal trip. | Off · sprites | Off · keep sprites | Large · isolate compute |
| Marks and transient lights | Open | Put brief gravel marks at the shoulder. | Low · ring buffer | Mid · longer lifetime | Small · pool marks |
| [Rewind and branch](../../examples/features/rewind/index.html) | Open | Replay a near miss from a parked camera. | Mid · short snapshots | High · long history | Large · capture simulation |
| [Personal ghost](../../src/experimental/ghostTrack.ts) | Open | Show the previous line through a ramp in practice. | Low · path samples | Low · longer trace | Small · record checkpoints |
| [Animated drawings](../../examples/features/drawings/index.html) | Open | Add a painted roadside mascot. | Low · one outline | Mid · deform mesh | Small · import strokes |
| [Paper folds](../../examples/features/paper/index.html) | Open | A paper map in the glovebox while parked. | Low · fixed creases | Mid · deform sheets | Small · author folds |
| [Blended scene change](../../examples/features/dream-passage/index.html) | Open | Blend the showroom into the road only with a cached still. | Off · use fade | High · two worlds | Large · cap residency |
| [Whole-game projects · 113](studio-project-game.md) | Open | Keep route data shared between stops in one project. | Low · manifest | Low · manifest | Large · define save boundaries |
| [Tiled editing, GLB and archives](studio-worlds.md) | [Own](../../examples/night-drive/world/placeHost.ts) | Exit lots come from Studio. Test one tile at a turnoff. | Mid · active tiles | High · wider radius | Large · bridge coordinates |
| Prefab, component and import tools | [Own](../../examples/night-drive/world/placeHost.ts) | Reuse Studio lot pieces. Check signs after reimport. | Low · shared assets | Mid · extra variants | Medium · preserve IDs |
| [Logic without code · 112](studio-logic.md) | Open | Open a service gate after stopping. | Low · few triggers | Low · more triggers | Medium · bind allowed events |
| [Animation graphs · 112](studio-animation-graph.md) | Open | Blend a deer from grazing into a retreat. | Low · one rig | Mid · more blends | Medium · define transitions |
| [Screen designer · 112](studio-ui.md) | Own | Route HUD. Show a scrollable list of stops while parked. | Low · layout on change | Low · layout on change | Medium · bind navigation |
| [Language tables · 112](studio-languages.md) | Open | Translate navigation prompts while preserving sign names. | Low · active strings | Low · extra fonts | Medium · extract strings |
| [HUD designer and input hints](studio-ui.md) | Own | Speed display. Keep the exit prompt below it. | Low · dirty widgets | Low · extra panels | Medium · respect safe areas |
| [Stories, goals and cinematics](studio-stories.md) | Open | A checkpoint could introduce the next stop while parked. | Low · event steps | Mid · camera tracks | Medium · connect progression |
| [Perception and patrol](navigation.md) | Open | No guard loop required. | Mid · few sight tests | Mid · shared routes | Medium · author patrols |
| [Score editor](../../examples/studio/music.html) | [Own](../../examples/night-drive/sound/stations.ts) | Station audio. Try an original radio ident. | Low · scheduled notes | Low · layered arrangement | Small · export one loop |
| [Two-device rooms · 113](together-phones.md) | Open | A passenger could call out exits. | Mid · signalling and input | Mid · same sync | Large · pair and reconnect |
| [Components and prediction](replication.md) | Open | Start with the other driver’s transform. | Mid · compressed deltas | Mid · more entities | Large · specify authority |
| [Offline install and publishing](studio-project-game.md) | Open | Cache route and vehicle assets before the trip. | Mid · download and cache | Mid · larger cache | Medium · split optional assets |
| Saves, upgrades and recovery | Open | Restore vehicle, direction and nearest safe exit. | Low · checkpoints | Low · checkpoints | Medium · test migrations |
| [Renderer and quality](../../src/webgpu/game/gamePipeline.ts) | [Own](../../examples/night-drive/main.ts) | Direct Three renderer selects both backends. Keep exposure stable on resize. | Mid · cap pixels | High · extra passes | Medium · verify both backends |
| [Layered clouds](../../examples/cloud-lab/main.ts) | [Own](../../examples/night-drive/main.ts) | Moonlit sky. Add slow cloud gaps without hiding signs. | Low · cached sky | High · volume rays | Medium · freeze a sky seed |
| [Actions, camera and touch](../../src/input) | [Part](../../examples/night-drive/driving/controls.ts) | Steering and haptics. Try taking an exit with one thumb. | Low · event routing | Low · extra bindings | Small · test two inputs |
| [Frame pacing and lifecycle](../../src/experimental/frameMeter.ts) | [Part](../../examples/night-drive/main.ts) | Suspend sound. Check that a tab change never throws the vehicle off the road. | Low · idle savings | Low · idle savings | Small · suspend work |
| Device loss and restart | Open | Offer a safe restart with the current route parameters. | Mid · rebuild once | High · restore more assets | Medium · recovery checkpoint |
| Streaming, instancing and culling | [Live](../../examples/night-drive/world/worldStream.ts) | Worker stream and instancing. Check exit lots at speed. | Mid · small window | High · further horizon | Large · define residency |
| [Detail by speed · 112](engine-train-gpu-3.md) | [Own](../../examples/night-drive/world/worldStream.ts) | Route already streams ahead. Use the helper to prioritise the next sign. | Low · lower distant work | Mid · look ahead | Medium · connect speed to LOD |
| [Model packing and import · 112](small-models.md) | Own | Procedural vehicles. Only pack imported lot props. | Low · download saving | Mid · decode and upload | Medium · check source pairs |
| [Compressed texture trials · 115](texture-inventory.md) | Open | Check sign letters at speed. | Mid · transcode peak | Mid · larger mip chain | Medium · test actual loaders |
| [Shader preparation and shorter WGSL](curbside-travel.md) | Own | Standalone renderer. Measure stalls as a service area opens. | Mid · more startup work | Mid · fewer stalls | Medium · audit variants |
| [Road conditions and capture lab](../../examples/features/roadmap/index.html) | [Part](../../examples/night-drive/driving/driver.ts) | Dry road model. Log rain braking before changing grip. | Low · optional sampling | Low · optional sampling | Small · turn on a probe |
| [Performance recordings · 112](../../src/webgpu/core/perfRecording.ts) | Open | Attach PerfRecorder to the local loop for exit stutters. | Low · opt in | Low · opt in | Small · add a marker |
| [Quality comparison · 115 plan](requested-features.md) | Open | Compare a ramp sign in headlight glare. | None · offline review | None · offline review | Small · capture same pose |
| [Three r188 · 115 plan](requested-features.md) | Open | Compare adaptation at an exit. | Mid · retest shaders | Mid · retest passes | Large · compare rendering |
| [Travel memory suite · 115 plan](requested-features.md) | Open | Compare after passing the same exit twice. | None · outside tests | None · outside tests | Medium · instrument transitions |
| [Health and weapons](../../src/combat) | Open | No combat on this route. | Low · event costs | Low · event costs | Medium · align damage rules |
| Swimming and boarding | Open | No playable water along this road. | Mid · one rig | Mid · more poses | Medium · fit handholds |
| Foot and hand placement | [Part](../../examples/night-drive/world/deerHost.ts) | Grounded deer gait. Test at a sloping verge. | Low · nearest rig | Mid · extra chains | Medium · define targets |
| [Tyres, grip and steering](../../src/experimental/wheelDynamics.ts) | [Live](../../examples/night-drive/driving/driver.ts) | Fixed road vehicle step. Compare truck and motorcycle steering at speed. | Mid · substeps | Mid · more contacts | Medium · tune vehicle classes |
| [Traffic and autopilot](../../src/ai/traffic.ts) | [Live](../../examples/night-drive/traffic/road.ts) | Highway traffic and following. Keep a merge lane open near the exit. | Mid · limited neighbours | High · longer horizon | Large · share road rules |
| Weather zones and road response | [Own](../../examples/night-drive/driving/driver.ts) | Local wet look. Tie road grip to rain only after stopping-distance tests. | Low · surface lookup | Mid · blend zones | Medium · tag shelters |
| Tornado and wind damage | Open | Keep severe weather away from an unavoidable bend. | Off · distant art | High · volume and debris | Large · shelter and collision |
| Photo tools and camera paths | [Own](../../examples/night-drive/main.ts) | Showroom and chase views. Save one consistent ramp approach. | Low · still capture | Mid · sampled path | Small · save framing |
| Studio play checks and export | [Own](../../examples/night-drive/world/placeHost.ts) | Check that an authored exit can be rejoined. | None · at runtime | None · at runtime | Small · add content checks |
| [Meshlet culling trial](dense-geometry.md) | Open | Test one large interchange structure. | Off · use LOD | High · compute and memory | Large · build clusters |
| [Ray tracing experiment](../../src/webgpu/compute/bvhRt.ts) | Open | Test a showroom body panel first. | Off · raster | High · dedicated lab | Large · test in isolation |
| Benchmarks and resource counters | [Live](../../examples/night-drive/main.ts) | Route telemetry can expose a hitch at a streaming boundary. | Low · sampled | Low · sampled | Small · log a route |
