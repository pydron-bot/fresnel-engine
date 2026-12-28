# Night drive: head start

Unfinished studies, stopped halfway and handed over. **Material, not finished code: check it before you build on it, and delete this folder before the work lands.** The scripts hold paths of the machine they ran on; change them.

- **route/** The real I-44, both carriageways, from downtown St. Louis (mile 0) to just past Springfield: 343 km, a point every 10 m. `route.bin.gz` (0.9 MB unpacked to 4.8) with `route.json` as its table: little-endian int32 arrays, `value = q / scale`, and where `delta` is true `q` is the running sum along the first axis. `xy` is meters on a Lambert plane (`scripts/geo.py`, class `LCC`), `h` the smoothed road height, `bank` the cross slope, `lanes`, `bridge`, `speed` as mapped, `ground` the land's height against the road every 20 m at 21 offsets of 8 m from -80 to +80 m. `eb` is stored in the same direction as `wb`, St. Louis to Springfield. `miles.txt` sums up each mile: grade, turning, tightest radius, rock cuts, fill, bridges, services, exits. `scripts/` read Overture Maps 2026-12-16.0 (public bucket, duckdb) and the USGS lidar heights. Buildings, land cover, places and land use are not here; the scripts fetch them.
- **signs/** `exits.json`: exits with mile, number, routes and towns, each with how sure it is. `fonts/road-plain-*`: road sign letters drawn from the outlines in the federal sign manual (public domain). `fonts/ads/`: free display fonts with their licenses.
- **night/page/** A test road at real light levels, one scale in candela and cd/m2 (`src/units.ts`), headlight beams, lamps as points, glow, mirrors, a simple cabin. Pictures in `pictures/`.
- **vehicles/** Blender 4.0 Python that makes a sedan body. No interior yet.
- **engine/** Trials of the engine's streaming classes along a road at 100 mph (`existing*.json`), and a stream of road pieces with fixed buffers and a worker (`src/`).

Licenses: road lines, exits and lanes come from OpenStreetMap through Overture Maps (ODbL: "© OpenStreetMap contributors, Overture Maps Foundation" must be shown); heights from the USGS (public domain). Check each before release.
