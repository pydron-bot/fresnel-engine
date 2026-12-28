# Buildings seen from the pavement

Run `node scripts/studio-building-views.mjs /tmp/views` on release 94 with this script, then on the finished branch. It uses Studio’s actual model and plot in software WebGL 2, in daylight at 960 × 600. Eye height is 1.65 m. The driver sits 1.18 m above the road. The overhead view shows the roof. All comparisons use the same seeds, finishes, camera poses and field of view.

## Five things that gave the models away

1. The wall bases seem to float. The preview ground sits 20 cm below the floor. Edges meet like cut paper.
2. Across a whole block the panes repeat the same dark fill. The tower is almost black. The portable mesh keeps a tint intended for the live district reflection shader.
3. Looking through a shop door reveals the far wall. The entrance to the flats is hard to find. Loading bays read as stripes and boxes.
4. From above, the shops have three blank fields, the flats have two loose cubes, the tower plant has no visible connections and the sawtooth roof has no seams.
5. Every square metre looks the same age. Rain and dust leave little trace, even below sills and at the foot of the wall.
