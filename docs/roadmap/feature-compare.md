# Compare feature quality

Open **Compare** in a feature's controls or choose **Compare costs** in the catalog. Pick a level for each side and drag the divider, or use its arrow keys. Choose Off to compare against the opposite level with that effect disabled. The full-screen control works inside the page even without the browser Fullscreen API.

[Phone preview](quality-compare/phone-compare.png) · [Desktop preview](quality-compare/high-compare.png) · [Catalog](quality-compare/high-table.png)

**Test on this device** runs each tier in its own same-origin frame, sequentially, at 640 × 360 CSS pixels. It defers the parent lab's animation while testing. The actual render resolution and backend appear under the table. Each instrumented lab warms up for at least three frames and 700 ms, then samples for about five seconds per side. Closing the dialog cancels the test. Stop retains completed results. Copy result copies JSON locally. Nothing is uploaded.

## Reading the results

* **Feature share** subtracts the baseline at the same tier, resolution and backend. **Whole page** and **Off baseline** show the raw observations. Blank cells mean no comparable measurement. Negative deltas can occur with noise and overlapping work.
* Light is below 1 ms, Medium below 4 ms, Heavy at or above 4 ms, using the larger available CPU or GPU delta. CPU measures drawing and simulation submission, GPU needs timer support. Neither means elapsed frame interval.
* Graphics memory is the renderer's tracked resources in MiB. The shader count uses its program count. Compile time covers observed WebGPU pipeline creation calls and their pending promises, counting overlapping time once. It excludes earlier setup and isn't an isolated driver benchmark.
* A 35% rise in median frame interval from the first third to the last warns of possible throttling. Backgrounding is reported separately. Repeat in a visible tab before drawing conclusions.
* Similarity compares mean absolute RGB differences on a 96 × 54 grid, with a threshold of 1.4 out of 255. Check fine details with Zoom. In particular, Phone and High fire both use particles. Only WebGPU Ultra shows the volume. The software previews cannot establish whether that cost pays off.

## Reproduce

```sh
npm run features:compare -- --page=fur
npm run features:compare -- --page=first --levels=phone,high --width=480
node scripts/features-compare-smoke.mjs --sample
```

The default output is under `node_modules/.quality`. Add `--time` for local timing. The smoke uses that directory as a private reference and exercises touch, keyboard, sorting, a local reading and cancellation. The checked-in public index starts empty. Reference pictures load on demand.

Only the hardware operator should generate the site assets. Review the output and its size before committing. Rebuild the full set after r188.

```sh
FRESNEL_GPU=1 npm run features:compare -- --page=first --publish --machine=P1000
FRESNEL_GPU=1 npm run features:compare -- --publish --machine=P1000
```

The site pass checks hardware WebGPU, uses a 960 × 540 viewport and five tiers and preserves a feature's old references if a pass fails. WebP encoding targets 150 kB per picture. The command exits with an error for incomplete runs or a collection over 25 MiB. A Phone preset on a workstation is still a workstation measurement.

The first five labs have explicit baselines and fixed steps for captures. For a new lab, connect its render function to `meter`, skip its ordinary animation loop while measuring, register its Off query in `compare/data.ts`, and exclude it from the generic hook in `compare/bootstrap.ts`. The fallback watches animated Three.js render calls. It cannot guarantee a fixed simulation for a custom clock or measure a page with no animation callback. It leaves GPU time and compile time blank. Verify such pages individually before publishing.

## Software capture check

These are transfer sizes of the on pictures in bytes at 480 × 270, with no hardware performance claims.

| Lab | Phone | High |
|---|---:|---:|
| open-water | 12900 | 34244 |
| grass | 28256 | 47740 |
| fur | 34318 | 37622 |
| fire-volume | 3340 | 19602 |
| clustered-lighting | 5910 | 24786 |
