# Buildings seen from the pavement

Run `node scripts/studio-building-views.mjs /tmp/views` on release 94 with this script, then on the finished branch. It uses Studio’s actual model and plot in software WebGL 2, in daylight at 960 × 600. Eye height is 1.65 m. The driver sits 1.18 m above the road. The overhead view shows the roof. All comparisons use the same seeds, finishes, camera poses and field of view.

## Five things that gave the models away

1. The wall bases seem to float. The preview ground sits 20 cm below the floor. Edges meet like cut paper.
2. Across a whole block the panes repeat the same dark fill. The tower is almost black. The portable mesh keeps a tint intended for the live district reflection shader.
3. Looking through a shop door reveals the far wall. The entrance to the flats is hard to find. Loading bays read as stripes and boxes.
4. From above, the shops have three blank fields, the flats have two loose cubes, the tower plant has no visible connections and the sawtooth roof has no seams.
5. Every square metre looks the same age. Rain and dust leave little trace, even below sills and at the foot of the wall.

## Try the designer

Open **Buildings** from the Studio asset shelf. Pick **Corner shop**, **Apartments**, **Glass tower** or **Factory**. Below the name, switch **View** between **Street · eye height**, **From a car**, **Above the roof** and **Whole building**. Drag to orbit. Use Whole building for the sizing handles. The other views hide them so the façade stays visible. Change **Wear** to see the difference around sills and the foot of the wall. Lock a control before rolling a new variation to keep its value.

## What changed

- A plinth, a turning edge and a narrow cap meet the ground. The paved preview now sits 12 mm below the floor.
- Frames sit in the existing 15 cm window recesses. Neighbouring panes carry one sky over the tower. Blinds, reflections, balcony boxes and warm interiors vary with the seed.
- Doorways have a threshold, a recessed inner door, a handle and a lit transom. Shelves sit behind the awnings. Warehouse doors have a visible bay number, lamp and rub strips.
- Seamed roofs have capped edges. Ducts run to the plant. The warehouse ridges have metal flashing. The roof and street-facing wall receive shadows projected from the model at generation time.
- Wear adds streaks under the windows and dirt at the base. Brick courses, shutter slats and corrugated metal break up the larger areas.

## Comparisons

### Shops

| View | Release 94 | Updated |
|---|---|---|
| Street | ![Shops before from street](buildings-3/before/shop-eye.jpg) | ![Shops after from street](buildings-3/after/shop-eye.jpg) |
| Car | ![Shops before from car](buildings-3/before/shop-car.jpg) | ![Shops after from car](buildings-3/after/shop-car.jpg) |
| Roof | ![Shops before from roof](buildings-3/before/shop-roof.jpg) | ![Shops after from roof](buildings-3/after/shop-roof.jpg) |

### Flats

| View | Release 94 | Updated |
|---|---|---|
| Street | ![Flats before from street](buildings-3/before/apartments-eye.jpg) | ![Flats after from street](buildings-3/after/apartments-eye.jpg) |
| Car | ![Flats before from car](buildings-3/before/apartments-car.jpg) | ![Flats after from car](buildings-3/after/apartments-car.jpg) |
| Roof | ![Flats before from roof](buildings-3/before/apartments-roof.jpg) | ![Flats after from roof](buildings-3/after/apartments-roof.jpg) |

### Glass tower

| View | Release 94 | Updated |
|---|---|---|
| Street | ![Glass tower before from street](buildings-3/before/tower-eye.jpg) | ![Glass tower after from street](buildings-3/after/tower-eye.jpg) |
| Car | ![Glass tower before from car](buildings-3/before/tower-car.jpg) | ![Glass tower after from car](buildings-3/after/tower-car.jpg) |
| Roof | ![Glass tower before from roof](buildings-3/before/tower-roof.jpg) | ![Glass tower after from roof](buildings-3/after/tower-roof.jpg) |

### Warehouse

| View | Release 94 | Updated |
|---|---|---|
| Street | ![Warehouse before from street](buildings-3/before/factory-eye.jpg) | ![Warehouse after from street](buildings-3/after/factory-eye.jpg) |
| Car | ![Warehouse before from car](buildings-3/before/factory-car.jpg) | ![Warehouse after from car](buildings-3/after/factory-car.jpg) |
| Roof | ![Warehouse before from roof](buildings-3/before/factory-roof.jpg) | ![Warehouse after from roof](buildings-3/after/factory-roof.jpg) |

## Cost and scope

| Default model | Before triangles | After triangles | Saved GLB |
|---|---:|---:|---:|
| Corner shop | 468 | 1,608 | 564,464 B |
| Apartments | 4,056 | 9,180 | 1,387,216 B |
| Glass tower | 4,024 | 6,304 | 1,159,048 B |
| Factory | 2,188 | 4,108 | 824,232 B |

Each model still has one mesh, one material and a single 1536 × 922 texture. The four new opaque textures use JPEG in the GLB. The recipe stays editable. The old PNG path remains available for the other styles. The pictured shops vary in planting and triangle count. The designer adds complete groups only while they fit the existing 15,000-triangle near limit.

These are portable Studio models. They keep a fixed daylight look when viewed from different directions. The doors are decorative and the windows have no walkable rooms. Existing saved GLBs keep their original mesh until edited and saved again. The district renderer, collisions and game assets have not changed. The triangle counts and software-rendered views do not measure phone frame times.

Run `npm test -- tests/studioBuildingDetail.test.ts tests/studioBuildings.test.ts tests/street.test.ts` for the design bounds and existing recipes. Run `node scripts/studio-buildings-smoke.mjs` to exercise the editor. The view script also reloads each GLB through Three, checks the single textured mesh and reads the editable recipe.
