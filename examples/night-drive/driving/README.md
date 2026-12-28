# driving/: how the night drive drives

`index.ts` (`NightDriving`) is what the page uses; `driver.ts` holds the drive without a picture or a page, `controls.ts` the hands and feet, `specs.ts` the four vehicles, `rig.ts` the moving parts of their models. The physics is the engine's own: `src/physics/roadVehicle.ts` (`RoadVehicle`, in `fresnel-engine/vehicles`).

| | keyboard | gamepad | touch |
|---|---|---|---|
| gas, brake | W S or up and down | right and left trigger | pedals, harder toward the top |
| steer | A D or left and right | left stick | slide the thumb on the left half |
| reverse | stop, let go, brake again | the same | the same |
| cruise on and off, 1 mph more or less | C, + and - | A, up and down | Cruise |
| lane help | L | B | Lane |
| indicators | comma and period | shoulder buttons | arrows |

T hands the wheel back to the self-drive; any pedal or a turn of the wheel takes it. With lane help on, an indicator also makes the change of lane. A real steering wheel is taken at its word, without help; if its pedals are on other axes than 0 (wheel), 2 (gas), 5 (brake), say so: `?wheel=0,1,2`. `?touch=1` shows the touch controls on a desktop.

`tests/nightDriving.test.ts` holds the vehicles to the numbers of their kind:

| | 0 to 60 | 70 to 0, dry | wet | top | up 4 percent |
|---|---|---|---|---|---|
| sedan | 8.7 s | 190 ft | 269 ft | 128 mph | 128 mph |
| pickup | 5.8 s | 212 ft | 299 ft | 106 mph | 105 mph |
| semi, 80,000 lb | 66 s | 298 ft | 396 ft | 69 mph | 38 mph |
| motorcycle | 4.2 s | 172 ft | 242 ft | 137 mph | 130 mph |
