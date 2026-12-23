# Curbside driving · 0.99.13

## Choose how the car turns

Open **Pause → Settings → Driving**. A new game or an older save without a profile starts on **Balanced**. Your selection is saved for the next drive. You can switch during a run without replacing the car.

| Profile | What to try |
| --- | --- |
| Balanced | Make small lane changes at speed, then use the last quarter of the stick for a tighter turn. A light steering correction helps catch a slide when you release HAND. |
| Arcade | Brake later and try a quick change of direction. This has the strongest grip, fastest camera follow and most drift assistance. |
| Simulation | Brake before the bend and countersteer as you release HAND. Lower cornering grip and longer braking distances reward earlier inputs. You control the slide yourself. |
| Classic | Compare the previous Curbside steering, grip, chase camera and floating thumbstick. Turn Horizontal steering off for the original stick. |

In Chase and first person, drag left or right from your first touch. Except in Classic, dragging beyond the rim and returning to the same point gives zero steering. **Horizontal steering** pins the knob to a horizontal track in every camera and uses the gas and brake pedals. Turn it off to use **Point** in the top-down view, where the stick chooses a heading and supplies throttle. Walking keeps its floating stick.

The chase view anticipates up to 0.16 radians (about 9°) of a bend and follows the direction of travel during a slide. Orbiting holds automatic alignment. **Reduce shake & flashes** disables anticipation. Short pulses on road-edge crossings and loss of grip respect **Haptics**. Edges use the mapped road width, so they approximate where a wheel would meet a kerb. On iOS a pending tick may need the next touch gesture.

## Proving Ground

![The launch straight and touch controls in a landscape phone viewport, rendered in Chromium with software WebGL 2](curbside-practice.png)

Choose **Practice** in Driving to open a separate tab with the selected profile, handedness and horizontal steering preference. The showcase also links directly to `curbside-city/index.html?course=driving`. Add `&handling=classic`, `&handling=arcade` or `&handling=simulation` for a comparison. The course uses a fixed sports car, chase view and standard tuning. It runs independently of campaign saves, weather, police and traffic.

1. Hold GAS or W. The timer starts as the car rolls. Steer through the blue arches, weaving right then left. Try a light correction and release the stick.
2. Brake before the right-hand hairpin. Tap HAND or Space while turning to rotate the car. Release it, ease off the gas and straighten the wheel. Watch the slide angle.
3. Enter the blue wet strip straight, then change lanes. The wet strip has 70% of dry grip. Overshooting the run-off resets the attempt.
4. Brake after the last straight gate. Stop inside the marked box to finish. Compare your time and peak slip angle. Each profile keeps its best time until you leave the course. Reset, press R or choose another profile to start over. Course changes stay in that tab.

### Steering check

At 108 km/h the previous sedan hit its cornering limit early. In a fixed-step replay with full throttle, 0.25 seconds of stick input and 0.75 seconds of settling, these were the changes in heading. The test uses the standard stick deadzone and exponent on dry ground. These figures describe a single maneuver, not a turning radius.

| Stick travel | 25% | 50% | 75% | 100% |
| --- | ---: | ---: | ---: | ---: |
| Balanced | 0.85° | 3.29° | 6.57° | 9.69° |
| Classic | 1.64° | 6.36° | 10.03° | 10.17° |

The profiles share the arcade vehicle integrator. Simulation is a handling preset. The driver derives a private spec from the current vehicle and scales steering to the yaw the tyres can supply at that speed. The four spring loads affect grip, pitch and roll. Existing rear axles, bike lean, damaged tyres and wet surfaces still apply. Police and traffic use their original specs.

### Reproduce

```sh
npm test -- tests/curbsideDriving.test.ts tests/steering662.test.ts tests/curbsideDrive.test.ts tests/curbsideSuspension.test.ts
node_modules/.bin/vite build --config vite.curbside.config.ts
node scripts/curbside-driving.mjs
node scripts/curbside-driving.mjs --webgpu --course
```

The unit tests drive all twelve gates in each profile and compare Classic against the previous integrator for all vehicle types. The browser check uses a touch viewport, drives the first gate, changes presets and checks the city settings. `--course` isolates practice. Set `ROADMAP_SHOTS` to an output directory for screenshots.

