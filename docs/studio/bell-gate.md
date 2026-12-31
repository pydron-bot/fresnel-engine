# Wire a gate without code

Raise a gate after three seconds. Try the timer here, then let a player open it early in [Studio](../../examples/studio/home.html).

## Count the pulses

Choose **Run on this page**. Tap **Advance 1 s** twice. The gate is still shut. Tap once more. The move raises the gate three metres and sends a bell cue. The diagram stays silent.

Change **Counts to open** to 2. That starts a new run. Two taps now open the same gate. **Reset** restores the example. Your changes stay on this page.

## Wire it in Studio

1. Create an empty project. Choose **Edit in Studio**, then **＋ New** and **Bell walk**.
2. Select the teal gate. Under **Behavior**, open **Edit logic**. Follow the wire from **Start** to **Timer**. The counter adds one each time the timer finishes.
3. Follow the condition’s two exits. The lower count goes back to the timer. Reaching the target moves the gate and rings the bell.
4. Set **Seconds** on the timer to 0.5. Press **Play** and allow the listed versions. Stay outside the circle. The third pulse should arrive after a second and a half.
5. Start again and approach the gate. Entering the circle adds a count. Press **Wires** to see which signal arrived first.

## If the gate opens twice

The example above keeps the player outside the circle. The real scene has a second input. A timer can still be pending when the player arrives. Check the pulse history before wiring another sound. Keeping the delay in the loop also keeps a single frame from trying to run the whole loop at once.

See [Logic without code](../roadmap/studio-logic.md) for the graph rules and costs.
