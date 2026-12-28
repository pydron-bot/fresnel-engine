# Make a TETHER arena

You draw Twin Decks, a small arena with a wall in the middle and two raised decks on each side. The designer finds a mistake in it, bots play it, and then you do.

Use a computer with a mouse. On a phone, only **Arena tools** in [the designer](../../examples/tethered/editor.html) works well: vehicles, gates, relays, look and weapons.

## Draw it

Open [Studio home](../../examples/studio/home.html) and choose **New arena**. You get a floor of 80 × 52 m, a wall round it, one spawn on each side and a lamp.

**Mirror x** and **Mirror z** are on, so you draw one quarter, the one at the bottom right. The designer makes the other three, and swaps the teams on the far side. The corner below the plan shows where the pointer is, in meters: `x` goes to the right, `z` goes down.

1. Press **B** for **Box**. Under **New box**, choose the kind **wall** and drag from −1, −6 to 1, 6. This wall crosses the middle, so it needs no copy.
2. Draw a **cover** from 9, 8 to 11, 14, a **crate** from 15, 3 to 19, 7, a **pillar** from 22, 6 to 24, 8, and a **deck** from 26, 14 to 36, 24. Each kind has a height of its own. A deck is 3 m high, too high to climb.
3. Press **S** for **Spawn** and click at 35, 4 and 35, 8. On the right side, a neutral spawn belongs to Company, the red team.
4. Press **P** for **Pickup**, and choose each kind under **New pickup**. Put **health** at 13, 11, **ammo** on the crate at 17, 5 and **armour** on the deck at 31, 19.
5. Press **J** for **Pad**, a jump pad, and click at 20, 19. It throws toward the middle. In **Inspector**, change the first number of **launch** from −7 to 8. Now it throws a player onto the deck.

Things stand on whatever is under them, so the armour is at a height of 3 m by itself. Ctrl+Z takes back a step.

## Let the designer check it

Open the tab **Validate** and press the button of the same name. It finds a real mistake:

```text
ammo pickup (17.0, 2.2, 5.0) is unreachable
(not on the nav graph)
```

The crate is 2.2 m high, more than a player can jump, and no pad leads there. Click the line: the plan goes to the ammo and selects it. Press Delete, then **F** to see the whole arena again. Press **P** and put the ammo on the floor at 6, 16. Open **Validate** again: no problems are left.

An **error** is something that does not work. A **warning** or a note may be what you want. The check knows only the paths of bots. So it also calls a pickup on a small, low box unreachable, though a player could jump up there.

## Let bots play it

Open **Test** and choose **Run bot match**. It plays 60 s of a match without drawing it, in about a second. You get the score, how often each pad and pickup was used, and colored spots where players fell.

![Twin Decks from above in the designer. Colored spots mark where bots fell in a test match](../../examples/docs/pictures/arena-designer.jpg)

Look for a pickup nobody took, and for one side that wins every time. The report calls the teams by their names in the game: Union is **Local 9**, Company is **Cassius Ore**. One match says little: change **Seed** for another.

## Play it, keep it, share it

1. Choose **Save** and type the name, `Twin Decks`. The arena stays in this browser, and is now in the game's own list of arenas there.
2. Choose **▶ Play**. The game opens in a new tab with your arena: choose **Deploy**. **Watch bots** opens it too, and you look on.
3. Choose **Export JSON**. The browser saves `twin-decks.json`. The finished one is `tests/fixtures/twin-decks.json` in the repository. A friend opens [Studio home](../../examples/studio/home.html), chooses **Import a map** and then **Play**.

![Twin Decks in the game](../../examples/docs/pictures/arena-play.jpg)

