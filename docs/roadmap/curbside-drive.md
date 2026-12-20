# Curbside City • phone weather and sport handling

Open Curbside City and append a query to its URL. A fresh page with no query retains the original driving model.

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

`SportDrive.step` wraps the existing arcade step for the player's sports car, compact, sedan, muscle car, police car and wagon. Other archetypes and AI keep their existing tuning. Measured acceleration feeds the engine's `computeWheelLoads` on each fixed step. Front load changes steering response and left/right imbalance reduces usable grip. The resulting grip multiplies the current surface and wet traction. A damped `Spring` at each corner supplies body pitch, roll and heave. Damage progressively cuts engine pull, speed and grip.

This is an arcade approximation using the sports car's suspension geometry across supported cars. The four wheel loads feed a single chassis integrator. The GLB adapter rotates the four wheel assemblies and adjusts hub height on a private copy of the player's geometry, retaining the shared steering shader and single draw. A wall hit over 7 m/s pushes nearby body vertices inward. This deformation is cosmetic and local to the current model. Collision shapes stay unchanged. Missing or incompatible wheel nodes leave the standard model in place.

For inspection in a browser console, read the current values after each maneuver.

```js
const game = window.curbsideDemo;
console.log(game.phoneWeatherBudget);
console.log(game.sportDrive?.animatedWheels);
console.table(game.sportDrive?.snapshot.loads);
console.log(game.sportDrive?.snapshot.travel); // metres, FL FR RL RR
```

Run `npx vitest run tests/curbsideDrive.test.ts` for the budget, handling, geometry isolation and repair checks. The existing `scripts/curbside-phone.mjs --webgl` benchmark uses a built demo to compare the complete full and balanced weather presets, including the pixel cap.
