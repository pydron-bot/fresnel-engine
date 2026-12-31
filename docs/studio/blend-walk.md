# Blend a walk into a run

Use a single speed control to change a character’s stride. The bars show the clips that the [Studio](../../examples/studio/home.html) graph mixes into a pose.

## Find the changeover

Choose **Run on this page**. At 1.6 metres per second you should see Walk at full weight. Set **Speed in m/s** to 0.8. Idle and Walk now contribute equally. Move past 1.6 and watch Run replace Walk. At 5.5 the whole pose comes from Run.

Notice that the state stays **Stride**. A blend can change the picture without switching states. This example starts the animator at the selected speed so you see the settled weights. It does not draw a character or move a collider.

## Change the graph in Studio

1. In an empty project choose **Edit in Studio**. Choose **＋** and **Park walk**, then open **Walk and sit**.
2. Find **Stride** in **Body**. In **States**, look for the three samples in the speed blend. Compare the preview with the bars above.
3. Change **Motion** to **Blend 2D**. Move the green ring along the lower edge, then upwards. Now two numbers can affect the same pose.
4. Try another character and inspect the elbows and feet before saving. Use **Undo** to return to the single control.

## Check the feet

Blending more samples costs pose work for each active character. If the feet slide, compare the actual travel speed with the speed fed to the graph. Adjust that input before adding a fourth clip. For a seated pose, use a transition into a new state instead.

See [Try a motion on two characters](../roadmap/studio-animation-graph.md).
