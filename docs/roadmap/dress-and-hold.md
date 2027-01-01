# Dressing people and putting things in their hands

Asked for by the owner on January 1, 2027: models should wear things, hold things, and hand them around.

It works for everybody on the engine's 18 bones (`src/assets/humanoid/rig.ts`): the people of Curbside, and the carved people since `scripts/lathe/ours.py`.

## The idea

A **person** has places. A **thing** says which place it belongs to. One call puts the two together, and the thing then fits without hand work, because both were measured.

| Place | Hangs on | For |
| --- | --- | --- |
| `crown` | head | hats, helmets, headphones |
| `eyes` | head | glasses, masks |
| `neck` | neck | scarf, badge on a cord |
| `back` | chest | backpack, air tank |
| `hipL`, `hipR`, `belt` | hips | tool, radio, holster |
| `handL`, `handR` | hands | whatever is held |
| `both` | both hands | box, broom, steering wheel |

The places are measured once on the skin of each person: width and height of the skull, depth of the chest, girth of the hips.

## Four parts

1. **Places and things.** `dress(person, thing)` and `undress()`. Hard things hang on one bone and cost one draw. A hat is as wide as the head it sits on, and hair under it gives way, so that nothing pokes through.
2. **Hands.** Carved people have closed fists today. Each hand gets three small bones, for the fingers in two halves and for the thumb, with the poses open, relaxed, fist, hold, pinch and point. A thing says which pose it wants and how thick its handle is.
3. **Taking and giving.** Pick up from the ground or a table, put down, carry in two hands, pass on, drop when falling. The arm reaches by the engine's existing arm solver, and the walk keeps its legs.
4. **Clothes.** A vest, a coat or an apron is a second skin: it takes its weights from the body below it, and the body is left out where nobody can see it. Open coats and skirts can hang loose later, with the engine's cloth.

## In Studio

A **Dress** panel: drop a thing on a person, it jumps to its place, and can be moved, turned and resized. Poses of the hands to choose from. Saved with the project and carried along into the published game.

## Who does what

| Part | Who |
| --- | --- |
| Places, hands, `dress()`, taking and giving, a dressing room page | engine (this branch) |
| Drawings of the first eight things: hard hat, knit cap, glasses, backpack, lantern, coffee mug, tool box, umbrella | Studio agent, job 413 |
| The eight things in 3D, then vest and coat as a second skin | graphics card agent, jobs 414 and 415 |
| The Dress panel in Studio | Studio agent, job 416, once `dress()` is in |

## Done when

- The same hat sits right on all carved people and on Curbside's own, with no hair through it.
- Somebody picks up a mug, walks with it, puts it down, and the fingers close round the handle each time.
- Nothing floats or cuts through a hand in the walk, the run and while sitting, measured and looked at from the front, the side and behind.
- No new shaders in a game that doesn't use it.
