# Address options by page

Options after `?` belong to the page you open. Use `&` between options. Presence switches such as `watch` still count when written as `watch=0`. Remove the switch to turn it off.

## Rendering

Pages using [the pipeline helpers](../../src/webgpu/game/gamePipeline.ts) read `backend=webgl` to request WebGL 2. Other values leave backend selection automatic. A request for `backend=webgpu` is no guarantee that the frame uses WebGPU.

`tier` takes priority over `preset`. The [quality choices](quality.md) are `phone`, `low`, `medium`, `high` and `ultra`. An unrecognized tier returns to device selection. The helper chooses Phone for phones, Medium for an iPad and High otherwise. A tier simulates settings only.

## Reopen a particular example

| Page | Address option | Result |
| --- | --- | --- |
| [Classic Studio](../../examples/studio/index.html?sample=signals) | `sample=signals` | Striped door and shader graph |
| [Worlds](../../examples/studio/world.html?world=sample) | `world=sample` | Trail valley in this browser |
| [Worlds](../../examples/studio/world.html?world=models) | `world=models` | Windmill ridge with embedded models |
| [Curbside](../../examples/curbside-city/index.html?map=city) | `map=city` | Start with the City session |
| [TETHER](../../examples/tethered/index.html?watch&map=rift) | `watch&map=rift` | Watch a match on Rift Crossing |
| [TETHER](../../examples/tethered/index.html?drill=course) | `drill=course` | Start the movement course |

Classic Studio and Worlds accept the short `webgl` switch. On TETHER the watch choice wins over a course in [the starting mode resolver](../../examples/tethered/src/sim/match.ts).

An address does not carry a saved draft, an imported world or the contents of a local game. Send the exported file with instructions for opening it. Keep `reset` off a shared Worlds link because it can regenerate a sample.
