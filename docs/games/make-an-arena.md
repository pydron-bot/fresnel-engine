# Make a TETHER arena

You draw Twin Decks, a small arena with a wall in the middle and two raised decks on each side. The designer finds a mistake in it, bots play it, and then you play it yourself.

[TETHER's map designer](../../examples/tethered/editor.html)

![Twin Decks from above in the designer. Colored spots mark where bots fell in a test match](../../examples/docs/pictures/arena-designer.jpg)

Use a computer with a mouse. The designer opens on a phone, but the plan is a narrow strip there, and most tools are made for a mouse and keys.

## Draw it

Open [Studio home](../../examples/studio/home.html) and choose **New arena**. You get a floor of 80 × 52 m with a wall round it, one spawn on each side and a lamp.

**Mirror x** and **Mirror z** are on, so you draw one quarter, the one at the bottom right. The designer makes the other three, and swaps the teams on the far side. Shaded things are its copies. The corner below the plan shows where the pointer is, in meters: `x` goes to the right, `z` goes down.

1. Press **B** for **Box**. Under **New box**, choose the kind **wall** and drag from −1, −6 to 1, 6. This wall crosses the middle, so it needs no copy.
2. Draw a **cover** from 9, 8 to 11, 14, a **crate** from 15, 3 to 19, 7, a **pillar** from 22, 6 to 24, 8, and a **deck** from 26, 14 to 36, 24. Each kind has a height of its own. A deck is 3 m high, too high to climb.
3. Press **S** for **Spawn** and click at 35, 4 and 35, 8. On the right side, a neutral spawn belongs to Company, the red team.
4. Press **P** for **Pickup**, and choose each kind under **New pickup**. Put **health** at 13, 11, **ammo** on the crate at 17, 5 and **armour** on the deck at 31, 19.
5. Press **J** for **Pad**, a jump pad, and click at 20, 19. It throws toward the middle. In **Inspector**, change the first number of **launch** from −7 to 8. Now it throws a player onto the deck.

Things stand on whatever is under them: the armour is at a height of 3 m by itself. Ctrl+Z takes back a step.

## Let the designer check it

Open the tab **Validate** and press the button of the same name. It finds a real mistake:

```text
ammo pickup (17.0, 2.2, 5.0) is unreachable
(not on the nav graph)
```

The crate is 2.2 m high. A player climbs steps of up to 0.55 m, and no pad leads there. Press **V**, select the ammo, delete it, and put it on the floor at 6, 16. Check again: nothing is left.

An **error** is something that does not work. A **warning** or a note may be what you want.

## Let bots play it

Open **Test** and choose **Run bot match**. A match of 60 s is played without drawing it, in about a second. You get the score, the deaths, how often each pad and pickup was used, and colored spots where players fell.

Look for a pickup nobody took, and for one side that wins every time. Change **Seed** for another match: one match says little. Bots do not tell you whether an arena is fun.

## Play it, keep it, share it

- **Save** keeps the arena in this browser. The designer also keeps the last unsaved one.
- **▶ Play** saves it and opens the game in a new tab. **Watch bots** does the same, and you look on.
- In the same browser the arena is in the game's own list of arenas from now on.
- **Export JSON** saves a file, here `twin-decks.json`. The finished one is `tests/fixtures/twin-decks.json`. A friend opens [Studio home](../../examples/studio/home.html), chooses **Import a map** and then **Play**.

![Twin Decks in the game](../../examples/docs/pictures/arena-play.jpg)

You can only play your own arena against bots. Online rooms take the built-in arenas alone: the server and every player must have the same one, and a file from your browser is not on the server.

## Hills, vehicles, shutters and relays

These are in the tab **Map**, under **World data**, and work differently from the rest:

- A vehicle pad, a blast shutter and a relay point land in the middle of what the plan shows. So first drag the plan with the right mouse button until the place is in the middle, then add.
- They cannot be moved or turned. Delete one with ✕ and add it again.
- They are not mirrored. Add one for each side. A vehicle pad belongs to the **Team** chosen under **New box**, and to Union if that is neutral.
- One to three relay points turn the arena into Relay Control.

## Attack/Defend

In **Stages**, change **Mode** to **Attack / Defend**. The mirror is switched off, because the sides are different: its copies become boxes you can edit. Draw a **generator** or **console** box, then **Add stage**. **Gate** draws a shield that opens for the attackers at a later stage.

Relay points and shutters are left out of an Attack/Defend arena. The designer still lists them, but the game does not get them.

## Put it in the game

An arena everyone gets, also in online rooms, is code in the repository.

1. Choose **Copy as TS** and paste the function into `examples/tethered/src/sim/map.ts`.
2. In the same file, add `twindecks: twinDecks` to `MAPS` and `twindecks: { name: 'Twin Decks' }` to `MAP_META`. With relay points or stages, `relay: true` or `assault: true` goes beside the name.
3. Run the arena tests. They go through every arena in `MAPS`: can each spot be reached, are the sides equal, do bots find their way.

   ```sh
   npx vitest run tests/tethered/
   npm run dev
   ```

4. One test is red: `tests/tethered/navExact.test.ts` holds a fingerprint of the ground of every arena, and yours is new. It prints yours. Add it to `GOLDEN` in that file.
5. Play it at `/tethered/index.html?map=twindecks`, at the address `npm run dev` prints.

## Limits

| | At most |
| --- | --- |
| Boxes | 5,000 |
| Spawns, pickups, pads, lamps | 1,000 of each |
| Distance from the middle | 400 m |
| Frames in a team | 16 |

These are what the file may hold, not what runs well. Nobody has measured how large an arena a phone can take.