This way you play against bots. To play with a friend, see [a private room](#play-it-with-a-friend).

## Change its look and its weapons

Choose **Arena tools** in the top bar. The panel works by touch too, and shares **Undo** with the rest of the designer.

- **Look** turns the day into night, changes the surfaces of the walls and floor, and sets the music and how far a shot rings. **Lane markings** paint signs at each breakable gate that stands on the line of a relay.
- **Weapons** changes the first fire of each weapon, in this arena only. Set the damage of the Pulse Carbine to 31, then choose a distance and **Try it**: the game fires at a target for four seconds and shows every shot and hit.

**Save** and **Export** keep both with the arena. They hold in matches on your device and in a private room.

## Hills, vehicles, shutters and relays

Hills are in the tab **Map**. They land in the middle of what the plan shows, so first drag the plan with the right mouse button until the place is in the middle. Look at the result in the 3D preview.

- **Hills:** choose **Enable Terrain Grid**. Then **Raise plan centre +2m**, **Lower −2m** and **Flatten 0m** shape a round piece about 40 m wide. Do this before you draw: a hill raised later buries the boxes and spawns. Ignore the many warnings **Validate** now gives about ground outside the wall.
- **Vehicle pads, gates and relays:** open **Arena tools**, choose **+ Pad**, **+ Gate** or **+ Relay** and tap the plan. **Move**, **Turn** and **Size** change the one you picked. A pad can turn, and a gate can turn by 90° and change its size. They are not mirrored, so add one for each side.
- A gate stands until somebody breaks it. In an Attack/Defend arena it is a shield that opens with a stage.
- One to three relays turn the arena into Relay Control. Each is held from 7 m around.

## Attack/Defend

One team attacks, the other defends. In each stage the attackers shoot down a **generator** or hack a **console**.

1. Switch **Mirror x** and **Mirror z** off. The copies become boxes you can edit.
2. Draw one **generator** or **console** box for each stage. The attackers come from the left, so the first stage is the box furthest to the left.
3. Open **Stages** and change **Mode** to **Attack / Defend**. Each box is now a stage, and every spawn belongs to all of them.
4. Press **E** for **Gate** and draw a shield across a way. It opens for the attackers at stage 2. **Inspector** changes the stage.

A stage you add later begins without spawns. Select a spawn and tick the stage in **Inspector**.

The game leaves relay points and shutters out of an Attack/Defend arena, though the designer still lists them.

## Play it with a friend

Two people can play in your arena in a private room. One of you runs the room, on a computer with [a copy of the repository](../start/get-the-engine.md#work-in-the-repository) and in the same network as the other.

1. Follow [Play a private two-pilot match](../roadmap/tether-standalone.md#t7--play-a-private-two-pilot-match), which has the commands and addresses for two devices. Start the room server with your file as well:

   ```sh
   node scripts/tether-room.mjs --arena twin-decks.json
   ```

2. On each device open `editor.html` at the address of that game. Choose **Arena tools**, **Import**, the same file, and **Save**.
3. Open the game there, choose the arena, and join the same room.

If the two files differ, even by a centimeter, the game says so and does not start.

## Put it in the game

An arena everyone gets, also in quick play, is a file in the repository. [Get a copy of it](../start/get-the-engine.md#work-in-the-repository) first.

1. Copy `twin-decks.json` to `examples/studio/arenas/maps/`. In the file, change the `id` from `custom:twin-decks` to `twin-decks`.
2. In `examples/studio/arenas/stock.ts`, add the line `import twinDecks from './maps/twin-decks.json' with { type: 'json' };`, and `'twin-decks': twinDecks` to `layouts`.

3. In `examples/tethered/src/sim/map.ts`, add `'twin-decks': { name: 'Twin Decks' }` to `MAP_META`. With relays or stages, `relay: true` or `assault: true` goes beside the name.
4. Run the arena tests. They go through every arena in the game.

   ```sh
   npx vitest run tests/tethered/
   npm run dev
   ```

5. One is red: `tests/tethered/navExact.test.ts` holds a fingerprint of every arena, and yours is new. It prints yours as `Received`. Add that to `GOLDEN` in the file, under `'twin-decks'`, and run the tests again.
6. Play it at `/tethered/index.html?map=twin-decks`, at the address `npm run dev` prints.

A room server must have the same arenas as the game, so update both together.

## Limits

| | At most |
| --- | --- |
| Boxes | 5,000 |
| Spawns, pickups, pads, lamps | 1,000 of each |
| Distance from the middle | 400 m |
| Relay points | 3 |
| Stages, shutters | 16 of each |
| Players in a team | 16 |

The file may hold this much. How large an arena a phone can run is not measured.
