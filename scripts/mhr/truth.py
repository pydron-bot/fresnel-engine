# What MHR itself says, for scripts/mhr/check.ts to hold the reader against. The only script here that needs PyTorch.
#
#   python -I scripts/mhr/truth.py <mhr-data> <mhr source folder> <out folder>
#
# Twenty bodies, each in a pose of its own, drawn at random (always the same): build and head from the normal
# distribution the model was made for, bones and joints within the model's own limits.
import json
import sys

sys.path.insert(0, sys.argv[2])
import numpy as np
import torch
from mhr import MHR

data, out = sys.argv[1], sys.argv[3]
rig = np.load(f"{data}/common/rig.npz", allow_pickle=False)
rng = np.random.default_rng(28)
lo, hi = np.zeros(204, np.float32), np.zeros(204, np.float32)
for i, a, b in zip(rig["limit_parameter_index"], rig["limit_min"], rig["limit_max"]):
    if i < 204:
        lo[i], hi[i] = max(a, -4), min(b, 4)
import os, tempfile
folder = tempfile.mkdtemp()
os.symlink(os.path.abspath(f"{data}/common/rig.npz"), f"{folder}/rig.npz")
os.symlink(os.path.abspath(f"{data}/lod4/lod4.npz"), f"{folder}/lod4.npz")
model = MHR.from_files(folder, device="cpu", lod=4)
n = 20
shape = np.clip(rng.normal(size=(n, 45)), -3, 3).astype(np.float32)
shape[0] = 0
par = (lo + (hi - lo) * rng.random((n, 204))).astype(np.float32) * np.linspace(0, 1, n, dtype=np.float32)[:, None]
par[:, :3] = 0
with torch.no_grad():
    for name, on in (("with", True), ("without", False)):
        v, s = model(torch.tensor(shape), torch.tensor(par), None, apply_correctives=on)
        v.numpy().astype(np.float32).tofile(f"{out}/{name}.f32")
        s.numpy().astype(np.float32).tofile(f"{out}/joints.f32")
json.dump({"bodies": n, "shape": shape.tolist(), "parameters": par.tolist()}, open(f"{out}/bodies.json", "w"))
print(v.shape, "largest turn", np.abs(par[:, 6:122]).max())
