# Curbside 0.75.1 · After Hours

[Start a contract](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1) · [Standard driving](https://deeek.org/fresnel-engine/curbside-city/index.html) · [Installable edition](https://deeek.org/fresnel-engine/curbside/index.html)

## Night series

Select **After Hours** from The City or follow the contract link. Choose **Drive** to line up on the boulevard. Follow the arrow, minimap and cyan arches. The camera button still cycles through overhead, chase and first person. Auto hands control back to the demo and ends the run. A map crossing ends the night series.

| Contract | Goal | Limit | Gold time | First payout |
|---|---|---:|---:|---:|
| Signal Run | Hit five transmitter gates | 105 s | 49 s | $650 |
| Flash Point | Six gates. Pass the three pink speed cameras at 50 km/h or faster | 145 s | 69 s | $1,050 |
| Last Transmission | Cross seven gates with at least half the seal left. Repairs do not restore the seal | 180 s | 91 s | $1,800 |

Complete each contract to unlock the next. Earn a star for finishing, one for matching or beating gold and one for taking at most 10% damage. Each extra star pays $150. Replays pay a quarter of the base plus star bonuses. A cyan ghost follows your fastest recorded drive. It fades near your car and skips discontinuities. The ghost has no collision or AI.

Progress and best runs live on the current device. The standalone edition separates its saves by installation directory. Use the campaign backup in **My Maps** to transfer a profile. Custom test drives have their own storage. With storage blocked the run record lasts for this session.

## Simulation and rendering

[NightCircuit](../../examples/curbside-city/nightCircuit.ts) runs at the existing fixed update. Time is in seconds, speed in metres per second, health a fraction and heading in radians. A gate covers a 10 m radius. Clock, route and heat are independent of the camera. The player still shares the city with live traffic, police and pedestrians.

```ts
import { NightCircuit } from '../../examples/curbside-city/nightCircuit';
const run = new NightCircuit({ getItem: () => null, setItem: () => {} });
run.start(0, 1, 'sports');
const gate = run.step(1 / 60, 0, -128, 14, 1, 'sports', true, false, Math.PI);
console.log(gate, run.target); // gate, [128, -128]
```

On High and Ultra one eligible car or melee impact can occupy an active slot with a DMS body. The articulated rig drives the crowd skeleton until it settles or the existing animation takes over. The character retains the crowd's original gameplay timer. The player has priority. Phones retain the capped active and simple ragdoll pool. The DMS adapter corrects pelvis penetration against the street collision world. Individual limb contact with arbitrary scene geometry remains limited.

Read about [phone weather and sport handling](curbside-drive.md), [lighting and paint](curbside-afterhours.md) and [standalone setup](curbside-standalone.md).

## Run the checks

```sh
npm run build:demo
npm run test:curbside:water
npm run test:curbside:water -- --standalone --webgl
npm run build:curbside
npm run test:curbside:offline
npm run test:curbside:night
npm test -- tests/nightCircuit.test.ts tests/curbsideWorkshop.test.ts tests/curbsideDrive.test.ts tests/curbsideAfterHours.test.ts
```

The water test moves the player offshore, applies lethal damage and waits for the hospital timer. It checks both the physical position and the visible character offset, walks a metre and returns from the sea without dying. The contract test drives the first stretch before injecting gate positions into the simulation. It checks the results panel, unlock, reload and free drive. Unit tests verify every gate against the shipped road graph and exercise failures, guardrails on imported replays, the speed requirement, replay rewards and the articulated crowd path. Use an actual phone to check sustained frame rate, heat, input comfort and home-screen installation.
