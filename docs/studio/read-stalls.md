# Find a stall in a recording

Spot a hitch even when a typical frame looks fine. Try the numbers here, then open a trace in the [Studio profiler](../../examples/studio/profiler.html).

## Slow down one frame

Choose **Run on this page**. Each bar is the interval between frames. Of 60 intervals, 59 take 16 milliseconds and one takes 75. The median and the 95th percentile (p95) both miss that one hitch. The peak catches it.

Move **Slow interval (ms)** from 49 to 50. The stall count includes 50. Raise **Slow frames** to six. Now a tenth of the bars are slow and p95 rises too. These are invented intervals passed to the engine’s recording summary. They measure nothing about your device.

## Record a real run

1. Open [WebGPU Starter](../../examples/gpu-starter/index.html?record=1). Choose **Record** before the action you want to check.
2. Choose **Stop** to download the recording as a JSON file.
3. In the profiler choose **Open recording…** and select the file. Alternatively choose **Example** to explore a sample.

Look for long intervals and check what compiled or uploaded at the same time. Timing alone cannot tell you the cause. Repeat the same action after the first load to compare.
