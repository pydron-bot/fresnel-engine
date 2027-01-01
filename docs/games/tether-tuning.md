# Compare two Pulse Carbine settings

[Open Balance Lab](../../examples/tethered/lab.html)

Does a longer pause between rounds change which weapons finish fights? Use the same bot teams and seeds twice. No game files change.

1. Choose **Rift Crossing (rift)**. Set **Team size** to 3 and both teams to **normal**. Set **Length (s)** to 60 and leave **Score limit** empty.
2. Set **Matches** to 2, **First seed** to 1 and **Workers** to 1.
3. Under **Tuning**, set **A** to **Defaults (no tuning)**. Check **A/B: compare with B over the same seeds**.
4. For **B** choose **Paste JSON…** and enter the single setting below. The ordinary carbine waits 0.10 seconds between rounds. The trial waits 0.15 seconds.

```json
{"carbine.refire": 0.15}
```

5. Check that the panel recognizes the path. Press **Run**. Wait for **4/4 matches** and **done**. Read **Kill share: Pulse Carbine** in the comparison. Use **JSON** to download both groups and their settings.

![Four finished bot matches with the two settings, the teams’ scores and the changes in kill share.](../../examples/docs/pictures/tether-pair.jpg)

## Read the result

In the run above the carbine’s share went from 45% to 32%. The team with no wins in A won once in B. Two seeds are too few to call that a balance fix. A different fight can change every later decision. Repeat over more seeds and other maps, then try the change with people.

The batch runs twice as many matches as the value of **Matches**. More workers can occupy more CPU cores. The Lab measures play without the cost of drawing it.

## Where the setting lives

[The tuning registry](../../examples/tethered/src/sim/tuning.ts) maps the dotted name to [CARBINE](../../examples/tethered/src/sim/weapons.ts). The weapon table above it holds pickup amounts, ammunition limits and labels. The Support role’s Duplex burst has its own timing. Changing this one field cannot tune both.

A downloaded report records an experiment. Shipping a new default requires changing the simulation source, checking the game and deploying matching builds. Studio has no button that changes the published weapon.
