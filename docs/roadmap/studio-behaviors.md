# TypeScript behaviors in Studio

A behavior is a small script on one object: a lift that carries you up, a gate that opens for a key. You write it in Studio, change its numbers in the inspector, and try it at once. This page takes you through those two, then lists all that a script may use.

Open [Studio home](../../examples/studio/home.html) and choose **New project**. Take **Blank project · no files** as the template, then choose **Edit in Studio**. It works on a phone too: **Tree** and **Inspect** are in the bar at the bottom.

## Ride a lift

1. Choose **＋ New**, then **Lift ride**. Studio selects **Platform**. On a phone tap **Inspect**.
2. Find **Behavior**. Set **height** to 4 and **speed** to 2. These are meters, and meters a second. Press Enter after each.
3. Choose **Play**. Studio asks **Run project code?** and names the file. Choose **Allow and play**. It asks once for each version of a file.
4. Hold W or ↑ until you read **Going up**, then let go. The deck carries you up four meters in two seconds. Walk off it, and it goes down again.
5. Choose **Stop**. Set **speed** to 0 and play again. The message names Lift, Platform and the line. **Stop** and ↶ bring the old speed back.

![Studio on a phone: the lift is at the top, and its message stands over the picture](studio-proof/lift/phone-studio-top.png)

Now write your own. Choose **＋ New**, then **TypeScript behavior**, and replace the example by this one:

```ts with=behavior
export const fields = { height: 3, speed: 1.5 };

export function update(game: Game): void {
  if (fields.speed <= 0) throw new Error("Speed must be positive");
  const step = fields.speed * game.dt;
  if (game.standing) {
    game.state = game.state + step;
    if (game.state > fields.height) game.state = fields.height;
  } else {
    game.state = game.state - step;
    if (game.state < 0) game.state = 0;
  }
  game.lift(game.state);
}
```

Save it, select **Platform** again and choose your script under **TypeScript file**.

`fields` are the numbers the inspector shows. `update` runs 60 times a second. `game.state` is one number that this object remembers from one time to the next. `game.lift` asks for a height, and the deck goes there at 3.9 meters a second at most.

A script that reads `game.standing` makes its block a moving floor. Use a level block that is not inside another object, with its top at floor level or up to 3 cm above, and leave **Block walking** off. It carries the walking player straight up and down, and nothing else: no cars, and no third-person characters.

## Open a gate with a key

1. Choose **＋ New**, then **Key walk**. Choose **Play** and allow the script.
2. Walk forward through the brass key, then on to the gate. It lifts when you are near and have the key. Back away and it closes.
3. While it runs, choose **Code**. Replace `"Gate open"` by words of your own and choose **Save & test**. Studio asks about the new version and goes on: you stay where you are and keep the key.
4. Choose **Stop** and select **Gate**. It comes from the prefab **Security gate**, whose radius is 2.5. Here it is 3.5, for this gate alone. [Components and prefabs](components.md) says how the two go together.

This is the gate's script in short:

```ts with=behavior
export const fields = { radius: 3, height: 3, key: "brass", enabled: true };

export function update(game: Game): void {
  if (fields.enabled && game.distance < fields.radius && game.hasKey(fields.key)) {
    game.lift(fields.height);
    game.say("Gate open");
  } else {
    game.lift(0);
  }
}
```

With **Block walking** on, the gate stops the player until it is 1.8 m up. Any object can give a key: add the component **Key pickup** and type the same name.

To put a script on an object of your own, open a scene made with **Component scene**, select the object, choose **Add component**, then **Behavior**, and pick the file.

## What `game` knows and does

| Write | You get |
| --- | --- |
| `game.distance` | Meters to the player, over the ground |
| `game.standing` | Whether the walking player stands on this block |
| `game.seesPlayer` | Whether this object is a [guard](studio-guards.md) that sees the player. Hearing alone does not count |
| `game.hasKey(name)` | Whether the player has that key |
| `game.time`, `game.dt` | Seconds since Play, and seconds in a step |
| `game.state` | A number of your own, 0 at first |
| `game.lift(meters)` | Go up to this height over the start |
| `game.turn(degrees)` | Turn to this angle from the start |
| `game.say(text)` | Show a few words for a moment |

That is all. A script cannot reach other objects, the page, files or the network. It cannot set the player's place.

## The language

It is a part of TypeScript, checked strictly:

- One `fields` with numbers, switches and short texts, and one function `update`.
- Variables, sums, comparisons, `if`, `while`, `return` and `throw`. Write `n = n + 1`, not `n++`.
- No imports, no functions of your own, no lists or objects, nothing that waits.

In the editor, type `game.` to see what there is, or press Ctrl+Space or **Complete**. **Check** reads the whole file. **Save** refuses a file with a mistake and names the line, and the last good version stays. A draft you have not saved stays in this tab, and **Reset draft** throws it away.

| | At most |
| --- | --- |
| A file | 500 lines, 16,000 characters |
| Fields | 32 |
| A text | 160 characters, or 256 when put together |
| Work in one `update` | 2,048 instructions |
| Scripts in a scene | 128 objects, 32,768 instructions a step together |

A script that throws, or goes past a limit, stops with a message. The others go on. Try it with `while (true) {}`.

## Who may run a script

Opening or importing a project never runs its code. **Play** asks first, and lists each file with a short number for its version. The answer stays in this browser and never travels with the project. A changed file asks again.

A script runs as a list of instructions in a small interpreter, not as JavaScript. That keeps it to the words in the table above. It is not a wall like a browser's own, so be careful with projects from people you do not know.

## In a published game

[**Publish game**](studio-publishing.md) puts the instructions into the game. The player's **Start** is the permission. Names, texts and numbers can be read in the published file, so keep no secret in a script. The TypeScript itself stays out unless you choose **HTML with TypeScript source**.

In an exported project, scripts are plain files in `Scripts/`. Change them in any editor and import the project again. A `.ts` file can also come in alone, under **Assets**, then **Import**. When two people change one script, [Studio compares them line by line](studio-teamwork.md).

## Checks

`npm test -- tests/studioBehavior.test.ts tests/studioScript.test.ts` runs these examples with the compiler that Play uses. `npm run test:studio-lift` and `npm run test:studio-behaviors` play the lift and the gate in a browser, at the sizes of a phone and a computer.
