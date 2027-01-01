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
2. **Hands.** Done. Each hand has five small bones, two for the index finger, two for the other fingers together and one for the thumb, with the poses open, relaxed, fist, hold, pinch and point. A thing says which pose it wants and how thick its handle is.
3. **Taking and giving.** Pick up from the ground or a table, put down, carry in two hands, pass on, drop when falling. The arm reaches by the engine's existing arm solver, and the walk keeps its legs.
4. **Clothes.** The owner's idea: model people as mannequins and dress them. See below.

## Mannequins and clothes

- **Who:** the players and the people in the street, who should look different from one another or change clothes. Characters with one look, like the old fisherman, stay carved in their clothes: folds drawn on the very person look best, and cost one draw.
- **The mannequin is skin everywhere:** face, neck, shoulders, arms, back, belly, thighs, legs and bare feet with toes, so that shorts, a crop top, an open back, swimwear or sandals simply work. Only a small plain cover stays, smooth and without detail below: briefs, and for women a strapless band. It is part of the body, never taken off, smaller than any garment, and can take the color of what is worn over it, so that nobody sees it at a low waist or a wide neck. Adults only: children are always modeled in their clothes.
- A few builds are enough: two women and two men, slim and broad, each with heads to choose from. The skin is marked in a mask of its own, so that one body can have many skin tones, the same on the face and the legs.
- **The body file stays whole.** Each garment brings a list of the parts of the body it hides. Long trousers hide the legs, shorts only the upper part, and taking them off shows everything again.
- **The garment is carved too.** The same person is drawn twice, in the same pose and at the same size: as a mannequin and dressed. Where the dressed shape lies outside the plain one, there is the garment. It becomes a shell of its own, with its own picture, and takes its weights from the body below it.
- **On another build** each point of the garment keeps its distance to the skin below it, so a shirt cut for one person fits the next.
- **Loose parts** such as an open coat or a skirt hang on the engine's cloth later.
- **First trial:** the crane operator and her overalls. She exists dressed, and is drawn once more as a mannequin. Then a pair of shorts and a T-shirt on the same body. Beside each other: carved whole, and mannequin with overalls. If the second looks as good in the walk, the run and while sitting, the players are made this way.

## In Studio

A **Dress** panel: drop a thing on a person, it jumps to its place, and can be moved, turned and resized. Poses of the hands to choose from. Saved with the project and carried along into the published game.

## Who does what

| Part | Who |
| --- | --- |
| Places, hands, `dress()`, taking and giving, a dressing room page | engine (this branch) |
| Drawings of the first eight things: hard hat, knit cap, glasses, backpack, lantern, coffee mug, tool box, umbrella | Studio agent, job 413 |
| The crane operator as a mannequin with skin | Studio agent, job 413 A |
| The eight things in 3D, and her overalls as a garment | graphics card agent, jobs 414 and 415 |
| The Dress panel in Studio | Studio agent, job 416, once `dress()` is in |

## Done when

- The same hat sits right on all carved people and on Curbside's own, with no hair through it.
- The overalls fit two different builds, and no skin shows through them in the walk, the run and while sitting.
- In shorts and a T-shirt there is skin wherever the cloth ends, with no edge, gap or change of color at the hem, the neck and the wrists.
- Somebody picks up a mug, walks with it, puts it down, and the fingers close round the handle each time.
- Nothing floats or cuts through a hand in the walk, the run and while sitting, measured and looked at from the front, the side and behind.
- No new shaders in a game that doesn't use it.
