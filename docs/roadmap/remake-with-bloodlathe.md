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
