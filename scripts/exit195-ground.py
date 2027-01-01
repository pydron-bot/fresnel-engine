"""Rebuild just the survey for the exit study. Requires Python, numpy and rasterio.
USGS 3DEP 1/3 arc-second DEM n39w092 (public domain), 2024-04-08 edition.
The game loads the checked-in extract. No network access during play.
"""
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window

tile = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n39w092/USGS_13_n39w092.tif"
output = Path(__file__).resolve().parents[1] / "examples/town-study/exit195.json"
# Keep the source pixels and their registration. Width accommodates 500 m north
# of the road plus the bend and enough space beyond both ends of the town.
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
    with rasterio.open("/vsicurl/" + tile) as src:
        window = Window(4112, 10636, 142, 112)
        grid = src.read(1, window=window)
        matrix = src.window_transform(window)
        assert np.isfinite(grid).all() and 200 < grid.min() < grid.max() < 400
        result = dict(west=matrix.c, north=matrix.f, step=matrix.a,
                      centimeters=np.rint(grid.astype(float)*100).astype(int).tolist())
        output.write_text(json.dumps(result, separators=(',', ':'))+'\n')
        print(matrix.c, matrix.f, grid.shape, grid.min(), grid.max())
