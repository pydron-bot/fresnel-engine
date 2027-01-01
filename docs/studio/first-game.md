# Your first game in ten minutes

A guard patrols the path home. Find two treasures to unlock the gate and reach your cottage. Start at [Studio home](../../examples/studio/home.html).

To try the finished game first, [download the Pine Hill project](first-game/pine-hill.fresnel.zip). On GitHub choose **Download raw file**. Keep the ZIP intact. In Studio choose **Import ZIP**, select the file, then choose **Edit in Studio → Play**.

## 1. Start Pine Hill

Choose **New project**, enter **Pine Hill** and leave **Blank project · no files** selected. Tap **Start editing**.

![The new project sheet with Pine Hill entered and Start editing highlighted.](../../examples/docs/pictures/pine-hill-choice.jpg)

## 2. Make a clearing

Tap **Build on open ground**. Wait for **✓ Saved**. From now on, **Add** means **Tree → ＋ Add** on a phone or **＋ Add** in the hierarchy on a larger screen.

![The empty editor with Build on open ground in the middle.](../../examples/docs/pictures/pine-hill-blank.jpg)

## 3. Put a cottage on the hill

Choose **Add → House → Cottage**. Tap **Save building** and wait for the preview. Tap **Place in scene** once to put the cottage on the ground.

![Cottage in Assets with Place in scene ready.](../../examples/docs/pictures/pine-hill-savehouse.jpg)

## 4. Plant three pines

Choose **Add → Pine** three times. Each tap places a new tree beside the path. All three share one design in Assets.

![Three small pines around the cottage.](../../examples/docs/pictures/pine-hill-trees.jpg)

## 5. Give the guard a route

Choose **Add → Guard**, then **Inspect → Draw patrol**. Tap the ground once to the left of the guard and once to the right. The yellow line returns to the guard. Tap **Done**.

![A triangular route with two yellow stops below the cottage.](../../examples/docs/pictures/pine-hill-patrol.jpg)

## 6. Hide a coin and an apple

Choose **Add → Collectible**. Keep the gold coin. Add another collectible, open **Inspect** and change **Collectible** to **Apple**. Each pickup adds one to the counter.

![The apple model and the Collectible menu set to Apple.](../../examples/docs/pictures/pine-hill-apple.jpg)

## 7. Lock the gate

Choose **Add → Gate**. In **Inspect**, check that **Open after** reads **2**. The gate lifts after both pickups. Walking around it early won’t win the game.

![The teal gate and its Open after field set to two.](../../examples/docs/pictures/pine-hill-gate.jpg)

## 8. Mark the finish

Choose **Add → Goal**. In **Inspect**, set **Finish message** to **Welcome to Pine Hill!** and tap outside the field to save it. Look for the checkered strip beyond the gate.

![The checkered finish strip and the welcome message.](../../examples/docs/pictures/pine-hill-goal.jpg)

## 9. Add wind chimes

Choose **Add → Sound point**, open **Inspect** and press **Listen**. Leave **Wind chimes** selected. Tap **Stop preview**. The speaker marker stays in the editor.

![A sound point with the Wind chimes preview running.](../../examples/docs/pictures/pine-hill-sound.jpg)

## 10. Walk home

Press **Play** and hold **↑** or **W**. Pick up the coin and apple. At **Found 2 / 2**, walk under the rising gate to the checkered strip. Choose **Again** to play from zero or **Edit** to return to your work.

![The guard, coin, apple and locked gate at the start of a run.](../../examples/docs/pictures/pine-hill-play.jpg)

## 11. Keep an editable copy

Open **Files · Publish** on a phone or **Files & publish** on a wide screen. Choose **Export ZIP** to keep an editable copy. To share a playable copy, choose **Publish game → Single file → Download Pine Hill.html**.

![The Single file dialog with the game ready to download.](../../examples/docs/pictures/pine-hill-single.jpg)

## 12. Try it offline

Open the downloaded HTML in a browser. Start the game and walk home again. Your greeting should appear above **Pine Hill**. Tap **Play again** to reset the counter.

![The end screen with Welcome to Pine Hill and Play again.](../../examples/docs/pictures/pine-hill-offline.jpg)

## Make it yours

Change the apple to a **Key**. Or choose **Add → Import GLB here** and set **Collectible** to **Pick up in Play** in the model’s inspector. If you now have three treasures, change **Open after** to **3**. Try [changing the cottage](design-a-cottage.md) next.
