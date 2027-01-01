# Vehicles, roles and music in TETHER

[Open TETHER](../../examples/tethered/index.html)

An arena describes where play happens. The code decides how a vehicle moves, who brings a gadget and when the score changes. The three use different clocks.

## A vehicle on the map

[Vehicle tuning](../../examples/tethered/src/sim/vehicles.ts) groups the bike, APC, Hammer, tank and Kestrel by their internal keys. Seat count, muzzle position and hull tests all use the simulation vehicle. A wider mesh alone leaves the old hit area in place. A wider hull can block a lane. `client/vehiclefx.ts` handles the visible effects.

## The player who gets in

[Role definitions](../../examples/tethered/src/sim/roles.ts) connect a role to starting equipment, a throwable and an ability. Assault carries a Scatter Cannon and Pulse Carbine and can raise Bulwark. An Engineer can deploy a Sentry. A second loadout can change which firing rule runs. Support with loadout 1 and the carbine uses Duplex.

The role key is useful in an address. The numeric role and weapon slots are used by the simulation. Reordering those slots can give an existing choice a different meaning. Equipment, cooldowns and the description a player sees must agree.

## The score under the action

[The four scores](../../examples/tethered/src/client/music.ts) are procedural arrangements. Orbital is the title music, Patrol the day score, Nightfall the night score and Breach the tension score. The map’s `darkScore` flag can request the dark arrangement. It does not depend on sampling the brightness of a frame.

[The audio client](../../examples/tethered/src/client/audio.ts) reports combat to the music director. Sustained tension can send another report every half second. When simulation time goes back at a new match the music clears its combat history. That keeps the last fight from following you into the next game.

The [Balance Lab](tether-tuning.md) can vary numeric settings under `vehicles` and `roles`. It cannot tell you how loud an engine sounds against a score. The game plays these arrangements from code. Studio’s music files have no live connection to this match.