## Phone weather and optional sport kit

Open Curbside City and append a query to its URL. The sport kit is available alongside the handling presets.

| Try | What to look for |
| --- | --- |
| `?play=1&view=chase` | Standard chase view for comparison |
| `?play=1&view=chase&roadmap=1&seed=1234` | Fixed-seed weather and wet grip with the phone rendering budget |
| `?play=1&view=chase&sport=1` | Sport handling on the regular route |
| `?afterhours=1` | Night missions with sport handling enabled |

## Check it on a phone

1. Use landscape mode. Leave quality on the phone tier and keep the same camera and route for each run.
2. Compare the weather launch with the same URL plus `&weatherQuality=full`. Full restores the original pixel density and draw ranges. This switch leaves weather progression and physics alone.
3. In sport mode, accelerate, corner, then brake. The rear settles on launch, the nose dips under braking and the outside wheels turn faster. Hold gas and handbrake at rest to spin the rear wheels. Release the handbrake for a launch.
4. Hit a wall hard with a front corner. Check the contact area and compare acceleration as health falls. A full repair clears the dent and restores power. Automatic demonstration runs suppress crash damage.

### Rendering budget

The phone tier caps the drawing-buffer pixel ratio at 1.2 for the roadmap, Bay and After Hours launches. Low cameras also use the following ranges. Overhead restores the tier's regular distances and precipitation density. Switching to another tier clears the phone budget.

| Phone low view | Traffic | Street props | Wet neon reflections | Active rain pool |
| --- | ---: | ---: | ---: | ---: |
| Regular or full quality | 100 m | 85 m | 140 m | 179 |
| Weather | 90 m | 75 m | 95 m | 123 |
| Sustained frame pressure | 78 m | 62 m | 70 m | 84 |

The loop passes its smoothed frame time to `PhoneWeatherBudget`. Above 24 ms for 0.75 seconds it reduces ranges. Below 18 ms for 3 seconds it restores detail. The 60 Hz weather timeline, traffic simulation, collisions, fog and surface traction continue independently.

An exploratory Chromium WebGL 2 check used an 852 × 393 touch viewport at DPR 3, the phone tier and `?bench=chaseview&view=chase&seed=1234&roadmap=1&backend=webgl`. Over 140 animation frames, with the same 1022 × 471 drawing buffer, the run averaged 96.9 draws with the low-view adjustment disabled and 89.2 enabled. The active rain pool fell from 179 to 123 and then 84. The standard launch used 1229 × 567. Route positions vary with frame rate. This measures work submitted in desktop emulation. Frame rate and thermals on an iPhone still need device verification.

### How sport mode works

`SportDrive.step` wraps the existing arcade step for the player's sports car, compact, sedan, muscle car, police car and wagon. Other player vehicles still use the selected driving profile. AI keeps its existing tuning. Measured acceleration feeds the engine's `computeWheelLoads` on each fixed step. Front load changes steering response and left/right imbalance reduces usable grip. The resulting grip multiplies the current surface and wet traction. A damped `Spring` at each corner supplies body pitch, roll and heave. Damage progressively cuts engine pull, speed and grip.

This is an arcade approximation using fitted axles when the GLB provides them and estimated dimensions elsewhere. The four wheel loads feed a single chassis integrator. The GLB adapter rotates the four wheel assemblies and adjusts hub height on a private copy of the player's geometry, retaining the shared steering shader and single draw. A wall hit over 7 m/s pushes nearby body vertices inward. This deformation is cosmetic and local to the current model. Collision shapes stay unchanged. Missing or incompatible wheel nodes leave the standard model in place.

For inspection in a browser console, read the current values after each maneuver.

```js
const game = window.curbsideDemo;
console.log(game.phoneWeatherBudget);
console.log(game.sportDrive?.animatedWheels);
console.table(game.sportDrive?.snapshot.loads);
console.log(game.sportDrive?.snapshot.travel); // metres, FL FR RL RR
```

Run `npx vitest run tests/curbsideDrive.test.ts` for the budget, handling, geometry isolation and repair checks. The existing `scripts/curbside-phone.mjs --webgl` benchmark uses a built demo to compare the complete full and balanced weather presets, including the pixel cap.
