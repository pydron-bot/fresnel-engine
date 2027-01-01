# Remaking our models with Bloodlathe

The owner's wish of January 1, 2027, after seeing a dock worker, a dog and a cannon in Port Sterling: remake as much as we can this way.

![The dock worker, his dog and the cannon on the quay in Port Sterling](../proof/visitors/port-sterling.jpg)

[Bloodlathe](https://github.com/Sstobo/bloodlathe) (MIT) turns drawings from eight sides into a painted model with bones and moves, without a graphics card, in three to five minutes. Things without bones are measured from four drawn views and built in a second.

## What suits it, and what doesn't

| | Today | With this method |
|---|---|---|
| People: player, passers-by, officers, rivals, dock hands | Simple bodies, flat faces | **First.** The largest gain by far |
| Animals: dogs, cats, deer, bears, sharks, whales | Simple | **First**, each with its own walk |
| Harbor, park and street pieces, boats, crates | Good shapes, plain surfaces | **Second** |
| TETHER's robots, weapons and props | Good shapes, plain surfaces | **Second**, robots with bones |
| Cars and trucks | Doors, wheels and glass that move and reflect | **A trial later.** A turned thing is stiff; wheels and doors would have to be separate |
| Houses, trees, ground, water | Made from rules | No. Our generators do it better |
| Mơ | Drawn style of its own | No |

## What has to be true before a batch goes in

1. **The owner has seen the drawings, and then the models in the game's light.** Nothing replaces a model without that.
2. **Our own moves work on the new bones.** Getting into a car, steering, falling and swimming are ours and have to be carried over. This is the largest piece of work.
3. **The phone holds.** Three stages each: 29,000 triangles for the nearest one or two on a strong computer, 6,000 on the phone and in the middle distance, flat cards far away. Not more memory than the people of today plus 60 MB on the phone.
4. **The phone's shader book is made again,** once for all of it and not with every batch, because each change means one slow first start.
5. Shoulders and crown are painted after the build (`scripts/lathe/top.py`), pictures packed (`scripts/lathe/pack.py`).

## What we mend in Bloodlathe

The owner's word of January 1, 2027: fix its weak spots. Its license allows it. We keep to one version (`d4133ac`), and what we add stands beside it in `scripts/lathe/`, so a newer version can be tried without losing anything.

| Weak spot | Answer | State |
|---|---|---|
| A bad drawing is noticed only on the finished model | `drawings.py` measures the eight sides in a second: mirrored fronts and backs, level rims, missing parts, mouth and eyes | **Done.** Of the sheets of January 1 it passes the three that came out well and stops the tilted cap, the whale's tail and the wrong mouth |
| No drawing shows the top | A ninth drawing from straight above, laid on by `above.py` | **Done:** tried with the worker's and the dog's own drawing. `top.py` goes first for people |
| Large files | `pack.py`: 6.6 MB to about 2.4 MB | **Done** |
| Dark lines along the seams | `pack.py` fills the gaps between the texture's patches, files get a fifth smaller too | **Done** |
| Things are one stiff piece | Hinges, wheels and sliders in `prop.json`, each part its own node, and short moves for them | Graphics card agent, job 401 |
| Faces don't move | Bones for jaw, lids, brows and the corners of the mouth, and the inside of a mouth. Bones and not blend shapes, so that the model keeps the same vertex data and a phone needs no new shaders | **Done: `face.py`** |
| Clothes are part of the skin | One body, cut at neck, wrists, belt and ankles into head, hands, top, trousers and shoes, which fit together from figure to figure | Drawings: Studio agent, job 403. Cutting: graphics card agent, job 404 |

### Seven more, asked for on January 1, 2027

| | What | How | Done when | Who |
| --- | --- | --- | --- | --- |
| 1 | **Self-check** | `check.py` photographs the finished model from the eight sides of the drawings, lays both over each other and marks what differs: paint, outline, rough skin. Ends with 1 if something is wrong | It finds, unasked, the doubled brows of the crane operator, the fisherman's crown and his short sleeves, and stays quiet at the dock worker's good places | Engine |
| 2 | **Views that agree** | `match.py` paints the model again from its drawings. Where two drawings overlap, both are bent toward each other until brows, hairline and ears lie on one another, and each spot then belongs to one | No doubled brow and no ghost of a hairline on all six people | Engine |
| 3 | **Real hair** | `hair.py` grows narrow strips on the carved shell, along the direction the drawing shows, in the drawing's colors: soft edge at the forehead and neck, loose ends, beards. Strips hang on one to three small bones, so that long hair swings | Crane operator, fisherman and courier beside their drawing, at most 6,000 triangles more near by, none far away | Graphics card agent, job 417 |
| 4 | **More bodies from one** | `bodies.py` makes one person taller, heavier, slimmer, broader or older, bones and moves along with it, as files of their own | Six clearly different people from one carving, soles on the ground and no stretched faces | Graphics card agent, job 418 |
| 5 | **Thin, hollow, see-through** | `parts.py`: tubes, bands, turned shapes, hollow insides and glass from a few lines in `prop.json`, painted from the drawing | Glasses, mug, lantern and a bottle without handwork | Graphics card agent, job 419, out of 414 |
| 6 | **Faces for animals** | `animal-face.py`: lids, ears, jaw and nose get small bones, with the moves blink, listen, pant, yawn, sniff and growl | Dog and cat, both from the same script | Studio agent, job 420 |
| 7 | **One command** | `make.py NAME` runs every step in the right order, stops at the first mistake, skips no step silently, and ends with the self-check and a proof sheet | A person from drawings to a file for the game in one line | Engine |

## Batches

| | What | Where |
|---|---|---|
| 1 | Port Sterling: a woman who runs a crane, an old fisherman, a courier, a police officer, a harbor cat | Passers-by near the player |
| 2 | The player, as man and as woman, with every move | Curbside |
| 3 | The rivals and the officers | Curbside |
| 4 | Animals of every town; whale and shark for the open water | Curbside, Storm Rescue |
| 5 | Harbor, street and park pieces, boats | Curbside, Storm Rescue |
| 6 | Robots and weapons | TETHER |
| 7 | A car in separate parts, as a trial | Curbside |
