# How Curbside runs a town

[Open Curbside](../../examples/curbside-city/index.html)

A town is data. A session is everything running in it right now. The distinction matters when a change looks right in the map editor and disappears on the drive to another town.

## One page, several sessions

[The page](../../examples/curbside-city/main.ts) reads the starting map and manages map changes. The renderer and resources that the towns share can survive a crossing. On the road the game can prepare the next town ahead of time. A device with less room may have to let the previous one go first. A new model that fits one town can still make a crossing expensive.

[The session](../../examples/curbside-city/game.ts) starts in `bootCurbside`. It assembles roads, buildings, traffic, player, effects, HUD and controls. Its host can switch maps. Things that live as long as a session belong to that session, including any listeners and timers. A stale listener can make a single press act twice after a trip.

## A drive through the code

| What you notice | Where it comes from |
| --- | --- |
| The first corner and the shops on it | [A map and the place that selects it](../curbside-places.md) |
| A parked compact | A placement in the town plus a key into the [fleet](curbside-car.md) |
| How the compact turns | Its handling values and the driving controls. A new mesh alone leaves both alone |
| A parcel run or a race | [Activities and their fields](jobs-and-races.md) |
| A mission with a camera cut | [Director](../roadmap/director.md) |
| A pickup and the count in the HUD | The session and [the weapon inventory](curbside-slot.md) |
| A road into the next town | [The route and handoff](../roadmap/curbside-travel.md) |

## Which copy did you change?

[Studio’s town editor](make-a-town.md) can launch a draft or a file. An entry in the game's menu requires [a separate integration step](change-a-town.md). The City and Palmera have start logic in code. Changing a marker alone can leave their starting car where it was.

The game's own road editor is useful for a local experiment. Its working map can include the connections to other towns and omit plants added elsewhere. Keep it out of the shipped map files.
