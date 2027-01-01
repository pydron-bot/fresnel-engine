"""Compare a carved GLB to its animal-face.py output, including clip isolation."""
import sys

import numpy as np

from glb import Glb


def check(src, dst):
    before, after = Glb(src), Glb(dst)
    old, new = before.g, after.g
    assert len(old['meshes']) == len(new['meshes'])
    assert old['materials'] == new['materials']
    for image in old['images']:
        i = image['bufferView']
        assert before.view(i) == after.view(i)
    skin = new['skins'][0]
    joints = skin['joints']
    count = len(old['skins'][0]['joints'])
    assert old['skins'][0]['joints'] == joints[:count]
    assert all(new['nodes'][n]['name'].startswith('face_') for n in joints[count:])
    bind = after.acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    np.testing.assert_allclose(bind[:count], before.acc(old['skins'][0]['inverseBindMatrices'])
                               .reshape(-1,4,4).transpose(0,2,1))
    # Check the new bind transforms independently of the writer.
    for i in range(count, len(joints)):
        node = new['nodes'][joints[i]]
        parent, = [k for k in range(i) if joints[i] in new['nodes'][joints[k]].get('children', [])]
        x, y, z, w = node['rotation']
        k = np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
        local = np.eye(4)
        local[:3,:3] += 2*(w*k + k@k)
        local[:3,3] = node['translation']
        np.testing.assert_allclose(local @ bind[i], bind[parent], atol=1e-5)
    extra = 0
    used = set()
    for a, b in zip(old['meshes'], new['meshes']):
        p, q = a['primitives'][0], b['primitives'][0]
        assert 'targets' not in q and p['material'] == q['material']
        def layout(doc, primitive):
            return {name: tuple(doc['accessors'][i].get(k) for k in ('componentType','type','normalized'))
                    for name, i in primitive['attributes'].items()}
        assert layout(old, p) == layout(new, q)
        attrs = {name: after.acc(i) for name, i in q['attributes'].items()}
        size = len(attrs['POSITION'])
        assert all(len(v) == size and np.isfinite(v).all() for v in attrs.values())
        indices = after.acc(q['indices'])
        assert indices.max() < size and len(indices) % 3 == 0
        extra += (len(indices)-len(before.acc(p['indices'])))//3
        weights = attrs['WEIGHTS_0']
        np.testing.assert_allclose(weights.sum(1), 1)
        used.update(attrs['JOINTS_0'][weights>0])
    assert 0 < extra <= 1000
    assert set(range(count, len(joints))) <= used and max(used) < len(joints)
    body = old['animations']
    assert new['animations'][:len(body)] == body
    for clip in body:
        for sampler in clip['samplers']:
            for key in ('input', 'output'):
                i = sampler[key]
                np.testing.assert_array_equal(after.acc(i), before.acc(i))
    clips = new['animations'][len(body):]
    assert {c['name'] for c in clips} == {'Face_'+k for k in 'Idle Blink Listen Pant Yawn Sniff Growl'.split()}
    for clip in clips:
        changes = False
        for channel in clip['channels']:
            target = channel['target']
            assert target['node'] in joints[count:]
            sampler = clip['samplers'][channel['sampler']]
            times, values = after.acc(sampler['input']).ravel(), after.acc(sampler['output'])
            assert len(times) == len(values) and times[0] == 0 and np.all(np.diff(times)>0)
            assert np.isfinite(values).all()
            if target['path'] == 'rotation':
                np.testing.assert_allclose(np.linalg.norm(values,axis=1),1,atol=1e-6)
            np.testing.assert_allclose(values[0], values[-1], atol=1e-6)
            changes |= bool(np.ptp(values,axis=0).max() > 1e-5)
        assert changes, clip['name']
    print(f'{len(body)} body clips unchanged, {len(clips)} face clips, {extra} more triangles, '
          f'{len(joints)-count} new joints with weights')


if __name__ == '__main__':
    check(*sys.argv[1:])
