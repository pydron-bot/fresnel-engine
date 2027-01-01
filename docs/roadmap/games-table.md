# What to bring into the four games

Start with one change per game that can be felt in ordinary play. Each link opens three ranked trials, followed by a table of 120 capabilities with the current use, what the player would notice, costs on Phone and High and work for a first trial.

| Release to consider | Game and full table | First choice | Second | Third |
|---|---|---|---|---|
| 118 | [Curbside](games-curbside.md) | A bystander reacts to a dropped parcel | Better steps when turning | Scrapes that tell wood from steel |
| 119 | [TETHER](games-tether.md) | Hear the objective in a firefight | Tell shield and armour hits apart | Join a private match by invitation |
| 119 | [Storm Rescue](games-storm-rescue.md) | Read a gust across spray, birds and trees | Rain in the searchlight | A line that tightens on pickup |
| 120 | [Night Drive](games-night-drive.md) | See rain in the beams | See approaching traffic in a mirror | One occupied stop |

**Share the first rain experiment.** Start with the boat’s searchlight, then use the same falloff in the car beams. Compare at the same distance with the existing particle counts. The go or stop decision is whether the player sees the person or road sooner without losing a clear view. A common lighting change needs two separate gameplay checks.

## Reading the tables

- **Live** means the game calls the feature or its engine path. **Part** means a related subsystem, an optional mode, or a tier restriction. **Own** means a separate solution already handles a similar job. **Open** means the review found no active integration. For example, Night Drive uses a dedicated renderer, so adding the pipeline’s recording button would require wiring. Its exit lighting already uses live light.
- Feature links lead to a lab, guide or implementation. Linked status labels point to a game file to inspect. Studio integration means support in the authoring or export route. A project that can target a game does not establish that the shipped campaign was built in Studio.
- **Phone and High** are planning estimates for one bounded use on that tier. Low means reuse an existing pass, a small lookup or a short event. Mid means a budgeted pool, field, texture or group of agents. High means a substantial pass, additional view, simulation or working set. Off is a recommended fallback or a path that is disabled. None means no runtime cost. Counts describe configuration limits. They do not measure frame time. A game with an open feature pays no current cost for it.
- **Work** covers a first trial. Small means tuning or wiring in one place. Medium needs an asset or an interface between systems. Large touches simulation, data, rendering architecture or networking. For a live feature it estimates the proposed extension or a comparable integration. Reuse the existing feature when that is cheaper.
- **Evidence boundary.** Source review on 31 December 2026. No physical phone timings were collected for these tables. Use [support and device checks](support.md) and the [existing measurements](engine-train-gpu-3.md) as starting points. A lab measurement cannot predict the total cost of adding that feature to a full game.

## Scope and release status

The baseline is [main at rc.114](https://github.com/pydron-bot/fresnel-engine/tree/6360a9ea6), including [112 and 113](../../CHANGELOG.md), and the [proposed work through 117](https://github.com/pydron-bot/fresnel-engine/blob/6360a9ea6/docs/roadmap/requested-features.md). At review time 115 to 117 had no release branch to inspect. Their entries describe plans. Recheck them when those branches land.

- **112** brought logic, animation graphs, screens, languages, faces, model packing, motion matching, recordings, road streaming and detail by speed. The tables separate recording frame time from rewinding game state and racing a ghost.
- **113** brought the sound experiments, street decisions, building ages, layered materials, room pairing and whole-game projects. See the [Studio integration checks](studio-train-4.md). A sound desk in a tunnel is only part of the possible sound work.
- **114** covers travel and return after a page loss. The [memory checks](https://github.com/pydron-bot/fresnel-engine/blob/c5889687d/docs/roadmap/memory-check.md) cover one town at a time, ordinary navigation and two consecutive page losses. **115** is the proposed review of r188, asset sizes, comparison pages, memory and seven existing rendering tools. Those tools can already appear in a game even if a new feature page is pending.
- **116** covers the proposed heat, lit precipitation, drying and HDR trials. **117** covers the proposed body, clothing, hair, skin and combined character set. Keep a cheaper distance representation and test one speaker before attempting a crowd.
- The inventory groups related APIs into player-facing capabilities. It covers the [feature catalogue](../../examples/features/catalog.ts), including Roadmap Lab and Furnishings in the comparison work, plus the tools and trials above. Experimental mesh clustering and ray tracing remain trials. Their presence in source is not a recommendation to enable them.

## How to decide

Use a fixed seed, route, camera, weather and input trace. Save a before and after view or a level-matched audio pair. Capture cold start, peak memory, p95 frame time and stalls, including the last five minutes of a 15-minute run. Exercise Phone on a real device, High on a laptop and both supported renderers. Keep the old setting available until the new one passes the same gameplay, save, visual and performance checks. A clearer effect that delays a tap, hides an objective or forces a reload goes back for revision.
