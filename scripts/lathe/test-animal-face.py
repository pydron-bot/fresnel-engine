"""Repeatable tests for open and closed muzzles. Run from the repository root."""
from pathlib import Path
import runpy
import tempfile
import numpy as np
from glb import Glb
from face import Skin, seams

here = Path(__file__).parent
face = runpy.run_path(str(here / 'animal-face.py'))
check = runpy.run_path(str(here / 'check-animal-face.py'))['check']
dog = Path('examples/public/assets/visitors/harbor-dog.glb')


def closed_fixture(dst):
    # Reuse the GLB layout, head joint and eye spacing. Replace the body with
    # a closed ellipsoid, including a UV seam down the centre of the muzzle.
    g = Glb(dog)
    rig = face['Rig'](g)
    assert g.g['meshes'][-1]['name'] == 'Teeth'
    g.g['meshes'].pop()
    for node in g.g['nodes']:
        if node.get('mesh') == 3:
            del node['mesh'], node['skin']
    body = Skin(g, 0)
    u, v = np.meshgrid(np.linspace(0,2*np.pi,65), np.linspace(-np.pi/2,np.pi/2,41))
    n = np.stack([np.sin(u)*np.cos(v), np.sin(v), np.cos(u)*np.cos(v)], axis=-1)
    for attr in ['P','N','W','T','I']:
        setattr(body, attr, getattr(body,attr)[:0])
    face['patch'](body, [.004,.667,.381]+n*[.082,.077,.076], n, [.32,.33], rig.ids['head'])
    rig.write_mesh(body, True)
    g.save(dst)


with tempfile.TemporaryDirectory() as tmp:
    closed = Path(tmp) / 'closed.glb'
    closed_fixture(closed)
    for src in (dog, closed):
        out = Path(tmp) / 'out.glb'
        face['build'](src, out)
        check(src, out)
        if src == closed:
            # In bind pose the two lips still meet. Eyelid rims and inside
            # strips are open patches, so check just the cut surface.
            before = Skin(Glb(src), 0)
            n = len(before.I)
            face['cut_lips'](before,.004,.636,.457,.080)
            assert len(before.I) > n and seams([before]) == 0
        try:
            face['build'](out, Path(tmp) / 'twice.glb')
        except ValueError as error:
            assert 'unmodified' in str(error)
        else:
            raise AssertionError('accepted an already rigged model')
